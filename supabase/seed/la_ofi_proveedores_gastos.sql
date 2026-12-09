-- Proveedores de gastos que el lector ya conoce (08/12/2026), sacados de los
-- albaranes reales de La Ofi: nombre bien escrito, CIF (también los que no se
-- leen en la foto), categoría y cómo los lee mal el OCR («pistas»). Así el
-- lector los reconoce a la primera y rellena el CIF y la categoría.
--
-- Además arregla lo que se guardó mal: el mismo proveedor apuntado con dos
-- nombres mal leídos («KsuaBerri», «AsuaBerrr») se junta en uno, y los gastos
-- de cada proveedor pasan a su nombre, su CIF y su categoría (si estaban en «Otros»).
--
-- Se puede ejecutar varias veces (SQL Editor de Supabase). No borra gastos.

do $$
declare
  p record;
  v_ids uuid[];
  v_id uuid;
begin
  for p in
    select * from (values
      ('Exclusivas P.G. S.L.', null, 'comida', array['mg norte', 'exclusivas p.g. s.l.']),
      ('Coml Avícola Errekaondo S.L.', 'B26873687', 'comida', array['coml avicola errekaondo sl', 'coml avicola errekaondo s.l.']),
      ('Emicar', 'B48765242', 'comida', array['emicar']),
      ('Distribuciones A.P. Belako, S.L.', 'B48825640', 'comida', array['belako']),
      ('Lagun-On, S.L.', 'B48943492', 'comida', array['lagun-on, s.l.']),
      ('Lavandería Condor S.L.', 'B95074472', 'servicios', array['condor', 'ria condor s.l.']),
      ('Ipardis, S.L.U.', 'B20556908', 'comida', array['ipardis, s.l.u.', 'ipardis, s.lu.']),
      ('Gutiérrez-Angulo S.L.', 'B16748725', 'otros', array['gutierrez angulo, s.l', 'gutierrez angulo, s.l.']),
      ('Euskodis, S.L.U.', 'B48765176', 'bebida', array['euskodis, s.lul', 'euskodis, s.l.u.']),
      ('Enarlax Solutions S.L.', 'B95820056', 'limpieza', array['enarlax solutions s.l.', 'nx solutions']),
      ('Iparcoffee 2008 S.L.', 'B75019281', 'bebida', array['iparcoffee']),
      ('Zubillaga', 'B95184453', 'comida', array['zubillaga']),
      ('Ibéricos C.R. S.L.', 'B24926719', 'comida', array['ibericos c.r.', 'ibericos c.r sl']),
      ('Albe Cantábrico, S.L.U.', 'B74071044', 'comida', array['albe cantabrico, slu']),
      ('Vascofrigo, S.L.', 'B95980967', 'comida', array['vascofrigo, s.l.', 'pomona']),
      ('AsuaBerri', null, 'comida', array['asuaberri', 'ksuaberri', 'asuaberrr'])
    ) as t(nombre, cif, categoria, pistas)
  loop
    -- Todas las fichas que ya hay de este proveedor (por CIF, por nombre o por cómo se leyó).
    select array_agg(g.id order by g.veces desc, g.created_at) into v_ids
    from laofi.gastos_proveedores g
    where (p.cif is not null and g.cif = p.cif)
       or laofi.norm_gasto(g.nombre) = laofi.norm_gasto(p.nombre)
       or laofi.norm_gasto(g.nombre) = any (p.pistas)
       or g.pistas && p.pistas;

    if v_ids is null then
      insert into laofi.gastos_proveedores (nombre, cif, categoria, pistas)
      values (p.nombre, p.cif, p.categoria, p.pistas)
      returning id into v_id;
    else
      v_id := v_ids[1];
      -- Las demás fichas se juntan en la primera: sus gastos pasan a ella y se borran.
      update laofi.gastos set proveedor_id = v_id where proveedor_id = any (v_ids[2:]);
      update laofi.gastos_proveedores k set
        pistas = (select array(select distinct x from unnest(k.pistas || coalesce((select array_agg(y) from laofi.gastos_proveedores o, unnest(o.pistas || laofi.norm_gasto(o.nombre)) y where o.id = any (v_ids[2:])), '{}')) x)),
        veces = k.veces + coalesce((select sum(o.veces) from laofi.gastos_proveedores o where o.id = any (v_ids[2:])), 0)
      where k.id = v_id;
      delete from laofi.gastos_proveedores where id = any (v_ids[2:]);
      update laofi.gastos_proveedores k set
        nombre = p.nombre,
        cif = coalesce(p.cif, k.cif),
        categoria = p.categoria,
        pistas = (select array(select distinct x from unnest(k.pistas || p.pistas) x where x <> laofi.norm_gasto(p.nombre)))
      where k.id = v_id;
    end if;

    -- Los gastos ya apuntados de este proveedor, con su nombre, su CIF y su categoría.
    update laofi.gastos g set
      proveedor = p.nombre,
      cif = coalesce(g.cif, p.cif),
      categoria = case when g.categoria = 'otros' then p.categoria else g.categoria end
    where g.proveedor_id = v_id;
  end loop;
end;
$$;

-- Las dos pruebas de «Fontanería Tosma» (2023) no son de La Ofi. Para borrarlas,
-- quita los dos guiones del principio de la línea siguiente:
-- delete from laofi.gastos where fecha = '2023-04-28' and proveedor ilike '%tosma%';
