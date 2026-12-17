-- 039. Bonus por retiro al canjear.
-- Si el premio se retira en el local, el socio suma +15 Chefsitos en la
-- misma transacción del canje (movimiento 'canje_retiro'). Si el canje se
-- cancela, revertir_canje_fallido también revierte el bonus. Sumar el
-- premio a un pedido existente (club_adjuntar) no genera bonus.
-- Requiere 017 (canjear_con_pedido) y 012 (revertir_canje_fallido).
BEGIN;

CREATE OR REPLACE FUNCTION public.canjear_con_pedido(
  p_telefono text, p_pin text, p_premio_id text, p_pedido_id text,
  p_entrega text, p_fecha text, p_hora text
) RETURNS TABLE (
  puntos_gastados integer, saldo_anterior integer, saldo_nuevo integer,
  producto_nombre text, repetido boolean
)
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public
AS $$
DECLARE
  cuenta public.puntos_cuentas;
  anterior record;
  canje record;
BEGIN
  IF p_entrega IS NULL OR p_entrega NOT IN ('delivery', 'retiro')
     OR p_pedido_id IS NULL OR p_pedido_id !~ '^canje-[A-Za-z0-9_-]+$' THEN
    RAISE EXCEPTION 'PEDIDO_INVALIDO';
  END IF;
  SELECT * INTO STRICT cuenta FROM public.obtener_puntos_cuenta(p_telefono);
  IF cuenta.pin_hash IS NULL THEN RAISE EXCEPTION 'SIN_PIN'; END IF;
  IF p_pin IS NULL OR p_pin !~ '^[0-9]{4}$'
     OR cuenta.pin_hash IS DISTINCT FROM public.hash_pin_puntos(p_pin) THEN
    RAISE EXCEPTION 'PIN_INCORRECTO';
  END IF;

  SELECT m.puntos, m.saldo_resultante, p.estado, p.productos->0->>'nombre' AS nombre
    INTO anterior
    FROM public.puntos_movimientos m JOIN public.pedidos p ON p.id = m.pedido_id
    WHERE m.pedido_id = p_pedido_id AND m.concepto = 'canje'
      AND m.telefono = cuenta.telefono AND m.premio_id = p_premio_id
      AND p."tipoEntrega" = p_entrega AND p."metodoPago" = 'puntos'
    ORDER BY m.creado_en LIMIT 1;
  IF FOUND THEN
    IF anterior.estado = 'cancelado' OR EXISTS (
      SELECT FROM public.puntos_movimientos WHERE pedido_id = p_pedido_id AND concepto = 'canje_revertido'
    ) THEN RAISE EXCEPTION 'CANJE_CANCELADO'; END IF;
    RETURN QUERY SELECT -anterior.puntos, anterior.saldo_resultante - anterior.puntos,
      anterior.saldo_resultante, anterior.nombre, true;
    RETURN;
  END IF;

  IF EXISTS (SELECT FROM public.configuracion_operativa
    WHERE id = 1 AND prioridades::jsonb #>> '{puntos,activo}' = 'false') THEN
    RAISE EXCEPTION 'CANJES_PAUSADOS';
  END IF;

  SELECT * INTO STRICT canje FROM public.canjear_premio(
    cuenta.telefono, p_pin, p_premio_id, p_pedido_id
  );
  INSERT INTO public.pedidos (
    id, cliente, telefono, "tipoEntrega", direccion, productos, total, "costoEnvio",
    estado, "metodoPago", observaciones, hora, fecha, created_at, puntos_gastados,
    puntos_ganados, archivado
  ) VALUES (
    p_pedido_id, coalesce(nullif(trim(cuenta.nombre), ''), 'Canje de Chefsitos'),
    cuenta.telefono, p_entrega,
    CASE WHEN p_entrega = 'delivery' THEN 'A coordinar con el cliente' ELSE 'Retiro por el local' END,
    jsonb_build_array(jsonb_build_object(
      'id', canje.producto_id || '-' || p_pedido_id, 'nombre', canje.producto_nombre,
      'cantidad', 1, 'precio', 0, 'idCatalogo', canje.producto_id
    )), 0, 0, 'nuevo', 'puntos',
    'CANJE DE CHEFSITOS: -' || canje.puntos_gastados || ' pts. No cobrar.',
    p_hora, p_fecha, now(), canje.puntos_gastados, 0, false
  );

  -- Bonus por retirar en el local: +15 en la misma transacción.
  IF p_entrega = 'retiro' THEN
    INSERT INTO public.puntos_movimientos
      (telefono, cliente_id, pedido_id, premio_id, tipo, concepto, puntos, saldo_resultante, nota)
    VALUES
      (cuenta.telefono, cuenta.cliente_id, p_pedido_id, canje.producto_id,
       'credito', 'canje_retiro', 15, canje.saldo_nuevo + 15,
       'Bonus por retiro en el local (+15)');
  END IF;

  RETURN QUERY SELECT canje.puntos_gastados, canje.saldo_anterior,
    canje.saldo_nuevo + CASE WHEN p_entrega = 'retiro' THEN 15 ELSE 0 END,
    canje.producto_nombre, false;
END;
$$;

CREATE OR REPLACE FUNCTION public.revertir_canje_fallido(
  p_telefono  text,
  p_pedido_id text
)
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_cuenta public.puntos_cuentas;
  v_mov    public.puntos_movimientos;
  v_bono   public.puntos_movimientos;
  v_saldo  integer := 0;
BEGIN
  SELECT * INTO v_cuenta FROM public.obtener_puntos_cuenta(p_telefono);

  IF EXISTS (
    SELECT 1 FROM public.puntos_movimientos
    WHERE pedido_id = p_pedido_id AND concepto = 'canje_revertido'
  ) THEN
    RETURN 0;
  END IF;

  SELECT * INTO v_mov
  FROM public.puntos_movimientos
  WHERE pedido_id = p_pedido_id AND concepto = 'canje'
  ORDER BY creado_en DESC
  LIMIT 1;
  IF NOT FOUND THEN
    RETURN 0;
  END IF;

  v_saldo := COALESCE((SELECT SUM(puntos) FROM public.puntos_movimientos WHERE telefono = v_cuenta.telefono), 0);

  INSERT INTO public.puntos_movimientos
    (telefono, cliente_id, pedido_id, premio_id, tipo, concepto, puntos, saldo_resultante)
  VALUES
    (v_cuenta.telefono, v_cuenta.cliente_id, p_pedido_id, v_mov.premio_id, 'ajuste', 'canje_revertido', -v_mov.puntos, v_saldo - v_mov.puntos);

  IF v_mov.premio_id IS NOT NULL THEN
    UPDATE public.premios
       SET canjes = GREATEST(canjes - 1, 0),
           stock = CASE WHEN stock IS NOT NULL THEN stock + 1 ELSE stock END,
           actualizado_en = now()
     WHERE id = v_mov.premio_id;
  END IF;

  -- El bonus por retiro se revierte junto con el canje.
  SELECT * INTO v_bono
  FROM public.puntos_movimientos
  WHERE pedido_id = p_pedido_id AND concepto = 'canje_retiro' AND puntos > 0
  ORDER BY creado_en DESC
  LIMIT 1;
  IF FOUND THEN
    v_saldo := COALESCE((SELECT SUM(puntos) FROM public.puntos_movimientos WHERE telefono = v_cuenta.telefono), 0);
    INSERT INTO public.puntos_movimientos
      (telefono, cliente_id, pedido_id, premio_id, tipo, concepto, puntos, saldo_resultante, nota)
    VALUES
      (v_cuenta.telefono, v_cuenta.cliente_id, p_pedido_id, v_bono.premio_id, 'ajuste', 'canje_retiro_revertido', -v_bono.puntos, v_saldo - v_bono.puntos, 'Bonus por retiro revertido');
  END IF;

  UPDATE public.puntos_cuentas
     SET actualizado_en = now()
   WHERE telefono = v_cuenta.telefono;
  RETURN -v_mov.puntos;
END;
$$;

REVOKE ALL ON FUNCTION public.canjear_con_pedido(text,text,text,text,text,text,text),
  public.revertir_canje_fallido(text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.canjear_con_pedido(text,text,text,text,text,text,text),
  public.revertir_canje_fallido(text,text) TO service_role;
NOTIFY pgrst, 'reload schema';
COMMIT;