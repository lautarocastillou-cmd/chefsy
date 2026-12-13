BEGIN;
-- Mantener la conciliación de bonos anteriores incluso con todos los módulos apagados.
CREATE INDEX IF NOT EXISTS club_bonos_activos_tipo ON chefsy_club.bonos(tipo) INCLUDE(puntos) WHERE NOT anulado;
CREATE INDEX IF NOT EXISTS club_canjes_socio ON public.puntos_movimientos(telefono,premio_id,creado_en) WHERE concepto='canje';
CREATE INDEX IF NOT EXISTS club_invitados ON chefsy_club.socios(invitado_por) WHERE invitado_por IS NOT NULL;

-- El guardado solo necesita saber si está instalado el motor, no cargar 40 fichas e historial.
CREATE OR REPLACE FUNCTION public.club_motor_disponible() RETURNS boolean
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT to_regprocedure('public.club_adjuntar(text,text,text,text,text)') IS NOT NULL
$$;
REVOKE ALL ON FUNCTION public.club_motor_disponible() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.club_motor_disponible() TO service_role;

CREATE OR REPLACE FUNCTION chefsy_club.procesar(pid text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE c jsonb; x record; r jsonb; a jsonb; clave text; importe int; nuevo uuid; viejo record; avance_actual jsonb; habilitado boolean;
BEGIN
 PERFORM chefsy_club.procesar_base(pid);
 SELECT config INTO c FROM chefsy_club.reglas;
 habilitado:=coalesce(c->>'activo'='true' AND (c->>'avanzados'='true' OR c->>'temporadas'='true')
   AND jsonb_array_length(c->'retos')>0,false);
 IF NOT habilitado AND NOT EXISTS (SELECT FROM chefsy_club.origenes WHERE compras @> ARRAY[pid]) THEN RETURN; END IF;
 SELECT * INTO x FROM chefsy_club.compras WHERE id=pid;
 IF NOT FOUND THEN
   -- Serializar anulaciones de compras que sostienen la misma recompensa.
   PERFORM 1 FROM public.puntos_cuentas WHERE telefono IN (
     SELECT b.telefono FROM chefsy_club.origenes o JOIN chefsy_club.bonos b ON b.id=o.bono
     WHERE o.compras @> ARRAY[pid] AND NOT b.anulado
   ) ORDER BY telefono FOR UPDATE;
   FOR viejo IN SELECT b.*,o.regla,o.dia FROM chefsy_club.origenes o JOIN chefsy_club.bonos b ON b.id=o.bono
     WHERE o.compras @> ARRAY[pid] AND NOT b.anulado FOR UPDATE OF b LOOP
     avance_actual:=chefsy_club.avance(viejo.telefono,viejo.regla,viejo.dia);
     IF (avance_actual->>'avance')::numeric < (viejo.regla->>'meta')::int THEN
       UPDATE chefsy_club.bonos SET anulado=true WHERE id=viejo.id;
       PERFORM chefsy_club.asentar(viejo.telefono,-viejo.puntos,viejo.tipo,viejo.id);
     ELSE
       -- Si otra compra sostuvo la meta, su eventual cancelación también debe revisarla.
       UPDATE chefsy_club.origenes SET compras=ARRAY(SELECT jsonb_array_elements_text(avance_actual->'ids'))
       WHERE bono=viejo.id;
     END IF;
   END LOOP;
   RETURN;
 END IF;
 IF NOT habilitado OR EXISTS(SELECT FROM public.configuracion_operativa WHERE id=1 AND prioridades::jsonb#>>'{puntos,activo}'='false') THEN RETURN; END IF;
 FOR r IN SELECT value FROM jsonb_array_elements(c->'retos') ORDER BY value->>'id' LOOP
   IF r->>'activa' IS DISTINCT FROM 'true' OR c->>(CASE WHEN r->>'temporada'='' THEN 'avanzados' ELSE 'temporadas' END) IS DISTINCT FROM 'true'
    OR x.dia IS NULL OR x.dia NOT BETWEEN (r->>'desde')::date AND coalesce(nullif(r->>'hasta','')::date,'infinity'::date)
    OR NOT chefsy_club.audiencia(x.telefono,r->>'publico',x.dia,pid) THEN CONTINUE; END IF;
   a:=chefsy_club.avance(x.telefono,r,x.dia);
   IF NOT (a->'ids' ? pid) OR (a->>'avance')::numeric<(r->>'meta')::int THEN CONTINUE; END IF;
   clave:='reto_'||(r->>'id');
   IF EXISTS (SELECT FROM chefsy_club.bonos WHERE telefono=x.telefono AND tipo=clave AND periodo=a->>'periodo' AND NOT anulado)
   THEN CONTINUE; END IF;
   importe:=CASE WHEN (r->>'multiplicador')::int>1 THEN x.base*((r->>'multiplicador')::int-1) ELSE (r->>'puntos')::int END;
   PERFORM pg_advisory_xact_lock(hashtextextended(clave,0));
   IF (SELECT coalesce(sum(puntos),0)+importe>(r->>'presupuesto')::int OR ((r->>'cupo')::int>0 AND count(*)>=(r->>'cupo')::int)
     FROM chefsy_club.bonos WHERE tipo=clave AND NOT anulado) THEN CONTINUE; END IF;
   INSERT INTO chefsy_club.bonos(pedido,telefono,tipo,periodo,puntos,ventas)
    VALUES(pid,x.telefono,clave,a->>'periodo',importe,x.total) ON CONFLICT DO NOTHING RETURNING id INTO nuevo;
   IF FOUND THEN
     INSERT INTO chefsy_club.origenes VALUES(nuevo,r,ARRAY(SELECT jsonb_array_elements_text(a->'ids')),x.dia);
     PERFORM chefsy_club.asentar(x.telefono,importe,clave,nuevo);
   END IF;
 END LOOP;
END $$;

NOTIFY pgrst,'reload schema';
COMMIT;
