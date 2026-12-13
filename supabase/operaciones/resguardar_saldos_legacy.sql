-- Antes de 016, con escrituras antiguas detenidas. No reconstruye datos ya borrados.
BEGIN;
CREATE SCHEMA IF NOT EXISTS chefsy_archivo;
REVOKE ALL ON SCHEMA chefsy_archivo FROM PUBLIC, anon, authenticated;
DO $$
DECLARE
  filas bigint;
  total numeric;
  sin_telefono bigint;
BEGIN
  IF NOT EXISTS (SELECT FROM information_schema.columns WHERE table_schema='public'
    AND table_name='clientes' AND column_name='puntos_actuales') THEN
    RAISE EXCEPTION 'Columna ausente. Revisar un respaldo anterior a 016 en una base aislada.';
  END IF;
  LOCK TABLE public.clientes IN SHARE MODE;
  -- El nombre único impide sobrescribir el primer corte accidentalmente.
  CREATE TABLE chefsy_archivo.saldos_pre_016 AS
    SELECT id AS cliente_id, puntos_actuales, nullif(trim(telefono),'') IS NOT NULL AS con_telefono,
           now() AS fecha_corte FROM public.clientes WHERE puntos_actuales IS DISTINCT FROM 0
           AND puntos_actuales IS NOT NULL;
  REVOKE ALL ON chefsy_archivo.saldos_pre_016 FROM PUBLIC, anon, authenticated;
  ALTER TABLE chefsy_archivo.saldos_pre_016 ENABLE ROW LEVEL SECURITY;
  SELECT count(*), coalesce(sum(puntos_actuales),0), count(*) FILTER (WHERE NOT con_telefono)
    INTO filas, total, sin_telefono FROM chefsy_archivo.saldos_pre_016;
  IF total IS DISTINCT FROM (SELECT coalesce(sum(puntos_actuales),0) FROM public.clientes)
     OR filas <> (SELECT count(*) FROM public.clientes WHERE puntos_actuales <> 0) THEN
    RAISE EXCEPTION 'No coincide el corte';
  END IF;
  RAISE NOTICE 'Clientes con saldo: %, sin teléfono: %, puntos netos: %', filas, sin_telefono, total;
END;
$$;
COMMIT;
