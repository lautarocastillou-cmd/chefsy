-- 037 · Canje de extras en la carta cuando el catálogo vive en el blob
--
-- La validación de compatibilidad de club_pedido_carta (028) solo miraba las
-- tablas normalizadas productos/modificadores. En producción esas tablas
-- pueden estar vacías mientras el catálogo real está en catalogo(id='principal')
-- (blob legacy), así que cualquier extra canjeable fallaba con
-- EXTRA_INCOMPATIBLE. Se mantiene la validación normalizada y se agrega el
-- mismo chequeo contra el blob como respaldo.
BEGIN;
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
  IF item IS NULL OR coalesce((item->>'precio')::numeric,0)<=0 OR NOT (
    EXISTS(
      SELECT FROM public.productos pr JOIN public.modificadores m ON m.id::text=substr(premio,7)
      WHERE pr.id::text=(item->>'idCatalogo') AND pr.activo IS TRUE AND to_jsonb(pr.modificadores_ids) ? m.id::text
    ) OR EXISTS(
      SELECT FROM public.catalogo c
      CROSS JOIN LATERAL jsonb_array_elements(c.productos) pr
      WHERE c.id='principal'
        AND pr->>'id'=(item->>'idCatalogo')
        AND coalesce((pr->>'activo')::boolean,true) IS TRUE
        AND EXISTS(
          SELECT FROM jsonb_array_elements_text(
            CASE WHEN jsonb_typeof(pr->'modificadoresIds')='array' THEN pr->'modificadoresIds' ELSE '[]'::jsonb END
          ) mid WHERE 'extra:'||mid=premio
        )
        AND EXISTS(
          SELECT FROM jsonb_array_elements(
            CASE WHEN jsonb_typeof(c.modificadores)='array' THEN c.modificadores ELSE '[]'::jsonb END
          ) m WHERE 'extra:'||(m->>'id')=premio
        )
    )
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
REVOKE ALL ON FUNCTION public.club_pedido_carta(jsonb,text,uuid,text,text,int,int) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.club_pedido_carta(jsonb,text,uuid,text,text,int,int) TO service_role;
NOTIFY pgrst,'reload schema';
COMMIT;
