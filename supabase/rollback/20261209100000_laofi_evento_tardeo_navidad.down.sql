-- Quita el evento del Tardeo de cuadrillas Pre-Navidad (y con él sus inscripciones, si
-- las reservas lo referencian en cascada; si no, falla y hay que cancelarlo desde el panel).
delete from laofi.eventos where slug = 'tardeo-de-cuadrillas-2026-12-19';
