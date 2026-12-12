-- ─────────────────────────────────────────────────────
-- 013_ajuste_manual_puntos.sql
-- Ajuste manual de Chefsitos desde el panel de administración.
--
-- POR QUÉ
--  Hace falta poder acreditar o debitar puntos con un motivo para
--  corregir errores, compensar demoras o probar el circuito sin
--  inventar pedidos falsos.
--
-- GARANTÍAS
--  • La función bloquea la cuenta (obtener_puntos_cuenta) y escribe en el
--    libro mayor: el saldo sigue saliendo de la suma de movimientos.
--  • No permite dejar el saldo en negativo.
--  • Exige un motivo de al menos 3 caracteres y guarda quién lo hizo.
--  • Solo service_role puede ejecutarla.
--
-- Idempotente: se puede correr más de una vez.
-- ─────────────────────────────────────────────────────

-- Motivo visible en el historial (solo lo devuelve el endpoint admin).
ALTER TABLE public.puntos_movimientos
  ADD COLUMN IF NOT EXISTS nota TEXT;

COMMENT ON COLUMN public.puntos_movimientos.nota
  IS 'Motivo del ajuste manual. No se expone en la consulta pública de la cuenta.';

-- ══ AJUSTE MANUAL ═════════════════════════════════════════════════════
-- p_puntos positivo acredita, negativo debita. Devuelve el saldo nuevo.
CREATE OR REPLACE FUNCTION public.ajustar_puntos_admin(
  p_telefono text,
  p_puntos   integer,
  p_motivo   text,
  p_actor    text DEFAULT NULL
)
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_cuenta public.puntos_cuentas;
  v_saldo  integer := 0;
  v_motivo text := NULLIF(BTRIM(left(COALESCE(p_motivo, ''), 200)), '');
  v_actor  text := NULLIF(BTRIM(left(COALESCE(p_actor, ''), 80)), '');
BEGIN
  IF p_puntos IS NULL OR p_puntos = 0 THEN
    RAISE EXCEPTION 'AJUSTE_INVALIDO' USING ERRCODE = '22023';
  END IF;

  IF v_motivo IS NULL OR char_length(v_motivo) < 3 THEN
    RAISE EXCEPTION 'MOTIVO_REQUERIDO' USING ERRCODE = '22023';
  END IF;

  -- Crea la cuenta si el teléfono es válido y todavía no existe.
  SELECT * INTO v_cuenta FROM public.obtener_puntos_cuenta(p_telefono);

  v_saldo := COALESCE((
    SELECT SUM(m.puntos)
    FROM public.puntos_movimientos m
    WHERE m.telefono = v_cuenta.telefono
  ), 0)::integer;

  IF v_saldo + p_puntos < 0 THEN
    RAISE EXCEPTION 'SALDO_INSUFICIENTE' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO public.puntos_movimientos
    (telefono, cliente_id, tipo, concepto, puntos, saldo_resultante, creado_por, nota)
  VALUES
    (v_cuenta.telefono, v_cuenta.cliente_id, 'ajuste', 'ajuste_admin',
     p_puntos, v_saldo + p_puntos, v_actor, v_motivo);

  UPDATE public.puntos_cuentas
     SET actualizado_en = now()
   WHERE telefono = v_cuenta.telefono;

  RETURN v_saldo + p_puntos;
END;
$$;

-- ══ PERMISOS ══════════════════════════════════════════════════════════
REVOKE ALL ON FUNCTION public.ajustar_puntos_admin(text, integer, text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ajustar_puntos_admin(text, integer, text, text)
  TO service_role;

-- Refresca el caché de PostgREST para que la RPC esté disponible ya.
NOTIFY pgrst, 'reload schema';

-- ══ VERIFICACIÓN ══════════════════════════════════════════════════════
-- SELECT public.ajustar_puntos_admin('3815554444', 100, 'prueba', 'admin');
-- SELECT public.ajustar_puntos_admin('3815554444', -40, 'corrección', 'admin');
-- SELECT public.saldo_puntos('3815554444');
