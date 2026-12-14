-- Requiere 012 a 015 y 017 a 020. Mantiene los PIN activos y el libro.
BEGIN;

-- Idempotente: se puede correr mas de una vez, como las demas migraciones.
ALTER TABLE public.puntos_cuentas
  ADD COLUMN IF NOT EXISTS version_pin uuid NOT NULL DEFAULT gen_random_uuid(),
  ADD COLUMN IF NOT EXISTS fallos_pin int NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS inicio_intentos timestamptz;
ALTER TABLE public.puntos_solicitudes_pin
  ADD COLUMN IF NOT EXISTS nombre text,
  ADD COLUMN IF NOT EXISTS recuperacion boolean NOT NULL DEFAULT false;

-- Todo cambio de PIN, incluido el del mostrador, revoca las sesiones anteriores.
CREATE OR REPLACE FUNCTION chefsy_club.rotar_pin() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  NEW.version_pin := gen_random_uuid();
  NEW.fallos_pin := 0;
  NEW.inicio_intentos := NULL;
  UPDATE public.puntos_solicitudes_pin SET estado='rechazada'
    WHERE telefono=NEW.telefono AND estado='pendiente';
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS rotar_pin ON public.puntos_cuentas;
CREATE TRIGGER rotar_pin BEFORE UPDATE OF pin_hash ON public.puntos_cuentas
  FOR EACH ROW EXECUTE FUNCTION chefsy_club.rotar_pin();

-- Se puede pedir el alta antes de la primera compra. El nombre y el PIN
-- únicamente pasan a la cuenta cuando el local verifica el WhatsApp.
CREATE OR REPLACE FUNCTION public.club_solicitar_acceso(
  tel text, nombre_cliente text, pin text, codigo_nuevo text, recuperar boolean
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE c public.puntos_cuentas; solicitud uuid; h text := public.hash_pin_puntos(pin);
BEGIN
  IF h IS NULL OR codigo_nuevo IS NULL OR codigo_nuevo !~ '^[A-Z0-9]{4}-[0-9]{2}$'
     OR recuperar IS NULL OR (NOT recuperar AND length(trim(coalesce(nombre_cliente,''))) NOT BETWEEN 2 AND 60)
  THEN RAISE EXCEPTION 'DATOS_INVALIDOS'; END IF;
  SELECT * INTO STRICT c FROM public.obtener_puntos_cuenta(tel);
  IF recuperar <> (c.pin_hash IS NOT NULL) THEN RAISE EXCEPTION 'MODO_INVALIDO'; END IF;
  IF (SELECT count(*) FROM public.puntos_solicitudes_pin
      WHERE telefono=c.telefono AND creado_en>now()-interval '10 minutes')>=3
  THEN RAISE EXCEPTION 'LIMITE'; END IF;
  UPDATE public.puntos_solicitudes_pin SET estado='rechazada'
    WHERE telefono=c.telefono AND estado='pendiente';
  INSERT INTO public.puntos_solicitudes_pin (telefono, codigo, pin_hash, nombre, recuperacion)
    VALUES (c.telefono, codigo_nuevo, h, CASE WHEN NOT recuperar THEN trim(nombre_cliente) END, recuperar)
    RETURNING id INTO solicitud;
  RETURN solicitud;
END $$;

-- Primero se bloquea la cuenta y después la solicitud, igual que en el alta.
CREATE OR REPLACE FUNCTION public.activar_solicitud_pin(p_codigo text, p_actor text DEFAULT NULL)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE s public.puntos_solicitudes_pin; c public.puntos_cuentas; cod text;
BEGIN
  -- El codigo se recorta a 7 caracteres como en la 015: el administrador
  -- puede escribir el codigo con espacios o con el guion de mas.
  cod:=upper(btrim(left(coalesce(p_codigo,''),7)));
  SELECT * INTO c FROM public.puntos_cuentas WHERE telefono=(
    SELECT telefono FROM public.puntos_solicitudes_pin WHERE codigo=cod
  ) FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'CODIGO_NO_ENCONTRADO'; END IF;
  SELECT * INTO STRICT s FROM public.puntos_solicitudes_pin
    WHERE codigo=cod AND telefono=c.telefono FOR UPDATE;
  IF s.estado<>'pendiente' OR s.recuperacion <> (c.pin_hash IS NOT NULL)
    THEN RAISE EXCEPTION 'SOLICITUD_YA_RESUELTA'; END IF;
  IF s.creado_en<=now()-interval '24 hours' THEN
    -- La solicitud vencida se resuelve: si queda 'pendiente', bloquea el
    -- indice unico de una solicitud pendiente por telefono.
    UPDATE public.puntos_solicitudes_pin SET estado='rechazada', activado_en=now()
      WHERE id=s.id;
    RAISE EXCEPTION 'SOLICITUD_VENCIDA';
  END IF;
  UPDATE public.puntos_solicitudes_pin SET estado='aprobada', activado_en=now(), activado_por=left(p_actor,80)
    WHERE id=s.id;
  UPDATE public.puntos_cuentas SET nombre=coalesce(s.nombre,nombre), pin_hash=s.pin_hash,
    pin_creado_en=now(), pin_fijado_en=now(), pin_fijado_por=left(p_actor,80), actualizado_en=now()
    WHERE telefono=c.telefono;
  RETURN public.saldo_puntos(c.telefono);
END $$;

-- Contador compartido entre servidores. Los fallos se confirman en vez de lanzar
-- una excepción, que revertiría el contador junto con la transacción.
CREATE OR REPLACE FUNCTION public.club_ingresar(tel text, pin text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE c public.puntos_cuentas; h text:=public.hash_pin_puntos(pin); t text;
BEGIN
  -- El telefono se normaliza como en el resto del programa: si no viene en
  -- 10 digitos, la cuenta no se encuentra y el cliente recibe un error
  -- confuso en vez de uno explicito.
  t:=public.normalizar_telefono(tel);
  IF t IS NULL OR h IS NULL THEN RETURN NULL; END IF;
  SELECT * INTO c FROM public.puntos_cuentas WHERE telefono=t FOR UPDATE;
  IF NOT FOUND OR c.pin_hash IS NULL THEN RETURN NULL; END IF;
  IF c.inicio_intentos IS NULL OR c.inicio_intentos<=now()-interval '15 minutes' THEN
    c.inicio_intentos:=now();
    c.fallos_pin:=0;
  END IF;
  IF c.fallos_pin>=5 THEN RAISE EXCEPTION 'LIMITE'; END IF;
  IF c.pin_hash<>h THEN
    UPDATE public.puntos_cuentas SET fallos_pin=c.fallos_pin+1, inicio_intentos=c.inicio_intentos
      WHERE telefono=t;
    RETURN NULL;
  END IF;
  UPDATE public.puntos_cuentas SET fallos_pin=0, inicio_intentos=NULL WHERE telefono=t;
  RETURN c.version_pin;
END $$;

-- Una consulta para el panel, incluso con varios registros sin compras.
CREATE OR REPLACE FUNCTION public.club_solicitudes() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT coalesce(jsonb_agg(f ORDER BY f."creadoEn"), '[]'::jsonb) FROM (
    SELECT s.id, s.telefono, s.codigo, s.estado, s.creado_en AS "creadoEn",
           s.nombre, s.recuperacion, p.id AS "pedidoId",
           CASE WHEN p.id IS NOT NULL THEN to_jsonb(p)-'id' END AS pedido
    FROM public.puntos_solicitudes_pin s
    LEFT JOIN LATERAL (
      SELECT t.id, t.cliente, t.total, t.estado, t.fecha, t.hora FROM public.pedidos t
      WHERE public.normalizar_telefono(t.telefono)=s.telefono AND t.estado='entregado'
        AND NOT coalesce(t.es_prueba,false) AND t.total>0 AND t."metodoPago" IS DISTINCT FROM 'puntos'
      ORDER BY (t.id=s.pedido_id) DESC NULLS LAST, t.created_at DESC NULLS LAST LIMIT 1
    ) p ON true
    WHERE s.estado='pendiente' AND s.creado_en>now()-interval '24 hours'
    ORDER BY s.creado_en LIMIT 50
  ) f
$$;

REVOKE ALL ON FUNCTION public.club_ingresar(text,text), public.club_solicitar_acceso(text,text,text,text,boolean),
  public.club_solicitudes(), public.activar_solicitud_pin(text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.club_ingresar(text,text), public.club_solicitar_acceso(text,text,text,text,boolean),
  public.club_solicitudes(), public.activar_solicitud_pin(text,text) TO service_role;
NOTIFY pgrst,'reload schema';
-- Las funciones del esquema chefsy_club se crean DESPUES del REVOKE que hace
-- la 018, asi que conservan el EXECUTE por defecto de PUBLIC.
REVOKE ALL ON FUNCTION chefsy_club.rotar_pin() FROM PUBLIC,anon,authenticated;
COMMIT;
