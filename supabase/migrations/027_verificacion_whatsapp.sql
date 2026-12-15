-- Requiere 024 y 026. Ninguna solicitud conserva un PIN propuesto.
BEGIN;
DROP FUNCTION public.club_solicitar_acceso(text,text,text,text,boolean);
DROP FUNCTION public.solicitar_pin_cliente(text,text,text,text);
DROP FUNCTION public.activar_solicitud_pin(text,text);
DROP FUNCTION public.fijar_pin_admin(text,text,text,text,boolean);

ALTER TABLE public.puntos_solicitudes_pin
  DROP COLUMN pin_hash,
  ADD COLUMN navegador text,
  ADD COLUMN prueba text,
  ADD COLUMN emitido_en timestamptz,
  ADD COLUMN verificado_en timestamptz,
  ADD COLUMN envios int NOT NULL DEFAULT 0,
  ADD COLUMN fallos int NOT NULL DEFAULT 0;
UPDATE public.puntos_solicitudes_pin SET estado='rechazada' WHERE estado='pendiente';
CREATE UNIQUE INDEX club_navegador ON public.puntos_solicitudes_pin(navegador) WHERE navegador IS NOT NULL;

-- codigo es la referencia pública que se envía al chat. La prueba es el
-- HMAC del OTP de respuesta. El navegador conserva un secreto diferente.
CREATE FUNCTION public.club_iniciar_verificacion(tel text, referencia text, huella text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE c public.puntos_cuentas;
BEGIN
  IF tel IS NULL OR tel !~ '^[0-9]{10}$' OR referencia IS NULL OR referencia !~ '^[A-Z0-9]{4}-[0-9]{2}$'
    OR huella IS NULL OR huella !~ '^[a-f0-9]{64}$' THEN RAISE EXCEPTION 'DATOS_INVALIDOS'; END IF;
  SELECT * INTO STRICT c FROM public.obtener_puntos_cuenta(tel);
  IF (SELECT count(*) FROM public.puntos_solicitudes_pin WHERE telefono=tel AND creado_en>now()-interval '10 minutes')>=3
    OR EXISTS(SELECT FROM public.puntos_solicitudes_pin WHERE telefono=tel AND estado='pendiente'
      AND (verificado_en>now()-interval '5 minutes' OR (verificado_en IS NULL AND emitido_en>now()-interval '10 minutes')))
    THEN RAISE EXCEPTION 'LIMITE'; END IF;
  UPDATE public.puntos_solicitudes_pin SET estado='rechazada', navegador=NULL, prueba=NULL
    WHERE telefono=tel AND estado='pendiente';
  INSERT INTO public.puntos_solicitudes_pin(telefono,codigo,navegador,recuperacion)
    VALUES(tel,referencia,huella,c.pin_hash IS NOT NULL);
END $$;

CREATE OR REPLACE FUNCTION public.club_solicitudes() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT coalesce(jsonb_agg(f ORDER BY f."creadoEn"),'[]'::jsonb) FROM (
    SELECT s.id,s.telefono,s.codigo,s.recuperacion,s.creado_en AS "creadoEn",s.emitido_en AS "emitidoEn",s.envios
    FROM public.puntos_solicitudes_pin s
    WHERE estado='pendiente' AND verificado_en IS NULL AND creado_en>now()-interval '24 hours'
    ORDER BY s.emitido_en NULLS FIRST,s.creado_en LIMIT 100
  ) f
$$;

-- Se devuelve solo el paso público. Los plazos se calculan en la misma base
-- que valida el código y consume la autorización.
CREATE FUNCTION public.club_estado_verificacion(huella text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT jsonb_build_object('telefono',telefono,'codigo',codigo) ||
    CASE WHEN verificado_en IS NULL THEN jsonb_build_object('estado','pendiente')
      ELSE jsonb_build_object('estado','verificada','recuperacion',recuperacion) END
  FROM public.puntos_solicitudes_pin
  WHERE navegador=huella AND estado='pendiente' AND creado_en>now()-interval '24 hours'
    AND (verificado_en IS NULL OR verificado_en>now()-interval '5 minutes')
$$;

CREATE FUNCTION public.club_cancelar_verificacion(huella text,referencia text) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
  UPDATE public.puntos_solicitudes_pin SET estado='rechazada',prueba=NULL,navegador=NULL
    WHERE navegador=huella AND codigo=referencia AND estado='pendiente'
$$;

CREATE FUNCTION public.club_emitir_codigo(tel text, referencia text, resumen text, actor text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  IF resumen IS NULL OR resumen !~ '^[a-f0-9]{64}$' OR nullif(trim(actor),'') IS NULL THEN RETURN false; END IF;
  UPDATE public.puntos_solicitudes_pin
    SET prueba=resumen,emitido_en=clock_timestamp(),envios=envios+1,activado_por=left(actor,80)
    WHERE telefono=tel AND codigo=referencia AND estado='pendiente' AND verificado_en IS NULL
      AND navegador IS NOT NULL AND creado_en>now()-interval '24 hours'
      AND (emitido_en IS NULL OR emitido_en<=now()-interval '1 minute') AND envios<3 AND fallos<5;
  RETURN FOUND;
END $$;

-- Un intento equivocado se confirma en la misma transacción, incluso el quinto.
CREATE FUNCTION public.club_verificar_codigo(huella text, referencia text, resumen text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE s public.puntos_solicitudes_pin;
BEGIN
  SELECT * INTO s FROM public.puntos_solicitudes_pin WHERE navegador=huella AND codigo=referencia
    AND estado='pendiente' AND verificado_en IS NULL AND creado_en>now()-interval '24 hours' FOR UPDATE;
  IF NOT FOUND THEN RETURN 'cerrada'; END IF;
  IF s.prueba IS NULL OR s.emitido_en IS NULL OR s.emitido_en<=clock_timestamp()-interval '10 minutes' THEN RETURN 'vencido'; END IF;
  IF s.prueba IS DISTINCT FROM resumen THEN
    UPDATE public.puntos_solicitudes_pin SET fallos=fallos+1,
      estado=CASE WHEN fallos>=4 THEN 'rechazada' ELSE estado END,
      prueba=CASE WHEN fallos>=4 THEN NULL ELSE prueba END WHERE id=s.id;
    RETURN CASE WHEN s.fallos>=4 THEN 'cerrada' ELSE 'incorrecto' END;
  END IF;
  UPDATE public.puntos_solicitudes_pin SET prueba=NULL,verificado_en=clock_timestamp() WHERE id=s.id;
  RETURN 'verificada';
END $$;

CREATE FUNCTION public.club_completar_pin(huella text, referencia text, nombre_cliente text, pin text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE s public.puntos_solicitudes_pin; c public.puntos_cuentas; h text:=public.hash_pin_puntos(pin);
BEGIN
  IF h IS NULL THEN RETURN 'invalido'; END IF;
  SELECT * INTO c FROM public.puntos_cuentas WHERE telefono=(
    SELECT telefono FROM public.puntos_solicitudes_pin WHERE navegador=huella AND codigo=referencia
  ) FOR UPDATE;
  IF NOT FOUND THEN RETURN 'cerrada'; END IF;
  SELECT * INTO s FROM public.puntos_solicitudes_pin WHERE navegador=huella AND codigo=referencia
    AND telefono=c.telefono AND estado='pendiente' FOR UPDATE;
  IF NOT FOUND OR s.verificado_en IS NULL OR s.verificado_en<=clock_timestamp()-interval '5 minutes'
    OR s.recuperacion<>(c.pin_hash IS NOT NULL) THEN RETURN 'cerrada'; END IF;
  IF NOT s.recuperacion AND length(trim(coalesce(nombre_cliente,''))) NOT BETWEEN 2 AND 60 THEN RETURN 'nombre'; END IF;
  UPDATE public.puntos_solicitudes_pin SET estado='aprobada',activado_en=clock_timestamp(),navegador=NULL,
    nombre=CASE WHEN NOT s.recuperacion THEN trim(nombre_cliente) END WHERE id=s.id;
  -- rotar_pin invalida las sesiones y otras solicitudes.
  UPDATE public.puntos_cuentas SET pin_hash=h,pin_creado_en=now(),pin_fijado_en=now(),
    pin_fijado_por='Titular por WhatsApp',actualizado_en=now(),
    nombre=CASE WHEN s.recuperacion THEN nombre ELSE trim(nombre_cliente) END WHERE telefono=c.telefono;
  RETURN 'ok';
END $$;

REVOKE ALL ON FUNCTION public.club_estado_verificacion(text),public.club_cancelar_verificacion(text,text),
 public.club_iniciar_verificacion(text,text,text),public.club_emitir_codigo(text,text,text,text),
 public.club_verificar_codigo(text,text,text),public.club_completar_pin(text,text,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.club_estado_verificacion(text),public.club_cancelar_verificacion(text,text),
 public.club_iniciar_verificacion(text,text,text),public.club_emitir_codigo(text,text,text,text),
 public.club_verificar_codigo(text,text,text),public.club_completar_pin(text,text,text,text) TO service_role;
NOTIFY pgrst,'reload schema';
COMMIT;
