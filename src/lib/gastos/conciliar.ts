// Factura de fin de mes: muchos proveedores dejan un albarán en cada entrega y a
// final de mes mandan una factura que los junta. Esa factura no es un gasto
// nuevo (los albaranes ya están apuntados): sirve para comprobar que están
// todos y que el importe coincide. Funciones puras, para el panel y las pruebas.

import { normalizarGasto, serieNumero } from "@/lib/gastos/ocr";

export interface DocGasto {
  id: string;
  fecha: string;
  tipo: string;
  proveedor: string;
  cif: string | null;
  numero: string | null;
  total_centimos: number;
  agrupa_desde?: string | null;
  agrupa_hasta?: string | null;
}

/** La factura junta albaranes (no se suma al gasto: ya cuentan sus albaranes). */
export const juntaAlbaranes = (g: { agrupa_desde?: string | null }) => !!g.agrupa_desde;

/** Lo que cuenta como gasto: todo menos las facturas que juntan albaranes. */
export const queCuentan = <T extends { agrupa_desde?: string | null }>(gastos: T[]) => gastos.filter((g) => !juntaAlbaranes(g));

const nombre = (t: string) =>
  normalizarGasto(t)
    .replace(/[^a-z0-9]/g, "")
    .replace(/(slu|sl|sau|sa)$/, "");

export const mismoProveedor = (a: { proveedor: string; cif: string | null }, b: { proveedor: string; cif: string | null }) =>
  (!!a.cif && a.cif === b.cif) || nombre(a.proveedor) === nombre(b.proveedor);

/**
 * El periodo que suele juntar una factura según su fecha: el mes anterior si es
 * de los primeros días («01/12» junta noviembre) y, si no, su propio mes.
 */
export function periodoPorDefecto(fecha: string): { desde: string; hasta: string } {
  const [a, m, d] = fecha.split("-").map(Number) as [number, number, number];
  const mes = d <= 7 ? m - 1 : m;
  const desde = new Date(Date.UTC(a, mes - 1, 1)).toISOString().slice(0, 10);
  const hasta = new Date(Date.UTC(a, mes, 0)).toISOString().slice(0, 10);
  return { desde, hasta };
}

const alfa = (t: string | null | undefined) => (t ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");

export interface Conciliacion {
  albaranes: (DocGasto & { enFactura: boolean | null })[];
  /** Suma de los albaranes apuntados del periodo, en céntimos. */
  suma: number;
  /** Factura − albaranes: positivo, la factura cobra más de lo apuntado. */
  diferencia: number;
  cuadra: boolean;
  /** Nº de albarán que salen en la factura y no están apuntados. */
  sinApuntar: string[];
}

/**
 * Compara una factura que junta albaranes con los apuntados del mismo
 * proveedor en su periodo. Con el texto leído de la factura, además, dice qué
 * albaranes aparecen en ella y cuáles salen en la factura sin estar apuntados.
 */
export function conciliar(
  factura: { id?: string; proveedor: string; cif: string | null; total_centimos: number; agrupa_desde: string; agrupa_hasta: string },
  gastos: DocGasto[],
  textoFactura?: string[] | null,
): Conciliacion {
  // Solo albaranes: las facturas sueltas del mismo proveedor (Emicar factura cada entrega) no se juntan.
  const delPeriodo = gastos
    .filter((g) => g.id !== factura.id && g.tipo === "albaran" && !juntaAlbaranes(g) && g.fecha >= factura.agrupa_desde && g.fecha <= factura.agrupa_hasta && mismoProveedor(g, factura))
    .sort((a, b) => a.fecha.localeCompare(b.fecha));
  const texto = textoFactura?.length ? textoFactura.join(" ") : null;
  const textoAlfa = texto ? alfa(texto) : null;
  const albaranes = delPeriodo.map((g) => ({ ...g, enFactura: textoAlfa && alfa(g.numero).length >= 4 ? textoAlfa.includes(alfa(g.numero)) : null }));
  const suma = delPeriodo.reduce((t, g) => t + g.total_centimos, 0);
  const diferencia = factura.total_centimos - suma;

  // En la factura, nº con la misma serie que los albaranes de este proveedor y que no están apuntados.
  const series = new Set(delPeriodo.map((g) => serieNumero(g.numero)).filter(Boolean));
  const apuntados = new Set(delPeriodo.map((g) => alfa(g.numero)));
  const sinApuntar = texto
    ? [
        ...new Set(
          (texto.match(/[A-Z0-9]{1,6}(?:\s?[-/]\s?[A-Z0-9]{1,6})*\s?[-/]\s?\d{3,}/gi) ?? [])
            .map((t) => t.replace(/\s+/g, ""))
            .filter((t) => series.has(serieNumero(t)) && !apuntados.has(alfa(t))),
        ),
      ]
    : [];
  return { albaranes, suma, diferencia, cuadra: Math.abs(diferencia) <= 5, sinApuntar };
}
