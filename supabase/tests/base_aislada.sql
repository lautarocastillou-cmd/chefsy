-- Esquema sintético mínimo para una instancia PostgreSQL vacía y descartable.
DO $$
BEGIN
  IF current_database() <> 'chefsy_test' THEN RAISE EXCEPTION 'Se esperaba chefsy_test'; END IF;
END;
$$;
CREATE ROLE anon;
CREATE ROLE authenticated;
CREATE ROLE service_role;
CREATE TABLE public.clientes (id uuid PRIMARY KEY, telefono text, puntos_actuales integer);
INSERT INTO public.clientes VALUES (gen_random_uuid(), NULL, 100);
CREATE TABLE public.configuracion_operativa (id integer PRIMARY KEY, prioridades jsonb);
INSERT INTO public.configuracion_operativa VALUES (1, '{"puntos":{"activo":true}}');
CREATE TABLE public.pedidos (
  id text PRIMARY KEY, cadete_id text, ruta_historial jsonb, cliente text, telefono text, "tipoEntrega" text, direccion text,
  coordenadas jsonb, "distanciaKm" numeric, cliente_id uuid,
  productos jsonb, total integer, "costoEnvio" integer, estado text, "metodoPago" text,
  observaciones text, hora text, fecha text, created_at timestamptz,
  puntos_gastados integer, puntos_ganados integer, archivado boolean, es_prueba boolean DEFAULT false,
  turno_tipo text DEFAULT 'noche'
);
CREATE TABLE public.productos(id text PRIMARY KEY,activo boolean,modificadores_ids jsonb,es_combo boolean DEFAULT false);
CREATE TABLE public.modificadores(id text PRIMARY KEY,nombre text,precio_extra int);
CREATE TABLE public.catalogo(id text PRIMARY KEY,productos jsonb,categorias jsonb,modificadores jsonb);
