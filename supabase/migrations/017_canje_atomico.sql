-- Aplicar antes del nuevo handler. No cambia pedidos ni saldos históricos.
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
  -- El bloqueo de la cuenta se mantiene hasta insertar también el pedido.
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
  -- No capturar excepciones ni usar ON CONFLICT: si falla el pedido, también
  -- deben revertirse el movimiento, el stock y el contador de canjes.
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
  RETURN QUERY SELECT canje.puntos_gastados, canje.saldo_anterior,
    canje.saldo_nuevo, canje.producto_nombre, false;
END;
$$;
REVOKE ALL ON FUNCTION public.canjear_con_pedido(text,text,text,text,text,text,text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.canjear_con_pedido(text,text,text,text,text,text,text)
  TO service_role;
NOTIFY pgrst, 'reload schema';
COMMIT;
