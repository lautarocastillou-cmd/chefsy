-- 018 · Club privado. Requiere 012–015 y 017. No otorga acceso de clientes.
BEGIN;
CREATE SCHEMA IF NOT EXISTS chefsy_club;
REVOKE ALL ON SCHEMA chefsy_club FROM PUBLIC, anon, authenticated;
CREATE TABLE chefsy_club.reglas (
  id boolean PRIMARY KEY DEFAULT true CHECK(id), version integer NOT NULL DEFAULT 0,
  config jsonb NOT NULL DEFAULT '{}'::jsonb
);
INSERT INTO chefsy_club.reglas DEFAULT VALUES;
CREATE TABLE chefsy_club.socios (
  telefono text PRIMARY KEY REFERENCES public.puntos_cuentas(telefono),
  numero text UNIQUE NOT NULL DEFAULT upper(substr(replace(gen_random_uuid()::text,'-',''),1,12)),
  codigo uuid UNIQUE NOT NULL DEFAULT gen_random_uuid(),
  objetivo text, cumple text, invitado_por text REFERENCES chefsy_club.socios(telefono),
  verificado boolean NOT NULL DEFAULT false,
  CHECK (invitado_por IS DISTINCT FROM telefono)
);
CREATE TABLE chefsy_club.eventos (
  fecha timestamptz NOT NULL DEFAULT clock_timestamp(), actor text NOT NULL,
  concepto text NOT NULL, nota text NOT NULL, detalle jsonb
);
CREATE TABLE chefsy_club.bonos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), pedido text NOT NULL, telefono text NOT NULL,
  tipo text NOT NULL, periodo text NOT NULL, puntos integer NOT NULL CHECK (puntos>0),
  ventas numeric NOT NULL, fecha timestamptz NOT NULL DEFAULT clock_timestamp(),
  desde_mes date, hasta_mes date, meta_mes integer, participantes text[],
  anulado boolean NOT NULL DEFAULT false
);
CREATE UNIQUE INDEX club_bono_unico ON chefsy_club.bonos(telefono,tipo,periodo) WHERE NOT anulado;
CREATE INDEX club_participantes ON chefsy_club.bonos USING gin(participantes) WHERE NOT anulado;
CREATE INDEX club_bono_pedido ON chefsy_club.bonos(pedido);
CREATE INDEX IF NOT EXISTS club_mov_pedido ON public.puntos_movimientos(pedido_id,concepto);
CREATE TABLE chefsy_club.cortes (dia date PRIMARY KEY, incidencias bigint NOT NULL, saldo bigint NOT NULL);
CREATE TABLE chefsy_club.costos (pedido text PRIMARY KEY, costo numeric NOT NULL);

CREATE FUNCTION chefsy_club.alta() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  INSERT INTO chefsy_club.socios(telefono) VALUES(NEW.telefono) ON CONFLICT DO NOTHING;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS club_alta ON public.puntos_cuentas;
CREATE TRIGGER club_alta AFTER INSERT ON public.puntos_cuentas FOR EACH ROW EXECUTE FUNCTION chefsy_club.alta();
INSERT INTO chefsy_club.socios(telefono) SELECT telefono FROM public.puntos_cuentas ON CONFLICT DO NOTHING;

-- Sólo cuentan pedidos que ya recibieron puntos por el circuito autorizado.
CREATE VIEW chefsy_club.compras AS
 SELECT p.id, b.telefono, p.total, p."tipoEntrega" AS entrega, p.productos::jsonb AS productos,
        (p.created_at::timestamptz AT TIME ZONE 'America/Argentina/Buenos_Aires')::date AS dia,
        b.base
 FROM public.pedidos p JOIN LATERAL (
   SELECT m.telefono, sum(m.puntos)::integer AS base FROM public.puntos_movimientos m
   WHERE m.pedido_id=p.id AND m.concepto IN ('pedido','cancelacion')
   GROUP BY m.telefono HAVING sum(m.puntos)>0
 ) b ON b.telefono=public.normalizar_telefono(p.telefono)
 WHERE p.estado='entregado' AND p.total>0 AND NOT coalesce(p.es_prueba,false)
 AND p."metodoPago" IS DISTINCT FROM 'puntos';

CREATE FUNCTION chefsy_club.nivel(c jsonb, cantidad bigint) RETURNS integer
LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $$
 SELECT CASE WHEN c->>'activo'='true' AND c#>>'{opciones,niveles}'='true'
   THEN coalesce((SELECT max(i::integer-1) FROM jsonb_array_elements(c->'niveles') WITH ORDINALITY n(v,i)
     WHERE (v->>'desde')::int<=cantidad),0) ELSE 0 END
$$;
CREATE FUNCTION chefsy_club.vigente(c jsonb, tipo text, dia date) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $$
 SELECT coalesce(c->>'activo'='true' AND c->'opciones'->>(CASE WHEN tipo IN ('cumple','referido') THEN tipo ELSE 'misiones' END)='true'
  AND c->'misiones'->tipo->>'activa'='true'
  AND dia BETWEEN coalesce(nullif(c->'misiones'->tipo->>'desde','')::date,'-infinity'::date)
              AND coalesce(nullif(c->'misiones'->tipo->>'hasta','')::date,'infinity'::date),false)
$$;

-- Los bonos tienen su propio vínculo con el pedido para que la reversión de 012
-- no sume un premio de referido al saldo del comprador.
CREATE FUNCTION chefsy_club.asentar(tel text, importe integer, tipo text, origen uuid) RETURNS void
LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
  PERFORM 1 FROM public.puntos_cuentas WHERE telefono=tel FOR UPDATE;
  INSERT INTO public.puntos_movimientos(telefono,tipo,concepto,puntos,saldo_resultante,creado_por,nota)
  VALUES(tel, 'ajuste', CASE WHEN importe>0 THEN 'club_' ELSE 'reversa_club_' END || tipo,
    importe,public.saldo_puntos(tel)+importe,'Chefsy Club',origen::text);
END $$;
DROP FUNCTION IF EXISTS chefsy_club.procesar(text);
CREATE FUNCTION chefsy_club.procesar(pid text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
 c jsonb; compra record; socio chefsy_club.socios; bono chefsy_club.bonos;
 cantidad bigint; nivel int; k text; regla jsonb; para text; periodo_bono text; importe int;
 nuevo uuid; dia_compra date; inicio date;
BEGIN
 SELECT config INTO c FROM chefsy_club.reglas;
 IF c->>'activo' IS DISTINCT FROM 'true' AND NOT EXISTS
   (SELECT FROM chefsy_club.bonos WHERE (pedido=pid OR participantes @> ARRAY[pid]) AND NOT anulado) THEN RETURN; END IF;
 SELECT * INTO compra FROM chefsy_club.compras WHERE id=pid;
 IF NOT FOUND THEN
   -- Una compra anterior también puede sostener la meta del mes.
   PERFORM 1 FROM public.puntos_cuentas a WHERE a.telefono IN
     (SELECT b.telefono FROM chefsy_club.bonos b WHERE NOT b.anulado AND (b.pedido=pid OR b.participantes @> ARRAY[pid]))
     ORDER BY a.telefono FOR UPDATE;
   FOR bono IN UPDATE chefsy_club.bonos b SET anulado=true WHERE NOT b.anulado AND
     (b.pedido=pid OR (b.participantes @> ARRAY[pid] AND
       (SELECT count(*) FROM chefsy_club.compras x WHERE x.telefono=b.telefono AND x.dia BETWEEN b.desde_mes AND b.hasta_mes)<b.meta_mes))
     RETURNING * LOOP
     PERFORM chefsy_club.asentar(bono.telefono,-bono.puntos,bono.tipo,bono.id);
   END LOOP;
   RETURN;
 END IF;
 IF c->>'activo' IS DISTINCT FROM 'true' OR EXISTS(SELECT FROM public.configuracion_operativa
   WHERE id=1 AND prioridades::jsonb#>>'{puntos,activo}'='false') THEN RETURN; END IF;
 SELECT * INTO STRICT socio FROM chefsy_club.socios WHERE telefono=compra.telefono;
 -- Bloquear en orden fijo, incluso cuando el beneficiario es quien invitó.
 PERFORM 1 FROM public.puntos_cuentas WHERE telefono IN (socio.telefono,socio.invitado_por) ORDER BY telefono FOR UPDATE;
 SELECT count(*) INTO cantidad FROM chefsy_club.compras WHERE telefono=socio.telefono;
 nivel:=chefsy_club.nivel(c,greatest(cantidad-1,0));
 dia_compra:=compra.dia;
 FOR k IN SELECT unnest(ARRAY['nivel','primera','mes','producto','martes','retiro','cumple','referido']) LOOP
   para:=socio.telefono; periodo_bono:=pid;
   IF k='nivel' THEN
     IF c#>>'{opciones,niveles}' IS DISTINCT FROM 'true' THEN CONTINUE; END IF;
     importe:=floor(compra.base::numeric*(c->'niveles'->nivel->>'extra')::int/100);
   ELSE
     IF NOT chefsy_club.vigente(c,k,dia_compra) THEN CONTINUE; END IF;
     regla:=c->'misiones'->k; importe:=(regla->>'puntos')::int;
     CASE k
       WHEN 'primera' THEN
         IF cantidad<>1 THEN CONTINUE; END IF;
         periodo_bono:='unica';
       WHEN 'mes' THEN
         inicio:=greatest(date_trunc('month',dia_compra)::date,nullif(regla->>'desde','')::date);
         IF (SELECT count(*) FROM chefsy_club.compras WHERE telefono=para AND dia BETWEEN inicio AND dia_compra)<(regla->>'meta')::int THEN CONTINUE; END IF;
         periodo_bono:=to_char(dia_compra,'YYYY-MM');
       WHEN 'producto' THEN
         IF NOT EXISTS (SELECT FROM jsonb_array_elements(CASE WHEN jsonb_typeof(compra.productos)='array' THEN compra.productos ELSE '[]'::jsonb END) item
           WHERE coalesce(item->>'idCatalogo',item->>'id')=regla->>'producto') THEN CONTINUE; END IF;
         periodo_bono:=regla->>'producto';
       WHEN 'martes' THEN
         IF extract(isodow FROM dia_compra)<>2 THEN CONTINUE; END IF;
         importe:=compra.base;
       WHEN 'retiro' THEN
         IF compra.entrega IS DISTINCT FROM 'retiro' THEN CONTINUE; END IF;
       WHEN 'cumple' THEN
         IF NOT socio.verificado OR socio.cumple IS DISTINCT FROM to_char(dia_compra,'MM-DD') THEN CONTINUE; END IF;
         periodo_bono:=to_char(dia_compra,'YYYY');
       WHEN 'referido' THEN
         IF cantidad<>1 OR socio.invitado_por IS NULL OR NOT socio.verificado OR NOT EXISTS (SELECT FROM chefsy_club.socios WHERE telefono=socio.invitado_por AND verificado) THEN CONTINUE; END IF;
         para:=socio.invitado_por; periodo_bono:=socio.numero;
     END CASE;
     -- Serializa el gasto por campaña antes de comprobar el presupuesto.
     PERFORM pg_advisory_xact_lock(hashtextextended('chefsy-club-'||k,0));
     IF (SELECT coalesce(sum(puntos),0) FROM chefsy_club.bonos WHERE tipo=k AND NOT anulado)+importe>
       (regla->>'tope')::int THEN CONTINUE; END IF;
   END IF;
   IF importe IS NULL OR importe<=0 THEN CONTINUE; END IF;
   INSERT INTO chefsy_club.bonos(pedido,telefono,tipo,periodo,puntos,ventas)
     VALUES(pid,para,k,periodo_bono,importe,compra.total)
     ON CONFLICT DO NOTHING RETURNING id INTO nuevo;
   IF FOUND THEN
     IF k='mes' THEN
       UPDATE chefsy_club.bonos SET desde_mes=inicio,hasta_mes=dia_compra,meta_mes=(regla->>'meta')::int,
         participantes=ARRAY(SELECT x.id FROM chefsy_club.compras x WHERE x.telefono=para AND x.dia BETWEEN inicio AND dia_compra)
         WHERE id=nuevo;
     END IF;
     PERFORM chefsy_club.asentar(para,importe,k,nuevo);
   END IF;
 END LOOP;
END $$;

DROP FUNCTION IF EXISTS chefsy_club.cambio_pedido();
CREATE FUNCTION chefsy_club.cambio_pedido() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF TG_OP='DELETE' THEN PERFORM chefsy_club.procesar(OLD.id);
 ELSIF NEW.estado IS DISTINCT FROM OLD.estado AND (NEW.estado='entregado' OR OLD.estado='entregado') THEN
   PERFORM chefsy_club.procesar(NEW.id);
 END IF;
 RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS club_entrega ON public.pedidos;
CREATE TRIGGER club_entrega AFTER UPDATE OF estado OR DELETE ON public.pedidos FOR EACH ROW EXECUTE FUNCTION chefsy_club.cambio_pedido();

DROP FUNCTION IF EXISTS chefsy_club.movimiento();
CREATE FUNCTION chefsy_club.movimiento() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE c jsonb; regla jsonb; n integer;
BEGIN
 IF NEW.concepto IN ('pedido','cancelacion') THEN
   PERFORM chefsy_club.procesar(NEW.pedido_id);
 ELSIF NEW.concepto='canje' THEN
   SELECT config INTO c FROM chefsy_club.reglas;
   IF c->>'activo' IS DISTINCT FROM 'true' THEN RETURN NULL; END IF;
   regla:=c->'premios'->NEW.premio_id;
   IF c#>>'{opciones,limitados}'='true' AND nullif(regla->>'hasta','')::date <
     (now() AT TIME ZONE 'America/Argentina/Buenos_Aires')::date THEN RAISE EXCEPTION 'PREMIO_NO_DISPONIBLE'; END IF;
   IF c#>>'{opciones,exclusivos}'='true' AND (regla->>'minimo')::int>0 THEN
     SELECT chefsy_club.nivel(c,count(*)) INTO n FROM chefsy_club.compras WHERE telefono=NEW.telefono;
     IF n<(regla->>'minimo')::int THEN RAISE EXCEPTION 'NIVEL_INSUFICIENTE'; END IF;
   END IF;
   IF (regla->>'costo')::numeric>0 THEN
     INSERT INTO chefsy_club.costos VALUES(NEW.pedido_id,(regla->>'costo')::numeric);
   END IF;
 END IF;
 RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS club_libro ON public.puntos_movimientos;
CREATE TRIGGER club_libro AFTER INSERT ON public.puntos_movimientos FOR EACH ROW
 WHEN (NEW.concepto IN ('pedido','cancelacion','canje')) EXECUTE FUNCTION chefsy_club.movimiento();

CREATE VIEW chefsy_club.padron AS
 SELECT s.numero, s.telefono, a.nombre, a.creado_en AS desde, s.verificado, s.cumple, r.numero AS "invitadoPor",
   coalesce(b.saldo,0) AS saldo, coalesce(p.compras,0) AS compras, p.ultima, s.objetivo,
   chefsy_club.nivel(c.config,coalesce(p.compras,0)) AS nivel
 FROM chefsy_club.socios s JOIN public.puntos_cuentas a USING(telefono)
 LEFT JOIN chefsy_club.socios r ON r.telefono=s.invitado_por
 LEFT JOIN (SELECT telefono,sum(puntos) AS saldo FROM public.puntos_movimientos GROUP BY telefono) b ON b.telefono=s.telefono
 LEFT JOIN (SELECT telefono,count(*) AS compras,max(dia) AS ultima FROM chefsy_club.compras GROUP BY telefono) p ON p.telefono=s.telefono
 CROSS JOIN chefsy_club.reglas c;

CREATE FUNCTION chefsy_club.control() RETURNS chefsy_club.cortes LANGUAGE sql SET search_path=pg_catalog AS $$
 SELECT (now() AT TIME ZONE 'America/Argentina/Buenos_Aires')::date,
   (SELECT count(*) FROM chefsy_club.padron WHERE saldo<0)
   + (SELECT count(*) FROM public.puntos_movimientos m WHERE m.concepto='canje'
      AND NOT EXISTS(SELECT FROM public.pedidos p WHERE p.id=m.pedido_id AND p.estado<>'cancelado' AND p.puntos_gastados=-m.puntos)
      AND NOT EXISTS(SELECT FROM public.puntos_movimientos r WHERE r.pedido_id=m.pedido_id AND r.concepto='canje_revertido'))
   + (SELECT count(*) FROM public.pedidos p WHERE p."metodoPago"='puntos' AND p.id LIKE 'canje-%'
      AND NOT EXISTS(SELECT FROM public.puntos_movimientos m WHERE m.pedido_id=p.id AND m.concepto='canje' AND m.puntos=-p.puntos_gastados))
   + (SELECT count(*) FROM public.pedidos p WHERE coalesce(p.puntos_ganados,0)>0 AND p.estado<>'cancelado'
      AND NOT coalesce(p.es_prueba,false) AND NOT EXISTS (SELECT FROM public.puntos_movimientos m
        WHERE m.pedido_id=p.id AND m.concepto='pedido' AND m.puntos=p.puntos_ganados)),
   (SELECT coalesce(sum(puntos),0)::bigint FROM public.puntos_movimientos)
$$;

CREATE FUNCTION chefsy_club.corte() RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
 INSERT INTO chefsy_club.cortes SELECT * FROM chefsy_club.control()
 ON CONFLICT(dia) DO UPDATE SET incidencias=excluded.incidencias,saldo=excluded.saldo
$$;

-- RPC administrativas, con control de revisión para no pisar cambios de otra caja.
CREATE FUNCTION public.club_guardar(datos jsonb, revision integer, actor text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 UPDATE chefsy_club.reglas SET config=datos,version=version+1 WHERE version=revision;
 IF NOT FOUND THEN RAISE EXCEPTION 'REVISION'; END IF;
 INSERT INTO chefsy_club.eventos(actor,concepto,nota,detalle)
 VALUES(actor,'Configuración','Versión '||(revision+1),datos);
END $$;

CREATE FUNCTION public.club_ficha(num text, cumpleanos text, invita text, confirmado boolean, actor text, motivo text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE s chefsy_club.socios; padrino text;
BEGIN
 SELECT * INTO STRICT s FROM chefsy_club.socios WHERE numero=num FOR UPDATE;
 PERFORM 1 FROM public.puntos_cuentas WHERE telefono=s.telefono FOR UPDATE;
 IF invita IS NOT NULL THEN
   SELECT telefono INTO padrino FROM chefsy_club.socios WHERE numero=invita AND (verificado OR telefono=s.invitado_por) AND telefono<>s.telefono;
   IF NOT FOUND THEN RAISE EXCEPTION 'INVITACION'; END IF;
 END IF;
 IF padrino IS DISTINCT FROM s.invitado_por AND (s.invitado_por IS NOT NULL OR
   EXISTS(SELECT FROM chefsy_club.compras WHERE telefono=s.telefono)) THEN RAISE EXCEPTION 'INVITACION'; END IF;
 UPDATE chefsy_club.socios SET cumple=cumpleanos,invitado_por=padrino,verificado=confirmado WHERE numero=num;
 INSERT INTO chefsy_club.eventos(actor,concepto,nota) VALUES(actor,'Ficha '||num,motivo);
END $$;

CREATE FUNCTION public.club_perfil(tel text, elegir boolean, premio text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
 c jsonb; s chefsy_club.socios; n bigint; hoy date:=(now() AT TIME ZONE 'America/Argentina/Buenos_Aires')::date;
 misiones jsonb:='[]'; k text; m jsonb; hecho boolean; avance int; meta int; usado bigint; mensajes jsonb:='[]';
BEGIN
 SELECT config INTO c FROM chefsy_club.reglas;
 IF c->>'activo' IS DISTINCT FROM 'true' THEN RETURN NULL; END IF;
 SELECT * INTO s FROM chefsy_club.socios WHERE telefono=tel;
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT count(*) INTO n FROM chefsy_club.compras WHERE telefono=tel;
 IF elegir THEN
   IF c#>>'{opciones,objetivos}' IS DISTINCT FROM 'true' OR (premio IS NOT NULL AND NOT EXISTS(
     SELECT FROM public.premios WHERE id=premio AND activo AND coalesce(stock,1)>0
       AND (c#>>'{opciones,exclusivos}' IS DISTINCT FROM 'true' OR coalesce((c->'premios'->premio->>'minimo')::int,0)<=chefsy_club.nivel(c,n))
       AND (c#>>'{opciones,limitados}' IS DISTINCT FROM 'true' OR coalesce(nullif(c->'premios'->premio->>'hasta','')::date,'infinity'::date)>=hoy)
   )) THEN RAISE EXCEPTION 'OBJETIVO'; END IF;
   UPDATE chefsy_club.socios SET objetivo=premio WHERE telefono=tel;
   s.objetivo:=premio;
 END IF;
 FOR k,m IN SELECT * FROM jsonb_each(c->'misiones') LOOP
   IF NOT chefsy_club.vigente(c,k,hoy) THEN CONTINUE; END IF;
   SELECT coalesce(sum(puntos),0) INTO usado FROM chefsy_club.bonos WHERE tipo=k AND NOT anulado;
   SELECT EXISTS(SELECT FROM chefsy_club.bonos b WHERE b.tipo=k AND b.telefono=tel AND NOT b.anulado AND
     CASE k WHEN 'mes' THEN b.periodo=to_char(hoy,'YYYY-MM')
       WHEN 'cumple' THEN b.periodo=to_char(hoy,'YYYY')
       WHEN 'producto' THEN b.periodo=m->>'producto'
       WHEN 'primera' THEN true ELSE (b.fecha AT TIME ZONE 'America/Argentina/Buenos_Aires')::date=hoy END) INTO hecho;
   IF NOT hecho AND (usado+greatest(1,(m->>'puntos')::int)>(m->>'tope')::int OR (k='primera' AND n>0)) THEN CONTINUE; END IF;
   meta:=1; avance:=0;
   IF k='mes' THEN
     meta:=(m->>'meta')::int;
     SELECT count(*) INTO avance FROM chefsy_club.compras x WHERE x.telefono=tel
       AND x.dia BETWEEN greatest(date_trunc('month',hoy)::date,nullif(m->>'desde','')::date) AND hoy;
   END IF;
   misiones:=misiones||jsonb_build_object('tipo',k,'puntos',m->'puntos','hasta',m->'hasta',
     'hecha',hecho,'meta',meta,'progreso',CASE WHEN hecho THEN meta ELSE least(avance,meta) END,
     'producto',coalesce(m->>'nombreProducto','Producto de campaña'));
 END LOOP;
 IF c#>>'{opciones,avisos}'='true' THEN
   SELECT coalesce(jsonb_agg(texto),'[]') INTO mensajes FROM (
     SELECT (CASE WHEN puntos>0 THEN '+' ELSE '' END)||puntos||' Chefsitos · '||to_char(creado_en AT TIME ZONE 'America/Argentina/Buenos_Aires','DD/MM') texto
     FROM public.puntos_movimientos WHERE telefono=tel ORDER BY creado_en DESC LIMIT 3
   ) avisos;
 END IF;
 RETURN jsonb_build_object('numero',s.numero,'codigo',CASE WHEN c#>>'{opciones,qr}'='true' THEN s.codigo END,
  'desde',(SELECT creado_en FROM public.puntos_cuentas WHERE telefono=tel),'compras',n,'nivel',chefsy_club.nivel(c,n),
  'niveles',c->'niveles','opciones',c->'opciones','misiones',misiones,'hoy',hoy,'avisos',mensajes,
  'objetivo',CASE WHEN c#>>'{opciones,objetivos}'='true' THEN s.objetivo END,
  'premios',(SELECT coalesce(jsonb_object_agg(key,value-'costo'),'{}') FROM jsonb_each(c->'premios')));
END $$;

CREATE FUNCTION public.club_panel(buscar text, pagina int) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE cfg chefsy_club.reglas; informe chefsy_club.cortes; analitica boolean; encontrados jsonb; total bigint;
BEGIN
 SELECT * INTO cfg FROM chefsy_club.reglas;
 informe:=chefsy_club.control();
 analitica:=cfg.config->>'activo'='true' AND cfg.config#>>'{opciones,analitica}'='true';
 IF NOT EXISTS(SELECT FROM chefsy_club.cortes WHERE dia=informe.dia) THEN
   INSERT INTO chefsy_club.cortes VALUES(informe.dia,informe.incidencias,informe.saldo) ON CONFLICT DO NOTHING;
 END IF;
 WITH resultados AS MATERIALIZED (
   SELECT p.* FROM chefsy_club.padron p JOIN chefsy_club.socios s USING(telefono)
   WHERE buscar='' OR strpos(lower(concat_ws(' ',p.numero,p.nombre,p.telefono)),lower(buscar))>0
   OR (cfg.config->>'activo'='true' AND cfg.config#>>'{opciones,qr}'='true' AND buscar='chefsy:'||s.codigo::text)
 )
 SELECT (SELECT count(*) FROM resultados), (SELECT coalesce(jsonb_agg(to_jsonb(f)-'objetivo'-'desde'),'[]')
   FROM (SELECT * FROM resultados ORDER BY ultima DESC NULLS LAST,numero LIMIT 40 OFFSET pagina*40) f)
 INTO total,encontrados;
 RETURN jsonb_build_object('config',cfg.config,'version',cfg.version,'socios',encontrados,'total',total,
 'resumen',jsonb_build_object('saldo',informe.saldo,'alertas',informe.incidencias,
 'duplicados',(SELECT count(*) FROM (SELECT public.normalizar_telefono(telefono) FROM public.clientes
   WHERE public.normalizar_telefono(telefono) IS NOT NULL GROUP BY 1 HAVING count(*)>1) d),
 'emitidos',(SELECT coalesce(sum(puntos),0) FROM public.puntos_movimientos WHERE puntos>0 AND concepto<>'canje_revertido'),
 'canjeados',(SELECT coalesce(-sum(puntos),0) FROM public.puntos_movimientos WHERE concepto IN ('canje','canje_revertido')),
 'recurrentes',(SELECT count(*) FROM chefsy_club.padron WHERE compras>1),
 'inactivos',(SELECT count(*) FROM chefsy_club.padron WHERE ultima<informe.dia-30),
 'costo',(SELECT coalesce(sum(costo),0) FROM chefsy_club.costos JOIN public.pedidos ON pedido=id WHERE estado='entregado'),
 'sinCosto',(SELECT count(*) FROM public.pedidos p WHERE p."metodoPago"='puntos' AND p.estado='entregado'
   AND NOT EXISTS(SELECT FROM chefsy_club.costos WHERE pedido=p.id))),
 'premios',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',p.id,'nombre',p.producto_nombre,'producto',p.producto_id,
    'canjes',p.canjes,'objetivos',(SELECT count(*) FROM chefsy_club.socios WHERE objetivo=p.id)) ORDER BY p.canjes DESC),'[]') FROM public.premios p),
 'movimientos',(SELECT coalesce(jsonb_agg(f),'[]') FROM (SELECT m.creado_en fecha,coalesce(a.nombre,s.numero) nombre,
    m.concepto,m.puntos,m.creado_por actor,CASE WHEN m.concepto='ajuste_admin' THEN m.nota END nota
    FROM public.puntos_movimientos m JOIN public.puntos_cuentas a USING(telefono) JOIN chefsy_club.socios s USING(telefono)
    ORDER BY m.creado_en DESC LIMIT 100) f),
 'eventos',(SELECT coalesce(jsonb_agg(f),'[]') FROM (SELECT fecha,actor,concepto,nota FROM chefsy_club.eventos ORDER BY fecha DESC LIMIT 100) f),
 'conciliaciones',(SELECT coalesce(jsonb_agg(f),'[]') FROM (SELECT * FROM chefsy_club.cortes ORDER BY dia DESC LIMIT 14) f),
 'tickets',CASE WHEN analitica THEN (SELECT coalesce(jsonb_agg(f),'[]') FROM
    (SELECT nivel,round(avg(total_compra),2) promedio,sum(total_compra) ventas FROM
       (SELECT p.nivel,x.total AS total_compra FROM chefsy_club.compras x JOIN chefsy_club.padron p USING(telefono)) t
     GROUP BY nivel ORDER BY nivel) f) ELSE '[]'::jsonb END,
 'gastos',(SELECT coalesce(jsonb_agg(f),'[]') FROM (SELECT tipo,sum(puntos) puntos,count(*) cantidad,
   CASE WHEN analitica THEN sum(ventas) ELSE 0 END ventas FROM chefsy_club.bonos WHERE NOT anulado GROUP BY tipo) f));
END $$;

REVOKE ALL ON ALL TABLES IN SCHEMA chefsy_club FROM PUBLIC,anon,authenticated;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA chefsy_club FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.club_panel(text,int), public.club_guardar(jsonb,int,text),
  public.club_ficha(text,text,text,boolean,text,text), public.club_perfil(text,boolean,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.club_panel(text,int), public.club_guardar(jsonb,int,text),
  public.club_ficha(text,text,text,boolean,text,text), public.club_perfil(text,boolean,text) TO service_role;
-- 06:10 de Argentina en un servidor configurado en UTC. Sin pg_cron se registra al abrir el panel.
DO $$
BEGIN
 IF EXISTS(SELECT FROM pg_extension WHERE extname='pg_cron') THEN
   PERFORM cron.schedule('chefsy-club-corte','10 9 * * *','SELECT chefsy_club.corte()');
 END IF;
END $$;
NOTIFY pgrst, 'reload schema';
COMMIT;
