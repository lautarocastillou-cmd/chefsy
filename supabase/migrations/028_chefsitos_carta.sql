-- Requiere 027. Una unidad de un extra por pedido, con el débito y
-- la comanda en la misma transacción. Las devoluciones las resuelve 019.
BEGIN;
DO $previa$
BEGIN
  IF to_regprocedure('public.club_iniciar_verificacion(text,text,text)') IS NULL
    OR NOT EXISTS (SELECT FROM information_schema.columns WHERE table_schema='public'
      AND table_name='puntos_solicitudes_pin' AND column_name='navegador') THEN
    RAISE EXCEPTION 'Falta la migracion 027. Ejecutar completo supabase/operaciones/chefsitos_027_028.sql';
  END IF;
END $previa$;
CREATE FUNCTION public.club_pedido_carta(datos jsonb,tel text,version_socio uuid,pin text,premio text,precio_pts int,indice int)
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
CREATE UNIQUE INDEX club_alta_por_pedido ON public.puntos_solicitudes_pin(pedido_id)
 WHERE pedido_id IS NOT NULL AND navegador IS NOT NULL AND estado='pendiente';
CREATE FUNCTION public.club_alta_carta(destino text,tel text,referencia text,huella text)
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

CREATE FUNCTION public.club_abrir_alta(referencia text,resumen text,huella text)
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
