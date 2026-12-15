-- Requiere 030. Estado del bot local de WhatsApp para el panel admin.
-- El bot manda un latido periodico a /api/puntos/bot/estado; el panel lee
-- bot_estado y bot_eventos con service_role. Los comandos (por ejemplo
-- reconectar) viajan en el siguiente latido.
BEGIN;
CREATE TABLE IF NOT EXISTS public.bot_estado (
  id smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  estado text NOT NULL CHECK (estado IN ('iniciando','esperando_qr','conectado','reconectando','desconectado','error','detenido')),
  numero text,
  nombre text,
  bateria smallint CHECK (bateria IS NULL OR (bateria BETWEEN 0 AND 100)),
  detalle text,
  qr text,
  qr_actualizado_en timestamptz,
  version text,
  mensajes integer,
  iniciado_en timestamptz NOT NULL DEFAULT clock_timestamp(),
  actualizado_en timestamptz NOT NULL DEFAULT clock_timestamp(),
  comando text,
  comando_solicitado_en timestamptz
);
CREATE TABLE IF NOT EXISTS public.bot_eventos (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tipo text NOT NULL,
  detalle text,
  creado_en timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS bot_eventos_creado ON public.bot_eventos (creado_en DESC);
ALTER TABLE public.bot_estado ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bot_eventos ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.bot_estado FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.bot_eventos FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.bot_estado TO service_role;
GRANT SELECT, INSERT, DELETE ON public.bot_eventos TO service_role;
COMMIT;
