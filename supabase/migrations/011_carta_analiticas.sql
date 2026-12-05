-- ─────────────────────────────────────────────────────
-- 011_carta_analiticas.sql
-- Tabla de eventos anónimos de interacción en /carta
-- (vistas, toques por zona, variantes elegidas y envíos
-- por WhatsApp) para mapa de calor y ranking en admin.
-- ─────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.carta_eventos (
  id BIGSERIAL PRIMARY KEY,
  tipo TEXT NOT NULL CHECK (tipo IN ('vista_carta', 'clic_zona', 'clic_variante', 'enviar_whatsapp')),
  session_id TEXT NOT NULL,
  hoja_id TEXT,
  zona_id TEXT,
  nombre_zona TEXT,
  variante TEXT,
  producto_id TEXT,
  cantidad INTEGER NOT NULL DEFAULT 1,
  creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_carta_eventos_creado_en ON public.carta_eventos (creado_en DESC);
CREATE INDEX IF NOT EXISTS idx_carta_eventos_tipo_creado ON public.carta_eventos (tipo, creado_en DESC);
CREATE INDEX IF NOT EXISTS idx_carta_eventos_hoja_zona ON public.carta_eventos (hoja_id, zona_id);

ALTER TABLE public.carta_eventos ENABLE ROW LEVEL SECURITY;
