-- Requiere 031. Las solicitudes viejas no deben disparar envíos al desplegar.
BEGIN;
ALTER TABLE public.puntos_solicitudes_pin ADD COLUMN IF NOT EXISTS envio_bot text;
UPDATE public.puntos_solicitudes_pin SET estado='rechazada', navegador=NULL, prueba=NULL
 WHERE estado='pendiente' AND envio_bot IS NULL;
ALTER TABLE public.puntos_solicitudes_pin ALTER COLUMN envio_bot SET DEFAULT 'cola';
CREATE INDEX IF NOT EXISTS club_cola ON public.puntos_solicitudes_pin(creado_en)
 WHERE estado='pendiente' AND verificado_en IS NULL;

DROP FUNCTION IF EXISTS public.club_autorizar_solicitud(text,text,text);
DROP FUNCTION IF EXISTS public.club_verificar_codigo(text,text,text);
DROP FUNCTION IF EXISTS public.club_emitir_codigo(text,text,text,text);

-- La reserva vence si el proceso pierde conexión antes de confirmar el envío.
CREATE OR REPLACE FUNCTION public.club_reservar_enlace(resumen text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE s public.puntos_solicitudes_pin;
BEGIN
 IF resumen IS NULL OR resumen !~ '^[a-f0-9]{64}$' THEN RETURN NULL; END IF;
 SELECT * INTO s FROM public.puntos_solicitudes_pin
 WHERE estado='pendiente' AND verificado_en IS NULL AND navegador IS NOT NULL
 AND creado_en>now()-interval '10 minutes' AND envios<3
 AND (envio_bot='cola' OR (envio_bot='enviando' AND emitido_en<=now()-interval '90 seconds'))
 AND (pedido_id IS NULL OR EXISTS(SELECT FROM public.pedidos p WHERE p.id=pedido_id
   AND p.estado IS DISTINCT FROM 'cancelado' AND public.normalizar_telefono(p.telefono)=puntos_solicitudes_pin.telefono))
 ORDER BY creado_en LIMIT 1 FOR UPDATE SKIP LOCKED;
 IF NOT FOUND THEN RETURN NULL; END IF;
 UPDATE public.puntos_solicitudes_pin SET envio_bot='enviando',prueba=resumen,
   emitido_en=clock_timestamp(),envios=envios+1,activado_por='Bot del local' WHERE id=s.id;
 RETURN jsonb_build_object('telefono',s.telefono,'referencia',s.codigo,'recuperacion',s.recuperacion);
END $$;

CREATE OR REPLACE FUNCTION public.club_confirmar_envio(referencia text,resumen text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE tel text;
BEGIN
 UPDATE public.puntos_solicitudes_pin SET envio_bot='enviado'
 WHERE codigo=referencia AND estado='pendiente' AND envio_bot='enviando' AND prueba=resumen
 RETURNING telefono INTO tel;
 IF FOUND THEN
   INSERT INTO public.mensajes_bot(telefono,referencia,texto,origen,actor)
   VALUES(tel,referencia,'Enlace de Chefsitos enviado por WhatsApp','bot','Bot del local');
 END IF;
END $$;

CREATE OR REPLACE FUNCTION public.club_reenviar_enlace(huella text, referencia text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 UPDATE public.puntos_solicitudes_pin SET envio_bot='cola',prueba=NULL,emitido_en=NULL
 WHERE codigo=referencia AND navegador=huella AND estado='pendiente' AND verificado_en IS NULL
 AND envio_bot='enviado' AND envios<3 AND emitido_en<=now()-interval '1 minute'
 AND creado_en>now()-interval '10 minutes';
 RETURN FOUND;
END $$;

CREATE OR REPLACE FUNCTION public.club_estado_verificacion(huella text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT jsonb_build_object('telefono',telefono,'codigo',codigo) ||
 CASE WHEN verificado_en IS NULL THEN jsonb_build_object('estado','pendiente','enviado',envio_bot='enviado',
   'fallido',envio_bot='enviando' AND envios>=3 AND emitido_en<=now()-interval '90 seconds',
   'reenviar',envio_bot='enviado' AND envios<3 AND emitido_en<=now()-interval '1 minute' AND creado_en>now()-interval '10 minutes')
 ELSE jsonb_build_object('estado','verificada','recuperacion',recuperacion,'nombre',nombre) END
 FROM public.puntos_solicitudes_pin WHERE navegador=huella AND estado='pendiente'
 AND CASE WHEN verificado_en IS NULL THEN coalesce(emitido_en,creado_en)>now()-interval '10 minutes'
 ELSE verificado_en>now()-interval '5 minutes' END
$$;

CREATE OR REPLACE FUNCTION public.club_abrir_alta(referencia text,resumen text,huella text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE s public.puntos_solicitudes_pin; c public.puntos_cuentas;
BEGIN
 SELECT * INTO c FROM public.puntos_cuentas WHERE telefono=(
   SELECT telefono FROM public.puntos_solicitudes_pin WHERE codigo=referencia
 ) FOR UPDATE;
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT * INTO s FROM public.puntos_solicitudes_pin WHERE codigo=referencia AND telefono=c.telefono
 AND estado='pendiente' AND verificado_en IS NULL AND prueba=resumen AND envio_bot IN ('enviando','enviado')
 AND emitido_en>clock_timestamp()-interval '10 minutes' FOR UPDATE;
 IF NOT FOUND OR huella IS NULL OR huella !~ '^[a-f0-9]{64}$' THEN RETURN NULL; END IF;
 IF s.pedido_id IS NOT NULL AND NOT EXISTS(SELECT FROM public.pedidos WHERE id=s.pedido_id
   AND estado IS DISTINCT FROM 'cancelado' AND public.normalizar_telefono(telefono)=c.telefono) THEN RETURN NULL; END IF;
 IF s.recuperacion<>(c.pin_hash IS NOT NULL) THEN
   UPDATE public.puntos_solicitudes_pin SET estado='rechazada',navegador=NULL,prueba=NULL WHERE id=s.id;
   RETURN jsonb_build_object('estado','ingresar','telefono',c.telefono);
 END IF;
 UPDATE public.puntos_solicitudes_pin SET navegador=huella,verificado_en=clock_timestamp(),prueba=NULL WHERE id=s.id;
 RETURN public.club_estado_verificacion(huella);
END $$;

CREATE OR REPLACE FUNCTION public.club_solicitudes() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT coalesce(jsonb_agg(f ORDER BY f."creadoEn"),'[]'::jsonb) FROM (
   SELECT id,telefono,codigo,recuperacion,creado_en AS "creadoEn",pedido_id AS "pedidoId",
     CASE WHEN envio_bot='enviando' AND envios>=3 AND emitido_en<=now()-interval '90 seconds'
       THEN 'fallido' ELSE envio_bot END AS envio
   FROM public.puntos_solicitudes_pin WHERE estado='pendiente' AND verificado_en IS NULL
     AND coalesce(emitido_en,creado_en)>now()-interval '10 minutes'
   ORDER BY creado_en LIMIT 100
 ) f
$$;

REVOKE ALL ON FUNCTION public.club_reservar_enlace(text),public.club_confirmar_envio(text,text),
 public.club_reenviar_enlace(text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.club_reservar_enlace(text),public.club_confirmar_envio(text,text),
 public.club_reenviar_enlace(text,text) TO service_role;
NOTIFY pgrst,'reload schema';
COMMIT;
