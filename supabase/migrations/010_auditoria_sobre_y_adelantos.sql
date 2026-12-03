-- =============================================================================
-- CHEFSY — 010_auditoria_sobre_y_adelantos.sql
-- 1. Agrega fondo_para_manana y sobre_dueno en public.cierres_auditoria
-- 2. Agrega empleado_nombre, saldado, saldado_at y saldado_por en public.caja_movimientos
--    + backfill idempotente para adelantos ya registrados
-- =============================================================================

ALTER TABLE public.cierres_auditoria
  ADD COLUMN IF NOT EXISTS fondo_para_manana NUMERIC
    CHECK (fondo_para_manana IS NULL OR fondo_para_manana >= 0),
  ADD COLUMN IF NOT EXISTS sobre_dueno NUMERIC
    CHECK (sobre_dueno IS NULL OR sobre_dueno >= 0);

CREATE INDEX IF NOT EXISTS idx_cierres_auditoria_turno_fecha_desc
  ON public.cierres_auditoria (turno_tipo, fecha DESC);

ALTER TABLE public.caja_movimientos
  ADD COLUMN IF NOT EXISTS empleado_nombre TEXT,
  ADD COLUMN IF NOT EXISTS saldado BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS saldado_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS saldado_por TEXT;

UPDATE public.caja_movimientos
SET empleado_nombre = NULLIF(
  BTRIM(SPLIT_PART(REGEXP_REPLACE(concepto, '^\s*Adelanto\s+a\s+', '', 'i'), '·', 1)),
  ''
)
WHERE tipo = 'adelanto_sueldo'
  AND (empleado_nombre IS NULL OR BTRIM(empleado_nombre) = '')
  AND concepto ~* '^\s*Adelanto\s+a\s+';

CREATE INDEX IF NOT EXISTS idx_caja_movimientos_adelantos_pendientes
  ON public.caja_movimientos (tipo, saldado, fecha)
  WHERE tipo = 'adelanto_sueldo' AND saldado = false;
