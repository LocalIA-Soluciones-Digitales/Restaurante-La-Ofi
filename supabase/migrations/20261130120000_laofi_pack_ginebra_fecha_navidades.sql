-- La recogida del pack de Navidad se puede elegir durante todas las Navidades (hasta
-- Reyes, 6 de enero de 2027), no solo el mes siguiente a cuando se reserva. Lo que de
-- verdad lo corta son las existencias (laofi.pack_ginebra_stock()), no la fecha de recogida.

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
  v_hasta date := '2027-01-06';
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
  if v_recogida < hoy or v_recogida > v_hasta then
    raise exception 'Elige un día de recogida dentro de las Navidades (hasta Reyes)' using errcode = 'P0001';
  end if;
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
