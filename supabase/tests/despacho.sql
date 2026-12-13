begin;
do $$ begin if current_database()<>'chefsy_test' then raise exception 'solo pruebas'; end if; end $$;
create table public.usuarios(usuario text,nombre text,rol text);
alter table public.pedidos add column if not exists orden_entrega int, add column if not exists en_camino_at timestamptz,
 add column if not exists turno_tipo text, add column if not exists cadete_nombre text;
insert into usuarios values ('luz','Luz','cadete');
insert into pedidos(id,estado,"tipoEntrega",archivado) values ('des1','listo','delivery',false),('des2','listo','delivery',false);
do $$
declare
 lote jsonb:='{"cadete":"luz","operacion":"primera","pedidos":[{"id":"des1"},{"id":"des2"}]}';
 cierre jsonb:='{"cadete":"luz","fecha":"2026-10-01","turno":"noche","resumen":{"total":8000}}';
begin
 perform operar_despacho('caja','asignar',lote);
 if (select count(*) from pedidos where cadete_id='luz')<>2 then raise exception 'asignacion'; end if;
 perform operar_despacho('caja','deshacer',lote);
 update pedidos set estado='cancelado' where id='des2';
 begin
   perform operar_despacho('caja','salir',lote);
   raise exception 'acepto cancelado';
 exception when raise_exception then if sqlerrm<>'cambio' then raise; end if; end;
 if exists(select 1 from pedidos where id='des1' and cadete_id is not null) then raise exception 'lote parcial'; end if;
 update pedidos set estado='listo' where id='des2';
 perform operar_despacho('caja','salir',lote);
 if (select count(*) from pedidos where cadete_id='luz' and estado='en_camino' and en_camino_at is not null)<>2 then raise exception 'salida'; end if;
 perform operar_despacho('caja','cerrar',cierre);
 begin
   perform operar_despacho('caja','cerrar',cierre);
   raise exception 'duplicado';
 exception when unique_violation then null; end;
 perform operar_despacho('caja','reabrir',cierre||'{"motivo":"corrección"}'::jsonb);
 if exists(select 1 from despacho_cierres where cadete='luz') then raise exception 'reapertura'; end if;
end $$;
rollback;
