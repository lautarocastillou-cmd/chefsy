BEGIN;
DO $$
DECLARE n integer;
BEGIN
 IF current_database()<>'chefsy_test' THEN RAISE EXCEPTION 'Solo base descartable'; END IF;
 INSERT INTO public.pedidos(id,estado,cadete_id,archivado) VALUES
 ('ruta-1','en_camino','A',false),('ruta-2','en_camino','a',false),('ruta-3','entregado','a',false),('ruta-4','en_camino','B',false);
 SELECT public.agregar_tramo_cadete('a','[{"lat":-28,"lng":-65},{"lat":-28.00001,"lng":-65}]') INTO n;
 IF n<>2 OR public.agregar_tramo_cadete('a','[{"lat":-28,"lng":-65}]')<>0 THEN RAISE EXCEPTION 'Duplicados o alcance incorrecto'; END IF;
 FOR i IN 1..5 LOOP
   PERFORM public.agregar_tramo_cadete('a',(SELECT jsonb_agg(jsonb_build_object('lat',-28-(i*100+j)*0.001,'lng',-65) ORDER BY j) FROM generate_series(1,100) j));
 END LOOP;
 IF (SELECT count(*) FROM public.pedidos WHERE id IN ('ruta-1','ruta-2') AND jsonb_array_length(ruta_historial)=500)<>2
 OR EXISTS(SELECT FROM public.pedidos WHERE id IN ('ruta-3','ruta-4') AND ruta_historial IS NOT NULL)
 THEN RAISE EXCEPTION 'Historial incorrecto'; END IF;
END $$;
ROLLBACK;
