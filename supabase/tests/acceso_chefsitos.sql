-- Datos de prueba. No ejecutar en el entorno del local.
BEGIN;
DO $$
DECLARE
  tel constant text := '3830000012';
  registro uuid;
  version_inicial uuid;
BEGIN
  IF current_database()<>'chefsy_test' THEN RAISE EXCEPTION 'Solo base aislada'; END IF;
  registro:=public.club_solicitar_acceso(tel,'Ana Pérez','0234','ALTA-23',false);
  IF public.club_ingresar(tel,'0234') IS NOT NULL OR
     NOT EXISTS(SELECT FROM jsonb_array_elements(public.club_solicitudes()) s
                WHERE s->>'id'=registro::text AND s->>'nombre'='Ana Pérez' AND NOT (s ? 'pin_hash'))
  THEN RAISE EXCEPTION 'Alta sin verificar o ficha pendiente incompleta'; END IF;
  PERFORM public.activar_solicitud_pin('ALTA-23','admin');
  version_inicial:=public.club_ingresar(tel,'0234');
  IF version_inicial IS NULL OR NOT EXISTS(SELECT FROM public.puntos_cuentas WHERE telefono=tel AND nombre='Ana Pérez')
  THEN RAISE EXCEPTION 'No se activó la cuenta'; END IF;
  BEGIN
    PERFORM public.activar_solicitud_pin('ALTA-23','admin');
    RAISE EXCEPTION 'Doble activación';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'SOLICITUD_YA_RESUELTA' THEN RAISE; END IF; END;
  PERFORM public.club_solicitar_acceso(tel,NULL,'4399','PEND-24',true);
  IF public.club_ingresar(tel,'4399') IS NOT NULL OR public.club_ingresar(tel,'0234') IS DISTINCT FROM version_inicial
  THEN RAISE EXCEPTION 'Recuperación sin aprobar'; END IF;
  PERFORM public.activar_solicitud_pin('PEND-24','admin');
  IF public.club_ingresar(tel,'0234') IS NOT NULL OR public.club_ingresar(tel,'4399') IS NULL
     OR public.club_ingresar(tel,'4399')=version_inicial THEN RAISE EXCEPTION 'No se revocó la sesión'; END IF;
  PERFORM public.club_solicitar_acceso(tel,NULL,'1542','OTRA-32',true);
  PERFORM public.definir_pin_puntos(tel,'7834','4399');
  IF EXISTS(SELECT FROM public.puntos_solicitudes_pin WHERE id<>registro AND telefono=tel AND estado='pendiente')
  THEN RAISE EXCEPTION 'Solicitud antigua vigente'; END IF;
  FOR i IN 1..5 LOOP
    IF public.club_ingresar(tel,'7777') IS NOT NULL THEN RAISE EXCEPTION 'PIN equivocado aceptado'; END IF;
  END LOOP;
  BEGIN
    PERFORM public.club_ingresar(tel,'7834');
    RAISE EXCEPTION 'Sin límite de intentos';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'LIMITE' THEN RAISE; END IF; END;

  UPDATE public.configuracion_operativa SET prioridades='{"puntos":{"activo":true,"cadaPesos":50}}' WHERE id=1;
  INSERT INTO public.pedidos(id,telefono,total,estado,"metodoPago",es_prueba,turno_tipo,productos,created_at) VALUES
    ('alta-1','+54 9 383 000 0012',1599,'nuevo','efectivo',false,'noche','[]',now()),
    ('alta-2',tel,5000,'entregado','efectivo',true,'noche','[]',now()),
    ('alta-3',tel,5000,'entregado','puntos',false,'noche','[]',now()),
    ('alta-4',tel,5000,'entregado','efectivo',false,'prueba','[]',now());
  IF public.saldo_puntos(tel)<>0 THEN RAISE EXCEPTION 'Acreditación indebida'; END IF;
  UPDATE public.pedidos SET estado='entregado' WHERE id='alta-1';
  UPDATE public.pedidos SET estado='entregado' WHERE id='alta-1';
  IF public.saldo_puntos(tel)<>31 OR (SELECT puntos_ganados FROM public.pedidos WHERE id='alta-1') IS DISTINCT FROM 31
  THEN RAISE EXCEPTION 'Crédito por entrega incorrecto'; END IF;
  UPDATE public.configuracion_operativa SET prioridades='{"puntos":{"activo":false}}' WHERE id=1;
  UPDATE public.pedidos SET estado='cancelado' WHERE id='alta-1';
  UPDATE public.pedidos SET estado='nuevo' WHERE id='alta-1';
  INSERT INTO public.pedidos(id,telefono,total,estado,"metodoPago") VALUES('alta-pausa',tel,5000,'entregado','efectivo');
  IF public.saldo_puntos(tel)<>0 THEN RAISE EXCEPTION 'Reversión o pausa incorrecta'; END IF;
  UPDATE public.pedidos SET estado='entregado' WHERE id='alta-1';
  IF public.saldo_puntos(tel)<>31 THEN RAISE EXCEPTION 'No repuso el crédito original'; END IF;
  -- Un pedido de turno de prueba nunca acredita, aunque se entregue y la
  -- acumulacion este activa.
  UPDATE public.configuracion_operativa SET prioridades='{"puntos":{"activo":true,"cadaPesos":50}}' WHERE id=1;
  UPDATE public.pedidos SET estado='nuevo' WHERE id='alta-4';
  UPDATE public.pedidos SET estado='entregado' WHERE id='alta-4';
  IF public.saldo_puntos(tel)<>31 OR coalesce((SELECT puntos_ganados FROM public.pedidos WHERE id='alta-4'),0)<>0
  THEN RAISE EXCEPTION 'Turno de prueba acreditó puntos'; END IF;
  -- Si el pedido se edita despues de entregado, la reversion va al telefono
  -- del LIBRO (quien recibio los puntos), no al nuevo.
  UPDATE public.pedidos SET telefono='3830000099' WHERE id='alta-1';
  UPDATE public.pedidos SET estado='cancelado' WHERE id='alta-1';
  IF public.saldo_puntos(tel)<>0 THEN RAISE EXCEPTION 'No revirtió al teléfono del libro'; END IF;
  DELETE FROM public.pedidos WHERE id='alta-1';
  IF public.saldo_puntos(tel)<>0 THEN RAISE EXCEPTION 'Crédito sin pedido'; END IF;
  DELETE FROM public.pedidos WHERE id='alta-4';
END $$;
ROLLBACK;
