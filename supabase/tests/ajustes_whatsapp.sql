-- Base aislada con 038 y colas vacías.
BEGIN;
DO $$
DECLARE
 tel constant text:='3830000066';
 token constant text:=repeat('a',64);
 r jsonb; aviso jsonb; motivo text; saldo integer:=0;
BEGIN
 IF current_database()<>'chefsy_test' THEN RAISE EXCEPTION 'Solo base aislada'; END IF;
 UPDATE chefsy_club.reglas SET config='{"activo":false}';
 FOREACH motivo IN ARRAY ARRAY['Pedido: Pizza x2','Pedido: $3.000','Compensación por demora'] LOOP
   r:=public.ajustar_puntos_con_aviso(tel,150,motivo,'admin',true);
   saldo:=saldo+150;
   IF (r->>'saldo')::int IS DISTINCT FROM saldo OR r->>'aviso' IS NULL THEN RAISE EXCEPTION 'Ajuste incompleto'; END IF;
   UPDATE chefsy_club.avisos_whatsapp SET disponible=now();
   aviso:=public.club_reservar_mensaje(token);
   IF aviso->>'referencia' IS DISTINCT FROM r->>'aviso' OR aviso->>'telefono' IS DISTINCT FROM tel
     OR strpos(aviso->>'mensaje',motivo)=0 OR strpos(aviso->>'mensaje','150 Chefsitos')=0
     THEN RAISE EXCEPTION 'Aviso incorrecto %',aviso; END IF;
   PERFORM public.club_confirmar_aviso(r->>'aviso',token);
 END LOOP;
 UPDATE chefsy_club.reglas SET config='{"activo":true,"opciones":{"whatsapp":true}}';
 UPDATE public.puntos_cuentas SET pin_hash='prueba',pin_fijado_por='Titular por WhatsApp' WHERE telefono=tel;
 PERFORM public.ajustar_puntos_con_aviso(tel,25,'Sin envío','admin',false);
 PERFORM public.ajustar_puntos_con_aviso(tel,-15,'Corrección','admin',true);
 IF EXISTS(SELECT FROM chefsy_club.avisos_whatsapp) THEN RAISE EXCEPTION 'Aviso indebido'; END IF;
 PERFORM public.ajustar_puntos_con_aviso(tel,50,'Con club activo','admin',true);
 IF (SELECT count(*) FROM chefsy_club.avisos_whatsapp WHERE manual)<>1 THEN RAISE EXCEPTION 'Cola manual incorrecta'; END IF;
 UPDATE chefsy_club.avisos_whatsapp SET disponible=now();
 aviso:=public.club_reservar_mensaje(token);
 PERFORM public.club_confirmar_aviso(aviso->>'referencia',token);
 PERFORM public.ajustar_puntos_admin(tel,10,'Otro panel','admin');
 IF NOT EXISTS(SELECT FROM chefsy_club.avisos_whatsapp WHERE NOT manual) THEN RAISE EXCEPTION 'No volvió al modo automático'; END IF;
END $$;
ROLLBACK;
