-- Tardeo de cuadrillas Pre-Navidad (09/12/2026): el evento del sábado 19/12, de 17:00 a
-- 23:30, con Edu & Tara (The Art DJ's). Como el «Vermuteo y tardeo» del 14/11: ficha en
-- /eventos, agenda, «Apuntarme» (/reservar) y anunciado al entrar en la web. El aviso lo
-- pinta AvisoTardeo (TARDEO_NAVIDAD en src/lib/lanzamiento.ts, mismo slug). El cartel
-- vive en la propia web (/images/promo/…), no en el bucket. Se edita luego desde
-- /admin/eventos como cualquier otro; si ya existe (creado a mano), no se toca.
-- Precio sin poner (null): el cartel no lo dice; se cambia desde el panel.

-- Solo un evento anunciado al entrar a la vez (como hace el panel).
update laofi.eventos set aviso_web = false
 where aviso_web and slug <> 'tardeo-de-cuadrillas-2026-12-19'
   and not exists (select 1 from laofi.eventos where slug = 'tardeo-de-cuadrillas-2026-12-19');

insert into laofi.eventos (slug, titulo, tipo, descripcion, imagen_url, fecha, hora, precio_centimos, estado, publicado, aviso_web, programa, media)
values (
  'tardeo-de-cuadrillas-2026-12-19',
  'Tardeo de cuadrillas Pre-Navidad',
  'Tardeo',
  'Navidad sí, villancicos no. El sábado antes de Navidad, The Art DJ''s (Edu & Tara) vuelven a La Ofi a pinchar de 17:00 a 23:30. Aquí se viene a bailar y a beber: junta a tu cuadrilla y despedid el año como toca.',
  '/images/promo/tardeo-navidad.webp',
  '2026-12-19',
  '17:00',
  null,
  'proximo',
  true,
  true,
  '[{"hora": "17:00", "hora_fin": "23:30", "titulo": "Edu & Tara · The Art DJ''s", "descripcion": "Tardeo pre-navideño: a bailar y a beber, sin villancicos.", "imagen": null}]'::jsonb,
  '[]'::jsonb
)
on conflict (slug) do nothing;
