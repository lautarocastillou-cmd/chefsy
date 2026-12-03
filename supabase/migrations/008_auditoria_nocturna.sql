-- =============================================================================
-- CHEFSY — 008_auditoria_nocturna.sql
-- Tablas para el Panel de Auditoría Nocturna:
--   1. caja_movimientos: gastos, retiros del dueño e ingresos manuales de caja
--   2. cierres_auditoria: arqueo físico, origen de pago a cadetes y sello del jefe
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.caja_movimientos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  fecha TEXT NOT NULL,
  turno_tipo TEXT NOT NULL DEFAULT 'noche',
  tipo TEXT NOT NULL CHECK (tipo IN ('egreso', 'retiro_dueno', 'ingreso')),
  categoria TEXT NOT NULL DEFAULT 'Otros',
  concepto TEXT NOT NULL,
  monto NUMERIC NOT NULL CHECK (monto >= 0),
  origen_fondos TEXT NOT NULL DEFAULT 'caja_efectivo' CHECK (origen_fondos IN ('caja_efectivo', 'transferencia', 'aparte')),
  creado_por TEXT,
  notas TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_caja_movimientos_fecha_turno
  ON public.caja_movimientos (fecha, turno_tipo);

ALTER TABLE public.caja_movimientos ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Service role full access on caja_movimientos" ON public.caja_movimientos;
CREATE POLICY "Service role full access on caja_movimientos"
  ON public.caja_movimientos
  FOR ALL
  USING (auth.role() = 'service_role')
  WITH CHECK (auth.role() = 'service_role');

CREATE TABLE IF NOT EXISTS public.cierres_auditoria (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  fecha TEXT NOT NULL,
  turno_tipo TEXT NOT NULL DEFAULT 'noche',
  efectivo_contado NUMERIC,
  efectivo_esperado NUMERIC,
  diferencia_efectivo NUMERIC,
  detalle_billetes JSONB NOT NULL DEFAULT '{}'::jsonb,
  pagos_cadetes_origen JSONB NOT NULL DEFAULT '{}'::jsonb,
  notas_cajero TEXT NOT NULL DEFAULT '',
  cerrado_por TEXT,
  auditado BOOLEAN NOT NULL DEFAULT false,
  auditado_por TEXT,
  auditado_at TIMESTAMPTZ,
  notas_jefe TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT cierres_auditoria_fecha_turno_key UNIQUE (fecha, turno_tipo)
);

ALTER TABLE public.cierres_auditoria ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Service role full access on cierres_auditoria" ON public.cierres_auditoria;
CREATE POLICY "Service role full access on cierres_auditoria"
  ON public.cierres_auditoria
  FOR ALL
  USING (auth.role() = 'service_role')
  WITH CHECK (auth.role() = 'service_role');
