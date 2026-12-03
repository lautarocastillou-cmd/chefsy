-- =============================================================================
-- CHEFSY — 009_auditoria_cortesias_y_movimientos.sql
-- 1. Amplía los tipos permitidos en caja_movimientos para diferenciar:
--    egreso (gasto del día), proveedor, adelanto_sueldo, retiro_dueno, ingreso
-- 2. Crea la tabla cortesias_noche para invitaciones, errores de cocina,
--    compensaciones y descuentos (separados de ventas y con descuento opcional de stock)
-- =============================================================================

ALTER TABLE public.caja_movimientos
  DROP CONSTRAINT IF EXISTS caja_movimientos_tipo_check;

ALTER TABLE public.caja_movimientos
  ADD CONSTRAINT caja_movimientos_tipo_check
  CHECK (tipo IN ('egreso', 'proveedor', 'adelanto_sueldo', 'retiro_dueno', 'ingreso'));

CREATE TABLE IF NOT EXISTS public.cortesias_noche (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  fecha TEXT NOT NULL,
  turno_tipo TEXT NOT NULL DEFAULT 'noche',
  tipo TEXT NOT NULL CHECK (tipo IN ('invitacion_dueno', 'error_cocina', 'compensacion_demora', 'descuento', 'otro')),
  producto_id TEXT,
  producto_nombre TEXT NOT NULL,
  categoria_nombre TEXT,
  cantidad INTEGER NOT NULL DEFAULT 1 CHECK (cantidad >= 1),
  valor_estimado NUMERIC NOT NULL DEFAULT 0 CHECK (valor_estimado >= 0),
  motivo TEXT NOT NULL DEFAULT '',
  descontar_stock BOOLEAN NOT NULL DEFAULT true,
  creado_por TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_cortesias_noche_fecha_turno
  ON public.cortesias_noche (fecha, turno_tipo);

ALTER TABLE public.cortesias_noche ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Service role full access on cortesias_noche" ON public.cortesias_noche;
CREATE POLICY "Service role full access on cortesias_noche"
  ON public.cortesias_noche
  FOR ALL
  USING (auth.role() = 'service_role')
  WITH CHECK (auth.role() = 'service_role');
