// Recuadros de colores sobre la foto del gasto: dónde ha leído el proveedor,
// el CIF, la fecha, el número, el IVA, el total y cada línea (concepto,
// cantidad, precio, importe). Se calculan al leer la foto, comparando lo que
// ha entendido leerGasto con la posición de cada palabra. Portado de Arrantza
// (src/lib/comprasMarcas.ts).
import { aNumero, alinearColumnas, leerGasto, normalizarGasto, parecidoNombres, type GastoLeido, type LineaLeida, type OcrCaja, type OpcionesLectura } from "@/lib/gastos/ocr";

export type TipoMarca = "proveedor" | "cif" | "fecha" | "numero" | "producto" | "cantidad" | "precio" | "importe" | "iva" | "total" | "texto";

// Posiciones en milésimas del ancho (x, w) y del alto (y, h) de la imagen,
// para dibujarlas a cualquier tamaño.
export type Marca = [tipo: TipoMarca, x: number, y: number, w: number, h: number];

export interface MarcasGasto {
  v: 1;
  m: Marca[];
}

type Trozo = { t: string; x: number; y: number; w: number; h: number; cy: number };

// Cada caja del OCR se parte en palabras, con su posición estimada por la
// de sus letras: «Caldera Celini ACU2 3.00 2.101,00» puede venir en una sola caja.
function palabras(cajas: OcrCaja[]): Trozo[] {
  return cajas.flatMap((c) => {
    const ancho = c.width / Math.max(1, c.text.length);
    return [...c.text.matchAll(/\S+/g)].map((m) => ({
      t: m[0],
      x: c.x + m.index! * ancho,
      y: c.y,
      w: m[0].length * ancho,
      h: c.height,
      cy: c.y + c.height / 2,
    }));
  });
}

function filas(trozos: Trozo[]): Trozo[][] {
  const r: { cy: number; h: number; t: Trozo[] }[] = [];
  for (const t of [...trozos].sort((a, b) => a.cy - b.cy)) {
    const f = r.at(-1);
    if (f && Math.abs(t.cy - f.cy) < Math.min(t.h, f.h) * 0.55) {
      f.t.push(t);
      f.cy = f.t.reduce((s, k) => s + k.cy, 0) / f.t.length;
    } else {
      r.push({ cy: t.cy, h: t.h, t: [t] });
    }
  }
  return r.map((f) => f.t.sort((a, b) => a.x - b.x));
}

const NUM = /^-?\d{1,6}(?:[.,]\d{3})*[.,'’′]\d{1,3}$/;
function numero(t: string): number | null {
  const s = t.replace(/^[(:]+/, "").replace(/(€|eur|%|:|\))+$/i, "");
  return NUM.test(s) ? aNumero(s) : null;
}
const igual = (a: number | null, b: number | null) => a != null && b != null && Math.abs(a - b) < 0.005;
const limpio = (t: string) => normalizarGasto(t).replace(/[^a-z0-9ñ/+]/g, "");

export function calcularMarcas(cajas: OcrCaja[], leido: GastoLeido, ancho: number, alto: number): MarcasGasto {
  const lista = filas(palabras(cajas));
  const tipo = new Map<Trozo, TipoMarca>();
  const marcar = (t: Trozo, k: TipoMarca) => {
    if (!tipo.has(t)) tipo.set(t, k);
  };

  // Líneas: la fila donde están al menos dos de sus números, en orden.
  let desde = 0;
  let ultimaFila = -1;
  for (const l of leido.lineas) {
    // El lector ya dice de dónde sacó cada parte de la línea (aunque el nombre
    // se haya completado con la memoria o la hoja vaya doblada): se marca eso.
    if (l.pos) {
      const directa = (rc: [number, number, number, number] | undefined, k: TipoMarca) => {
        if (!rc) return;
        const [x, y, w, h] = rc;
        tipo.set({ t: "", x, y, w, h, cy: y + h / 2 }, k);
      };
      for (const rc of l.pos.nombre ?? []) directa(rc, "producto");
      directa(l.pos.cantidad, "cantidad");
      directa(l.pos.precio, "precio");
      directa(l.pos.importe, "importe");
      const ref = l.pos.importe ?? l.pos.precio;
      if (ref) {
        const cy = ref[1] + ref[3] / 2;
        let fila = -1;
        lista.forEach((f, i) => {
          if (f.some((t) => Math.abs(t.cy - cy) < t.h * 0.6)) fila = i;
        });
        if (fila >= 0) {
          ultimaFila = Math.max(ultimaFila, fila);
          desde = Math.max(desde, fila + 1);
        }
      }
      continue;
    }
    const valores: [TipoMarca, number | null][] = [
      ["cantidad", l.cantidad],
      ["precio", l.precio],
      ["importe", l.importe],
    ];
    let mejor: { i: number; asignados: [Trozo, TipoMarca][] } | null = null;
    for (let i = desde; i < lista.length; i++) {
      const libres = new Set(valores.filter(([, v]) => v != null).map(([k]) => k));
      const asignados: [Trozo, TipoMarca][] = [];
      for (const t of lista[i]!) {
        const n = numero(t.t);
        const k = valores.find(([k2, v]) => libres.has(k2) && igual(n, v))?.[0];
        if (k && !tipo.has(t)) {
          libres.delete(k);
          asignados.push([t, k]);
        }
      }
      if (asignados.length >= 2 && (!mejor || asignados.length > mejor.asignados.length)) mejor = { i, asignados };
      if (mejor?.asignados.length === 3) break;
    }
    if (!mejor) continue;
    for (const [t, k] of mejor.asignados) marcar(t, k);
    desde = mejor.i + 1;
    ultimaFila = mejor.i;

    // El concepto: en esa fila o en la de al lado (a veces sale medio renglón
    // más abajo que los números).
    const buscadas = new Set(normalizarGasto(l.texto).split(/\s+/).map(limpio).filter((w) => w.length >= 2));
    let nombre: Trozo[] = [];
    for (const i of [mejor.i, mejor.i + 1, mejor.i - 1]) {
      const encontrados = (lista[i] ?? []).filter((t) => !tipo.has(t) && buscadas.has(limpio(t.t)));
      if (encontrados.length > nombre.length) nombre = encontrados;
    }
    for (const t of nombre) marcar(t, "producto");
  }

  const debajo = lista.slice(ultimaFila + 1);

  // Total y desglose de IVA: los mismos importes debajo de la tabla.
  if (leido.total != null) {
    for (const fila of debajo) for (const t of fila) if (igual(numero(t.t), leido.total)) marcar(t, "total");
  }
  for (const i of leido.iva) {
    for (const fila of debajo) for (const t of fila) if (igual(numero(t.t), i.base) || igual(numero(t.t), i.cuota)) marcar(t, "iva");
  }

  if (leido.fecha) {
    const [a, m, d] = leido.fecha.split("-").map(Number) as [number, number, number];
    const t = lista.flat().find((k) => {
      // También al revés, «2026-12-02» (los tickets de AsuaBerri).
      const iso = k.t.match(/(20\d{2})-(\d{1,2})-(\d{1,2})/);
      if (iso) return Number(iso[3]) === d && Number(iso[2]) === m && Number(iso[1]) === a;
      const f = k.t.match(/(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})/);
      return f && Number(f[1]) === d && Number(f[2]) === m && Number(f[3]) % 100 === a % 100;
    });
    if (t) marcar(t, "fecha");
  }

  if (leido.numero) {
    // «A / 129» viene en varios trozos: se marcan todos los de esa fila.
    const partes = leido.numero.split(/[\s/]+/).filter(Boolean);
    const fila = lista.find((f) => partes.every((p) => f.some((k) => !tipo.has(k) && k.t.includes(p))));
    // Un mismo trozo puede llevar varias partes («26-00/12814»): se marca una vez.
    if (fila && partes.join("").length >= 2) for (const t of new Set(partes.map((p) => fila.find((k) => !tipo.has(k) && k.t.includes(p))))) if (t) marcar(t, "numero");
  }

  if (leido.cif) {
    const t = lista.flat().find((k) => !tipo.has(k) && k.t.toUpperCase().replace(/[^A-Z0-9]/g, "").includes(leido.cif!));
    if (t) marcar(t, "cif");
  }

  // Proveedor: la fila con más palabras suyas.
  if (leido.proveedor) {
    const buscadas = new Set(normalizarGasto(leido.proveedor).split(/[^a-z0-9ñ]+/).filter((w) => w.length >= 3));
    let mejor: Trozo[] = [];
    for (const fila of lista) {
      const encontrados = fila.filter((t) => !tipo.has(t) && buscadas.has(limpio(t.t)));
      if (encontrados.length > mejor.length) mejor = encontrados;
    }
    if (mejor.length >= Math.min(2, buscadas.size)) for (const t of mejor) marcar(t, "proveedor");
  }

  const caja = (x: number, y: number, w: number, h: number) =>
    [Math.round((x / ancho) * 1000), Math.round((y / alto) * 1000), Math.max(1, Math.round((w / ancho) * 1000)), Math.max(1, Math.round((h / alto) * 1000))] as const;
  // Primero el resto del texto en gris (las cajas tal cual, que son menos)
  // y encima lo que se ha entendido.
  const m: Marca[] = cajas.filter((c) => c.text.trim()).map((c) => ["texto", ...caja(c.x, c.y, c.width, c.height)]);
  for (const [t, k] of tipo) m.push([k, ...caja(t.x, t.y, t.w, t.h)]);
  return { v: 1, m };
}

/** Lo guardado de un gasto (ya corregido a mano), para volver a colorear su foto. */
export interface GastoParaMarcar {
  proveedor: string | null;
  cif: string | null;
  numero: string | null;
  fecha: string | null;
  total: number | null;
  iva: { tipo: number; base: number; cuota: number }[];
  lineas: { texto: string; cantidad: number | null; precio: number | null; importe: number | null }[];
}

/**
 * Colorea la foto de un gasto ya guardado con sus datos corregidos: se vuelve a
 * leer la foto y cada línea guardada toma la posición de la línea leída con el
 * mismo importe (o, si no, la de nombre más parecido). Así el concepto que
 * Carlos escribió a mano sale marcado donde está en el papel.
 */
export function marcasDeGuardado(cajas: OcrCaja[], guardado: GastoParaMarcar, ancho: number, alto: number, opciones: OpcionesLectura = {}): MarcasGasto {
  const leido = leerGasto(cajas, opciones);
  const libres = new Set(leido.lineas.map((_, i) => i));
  const emparejadas = guardado.lineas.map((g): LineaLeida => {
    let k = [...libres].find((i) => g.importe != null && leido.lineas[i]!.importe != null && Math.abs(leido.lineas[i]!.importe! - g.importe) < 0.011);
    if (k == null) {
      let mejor = 0.5;
      for (const i of libres) {
        const p = parecidoNombres(leido.lineas[i]!.texto, g.texto);
        if (p >= mejor) [mejor, k] = [p, i];
      }
    }
    if (k == null) return { ...g, estado: "ok" as const };
    libres.delete(k);
    return { ...g, estado: "ok" as const, pos: leido.lineas[k]!.pos };
  });
  // Con los datos corregidos, cada uno en su columna, la misma en todas las filas.
  const lineas = alinearColumnas(emparejadas, cajas);
  // El concepto que el OCR no leyó (Carlos lo escribió a mano): se marca la
  // columna de los conceptos a la altura de sus números, donde está en el papel.
  const nombresLeidos = lineas.flatMap((l) => l.pos?.nombre ?? []);
  if (nombresLeidos.length) {
    const mediana = (v: number[]) => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)]!;
    const x0 = mediana(nombresLeidos.map((r) => r[0]));
    const x1 = mediana(nombresLeidos.map((r) => r[0] + r[2]));
    for (const l of lineas) {
      if (!l.pos || l.pos.nombre?.length || !l.texto.trim()) continue;
      const ref = [l.pos.cantidad, l.pos.precio, l.pos.importe].filter((r): r is [number, number, number, number] => !!r).sort((a, b) => a[0] - b[0])[0];
      if (ref && x1 > x0) l.pos = { ...l.pos, nombre: [[x0, ref[1], x1 - x0, ref[3]]] };
    }
  }
  return calcularMarcas(cajas, { ...leido, ...guardado, tipo: leido.tipo, categoria: leido.categoria, lineas }, ancho, alto);
}
