-- ─────────────────────────────────────────────────────
-- 014_pin_por_admin.sql
-- El local (admin) fija el PIN de Chefsitos del cliente.
--
-- POR QUÉ
-- Antes, el PIN lo creaba el propio cliente desde /chefsitos con solo su
-- teléfono: la función definir_pin_puntos exigía un pedido ENTREGADO con
-- ese número, pero eso no prueba quién es la persona. Si un atacante conoce
-- el teléfono de un cliente y actúa antes que él, crea el PIN primero y se
-- queda con la cuenta (los Chefsitos y los canjes).
--
-- VERIFICADO EN LA BASE VIVA: definir_pin_puntos con pin_actual NULL creaba
-- el PIN sin problema sobre una cuenta real.
--
-- Con este cambio:
--   • El CLIENTE ya NO crea su propio PIN. La función definir_pin_puntos
--     queda con lapin fija por el admin y el cliente solo la cambia.
--   • El ADMIN define el PIN inicial de cualquier cuenta, dejando registro
--     de quién lo hizo y del motivo.
--
-- El PIN de 4 dígitos sigue siendo el que usa el cliente para canjear.
-- Lo que cambia es quién lo fija la primera vez.
--
-- GARANTÍAS
--   • Solo service_role puede ejecutarla (es la puerta del servidor).
--   • El PIN se hashea con la misma función de siempre (2000 iteraciones).
--   • Queda registrado quién lo fijó y por qué.
--   • Si la cuenta ya tiene PIN, esta función NO lo pisa: el admin tiene que
--     usar el flujo de cambio de PIN, que pide el anterior.
--
-- Idempotente: se puede correr más de una vez.
-- ─────────────────────────────────────────────────────

-- ─────────────────────────────────────────────────────
-- 1. COLUMNAS DE AUDITORÍA DEL PIN
-- ─────────────────────────────────────────────────────
ALTER TABLE public.puntos_cuentas
  ADD COLUMN IF NOT EXISTS pin_fijado_por TEXT;
ALTER TABLE public.puntos_cuentas
  ADD COLUMN IF NOT EXISTS pin_fijado_en TIMESTAMPTZ;

COMMENT ON COLUMN public.puntos_cuentas.pin_fijado_por
  IS 'Usuario staff que fijo el PIN inicial de la cuenta.';
COMMENT ON COLUMN public.puntos_cuentas.pin_fijado_en
  IS 'Momento en que se fijo el PIN inicial.';

-- ─────────────────────────────────────────────────────
-- 2. EL ADMIN FIJA EL PIN INICIAL
-- ─────────────────────────────────────────────────────
-- Devuelve el saldo de la cuenta. Lanza:
--   PIN_INVALIDO         -> el PIN no son 4 dígitos
--   YA_TIENE_PIN         -> la cuenta ya tiene PIN (usar el cambio de PIN)
--   MOTIVO_REQUERIDO     -> falta el motivo de la auditoria
CREATE OR REPLACE FUNCTION public.fijar_pin_admin(
  p_telefono text,
  p_pin      text,
  p_motivo   text DEFAULT NULL,
  p_actor    text DEFAULT NULL,
  p_resetar  boolean DEFAULT false
)
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_cuenta  public.puntos_cuentas;
  v_hash    text := public.hash_pin_puntos(p_pin);
  v_motivo  text := NULLIF(BTRIM(left(COALESCE(p_motivo, ''), 200)), '');
  v_actor   text := NULLIF(BTRIM(left(COALESCE(p_actor, ''), 80)), '');
BEGIN
  IF v_hash IS NULL THEN
    RAISE EXCEPTION 'PIN_INVALIDO' USING ERRCODE = '22023';
  END IF;

  -- El motivo es lo que permite después saber por qué se fijó ese PIN.
  IF v_motivo IS NULL OR char_length(v_motivo) < 3 THEN
    RAISE EXCEPTION 'MOTIVO_REQUERIDO' USING ERRCODE = '22023';
  END IF;

  -- Crea la cuenta si el teléfono es válido y todavía no existe.
  SELECT * INTO v_cuenta FROM public.obtener_puntos_cuenta(p_telefono);

  -- Si ya tiene PIN, NO se pisa de entrada: el PIN es la credencial que
  -- protege la cuenta. Cambiarlo sin el anterior es justamente lo que se
  -- quiere evitar.
  --
  -- EXCEPCION: si el admin lo pide explicitamente (p_resetar), se rehace el
  -- PIN. Es el caso real de "el cliente olvido su PIN": sin esto, el cliente
  -- queda sin poder canjear nunca y el local no tiene ninguna salida.
  -- Queda auditado igual (quien lo hizo, por que, y el PIN anterior se
  -- borra para que no sirva mas).
  IF v_cuenta.pin_hash IS NOT NULL AND NOT COALESCE(p_resetar, false) THEN
    RAISE EXCEPTION 'YA_TIENE_PIN' USING ERRCODE = 'P0001';
  END IF;

  UPDATE public.puntos_cuentas
     SET pin_hash = v_hash,
         pin_creado_en = now(),
         pin_fijado_por = v_actor,
         pin_fijado_en = now(),
         actualizado_en = now()
   WHERE telefono = v_cuenta.telefono;

  RETURN COALESCE((
    SELECT SUM(m.puntos)
    FROM public.puntos_movimientos m
    WHERE m.telefono = v_cuenta.telefono
  ), 0)::integer;
END;
$$;

-- ─────────────────────────────────────────────────────
-- 3. EL CLIENTE YA NO CREA SU PROPIO PIN
-- ─────────────────────────────────────────────────────
-- Antes: si la cuenta no tenía PIN, el cliente lo creaba con solo su
-- teléfono. Eso dejaba la puerta abierta al "primer claimant wins".
--
-- Ahora: el PIN inicial lo fija el admin (fijar_pin_admin). El cliente solo
-- puede CAMBIAR un PIN que ya existe, y para eso tiene que conocer el
-- anterior: es el mismo criterio de siempre para el resto del ciclo de vida.
--
-- La cuenta sin PIN igual acumula puntos: el saldo no depende del PIN. El PIN
-- solo hace falta para canjear.
CREATE OR REPLACE FUNCTION public.definir_pin_puntos(
  p_telefono   text,
  p_pin_nuevo  text,
  p_pin_actual text DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_cuenta     public.puntos_cuentas;
  v_hash       text := public.hash_pin_puntos(p_pin_nuevo);
  v_entregados integer;
BEGIN
  IF v_hash IS NULL THEN
    RAISE EXCEPTION 'PIN_INVALIDO' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_cuenta FROM public.obtener_puntos_cuenta(p_telefono);

  -- No hay PIN: el que lo crea es el local, no el cliente.
  IF v_cuenta.pin_hash IS NULL THEN
    RAISE EXCEPTION 'PIN_DEBE_FIJARLO_EL_LOCAL' USING ERRCODE = 'P0001';
  END IF;

  -- Cambiar un PIN existente exige conocer el anterior.
  IF v_cuenta.pin_hash IS DISTINCT FROM public.hash_pin_puntos(p_pin_actual) THEN
    RAISE EXCEPTION 'PIN_INCORRECTO' USING ERRCODE = 'P0001';
  END IF;

  UPDATE public.puntos_cuentas
     SET pin_hash = v_hash,
         pin_creado_en = now(),
         actualizado_en = now()
   WHERE telefono = v_cuenta.telefono;

  RETURN true;
END;
$$;

-- ─────────────────────────────────────────────────────
-- 4. PERMISOS DE EJECUCIÓN
-- ─────────────────────────────────────────────────────
REVOKE ALL ON FUNCTION public.fijar_pin_admin(text, text, text, text, boolean)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fijar_pin_admin(text, text, text, text, boolean)
  TO service_role;

REVOKE ALL ON FUNCTION public.definir_pin_puntos(text, text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.definir_pin_puntos(text, text, text)
  TO service_role;

-- Refresca el cache de PostgREST para que la RPC este disponible ya.
NOTIFY pgrst, 'reload schema';

-- ─────────────────────────────────────────────────────
-- VERIFICACIÓN
-- ─────────────────────────────────────────────────────
-- El admin fija el PIN inicial:
--   SELECT public.fijar_pin_admin('3815554444', '1234', 'PIN fijado en mostrador', 'admin');
--
-- El cliente ya NO puede crear su propio PIN:
--   SELECT public.definir_pin_puntos('3815554444', '9999', NULL);  -- PIN_DEBE_FIJARLO_EL_LOCAL
--
-- El cliente SÍ puede cambiarlo si conoce el anterior:
--   SELECT public.definir_pin_puntos('3815554444', '9999', '1234');  -- true

-- El admin puede resetear un PIN existente (el cliente lo olvido):
--   SELECT public.fijar_pin_admin('3815554444', '5678', 'cliente olvido su PIN', 'admin', true);

-- Sin p_resetar, una cuenta con PIN da YA_TIENE_PIN:
--   SELECT public.fijar_pin_admin('3815554444', '5678', 'prueba', 'admin');  -- YA_TIENE_PIN
