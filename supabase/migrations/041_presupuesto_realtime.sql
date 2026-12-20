BEGIN;
-- Presupuesto global de mensajes de Realtime, coordinado entre instancias.
-- Cada instancia reserva bloques (p. ej. 1.000 mensajes estimados) y descuenta
-- de su saldo local en memoria; sin esto, el tope por instancia no protege
-- la cuota mensual de 2.000.000. Las categorías separan el GPS de las
-- operaciones para que el tracking nunca consuma el presupuesto de
-- pedidos/caja/cocina. El total reservable (1,4 M) deja 600 mil de margen.
CREATE TABLE IF NOT EXISTS public.presupuesto_realtime (
  periodo      date NOT NULL,
  categoria    text NOT NULL CHECK (categoria IN ('gps', 'operaciones', 'otros')),
  presupuesto  integer NOT NULL CHECK (presupuesto >= 0),
  reservado    integer NOT NULL DEFAULT 0 CHECK (reservado >= 0),
  actualizado_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (periodo, categoria)
);
ALTER TABLE public.presupuesto_realtime ENABLE ROW LEVEL SECURITY;

INSERT INTO public.presupuesto_realtime(periodo, categoria, presupuesto)
VALUES
  (date_trunc('month', now())::date, 'gps', 800000),
  (date_trunc('month', now())::date, 'operaciones', 400000),
  (date_trunc('month', now())::date, 'otros', 200000)
ON CONFLICT (periodo, categoria) DO NOTHING;

-- Reserva atómica: bloquea la fila del mes/categoría y otorga hasta el saldo.
-- La invoca sólo el servidor con service_role (sin políticas para anon/authenticated).
CREATE OR REPLACE FUNCTION public.reservar_presupuesto_realtime(
  p_categoria text,
  p_unidades integer,
  p_periodo date DEFAULT date_trunc('month', now())::date
)
RETURNS integer
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_presupuesto integer;
  v_reservado integer;
  v_otorgado integer;
BEGIN
  IF p_categoria IS NULL OR p_unidades IS NULL OR p_unidades <= 0 THEN
    RETURN 0;
  END IF;
  INSERT INTO public.presupuesto_realtime(periodo, categoria, presupuesto, reservado)
  VALUES (
    p_periodo,
    p_categoria,
    CASE p_categoria
      WHEN 'gps' THEN 800000
      WHEN 'operaciones' THEN 400000
      WHEN 'otros' THEN 200000
      ELSE 0
    END,
    0
  )
  ON CONFLICT (periodo, categoria) DO NOTHING;

  SELECT presupuesto, reservado INTO v_presupuesto, v_reservado
  FROM public.presupuesto_realtime
  WHERE periodo = p_periodo AND categoria = p_categoria
  FOR UPDATE;

  IF NOT FOUND OR v_presupuesto <= 0 THEN
    RETURN 0;
  END IF;

  v_otorgado := LEAST(p_unidades, v_presupuesto - v_reservado);
  IF v_otorgado > 0 THEN
    UPDATE public.presupuesto_realtime
    SET reservado = reservado + v_otorgado, actualizado_at = now()
    WHERE periodo = p_periodo AND categoria = p_categoria;
  END IF;
  RETURN v_otorgado;
END $$;

REVOKE ALL ON FUNCTION public.reservar_presupuesto_realtime(text, integer, date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reservar_presupuesto_realtime(text, integer, date) TO service_role;

NOTIFY pgrst, 'reload schema';
COMMIT;