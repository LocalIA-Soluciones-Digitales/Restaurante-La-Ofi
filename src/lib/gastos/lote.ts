// Varias fotos a la vez: cada albarán por su cuenta, pero las páginas seguidas
// de un mismo documento (2/3, 3/3, o la misma serie y número) se juntan en uno.
// Funciones puras, para el panel y las pruebas.

import { normalizarGasto, type GastoLeido } from "@/lib/gastos/ocr";

const alfa = (t: string | null | undefined) => (t ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
const nombre = (t: string | null | undefined) =>
  normalizarGasto(t)
    .replace(/[^a-z0-9]/g, "")
    .replace(/(slu|sl|sau|sa)$/, "");

/** «Pág. 2/3», «Página 2 de 3», «Hoja 2 de 3»: el número de página y cuántas hay. */
export function paginaDe(texto: string[]): { n: number; de: number } | null {
  const m = texto.join("  ").match(/(?:p[aá]g(?:ina)?\.?|hoja)\s*:?\s*(\d{1,2})\s*(?:\/|de)\s*(\d{1,2})\b/i);
  if (!m) return null;
  const [n, de] = [Number(m[1]), Number(m[2])];
  return n >= 1 && de >= n && de <= 20 ? { n, de } : null;
}

const mismoProveedor = (a: GastoLeido, b: GastoLeido) =>
  (!!a.cif && a.cif === b.cif) || (!!nombre(a.proveedor) && nombre(a.proveedor) === nombre(b.proveedor));

/**
 * Agrupa las fotos (en el orden en que se eligieron) en documentos: una foto va
 * con la anterior si dice ser la página 2 o siguiente, o si es del mismo
 * proveedor y trae el mismo nº (o no trae ninguno). Dos números distintos son
 * siempre dos documentos.
 */
export function agruparPaginas(leidas: GastoLeido[]): number[][] {
  const grupos: number[][] = [];
  leidas.forEach((r, i) => {
    const grupo = grupos.at(-1);
    const primera = grupo ? leidas[grupo[0]!]! : null;
    if (grupo && primera) {
      const numeros = [primera.numero, ...grupo.slice(1).map((k) => leidas[k]!.numero)].filter(Boolean).map(alfa);
      const otroNumero = !!r.numero && numeros.length > 0 && !numeros.includes(alfa(r.numero));
      const pag = paginaDe(r.texto);
      const siguiente = !!pag && pag.n > 1 && grupo.length < pag.de;
      const mismo = mismoProveedor(primera, r) && (!r.numero || numeros.includes(alfa(r.numero)));
      if (!otroNumero && (siguiente || mismo)) {
        grupo.push(i);
        return;
      }
    }
    grupos.push([i]);
  });
  return grupos;
}
