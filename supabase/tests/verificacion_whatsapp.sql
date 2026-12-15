BEGIN;
DO $$
DECLARE
  tel constant text:='3830000027';
  clave constant text:=repeat('a',64);
  otra constant text:=repeat('b',64);
  prueba1 constant text:=repeat('c',64);
  prueba2 constant text:=repeat('d',64);
  version_previa uuid;
BEGIN
  IF current_database()<>'chefsy_test' THEN RAISE EXCEPTION 'Solo base aislada'; END IF;
  PERFORM public.club_iniciar_verificacion(tel,'ALTA-23',clave);
  IF public.club_estado_verificacion(clave) ? 'recuperacion' OR public.club_estado_verificacion(otra) IS NOT NULL
    OR public.club_completar_pin(clave,'ALTA-23','Ana Pérez','0123')<>'cerrada'
    OR public.club_ingresar(tel,'0123') IS NOT NULL
    OR public.club_emitir_codigo('3830000028','ALTA-23',prueba1,'test')
    THEN RAISE EXCEPTION 'Solicitud sin verificar'; END IF;
  IF NOT public.club_emitir_codigo(tel,'ALTA-23',prueba1,'test') OR
     public.club_emitir_codigo(tel,'ALTA-23',prueba2,'test')
    THEN RAISE EXCEPTION 'Espera entre envíos'; END IF;
  IF public.club_verificar_codigo(otra,'ALTA-23',prueba1)<>'cerrada' OR
     public.club_verificar_codigo(clave,'ALTA-23',prueba2)<>'incorrecto'
    THEN RAISE EXCEPTION 'Navegador o código incorrectos'; END IF;
  UPDATE public.puntos_solicitudes_pin SET emitido_en=now()-interval '11 minutes' WHERE telefono=tel;
  IF public.club_verificar_codigo(clave,'ALTA-23',prueba1)<>'vencido' THEN RAISE EXCEPTION 'Código vencido'; END IF;
  IF NOT public.club_emitir_codigo(tel,'ALTA-23',prueba2,'test') THEN RAISE EXCEPTION 'Reenvío'; END IF;
  IF public.club_verificar_codigo(clave,'ALTA-23',prueba1)<>'incorrecto' THEN RAISE EXCEPTION 'Código reemplazado'; END IF;
  IF public.club_verificar_codigo(clave,'ALTA-23',prueba2)<>'verificada' THEN RAISE EXCEPTION 'Verificación'; END IF;
  IF public.club_verificar_codigo(clave,'ALTA-23',prueba2)<>'cerrada'
    OR public.club_completar_pin(otra,'ALTA-23','Ana Pérez','0123')<>'cerrada'
    OR public.club_emitir_codigo(tel,'ALTA-23',prueba1,'test')
    THEN RAISE EXCEPTION 'Reutilización'; END IF;
  IF public.club_completar_pin(clave,'ALTA-23',NULL,'0123')<>'nombre' THEN RAISE EXCEPTION 'Falta nombre'; END IF;
  IF public.club_completar_pin(clave,'ALTA-23','Ana Pérez','0123')<>'ok' THEN RAISE EXCEPTION 'Registro'; END IF;
  IF public.club_completar_pin(clave,'ALTA-23','Otro','7777')<>'cerrada' THEN RAISE EXCEPTION 'Doble alta'; END IF;
  version_previa:=public.club_ingresar(tel,'0123');
  IF version_previa IS NULL THEN RAISE EXCEPTION 'Falta PIN inicial'; END IF;
  PERFORM public.club_iniciar_verificacion(tel,'RECU-24',otra);
  PERFORM public.club_emitir_codigo(tel,'RECU-24',prueba1,'test');
  PERFORM public.club_verificar_codigo(otra,'RECU-24',prueba1);
  IF public.club_ingresar(tel,'0123') IS DISTINCT FROM version_previa OR
     public.club_estado_verificacion(otra)->>'recuperacion' IS DISTINCT FROM 'true'
     THEN RAISE EXCEPTION 'Cambio prematuro'; END IF;
  IF public.club_completar_pin(otra,'RECU-24','Otro','7777')<>'ok' THEN RAISE EXCEPTION 'Recuperación'; END IF;
  IF public.club_ingresar(tel,'0123') IS NOT NULL OR public.club_ingresar(tel,'7777') IS NULL
    OR EXISTS (SELECT FROM public.puntos_cuentas WHERE telefono=tel AND (version_pin=version_previa OR nombre<>'Ana Pérez'))
    THEN RAISE EXCEPTION 'Revocación o nombre incorrectos'; END IF;
  PERFORM public.club_iniciar_verificacion(tel,'CADU-25',clave);
  PERFORM public.club_emitir_codigo(tel,'CADU-25',prueba1,'test');
  PERFORM public.club_verificar_codigo(clave,'CADU-25',prueba1);
  UPDATE public.puntos_solicitudes_pin SET verificado_en=now()-interval '6 minutes' WHERE codigo='CADU-25';
  IF public.club_completar_pin(clave,'CADU-25',NULL,'5555')<>'cerrada' THEN RAISE EXCEPTION 'Autorización vencida'; END IF;
  PERFORM public.club_iniciar_verificacion('3830000028','FALL-26',otra);
  PERFORM public.club_emitir_codigo('3830000028','FALL-26',prueba1,'test');
  FOR i IN 1..5 LOOP
    PERFORM public.club_verificar_codigo(otra,'FALL-26',prueba2);
  END LOOP;
  IF public.club_verificar_codigo(otra,'FALL-26',prueba1)<>'cerrada' THEN RAISE EXCEPTION 'Límite de intentos'; END IF;
END $$;
ROLLBACK;
