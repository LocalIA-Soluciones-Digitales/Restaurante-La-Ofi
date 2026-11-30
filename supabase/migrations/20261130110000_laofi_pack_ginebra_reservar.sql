-- El pack de Navidad, reservable desde la propia web (30/11/2026): el aviso emergente
-- (PromoGinebraAviso) deja elegir el día de recogida y lo manda directo al panel de
-- Reservas, con aviso al móvil de Carlos (como un encargo de vino más). Entra como
-- RESERVADO: Carlos lo confirma, lo cambia o lo cancela desde ahí. Autoservicio limitado
-- a 1-4 packs por solicitud (los pedidos grandes, por teléfono, se apuntan a mano).

alter table laofi.pack_ginebra_pedidos add column email text check (email is null or email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$');
alter table laofi.pack_ginebra_pedidos add column recogida date;
alter table laofi.pack_ginebra_pedidos add column ip_hash text check (ip_hash is null or ip_hash ~ '^[0-9a-f]{64}$');
create index pack_ginebra_pedidos_ip_hash_idx on laofi.pack_ginebra_pedidos (ip_hash, created_at) where ip_hash is not null;

create or replace function laofi.purgar_pack_ginebra()
returns void
language sql
security definer
set search_path = ''
as $$
  update laofi.pack_ginebra_pedidos set ip_hash = null
  where ip_hash is not null and created_at < now() - interval '30 days';
$$;
revoke all on function laofi.purgar_pack_ginebra() from public, anon, authenticated;

-- Tipo de aviso nuevo (como encargos_vino): encendido por defecto.
create or replace function laofi.tipos_aviso()
returns text[]
language sql
immutable
set search_path = ''
as $$
  select array['reservas_comedor', 'reservas_despacho', 'recogidas_menu', 'pedidos_recoger', 'eventos', 'presupuestos', 'encargos_vino', 'pedidos_mesa', 'pack_ginebra'];
$$;
update laofi.ajustes set valor = valor || '{"pack_ginebra": true}' where clave = 'avisos_push' and not valor ? 'pack_ginebra';

-- Alta pública desde PromoGinebraAviso: sin pago online, como los encargos de vino.
create or replace function public.laofi_crear_pack_ginebra(p_site_key uuid, p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tel text := regexp_replace(coalesce(p ->> 'telefono', ''), '[^0-9+ ]', '', 'g');
  v_email text := nullif(btrim(coalesce(p ->> 'email', '')), '');
  v_ip text := case when coalesce(p ->> 'ip_hash', '') ~ '^[0-9a-f]{64}$' then p ->> 'ip_hash' end;
  v_cantidad integer := coalesce((p ->> 'cantidad')::int, 1);
  v_recogida date;
  v_reservados integer;
  hoy date := (now() at time zone 'Europe/Madrid')::date;
  v laofi.pack_ginebra_pedidos;
begin
  if not laofi.site_key_valida(p_site_key) then raise exception 'site_key inválida' using errcode = 'P0001'; end if;
  if coalesce(p ->> 'web', '') <> '' then raise exception 'Solicitud no válida' using errcode = 'P0001'; end if;
  perform laofi.purgar_pack_ginebra();
  if v_ip is not null and (select count(*) from laofi.pack_ginebra_pedidos x
      where x.ip_hash = v_ip and x.created_at > now() - interval '1 hour') >= 3 then
    raise exception 'Demasiadas solicitudes seguidas: llámanos o inténtalo más tarde' using errcode = 'P0001';
  end if;
  if nullif(btrim(p ->> 'nombre'), '') is null then raise exception 'Falta el nombre' using errcode = 'P0001'; end if;
  if length(regexp_replace(v_tel, '\D', '', 'g')) < 9 then raise exception 'Teléfono no válido' using errcode = 'P0001'; end if;
  if v_email is not null and v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Revisa el email' using errcode = 'P0001'; end if;
  if v_cantidad < 1 or v_cantidad > 4 then raise exception 'Para más de 4 packs, llámanos' using errcode = 'P0001'; end if;

  begin
    v_recogida := (p ->> 'recogida')::date;
  exception when others then
    raise exception 'Elige el día de recogida' using errcode = 'P0001';
  end;
  if v_recogida is null then raise exception 'Elige el día de recogida' using errcode = 'P0001'; end if;
  if v_recogida < hoy or v_recogida > hoy + 30 then raise exception 'Elige un día dentro del próximo mes' using errcode = 'P0001'; end if;
  if laofi.es_cierre(v_recogida) then raise exception 'Ese día estamos cerrados: elige otro' using errcode = 'P0001'; end if;

  select coalesce(sum(cantidad), 0) into v_reservados from laofi.pack_ginebra_pedidos where estado <> 'CANCELADO';
  if v_reservados + v_cantidad > laofi.pack_ginebra_stock() then
    raise exception 'Solo quedan % packs: llámanos para ver cómo lo hacemos', greatest(laofi.pack_ginebra_stock() - v_reservados, 0) using errcode = 'P0001';
  end if;

  insert into laofi.pack_ginebra_pedidos (nombre, telefono, email, cantidad, recogida, ip_hash)
  values (btrim(p ->> 'nombre'), v_tel, v_email, v_cantidad, v_recogida, v_ip)
  returning * into v;

  perform laofi.enviar_aviso('pack_ginebra', 'Pack de ginebra nº ' || v.numero,
    v.nombre || ' · ' || v.cantidad || (case when v.cantidad = 1 then ' pack' else ' packs' end)
      || ' · recogida ' || to_char(v.recogida, 'DD/MM'),
    '/admin/reservas', 'pack-ginebra-' || v.id);
  return jsonb_build_object('id', v.id, 'numero', v.numero);
end;
$$;

-- El alta a mano desde el panel también puede guardar el día de recogida y el email.
create or replace function public.laofi_admin_pack_ginebra_guardar(p jsonb)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_id uuid := nullif(p ->> 'id', '')::uuid;
  v_cantidad integer := (p ->> 'cantidad')::int;
  v_recogida date;
  v_reservados integer;
  v laofi.pack_ginebra_pedidos;
begin
  perform laofi.exigir_rol('admin', 'encargado', 'camarero');
  if v_cantidad is null or v_cantidad < 1 then raise exception 'Cantidad no válida' using errcode = 'P0001'; end if;
  if p ? 'recogida' then
    begin
      v_recogida := nullif(p ->> 'recogida', '')::date;
    exception when others then
      raise exception 'Fecha de recogida no válida' using errcode = 'P0001';
    end;
  end if;

  -- La cantidad propia del pedido (si se edita uno existente) no cuenta contra sí misma.
  select coalesce(sum(cantidad), 0) into v_reservados from laofi.pack_ginebra_pedidos where estado <> 'CANCELADO' and id is distinct from v_id;
  if v_reservados + v_cantidad > laofi.pack_ginebra_stock() then
    raise exception 'Solo quedan % de los % packs', greatest(laofi.pack_ginebra_stock() - v_reservados, 0), laofi.pack_ginebra_stock() using errcode = 'P0001';
  end if;

  if v_id is null then
    insert into laofi.pack_ginebra_pedidos (nombre, telefono, email, cantidad, recogida, notas)
    values (btrim(p ->> 'nombre'), regexp_replace(coalesce(p ->> 'telefono', ''), '[^0-9+ ]', '', 'g'),
            nullif(btrim(coalesce(p ->> 'email', '')), ''), v_cantidad, v_recogida, nullif(btrim(coalesce(p ->> 'notas', '')), ''))
    returning * into v;
  else
    update laofi.pack_ginebra_pedidos set
      nombre = coalesce(btrim(p ->> 'nombre'), nombre),
      telefono = coalesce(regexp_replace(p ->> 'telefono', '[^0-9+ ]', '', 'g'), telefono),
      email = case when p ? 'email' then nullif(btrim(coalesce(p ->> 'email', '')), '') else email end,
      cantidad = v_cantidad,
      recogida = case when p ? 'recogida' then v_recogida else recogida end,
      notas = case when p ? 'notas' then nullif(btrim(coalesce(p ->> 'notas', '')), '') else notas end
    where id = v_id returning * into v;
    if v.id is null then raise exception 'Pedido no encontrado' using errcode = 'P0001'; end if;
  end if;
  return to_jsonb(v);
end;
$$;

revoke all on function public.laofi_crear_pack_ginebra(uuid, jsonb) from public;
grant execute on function public.laofi_crear_pack_ginebra(uuid, jsonb) to anon, authenticated, service_role;
