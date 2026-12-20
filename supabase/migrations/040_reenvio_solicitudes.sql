-- Requiere 034. No despertar automáticamente solicitudes vencidas antes del despliegue.
BEGIN;
ALTER TABLE public.puntos_solicitudes_pin
  ADD COLUMN IF NOT EXISTS cola_extendida boolean,
  ADD COLUMN IF NOT EXISTS reencolado_en timestamptz;
ALTER TABLE public.puntos_solicitudes_pin ALTER COLUMN cola_extendida SET DEFAULT true;

CREATE OR REPLACE FUNCTION public.club_reencolar_admin(solicitud uuid, referencia text, intentos integer)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  UPDATE public.puntos_solicitudes_pin s
  SET envio_bot='cola', prueba=NULL, emitido_en=NULL, cola_extendida=true, reencolado_en=now()
  WHERE s.id=solicitud AND s.codigo=referencia AND s.envios=intentos AND s.envios<4
    AND s.estado='pendiente' AND s.verificado_en IS NULL AND s.navegador IS NOT NULL
    AND s.creado_en>now()-interval '24 hours'
    AND (s.reencolado_en IS NULL OR s.reencolado_en<=now()-interval '1 minute')
    AND (s.envio_bot='cola' OR (s.envio_bot='enviado' AND s.emitido_en<=now()-interval '1 minute')
      OR (s.envio_bot='enviando' AND s.emitido_en<=now()-interval '90 seconds'))
    AND EXISTS (SELECT FROM public.puntos_cuentas c WHERE c.telefono=s.telefono
      AND s.recuperacion=(c.pin_hash IS NOT NULL))
    AND (s.pedido_id IS NULL OR EXISTS (SELECT FROM public.pedidos p WHERE p.id=s.pedido_id
      AND p.estado IS DISTINCT FROM 'cancelado' AND public.normalizar_telefono(p.telefono)=s.telefono));
  RETURN FOUND;
END $$;
REVOKE ALL ON FUNCTION public.club_reencolar_admin(uuid,text,integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.club_reencolar_admin(uuid,text,integer) TO service_role;

CREATE OR REPLACE FUNCTION public.club_reservar_enlace(resumen text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE s public.puntos_solicitudes_pin;
BEGIN
  IF resumen IS NULL OR resumen !~ '^[a-f0-9]{64}$' THEN RETURN NULL; END IF;
  SELECT q.* INTO s FROM public.puntos_solicitudes_pin q
  WHERE q.estado='pendiente' AND q.verificado_en IS NULL AND q.navegador IS NOT NULL
    AND q.creado_en>now()-interval '24 hours'
    AND (q.cola_extendida OR q.creado_en>now()-interval '10 minutes')
    AND (q.envios<3 OR (q.envios=3 AND q.envio_bot='cola' AND q.reencolado_en IS NOT NULL))
    AND (q.envio_bot='cola' OR (q.envio_bot='enviando' AND q.emitido_en<=now()-interval '90 seconds'))
    AND EXISTS (SELECT FROM public.puntos_cuentas c WHERE c.telefono=q.telefono
      AND q.recuperacion=(c.pin_hash IS NOT NULL))
    AND (q.pedido_id IS NULL OR EXISTS (SELECT FROM public.pedidos p WHERE p.id=q.pedido_id
      AND p.estado IS DISTINCT FROM 'cancelado' AND public.normalizar_telefono(p.telefono)=q.telefono))
  ORDER BY q.reencolado_en DESC NULLS LAST, q.creado_en LIMIT 1 FOR UPDATE OF q SKIP LOCKED;
  IF NOT FOUND THEN RETURN NULL; END IF;
  UPDATE public.puntos_solicitudes_pin SET envio_bot='enviando', prueba=resumen,
    emitido_en=clock_timestamp(), envios=envios+1, activado_por='Bot del local' WHERE id=s.id;
  RETURN jsonb_build_object('telefono',s.telefono,'referencia',s.codigo,'recuperacion',s.recuperacion);
END $$;

CREATE OR REPLACE FUNCTION public.club_solicitudes() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT coalesce(jsonb_agg(f ORDER BY f."creadoEn" DESC),'[]'::jsonb) FROM (
    SELECT id,telefono,codigo,recuperacion,creado_en AS "creadoEn",pedido_id AS "pedidoId",envios,
      CASE WHEN envio_bot='enviando' AND emitido_en<=now()-interval '90 seconds' THEN 'fallido'
        WHEN envio_bot='cola' AND cola_extendida IS NOT TRUE AND creado_en<=now()-interval '10 minutes' THEN 'pausado'
        WHEN envio_bot='enviado' AND emitido_en<=now()-interval '10 minutes' THEN 'vencido'
        ELSE envio_bot END AS envio
    FROM public.puntos_solicitudes_pin WHERE estado='pendiente' AND verificado_en IS NULL
      AND navegador IS NOT NULL AND creado_en>now()-interval '24 hours'
    ORDER BY creado_en DESC LIMIT 100
  ) f
$$;
COMMIT;
