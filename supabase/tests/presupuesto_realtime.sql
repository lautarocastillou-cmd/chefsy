BEGIN;
DO $$
DECLARE
  n integer;
  r record;
BEGIN
  IF current_database() <> 'chefsy_test' THEN RAISE EXCEPTION 'Solo base descartable'; END IF;

  SELECT * INTO r FROM public.reservar_presupuesto_realtime('gps', 1000, '2026-12-01');
  IF r.otorgado <> 1000 OR r.reservado_global <> 1000 OR r.restante_global <> 799000 OR r.modo <> 'normal' THEN
    RAISE EXCEPTION 'primera reserva incorrecta: %', r;
  END IF;

  SELECT * INTO r FROM public.reservar_presupuesto_realtime('gps', 900000, '2026-12-01');
  IF r.otorgado <> 799000 OR r.reservado_global <> 800000 OR r.modo <> 'limite' THEN
    RAISE EXCEPTION 'la reserva no se limitó al presupuesto: %', r;
  END IF;

  SELECT * INTO r FROM public.reservar_presupuesto_realtime('gps', 10, '2026-12-01');
  IF r.otorgado <> 0 OR r.modo <> 'limite' THEN
    RAISE EXCEPTION 'se reservó por encima del presupuesto: %', r;
  END IF;

  -- Categorías independientes.
  SELECT * INTO r FROM public.reservar_presupuesto_realtime('operaciones', 500, '2026-12-01');
  IF r.otorgado <> 500 OR r.categoria <> 'operaciones' THEN
    RAISE EXCEPTION 'operaciones no reservó en su propio presupuesto: %', r;
  END IF;

  -- Entradas inválidas devuelven cero sin violar el CHECK de categoría.
  SELECT * INTO r FROM public.reservar_presupuesto_realtime('categoria-mala', 10, '2026-12-01');
  IF r.otorgado <> 0 THEN RAISE EXCEPTION 'categoría inválida reservó presupuesto'; END IF;
  SELECT * INTO r FROM public.reservar_presupuesto_realtime('gps', 0, '2026-12-01');
  IF r.otorgado <> 0 THEN RAISE EXCEPTION 'unidades cero reservaron presupuesto'; END IF;
  SELECT * INTO r FROM public.reservar_presupuesto_realtime(NULL, 10, '2026-12-01');
  IF r.otorgado <> 0 THEN RAISE EXCEPTION 'categoría nula reservó presupuesto'; END IF;
END $$;
ROLLBACK;