-- ─────────────────────────────────────────────────────
-- 015_solicitud_pin_cliente.sql
-- El cliente propone su PIN y lo activa con un codigo que el local confirma.
--
-- QUE RESUELVE
-- La migracion 014 cambio el dueño del PIN inicial: lo fija el local. Eso
-- cierra el ataque del "primer claimant wins" (verificado en la base viva:
-- definir_pin_puntos con pin_actual NULL creaba el PIN con solo el
-- telefono), pero deja una friccion: el local tiene que escribir el PIN a
-- mano, y se lo tiene que comunicar al cliente de otra forma.
--
-- Esta migracion saca esa friccion sin abrir la puerta:
--   1. El cliente elige su propio PIN de 4 digitos (no se lo elige otro).
--   2. La app genera un CODIGO de activacion y se lo muestra.
--   3. El cliente manda el codigo por WhatsApp al local (wa.me, que ya se
--      usa para confirmar pedidos y no necesita cuenta de Meta).
--   4. El local ve el pedido en pantalla y activa el PIN desde el panel.
--
-- El atacante puede proponer un PIN, pero NO puede activarlo: activar es
-- una accion del local, que ademas tiene el pedido delante para verificar
-- que el PIN es de esa persona. Eso es exactamente lo que falta en el
-- modelo de la 014.
--
-- GARANTIAS
--   • El PIN nunca se guarda en claro: solo su hash (2000 iteraciones).
--   • El codigo es un indice UNICO: no hay dos activaciones con el mismo.
--   • Solo service_role puede ejecutar las funciones.
--   • Queda registrado quien activo cada PIN y cuando.
--   • La solicitud caduca a las 24 horas.
--   • Si el PIN pendiente se cambia por otro, el anterior deja de servir.
--
-- Idempotente: se puede correr mas de una vez.
-- ─────────────────────────────────────────────────────

-- ─────────────────────────────────────────────────────
-- 1. TABLA DE SOLICITUDES
-- ─────────────────────────────────────────────────────
-- Una fila por pedido de PIN. El cliente propone, el local aprueba.
CREATE TABLE IF NOT EXISTS public.puntos_solicitudes_pin (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  telefono       TEXT NOT NULL REFERENCES public.puntos_cuentas(telefono) ON DELETE CASCADE,
  codigo         TEXT NOT NULL,
  pin_hash       TEXT NOT NULL,
  estado         TEXT NOT NULL DEFAULT 'pendiente'
                   CHECK (estado IN ('pendiente', 'aprobada', 'rechazada')),
  pedido_id      TEXT,
  creado_en      TIMESTAMPTZ NOT NULL DEFAULT now(),
  activado_en    TIMESTAMPTZ,
  activado_por   TEXT
);

-- El codigo identifica la solicitud: dos activaciones no pueden tener el
-- mismo codigo, asi que el local no puede activar dos veces por error.
CREATE UNIQUE INDEX IF NOT EXISTS idx_solicitudes_pin_codigo
  ON public.puntos_solicitudes_pin (codigo);

-- Para que el panel liste las pendientes rapido.
CREATE INDEX IF NOT EXISTS idx_solicitudes_pin_estado
  ON public.puntos_solicitudes_pin (estado, creado_en DESC);

-- Una sola solicitud pendiente por telefono: el cliente no puede dejar
-- cinco codigos vivos al mismo tiempo.
CREATE UNIQUE INDEX IF NOT EXISTS idx_solicitudes_pin_pendiente_uniq
  ON public.puntos_solicitudes_pin (telefono)
  WHERE estado = 'pendiente';

ALTER TABLE public.puntos_solicitudes_pin ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.puntos_solicitudes_pin FORCE ROW LEVEL SECURITY;

-- ─────────────────────────────────────────────────────
-- 2. EL CLIENTE PROPONE SU PIN
-- ─────────────────────────────────────────────────────
-- Devuelve el codigo de activacion. Lanza:
--   PIN_INVALIDO          -> el PIN no son 4 digitos
--   CODIGO_INVALIDO       -> el codigo no tiene el formato AAAA-99
--   CODIGO_EN_USO         -> ese codigo ya existe (chance bajisima)
--   YA_TIENE_PIN          -> la cuenta ya tiene PIN: no se propone otro
--   SIN_PEDIDOS_ENTREGADOS -> la cuenta nunca compro: no puede tener saldo
--
-- Si el cliente vuelve a proponer, se reemplaza su solicitud pendiente
-- anterior: la vieja queda invalidada (su codigo no sirve mas).
CREATE OR REPLACE FUNCTION public.solicitar_pin_cliente(
  p_telefono text,
  p_pin      text,
  p_codigo   text,
  p_pedido   text DEFAULT NULL
)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_cuenta    public.puntos_cuentas;
  v_hash      text := public.hash_pin_puntos(p_pin);
  v_codigo    text := UPPER(BTRIM(left(COALESCE(p_codigo, ''), 7)));
  v_entregados integer;
BEGIN
  IF v_hash IS NULL THEN
    RAISE EXCEPTION 'PIN_INVALIDO' USING ERRCODE = '22023';
  END IF;

  IF v_codigo !~ '^[A-Z0-9]{4}-[0-9]{2}$' THEN
    RAISE EXCEPTION 'CODIGO_INVALIDO' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_cuenta FROM public.obtener_puntos_cuenta(p_telefono);

  -- Si ya tiene PIN, no se propone otro por esta via: para cambiarlo, el
  -- cliente usa el flujo de cambio (que pide el PIN actual).
  IF v_cuenta.pin_hash IS NOT NULL THEN
    RAISE EXCEPTION 'YA_TIENE_PIN' USING ERRCODE = 'P0001';
  END IF;

  -- Hay que haber comprado de verdad con este numero: una cuenta sin saldo
  -- no tiene nada que proteger.
  SELECT COUNT(*) INTO v_entregados
  FROM public.pedidos p
  WHERE public.normalizar_telefono(regexp_replace(p.telefono, '\D', '', 'g')) = v_cuenta.telefono
    AND p.estado = 'entregado'
    AND COALESCE(p.es_prueba, false) = false
    AND p."metodoPago" <> 'puntos'
    AND p.total > 0;

  IF v_entregados = 0 THEN
    RAISE EXCEPTION 'SIN_PEDIDOS_ENTREGADOS' USING ERRCODE = 'P0001';
  END IF;

  -- La solicitud anterior del mismo telefono queda invalida.
  UPDATE public.puntos_solicitudes_pin
     SET estado = 'rechazada'
   WHERE telefono = v_cuenta.telefono AND estado = 'pendiente';

  INSERT INTO public.puntos_solicitudes_pin
    (telefono, codigo, pin_hash, estado, pedido_id)
  VALUES
    (v_cuenta.telefono, v_codigo, v_hash, 'pendiente', NULLIF(left(COALESCE(p_pedido, ''), 64), ''));

  RETURN v_codigo;
END;
$$;

-- ─────────────────────────────────────────────────────
-- 3. EL LOCAL ACTIVA EL PIN
-- ─────────────────────────────────────────────────────
-- Devuelve el saldo de la cuenta. Lanza:
--   CODIGO_NO_ENCONTRADO -> no hay ninguna solicitud con ese codigo
--   SOLICITUD_YA_RESUELTA -> la solicitud ya se aprobo o se rechazo
--   SOLICITUD_VENCIDA     -> tiene mas de 24 horas
--
-- Activar una solicitud pone el PIN en la cuenta: el PIN que propuso el
-- cliente queda activo y puede canjear.
CREATE OR REPLACE FUNCTION public.activar_solicitud_pin(
  p_codigo text,
  p_actor  text DEFAULT NULL
)
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_solicitud public.puntos_solicitudes_pin;
  v_cuenta    public.puntos_cuentas;
  v_codigo    text := UPPER(BTRIM(left(COALESCE(p_codigo, ''), 7)));
  v_actor     text := NULLIF(BTRIM(left(COALESCE(p_actor, ''), 80)), '');
BEGIN
  SELECT * INTO v_solicitud
  FROM public.puntos_solicitudes_pin
  WHERE codigo = v_codigo;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'CODIGO_NO_ENCONTRADO' USING ERRCODE = 'P0001';
  END IF;

  IF v_solicitud.estado <> 'pendiente' THEN
    RAISE EXCEPTION 'SOLICITUD_YA_RESUELTA' USING ERRCODE = 'P0001';
  END IF;

  -- La solicitud caduca: el PIN no es urgente y una solicitud vieja sin
  -- activar es ruido (y una ventana para alguien con un pedido viejo).
  IF now() - v_solicitud.creado_en > INTERVAL '24 hours' THEN
    UPDATE public.puntos_solicitudes_pin
       SET estado = 'rechazada'
     WHERE id = v_solicitud.id;
    RAISE EXCEPTION 'SOLICITUD_VENCIDA' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_cuenta
  FROM public.puntos_cuentas
  WHERE telefono = v_solicitud.telefono
  FOR UPDATE;

  UPDATE public.puntos_solicitudes_pin
     SET estado = 'aprobada',
         activado_en = now(),
         activado_por = v_actor
   WHERE id = v_solicitud.id;

  UPDATE public.puntos_cuentas
     SET pin_hash = v_solicitud.pin_hash,
         pin_creado_en = now(),
         pin_fijado_por = v_actor,
         pin_fijado_en = now(),
         actualizado_en = now()
   WHERE telefono = v_solicitud.telefono;

  RETURN COALESCE((
    SELECT SUM(m.puntos)
    FROM public.puntos_movimientos m
    WHERE m.telefono = v_solicitud.telefono
  ), 0)::integer;
END;
$$;

-- ─────────────────────────────────────────────────────
-- 4. EL LOCAL RECHAZA UNA SOLICITUD
-- ─────────────────────────────────────────────────────
-- Para cuando el codigo no corresponde a nadie. El cliente puede proposer
-- uno nuevo en cualquier momento.
CREATE OR REPLACE FUNCTION public.rechazar_solicitud_pin(
  p_codigo text,
  p_actor  text DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_codigo text := UPPER(BTRIM(left(COALESCE(p_codigo, ''), 7)));
BEGIN
  UPDATE public.puntos_solicitudes_pin
     SET estado = 'rechazada',
         activado_en = now(),
         activado_por = NULLIF(BTRIM(left(COALESCE(p_actor, ''), 80)), '')
   WHERE codigo = v_codigo AND estado = 'pendiente';

  RETURN FOUND;
END;
$$;

-- ─────────────────────────────────────────────────────
-- 5. PERMISOS DE EJECUCIÓN
-- ─────────────────────────────────────────────────────
REVOKE ALL ON FUNCTION public.solicitar_pin_cliente(text, text, text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.solicitar_pin_cliente(text, text, text, text)
  TO service_role;

REVOKE ALL ON FUNCTION public.activar_solicitud_pin(text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.activar_solicitud_pin(text, text)
  TO service_role;

REVOKE ALL ON FUNCTION public.rechazar_solicitud_pin(text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rechazar_solicitud_pin(text, text)
  TO service_role;

-- Refresca el cache de PostgREST para que las RPC esten disponibles ya.
NOTIFY pgrst, 'reload schema';

-- ─────────────────────────────────────────────────────
-- VERIFICACIÓN
-- ─────────────────────────────────────────────────────
-- El cliente propone su PIN y recibe el codigo:
--   SELECT public.solicitar_pin_cliente('3815554444', '1234', 'A7K-42', NULL);
--
-- El local lo activa:
--   SELECT public.activar_solicitud_pin('A7K-42', 'admin');
--
-- Con el PIN activo, el cliente canjea:
--   SELECT public.canjear_premio('3815554444', '1234', 'premio-x', 'canje-1');
--
-- El local puede rechazar:
--   SELECT public.rechazar_solicitud_pin('A7K-42', 'admin');
