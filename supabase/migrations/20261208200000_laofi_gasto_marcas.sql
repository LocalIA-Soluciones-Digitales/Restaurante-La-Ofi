-- Las marcas de colores de un gasto ya guardado: dónde leyó el lector cada dato
-- en la foto (ocr_lectura -> 'marcas'). laofi_admin_gastos no devuelve
-- ocr_lectura (pesa y no hace falta en las listas); esta la da de un solo gasto,
-- al abrirlo, para pintar los recuadros sobre su foto.
create or replace function public.laofi_admin_gasto_marcas(p_id uuid)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
begin
  perform laofi.exigir_rol('admin', 'encargado');
  return (select g.ocr_lectura -> 'marcas' from laofi.gastos g where g.id = p_id);
end;
$$;

revoke all on function public.laofi_admin_gasto_marcas(uuid) from public, anon;
grant execute on function public.laofi_admin_gasto_marcas(uuid) to authenticated, service_role;
