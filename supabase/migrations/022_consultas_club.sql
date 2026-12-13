BEGIN;
-- La consulta inicial conserva el resumen de 018, pero no devuelve las diez versiones ni las fichas enriquecidas.
CREATE OR REPLACE FUNCTION public.club_consulta(seccion text,buscar text,pagina int) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE cfg chefsy_club.reglas; encontrados jsonb; cantidad bigint; d jsonb; hoy date:=(now() AT TIME ZONE 'America/Argentina/Buenos_Aires')::date;
BEGIN
 IF seccion='versiones' THEN
   RETURN jsonb_build_object('versiones',(SELECT coalesce(jsonb_agg(v),'[]') FROM (SELECT fecha,actor,nota,detalle FROM chefsy_club.eventos WHERE detalle IS NOT NULL ORDER BY fecha DESC LIMIT 10) v));
 END IF;
 IF seccion='socios' THEN
   SELECT * INTO cfg FROM chefsy_club.reglas;
 WITH resultados AS MATERIALIZED (
   SELECT p.* FROM chefsy_club.padron p JOIN chefsy_club.socios s USING(telefono)
   WHERE buscar='' OR strpos(lower(concat_ws(' ',p.numero,p.nombre,p.telefono)),lower(buscar))>0
   OR (cfg.config->>'activo'='true' AND cfg.config#>>'{opciones,qr}'='true' AND buscar='chefsy:'||s.codigo::text)
 )
 SELECT (SELECT count(*) FROM resultados), (SELECT coalesce(jsonb_agg(to_jsonb(f)-'objetivo'-'desde'),'[]')
   FROM (SELECT * FROM resultados ORDER BY ultima DESC NULLS LAST,numero LIMIT 40 OFFSET pagina*40) f)
 INTO cantidad,encontrados;
   d:=jsonb_build_object('socios',encontrados);
   RETURN jsonb_build_object('total',cantidad,'socios',(SELECT coalesce(jsonb_agg(j||jsonb_build_object('consumo',t.consumo,'ticket',t.ticket,'invitados',(SELECT count(*) FROM chefsy_club.socios WHERE invitado_por=j->>'telefono'),
 'ganados',(SELECT coalesce(sum(puntos),0) FROM public.puntos_movimientos WHERE telefono=j->>'telefono' AND puntos>0 AND concepto<>'canje_revertido'),
 'canjeados',(SELECT coalesce(-sum(puntos),0) FROM public.puntos_movimientos WHERE telefono=j->>'telefono' AND concepto IN ('canje','canje_revertido')),
 'logros',(SELECT count(*) FROM chefsy_club.bonos WHERE telefono=j->>'telefono' AND NOT anulado AND tipo<>'nivel'),
 'favorito',(SELECT item->>'nombre' FROM chefsy_club.compras x CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(x.productos)='array' THEN x.productos ELSE '[]'::jsonb END) item WHERE x.telefono=j->>'telefono' GROUP BY 1 ORDER BY count(*) DESC LIMIT 1))),'[]')
 FROM jsonb_array_elements(d->'socios') j CROSS JOIN LATERAL (SELECT coalesce(sum(total),0) consumo,coalesce(round(avg(total)),0) ticket FROM chefsy_club.compras WHERE telefono=j->>'telefono') t));
 END IF;
 d:=chefsy_club.club_panel(buscar,pagina);
 RETURN (d-'socios')||jsonb_build_object('socios','[]'::jsonb,'motor',true,'liviano',true,
'stockBajo',(SELECT count(*) FROM public.premios WHERE activo AND stock<=3),
 'publicos',(SELECT jsonb_build_object('todos',count(*),'nuevos',count(*) FILTER(WHERE compras=0),'frecuentes',count(*) FILTER(WHERE compras>=4),'vip',count(*) FILTER(WHERE compras>=15),'regreso',count(*) FILTER(WHERE ultima<=hoy-30),'cumple',count(*) FILTER(WHERE cumple=to_char(hoy,'MM-DD'))) FROM chefsy_club.padron));
END $$;
REVOKE ALL ON FUNCTION public.club_consulta(text,text,int) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.club_consulta(text,text,int) TO service_role;
NOTIFY pgrst,'reload schema';
COMMIT;
