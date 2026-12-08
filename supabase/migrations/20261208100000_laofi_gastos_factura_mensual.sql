-- Factura de fin de mes: muchos proveedores dejan un albarán con cada entrega y a
-- final de mes mandan una factura que los junta. Esa factura no es un gasto
-- nuevo (los albaranes ya están apuntados): sirve para comprobar que están todos
-- y que el importe coincide. agrupa_desde / agrupa_hasta marcan el periodo que
-- junta; con ellos, la factura no se suma al gasto (lo hace el panel).

alter table laofi.gastos
  add column if not exists agrupa_desde date,
  add column if not exists agrupa_hasta date;
alter table laofi.gastos drop constraint if exists gastos_agrupa_check;
alter table laofi.gastos add constraint gastos_agrupa_check
  check ((agrupa_desde is null) = (agrupa_hasta is null) and (agrupa_desde is null or agrupa_desde <= agrupa_hasta));

-- laofi_admin_guardar_gasto como en 20261022100000_laofi_gastos.sql, más el periodo que junta.
create or replace function public.laofi_admin_guardar_gasto(p jsonb)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_id uuid := nullif(p ->> 'id', '')::uuid;
  v_nombre text := btrim(coalesce(p ->> 'proveedor', ''));
  v_cif text := nullif(upper(regexp_replace(coalesce(p ->> 'cif', ''), '[^A-Za-z0-9]', '', 'g')), '');
  v_numero text := nullif(btrim(coalesce(p ->> 'numero', '')), '');
  v_categoria text := coalesce(nullif(p ->> 'categoria', ''), 'otros');
  v_pista text := laofi.norm_gasto(p ->> 'proveedor_leido');
  v_agrupa_desde date := nullif(p ->> 'agrupa_desde', '')::date;
  v_agrupa_hasta date := nullif(p ->> 'agrupa_hasta', '')::date;
  v_prov laofi.gastos_proveedores;
  v_nuevo boolean;
  r laofi.gastos;
begin
  perform laofi.exigir_rol('admin', 'encargado');
  if v_nombre = '' then raise exception 'Falta el proveedor' using errcode = 'P0001'; end if;
  if nullif(p ->> 'total_centimos', '') is null then raise exception 'Falta el total' using errcode = 'P0001'; end if;
  if (v_agrupa_desde is null) <> (v_agrupa_hasta is null) or v_agrupa_desde > v_agrupa_hasta then
    raise exception 'El periodo de la factura no es válido' using errcode = 'P0001';
  end if;
  v_nuevo := v_id is null or not exists (select 1 from laofi.gastos where id = v_id);

  -- Proveedor: primero por CIF (casi siempre se lee bien), luego por nombre.
  if v_cif is not null then
    select * into v_prov from laofi.gastos_proveedores where cif = v_cif;
  end if;
  if v_prov.id is null then
    select * into v_prov from laofi.gastos_proveedores
    where laofi.norm_gasto(nombre) = laofi.norm_gasto(v_nombre) and (cif is null or v_cif is null or cif = v_cif);
  end if;
  if v_prov.id is null then
    insert into laofi.gastos_proveedores (nombre, cif, categoria) values (v_nombre, v_cif, v_categoria) returning * into v_prov;
  else
    -- Otro proveedor ya se llama así: se conserva su nombre para no chocar.
    update laofi.gastos_proveedores set
      nombre = case when exists (select 1 from laofi.gastos_proveedores o
                                 where o.id <> v_prov.id and laofi.norm_gasto(o.nombre) = laofi.norm_gasto(v_nombre))
                    then nombre else v_nombre end,
      cif = coalesce(cif, v_cif),
      categoria = v_categoria
    where id = v_prov.id returning * into v_prov;
  end if;
  update laofi.gastos_proveedores set
    pistas = case when length(v_pista) >= 3 and v_pista <> laofi.norm_gasto(nombre) and not (v_pista = any (pistas))
                  then (pistas || v_pista)[greatest(1, cardinality(pistas) - 18):] else pistas end,
    veces = veces + case when v_nuevo then 1 else 0 end
  where id = v_prov.id;

  -- El mismo documento dos veces (mismo proveedor y número).
  if v_numero is not null and exists (
    select 1 from laofi.gastos g
    where g.proveedor_id = v_prov.id and laofi.norm_gasto(g.numero) = laofi.norm_gasto(v_numero) and g.id is distinct from v_id
  ) then
    raise exception 'Ese documento (% nº %) ya está apuntado', v_prov.nombre, v_numero using errcode = 'P0001';
  end if;

  if v_nuevo then
    insert into laofi.gastos (id, fecha, tipo, proveedor_id, proveedor, cif, numero, categoria, base_centimos, iva_centimos,
                              total_centimos, iva, lineas, metodo_pago, notas, documento_path, ocr_texto, ocr_lectura,
                              agrupa_desde, agrupa_hasta)
    values (coalesce(v_id, gen_random_uuid()),
            coalesce(nullif(p ->> 'fecha', '')::date, (now() at time zone 'Europe/Madrid')::date),
            coalesce(nullif(p ->> 'tipo', ''), 'factura'), v_prov.id, v_prov.nombre, coalesce(v_cif, v_prov.cif), v_numero, v_categoria,
            nullif(p ->> 'base_centimos', '')::int, nullif(p ->> 'iva_centimos', '')::int, (p ->> 'total_centimos')::int,
            coalesce(p -> 'iva', '[]'::jsonb), coalesce(p -> 'lineas', '[]'::jsonb), nullif(p ->> 'metodo_pago', ''),
            nullif(btrim(coalesce(p ->> 'notas', '')), ''), nullif(p ->> 'documento_path', ''),
            nullif(p ->> 'ocr_texto', ''), p -> 'ocr_lectura', v_agrupa_desde, v_agrupa_hasta)
    returning * into r;
  else
    update laofi.gastos set
      fecha = coalesce(nullif(p ->> 'fecha', '')::date, fecha),
      tipo = coalesce(nullif(p ->> 'tipo', ''), tipo),
      proveedor_id = v_prov.id, proveedor = v_prov.nombre, cif = coalesce(v_cif, v_prov.cif), numero = v_numero,
      categoria = v_categoria,
      base_centimos = nullif(p ->> 'base_centimos', '')::int,
      iva_centimos = nullif(p ->> 'iva_centimos', '')::int,
      total_centimos = (p ->> 'total_centimos')::int,
      iva = coalesce(p -> 'iva', '[]'::jsonb),
      lineas = coalesce(p -> 'lineas', '[]'::jsonb),
      metodo_pago = nullif(p ->> 'metodo_pago', ''),
      notas = nullif(btrim(coalesce(p ->> 'notas', '')), ''),
      documento_path = coalesce(nullif(p ->> 'documento_path', ''), documento_path),
      agrupa_desde = v_agrupa_desde,
      agrupa_hasta = v_agrupa_hasta
    where id = v_id returning * into r;
  end if;
  return to_jsonb(r) - 'ocr_texto' - 'ocr_lectura';
end;
$$;

revoke all on function public.laofi_admin_guardar_gasto(jsonb) from public, anon;
grant execute on function public.laofi_admin_guardar_gasto(jsonb) to authenticated, service_role;
