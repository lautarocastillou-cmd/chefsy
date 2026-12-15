-- Requiere 027/028. Autorización directa por el local desde el enlace que el
-- cliente incluye en su mensaje de WhatsApp. La sesión de administrador la
-- verifica el servidor antes de llamar; esta función solo deja la solicitud
-- verificada, igual que club_verificar_codigo con el código correcto, para
-- que el titular fije su PIN en su navegador (ventana de 5 minutos).
BEGIN;
CREATE OR REPLACE FUNCTION public.club_autorizar_solicitud(tel text, referencia text, actor text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  IF tel IS NULL OR tel !~ '^[0-9]{10}$' OR referencia IS NULL OR referencia !~ '^[A-Z0-9]{4}-[0-9]{2}$'
    OR nullif(trim(actor),'') IS NULL THEN RETURN false; END IF;
  UPDATE public.puntos_solicitudes_pin
    SET prueba=NULL,verificado_en=clock_timestamp(),activado_por=left(actor,80)
    WHERE telefono=tel AND codigo=referencia AND estado='pendiente' AND verificado_en IS NULL
      AND navegador IS NOT NULL AND creado_en>now()-interval '24 hours';
  RETURN FOUND;
END $$;
REVOKE ALL ON FUNCTION public.club_autorizar_solicitud(text,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.club_autorizar_solicitud(text,text,text) TO service_role;
NOTIFY pgrst,'reload schema';
COMMIT;
