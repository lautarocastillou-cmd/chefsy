BEGIN;
DO $$
DECLARE
  tel constant text:='3830000031';
  clave constant text:=repeat('a',64);
  otra constant text:=repeat('b',64);
BEGIN
  IF current_database()<>'chefsy_test' THEN RAISE EXCEPTION 'Solo base aislada'; END IF;
  PERFORM public.club_iniciar_verificacion(tel,'AUTZ-31',clave);
  IF public.club_autorizar_solicitud('3830000032','AUTZ-31','test')
    OR public.club_autorizar_solicitud(tel,'AUTZ-99','test')
    THEN RAISE EXCEPTION 'Autorización con datos ajenos'; END IF;
  IF NOT public.club_autorizar_solicitud(tel,'AUTZ-31','admin-test')
    OR public.club_estado_verificacion(clave)->>'estado' IS DISTINCT FROM 'verificada'
    OR public.club_autorizar_solicitud(tel,'AUTZ-31','admin-test')
    THEN RAISE EXCEPTION 'Autorización o reutilización'; END IF;
  IF public.club_completar_pin(clave,'AUTZ-31','Ana Pérez','0123')<>'ok'
    THEN RAISE EXCEPTION 'Registro tras autorizar'; END IF;
  PERFORM public.club_iniciar_verificacion(tel,'AUTZ-32',otra);
  PERFORM public.club_cancelar_verificacion(otra,'AUTZ-32');
  IF public.club_autorizar_solicitud(tel,'AUTZ-32','admin-test')
    THEN RAISE EXCEPTION 'Autorización tras cancelar'; END IF;
  PERFORM public.club_iniciar_verificacion(tel,'AUTZ-33',otra);
  UPDATE public.puntos_solicitudes_pin SET creado_en=now()-interval '25 hours' WHERE codigo='AUTZ-33';
  IF public.club_autorizar_solicitud(tel,'AUTZ-33','admin-test')
    THEN RAISE EXCEPTION 'Autorización vencida'; END IF;
END $$;
ROLLBACK;
