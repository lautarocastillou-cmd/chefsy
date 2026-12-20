BEGIN;
DO $$
DECLARE
  n integer;
BEGIN
  IF current_database() <> 'chefsy_test' THEN RAISE EXCEPTION 'Solo base descartable'; END IF;

  -- Reserva parcial y tope por categoría.
  IF public.reservar_presupuesto_realtime('gps', 1000, '2026-12-01') <> 1000 THEN
    RAISE EXCEPTION 'primera reserva incorrecta';
  END IF;
  IF public.reservar_presupuesto_realtime('gps', 900000, '2026-12-01') <> 799000 THEN
    RAISE EXCEPTION 'la reserva no se limitó al presupuesto';
  END IF;
  IF public.reservar_presupuesto_realtime('gps', 10, '2026-12-01') <> 0 THEN
    RAISE EXCEPTION 'se reservó por encima del presupuesto';
  END IF;

  -- Categorías independientes.
  IF public.reservar_presupuesto_realtime('operaciones', 500, '2026-12-01') <> 500 THEN
    RAISE EXCEPTION 'operaciones no reservó en su propio presupuesto';
  END IF;

  -- Entradas inválidas no reservan nada.
  IF public.reservar_presupuesto_realtime('categoria-mala', 10, '2026-12-01') <> 0
     OR public.reservar_presupuesto_realtime('gps', 0, '2026-12-01') <> 0
     OR public.reservar_presupuesto_realtime(NULL, 10, '2026-12-01') <> 0 THEN
    RAISE EXCEPTION 'entrada inválida reservó presupuesto';
  END IF;

  SELECT reservado INTO n FROM public.presupuesto_realtime
  WHERE periodo = '2026-12-01' AND categoria = 'gps';
  IF n <> 800000 THEN
    RAISE EXCEPTION 'gps debería quedar en 800000 y quedó %', n;
  END IF;
END $$;
ROLLBACK;