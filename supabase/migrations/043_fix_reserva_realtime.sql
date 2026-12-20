BEGIN;
-- Corrección incremental de la 042: sus referencias a periodo/categoria
-- resultaban ambiguas frente a las variables de salida de la función
-- RETURNS TABLE y la ejecución fallaba en tiempo de planificación.
-- Se conserva la tabla y todo lo ya reservado.
CREATE OR REPLACE FUNCTION public.reservar_presupuesto_realtime(
  p_categoria text,
  p_unidades integer,
  p_periodo date DEFAULT date_trunc('month', now())::date
)
RETURNS TABLE (
  otorgado integer,
  presupuesto integer,
  reservado_global integer,
  restante_global integer,
  porcentaje_global integer,
  modo text,
  periodo date,
  categoria text
)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_presupuesto integer;
  v_reservado integer;
  v_otorgado integer;
  v_total integer;
BEGIN
  IF p_categoria IS NULL OR p_categoria NOT IN ('gps', 'operaciones', 'otros') THEN
    RETURN QUERY SELECT 0, 0, 0, 0, 0, 'limite'::text, p_periodo, p_categoria;
    RETURN;
  END IF;
  IF p_unidades IS NULL OR p_unidades <= 0 THEN
    RETURN QUERY SELECT 0, 0, 0, 0, 0, 'limite'::text, p_periodo, p_categoria;
    RETURN;
  END IF;

  INSERT INTO public.presupuesto_realtime(periodo, categoria, presupuesto, reservado)
  VALUES (
    p_periodo,
    p_categoria,
    CASE p_categoria WHEN 'gps' THEN 800000 WHEN 'operaciones' THEN 400000 ELSE 200000 END,
    0
  )
  ON CONFLICT ON CONSTRAINT presupuesto_realtime_pkey DO NOTHING;

  SELECT pr.presupuesto, pr.reservado INTO v_presupuesto, v_reservado
  FROM public.presupuesto_realtime AS pr
  WHERE pr.periodo = p_periodo AND pr.categoria = p_categoria
  FOR UPDATE OF pr;

  v_otorgado := LEAST(p_unidades, GREATEST(v_presupuesto - v_reservado, 0));
  IF v_otorgado > 0 THEN
    UPDATE public.presupuesto_realtime AS pr
    SET reservado = pr.reservado + v_otorgado, actualizado_at = now()
    WHERE pr.periodo = p_periodo AND pr.categoria = p_categoria;
    v_total := v_reservado + v_otorgado;
  ELSE
    v_total := v_reservado;
  END IF;

  RETURN QUERY SELECT
    v_otorgado,
    v_presupuesto,
    v_total,
    GREATEST(v_presupuesto - v_total, 0),
    CASE WHEN v_presupuesto > 0 THEN (v_total * 100 / v_presupuesto) ELSE 100 END,
    CASE
      WHEN v_total >= v_presupuesto THEN 'limite'
      WHEN v_total * 100 >= v_presupuesto * 90 THEN 'emergencia'
      WHEN v_total * 100 >= v_presupuesto * 75 THEN 'ahorro'
      WHEN v_total * 100 >= v_presupuesto * 60 THEN 'preventivo'
      ELSE 'normal'
    END::text,
    p_periodo,
    p_categoria;
END $$;

REVOKE ALL ON FUNCTION public.reservar_presupuesto_realtime(text, integer, date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reservar_presupuesto_realtime(text, integer, date) TO service_role;
GRANT SELECT, INSERT, UPDATE ON public.presupuesto_realtime TO service_role;

NOTIFY pgrst, 'reload schema';
COMMIT;