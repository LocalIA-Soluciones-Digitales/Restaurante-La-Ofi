revoke all on function public.laofi_crear_pack_ginebra(uuid, jsonb) from anon, authenticated, service_role;
drop function if exists public.laofi_crear_pack_ginebra(uuid, jsonb);
drop function if exists laofi.purgar_pack_ginebra();
update laofi.ajustes set valor = valor - 'pack_ginebra' where clave = 'avisos_push';
create or replace function laofi.tipos_aviso()
returns text[]
language sql
immutable
set search_path = ''
as $$
  select array['reservas_comedor', 'reservas_despacho', 'recogidas_menu', 'pedidos_recoger', 'eventos', 'presupuestos', 'encargos_vino', 'pedidos_mesa'];
$$;
-- laofi_admin_pack_ginebra_guardar vuelve a la versión sin email/recogida (20261130100000).
create or replace function public.laofi_admin_pack_ginebra_guardar(p jsonb)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_id uuid := nullif(p ->> 'id', '')::uuid;
  v_cantidad integer := (p ->> 'cantidad')::int;
  v_reservados integer;
  v laofi.pack_ginebra_pedidos;
begin
  perform laofi.exigir_rol('admin', 'encargado', 'camarero');
  if v_cantidad is null or v_cantidad < 1 then raise exception 'Cantidad no válida' using errcode = 'P0001'; end if;
  select coalesce(sum(cantidad), 0) into v_reservados from laofi.pack_ginebra_pedidos where estado <> 'CANCELADO' and id is distinct from v_id;
  if v_reservados + v_cantidad > laofi.pack_ginebra_stock() then
    raise exception 'Solo quedan % de los % packs', greatest(laofi.pack_ginebra_stock() - v_reservados, 0), laofi.pack_ginebra_stock() using errcode = 'P0001';
  end if;
  if v_id is null then
    insert into laofi.pack_ginebra_pedidos (nombre, telefono, cantidad, notas)
    values (btrim(p ->> 'nombre'), regexp_replace(coalesce(p ->> 'telefono', ''), '[^0-9+ ]', '', 'g'), v_cantidad,
            nullif(btrim(coalesce(p ->> 'notas', '')), ''))
    returning * into v;
  else
    update laofi.pack_ginebra_pedidos set
      nombre = coalesce(btrim(p ->> 'nombre'), nombre),
      telefono = coalesce(regexp_replace(p ->> 'telefono', '[^0-9+ ]', '', 'g'), telefono),
      cantidad = v_cantidad,
      notas = case when p ? 'notas' then nullif(btrim(coalesce(p ->> 'notas', '')), '') else notas end
    where id = v_id returning * into v;
    if v.id is null then raise exception 'Pedido no encontrado' using errcode = 'P0001'; end if;
  end if;
  return to_jsonb(v);
end;
$$;
drop index if exists laofi.pack_ginebra_pedidos_ip_hash_idx;
alter table laofi.pack_ginebra_pedidos drop column if exists ip_hash;
alter table laofi.pack_ginebra_pedidos drop column if exists recogida;
alter table laofi.pack_ginebra_pedidos drop column if exists email;
