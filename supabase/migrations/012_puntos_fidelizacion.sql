-- ─────────────────────────────────────────────────────
-- 012_puntos_fidelizacion.sql
-- Sistema de puntos de fidelización «Chefsitos» — v1
--
-- POR QUÉ UNA TABLA DE CUENTAS NUEVA
--  clientes.id tiene FK a auth.users: no se puede crear una cuenta ahí
--  sin registro con contraseña o Google. La cuenta de puntos se identifica
--  por teléfono normalizado y se crea sola al hacer un pedido.
--
-- POR QUÉ UN PIN
--  Sin SMS no se puede probar que un teléfono es de quien lo escribe.
--  Sumar puntos no exige nada: si otro suma a tu número, no perdés nada.
--  GASTAR sí pide PIN, y el PIN solo se puede crear tras un pedido real
--  entregado con ese teléfono. Conocer el número no alcanza para robar.
--
-- GARANTÍAS
--  • puntos_movimientos es un libro mayor append-only; el saldo sale del libro.
--  • Toda mutación bloquea la fila de la cuenta: dos canjes simultáneos del
--    mismo teléfono no gastan dos veces los mismos puntos.
--  • Las funciones son la única puerta; el navegador no toca las tablas.
--
-- Idempotente: se puede correr más de una vez.
-- ─────────────────────────────────────────────────────

-- ══ 1. CUENTA DE PUNTOS (una por teléfono) ═════════════════════════════
CREATE TABLE IF NOT EXISTS public.puntos_cuentas (
  telefono            TEXT PRIMARY KEY,
  cliente_id          UUID REFERENCES public.clientes(id) ON DELETE SET NULL,
  nombre              TEXT,
  pin_hash            TEXT,
  pin_creado_en       TIMESTAMPTZ,
  creado_en           TIMESTAMPTZ NOT NULL DEFAULT now(),
  actualizado_en      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_puntos_cuentas_cliente_uniq
  ON public.puntos_cuentas (cliente_id)
  WHERE cliente_id IS NOT NULL;

-- ══ 2. LIBRO MAYOR (append-only) ═══════════════════════════════════════
CREATE TABLE IF NOT EXISTS public.puntos_movimientos (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  telefono         TEXT NOT NULL REFERENCES public.puntos_cuentas(telefono) ON DELETE CASCADE,
  cliente_id       UUID,
  pedido_id        TEXT,
  premio_id        TEXT,
  tipo             TEXT NOT NULL CHECK (tipo IN ('credito', 'debito', 'ajuste')),
  concepto         TEXT NOT NULL,
  puntos           INTEGER NOT NULL CHECK (puntos <> 0),
  saldo_resultante INTEGER,
  creado_en        TIMESTAMPTZ NOT NULL DEFAULT now(),
  creado_por       TEXT
);

CREATE INDEX IF NOT EXISTS idx_puntos_mov_telefono
  ON public.puntos_movimientos (telefono, creado_en DESC);

-- Sin índice único por (pedido_id, concepto): un pedido puede cancelarse y
-- descancelarse más de una vez y eso deja más de un movimiento por pedido.
-- La idempotencia la resuelven las funciones mirando el último movimiento
-- del pedido, siempre con la cuenta bloqueada (FOR UPDATE).
DROP INDEX IF EXISTS public.idx_puntos_mov_pedido_concepto;

-- ══ 3. PREMIOS ═════════════════════════════════════════════════════════
-- Apunta a un producto del catálogo. El nombre va como copia para que el
-- historial no cambie si mañana se edita o borra el producto.
CREATE TABLE IF NOT EXISTS public.premios (
  id              TEXT PRIMARY KEY,
  producto_id     TEXT NOT NULL UNIQUE,
  producto_nombre TEXT NOT NULL,
  precio_puntos   INTEGER NOT NULL CHECK (precio_puntos > 0),
  stock           INTEGER CHECK (stock IS NULL OR stock >= 0),
  canjes          INTEGER NOT NULL DEFAULT 0,
  activo          BOOLEAN NOT NULL DEFAULT true,
  orden           INTEGER NOT NULL DEFAULT 0,
  creado_en       TIMESTAMPTZ NOT NULL DEFAULT now(),
  actualizado_en  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_premios_activos_orden
  ON public.premios (activo, orden);

-- ══ 4. SEGURIDAD ═══════════════════════════════════════════════════════
-- Mismo criterio que las migraciones 001 y 002: sin políticas y con RLS
-- forzado. Solo service_role (route handlers del servidor) accede.
ALTER TABLE public.puntos_cuentas      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.puntos_movimientos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.premios            ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.puntos_cuentas      FORCE ROW LEVEL SECURITY;
ALTER TABLE public.puntos_movimientos FORCE ROW LEVEL SECURITY;
ALTER TABLE public.premios            FORCE ROW LEVEL SECURITY;

-- ══ 5. NORMALIZACIÓN DE TELÉFONO ═══════════════════════════════════════
-- Deja el número nacional sin 0 ni 15: 10 dígitos (AAA NNN NNNN).
-- «+54 9 381 555-4444» y «3815555444» dan el mismo teléfono.
-- Acepta cualquier formato: primero descarta todo lo que no sea dígito.
CREATE OR REPLACE FUNCTION public.normalizar_telefono(p_telefono text)
RETURNS text
LANGUAGE sql IMMUTABLE
AS $$
  SELECT CASE
    WHEN r ~ '^54[0-9]{10}$'    THEN substring(r from 3)
    WHEN r ~ '^549[0-9]{10}$'   THEN substring(r from 4)
    WHEN r ~ '^5415[0-9]{10}$'  THEN substring(r from 5)
    WHEN r ~ '^15[0-9]{10}$'    THEN substring(r from 3)
    WHEN r ~ '^0[0-9]{10}$'     THEN substring(r from 2)
    WHEN r ~ '^[0-9]{10}$'      THEN r
    ELSE NULL
  END
  FROM (SELECT regexp_replace(COALESCE(p_telefono, ''), '\D', '', 'g') AS r) s;
$$;

-- ══ 6. BUSCAR O CREAR LA CUENTA (bloqueándola) ═════════════════════════
-- p_telefono llega SOLO con dígitos.
CREATE OR REPLACE FUNCTION public.obtener_puntos_cuenta(
  p_telefono text,
  p_nombre   text DEFAULT NULL
)
RETURNS SETOF public.puntos_cuentas
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_tel    text := public.normalizar_telefono(p_telefono);
  v_cuenta public.puntos_cuentas;
BEGIN
  IF v_tel IS NULL THEN
    RAISE EXCEPTION 'TELEFONO_INVALIDO' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.puntos_cuentas AS c (telefono, nombre)
  VALUES (v_tel, NULLIF(BTRIM(p_nombre), ''))
  ON CONFLICT (telefono) DO NOTHING;

  SELECT * INTO v_cuenta FROM public.puntos_cuentas WHERE telefono = v_tel FOR UPDATE;

  IF v_cuenta.nombre IS NULL AND NULLIF(BTRIM(p_nombre), '') IS NOT NULL THEN
    UPDATE public.puntos_cuentas
       SET nombre = BTRIM(p_nombre), actualizado_en = now()
     WHERE telefono = v_tel
    RETURNING * INTO v_cuenta;
  END IF;

  RETURN QUERY SELECT v_cuenta.*;
END;
$$;

-- ══ 7. ACREDITAR LOS PUNTOS DE UN PEDIDO ═══════════════════════════════
-- p_puntos lo calcula SIEMPRE el servidor; la base no confía en el cliente.
-- Idempotente por (pedido_id, concepto). Devuelve 0 si ya estaba acreditado.
CREATE OR REPLACE FUNCTION public.acreditar_puntos_pedido(
  p_telefono  text,
  p_pedido_id text,
  p_puntos    integer,
  p_nombre    text DEFAULT NULL
)
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_cuenta  public.puntos_cuentas;
  v_saldo   integer := 0;
  v_ultimo  text;
  v_credito integer;
BEGIN
  IF p_puntos IS NULL OR p_puntos <= 0 THEN
    RETURN 0;
  END IF;

  -- Bloquea la cuenta: dos pedidos del mismo teléfono no se pisan el saldo.
  SELECT * INTO v_cuenta FROM public.obtener_puntos_cuenta(p_telefono, p_nombre);

  -- Último movimiento de este pedido: si ya está acreditado, no se repite.
  -- Si se había cancelado, se vuelve a acreditar el mismo monto original.
  SELECT m.concepto INTO v_ultimo
  FROM public.puntos_movimientos m
  WHERE m.pedido_id = p_pedido_id AND m.concepto IN ('pedido', 'cancelacion')
  ORDER BY m.creado_en DESC
  LIMIT 1;

  IF v_ultimo = 'pedido' THEN
    RETURN 0;
  END IF;

  IF v_ultimo = 'cancelacion' THEN
    -- Se repone el último crédito positivo de este pedido, tal cual fue.
    SELECT m.puntos INTO v_credito
    FROM public.puntos_movimientos m
    WHERE m.pedido_id = p_pedido_id AND m.concepto = 'pedido' AND m.puntos > 0
    ORDER BY m.creado_en DESC
    LIMIT 1;
    p_puntos := COALESCE(v_credito, p_puntos);
  END IF;

  v_saldo := COALESCE((SELECT SUM(puntos) FROM public.puntos_movimientos WHERE telefono = v_cuenta.telefono), 0);

  INSERT INTO public.puntos_movimientos
    (telefono, cliente_id, pedido_id, tipo, concepto, puntos, saldo_resultante)
  VALUES
    (v_cuenta.telefono, v_cuenta.cliente_id, p_pedido_id, 'credito', 'pedido', p_puntos, v_saldo + p_puntos);

  UPDATE public.puntos_cuentas
     SET actualizado_en = now()
   WHERE telefono = v_cuenta.telefono;
  RETURN p_puntos;
END;
$$;


-- ══ 8. REVERTIR SI EL PEDIDO SE CANCELA ════════════════════════════════
-- Si el pedido vuelve a un estado no cancelado, el servidor llama otra
-- vez a acreditar_puntos_pedido y el canje queda neutralizado.
CREATE OR REPLACE FUNCTION public.revertir_puntos_pedido(
  p_telefono  text,
  p_pedido_id text,
  p_puntos    integer
)
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_cuenta  public.puntos_cuentas;
  v_saldo   integer := 0;
  v_ultimo  text;
  v_credito integer;
BEGIN
  IF p_puntos IS NULL OR p_puntos <= 0 THEN
    RETURN 0;
  END IF;

  SELECT * INTO v_cuenta FROM public.obtener_puntos_cuenta(p_telefono);

  SELECT m.concepto INTO v_ultimo
  FROM public.puntos_movimientos m
  WHERE m.pedido_id = p_pedido_id AND m.concepto IN ('pedido', 'cancelacion')
  ORDER BY m.creado_en DESC
  LIMIT 1;

  -- Nunca se acreditó, o ya está cancelado: no hay nada que revertir.
  IF v_ultimo IS DISTINCT FROM 'pedido' THEN
    RETURN 0;
  END IF;

  -- Se revierte el saldo neto del pedido (lo acreditado menos lo ya
  -- revertido), aunque la regla de acumulación haya cambiado desde entonces.
  SELECT SUM(m.puntos) INTO v_credito
  FROM public.puntos_movimientos m
  WHERE m.pedido_id = p_pedido_id;
  IF COALESCE(v_credito, 0) <= 0 THEN
    RETURN 0;
  END IF;
  p_puntos := v_credito;

  v_saldo := COALESCE((SELECT SUM(puntos) FROM public.puntos_movimientos WHERE telefono = v_cuenta.telefono), 0);

  INSERT INTO public.puntos_movimientos
    (telefono, cliente_id, pedido_id, tipo, concepto, puntos, saldo_resultante)
  VALUES
    (v_cuenta.telefono, v_cuenta.cliente_id, p_pedido_id, 'debito', 'cancelacion', -p_puntos, v_saldo - p_puntos);

  UPDATE public.puntos_cuentas
     SET actualizado_en = now()
   WHERE telefono = v_cuenta.telefono;
  RETURN p_puntos;
END;
$$;


-- ══ 9. HASH DEL PIN ═══════════════════════════════════════════════════
-- El PIN son 4 dígitos (10.000 combinaciones): un hash rápido se rompe
-- al instante si alguien lee la tabla. Por eso se itera 2.000 veces y se
-- amarra a Chefsy. A cambio, cada verificación tarda unos ms.
CREATE OR REPLACE FUNCTION public.hash_pin_puntos(p_pin text)
RETURNS text
LANGUAGE plpgsql IMMUTABLE
AS $$
DECLARE
  v text := COALESCE(p_pin, '');
  i integer;
BEGIN
  IF v !~ '^[0-9]{4}$' THEN
    RETURN NULL;
  END IF;
  FOR i IN 1..2000 LOOP
    v := encode(sha256(convert_to(v || 'chefsy-pin', 'UTF8')), 'hex');
  END LOOP;
  RETURN v;
END;
$$;

-- ══ 10. CREAR O CAMBIAR EL PIN ════════════════════════════════════════
-- Solo si hay un pedido ENTREGADO y real con ese teléfono: saber el
-- número no alcanza, hay que haber comprado. Si ya tenía PIN, exige el
-- anterior (p_pin_actual). Devuelve true si quedó definido.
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

  -- Hay que haber comprado de verdad con este número.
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

  -- Si ya tenía PIN, no se cambia sin saber el anterior. IS DISTINCT FROM
  -- es clave: con <> un PIN actual NULL daría NULL y el IF no se cumpliría.
  IF v_cuenta.pin_hash IS NOT NULL
     AND v_cuenta.pin_hash IS DISTINCT FROM public.hash_pin_puntos(p_pin_actual) THEN
    RAISE EXCEPTION 'PIN_INCORRECTO' USING ERRCODE = 'P0001';
  END IF;

  UPDATE public.puntos_cuentas
     SET pin_hash = v_hash, pin_creado_en = now(), actualizado_en = now()
   WHERE telefono = v_cuenta.telefono;

  RETURN true;
END;
$$;

-- ══ 11. CANJEAR UN PREMIO ═════════════════════════════════════════════
-- Valida PIN, saldo y stock en la misma transacción, con la cuenta y el
-- premio bloqueados. Lanza excepciones con nombre para que el servidor
-- devuelva el mensaje justo. Idempotente por (pedido_id, concepto).
CREATE OR REPLACE FUNCTION public.canjear_premio(
  p_telefono  text,
  p_pin       text,
  p_premio_id text,
  p_pedido_id text
)
RETURNS TABLE(
  pedido_id       text,
  puntos_gastados integer,
  saldo_anterior  integer,
  saldo_nuevo     integer,
  producto_id     text,
  producto_nombre text
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_cuenta public.puntos_cuentas;
  v_premio public.premios;
  v_saldo  integer := 0;
BEGIN
  SELECT * INTO v_cuenta FROM public.obtener_puntos_cuenta(p_telefono);

  -- El id del pedido lo genera el servidor: si ya está en el libro, este
  -- canje ya se procesó (doble toque o reintento) y no se cobra de nuevo.
  IF EXISTS (SELECT 1 FROM public.puntos_movimientos m WHERE m.pedido_id = p_pedido_id) THEN
    RAISE EXCEPTION 'CANJE_YA_PROCESADO' USING ERRCODE = 'P0001';
  END IF;

  IF v_cuenta.pin_hash IS NULL THEN
    RAISE EXCEPTION 'SIN_PIN' USING ERRCODE = 'P0001';
  END IF;
  IF v_cuenta.pin_hash <> public.hash_pin_puntos(p_pin) THEN
    RAISE EXCEPTION 'PIN_INCORRECTO' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_premio
  FROM public.premios
  WHERE id = p_premio_id AND activo = true
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'PREMIO_NO_DISPONIBLE' USING ERRCODE = 'P0001';
  END IF;

  v_saldo := COALESCE((SELECT SUM(puntos) FROM public.puntos_movimientos WHERE telefono = v_cuenta.telefono), 0);
  IF v_saldo < v_premio.precio_puntos THEN
    RAISE EXCEPTION 'SALDO_INSUFICIENTE' USING ERRCODE = 'P0001';
  END IF;
  IF v_premio.stock IS NOT NULL AND v_premio.stock < 1 THEN
    RAISE EXCEPTION 'SIN_STOCK' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO public.puntos_movimientos
    (telefono, cliente_id, pedido_id, premio_id, tipo, concepto, puntos, saldo_resultante)
  VALUES
    (v_cuenta.telefono, v_cuenta.cliente_id, p_pedido_id, p_premio_id, 'debito', 'canje', -v_premio.precio_puntos, v_saldo - v_premio.precio_puntos);

  UPDATE public.puntos_cuentas
     SET actualizado_en = now()
   WHERE telefono = v_cuenta.telefono;

  UPDATE public.premios
     SET canjes = canjes + 1,
         stock = CASE WHEN stock IS NOT NULL THEN stock - 1 ELSE stock END,
         actualizado_en = now()
   WHERE id = p_premio_id;

  RETURN QUERY SELECT
    p_pedido_id,
    v_premio.precio_puntos,
    v_saldo,
    v_saldo - v_premio.precio_puntos,
    v_premio.producto_id,
    v_premio.producto_nombre;
END;
$$;


-- ══ 11b. REVERTIR UN CANJE QUE NO LLEGÓ A SER PEDIDO ══════════════════
-- Se usa en dos casos: (1) entre el débito de puntos y el insert del pedido
-- hay una ventana y el insert puede fallar; (2) el panel cancela el pedido
-- de un premio. En ambos se devuelven los puntos y el stock. Idempotente
-- por (pedido_id, 'canje_revertido'): cancelar dos veces no duplica nada.
CREATE OR REPLACE FUNCTION public.revertir_canje_fallido(
  p_telefono  text,
  p_pedido_id text
)
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_cuenta public.puntos_cuentas;
  v_mov    public.puntos_movimientos;
  v_saldo  integer := 0;
BEGIN
  SELECT * INTO v_cuenta FROM public.obtener_puntos_cuenta(p_telefono);

  -- Si ya se revirtió, no se devuelve dos veces.
  IF EXISTS (
    SELECT 1 FROM public.puntos_movimientos
    WHERE pedido_id = p_pedido_id AND concepto = 'canje_revertido'
  ) THEN
    RETURN 0;
  END IF;

  SELECT * INTO v_mov
  FROM public.puntos_movimientos
  WHERE pedido_id = p_pedido_id AND concepto = 'canje'
  ORDER BY creado_en DESC
  LIMIT 1;
  IF NOT FOUND THEN
    RETURN 0;
  END IF;

  v_saldo := COALESCE((SELECT SUM(puntos) FROM public.puntos_movimientos WHERE telefono = v_cuenta.telefono), 0);

  INSERT INTO public.puntos_movimientos
    (telefono, cliente_id, pedido_id, premio_id, tipo, concepto, puntos, saldo_resultante)
  VALUES
    (v_cuenta.telefono, v_cuenta.cliente_id, p_pedido_id, v_mov.premio_id, 'ajuste', 'canje_revertido', -v_mov.puntos, v_saldo - v_mov.puntos);

  -- El premio vuelve a estar disponible.
  IF v_mov.premio_id IS NOT NULL THEN
    UPDATE public.premios
       SET canjes = GREATEST(canjes - 1, 0),
           stock = CASE WHEN stock IS NOT NULL THEN stock + 1 ELSE stock END,
           actualizado_en = now()
     WHERE id = v_mov.premio_id;
  END IF;

  UPDATE public.puntos_cuentas
     SET actualizado_en = now()
   WHERE telefono = v_cuenta.telefono;
  RETURN -v_mov.puntos;
END;
$$;
-- ══ 12. SALDO ACTUAL ══════════════════════════════════════════════════
CREATE OR REPLACE FUNCTION public.saldo_puntos(p_telefono text)
RETURNS integer
LANGUAGE sql SECURITY DEFINER SET search_path = public
AS $$
  SELECT COALESCE((
    SELECT SUM(m.puntos) FROM public.puntos_movimientos m
    WHERE m.telefono = public.normalizar_telefono(p_telefono)
  ), 0);
$$;

-- ══ VERIFICACIÓN ══════════════════════════════════════════════════════
-- SELECT public.normalizar_telefono('5493815555444');  -- 3815555444
-- SELECT public.normalizar_telefono('3815555444');     -- 3815555444
-- SELECT public.normalizar_telefono('3815');           -- NULL
-- SELECT public.saldo_puntos('3810000000');            -- 0

-- ══ 13. PERMISOS DE EJECUCIÓN ══════════════════════════════════════════
-- PostgreSQL da EXECUTE a anon y authenticated sobre toda función nueva.
-- Probado: con la clave pública del navegador, anon se acreditó 999.999
-- puntos. Se revoca: solo service_role (el servidor) puede ejecutarlas.
REVOKE ALL ON FUNCTION public.normalizar_telefono(text)                  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.hash_pin_puntos(text)                      FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.saldo_puntos(text)                         FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.obtener_puntos_cuenta(text, text)          FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.acreditar_puntos_pedido(text, text, integer, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.revertir_puntos_pedido(text, text, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.definir_pin_puntos(text, text, text)       FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.canjear_premio(text, text, text, text)     FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.revertir_canje_fallido(text, text)        FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.normalizar_telefono(text)                  TO service_role;
GRANT EXECUTE ON FUNCTION public.hash_pin_puntos(text)                      TO service_role;
GRANT EXECUTE ON FUNCTION public.saldo_puntos(text)                         TO service_role;
GRANT EXECUTE ON FUNCTION public.obtener_puntos_cuenta(text, text)          TO service_role;
GRANT EXECUTE ON FUNCTION public.acreditar_puntos_pedido(text, text, integer, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.revertir_puntos_pedido(text, text, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.definir_pin_puntos(text, text, text)       TO service_role;
GRANT EXECUTE ON FUNCTION public.canjear_premio(text, text, text, text)     TO service_role;
GRANT EXECUTE ON FUNCTION public.revertir_canje_fallido(text, text)        TO service_role;
