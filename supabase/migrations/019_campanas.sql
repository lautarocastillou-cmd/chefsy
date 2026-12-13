BEGIN;
-- Cada reto conserva la regla y las compras que determinaron su acreditación.
CREATE TABLE chefsy_club.origenes (
 bono uuid PRIMARY KEY REFERENCES chefsy_club.bonos(id), regla jsonb NOT NULL,
 compras text[] NOT NULL, dia date NOT NULL
);
CREATE INDEX origenes_compras ON chefsy_club.origenes USING gin(compras);
CREATE TABLE chefsy_club.adjuntos (pedido text PRIMARY KEY, canje text UNIQUE NOT NULL, telefono text NOT NULL, premio text NOT NULL, anulado boolean NOT NULL DEFAULT false);
REVOKE ALL ON chefsy_club.adjuntos FROM PUBLIC,anon,authenticated;
CREATE FUNCTION public.club_adjuntar(p_telefono text,p_pin text,p_premio_id text,p_pedido_id text,destino text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE p public.pedidos; c jsonb; b record; a chefsy_club.adjuntos; m public.puntos_movimientos;
BEGIN
 SELECT * INTO p FROM public.pedidos WHERE id=destino FOR UPDATE;
 IF NOT FOUND OR public.normalizar_telefono(p.telefono) IS DISTINCT FROM p_telefono OR p.estado='cancelado'
 THEN RAISE EXCEPTION 'PEDIDO_INVALIDO'; END IF;
 IF p_pin IS NULL OR p_pin !~ '^[0-9]{4}$' OR NOT EXISTS(SELECT FROM public.puntos_cuentas WHERE telefono=p_telefono AND pin_hash=public.hash_pin_puntos(p_pin) FOR UPDATE)
 THEN RAISE EXCEPTION 'PIN_INCORRECTO'; END IF;
 SELECT * INTO a FROM chefsy_club.adjuntos WHERE pedido=destino;
 IF FOUND THEN
   IF a.canje<>p_pedido_id OR a.premio<>p_premio_id OR a.anulado THEN RAISE EXCEPTION 'PEDIDO_INVALIDO'; END IF;
   SELECT * INTO STRICT m FROM public.puntos_movimientos WHERE pedido_id=a.canje AND concepto='canje';
   RETURN jsonb_build_object('saldo_nuevo',m.saldo_resultante,'saldo_anterior',m.saldo_resultante-m.puntos,'puntos_gastados',-m.puntos,'repetido',true);
 END IF;
 SELECT config INTO c FROM chefsy_club.reglas;
 IF c->>'activo' IS DISTINCT FROM 'true' OR c->>'adjuntar' IS DISTINCT FROM 'true'
 OR EXISTS(SELECT FROM public.configuracion_operativa WHERE id=1 AND prioridades::jsonb#>>'{puntos,activo}'='false')
 OR p.estado IS DISTINCT FROM 'nuevo' OR coalesce(p.total,0)<=0 OR p."metodoPago"='puntos' OR coalesce(p.es_prueba,false)
 OR coalesce(p.puntos_gastados,0)<>0 OR jsonb_typeof(p.productos::jsonb) IS DISTINCT FROM 'array'
 OR p.created_at IS NULL OR p.created_at::timestamptz<now()-interval '2 hours' THEN RAISE EXCEPTION 'PEDIDO_INVALIDO'; END IF;
 IF c->>'reglasPremios'='true' AND p.total<coalesce((c->'premios'->p_premio_id->>'compraMinima')::int,0) THEN RAISE EXCEPTION 'PREMIO_NO_DISPONIBLE'; END IF;
 SELECT * INTO STRICT b FROM public.canjear_premio(p_telefono,p_pin,p_premio_id,p_pedido_id);
 INSERT INTO chefsy_club.adjuntos(pedido,canje,telefono,premio) VALUES(destino,p_pedido_id,p_telefono,p_premio_id);
 UPDATE public.pedidos SET productos=p.productos::jsonb||jsonb_build_array(jsonb_build_object('id',p_pedido_id,'nombre',b.producto_nombre,'cantidad',1,'precio',0,'idCatalogo',b.producto_id,'canjeClub',true)),
   puntos_gastados=b.puntos_gastados WHERE id=destino;
 UPDATE chefsy_club.costos SET pedido=destino WHERE pedido=p_pedido_id;
 RETURN jsonb_build_object('saldo_nuevo',b.saldo_nuevo,'saldo_anterior',b.saldo_anterior,'puntos_gastados',b.puntos_gastados,'producto_nombre',b.producto_nombre,'repetido',false);
END $$;
REVOKE ALL ON FUNCTION public.club_adjuntar(text,text,text,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.club_adjuntar(text,text,text,text,text) TO service_role;
CREATE FUNCTION chefsy_club.devolver_adjunto() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE a chefsy_club.adjuntos;
BEGIN
 SELECT * INTO a FROM chefsy_club.adjuntos WHERE pedido=OLD.id FOR UPDATE;
 IF NOT FOUND THEN RETURN NULL; END IF;
 IF TG_OP='DELETE' OR NEW.estado='cancelado' THEN
   IF NOT a.anulado THEN
     PERFORM public.revertir_canje_fallido(a.telefono,a.canje);
     UPDATE chefsy_club.adjuntos SET anulado=true WHERE pedido=OLD.id;
   END IF;
 ELSIF a.anulado OR public.normalizar_telefono(NEW.telefono) IS DISTINCT FROM a.telefono
   OR NOT EXISTS(SELECT FROM jsonb_array_elements(NEW.productos::jsonb) item WHERE item->>'id'=a.canje AND item->>'canjeClub'='true')
 THEN RAISE EXCEPTION 'PEDIDO_INVALIDO'; END IF;
 RETURN NULL;
END $$;
CREATE TRIGGER club_adjunto AFTER UPDATE OF estado,telefono,productos OR DELETE ON public.pedidos FOR EACH ROW EXECUTE FUNCTION chefsy_club.devolver_adjunto();
CREATE OR REPLACE FUNCTION chefsy_club.control() RETURNS chefsy_club.cortes LANGUAGE sql SET search_path=pg_catalog AS $$
 SELECT (now() AT TIME ZONE 'America/Argentina/Buenos_Aires')::date,
   (SELECT count(*) FROM chefsy_club.padron WHERE saldo<0)
   + (SELECT count(*) FROM public.puntos_movimientos m WHERE m.concepto='canje'
      AND NOT EXISTS(SELECT FROM public.pedidos p WHERE (p.id=m.pedido_id OR EXISTS(SELECT FROM chefsy_club.adjuntos a WHERE a.canje=m.pedido_id AND a.pedido=p.id AND NOT a.anulado)) AND p.estado<>'cancelado' AND p.puntos_gastados=-m.puntos)
      AND NOT EXISTS(SELECT FROM public.puntos_movimientos r WHERE r.pedido_id=m.pedido_id AND r.concepto='canje_revertido'))
   + (SELECT count(*) FROM public.pedidos p WHERE p."metodoPago"='puntos' AND p.id LIKE 'canje-%'
      AND NOT EXISTS(SELECT FROM public.puntos_movimientos m WHERE m.pedido_id=p.id AND m.concepto='canje' AND m.puntos=-p.puntos_gastados))
   + (SELECT count(*) FROM public.pedidos p WHERE coalesce(p.puntos_ganados,0)>0 AND p.estado<>'cancelado'
      AND NOT coalesce(p.es_prueba,false) AND NOT EXISTS (SELECT FROM public.puntos_movimientos m
        WHERE m.pedido_id=p.id AND m.concepto='pedido' AND m.puntos=p.puntos_ganados)),
   (SELECT coalesce(sum(puntos),0)::bigint FROM public.puntos_movimientos)
$$;

CREATE FUNCTION chefsy_club.avance(tel text,r jsonb,hoy date) RETURNS jsonb
LANGUAGE sql SET search_path=pg_catalog AS $$
 WITH periodo AS (
 SELECT greatest(nullif(r->>'desde','')::date,
 CASE r->>'repeticion' WHEN 'mes' THEN date_trunc('month',hoy)::date
 WHEN 'semana' THEN date_trunc('week',hoy)::date WHEN 'dia' THEN hoy ELSE '-infinity'::date END) inicio
 ), pedidos AS (
 SELECT x.*, (p.created_at::timestamptz AT TIME ZONE 'America/Argentina/Buenos_Aires')::time hora_local,
 CASE WHEN jsonb_typeof(x.productos)='array' THEN x.productos ELSE '[]'::jsonb END items
 FROM chefsy_club.compras x JOIN public.pedidos p ON p.id=x.id CROSS JOIN periodo
 WHERE x.telefono=tel AND x.dia BETWEEN periodo.inicio AND hoy AND x.total>=(r->>'minimo')::int
 AND ((r->>'dia')::int=0 OR extract(isodow FROM x.dia)=(r->>'dia')::int)
 ), validos AS (
 SELECT * FROM pedidos x WHERE to_char(x.hora_local,'HH24:MI') BETWEEN r->>'inicio' AND r->>'fin'
 AND CASE r->>'condicion' WHEN 'retiro' THEN x.entrega='retiro'
 WHEN 'categoria' THEN EXISTS(SELECT FROM jsonb_array_elements(x.items) j WHERE j->>'canjeClub' IS DISTINCT FROM 'true' AND (r->'ids') ? coalesce(j->>'idCatalogo',j->>'id'))
 WHEN 'producto' THEN EXISTS(SELECT FROM jsonb_array_elements(x.items) j WHERE j->>'canjeClub' IS DISTINCT FROM 'true' AND coalesce(j->>'idCatalogo',j->>'id')=r->>'producto')
 ELSE true END
 )
 SELECT jsonb_build_object('ids',coalesce(jsonb_agg(id),'[]'),'avance',
 CASE r->>'condicion' WHEN 'monto' THEN coalesce(sum(total),0)
 WHEN 'variedad' THEN (SELECT count(DISTINCT coalesce(j->>'idCatalogo',j->>'id')) FROM validos v CROSS JOIN LATERAL jsonb_array_elements(v.items) j WHERE j->>'canjeClub' IS DISTINCT FROM 'true')
 WHEN 'racha' THEN (SELECT count(*) FROM (SELECT semana,row_number() OVER (ORDER BY semana DESC) n FROM (SELECT DISTINCT date_trunc('week',dia)::date semana FROM validos) semanas) serie WHERE semana=date_trunc('week',hoy)::date-7*(n::int-1))
 ELSE count(*) END,
 'periodo',CASE r->>'repeticion' WHEN 'mes' THEN to_char(hoy,'YYYY-MM') WHEN 'semana' THEN to_char(hoy,'IYYY-IW')
 WHEN 'dia' THEN hoy::text ELSE 'unica' END) FROM validos
$$;

CREATE FUNCTION chefsy_club.audiencia(tel text,grupo text,hoy date,actual text) RETURNS boolean
LANGUAGE sql SET search_path=pg_catalog AS $$
 SELECT CASE grupo WHEN 'nuevos' THEN count(*)=0 WHEN 'frecuentes' THEN count(*)>=4
 WHEN 'vip' THEN count(*)>=15 WHEN 'regreso' THEN coalesce(max(dia)<=hoy-30,false)
 ELSE grupo='todos' END FROM chefsy_club.compras WHERE telefono=tel AND id IS DISTINCT FROM actual
$$;

ALTER FUNCTION chefsy_club.procesar(text) RENAME TO procesar_base;
CREATE FUNCTION chefsy_club.procesar(pid text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE c jsonb; x record; r jsonb; a jsonb; clave text; importe int; nuevo uuid; viejo record;
BEGIN
 PERFORM chefsy_club.procesar_base(pid);
 SELECT * INTO x FROM chefsy_club.compras WHERE id=pid;
 IF NOT FOUND THEN
   FOR viejo IN SELECT b.*,o.regla,o.dia FROM chefsy_club.origenes o JOIN chefsy_club.bonos b ON b.id=o.bono
     WHERE o.compras @> ARRAY[pid] AND NOT b.anulado FOR UPDATE OF b LOOP
     IF (chefsy_club.avance(viejo.telefono,viejo.regla,viejo.dia)->>'avance')::numeric < (viejo.regla->>'meta')::int THEN
       UPDATE chefsy_club.bonos SET anulado=true WHERE id=viejo.id;
       PERFORM chefsy_club.asentar(viejo.telefono,-viejo.puntos,viejo.tipo,viejo.id);
     END IF;
   END LOOP;
   RETURN;
 END IF;
 SELECT config INTO c FROM chefsy_club.reglas;
 IF c->>'activo' IS DISTINCT FROM 'true' OR EXISTS(SELECT FROM public.configuracion_operativa WHERE id=1 AND prioridades::jsonb#>>'{puntos,activo}'='false') THEN RETURN; END IF;
 FOR r IN SELECT value FROM jsonb_array_elements(c->'retos') ORDER BY value->>'id' LOOP
   IF r->>'activa' IS DISTINCT FROM 'true' OR c->>(CASE WHEN r->>'temporada'='' THEN 'avanzados' ELSE 'temporadas' END) IS DISTINCT FROM 'true'
    OR x.dia IS NULL OR x.dia NOT BETWEEN (r->>'desde')::date AND coalesce(nullif(r->>'hasta','')::date,'infinity'::date)
    OR NOT chefsy_club.audiencia(x.telefono,r->>'publico',x.dia,pid) THEN CONTINUE; END IF;
   a:=chefsy_club.avance(x.telefono,r,x.dia);
   IF NOT (a->'ids' ? pid) OR (a->>'avance')::numeric<(r->>'meta')::int THEN CONTINUE; END IF;
   clave:='reto_'||(r->>'id');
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

CREATE FUNCTION chefsy_club.disponible(tel text,pid text,r jsonb) RETURNS boolean
LANGUAGE sql SET search_path=pg_catalog AS $$
 SELECT coalesce(nullif(r->>'desde','')::date<=(now() AT TIME ZONE 'America/Argentina/Buenos_Aires')::date,true)
 AND (coalesce((r->>'limite')::int,0)=0 OR count(*)<(r->>'limite')::int)
 AND (max(m.creado_en) IS NULL OR max(m.creado_en)+coalesce((r->>'espera')::int,0)*interval '1 day'<=now())
 FROM public.puntos_movimientos m WHERE m.telefono=tel AND m.premio_id=pid AND m.concepto='canje'
 AND NOT EXISTS(SELECT FROM public.puntos_movimientos v WHERE v.pedido_id=m.pedido_id AND v.concepto='canje_revertido')
$$;
CREATE FUNCTION chefsy_club.limitar() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE c jsonb;
BEGIN
 SELECT config INTO c FROM chefsy_club.reglas;
 IF c->>'activo'='true' AND c->>'reglasPremios'='true' AND NOT chefsy_club.disponible(NEW.telefono,NEW.premio_id,c->'premios'->NEW.premio_id)
 THEN RAISE EXCEPTION 'PREMIO_NO_DISPONIBLE'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER club_limites BEFORE INSERT ON public.puntos_movimientos FOR EACH ROW WHEN (NEW.concepto='canje') EXECUTE FUNCTION chefsy_club.limitar();

ALTER FUNCTION public.club_perfil(text,boolean,text) SET SCHEMA chefsy_club;
CREATE FUNCTION public.club_perfil(tel text,elegir boolean,premio text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE c jsonb; perfil jsonb; r jsonb; a jsonb; lista jsonb:='[]'; hoy date; hecho boolean; clave text;
BEGIN
 perfil:=chefsy_club.club_perfil(tel,elegir,premio);
 IF perfil IS NULL THEN RETURN NULL; END IF;
 SELECT config INTO c FROM chefsy_club.reglas;
 hoy:=(perfil->>'hoy')::date;
 IF c->>'reglasPremios'='true' THEN
   IF elegir AND premio IS NOT NULL AND NOT chefsy_club.disponible(tel,premio,c->'premios'->premio) THEN RAISE EXCEPTION 'OBJETIVO'; END IF;
   perfil:=perfil||jsonb_build_object('reglasPremios',true,'premios',(SELECT coalesce(jsonb_object_agg(key,value||jsonb_build_object('agotado',NOT chefsy_club.disponible(tel,key,value))),'{}') FROM jsonb_each(perfil->'premios')));
 END IF;
 FOR r IN SELECT value FROM jsonb_array_elements(c->'retos') LOOP
   IF r->>'activa' IS DISTINCT FROM 'true' OR c->>(CASE WHEN r->>'temporada'='' THEN 'avanzados' ELSE 'temporadas' END) IS DISTINCT FROM 'true'
    OR hoy NOT BETWEEN (r->>'desde')::date AND coalesce(nullif(r->>'hasta','')::date,'infinity'::date) THEN CONTINUE; END IF;
   clave:='reto_'||(r->>'id');
   a:=chefsy_club.avance(tel,r,hoy);
   SELECT EXISTS(SELECT FROM chefsy_club.bonos WHERE telefono=tel AND tipo=clave AND periodo=a->>'periodo' AND NOT anulado) INTO hecho;
   IF NOT hecho AND (NOT chefsy_club.audiencia(tel,r->>'publico',hoy,NULL) OR
     (SELECT coalesce(sum(puntos),0)+CASE WHEN (r->>'multiplicador')::int=1 THEN (r->>'puntos')::int ELSE 1 END>(r->>'presupuesto')::int OR ((r->>'cupo')::int>0 AND count(*)>=(r->>'cupo')::int) FROM chefsy_club.bonos WHERE tipo=clave AND NOT anulado)) THEN CONTINUE; END IF;
   lista:=lista||jsonb_build_object('nombre',r->>'nombre','temporada',r->>'temporada','avance',a->'avance','meta',r->'meta','hasta',r->>'hasta','hecha',hecho,
    'detalle',concat_ws(' · ',CASE r->>'condicion' WHEN 'producto' THEN r->>'productoNombre' WHEN 'categoria' THEN r->>'productoNombre' WHEN 'racha' THEN 'Semanas consecutivas' WHEN 'monto' THEN 'Pesos acumulados' WHEN 'variedad' THEN 'Productos diferentes' WHEN 'retiro' THEN 'Retiros' ELSE 'Pedidos' END,
    CASE WHEN r->>'dia'<>'0' THEN (ARRAY['Lunes','Martes','Miércoles','Jueves','Viernes','Sábado','Domingo'])[(r->>'dia')::int] END,
    (r->>'inicio')||' – '||(r->>'fin'),CASE WHEN r->>'minimo'<>'0' THEN 'Desde $'||(r->>'minimo') END),
    'beneficio',CASE WHEN r->>'multiplicador'='1' THEN '+'||(r->>'puntos')||' pts' ELSE '×'||(r->>'multiplicador')||' base' END);
 END LOOP;
 IF c->>'adjuntar'='true' THEN
   perfil:=perfil||jsonb_build_object('pedidos',(SELECT coalesce(jsonb_agg(f),'[]') FROM (
     SELECT p.id,p.total,p.hora FROM public.pedidos p WHERE public.normalizar_telefono(p.telefono)=tel
     AND p.estado='nuevo' AND p.total>0 AND p."metodoPago" IS DISTINCT FROM 'puntos' AND NOT coalesce(p.es_prueba,false)
     AND coalesce(p.puntos_gastados,0)=0 AND p.created_at::timestamptz>=now()-interval '2 hours'
     ORDER BY p.created_at DESC LIMIT 5) f));
 END IF;
 IF c->>'temporadas'='true' OR c->>'avanzados'='true' THEN
   perfil:=perfil||jsonb_build_object('insignias',(SELECT coalesce(jsonb_agg(DISTINCT o.regla->>'insignia'),'[]')
     FROM chefsy_club.origenes o JOIN chefsy_club.bonos b ON b.id=o.bono
     WHERE b.telefono=tel AND NOT b.anulado AND nullif(o.regla->>'insignia','') IS NOT NULL
     AND c->>(CASE WHEN o.regla->>'temporada'='' THEN 'avanzados' ELSE 'temporadas' END)='true'));
 END IF;
 RETURN perfil||jsonb_build_object('desafios',lista);
END $$;

ALTER FUNCTION public.club_panel(text,int) SET SCHEMA chefsy_club;
CREATE FUNCTION public.club_panel(buscar text,pagina int) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE d jsonb; hoy date:=(now() AT TIME ZONE 'America/Argentina/Buenos_Aires')::date;
BEGIN
 d:=chefsy_club.club_panel(buscar,pagina);
 RETURN d||jsonb_build_object('motor',true,
 'stockBajo',(SELECT count(*) FROM public.premios WHERE activo AND stock<=3),
 'publicos',(SELECT jsonb_build_object('todos',count(*),'nuevos',count(*) FILTER(WHERE compras=0),'frecuentes',count(*) FILTER(WHERE compras>=4),'vip',count(*) FILTER(WHERE compras>=15),'regreso',count(*) FILTER(WHERE ultima<=hoy-30),'cumple',count(*) FILTER(WHERE cumple=to_char(hoy,'MM-DD'))) FROM chefsy_club.padron),
 'socios',(SELECT coalesce(jsonb_agg(j||jsonb_build_object('consumo',t.consumo,'ticket',t.ticket,'invitados',(SELECT count(*) FROM chefsy_club.socios WHERE invitado_por=j->>'telefono'),
 'ganados',(SELECT coalesce(sum(puntos),0) FROM public.puntos_movimientos WHERE telefono=j->>'telefono' AND puntos>0 AND concepto<>'canje_revertido'),
 'canjeados',(SELECT coalesce(-sum(puntos),0) FROM public.puntos_movimientos WHERE telefono=j->>'telefono' AND concepto IN ('canje','canje_revertido')),
 'logros',(SELECT count(*) FROM chefsy_club.bonos WHERE telefono=j->>'telefono' AND NOT anulado AND tipo<>'nivel'),
 'favorito',(SELECT item->>'nombre' FROM chefsy_club.compras x CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(x.productos)='array' THEN x.productos ELSE '[]'::jsonb END) item WHERE x.telefono=j->>'telefono' GROUP BY 1 ORDER BY count(*) DESC LIMIT 1))),'[]')
 FROM jsonb_array_elements(d->'socios') j CROSS JOIN LATERAL (SELECT coalesce(sum(total),0) consumo,coalesce(round(avg(total)),0) ticket FROM chefsy_club.compras WHERE telefono=j->>'telefono') t),
 'versiones',(SELECT coalesce(jsonb_agg(v),'[]') FROM (SELECT fecha,actor,nota,detalle FROM chefsy_club.eventos WHERE detalle IS NOT NULL ORDER BY fecha DESC LIMIT 10) v));
END $$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA chefsy_club FROM PUBLIC,anon,authenticated;
REVOKE ALL ON chefsy_club.origenes FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.club_panel(text,int),public.club_perfil(text,boolean,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.club_panel(text,int),public.club_perfil(text,boolean,text) TO service_role;
NOTIFY pgrst,'reload schema';
COMMIT;
