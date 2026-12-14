-- La misma regla para caja, carta y repartidores. Instalar junto al
-- servidor que deja de acreditar al crear el pedido. Sin recálculo histórico.
BEGIN;
-- Las RPC de 012 ordenan los movimientos por creado_en. Incluso dos cambios
-- de estado en una transacción deben mantener su orden de inserción.
ALTER TABLE public.puntos_movimientos ALTER COLUMN creado_en SET DEFAULT clock_timestamp();
CREATE OR REPLACE FUNCTION chefsy_club.puntos_entrega() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
  pid text; tel text; original text; acreditado int; puntos int;
  regla jsonb; cada numeric:=20; porcentaje numeric;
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
    puntos:=floor(NEW.total/cada);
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
DROP TRIGGER IF EXISTS puntos_entrega ON public.pedidos;
CREATE TRIGGER puntos_entrega AFTER INSERT OR UPDATE OF estado OR DELETE ON public.pedidos
  FOR EACH ROW EXECUTE FUNCTION chefsy_club.puntos_entrega();
-- La 018 revoca el EXECUTE de las funciones del esquema, pero esta se crea
-- despues: sin esto conserva el permiso por defecto de PUBLIC.
REVOKE ALL ON FUNCTION chefsy_club.puntos_entrega() FROM PUBLIC,anon,authenticated;
COMMIT;
