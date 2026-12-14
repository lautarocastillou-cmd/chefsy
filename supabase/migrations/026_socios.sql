-- Requiere 024. El origen del alta es independiente de la activación posterior.
BEGIN;
ALTER TABLE chefsy_club.socios ADD COLUMN IF NOT EXISTS alta_por text;
CREATE INDEX IF NOT EXISTS club_altas ON public.puntos_cuentas(creado_en DESC,telefono);
CREATE INDEX IF NOT EXISTS club_solicitud_reciente ON public.puntos_solicitudes_pin(telefono,creado_en DESC);

CREATE OR REPLACE FUNCTION public.club_alta_manual(tel text, cliente text, actor text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE num text;
BEGIN
 IF tel IS NULL OR tel !~ '^[0-9]{10}$' OR length(trim(coalesce(cliente,''))) NOT BETWEEN 2 AND 60
   OR nullif(trim(actor),'') IS NULL THEN RAISE EXCEPTION 'DATOS_INVALIDOS'; END IF;
 INSERT INTO public.puntos_cuentas(telefono,nombre) VALUES(tel,trim(cliente))
 ON CONFLICT (telefono) DO NOTHING;
 IF NOT FOUND THEN RAISE EXCEPTION 'SOCIO_EXISTENTE'; END IF;
 -- El trigger club_alta ya generó el número. No asignar PIN, verificación ni saldo.
 UPDATE chefsy_club.socios SET alta_por=actor WHERE telefono=tel RETURNING numero INTO STRICT num;
 INSERT INTO chefsy_club.eventos(actor,concepto,nota) VALUES(actor,'Alta manual '||num,'Socio creado sin código de activación');
 RETURN num;
END $$;

CREATE OR REPLACE FUNCTION public.club_buscar_socios(buscar text, pagina int, filtro text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 WITH q AS (
   SELECT translate(lower(trim(buscar)),'áéíóúü','aeiouu') texto,
     CASE WHEN buscar ~ '^[+0-9 ().-]+$' THEN coalesce(public.normalizar_telefono(buscar),regexp_replace(buscar,'[^0-9]','','g')) END tel
 ), coincidencias AS MATERIALIZED (
   SELECT a.telefono,a.creado_en
   FROM public.puntos_cuentas a JOIN chefsy_club.socios s USING(telefono) CROSS JOIN q
   WHERE (q.texto='' OR strpos(translate(lower(a.nombre),'áéíóúü','aeiouu'),q.texto)>0
     OR (q.texto<>'' AND a.nombre IS NULL AND EXISTS (
       SELECT FROM public.puntos_solicitudes_pin sp WHERE sp.telefono=a.telefono
         AND sp.estado='pendiente' AND sp.creado_en>now()-interval '24 hours'
         AND strpos(translate(lower(sp.nombre),'áéíóúü','aeiouu'),q.texto)>0))
     OR strpos(s.numero,upper(q.texto))>0 OR (q.tel<>'' AND strpos(a.telefono,q.tel)>0)
     OR (q.texto LIKE 'chefsy:%' AND q.texto='chefsy:'||s.codigo::text AND EXISTS (
       SELECT FROM chefsy_club.reglas WHERE config->>'activo'='true' AND config#>>'{opciones,qr}'='true')))
   AND CASE filtro WHEN 'manual' THEN s.alta_por IS NOT NULL
     WHEN 'sinPin' THEN a.pin_hash IS NULL
     WHEN 'pendiente' THEN EXISTS (SELECT FROM public.puntos_solicitudes_pin x WHERE x.telefono=a.telefono
       AND x.estado='pendiente' AND x.creado_en>now()-interval '24 hours')
     ELSE true END
 ), hoja AS MATERIALIZED (
   SELECT * FROM coincidencias ORDER BY creado_en DESC,telefono LIMIT 40 OFFSET pagina*40
 ), filas AS (
   SELECT s.numero,a.telefono,a.nombre,a.creado_en AS desde,s.alta_por AS "altaPor",s.verificado,
     a.pin_hash IS NOT NULL AS "tienePin",
     (SELECT coalesce(sum(m.puntos),0) FROM public.puntos_movimientos m WHERE m.telefono=a.telefono) saldo,
     (SELECT x.nombre FROM public.puntos_solicitudes_pin x WHERE x.telefono=a.telefono
       AND x.estado='pendiente' AND x.creado_en>now()-interval '24 hours' ORDER BY x.creado_en DESC LIMIT 1) AS "nombrePendiente",
     EXISTS(SELECT FROM public.puntos_solicitudes_pin x WHERE x.telefono=a.telefono
       AND x.estado='pendiente' AND x.creado_en>now()-interval '24 hours') pendiente
   FROM hoja JOIN public.puntos_cuentas a USING(telefono) JOIN chefsy_club.socios s USING(telefono)
 )
 SELECT jsonb_build_object('total',(SELECT count(*) FROM coincidencias),
   'socios',coalesce(jsonb_agg(f ORDER BY f.desde DESC,f.telefono),'[]')) FROM filas f
$$;

CREATE OR REPLACE FUNCTION public.club_detalle_socio(num text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 WITH persona AS MATERIALIZED (
   SELECT s.numero,s.telefono,a.nombre,a.creado_en AS desde,s.alta_por AS "altaPor",s.verificado,
     a.pin_hash IS NOT NULL AS "tienePin",a.pin_fijado_en AS "pinFecha",a.pin_fijado_por AS "pinActor",
     s.cumple,r.numero AS "invitadoPor"
   FROM chefsy_club.socios s JOIN public.puntos_cuentas a USING(telefono)
   LEFT JOIN chefsy_club.socios r ON r.telefono=s.invitado_por WHERE s.numero=num
 ), mov AS MATERIALIZED (
   SELECT m.* FROM public.puntos_movimientos m JOIN persona USING(telefono)
 ), compras AS MATERIALIZED (
   -- Mismos criterios que chefsy_club.compras, acotando el libro antes de leer pedidos.
   SELECT p.total,p.productos::jsonb productos,(p.created_at::timestamptz AT TIME ZONE 'America/Argentina/Buenos_Aires')::date dia
   FROM (SELECT pedido_id,telefono FROM mov WHERE concepto IN ('pedido','cancelacion')
     GROUP BY pedido_id,telefono HAVING sum(puntos)>0) m JOIN public.pedidos p ON p.id=m.pedido_id
   WHERE m.telefono=public.normalizar_telefono(p.telefono) AND p.estado='entregado'
     AND p.total>0 AND NOT coalesce(p.es_prueba,false) AND p."metodoPago" IS DISTINCT FROM 'puntos'
 )
 SELECT to_jsonb(f)||jsonb_build_object(
   'solicitud',(SELECT jsonb_build_object('estado',CASE WHEN x.estado='pendiente' AND x.creado_en<=now()-interval '24 hours'
       THEN 'vencida' ELSE x.estado END,'fecha',x.creado_en,'recuperacion',x.recuperacion,'nombre',x.nombre)
     FROM public.puntos_solicitudes_pin x WHERE x.telefono=f.telefono ORDER BY creado_en DESC LIMIT 1),
   'compras',t.cantidad,'ultima',t.ultima,'consumo',t.consumo,'ticket',t.ticket,
   'nivel',chefsy_club.nivel(c.config,t.cantidad),
   'invitados',(SELECT count(*) FROM chefsy_club.socios WHERE invitado_por=f.telefono),
   'logros',(SELECT count(*) FROM chefsy_club.bonos WHERE telefono=f.telefono AND NOT anulado AND tipo<>'nivel'),
   'favorito',(SELECT item->>'nombre' FROM compras CROSS JOIN LATERAL jsonb_array_elements(
     CASE WHEN jsonb_typeof(productos)='array' THEN productos ELSE '[]'::jsonb END) item GROUP BY 1 ORDER BY count(*) DESC,1 LIMIT 1),
   'saldo',(SELECT coalesce(sum(puntos),0) FROM mov),
   'ganados',(SELECT coalesce(sum(puntos),0) FROM mov WHERE puntos>0 AND concepto<>'canje_revertido'),
   'canjeados',(SELECT coalesce(-sum(puntos),0) FROM mov WHERE concepto IN ('canje','canje_revertido')),
   'actividad',(SELECT coalesce(jsonb_agg(h ORDER BY h.fecha DESC),'[]') FROM (
      SELECT creado_en AS fecha,concepto,puntos FROM mov ORDER BY creado_en DESC LIMIT 8) h)
 ) FROM persona f CROSS JOIN chefsy_club.reglas c CROSS JOIN (
   SELECT count(*) cantidad,max(dia) ultima,coalesce(sum(total),0) consumo,coalesce(round(avg(total)),0) ticket FROM compras
 ) t
$$;

REVOKE ALL ON FUNCTION public.club_alta_manual(text,text,text),public.club_buscar_socios(text,int,text),
 public.club_detalle_socio(text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.club_alta_manual(text,text,text),public.club_buscar_socios(text,int,text),
 public.club_detalle_socio(text) TO service_role;
NOTIFY pgrst,'reload schema';
COMMIT;
