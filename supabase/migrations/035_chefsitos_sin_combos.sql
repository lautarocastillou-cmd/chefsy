-- 035 · Los combos y promociones no suman Chefsitos.
-- El total del pedido no se toca: sigue siendo lo que paga el cliente.
-- Lo que cambia es la base de cálculo de puntos, que descuenta el valor de
-- los ítems cuyo producto está marcado como combo/promoción.
--
-- El servidor marca cada ítem ("sinChefsitos") con el catálogo completo que
-- usa la carta (tabla + blob + respaldo estático). Como red de seguridad, la
-- función también consulta las fuentes que ve la base:
--   • public.productos.es_combo  (tabla normalizada), o
--   • public.catalogo.productos  (blob legacy, campo esCombo/es_combo).
--
-- Se mantiene la acreditación al entregar y la idempotencia de 012/025.
BEGIN;

-- ¿El producto está marcado como combo/promo en el catálogo?
CREATE OR REPLACE FUNCTION chefsy_club.producto_es_combo(p_id text)
RETURNS boolean
LANGUAGE plpgsql STABLE
SET search_path = pg_catalog
AS $$
DECLARE
  v_id text := btrim(coalesce(p_id, ''));
  marca boolean := false;
BEGIN
  IF v_id = '' THEN RETURN false; END IF;

  -- Tabla normalizada del catálogo (la que escribe el panel de productos).
  IF to_regclass('public.productos') IS NOT NULL THEN
    BEGIN
      SELECT coalesce(bool_or(coalesce(p.es_combo, false)), false)
        INTO marca
        FROM public.productos p
       WHERE p.id = v_id;
    EXCEPTION WHEN undefined_column THEN
      marca := false;
    END;
    IF marca THEN RETURN true; END IF;
  END IF;

  -- Blob legacy del catálogo, que en producción hace de respaldo.
  IF to_regclass('public.catalogo') IS NOT NULL THEN
    BEGIN
      SELECT coalesce(bool_or(
               lower(coalesce(prod->>'esCombo', prod->>'es_combo', 'false'))
                 IN ('true', 't', '1')
             ), false)
        INTO marca
        FROM public.catalogo c
        CROSS JOIN LATERAL jsonb_array_elements(
          CASE WHEN jsonb_typeof(c.productos) = 'array' THEN c.productos ELSE '[]'::jsonb END
        ) AS prod
       WHERE prod->>'id' = v_id;
    EXCEPTION WHEN undefined_column THEN
      marca := false;
    END;
  END IF;

  RETURN coalesce(marca, false);
END $$;

-- ¿El ítem del pedido es un combo/promo? La marca "sinChefsitos" la pone
-- el servidor al crear o editar el pedido, resolviendo el catálogo completo
-- (incluido el respaldo estático). El catálogo queda como respaldo para los
-- pedidos viejos, creados antes de esta migración.
CREATE OR REPLACE FUNCTION chefsy_club.item_es_combo(p_item jsonb)
RETURNS boolean
LANGUAGE sql STABLE
SET search_path = pg_catalog
AS $$
  SELECT coalesce((p_item->>'sinChefsitos') = 'true', false)
      OR EXISTS (
        SELECT 1
        FROM unnest(ARRAY[
          p_item->>'idCatalogo',
          p_item->>'idProductoCatalogo',
          p_item->>'productoId',
          p_item->>'producto_id',
          p_item->>'id_producto',
          p_item->>'id'
        ]) AS candidato(id)
        WHERE candidato.id IS NOT NULL
          AND btrim(candidato.id) <> ''
          AND chefsy_club.producto_es_combo(btrim(candidato.id))
      )
$$;

-- Suma el valor de los ítems combo/promo dentro de un pedido. Es lo que se
-- descuenta del total antes de calcular los Chefsitos.
CREATE OR REPLACE FUNCTION chefsy_club.valor_combos(p_productos jsonb)
RETURNS numeric
LANGUAGE sql STABLE
SET search_path = pg_catalog
AS $$
  SELECT coalesce(sum(
    CASE
      WHEN coalesce(item->>'precio', item->>'precioUnitario', '') ~ '^[0-9]+([.][0-9]+)?$'
       AND (item->>'cantidad') ~ '^[0-9]+$'
      THEN (coalesce(item->>'precio', item->>'precioUnitario'))::numeric
           * (item->>'cantidad')::numeric
      ELSE 0
    END
  ), 0)
  FROM jsonb_array_elements(
    CASE WHEN jsonb_typeof(p_productos) = 'array' THEN p_productos ELSE '[]'::jsonb END
  ) AS item
  WHERE chefsy_club.item_es_combo(item)
$$;

-- Misma lógica de 025, con la base de puntos descontando combos/promos.
CREATE OR REPLACE FUNCTION chefsy_club.puntos_entrega() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
  pid text; tel text; original text; acreditado int; puntos int;
  regla jsonb; cada numeric:=20; porcentaje numeric; combos numeric;
BEGIN
  IF TG_OP='UPDATE' AND NEW.estado IS NOT DISTINCT FROM OLD.estado THEN RETURN NULL; END IF;
  IF TG_OP='DELETE' THEN
    pid:=OLD.id;
  ELSE
    pid:=NEW.id;
    IF NEW.estado IS DISTINCT FROM 'entregado' AND NEW.estado IS DISTINCT FROM 'cancelado'
       AND (TG_OP='INSERT' OR OLD.estado IS DISTINCT FROM 'entregado') THEN RETURN NULL; END IF;
  END IF;
  SELECT min(telefono), coalesce(sum(m.puntos),0) INTO original, acreditado
    FROM public.puntos_movimientos m WHERE pedido_id=pid AND concepto IN ('pedido','cancelacion');
  IF TG_OP='DELETE' OR NEW.estado IS DISTINCT FROM 'entregado' THEN
    IF acreditado>0 THEN
      PERFORM public.revertir_puntos_pedido(original,pid,acreditado);
      IF TG_OP='UPDATE' THEN UPDATE public.pedidos SET puntos_ganados=0 WHERE id=pid; END IF;
    END IF;
    RETURN NULL;
  END IF;
  IF acreditado>0 OR coalesce(NEW.es_prueba,false) OR NEW."metodoPago"='puntos'
     OR coalesce(NEW.total,0)<=0 THEN RETURN NULL; END IF;
  IF to_jsonb(NEW)->>'turno_tipo'='prueba' THEN RETURN NULL; END IF;
  tel:=public.normalizar_telefono(NEW.telefono);
  -- Si el pedido fue editado y ahora tiene otro telefono, la reversion
  -- sigue yendo al telefono del LIBRO (original), que es quien recibio
  -- los puntos. Abortar la reversion dejaba los puntos de un pedido
  -- cancelado en la cuenta equivocada.
  IF tel IS NULL THEN RETURN NULL; END IF;
  IF original IS NOT NULL THEN tel:=original; END IF;
  IF original IS NULL THEN
    SELECT prioridades::jsonb->'puntos' INTO regla FROM public.configuracion_operativa WHERE id=1;
    IF regla->>'activo'='false' THEN RETURN NULL; END IF;
    IF regla->>'cadaPesos' ~ '^[0-9]+([.][0-9]+)?$' THEN
      cada:=greatest(1,least(100000,floor((regla->>'cadaPesos')::numeric)));
    END IF;
    IF regla->>'porcentaje' ~ '^[0-9]+([.][0-9]+)?$' THEN
      porcentaje:=(regla->>'porcentaje')::numeric;
      IF porcentaje>0 THEN cada:=greatest(1,least(100000,floor(100*cada/porcentaje))); END IF;
    END IF;
    -- Los combos/promos se cobran, pero no generan Chefsitos.
    combos:=chefsy_club.valor_combos(NEW.productos);
    puntos:=floor(greatest(0,coalesce(NEW.total,0)-combos)/cada);
  ELSE
    -- La RPC repone el importe original de un pedido anulado.
    puntos:=1;
  END IF;
  IF puntos>0 THEN
    puntos:=public.acreditar_puntos_pedido(tel,pid,puntos,NEW.cliente);
    IF puntos>0 THEN UPDATE public.pedidos SET puntos_ganados=puntos WHERE id=pid; END IF;
  END IF;
  RETURN NULL;
END $$;

REVOKE ALL ON FUNCTION chefsy_club.producto_es_combo(text) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION chefsy_club.item_es_combo(jsonb) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION chefsy_club.valor_combos(jsonb) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION chefsy_club.puntos_entrega() FROM PUBLIC,anon,authenticated;
COMMIT;
