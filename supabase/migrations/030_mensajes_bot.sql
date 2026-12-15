-- Requiere 027. Registro de cada mensaje de WhatsApp que se prepara desde
-- emitirCodigo: qué texto salió, a qué número y quién lo emitió (el bot o un
-- administrador). La tabla solo se lee desde el panel admin con service_role.
BEGIN;
CREATE TABLE public.mensajes_bot (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  telefono text NOT NULL,
  referencia text NOT NULL,
  texto text NOT NULL,
  origen text NOT NULL CHECK (origen IN ('bot','admin')),
  actor text NOT NULL,
  enviado_en timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX mensajes_bot_enviado ON public.mensajes_bot (enviado_en DESC);
ALTER TABLE public.mensajes_bot ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.mensajes_bot FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT ON public.mensajes_bot TO service_role;
COMMIT;
