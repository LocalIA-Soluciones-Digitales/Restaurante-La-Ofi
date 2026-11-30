-- Pack de Navidad (30/11/2026): ginebra Le Tribute con 6 tónicas, edición limitada a
-- laofi.pack_ginebra_stock() unidades (hoy 20; mantener sincronizado con PACK_GINEBRA de
-- src/lib/lanzamiento.ts). Sin venta online (PromoGinebra en la portada manda a llamar o
-- a WhatsApp): Carlos apunta aquí, a mano, cada reserva que le llega, y el panel de
-- Reservas lleva la cuenta de cuántos quedan.
--  - RESERVADO (apuntado) → RECOGIDO (se lo ha llevado y pagado en el local), o CANCELADO.
--  - «Quedan» = stock − suma de cantidad de los RESERVADO y RECOGIDO (los cancelados no cuentan).

create table laofi.pack_ginebra_pedidos (
  id uuid primary key default gen_random_uuid(),
  numero integer generated always as identity,
  nombre text not null check (length(btrim(nombre)) between 1 and 60),
  telefono text not null check (telefono ~ '^[0-9+ ]{8,16}$'),
  cantidad integer not null check (cantidad between 1 and 20),
  estado text not null default 'RESERVADO' check (estado in ('RESERVADO', 'RECOGIDO', 'CANCELADO')),
  notas text check (notas is null or length(notas) <= 300),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index pack_ginebra_pedidos_estado_idx on laofi.pack_ginebra_pedidos (estado, created_at);
create trigger trg_pack_ginebra_pedidos_updated_at before update on laofi.pack_ginebra_pedidos for each row execute function public.set_updated_at();

alter table laofi.pack_ginebra_pedidos enable row level security;
create policy pack_ginebra_pedidos_gestores on laofi.pack_ginebra_pedidos for all to authenticated using (laofi.es_gestor()) with check (laofi.es_gestor());
revoke all on laofi.pack_ginebra_pedidos from public, anon;
grant select, insert, update, delete on laofi.pack_ginebra_pedidos to authenticated;
grant all on laofi.pack_ginebra_pedidos to service_role;

-- Unidades totales del pack (edición limitada). Un solo sitio donde tocar el número.
create or replace function laofi.pack_ginebra_stock()
returns integer
language sql
immutable
set search_path = ''
as $$
  select 20;
$$;

-- Panel de Reservas: el stock total y todos los pedidos (incluidos recogidos y cancelados,
-- para verlos todos). El panel calcula «quedan» con esto, sin duplicar el número en el código.
create or replace function public.laofi_admin_pack_ginebra_pedidos()
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
begin
  perform laofi.exigir_rol('admin', 'encargado', 'camarero');
  return jsonb_build_object(
    'stock', laofi.pack_ginebra_stock(),
    'pedidos', coalesce((select jsonb_agg(to_jsonb(p) order by p.created_at) from laofi.pack_ginebra_pedidos p), '[]'::jsonb)
  );
end;
$$;

-- Alta o edición (con id). No deja apuntar más de los que quedan.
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

  -- La cantidad propia del pedido (si se edita uno existente) no cuenta contra sí misma.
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

create or replace function public.laofi_admin_pack_ginebra_estado(p_id uuid, p_estado text)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare v laofi.pack_ginebra_pedidos;
begin
  perform laofi.exigir_rol('admin', 'encargado', 'camarero');
  if p_estado not in ('RESERVADO', 'RECOGIDO', 'CANCELADO') then raise exception 'Estado no válido' using errcode = 'P0001'; end if;
  update laofi.pack_ginebra_pedidos set estado = p_estado where id = p_id returning * into v;
  if v.id is null then raise exception 'Pedido no encontrado' using errcode = 'P0001'; end if;
  return to_jsonb(v);
end;
$$;

create or replace function public.laofi_admin_pack_ginebra_borrar(p_id uuid)
returns void
language plpgsql
set search_path = ''
as $$
begin
  perform laofi.exigir_rol('admin', 'encargado', 'camarero');
  delete from laofi.pack_ginebra_pedidos where id = p_id;
end;
$$;

revoke all on function laofi.pack_ginebra_stock() from public, anon;
grant execute on function laofi.pack_ginebra_stock() to authenticated, service_role;
revoke all on function public.laofi_admin_pack_ginebra_pedidos(), public.laofi_admin_pack_ginebra_guardar(jsonb),
  public.laofi_admin_pack_ginebra_estado(uuid, text), public.laofi_admin_pack_ginebra_borrar(uuid) from public, anon;
grant execute on function public.laofi_admin_pack_ginebra_pedidos(), public.laofi_admin_pack_ginebra_guardar(jsonb),
  public.laofi_admin_pack_ginebra_estado(uuid, text), public.laofi_admin_pack_ginebra_borrar(uuid) to authenticated, service_role;
