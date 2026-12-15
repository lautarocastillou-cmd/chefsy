-- Correcciones internas. Los pedidos, las cuentas y los puntos conservan su identidad original.
create table if not exists public.agenda_correcciones (
  pedido_id text primary key references public.pedidos(id) on delete cascade,
  nombre text not null check (length(trim(nombre)) between 2 and 120),
  telefono text not null check (telefono ~ '^[123][0-9]{9}$')
);
alter table public.agenda_correcciones enable row level security;
revoke all on public.agenda_correcciones from public, anon, authenticated;
grant select, insert, update, delete on public.agenda_correcciones to service_role;
notify pgrst, 'reload schema';
