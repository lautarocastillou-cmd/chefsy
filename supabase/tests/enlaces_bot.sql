-- Datos sintéticos en una base de prueba con las migraciones hasta 034.
BEGIN;
DO $$
DECLARE
 tel constant text := '3830000042';
 origen constant text := repeat('a',64);
 destino constant text := repeat('b',64);
 primero constant text := repeat('c',64);
 segundo constant text := repeat('d',64);
 ref constant text := 'ALTA-42';
BEGIN
 IF current_database()<>'chefsy_test' THEN RAISE EXCEPTION 'Solo base aislada'; END IF;
 PERFORM public.club_iniciar_verificacion(tel,ref,origen);
 IF public.club_reservar_enlace(primero)->>'referencia' IS DISTINCT FROM ref THEN RAISE EXCEPTION 'No reservó el alta'; END IF;
 IF public.club_reservar_enlace(segundo) IS NOT NULL THEN RAISE EXCEPTION 'Reserva doble'; END IF;
 PERFORM public.club_confirmar_envio(ref,primero);
 IF public.club_reenviar_enlace(origen,ref) THEN RAISE EXCEPTION 'Reenvío inmediato'; END IF;
 UPDATE public.puntos_solicitudes_pin SET emitido_en=now()-interval '2 minutes' WHERE codigo=ref;
 IF NOT public.club_reenviar_enlace(origen,ref) THEN RAISE EXCEPTION 'Reenvío rechazado'; END IF;
 PERFORM public.club_reservar_enlace(segundo);
 IF public.club_abrir_alta(ref,primero,destino) IS NOT NULL THEN RAISE EXCEPTION 'Enlace reemplazado'; END IF;
 IF public.club_abrir_alta(ref,segundo,destino)->>'estado' IS DISTINCT FROM 'verificada' THEN RAISE EXCEPTION 'Enlace válido rechazado'; END IF;
 IF public.club_abrir_alta(ref,segundo,origen) IS NOT NULL THEN RAISE EXCEPTION 'Enlace reutilizado'; END IF;
 IF public.club_completar_pin(origen,ref,'Prueba','4512') IS DISTINCT FROM 'cerrada' THEN RAISE EXCEPTION 'Navegador equivocado'; END IF;
 IF public.club_completar_pin(destino,ref,'Prueba','4512') IS DISTINCT FROM 'ok' THEN RAISE EXCEPTION 'Alta incompleta'; END IF;
 IF NOT EXISTS(SELECT FROM chefsy_club.socios WHERE telefono=tel AND verificado) THEN RAISE EXCEPTION 'WhatsApp sin verificar'; END IF;
END $$;
ROLLBACK;
