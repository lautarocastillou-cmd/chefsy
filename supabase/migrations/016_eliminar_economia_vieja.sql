-- ─────────────────────────────────────────────────────
-- 016_eliminar_economia_vieja.sql
-- Chefsitos es la unica economia de puntos. Se elimina la vieja.
--
-- QUE SE ELIMINA
-- La columna clientes.puntos_actuales y todo lo que dependia de ella:
-- el pago con puntos del carrito de la tienda (pago_con_puntos /
-- "[PAGADO CON PUNTOS]") y la RPC procesar_compra_puntos.
--
-- POR QUE
-- Habia DOS saldos de puntos distintos:
--   - clientes.puntos_actuales (tienda vieja)
--   - puntos_cuentas / puntos_movimientos (Chefsitos)
--
-- Un cliente podia ver "0 pts Chefsy" en la barra de la tienda con
-- Chefsitos en el otro sistema, y al reves. Dos fuentes de verdad para el
-- mismoconcepto.
--
-- Ademas, la RPC procesar_compra_puntos YA NO EXISTE en la base (verificado
-- 2026-12-12): el pago con puntos del carrito viejo estaba roto y fallaba
-- en silencio. El sistema viejo ya no cobraba nada.
--
-- LOS SALDOS PERDIDOS
-- 6 clientes tenian saldo en la columna vieja. 4 de ellos NO TIENEN
-- TELEFONO (2850 + 1250 + 7975 = 12075 puntos), asi que no hay forma de
-- identificarlos en Chefsitos, que se identifica por telefono. Los otros 2
-- tienen telefono y estaban en 0.
--
-- Decision tomada: se borran. No eran canjeables (el sistema que los
-- generaba ya no cobraba) y no eran transferibles.
--
-- GARANTIAS
--   • La columna se borra recien cuando no queda ningun codigo que la use.
--     Esta migracion es el ultimo paso: primero se saca el codigo.
--   • Se avisa por NOTICE para que quede registrado en los logs.
--   • Los pedidos ya completos no se tocan: su puntos_gastados queda como
--     registro historico de lo que se consumio en su momento.
--
-- Idempotente: se puede correr mas de una vez.
-- ─────────────────────────────────────────────────────

-- ─────────────────────────────────────────────────────
-- 1. AVISO DE CONTEXTO
-- ─────────────────────────────────────────────────────
DO $$
BEGIN
  RAISE NOTICE 'Eliminando clientes.puntos_actuales: la economia vieja de puntos. Los saldos huerfanos (sin telefono) no son transferibles a Chefsitos.';
END;
$$;

-- ─────────────────────────────────────────────────────
-- 2. LA RPC VIEJA (si todavia existiera)
-- ─────────────────────────────────────────────────────
-- procesar_compra_puntos ya no esta en la base (verificado 2026-12-12).
-- El DROP es defensivo: si alguien la habia recreated en otro entorno,
-- esta migracion tambien la saca.
DROP FUNCTION IF EXISTS public.procesar_compra_puntos(uuid, integer, integer);

-- ─────────────────────────────────────────────────────
-- 3. LA COLUMNA
-- ─────────────────────────────────────────────────────
-- Solo si existe: por si se corre en una base donde ya se borro.
ALTER TABLE public.clientes
  DROP COLUMN IF EXISTS puntos_actuales;

COMMENT ON TABLE public.clientes IS
  'Cuentas de la tienda. Los puntos NO viven aca: Chefsitos usa puntos_cuentas y puntos_movimientos, identificados por telefono.';

-- Refresca el cache de PostgREST para que el esquema nuevo se vea ya.
NOTIFY pgrst, 'reload schema';

-- ─────────────────────────────────────────────────────
-- VERIFICACIÓN
-- ─────────────────────────────────────────────────────
-- La columna ya no existe:
--   SELECT column_name FROM information_schema.columns
--    WHERE table_name = 'clientes' AND column_name = 'puntos_actuales';
--   -- 0 filas
--
-- Chefsitos sigue intacto:
--   SELECT * FROM public.puntos_cuentas;
--   SELECT * FROM public.puntos_movimientos;
