-- Ejecutar sobre una base aislada con las migraciones hasta 036 y la cola vacía.
BEGIN;
DO $$
DECLARE
 tel constant text := '3830000042';
 token constant text := repeat('a',64);
 aviso jsonb;
BEGIN
 IF current_database()<>'chefsy_test' THEN RAISE EXCEPTION 'Solo base aislada'; END IF;
 UPDATE chefsy_club.reglas SET config='{"activo":true}';
 INSERT INTO public.puntos_cuentas(telefono,pin_hash,pin_fijado_por)
 VALUES(tel,'prueba','Titular por WhatsApp'),('3830000043',NULL,NULL);
 INSERT INTO public.puntos_movimientos(telefono,tipo,concepto,puntos,nota)
 VALUES(tel,'ajuste','ajuste_admin',25,'Desactivado');
 UPDATE chefsy_club.reglas SET config='{"activo":true,"opciones":{"whatsapp":true},"retos":[{"id":"m","nombre":"Tres visitas"}]}';
 INSERT INTO public.puntos_movimientos(telefono,tipo,concepto,puntos,nota)
 VALUES('3830000043','ajuste','ajuste_admin',10,'Sin verificar'),
 (tel,'ajuste','ajuste_admin',-5,'Débito');
 IF EXISTS(SELECT FROM chefsy_club.avisos_whatsapp) THEN RAISE EXCEPTION 'Aviso indebido'; END IF;
 INSERT INTO public.puntos_movimientos(telefono,tipo,concepto,puntos,nota)
 VALUES(tel,'ajuste','ajuste_admin',30,'Compensación por demora'),
 (tel,'ajuste','club_reto_m',20,'id-interno'),
 (tel,'ajuste','club_nivel',12,'bono-anulado'),
 (tel,'ajuste','reversa_club_nivel',-12,'bono-anulado');
 UPDATE chefsy_club.avisos_whatsapp SET disponible=now();
 aviso:=public.club_reservar_mensaje(token);
 IF aviso->>'telefono' IS DISTINCT FROM tel OR aviso->>'mensaje' NOT LIKE '%50 Chefsitos%'
 OR aviso->>'mensaje' NOT LIKE '%Compensación por demora (+30)%' OR aviso->>'mensaje' NOT LIKE '%Tres visitas (+20)%'
 OR aviso->>'mensaje' LIKE '%interno%' THEN RAISE EXCEPTION 'Aviso incorrecto %',aviso; END IF;
 IF public.club_reservar_mensaje(token) IS NOT NULL THEN RAISE EXCEPTION 'Reserva doble'; END IF;
 PERFORM public.club_confirmar_aviso(aviso->>'referencia',repeat('b',64));
 IF NOT EXISTS(SELECT FROM chefsy_club.avisos_whatsapp) THEN RAISE EXCEPTION 'Aceptó otro token'; END IF;
 PERFORM public.club_confirmar_aviso(aviso->>'referencia',token);
 PERFORM public.club_confirmar_aviso(aviso->>'referencia',token);
 IF (SELECT count(*) FROM public.mensajes_bot WHERE referencia=aviso->>'referencia' AND texto=aviso->>'mensaje')<>1
 THEN RAISE EXCEPTION 'Historial incorrecto'; END IF;
END $$;
ROLLBACK;
