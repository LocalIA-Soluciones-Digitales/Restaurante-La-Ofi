/**
 * Subidas y bajadas de precio: cada concepto, comparado con el último precio
 * que ese proveedor le puso (lo ya guardado). Sin tablas nuevas: sale de las
 * líneas de los gastos anteriores.
 */
import { normalizarGasto, parecidoNombres, type ProductoConocido } from "@/lib/gastos/ocr";

export interface CambioPrecio {
  antes: number;
  ahora: number;
  /** Fecha del gasto con el precio anterior (YYYY-MM-DD), si se sabe. */
  fecha: string | null;
  /** Porcentaje de cambio (positivo, sube). */
  pct: number;
}

/** Lo mínimo que tiene que moverse un precio para avisar: un 2 % y 2 céntimos. */
const MINIMO_PCT = 2;
const MINIMO_EUROS = 0.02;

/** El producto ya conocido que es este concepto: mismo nombre o muy parecido. */
export function productoIgual(texto: string, conocidos: ProductoConocido[]): ProductoConocido | null {
  const clave = normalizarGasto(texto);
  if (clave.length < 3) return null;
  const exacto = conocidos.find((k) => normalizarGasto(k.texto) === clave);
  if (exacto) return exacto;
  let mejor: ProductoConocido | null = null;
  let parecido = 0;
  for (const k of conocidos) {
    const p = parecidoNombres(texto, k.texto);
    if (p > parecido) [mejor, parecido] = [k, p];
  }
  return parecido >= 0.75 ? mejor : null;
}

/** Si el precio de este concepto ha cambiado respecto a la última vez; si no, null. */
export function cambioDePrecio(texto: string, precio: number | null, conocidos: ProductoConocido[]): CambioPrecio | null {
  if (precio == null || !(precio > 0)) return null;
  const k = productoIgual(texto, conocidos);
  if (!k || k.precio == null || !(k.precio > 0)) return null;
  const diferencia = precio - k.precio;
  const pct = (diferencia / k.precio) * 100;
  if (Math.abs(diferencia) < MINIMO_EUROS || Math.abs(pct) < MINIMO_PCT) return null;
  return { antes: k.precio, ahora: precio, fecha: k.fecha ?? null, pct: Math.round(pct * 10) / 10 };
}
