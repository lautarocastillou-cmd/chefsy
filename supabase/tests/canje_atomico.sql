-- Solo en una base aislada de pruebas, con la 017 instalada.
BEGIN;
DO $$
DECLARE
  tel constant text := '1100000000';
  premio text := 'test-' || gen_random_uuid();
  pedido text := 'canje-' || gen_random_uuid();
  otro text := 'canje-' || gen_random_uuid();
  recibo record;
BEGIN
  -- Un número ya existente debe abortar la prueba.
  INSERT INTO public.puntos_cuentas(telefono, nombre, pin_hash)
    VALUES (tel, 'Prueba local', public.hash_pin_puntos('1234'));
  INSERT INTO public.puntos_movimientos(telefono, tipo, concepto, puntos, saldo_resultante)
    VALUES (tel, 'credito', 'prueba', 1000, 1000);
  INSERT INTO public.premios(id, producto_id, producto_nombre, precio_puntos, stock)
    VALUES (premio, premio, 'Doble de prueba', 300, 2);
  SELECT * INTO STRICT recibo FROM public.canjear_con_pedido(
    tel,'1234',premio,pedido,'retiro','2026-12-12','20:30');
  IF recibo.repetido OR recibo.saldo_nuevo IS DISTINCT FROM 700 OR
     NOT EXISTS (SELECT FROM public.pedidos WHERE id = pedido AND total = 0 AND puntos_gastados = 300) THEN
    RAISE EXCEPTION 'Pedido o saldo incorrecto';
  END IF;
  SELECT * INTO STRICT recibo FROM public.canjear_con_pedido(
    tel,'1234',premio,pedido,'retiro','2026-12-12','20:31');
  IF NOT recibo.repetido OR recibo.saldo_nuevo IS DISTINCT FROM 700 THEN
    RAISE EXCEPTION 'El reintento no recuperó el comprobante';
  END IF;
  -- Un pedido preexistente sin movimiento fuerza una colisión al final del canje.
  INSERT INTO public.pedidos (id, cliente, telefono, "tipoEntrega", direccion, productos,
    total, "costoEnvio", estado, "metodoPago", observaciones, hora, fecha, created_at, archivado)
    VALUES (otro,'Prueba local',tel,'retiro','Local','[]',0,0,'nuevo','efectivo','','20:32','2026-12-12',now(),false);
  BEGIN
    PERFORM public.canjear_con_pedido(tel,'1234',premio,otro,'retiro','2026-12-12','20:32');
    RAISE EXCEPTION 'El pedido duplicado no fue rechazado';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;
  IF (SELECT sum(puntos) FROM public.puntos_movimientos WHERE telefono = tel) IS DISTINCT FROM 700
     OR EXISTS (SELECT FROM public.puntos_movimientos WHERE pedido_id = otro)
     OR NOT EXISTS (SELECT FROM public.premios WHERE id = premio AND stock = 1 AND canjes = 1) THEN
    RAISE EXCEPTION 'El fallo alteró el saldo o las existencias';
  END IF;
  PERFORM public.revertir_canje_fallido(tel, pedido);
  PERFORM public.revertir_canje_fallido(tel, pedido);
  IF public.saldo_puntos(tel) IS DISTINCT FROM 1000 OR
     NOT EXISTS (SELECT FROM public.premios WHERE id = premio AND stock = 2 AND canjes = 0) THEN
    RAISE EXCEPTION 'Reversión incorrecta';
  END IF;
  BEGIN
    PERFORM public.canjear_con_pedido(tel,'1234',premio,pedido,'retiro','2026-12-12','20:33');
    RAISE EXCEPTION 'El reintento de un canje revertido devolvió un éxito';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'CANJE_CANCELADO' THEN RAISE; END IF;
  END;
END;
$$;
ROLLBACK;
