BEGIN;
-- El GPS transmite sólo el tramo nuevo. Bloqueo en orden estable por cada lote.
CREATE OR REPLACE FUNCTION public.agregar_tramo_cadete(p_cadete text,p_puntos jsonb)
RETURNS integer LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE fila record; ruta jsonb; punto jsonb; ultimo jsonb; cambio boolean; cantidad integer:=0;
BEGIN
 IF p_cadete IS NULL OR trim(p_cadete)='' OR jsonb_typeof(p_puntos) IS DISTINCT FROM 'array'
    OR jsonb_array_length(p_puntos) NOT BETWEEN 1 AND 101 THEN RAISE EXCEPTION 'TRAMO_INVALIDO'; END IF;
 FOR fila IN SELECT id,ruta_historial FROM public.pedidos
   WHERE lower(cadete_id)=lower(p_cadete) AND estado='en_camino' AND archivado=false
   ORDER BY id FOR UPDATE LOOP
   ruta:=CASE WHEN jsonb_typeof(fila.ruta_historial::jsonb)='array' THEN fila.ruta_historial::jsonb ELSE '[]'::jsonb END;
   cambio:=false;
   FOR punto IN SELECT value FROM jsonb_array_elements(p_puntos) LOOP
     IF jsonb_typeof(punto->'lat') IS DISTINCT FROM 'number' OR jsonb_typeof(punto->'lng') IS DISTINCT FROM 'number'
       OR abs((punto->>'lat')::numeric)>90 OR abs((punto->>'lng')::numeric)>180 THEN CONTINUE; END IF;
     ultimo:=ruta->-1;
     IF ultimo IS NULL OR abs((ultimo->>'lat')::numeric-(punto->>'lat')::numeric)>0.00003
       OR abs((ultimo->>'lng')::numeric-(punto->>'lng')::numeric)>0.00003 THEN
       ruta:=ruta||jsonb_build_array(punto);
       cambio:=true;
     END IF;
   END LOOP;
   IF cambio THEN
     IF jsonb_array_length(ruta)>500 THEN
       SELECT jsonb_agg(v ORDER BY i) INTO ruta FROM jsonb_array_elements(ruta) WITH ORDINALITY AS t(v,i)
       WHERE i>jsonb_array_length(ruta)-500;
     END IF;
     UPDATE public.pedidos SET ruta_historial=ruta WHERE id=fila.id;
     cantidad:=cantidad+1;
   END IF;
 END LOOP;
 RETURN cantidad;
END $$;
REVOKE ALL ON FUNCTION public.agregar_tramo_cadete(text,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.agregar_tramo_cadete(text,jsonb) TO service_role;
CREATE INDEX IF NOT EXISTS idx_pedidos_ruta_activa ON public.pedidos(lower(cadete_id),id)
 WHERE estado='en_camino' AND archivado=false;
NOTIFY pgrst,'reload schema';
COMMIT;
