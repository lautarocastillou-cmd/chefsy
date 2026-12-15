-- Ejecutar completo en el editor SQL. Requiere las migraciones hasta 026.
-- La primera instalacion cierra las solicitudes de PIN del formato anterior.
BEGIN;
DO $base$
BEGIN
  IF to_regprocedure('public.club_alta_manual(text,text,text)') IS NULL
    OR to_regprocedure('public.club_ingresar(text,text)') IS NULL THEN
    RAISE EXCEPTION 'Revisar migraciones 024 a 026 antes de continuar';
  END IF;
END $base$;
DROP FUNCTION IF EXISTS public.club_solicitar_acceso(text,text,text,text,boolean);
DROP FUNCTION IF EXISTS public.solicitar_pin_cliente(text,text,text,text);
DROP FUNCTION IF EXISTS public.activar_solicitud_pin(text,text);
DROP FUNCTION IF EXISTS public.fijar_pin_admin(text,text,text,text,boolean);

ALTER TABLE public.puntos_solicitudes_pin
  DROP COLUMN IF EXISTS pin_hash,
  ADD COLUMN IF NOT EXISTS navegador text,
  ADD COLUMN IF NOT EXISTS prueba text,
  ADD COLUMN IF NOT EXISTS emitido_en timestamptz,
  ADD COLUMN IF NOT EXISTS verificado_en timestamptz,
  ADD COLUMN IF NOT EXISTS envios int NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS fallos int NOT NULL DEFAULT 0;
UPDATE public.puntos_solicitudes_pin SET estado='rechazada' WHERE estado='pendiente' AND navegador IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS club_navegador ON public.puntos_solicitudes_pin(navegador) WHERE navegador IS NOT NULL;

-- codigo es la referencia pública que se envía al chat. La prueba es el
-- HMAC del OTP de respuesta. El navegador conserva un secreto diferente.
CREATE OR REPLACE FUNCTION public.club_iniciar_verificacion(tel text, referencia text, huella text)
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
CREATE OR REPLACE FUNCTION public.club_estado_verificacion(huella text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT jsonb_build_object('telefono',telefono,'codigo',codigo) ||
    CASE WHEN verificado_en IS NULL THEN jsonb_build_object('estado','pendiente')
      ELSE jsonb_build_object('estado','verificada','recuperacion',recuperacion) END
  FROM public.puntos_solicitudes_pin
  WHERE navegador=huella AND estado='pendiente' AND creado_en>now()-interval '24 hours'
    AND (verificado_en IS NULL OR verificado_en>now()-interval '5 minutes')
$$;

CREATE OR REPLACE FUNCTION public.club_cancelar_verificacion(huella text,referencia text) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
  UPDATE public.puntos_solicitudes_pin SET estado='rechazada',prueba=NULL,navegador=NULL
    WHERE navegador=huella AND codigo=referencia AND estado='pendiente'
$$;

CREATE OR REPLACE FUNCTION public.club_emitir_codigo(tel text, referencia text, resumen text, actor text)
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
CREATE OR REPLACE FUNCTION public.club_verificar_codigo(huella text, referencia text, resumen text)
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

CREATE OR REPLACE FUNCTION public.club_completar_pin(huella text, referencia text, nombre_cliente text, pin text)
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

DO $previa$
BEGIN
  IF to_regprocedure('public.club_iniciar_verificacion(text,text,text)') IS NULL
    OR NOT EXISTS (SELECT FROM information_schema.columns WHERE table_schema='public'
      AND table_name='puntos_solicitudes_pin' AND column_name='navegador') THEN
    RAISE EXCEPTION 'Falta la migracion 027. Ejecutar completo supabase/operaciones/chefsitos_027_028.sql';
  END IF;
END $previa$;
CREATE OR REPLACE FUNCTION public.club_pedido_carta(datos jsonb,tel text,version_socio uuid,pin text,premio text,precio_pts int,indice int)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE p public.pedidos; item jsonb; extra public.premios; recibo jsonb; etiqueta text;
  ticket text; previo public.pedidos; linea jsonb;
BEGIN
  p:=jsonb_populate_record(NULL::public.pedidos,datos);
  IF p.id IS NULL OR tel IS NULL OR public.normalizar_telefono(p.telefono) IS DISTINCT FROM tel
    OR p.estado IS DISTINCT FROM 'nuevo' OR p.total IS NULL OR p.total<=0 OR p.es_prueba OR p.turno_tipo='prueba'
    OR p."metodoPago"='puntos' OR indice IS NULL OR indice<0 OR premio NOT LIKE 'extra:%'
    OR EXISTS(SELECT FROM jsonb_array_elements(p.productos::jsonb) x WHERE x ? 'canjeClub')
    THEN RAISE EXCEPTION 'PEDIDO_INVALIDO'; END IF;
  ticket:='canje-extra-'||p.id;
  PERFORM pg_advisory_xact_lock(hashtextextended(ticket,0));
  SELECT * INTO previo FROM public.pedidos WHERE id=p.id FOR UPDATE;
  IF NOT EXISTS(SELECT FROM public.puntos_cuentas WHERE telefono=tel AND version_pin=version_socio FOR UPDATE)
    THEN RAISE EXCEPTION 'SESION'; END IF;
  IF previo.id IS NOT NULL THEN
    SELECT x INTO linea FROM jsonb_array_elements(previo.productos::jsonb) x WHERE x->>'id'=ticket AND x->>'canjeClub'='true';
    IF linea IS NULL OR linea->>'idCatalogo' IS DISTINCT FROM premio OR linea->>'posicionPlato' IS DISTINCT FROM indice::text
      OR previo.estado='cancelado' OR public.normalizar_telefono(previo.telefono) IS DISTINCT FROM tel
      OR previo.total IS DISTINCT FROM p.total OR previo.puntos_gastados IS DISTINCT FROM precio_pts
      THEN RAISE EXCEPTION 'PEDIDO_INVALIDO'; END IF;
    RETURN jsonb_build_object('nombre',linea->>'nombre','puntos',previo.puntos_gastados,'repetido',true);
  END IF;
  item:=p.productos::jsonb->indice;
  IF item IS NULL OR coalesce((item->>'precio')::numeric,0)<=0 OR NOT EXISTS(
    SELECT FROM public.productos pr JOIN public.modificadores m ON m.id::text=substr(premio,7)
    WHERE pr.id::text=(item->>'idCatalogo') AND pr.activo IS TRUE AND to_jsonb(pr.modificadores_ids) ? m.id::text
  ) THEN RAISE EXCEPTION 'EXTRA_INCOMPATIBLE'; END IF;
  SELECT * INTO extra FROM public.premios WHERE id=premio AND producto_id=premio AND activo FOR UPDATE;
  IF NOT FOUND OR extra.precio_puntos IS DISTINCT FROM precio_pts THEN RAISE EXCEPTION 'PREMIO_NO_DISPONIBLE'; END IF;
  INSERT INTO public.pedidos(id,cliente,telefono,"tipoEntrega",direccion,coordenadas,"distanciaKm","costoEnvio",productos,
    total,estado,"metodoPago",observaciones,hora,fecha,created_at,cliente_id,puntos_gastados,puntos_ganados,archivado,turno_tipo,es_prueba)
  VALUES(p.id,p.cliente,p.telefono,p."tipoEntrega",p.direccion,p.coordenadas,p."distanciaKm",p."costoEnvio",p.productos,
    p.total,'nuevo',p."metodoPago",p.observaciones,p.hora,p.fecha,now(),p.cliente_id,0,0,false,p.turno_tipo,false);
  recibo:=public.club_adjuntar(tel,pin,premio,ticket,p.id);
  etiqueta:=extra.producto_nombre||' · para '||left(item->>'nombre',120)||' (Chefsitos)';
  UPDATE public.pedidos SET productos=jsonb_set(productos::jsonb,'{-1}',
    (productos::jsonb-> (-1))||jsonb_build_object('nombre',etiqueta,'posicionPlato',indice,'extraPara',item->>'id'))
    WHERE id=p.id;
  RETURN jsonb_build_object('nombre',etiqueta,'puntos',recibo->'puntos_gastados','repetido',false);
END $$;

-- La referencia del chat no autoriza un alta. Solo el enlace de respuesta,
-- emitido para el teléfono del pedido, habilita el formulario.
CREATE UNIQUE INDEX IF NOT EXISTS club_alta_por_pedido ON public.puntos_solicitudes_pin(pedido_id)
 WHERE pedido_id IS NOT NULL AND navegador IS NOT NULL AND estado='pendiente';
CREATE OR REPLACE FUNCTION public.club_alta_carta(destino text,tel text,referencia text,huella text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE p public.pedidos; s public.puntos_solicitudes_pin;
BEGIN
  SELECT * INTO p FROM public.pedidos WHERE id=destino AND estado IS DISTINCT FROM 'cancelado'
    AND NOT coalesce(es_prueba,false) AND "metodoPago" IS DISTINCT FROM 'puntos'
    AND created_at>now()-interval '24 hours' AND public.normalizar_telefono(telefono)=tel FOR UPDATE;
  IF NOT FOUND THEN RETURN NULL; END IF;
  SELECT * INTO s FROM public.puntos_solicitudes_pin WHERE pedido_id=destino AND telefono=tel ORDER BY creado_en DESC LIMIT 1;
  IF FOUND THEN RETURN CASE WHEN s.estado='pendiente' THEN s.codigo END; END IF;
  PERFORM public.club_iniciar_verificacion(tel,referencia,huella);
  UPDATE public.puntos_solicitudes_pin SET pedido_id=destino,nombre=left(trim(p.cliente),60),recuperacion=false
    WHERE navegador=huella AND codigo=referencia;
  RETURN referencia;
END $$;

CREATE OR REPLACE FUNCTION public.club_abrir_alta(referencia text,resumen text,huella text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE s public.puntos_solicitudes_pin; c public.puntos_cuentas;
BEGIN
  SELECT * INTO c FROM public.puntos_cuentas WHERE telefono=(
    SELECT telefono FROM public.puntos_solicitudes_pin WHERE codigo=referencia AND pedido_id IS NOT NULL
  ) FOR UPDATE;
  IF NOT FOUND THEN RETURN NULL; END IF;
  SELECT * INTO s FROM public.puntos_solicitudes_pin WHERE codigo=referencia AND telefono=c.telefono
    AND pedido_id IS NOT NULL AND estado='pendiente' AND NOT recuperacion AND verificado_en IS NULL
    AND prueba=resumen AND emitido_en>clock_timestamp()-interval '10 minutes' AND creado_en>now()-interval '24 hours' FOR UPDATE;
  IF NOT FOUND OR NOT EXISTS(SELECT FROM public.pedidos WHERE id=s.pedido_id AND estado IS DISTINCT FROM 'cancelado'
    AND public.normalizar_telefono(telefono)=c.telefono) THEN RETURN NULL; END IF;
  IF c.pin_hash IS NOT NULL THEN
    UPDATE public.puntos_solicitudes_pin SET estado='rechazada',navegador=NULL,prueba=NULL WHERE id=s.id;
    RETURN jsonb_build_object('estado','ingresar','telefono',c.telefono);
  END IF;
  UPDATE public.puntos_solicitudes_pin SET navegador=huella,verificado_en=clock_timestamp(),prueba=NULL WHERE id=s.id;
  RETURN jsonb_build_object('estado','verificada','telefono',c.telefono,'nombre',s.nombre,'codigo',s.codigo);
END $$;

CREATE OR REPLACE FUNCTION public.club_estado_verificacion(huella text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT jsonb_build_object('telefono',telefono,'codigo',codigo) ||
    CASE WHEN verificado_en IS NULL THEN jsonb_build_object('estado','pendiente')
      ELSE jsonb_build_object('estado','verificada','recuperacion',recuperacion,'nombre',nombre) END
  FROM public.puntos_solicitudes_pin WHERE navegador=huella AND estado='pendiente' AND creado_en>now()-interval '24 hours'
    AND (verificado_en IS NULL OR verificado_en>now()-interval '5 minutes')
$$;

CREATE OR REPLACE FUNCTION public.club_solicitudes() RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT coalesce(jsonb_agg(f ORDER BY f."creadoEn"),'[]'::jsonb) FROM (
    SELECT s.id,s.telefono,s.codigo,s.recuperacion,s.creado_en AS "creadoEn",s.emitido_en AS "emitidoEn",s.envios,s.pedido_id AS "pedidoId"
    FROM public.puntos_solicitudes_pin s WHERE estado='pendiente' AND verificado_en IS NULL AND creado_en>now()-interval '24 hours'
    ORDER BY s.emitido_en NULLS FIRST,s.creado_en LIMIT 100
  ) f
$$;
REVOKE ALL ON FUNCTION public.club_pedido_carta(jsonb,text,uuid,text,text,int,int),
 public.club_alta_carta(text,text,text,text),public.club_abrir_alta(text,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.club_pedido_carta(jsonb,text,uuid,text,text,int,int),
 public.club_alta_carta(text,text,text,text),public.club_abrir_alta(text,text,text) TO service_role;
NOTIFY pgrst,'reload schema';
COMMIT;

SELECT 'Chefsitos 027 y 028 instaladas' AS resultado;
