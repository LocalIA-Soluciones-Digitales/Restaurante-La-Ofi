// Control de gastos del encargado: periodos (día, semana, mes) con su periodo
// anterior para comparar, y la búsqueda rápida por número de albarán, proveedor
// o CIF. Funciones puras: las usan la página (servidor) y el panel (cliente).

export type TipoPeriodo = "dia" | "semana" | "mes";

export interface Periodo {
  tipo: TipoPeriodo;
  /** Fecha de referencia (AAAA-MM-DD). */
  fecha: string;
  desde: string;
  hasta: string;
  /** El periodo inmediatamente anterior, del mismo tipo. */
  anterior: { desde: string; hasta: string };
  /** Días del periodo, en orden. */
  dias: string[];
  etiqueta: string;
}

const iso = (d: Date) => d.toISOString().slice(0, 10);
const utc = (fecha: string) => new Date(`${fecha}T00:00:00Z`);

export function sumarDias(fecha: string, n: number): string {
  const d = utc(fecha);
  d.setUTCDate(d.getUTCDate() + n);
  return iso(d);
}

export function hoyMadrid(ahora: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Madrid" }).format(ahora);
}

export function fechaValida(f: string | undefined | null): f is string {
  return !!f && /^\d{4}-\d{2}-\d{2}$/.test(f) && !Number.isNaN(utc(f).getTime()) && iso(utc(f)) === f;
}

function diasEntre(desde: string, hasta: string): string[] {
  const out: string[] = [];
  for (let d = desde; d <= hasta; d = sumarDias(d, 1)) out.push(d);
  return out;
}

const finDeMes = (anio: number, mes: number) => iso(new Date(Date.UTC(anio, mes, 0)));
const lunesDe = (fecha: string) => sumarDias(fecha, -((utc(fecha).getUTCDay() + 6) % 7));

const fmt = (fecha: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("es-ES", { timeZone: "UTC", ...o }).format(utc(fecha));

export function periodo(tipo: TipoPeriodo, fecha: string): Periodo {
  if (tipo === "dia") {
    const ant = sumarDias(fecha, -1);
    return { tipo, fecha, desde: fecha, hasta: fecha, anterior: { desde: ant, hasta: ant }, dias: [fecha], etiqueta: fmt(fecha, { weekday: "long", day: "numeric", month: "long" }) };
  }
  if (tipo === "semana") {
    const desde = lunesDe(fecha);
    const hasta = sumarDias(desde, 6);
    const mismoMes = desde.slice(0, 7) === hasta.slice(0, 7);
    const etiqueta = mismoMes
      ? `${Number(desde.slice(8))}–${fmt(hasta, { day: "numeric", month: "short" })}`
      : `${fmt(desde, { day: "numeric", month: "short" })} – ${fmt(hasta, { day: "numeric", month: "short" })}`;
    return { tipo, fecha, desde, hasta, anterior: { desde: sumarDias(desde, -7), hasta: sumarDias(desde, -1) }, dias: diasEntre(desde, hasta), etiqueta };
  }
  const anio = Number(fecha.slice(0, 4));
  const mes = Number(fecha.slice(5, 7));
  const desde = `${fecha.slice(0, 7)}-01`;
  const hasta = finDeMes(anio, mes);
  const antDesde = iso(new Date(Date.UTC(anio, mes - 2, 1)));
  return {
    tipo,
    fecha,
    desde,
    hasta,
    anterior: { desde: antDesde, hasta: sumarDias(desde, -1) },
    dias: diasEntre(desde, hasta),
    etiqueta: fmt(desde, { month: "long", year: "numeric" }),
  };
}

/** La misma fecha movida un periodo adelante (+1) o atrás (−1). */
export function moverPeriodo(tipo: TipoPeriodo, fecha: string, delta: number): string {
  if (tipo === "dia") return sumarDias(fecha, delta);
  if (tipo === "semana") return sumarDias(fecha, delta * 7);
  return iso(new Date(Date.UTC(Number(fecha.slice(0, 4)), Number(fecha.slice(5, 7)) - 1 + delta, 1)));
}

/** Primer día del más antiguo de los últimos `n` meses, contando el de `fecha` (n = 1: su propio mes). */
export function inicioDeMeses(fecha: string, n: number): string {
  return iso(new Date(Date.UTC(Number(fecha.slice(0, 4)), Number(fecha.slice(5, 7)) - n, 1)));
}

/** Meses «AAAA-MM» de los últimos `n` hasta el de `fecha`, del más antiguo al actual. */
export function ultimosMeses(fecha: string, n: number): string[] {
  return Array.from({ length: n }, (_, i) => inicioDeMeses(fecha, n - i).slice(0, 7));
}

// Búsqueda ---------------------------------------------------------------------------------

export interface GastoIndice {
  id: string;
  fecha: string;
  tipo: string;
  proveedor: string;
  numero: string | null;
  cif: string | null;
  categoria: string;
  total_centimos: number;
  documento_path?: string | null;
  agrupa_desde?: string | null;
  agrupa_hasta?: string | null;
}

/** Sin acentos, en minúsculas y con los espacios colapsados (como laofi.norm_gasto). */
export const normalizar = (s: string | null | undefined) =>
  (s ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();

/** Solo letras y números: «A / 129» y «a-129» se encuentran igual. */
const alfanum = (s: string | null | undefined) => normalizar(s).replace(/[^a-z0-9]/g, "");

/**
 * Busca por número de documento, proveedor o CIF. Cada palabra tiene que
 * aparecer en alguno de los tres; los números exactos salen primero y luego,
 * los más recientes.
 */
export function buscarEnGastos<T extends GastoIndice>(gastos: T[], consulta: string, limite = 200): T[] {
  const palabras = normalizar(consulta).split(" ").filter(Boolean);
  if (!palabras.length) return [];
  const q = alfanum(consulta);
  const hallados: { g: T; peso: number }[] = [];
  for (const g of gastos) {
    const prov = normalizar(g.proveedor);
    const num = alfanum(g.numero);
    const cif = alfanum(g.cif);
    const vale = palabras.every((p) => {
      const pa = p.replace(/[^a-z0-9]/g, "");
      return prov.includes(p) || (pa && (num.includes(pa) || cif.includes(pa)));
    });
    if (!vale) continue;
    // «129» encuentra antes «A / 129» (la serie delante) que «12900».
    const peso = q && num === q ? 4 : q && num.endsWith(q) ? 3 : q && num.startsWith(q) ? 2 : prov.startsWith(palabras[0]!) ? 1 : 0;
    hallados.push({ g, peso });
  }
  hallados.sort((a, b) => b.peso - a.peso || b.g.fecha.localeCompare(a.g.fecha));
  return hallados.slice(0, limite).map((h) => h.g);
}

/** Recorta un gasto a lo que necesita el índice de búsqueda. */
export function aIndice(g: GastoIndice): GastoIndice {
  return {
    id: g.id,
    fecha: g.fecha,
    tipo: g.tipo,
    proveedor: g.proveedor,
    numero: g.numero,
    cif: g.cif,
    categoria: g.categoria,
    total_centimos: g.total_centimos,
    documento_path: g.documento_path ?? null,
    agrupa_desde: g.agrupa_desde ?? null,
    agrupa_hasta: g.agrupa_hasta ?? null,
  };
}

/** Lo que hace falta de un gasto para saber si sus cuentas cuadran. */
export interface CuentasGasto {
  total_centimos: number;
  iva?: { base_centimos: number; cuota_centimos: number }[] | null;
  lineas?: { importe_centimos: number | null }[] | null;
}

/**
 * Si las cuentas de un gasto no cuadran (con 2 céntimos de margen): base + IVA
 * contra el total, y la suma de los conceptos contra la base (o el total, sin
 * IVA desglosado). Lo mismo que se comprueba al editarlo, para verlo en la lista.
 * Si cuadra (o no hay con qué comparar), null.
 */
export function noCuadra(g: CuentasGasto): string | null {
  const iva = g.iva ?? [];
  const lineas = (g.lineas ?? []).filter((l) => l.importe_centimos != null);
  const base = iva.reduce((t, i) => t + i.base_centimos, 0);
  const conIva = base + iva.reduce((t, i) => t + i.cuota_centimos, 0);
  const euros = (c: number) => `${(Math.abs(c) / 100).toFixed(2).replace(".", ",")} €`;
  if (iva.length && Math.abs(g.total_centimos - conIva) > 2) {
    const d = g.total_centimos - conIva;
    return `Base + IVA no da el total: ${d > 0 ? "faltan" : "sobran"} ${euros(d)}`;
  }
  if (lineas.length) {
    const suma = lineas.reduce((t, l) => t + l.importe_centimos!, 0);
    const ref = iva.length ? base : g.total_centimos;
    const d = ref - suma;
    if (Math.abs(d) > 2) return `Los conceptos ${d > 0 ? "no llegan a" : "pasan de"} ${iva.length ? "la base" : "el total"}: ${d > 0 ? "faltan" : "sobran"} ${euros(d)}`;
  }
  return null;
}
