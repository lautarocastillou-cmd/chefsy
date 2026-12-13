begin;
create table if not exists public.despacho_eventos(
 id bigint generated always as identity primary key, instante timestamptz not null default now(),
 operador text not null, accion text not null, detalle jsonb not null
);
create table if not exists public.despacho_cierres(
 fecha date not null, turno text not null, cadete text not null, resumen jsonb not null,
 operador text not null, instante timestamptz default now(), primary key(fecha,turno,cadete)
);
create table if not exists public.despacho_ajustes(id integer primary key check(id=1), limites jsonb not null);
alter table public.despacho_eventos enable row level security;
alter table public.despacho_cierres enable row level security;
alter table public.despacho_ajustes enable row level security;
revoke all on public.despacho_ajustes,public.despacho_cierres,public.despacho_eventos from public,anon,authenticated;
grant select,insert,update on public.despacho_ajustes,public.despacho_cierres,public.despacho_eventos to service_role;

create or replace function public.operar_despacho(operador_id text, accion_id text, datos jsonb)
returns void language plpgsql security invoker set search_path=public,pg_temp as $$
declare
 item jsonb;
 fila public.pedidos%rowtype;
 destino text:=datos->>'cadete';
 nombre_destino text;
 posicion int:=0;
 anterior jsonb;
begin
 if accion_id in ('asignar','salir','deshacer') then
   if jsonb_array_length(datos->'pedidos') not between 1 and 12 then raise exception 'lote'; end if;
   if accion_id='deshacer' then
     select detalle into anterior from despacho_eventos
       where operador=operador_id and accion='asignar' and detalle->>'operacion'=datos->>'operacion'
       and instante>now()-interval '5 minutes' order by id desc limit 1;
     if anterior is null then raise exception 'vencido'; end if;
     datos:=anterior;
   else
     select nombre into nombre_destino from usuarios where lower(usuario)=lower(destino) and rol='cadete';
     if not found then raise exception 'cadete'; end if;
     perform pg_advisory_xact_lock(hashtext(lower(destino)));
     select coalesce(max(orden_entrega),0) into posicion from pedidos where lower(cadete_id)=lower(destino) and estado in ('listo','en_camino') and not archivado and not exists (select 1 from jsonb_array_elements(datos->'pedidos') x where x->>'id'=pedidos.id::text);
   end if;
   perform 1 from pedidos where id::text in (select value->>'id' from jsonb_array_elements(datos->'pedidos')) order by id for update;
   for item in select value from jsonb_array_elements(datos->'pedidos') loop
     select * into fila from pedidos where id::text=item->>'id';
     if not found or fila.estado<>'listo' or fila.archivado or fila."tipoEntrega"<>'delivery' then raise exception 'cambio'; end if;
     if accion_id='deshacer' then
       if fila.cadete_id is distinct from (datos->>'cadete') or exists(
          select 1 from despacho_eventos e where e.accion in ('asignar','salir','deshacer')
           and e.id>(select max(a.id) from despacho_eventos a where a.accion='asignar' and a.detalle->>'operacion'=datos->>'operacion')
           and e.detalle->'pedidos' @> jsonb_build_array(jsonb_build_object('id',item->>'id'))
       ) or exists(
          select 1 from despacho_eventos e where e.accion='deshacer' and e.detalle->>'operacion'=datos->>'operacion'
       ) then raise exception 'cambio'; end if;
       update pedidos set cadete_id=item->>'anterior',cadete_nombre=item->>'nombre',orden_entrega=(item->>'orden')::integer where id=fila.id;
     else
       if fila.cadete_id is distinct from (item->>'anterior') then raise exception 'cambio'; end if;
       posicion:=posicion+1;
       update pedidos set cadete_id=destino,cadete_nombre=nombre_destino,orden_entrega=posicion where id=fila.id;
       if accion_id='salir' then
         update pedidos set estado='en_camino',en_camino_at=now() where id=fila.id;
       end if;
     end if;
   end loop;
 elsif accion_id='ajustes' then
   insert into despacho_ajustes values(1,datos) on conflict(id) do update set limites=excluded.limites;
 elsif accion_id='cerrar' then
   if exists(select 1 from pedidos where fecha::text=datos->>'fecha' and turno_tipo=datos->>'turno'
      and lower(cadete_id)=lower(destino) and estado in ('en_cocina','listo','en_camino') and not archivado)
     then raise exception 'pendientes'; end if;
   insert into despacho_cierres(fecha,turno,cadete,resumen,operador)
     values((datos->>'fecha')::date,datos->>'turno',destino,datos->'resumen',operador_id);
 elsif accion_id='reabrir' then
   delete from despacho_cierres where fecha=(datos->>'fecha')::date and turno=datos->>'turno' and cadete=destino returning resumen into anterior;
   if not found then raise exception 'cambio'; end if;
   datos:=datos||jsonb_build_object('anterior',anterior);
 else raise exception 'accion';
 end if;
 insert into despacho_eventos(operador,accion,detalle) values(operador_id,accion_id,datos);
end $$;
revoke all on function public.operar_despacho(text,text,jsonb) from public,anon,authenticated;
grant execute on function public.operar_despacho(text,text,jsonb) to service_role;
commit;
