// Interpreta lo que el OCR lee de un albarán, factura o ticket de proveedor a
// partir de los trozos de texto y su posición: proveedor (por CIF o por la
// memoria de proveedores), fecha, número, total, desglose de IVA y líneas
// (cantidad × precio = importe). El modelo solo lee letras; todo lo de aquí
// son reglas sencillas, portadas del lector de albaranes de Arrantza
// (src/lib/comprasOcr.ts), que se afinan con documentos reales: cada gasto
// guarda el texto leído y lo que se corrigió (laofi.gastos.ocr_texto y
// ocr_lectura), y los proveedores aprendidos viven en laofi.gastos_proveedores.

export interface OcrCaja {
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export type CategoriaGasto = "comida" | "bebida" | "limpieza" | "suministros" | "alquiler" | "personal" | "servicios" | "mantenimiento" | "impuestos" | "otros";
export type TipoGasto = "albaran" | "factura" | "ticket" | "otro";

export interface LineaLeida {
  texto: string;
  cantidad: number | null;
  precio: number | null;
  importe: number | null;
  // 'ok': cantidad × precio = importe · 'corregida': un número no cuadraba y
  // se ha recalculado con los otros · 'revisar': falta algún número.
  estado: "ok" | "corregida" | "revisar";
  /** Dónde está en la foto cada parte de la línea ([x, y, ancho, alto] en píxeles del OCR), para colorearla. */
  pos?: { nombre?: Rect[]; cantidad?: Rect; precio?: Rect; importe?: Rect };
}

export type Rect = [number, number, number, number];
const rect = (c: OcrCaja): Rect => [Math.round(c.x), Math.round(c.y), Math.round(c.width), Math.round(c.height)];

export interface IvaLeido {
  tipo: number; // 21, 10, 4…
  base: number;
  cuota: number;
}

export interface ProveedorMemoria {
  id: string;
  nombre: string;
  cif: string | null;
  pistas: string[];
  categoria: CategoriaGasto;
}

export interface GastoLeido {
  tipo: TipoGasto;
  proveedor: string | null;
  // Cómo venía escrito (para enseñarle a la memoria cuando se corrige).
  proveedorLeido: string | null;
  proveedorId: string | null;
  cif: string | null;
  fecha: string | null; // YYYY-MM-DD
  numero: string | null;
  categoria: CategoriaGasto | null;
  total: number | null;
  iva: IvaLeido[];
  lineas: LineaLeida[];
  texto: string[];
}

// Misma normalización que laofi.norm_gasto() en la migración de gastos.
export function normalizarGasto(texto: string | null | undefined): string {
  const sinTildes = (texto ?? "").replace(/[ÁÉÍÓÚÜÑáéíóúüñ]/g, (c) => "AEIOUUNaeiouun"["ÁÉÍÓÚÜÑáéíóúüñ".indexOf(c)]!);
  return sinTildes.toLowerCase().replace(/\s+/g, " ").trim();
}

type Caja = OcrCaja & { cy: number };
type Fila = { cy: number; h: number; cajas: Caja[] };

// Trozos a la misma altura = misma fila, ordenados de izquierda a derecha.
function agruparFilas(cajas: Caja[]): Fila[] {
  const filas: Fila[] = [];
  for (const c of [...cajas].sort((a, b) => a.cy - b.cy)) {
    const ultima = filas.at(-1);
    if (ultima && Math.abs(c.cy - ultima.cy) < Math.min(c.height, ultima.h) * 0.55) {
      ultima.cajas.push(c);
      ultima.cy = ultima.cajas.reduce((t, k) => t + k.cy, 0) / ultima.cajas.length;
    } else {
      filas.push({ cy: c.cy, h: c.height, cajas: [c] });
    }
  }
  for (const f of filas) f.cajas.sort((a, b) => a.x - b.x);
  return filas;
}

const textoFila = (f: Fila) => f.cajas.map((c) => c.text).join("  ");

// Número con decimales: 18,4 · 11,600 · -14,50 · 1.520,62 · 31'94 (a mano).
const NUM = String.raw`-?\d{1,6}(?:[.,]\d{3})*[.,'’′]\d{1,3}`;

// Un trozo con nombre y números juntos ("COCA COLA 24 12,40 297,60", típico
// de los PDF con texto y a veces del OCR) se parte: cada número va aparte,
// con su posición estimada por la de sus letras dentro del trozo.
function partir(c: OcrCaja): OcrCaja[] {
  const texto = c.text.trim();
  if (!/[a-zñ]/i.test(texto) || !new RegExp(NUM).test(texto)) return [{ ...c, text: texto }];
  const ancho = c.width / Math.max(1, c.text.length);
  const partes: OcrCaja[] = [];
  let palabras: { t: string; i: number }[] = [];
  const cerrar = () => {
    if (!palabras.length) return;
    const ini = palabras[0]!.i;
    const fin = palabras.at(-1)!.i + palabras.at(-1)!.t.length;
    partes.push({ ...c, text: palabras.map((p) => p.t).join(" "), x: c.x + ini * ancho, width: (fin - ini) * ancho });
    palabras = [];
  };
  for (const m of c.text.matchAll(/\S+/g)) {
    if (new RegExp(`^${NUM}$`).test(m[0])) {
      cerrar();
      partes.push({ ...c, text: m[0], x: c.x + m.index! * ancho, width: m[0].length * ancho });
    } else {
      palabras.push({ t: m[0], i: m.index! });
    }
  }
  cerrar();
  return partes;
}

function preparar(cajas: OcrCaja[]): Caja[] {
  return cajas
    .flatMap(partir)
    .map((c) => ({ ...c, text: c.text.trim(), cy: c.y + c.height / 2 }))
    .filter((c) => c.text);
}

// El último separador es siempre el decimal (11,600 kg son once kilos y
// seiscientos gramos, no 11.600); los anteriores son de miles (1.520,62).
export function aNumero(s: string): number {
  let t = s.replace(/\s/g, "").replace(/['’′]/g, ",");
  const negativo = t.startsWith("-");
  t = t.replace(/^-/, "");
  const ultimo = Math.max(t.lastIndexOf("."), t.lastIndexOf(","));
  if (ultimo >= 0) t = `${t.slice(0, ultimo).replace(/[.,]/g, "")}.${t.slice(ultimo + 1)}`;
  const n = Number(t);
  return negativo ? -n : n;
}

const decimales = (texto: string) => [...texto.matchAll(new RegExp(NUM, "g"))].map((m) => aNumero(m[0]));

// Trozo que solo contiene números (y quizá «€», «%» o el código de IVA).
function esNumerica(texto: string): boolean {
  // «01022029 * 14,920»: la impresora de agujas separa el lote del precio con un asterisco.
  const t = texto.replace(/\s*(€|eur|%|[a-c])\s*$/i, "").replace(/\s[*±]\s/g, " ").trim();
  return /^(-?\d[\d.,'’′]*\s*)+$/.test(t) && decimales(t).length > 0;
}

const redondear = (n: number, dec = 2) => Math.round(n * 10 ** dec) / 10 ** dec;
const cuadra = (a: number, b: number) => Math.abs(a - b) <= Math.max(0.02, Math.abs(b) * 0.002);

// Si cantidad × precio no da el importe, el número mal leído suele ser uno
// solo: se recalcula el precio, que es el que hace cuadrar la línea.
export function cuadrarLinea(texto: string, cantidad: number | null, precio: number | null, importe: number | null): LineaLeida {
  if (cantidad != null && precio != null && importe != null) {
    if (cuadra(cantidad * precio, importe)) return { texto, cantidad, precio, importe, estado: "ok" };
    if (cantidad !== 0) {
      const p = redondear(importe / cantidad, 4);
      if (p > 0.01 && p < 5000) return { texto, cantidad, precio: p, importe, estado: "corregida" };
    }
    return { texto, cantidad, precio, importe, estado: "revisar" };
  }
  if (cantidad != null && importe != null && cantidad !== 0) {
    const p = redondear(importe / cantidad, 4);
    return { texto, cantidad, precio: p, importe, estado: p > 0.01 && p < 5000 ? "corregida" : "revisar" };
  }
  if (cantidad != null && precio != null) return { texto, cantidad, precio, importe: redondear(cantidad * precio), estado: "corregida" };
  return { texto, cantidad, precio, importe, estado: importe != null ? "ok" : "revisar" };
}

/**
 * Números de una fila de producto → línea. Prueba, por este orden:
 * cantidad × precio = importe con los dos primeros y el último («2 6,50 13,00»),
 * con descuento en % entre medias («10 1,20 5,00 11,40») y, si no, los tres últimos.
 */
/**
 * Una línea que cuadra con los números de su fila y las cantidades enteras
 * sueltas («6U», «1 BAR»): cantidad × precio = importe, también con descuento
 * (por unidad, en euros o en %) o con el IVA dentro del importe. null si nada cuadra.
 */
export function resolverLinea(texto: string, nums: number[], enteros: number[] = []): LineaLeida | null {
  if (!nums.length) return null;
  const directa = lineaDeNumeros(texto, nums);
  if (directa.estado === "ok" && directa.cantidad != null) return directa;
  const importe = nums.at(-1)!;
  const resto = nums.slice(0, -1);
  const cantidades = [...resto.map((v, i) => ({ v, i })), ...enteros.map((v) => ({ v, i: -1 }))].filter((q) => q.v > 0);
  const ok = (cantidad: number, precio: number, imp = importe): LineaLeida => ({ texto, cantidad, precio, importe: imp, estado: "ok" });
  // Una cantidad entera suelta por el precio.
  for (const q of cantidades) if (q.i < 0) for (const p of resto) if (p > 0 && cuadra(q.v * p, importe)) return ok(q.v, p);
  // Con descuento: por unidad (Iparcoffee, Albe), en euros sobre la línea (Zubillaga) o en %.
  for (const q of cantidades) {
    for (const [j, p] of resto.entries()) {
      if (j === q.i || p <= 0) continue;
      // El descuento puede venir con decimales (en euros) o entero («5» de un 5 %).
      for (const [k, d0] of [...resto.entries(), ...enteros.map((e) => [-2, e] as const)]) {
        if (k === j || (k >= 0 && k === q.i) || d0 === 0 || (k === -2 && d0 === q.v)) continue;
        const d = Math.abs(d0);
        if (d < p && cuadra(q.v * (p - d), importe)) return ok(q.v, p);
        if (d < q.v * p && cuadra(q.v * p - d, importe)) return ok(q.v, p);
        if (d < 100 && cuadra(q.v * p * (1 - d / 100), importe)) return ok(q.v, p);
      }
    }
  }
  // La cantidad no se leyó, pero importe ÷ precio da justo un entero (39,80 ÷ 9,95 = 4).
  for (const p of resto) {
    if (p <= 0 || p >= importe) continue;
    const q = Math.round(importe / p);
    if (q >= 2 && q < 1000 && cuadra(q * p, importe) && Math.abs(q * p - importe) <= 0.011) return ok(q, p);
  }
  // El importe de la línea con el IVA dentro (Avícola: 60 × 2,90 = 174 + 4 % = 180,96).
  for (const q of cantidades)
    for (const [j, p] of resto.entries())
      if (j !== q.i && p > 0) for (const t of [4, 10, 21]) if (cuadra(q.v * p * (1 + t / 100), importe)) return ok(q.v, p, redondear(q.v * p));
  return null;
}

/**
 * Empareja en orden los nombres (por su altura) con las filas de números: para
 * cada fila, el índice de su nombre o -1. Prueba varios desfases de la hoja
 * (de un renglón arriba a uno abajo) y se queda con el que mejor encaja,
 * pudiendo saltarse nombres o filas sueltos (alineación de menor coste).
 */
export function emparejarEnOrden(nombres: number[], filas: number[], paso: number): number[] {
  const [n, m] = [nombres.length, filas.length];
  if (!n || !m) return filas.map(() => -1);
  const SALTO = 0.75;
  let mejor: { coste: number; pareja: number[] } | null = null;
  for (const desfase of [0, 0.5, -0.5, 1, -1]) {
    const d = desfase * paso;
    const coste = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(Infinity));
    const paso_ = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
    coste[0]![0] = 0;
    for (let i = 0; i <= n; i++) {
      for (let j = 0; j <= m; j++) {
        const c = coste[i]![j]!;
        if (c === Infinity) continue;
        if (i < n && c + SALTO < coste[i + 1]![j]!) [coste[i + 1]![j], paso_[i + 1]![j]] = [c + SALTO, 1];
        if (j < m && c + SALTO < coste[i]![j + 1]!) [coste[i]![j + 1], paso_[i]![j + 1]] = [c + SALTO, 2];
        if (i < n && j < m) {
          const dist = Math.abs(nombres[i]! - filas[j]! - d) / Math.max(1, paso);
          if (dist <= 0.9 && c + dist < coste[i + 1]![j + 1]!) [coste[i + 1]![j + 1], paso_[i + 1]![j + 1]] = [c + dist, 3];
        }
      }
    }
    // Un poco de preferencia por la hoja recta.
    const total = coste[n]![m]! + Math.abs(desfase) * 0.15;
    if (!mejor || total < mejor.coste - 1e-9) {
      const pareja = filas.map(() => -1);
      for (let i = n, j = m; i > 0 || j > 0; ) {
        const t = paso_[i]![j]!;
        if (t === 3) pareja[--j] = --i;
        else if (t === 1) i--;
        else j--;
      }
      mejor = { coste: total, pareja };
    }
  }
  return mejor!.pareja;
}

export function lineaDeNumeros(texto: string, nums: number[]): LineaLeida {
  const importe = nums.at(-1)!;
  if (nums.length >= 3) {
    const [a, b] = nums as [number, number];
    if (cuadra(a * b, importe)) return { texto, cantidad: a, precio: b, importe, estado: "ok" };
    if (nums.length >= 4 && cuadra(a * b * (1 - nums[2]! / 100), importe)) return { texto, cantidad: a, precio: b, importe, estado: "ok" };
    // Algún par cualquiera que cuadre (columnas extra: unidades por caja, IVA…).
    for (let i = 0; i < nums.length - 1; i++)
      for (let j = i + 1; j < nums.length - 1; j++) {
        if (!cuadra(nums[i]! * nums[j]!, importe)) continue;
        // La cantidad suele ser la entera («13,12 × 1,00» es 1 a 13,12).
        const [x, y] = [nums[i]!, nums[j]!];
        const entero = (v: number) => Number.isInteger(v) && v > 0 && v < 1000;
        const [cantidad, precio] = entero(y) && !entero(x) ? [y, x] : [x, y];
        return { texto, cantidad, precio, importe, estado: "ok" };
      }
    // Nada cuadra (descuentos en euros, columnas que no se leyeron): la cantidad
    // es la primera columna y el precio sale de dividir, para revisar.
    return cuadrarLinea(texto, nums[0]!, nums[1]!, importe);
  }
  if (nums.length === 2) {
    if (nums[0] !== 0 && Math.abs(nums[0]!) < 1000) return cuadrarLinea(texto, nums[0]!, null, importe);
  }
  return { texto, cantidad: null, precio: null, importe, estado: "ok" };
}

const CABECERA = /(precio|importe|cantidad|unidades|\buds?\.?\b|\bcant\.?\b|kilos|peso|p\.\s?unit|\bneto\b|%\s?d\b|\bdtos?\b)/i;
const TITULOS = /(descripci|art[ií]culo|detalle|concepto|\bc[oó]d(igo)?\b|referencia|\bref\.?\b|producto|\bmaterial\b|denominaci)/i;
// Títulos de columna: con tres distintos en la fila es la cabecera, aunque con la
// foto torcida se le haya pegado algún número de la fila de al lado.
const TITULOS_COLUMNA = /(precio|importe|cantidad|\bcant\b|\buds?\b|unidades|peso|\bdto\b|descuento|\biva\b|descripci|art[ií]culo|concepto)/gi;
const esCabecera = (t: string) =>
  (decimales(t).length === 0 && (CABECERA.test(t) || (t.match(new RegExp(TITULOS.source, "gi"))?.length ?? 0) >= 2)) ||
  new Set(t.toLowerCase().match(TITULOS_COLUMNA)).size >= 3;
// «IVA» solo como palabra.
const FIN_TABLA = /(\btotal|\bbase\b|base\s*i|subtotal|\bbruto\b|\bsuma\b|\bi\.?\s?v\.?\s?a\b|recargo|observaciones|conforme|l[ií]quido|entregado|cambio\b|efectivo|tarjeta|n[º°]\s*bultos|peso\s+total)/i;
const FIN_FUERTE = /(\bbruto\b|base\s*imponible|imponible|subtotal|\btotal\b|suma\s+importes|tot\.\s*albar)/i;
// Filas que no son el nombre de un producto: lotes, caducidades, ajustes de la línea, datos de pago.
const NO_NOMBRE =
  /(forma de pago|vencimiento|transfer|iban\b|albar[aá]n\s*(n[º°o.]|:)|\balb\.?\s*:|\bpuntos\b|atendido por|le atendi[oó]|^\W*(v\s+)?(lote?|lte|lot|dlc|[cg]aduc\w*)\b|cuenta\s*:|gravamen|impuestos|bonifi|subtotal|suma posiciones|pedido\s*n|bultos|^\W*(cajas|unid\.?)\s*:|^\W*(mercanc[ií]a|promoci[oó]n)\b)/i;
// Unidades y envases que acompañan a la cantidad («1 CARTON», «2 COLIS», «6U», «2UN»).
const UNIDAD = /^(\d+(u|un|uds?)|uds?|un|uni|unid|kgs?|€|x|carton|colis|piece|boite|barq|caj|bar|est|st|cs|pi|ud|u|c|i|su|fr)$/i;

// "0041 HARINA TRIGO 25KG L2026091" → sin el código ni el lote.
export function limpiarNombre(texto: string): string {
  const tokens = texto
    .replace(/\s+/g, " ")
    .replace(/^\s*\[\d+\]\s*/, "")
    .replace(/[\s(]+$/, "")
    .trim()
    .split(" ");
  // Delante, el código del artículo («14768», «1c», «LEJ2X8», «000BS437»).
  while (
    tokens.length > 1 &&
    (/^-?[\d.,'’′/]+$/.test(tokens[0]!) || /^\d{1,4}[a-z]{1,3}$/i.test(tokens[0]!) || /^\d{3,}[a-z0-9]*$/i.test(tokens[0]!) || /^[a-z]{1,4}\d[a-z0-9]{2,}$/i.test(tokens[0]!))
  )
    tokens.shift();
  if (tokens.length === 1 && /^-?[\d.,'’′/]+$/.test(tokens[0]!)) tokens.shift();
  // Lo que viene detrás del lote («LOGISTICA Lote: 0400111011 - DLC …») tampoco es el nombre.
  const corte = tokens.findIndex((t, i) => i > 0 && (/^\d{6,}$/.test(t) || (t.length >= 6 && /[a-z]/i.test(t) && /\d{4,}/.test(t)) || /^(lote?|lte|dlc)[:.]*$/i.test(t)));
  const nombre = corte >= 0 ? tokens.slice(0, corte) : tokens;
  while (nombre.length > 1 && (/^[\d.,'’′%]+\/?$/.test(nombre.at(-1)!) || UNIDAD.test(nombre.at(-1)!))) nombre.pop();
  return nombre.join(" ").trim();
}

export function leerFecha(l: string): string | null {
  // También al revés, como la escriben algunos TPV: «2026-12-02».
  const iso = l.match(/\b(20\d{2})-(\d{1,2})-(\d{1,2})\b/);
  const m = iso ? [iso[0], iso[3], iso[2], iso[1]] : l.match(/\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})\b/);
  if (!m) return null;
  const [d, mes, a] = [Number(m[1]), Number(m[2]), m[3]!.length === 2 ? 2000 + Number(m[3]) : Number(m[3])];
  if (d < 1 || d > 31 || mes < 1 || mes > 12 || a < 2020 || a > 2100) return null;
  return `${a}-${String(mes).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

// Fechas que no son la del documento.
const OTRA_FECHA = /(vto|venc|caduc|consumo|lote|dlc|pedido|valor|nacim|entrega|reparto|alta\b|imprim)/i;

/**
 * Fecha del documento: la de la fila con «Fecha», la que hay debajo o al lado
 * de la casilla «Fecha», la primera que no sea de caducidad, pedido o
 * vencimiento y, si no, la del código TicketBAI.
 */
function leerFechaDocumento(filas: string[], cajas: Caja[], tbai: string | null): string | null {
  for (const l of filas) {
    if (/fecha/i.test(l) && !OTRA_FECHA.test(l.replace(/fecha\s+(albar[aá]n|factura)/i, ""))) {
      const f = leerFecha(l.slice(l.search(/fecha/i)));
      if (f) return f;
    }
  }
  const porCasilla = valorDeEtiqueta(cajas, /^fecha(\s+(albar[aá]n|factura|documento))?\s*:?$/i, (t) => leerFecha(t));
  if (porCasilla) return porCasilla;
  for (const l of filas) {
    if (OTRA_FECHA.test(l)) continue;
    const f = leerFecha(l);
    if (f) return f;
  }
  return tbai;
}

/**
 * Valor de una casilla con su título («ALBARÁN» encima de «SD 64886», «Albarán:
 * 7A-5121»): el trozo a la derecha del título, en la misma línea, o el de
 * debajo en la misma columna. `leer` dice si el trozo vale y lo convierte.
 */
function valorDeEtiqueta<T>(cajas: Caja[], etiqueta: RegExp, leer: (texto: string) => T | null): T | null {
  for (const l of cajas.filter((c) => etiqueta.test(c.text.trim()))) {
    const h = l.height;
    const cx = l.x + l.width / 2;
    const derecha = cajas
      .filter((c) => c !== l && c.x >= l.x + l.width - 4 && c.x - (l.x + l.width) < h * 14 && Math.abs(c.cy - l.cy) < Math.max(h, c.height) * 0.8)
      .sort((a, b) => a.x - b.x);
    const debajo = cajas
      .filter((c) => c !== l && c.cy > l.cy + h * 0.3 && c.cy - l.cy < h * 3.4 && Math.abs(c.x + c.width / 2 - cx) < Math.max(l.width, c.width) * 0.75)
      .sort((a, b) => a.cy - b.cy);
    // «Albarán:» pide el valor al lado; un título de columna («N° Albarán»), debajo.
    const orden = /:\s*$/.test(l.text) ? [derecha[0], debajo[0], debajo[1], derecha[1]] : [debajo[0], debajo[1], derecha[0]];
    for (const c of orden) {
      if (!c) continue;
      const v = leer(c.text);
      if (v != null) return v;
    }
  }
  return null;
}

// CIF/NIF español: letra + 7 dígitos + control (B95719746), DNI (12345678Z),
// NIE (X1234567L). El OCR confunde a veces O/0 e I/1 en los dígitos.
// Con «ES» delante (NIF intracomunitario: «ESB20556908») también vale.
const CIF_RE = /\b(?:ES)?([ABCDEFGHJKLMNPQRSUVW][\s.-]?\d{2}[\s.-]?\d{3}[\s.-]?\d{2}[\s.-]?[0-9A-J]|[XYZ][\s.-]?\d{7}[\s.-]?[A-Z]|\d{8}[\s.-]?[A-Z])\b/g;

export function leerCifs(filas: string[]): string[] {
  const vistos: string[] = [];
  for (const l of filas) {
    for (const m of l.toUpperCase().matchAll(CIF_RE)) {
      const c = m[1]!.replace(/[\s.-]/g, "");
      if (!vistos.includes(c)) vistos.push(c);
    }
    // La «B» leída como «8» justo tras «CIF»/«NIF» («CIF 895074472»): vale si cuadra el control.
    for (const m of l.toUpperCase().matchAll(/\b(?:C\.?\s?I\.?\s?F|N\.?\s?I\.?\s?F)\.?\s*:?\s*8(\d{8})\b/g)) {
      const c = `B${m[1]}`;
      if (cifValido(c) && !vistos.includes(c)) vistos.push(c);
    }
  }
  return vistos;
}

/** Dígito o letra de control de un CIF, DNI o NIE: descarta los mal leídos. */
export function cifValido(cif: string): boolean {
  const c = cif.toUpperCase();
  const dni = c.match(/^([XYZ]|\d)(\d{7})([A-Z])$/);
  if (dni) {
    const n = Number(`${"XYZ".indexOf(dni[1]!) >= 0 ? "XYZ".indexOf(dni[1]!) : dni[1]}${dni[2]}`);
    return "TRWAGMYFPDXBNJZSQVHLCKE"[n % 23] === dni[3];
  }
  const m = c.match(/^([ABCDEFGHJKLMNPQRSUVW])(\d{7})([0-9A-J])$/);
  if (!m) return false;
  const d = m[2]!.split("").map(Number);
  const suma = d.reduce((t, x, i) => t + (i % 2 === 0 ? Math.floor((x * 2) / 10) + ((x * 2) % 10) : x), 0);
  const control = (10 - (suma % 10)) % 10;
  return m[3] === String(control) || m[3] === "JABCDEFGHI"[control];
}

/** El CIF del emisor que va en el código TicketBAI («TBAI-B48765242-021226-…»). */
function cifTicketBai(filas: string[]): { cif: string; fecha: string | null } | null {
  for (const l of filas) {
    const m = l.toUpperCase().match(/TBAI-?\s*([A-Z0-9]{9})-?\s*(\d{6})/);
    if (m) {
      const [d, mes, a] = [m[2]!.slice(0, 2), m[2]!.slice(2, 4), m[2]!.slice(4, 6)];
      return { cif: m[1]!, fecha: leerFecha(`${d}/${mes}/20${a}`) };
    }
  }
  return null;
}

const SUFIJO_EMPRESA = /\b(s\.?\s?l\.?\s?u?\.?|s\.?\s?a\.?\s?u?\.?|s\.?\s?coop\.?|s\.?\s?c\.?)(\s|$|,|-)/i;
const EMPRESA_EN_FRASE = /((?:[A-ZÁÉÍÓÚÑ][\wáéíóúñ.&'-]*\s+(?:y\s+|de\s+)?){1,5})(S\.\s?L\.?\s?U?\.?|S\.\s?A\.?\s?U?\.?|SL|SA)(?=[\s.,;]|$)/;

// Lo que no es el nombre de un proveedor: direcciones, contacto, títulos de
// casillas y palabras del propio documento.
const NO_PROVEEDOR =
  /cliente|albar[aá]n|factura|ticket|fecha|tel[eé]?f|tfno|tlf|fax|e-?mail|@|www|\.(com|es|net|org|eus)\b|c\/|\bcl\.|calle|avda|avenida|barrio|\bpol\b|pol\.|pol[ií]gono|pgno|parcela|\bpab\b|pab\.|pabell[oó]n|\bnave\b|edif|apartado|ctra|carretera|bizkaia|vizcaya|bilbao|derio|zamudio|p[aá]gina|\bhoja\b|copia|original|descripci|art[ií]culo|c[oó]digo|cantidad|precio|importe|pedido|\bpago\b|contacto|referencia|solicitante|\bventa\b|bultos|nombre|direcci|poblaci|raz[oó]n|provincia|operario|agente|vendedor|transportista|representante|observaciones|firma|conformidad/i;

function leerProveedorTexto(filas: string[], esPropio: (t: string) => boolean, filaCif: number | null): string | null {
  const limpiar = (t: string) =>
    t
      .replace(/\s*-?\s*(C\.?I\.?F\.?|N\.?I\.?F\.?)?:?\s*[A-Z]-?\d{7,8}[A-Z0-9]?\s*$/i, "")
      .replace(/[.\s]+$/, (m) => (m.includes(".") ? "." : ""))
      .replace(/\s+/g, " ")
      .trim()
      // La forma de la sociedad, bien escrita aunque el OCR la lea mal («S.LUL», «S.LU.»).
      .replace(/(^|[\s,])S\.?\s?L\.?\s?U[.A-Z]?\.?$/i, "$1S.L.U.")
      .replace(/(^|[\s,])S\.?\s?L\.?$/i, "$1S.L.");
  const ajeno = (t: string) => !esPropio(t) && !/^\s*(cliente|nombre|raz[oó]n)\b/i.test(t);
  // La cabecera: hasta la tabla de productos (o las 14 primeras filas).
  const fin = filas.findIndex((l, i) => i > 2 && esCabecera(l));
  const cabeceraFilas = filas.slice(0, Math.min(14, fin > 0 ? fin : 14));
  const trozos = cabeceraFilas.flatMap((l) => l.split(/\s{2,}/));
  const conSufijo = (t: string) =>
    t.trim().split(/\s+/).length <= 7 && (SUFIJO_EMPRESA.test(t + " ") || /,\s*S\.\s?L/i.test(t)) && /[a-z]{3,}/i.test(t) && ajeno(t) && !/@/.test(t);
  const valido = (t: string) => /[a-z]{3,}/i.test(t) && !/^\s*\d/.test(t) && !/\d{3,}/.test(t) && ajeno(t) && !NO_PROVEEDOR.test(t);

  // 1) En la cabecera, con «S.L.», «S.A.»…
  const cabecera = trozos.find(conSufijo);
  if (cabecera) return limpiar(cabecera);
  // 2) Un autónomo: encima del NIF va su nombre («JUAN PÉREZ GIL» / «NIF: 12345678Z»)
  // y, más arriba, la marca con la que se le conoce («PESCADOS Y MARISCOS ARRANTZA»):
  // vale la marca si la hay; si no, su nombre.
  if (filaCif != null && filaCif < 14) {
    const encima = (filas[filaCif - 1] ?? "").split(/\s{2,}/).find((t) => valido(t) && t.trim().split(/\s+/).filter((p) => /[a-z]{3,}/i.test(p)).length >= 2);
    if (encima) {
      const marca = filas
        .slice(0, filaCif - 1)
        .flatMap((l) => l.split(/\s{2,}/))
        .find(valido);
      return limpiar(marca ?? encima);
    }
  }
  // 3) La letra pequeña: «fichero propiedad de LAGUN-ON, S.L.», «responsabilidad de GUTIÉRREZ ANGULO, S.L.».
  for (const l of filas) {
    const m = l.match(/(?:propiedad|responsabilidad)\s+de\s+([A-ZÁÉÍÓÚÑ][\wÁÉÍÓÚÑáéíóúñ.&' -]{2,40}?),?\s*(S\.?\s?L\.?\s?U?\.?|S\.?\s?A\.?\s?U?\.?)(?=[\s.,;]|$)/i);
    if (m && ajeno(m[1]!)) return limpiar(`${m[1]}, ${m[2]}`);
  }
  // 4) El primer nombre de la cabecera (el logo suele ser la marca: «EMICAR», «BELAKO»).
  const elegido = trozos.find(valido);
  if (elegido) return limpiar(elegido);
  // 5) Cualquier línea con nombre de sociedad.
  for (const l of filas) {
    const m = l.match(EMPRESA_EN_FRASE);
    if (m && ajeno(m[0]) && !/^(De|En|La|El|Los|Las)\s/.test(m[1]!)) return limpiar(m[0]);
  }
  return null;
}

/** El proveedor de la memoria: por CIF (casi siempre se lee bien) o por sus pistas en la cabecera. */
export function proveedorEnMemoria(filas: string[], cifs: string[], memoria: ProveedorMemoria[]): ProveedorMemoria | null {
  const porCif = memoria.find((p) => p.cif && cifs.includes(p.cif));
  if (porCif) return porCif;
  // También pegado o con algún carácter raro en medio («B 95.719.746»).
  const todo = filas.join(" ").toUpperCase().replace(/[\s.-]/g, "");
  const porCifSuelto = memoria.find((p) => p.cif && todo.includes(p.cif));
  if (porCifSuelto) return porCifSuelto;
  // Sin espacios, signos ni «S.L.» («IPARDIS, S.LU.» es «Ipardis, S.L.U.»), y
  // con una letra mal leída como mucho en los nombres largos («KsuaBerri»).
  const clave = (t: string) => normalizarGasto(t).replace(/[^a-z0-9]/g, "").replace(/(slu|sl|sau|sa|scoop)$/, "");
  const cabecera = filas.slice(0, 14);
  const textoCabecera = clave(cabecera.join(" "));
  const trozos = cabecera.flatMap((l) => l.split(/\s{2,}/)).map(clave).filter((t) => t.length >= 6);
  const esta = (texto: string) => {
    const k = clave(texto);
    return k.length >= 4 && (textoCabecera.includes(k) || (k.length >= 6 && trozos.some((t) => distancia(t, k) <= 1)));
  };
  return memoria.find((p) => esta(p.nombre) || p.pistas.some(esta)) ?? null;
}

/** Letras que hay que cambiar, quitar o poner para pasar de una palabra a otra. */
function distancia(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 1) return 2;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const fila = [i];
    for (let j = 1; j <= b.length; j++) fila[j] = Math.min(prev[j]! + 1, fila[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = fila;
  }
  return prev[b.length]!;
}

// Categoría por palabras del proveedor o de las líneas, si la memoria no la sabe.
const CATEGORIAS: [CategoriaGasto, RegExp][] = [
  ["suministros", /iberdrola|endesa|naturgy|repsol|energ[ií]a|electric|\bluz\b|\bgas\b|consorcio de aguas|movistar|telef[oó]nica|vodafone|orange|yoigo|xfera|masmovil|euskaltel|digi\b/],
  ["impuestos", /hacienda|seguridad social|tgss|ayuntamiento|udala|tasa\b|impuesto/],
  ["alquiler", /alquiler|arrendamiento|renta del local/],
  ["personal", /n[oó]mina|uniforme|prevenci[oó]n|mutua/],
  ["servicios", /gestor[ií]a|asesor|abogad|seguros?\b|banco|comisi[oó]n|software|licencia|publicidad|marketing|tpv|sgae|teosa/],
  ["mantenimiento", /reparaci[oó]n|mantenimiento|fontaner|electricista|t[eé]cnico|frigor[ií]fic|maquinaria|ferreter/],
  ["limpieza", /limpieza|detergente|lej[ií]a|friegasuelos|lavavajillas|desengrasante|bayeta|papel|servilleta|bolsas? de basura|celulosa|higiene/],
  ["bebida", /bebida|cervez|vino|bodega|txakoli|sidra|refresco|coca.?cola|pepsi|schweppes|agua mineral|licor|ginebra|\bron\b|whisky|caf[eé]s?\b|mahou|estrella|heineken|damm|keler|san miguel|zumo/],
  ["comida", /carnicer|carnes?\b|pescad|marisco|fruta|verdura|hortaliz|panader|\bpan\b|harina|aceite|queso|l[aá]cteo|leche|huevo|embutido|congelad|makro|alimentaci|mercabilbao|distribuci[oó]n aliment|conserva|patata/],
];

export function adivinarCategoria(texto: string): CategoriaGasto | null {
  const t = normalizarGasto(texto);
  return CATEGORIAS.find(([, re]) => re.test(t))?.[0] ?? null;
}

function leerTipo(filas: string[]): TipoGasto {
  for (const l of filas.slice(0, 25)) {
    if (/factura\s+simplificada|\bticket\b|tique|\bn[º°o]?\s*op\.?\b/i.test(l)) return "ticket";
    const f = l.search(/\bfactura\b/i);
    const a = l.search(/\balbar[aá]n\b/i);
    if (f >= 0 && (a < 0 || f < a)) return "factura";
    if (a >= 0) return "albaran";
  }
  // Ticket de caja: «TOTAL» y «EFECTIVO/TARJETA/CAMBIO» sin cabecera de factura.
  if (filas.some((l) => /\b(cambio|entregado|tarjeta|efectivo)\b/i.test(l))) return "ticket";
  return "factura";
}

// Nº de documento: «A26 / 5055», «M10780», «2026_1_21914», «FV-2026/0012»,
// «26-00/12754», «APAS/26/246447», «B1/289», «2/3829».
const NUM_DOC = String.raw`[A-Z]{1,3}-?\d{2,}(?:-\d{2,})+|\d{2}-\d{2}\/\d{3,}|[A-Z]{1,5}\/\d{2,4}\/\d{3,}|[A-Z]{1,4}[-/ ]?\d{2,4}\s?\/\s?\d{2,}|[A-Z]{1,3}\d{1,4}\/\d{2,}|\d{1,4}\s?\/\s?\d{3,}|[A-Z]{1,3}\/[A-Z]{2,4}\/\d{3,}|\d{4}_\d+_\d+|[A-Z]{1,3}\d{0,4}-?\d{3,}|\d{4,}|\d{1,3}(?:\.\d{3})+`;

// Filas con números que no son el del documento (registro sanitario, mercantil,
// lotes, pedidos, cliente, teléfonos, CIF).
const NO_ES_NUMERO = /r\.?\s?g\.?\s?s\.?\s?(e\.?\s?a\.?\s?a|a)\b|rgseaa|registro|\btomo\b|folio|inscrip|tbai|\blote|\bdlc\b|caducidad|pedido|c[oó]d(igo)?\.?\s*cliente|tel[eé]?f|tfno|\bfax\b|c\.?\s?i\.?\s?f|n\.?\s?i\.?\s?f|whatsapp/i;

/** El nº que hay en el trozo de una casilla («SD 64886», «26003735/ 1»), sin la fecha que a veces va pegada. */
function numeroDeCasilla(texto: string, propioCif: string | null): string | null {
  // Tal cual viene escrito (las marcas de la foto lo buscan así), sin la fecha ni el «Nº».
  const limpio = texto
    .replace(/\b\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}\b/g, " ")
    .replace(/^\s*(n[º°o]\.?|:)\s*/i, "")
    .replace(/[\s/:.-]+$/, "")
    .replace(/\s+/g, " ")
    .trim();
  const t = limpio.replace(/\s*\/\s*/g, "/");
  if (!/^[A-Z]{0,5}[\s/-]?\d[\dA-Z./ -]*$/i.test(t) || (t.match(/\d/g)?.length ?? 0) < 3 || t.length > 20) return null;
  const compacto = t.toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (compacto === propioCif || cifValido(compacto)) return null;
  return limpio;
}

function leerNumero(filas: string[], cajas: Caja[], tipo: TipoGasto, propioCif: string | null): string | null {
  // 1) «Albarán nº 540025», «ALBARAN APAS/26/246447», «Fact: GA26/10989», «Número: A614061336».
  const palabras = tipo === "albaran" ? [String.raw`albar[aá]n`] : [String.raw`(?:factura(?:\s*simplificada)?|fact\.?|ticket|tique)`, String.raw`albar[aá]n`];
  for (const palabra of palabras) {
    for (const l of filas) {
      const m = l.match(new RegExp(String.raw`${palabra}\s*(?:n[º°o.]{0,2}|num(?:ero)?\.?|nr\.?)?\s*[:.]?\s*(${NUM_DOC}|\d{3,})(?![\d/.,])`, "i"));
      if (/total|importe|base\b|deuda/i.test(l)) continue;
      if (m?.[1] && !leerFecha(m[1]) && numeroDeCasilla(m[1], propioCif)) return m[1].replace(/\s+/g, " ").trim();
    }
  }
  for (const l of filas) {
    if (NO_ES_NUMERO.test(l)) continue;
    const m = l.match(new RegExp(String.raw`(?:\bn[º°o]\.?|\bn[uú]mero)\s*(?:de\s+)?(?:factura|doc(?:umento)?\.?|ticket|albar[aá]n)?\s*:?\s*(${NUM_DOC})`, "i"));
    if (m?.[1] && !leerFecha(m[1]) && numeroDeCasilla(m[1], propioCif)) return m[1].replace(/\s+/g, " ").trim();
  }
  // 2) La casilla con el título («ALBARÁN» encima de «SD 64886», «FACTURA» encima de «F3839»).
  const titulo = tipo === "albaran" ? /^(n[º°o]\.?\s*)?albar[aá]n(\s*n[º°o]\.?)?\s*:?$/i : /^(n[º°o]\.?\s*)?(factura|fact\.?)(\s*n[º°or]\.?)?\s*:?$/i;
  const porCasilla =
    valorDeEtiqueta(cajas, titulo, (t) => numeroDeCasilla(t, propioCif)) ??
    valorDeEtiqueta(cajas, /^(n[º°o]\.?\s*)?(albar[aá]n|factura|n[uú]mero|documento)(\s*n[º°o]\.?)?\s*:?$/i, (t) => numeroDeCasilla(t, propioCif));
  if (porCasilla) return porCasilla;
  // 3) Títulos «FECHA  ALBARÁN …» en una sola tira (impresora de agujas) y debajo «4/12/2026  361258 …».
  for (let i = 0; i + 1 < filas.length; i++) {
    // «EECHA»: con el subrayado de la impresora, la F se lee como E.
    if (!/[fe]echa.{0,20}(albar[aá]n|factura)/i.test(filas[i]!) || /\d{3}/.test(filas[i]!)) continue;
    const m = filas[i + 1]!.match(/^\s*\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}\s+([A-Z]{0,4}\s?\d[\d/.-]{2,})/i);
    const n = m && numeroDeCasilla(m[1]!, propioCif);
    if (n) return n;
  }
  // El nº debajo de los títulos («NÚMERO  FECHA  CLIENTE» → «21779  15/10/2026  …»,
  // «Nº Albarán  Fecha Albarán» → «A / 129  28-04-2023»).
  for (let i = 0; i + 1 < filas.length; i++) {
    const cab = filas[i]!;
    if (/\d/.test(cab) || !/\bn[uú]mero\b|\bn[º°]\.?(?=\s|$)/i.test(cab) || !/\bfecha\b/i.test(cab)) continue;
    const debajo = filas[i + 1]!;
    const serie = debajo.match(/(?:^|\s)([A-Z]{1,3}\s?[/-]\s?\d{2,})(?=\s|$)/);
    if (serie && !leerFecha(serie[1]!)) return serie[1]!.replace(/\s+/g, " ").trim();
    const n = debajo.split(/\s+/).find((t) => /^[A-Z]{0,3}\d{3,}$/.test(t));
    if (n) return n;
  }
  return null;
}

const TIPOS_IVA = [21, 10, 4, 5, 2, 0];

/** Desglose de IVA: filas con un tipo (21 %, 10 %…) y una base y una cuota que cuadran. */
export function leerIva(filas: string[]): IvaLeido[] {
  const r = new Map<number, IvaLeido>();
  for (const l of filas) {
    // Sin el propio tipo («10,00%»), que no es ni base ni cuota.
    const nums = decimales(l.replace(/\d{1,2}(?:[.,]\d{1,2})?\s*%/g, " ")).filter((n) => n > 0);
    // Tipos que aparecen en la fila, con o sin «%» («10,00%», «IVA 21»).
    const tipos = TIPOS_IVA.filter((t) => t > 0 && new RegExp(String.raw`(^|[^\d,.])${t}(?:[.,]0{1,2})?\s*%|iva\s*${t}\b|${t}\s*%`, "i").test(l));
    const candidatos = tipos.length ? tipos : /\bi\.?\s?v\.?\s?a\b/i.test(l) ? TIPOS_IVA.filter((t) => t > 0) : [];
    for (const t of candidatos) {
      if (r.has(t)) continue;
      for (let i = 0; i < nums.length; i++) {
        const base = nums[i]!;
        const cuota = nums.find((c, j) => j !== i && c < base && Math.abs(redondear(base * (t / 100)) - c) <= Math.max(0.02, c * 0.005));
        if (cuota != null) {
          r.set(t, { tipo: t, base, cuota });
          break;
        }
      }
    }
  }
  // Debajo del cuadro de IVA («Base IVA  %IVA  Imp.IVA», «TOTAL IMP. … BASE % IVA»),
  // aunque el tipo no lleve «%» («449,20  21  94,33») o no se lea: el tipo sale
  // de la cuenta (base × tipo = cuota, con el redondeo de cada proveedor).
  // El título del cuadro a veces ocupa dos filas («BASE IMPONIBLE  %» / «I.V.A.  R.E.»).
  const cuadroIva = (l: string) => /base|imponible|b\.\s?imp/i.test(l) && /i\.?\s?v\.?\s?a|impuesto|cuota|tax/i.test(l);
  filas.forEach((cab, i) => {
    if (!cuadroIva(cab) && !(decimales(cab).length === 0 && cuadroIva(`${cab} ${filas[i + 1] ?? ""}`))) return;
    for (const l of filas.slice(i, i + 5)) {
      const nums = decimales(l.replace(/\d{1,2}(?:[.,]\d{1,2})?\s*%/g, " ")).filter((n) => n > 0);
      for (let a = 0; a < nums.length; a++) {
        for (let b = 0; b < nums.length; b++) {
          const [base, cuota] = [nums[a]!, nums[b]!];
          if (a === b || cuota >= base) continue;
          const t = tipoPorCuenta(base, cuota);
          if (t && !r.has(t)) {
            r.set(t, { tipo: t, base, cuota });
            a = nums.length;
            break;
          }
        }
      }
    }
  });
  // «Base Imponible: 174.00€» y «Impuestos: 6.96€» en filas distintas.
  if (!r.size) {
    const i = filas.findIndex((l) => /base\s*imponible|total\s*base/i.test(l) && decimales(l).length === 1);
    const j = filas.findIndex((l, k) => k > i && k <= i + 3 && /impuesto|cuota|i\.?\s?v\.?\s?a/i.test(l) && decimales(l).length === 1);
    if (i >= 0 && j >= 0) {
      const [base, cuota] = [decimales(filas[i]!)[0]!, decimales(filas[j]!)[0]!];
      const t = tipoPorCuenta(base, cuota);
      if (t) r.set(t, { tipo: t, base, cuota });
    }
  }
  return [...r.values()].sort((a, b) => b.tipo - a.tipo);
}

/**
 * Un tipo del cuadro de IVA al que el OCR no le leyó la cuota («21,74  21,00» y
 * nada más): la cuota sale de la base y vale si con ella todo suma el total.
 */
export function completarIva(filas: string[], iva: IvaLeido[], total: number): IvaLeido[] {
  const suma = (l: IvaLeido[]) => redondear(l.reduce((t, i) => t + i.base + i.cuota, 0));
  if (!iva.length || Math.abs(suma(iva) - total) <= 0.02) return iva;
  const cuadro = filas.findIndex((l) => /base|imponible/i.test(l) && /i\.?\s?v\.?\s?a|cuota|impuesto/i.test(l));
  if (cuadro < 0) return iva;
  for (const l of filas.slice(cuadro + 1, cuadro + 6)) {
    const nums = decimales(l);
    for (const t of [21, 10, 4, 5]) {
      if (iva.some((i) => i.tipo === t) || !nums.some((n) => n === t)) continue;
      for (const base of nums.filter((n) => n !== t && n > 0)) {
        const nuevo = { tipo: t, base, cuota: redondear(base * (t / 100)) };
        if (Math.abs(suma([...iva, nuevo]) - total) <= 0.02) return [...iva, nuevo].sort((a, b) => b.tipo - a.tipo);
      }
    }
  }
  return iva;
}

/** El tipo de IVA (21, 10, 4, 5) con el que base y cuota cuadran, o null. */
function tipoPorCuenta(base: number, cuota: number): number | null {
  if (base < 0.5) return null;
  return [21, 10, 4, 5].find((t) => Math.abs(base * (t / 100) - cuota) <= 0.015 + cuota * 0.0005) ?? null;
}

export interface OpcionesLectura {
  memoria?: ProveedorMemoria[];
  // Datos del propio restaurante (nombre, razón social, CIF) que salen como
  // «cliente» en la cabecera y no son el proveedor.
  propios?: { nombres: string[]; cif?: string | null };
}

export function leerGasto(ocr: OcrCaja[], opciones: OpcionesLectura = {}): GastoLeido {
  const cajas = preparar(ocr);
  const filas = agruparFilas(cajas);
  const texto = filas.map(textoFila);
  const propiosCif = opciones.propios?.cif?.toUpperCase().replace(/[^A-Z0-9]/g, "") || null;
  // El restaurante sale como cliente («OROTELA S.L.», «LA OFI, BAR», «OFI»): nunca es el proveedor.
  const alfa = (t: string) => normalizarGasto(t).replace(/[^a-z0-9]/g, "");
  const nombresPropios = (opciones.propios?.nombres ?? []).map((n) => alfa(n).replace(/(slu|sl|sau|sa)$/, "")).filter((n) => n.length >= 3);
  const esPropio = (t: string) => {
    const a = alfa(t);
    return a.length > 0 && nombresPropios.some((n) => a.includes(n) || (a.length >= 3 && n.includes(a) && a.length >= n.length * 0.6));
  };
  // Su CIF, también mal leído en una cifra («B76982597»).
  const casiPropio = (c: string) => !!propiosCif && c.length === propiosCif.length && [...c].filter((x, i) => x !== propiosCif[i]).length <= 1;
  const tbai = cifTicketBai(texto);
  const cifs = [...new Set([...(tbai && !casiPropio(tbai.cif) ? [tbai.cif] : []), ...leerCifs(texto)])]
    .filter((c) => !casiPropio(c))
    // Los que cuadran con su control, primero.
    .sort((a, b) => Number(cifValido(b)) - Number(cifValido(a)));
  const conocido = proveedorEnMemoria(texto, cifs, opciones.memoria ?? []);
  const filaCif = cifs.length ? texto.findIndex((l) => l.toUpperCase().replace(/[\s.-]/g, "").includes(cifs[0]!)) : -1;
  const leido = leerProveedorTexto(texto, esPropio, filaCif >= 0 ? filaCif : null);
  const tipo = leerTipo(texto);

  const r: GastoLeido = {
    tipo,
    proveedor: conocido?.nombre ?? leido,
    proveedorLeido: leido,
    proveedorId: conocido?.id ?? null,
    cif: conocido?.cif ?? cifs[0] ?? null,
    fecha: null,
    numero: leerNumero(texto, cajas, tipo, propiosCif),
    categoria: conocido?.categoria ?? null,
    total: null,
    iva: leerIva(texto),
    lineas: [],
    texto,
  };
  r.fecha = leerFechaDocumento(texto, cajas, tbai?.fecha ?? null);

  // 1) Filas de números de producto, por debajo de la cabecera de la tabla.
  const iCab = filas.findIndex((f) => esCabecera(textoFila(f)));
  const yCab = iCab >= 0 ? filas[iCab]!.cy : -Infinity;
  // También los números pegados a la fila de títulos (con la foto torcida, los del
  // primer producto salen en ella: Lagun-On); los títulos nunca llevan decimales.
  const numericas = cajas.filter((c) => c.cy > yCab - (iCab >= 0 ? filas[iCab]!.h * 0.3 : 0) && esNumerica(c.text));
  // La columna del importe, por su título («Importe», «Importe neto», «Valor»):
  // lo que haya a su derecha (kilos, precio por kilo de Pomona) no es de la cuenta.
  const tituloImporte =
    iCab >= 0
      ? (cajas.filter((c) => Math.abs(c.cy - yCab) < filas[iCab]!.h * 2.2 && /^(importe|valor|subtotal)\b/i.test(c.text.trim()))[0] ??
        cajas.filter((c) => Math.abs(c.cy - yCab) < filas[iCab]!.h * 2.2 && /^total$/i.test(c.text.trim()))[0])
      : undefined;
  const xImporte = tituloImporte ? tituloImporte.x + tituloImporte.width / 2 : null;
  // Cantidades enteras sueltas de una fila («6U», «1 BAR», «2 CAJ»), que no entran en las columnas de decimales.
  const enterosDe = (texto: string) =>
    [...texto.matchAll(/(?:^|\s)(\d{1,4})(?:u|un|uds?)?(?=\s|$)/gi)].map((m) => Number(m[1])).filter((k) => k > 0 && k < 1000);
  // Filas que no son productos aunque lleven importe (Euskodis: impuestos, gravamen, subtotal de cada producto).
  const AJUSTE = /(impuestos|gravamen|subtotal|bonifi|suma posiciones|movimiento|envases|punto verde)/i;
  // cy: la altura de la fila en la tabla enderezada; cy0: la del primer número en la foto (para emparejar con su nombre).
  type Candidata = { cy: number; cy0: number; h: number; nums: { n: number; x: number; c: Caja }[]; enteros: number[]; fila: Caja[] };
  const cuadraFila = (c: Candidata) => resolverLinea("", c.nums.map((x) => x.n), c.enteros) != null;

  /** Las filas de números de producto, con las cajas ya enderezadas (`t`, mismas posiciones que `cajas`). */
  const filasDeProducto = (t: Caja[]): Candidata[] => {
    const nums_ = numericas.map((c) => t[cajas.indexOf(c)]!);
    let candidatas: Candidata[] = agruparFilas(nums_)
      .map((f) => {
        const fila = t.filter((c) => Math.abs(c.cy - f.cy) < f.h * 0.55);
        let nums = f.cajas.flatMap((c) => decimales(c.text.replace(/\s*(€|eur|%|[a-c])\s*$/i, "")).map((n) => ({ n, x: c.x + c.width / 2, c })));
        // Enteros de toda la fila («1 17,50» de AsuaBerri viene en un solo trozo).
        const enteros = enterosDe(fila.map((c) => c.text.replace(/\s[*±]\s/g, " ")).join(" "));
        if (xImporte != null && tituloImporte && nums.length >= 2) {
          const k = nums.reduce((m, x, i) => (Math.abs(x.x - xImporte) < Math.abs(nums[m]!.x - xImporte) ? i : m), 0);
          const cortados = nums.slice(0, k + 1);
          // Solo si así la línea cuadra y entera no (si no, la columna se ha leído torcida).
          const cuenta = (l: typeof nums) => resolverLinea("", l.map((x) => x.n), enteros) != null;
          if (k < nums.length - 1 && Math.abs(nums[k]!.x - xImporte) < Math.max(60, tituloImporte.width * 1.2) && cuenta(cortados) && !cuenta(nums)) nums = cortados;
        }
        const primera = f.cajas.reduce((a, c) => (c.x < a.x ? c : a));
        const cy0 = (primera as Caja & { cy0?: number }).cy0 ?? primera.cy;
        return { cy: f.cy, cy0, h: f.h, nums, enteros, fila, ajuste: AJUSTE.test(fila.map((c) => c.text).join(" ")) };
      })
      .filter((f) => !f.ajuste && f.nums.length >= 1 && f.nums.some((x) => x.n !== 0));

    // Una línea partida en dos filas (Emicar: «16,95  98,14» y, medio renglón
    // más abajo, «5,7900»): dos filas seguidas que solas no cuadran y juntas sí, son una.
    for (let i = 0; i + 1 < candidatas.length; i++) {
      const [a, b] = [candidatas[i]!, candidatas[i + 1]!];
      if (b.cy - a.cy > Math.max(a.h, b.h) * 1.6 || cuadraFila(a) || cuadraFila(b)) continue;
      const junta: Candidata = { cy: (a.cy + b.cy) / 2, cy0: (a.cy0 + b.cy0) / 2, h: Math.max(a.h, b.h), nums: [...a.nums, ...b.nums].sort((x, y) => x.x - y.x), enteros: [...a.enteros, ...b.enteros], fila: [...a.fila, ...b.fila] };
      if (cuadraFila(junta)) candidatas = [...candidatas.slice(0, i), junta, ...candidatas.slice(i + 2)];
    }

    // Una fila con solo un numerito que no cuadra pegada a una línea que sí («1.00 C»
    // de cajas debajo de cada producto de Gutiérrez-Angulo) no es otra línea.
    return candidatas.filter(
      (c, i) =>
        !(c.nums.length === 1 && Math.abs(c.nums[0]!.n) < 10 && !cuadraFila(c) && [candidatas[i - 1], candidatas[i + 1]].some((o) => o && Math.abs(o.cy - c.cy) < Math.max(o.h, c.h) * 1.8 && cuadraFila(o))),
    );
  };

  // La tabla, enderezada: la hoja doblada o la foto en ángulo dejan la columna
  // del importe más alta o más baja que la del precio (Lagun-On: 11 px cada 175).
  // Se prueban varias inclinaciones y vale la que deja más líneas que cuadran.
  const xRef = numericas.length ? Math.min(...numericas.map((c) => c.x)) : 0;
  let tabla = cajas;
  let candidatas = filasDeProducto(cajas);
  let cuadran = candidatas.filter(cuadraFila).length;
  for (const pendiente of [0.01, -0.01, 0.02, -0.02, 0.03, -0.03, 0.04, -0.04, 0.05, -0.05, 0.06, -0.06, 0.08, -0.08]) {
    const t = cajas.map((c) => ({ ...c, cy: c.cy - pendiente * (c.x + c.width / 2 - xRef), cy0: c.cy }));
    const cs = filasDeProducto(t);
    const n = cs.filter(cuadraFila).length;
    if (n > cuadran) [tabla, candidatas, cuadran] = [t, cs, n];
  }

  // 2) La tabla acaba en la primera fila de totales tras el primer producto
  // («Total mercancía» de Zubillaga no: detrás vienen las promociones).
  const yPrimera = candidatas[0]?.cy ?? Infinity;
  const filaFin = agruparFilas(tabla).find((f) => {
    const t = textoFila(f);
    return f.cy > yPrimera - 1 && FIN_TABLA.test(t) && !/suma\s+y\s+sigue|total\s+(mercanc|promoci)/i.test(t) && (!CABECERA.test(t) || FIN_FUERTE.test(t));
  });
  const yFin = filaFin?.cy ?? Infinity;
  const productos = candidatas.filter((f) => f.cy < yFin - 1);

  const primero = productos[0];
  if (primero) {
    // 3) Nombres: el texto de la tabla a la izquierda de la columna del importe,
    // esté donde esté la descripción (Emicar la pone entre el peso y el precio).
    const xs = productos.map((p) => Math.max(...p.nums.map((n) => n.x))).sort((a, b) => a - b);
    const colImporte = xs[Math.floor(xs.length / 2)]!;
    // Los nombres, en la foto tal cual (la hoja puede ir doblada y no solo torcida):
    // se emparejan con la altura del primer número de cada fila.
    const paso = productos.length > 1 ? Math.abs(productos.at(-1)!.cy0 - primero.cy0) / (productos.length - 1) || primero.h * 1.6 : primero.h * 1.6;
    const desde = Math.max(yCab, Math.min(...productos.map((p) => p.cy0)) - paso * 0.9);
    const hasta = Math.max(...productos.map((p) => p.cy0)) + paso * 0.9;
    const nombres = agruparFilas(cajas.filter((c) => c.x + c.width / 2 < colImporte - 4 && !esNumerica(c.text) && c.cy > desde && c.cy < hasta))
      .map((f) => ({ cy: f.cy, crudo: textoFila(f), nombre: limpiarNombre(textoFila(f)), cajas: f.cajas }))
      .filter(
        (f) =>
          /[a-zñ]{2,}/i.test(f.nombre) &&
          (f.nombre.match(/[a-zñ]/gi)?.length ?? 0) >= 3 &&
          !TITULOS.test(f.crudo) &&
          !FIN_TABLA.test(f.crudo) &&
          !CABECERA.test(f.crudo.replace(/\(.*$/, "")) &&
          !NO_NOMBRE.test(f.crudo),
      );

    // 4) Emparejar nombres y filas de números en orden, de arriba abajo, con el
    // desfase de la hoja (doblada o torcida, los números salen medio renglón o
    // uno entero por encima de su nombre) y saltándose el nombre o la fila que
    // el OCR no haya leído.
    const pareja = emparejarEnOrden(
      nombres.map((x) => x.cy),
      productos.map((x) => x.cy0),
      paso,
    );
    productos.forEach((p, i) => {
      let nombre = "";
      let crudo = "";
      let cajasNombre: Caja[] = [];
      const k = pareja[i]!;
      if (k >= 0) ({ nombre, crudo, cajas: cajasNombre } = nombres[k]!);
      // Dónde está cada cosa en la foto: los trozos del nombre con letras y los números que ha usado la línea.
      const posDe = (l: LineaLeida): LineaLeida => {
        const usados = new Set<Caja>();
        const busca = (v: number | null) => {
          if (v == null) return undefined;
          const x = [...p.nums].reverse().find((m) => !usados.has(m.c) && Math.abs(m.n - v) < 0.005);
          if (x) {
            usados.add(x.c);
            return rect(x.c);
          }
          // Una cantidad entera suelta («6U», «1 BAR»): el trozo de la fila que la lleva.
          const e = Number.isInteger(v) ? p.fila.find((c) => !usados.has(c) && new RegExp(`(^|\\s)${v}(u|un|uds?)?(\\s|$)`, "i").test(c.text)) : undefined;
          if (e) usados.add(e);
          return e ? rect(e) : undefined;
        };
        const importe = busca(l.importe);
        const precio = busca(l.precio);
        const cantidad = busca(l.cantidad);
        // Solo los trozos que son nombre: ni envases sueltos («1 COLIS») ni lotes.
        const nombreR = cajasNombre.filter((c) => (limpiarNombre(c.text).match(/[a-zñ]/gi)?.length ?? 0) >= 3 && !NO_NOMBRE.test(c.text) && !/^\s*\d+\s+[a-z]{1,6}\s*$/i.test(c.text)).map(rect);
        return { ...l, pos: { nombre: nombreR.length ? nombreR : undefined, cantidad, precio, importe } };
      };
      let n = p.nums.map((x) => x.n);
      // «S/CARGO», «SIN CARGO»: va gratis (la cifra que haya es la cantidad o el peso).
      if (/s\/\s?cargo|sin\s+cargo|gratis|regalo/i.test(crudo)) {
        r.lineas.push(posDe({ texto: nombre, cantidad: n[0] ?? null, precio: 0, importe: 0, estado: "ok" }));
        return;
      }
      // Las cantidades enteras sueltas: las de la fila y las que se queden en el nombre.
      const enteros = [...p.enteros, ...enterosDe(crudo)];
      const cuadrada = resolverLinea(nombre, n, enteros);
      // Solo el importe y una cantidad entera en la fila («2 … 178,00», el
      // precio no se leyó): el precio sale de dividir, para revisar.
      if (!cuadrada && n.length === 1 && enteros.length) n = [enteros.at(-1)!, n[0]!];
      const linea = cuadrada ?? lineaDeNumeros(nombre, n);
      // Una fila de números sin nombre solo cuenta si cuadra.
      if ((nombre && n.length >= 1) || (linea.estado === "ok" && linea.cantidad != null)) r.lineas.push(posDe(linea));
    });
  }

  // Cada dato de la línea sale de su columna, la misma en todas las filas.
  r.lineas = alinearColumnas(r.lineas, cajas);

  // 5) Total: con IVA desglosado, base + cuotas si ese número aparece; si no,
  // el que acompañe a «total» / «a pagar»; si no, el mayor tras la tabla que
  // quede entre la suma de las líneas y la suma + 21 %.
  const numsTras = filas.filter((f) => f.cy >= (productos.at(-1)?.cy ?? -Infinity)).flatMap((f) => decimales(textoFila(f)));
  if (r.iva.length) {
    const conIva = redondear(r.iva.reduce((t, i) => t + i.base + i.cuota, 0));
    // El total tal como viene en el papel (Ipardis: base + IVA da 36,41 y el
    // documento dice 36,42 por cómo redondea cada línea).
    const visto = [...numsTras, ...texto.flatMap((l) => decimales(l))].filter((n) => Math.abs(n - conIva) <= 0.02);
    if (visto.length) r.total = visto.find((n) => n !== conIva) ?? conIva;
  }
  if (r.total == null) {
    for (const l of texto) {
      if (/sub\s*total|total\s+(bruto|base|art[ií]culos|uds|unidades)/i.test(l)) continue;
      const m = l.match(new RegExp(String.raw`(total(?:\s+(?:factura|a\s+pagar|eur|€))?|l[ií]quido|a\s+pagar|importe\s+total)[^\d-]{0,30}(${NUM})`, "i"));
      if (m?.[2]) r.total = aNumero(m[2]);
    }
  }
  // La casilla «TOTAL» con el importe debajo o al lado («TOTAL» / «89,64», «TOTAL (€)» / «80,50»).
  r.total ??= valorDeEtiqueta(cajas, /^(tot(al)?\.?\s*(albar[aá]n|factura|documento|a\s+pagar|ttc|\(?[€c]\)?)?|importe\s+total|total\s+a\s+pagar)\s*:?$/i, (t) => {
    const n = decimales(t.replace(/€|eur/gi, ""));
    return n.length === 1 && n[0]! > 0 ? n[0]! : null;
  });
  const suma = sumaLineas(r.lineas);
  if (r.total == null && suma > 0) {
    const posibles = numsTras.filter((n) => n >= suma - 0.05 && n <= suma * 1.22 + 0.05);
    r.total = posibles.length ? Math.max(...posibles) : null;
  }
  // Sin total ni IVA (Lavandería Condor solo pone el importe de cada línea): la suma de las líneas.
  if (r.total == null && suma > 0 && !r.iva.length) r.total = suma;
  if (r.total != null) r.iva = completarIva(texto, r.iva, r.total);

  // Lo que va fuera de las líneas (descuento pronto pago, servicio, punto
  // verde, portes…): si explica justo la diferencia con la base, una línea más.
  if (r.iva.length && r.lineas.length) {
    const base = redondear(r.iva.reduce((t, i) => t + i.base, 0));
    r.lineas.push(...ajustesDelPie(cajas, redondear(base - sumaLineas(r.lineas))));
  }

  // El nº repetido más abajo («LISTADO ASUNTOS PENDIENTES» / «NOTA» de Iparcoffee):
  // si difiere en una cifra del de la cabecera, vale el de la tabla, que se lee mejor.
  const repetido = valorDeEtiqueta(cajas, /^nota\s*:?$/i, (t) => (/^\d{8,}$/.test(t.trim()) ? t.trim() : null));
  if (repetido && (!r.numero || (r.numero.length === repetido.length && [...r.numero].filter((c, i) => c !== repetido[i]).length === 1))) r.numero = repetido;

  r.categoria ??= adivinarCategoria(r.proveedor ?? "") ?? adivinarCategoria(r.lineas.map((l) => l.texto).join(" "));
  return r;
}

// Aprender de lo ya guardado -----------------------------------------------------------------

/** Un producto que ya se ha apuntado de un proveedor, con el nombre corregido. */
export interface ProductoConocido {
  texto: string;
  precio: number | null;
  /** Fecha del último gasto en que se apuntó (YYYY-MM-DD). */
  fecha?: string;
}

// Palabras que no distinguen un producto de otro: envases, medidas y relleno
// («TOMATE FRITO LATA 3K JJJ» y «MAIZ DULCE LATA 3K JJJ» no se parecen en nada).
const RELLENO = new Set(["lata", "latas", "bolsa", "caja", "cubo", "bote", "tarro", "pack", "botella", "pet", "brick", "barril", "de", "del", "la", "el", "los", "las", "con", "sin", "y", "en", "kg", "gr", "grs", "jjj", "jj", "cl", "ud", "uds", "un"]);
const palabrasDe = (t: string) =>
  new Set(
    normalizarGasto(t)
      .replace(/[^a-z0-9ñ ]/g, " ")
      .split(" ")
      .filter((p) => p.length >= 2 && !/\d/.test(p) && !RELLENO.has(p)),
  );

/** Parecido entre dos nombres (0 a 1): palabras en común, con una letra de margen en las largas. */
export function parecidoNombres(a: string, b: string): number {
  const [pa, pb] = [palabrasDe(a), palabrasDe(b)];
  if (!pa.size || !pb.size) return 0;
  let comunes = 0;
  for (const x of pa) if ([...pb].some((y) => x === y || (x.length >= 5 && y.length >= 5 && distancia(x, y) <= 1))) comunes++;
  return comunes / Math.max(pa.size, pb.size);
}

/**
 * Pone el nombre bueno a las líneas con lo ya guardado del proveedor: el
 * producto que más se le parece y, si el nombre salió ilegible, el único que
 * tiene ese mismo precio. Los números de la línea no se tocan.
 */
export function completarLineas(lineas: LineaLeida[], conocidos: ProductoConocido[]): LineaLeida[] {
  if (!conocidos.length) return lineas;
  return lineas.map((l) => {
    let mejor: ProductoConocido | null = null;
    let parecido = 0;
    for (const k of conocidos) {
      const p = parecidoNombres(l.texto, k.texto);
      if (p > parecido) [mejor, parecido] = [k, p];
    }
    if (mejor && parecido >= 0.5) return { ...l, texto: mejor.texto };
    // Por el precio, si solo un producto conocido lo tiene (y el nombre leído no se parece a nada).
    if (l.precio != null && l.precio > 0) {
      const mismoPrecio = conocidos.filter((k) => k.precio != null && Math.abs(k.precio - l.precio!) <= Math.max(0.005, l.precio! * 0.002));
      const nombres = new Set(mismoPrecio.map((k) => normalizarGasto(k.texto)));
      if (nombres.size === 1 && parecido < 0.5) return { ...l, texto: mismoPrecio[0]!.texto };
    }
    return l;
  });
}

export interface GastoAnterior {
  proveedor: string;
  cif: string | null;
  numero: string | null;
  categoria: string;
}

/** La serie de un nº de documento: «GA26/» de «GA26/10989», «ALB26-» de «ALB26-4359», «26-00/» de «26-00/12754». */
export function serieNumero(numero: string | null | undefined): string | null {
  const n = (numero ?? "").toUpperCase().replace(/\s+/g, "");
  const m = n.match(/^(.*[-/])\d{3,}$/);
  if (!m) return null;
  const serie = m[1]!;
  return /[A-Z]{2}/.test(serie) || serie.replace(/[^A-Z0-9]/g, "").length >= 3 ? serie : null;
}

/**
 * Completa lo leído con los gastos ya guardados (lo que se corrigió a mano):
 * - si el nº es de una serie que solo usa un proveedor («ALB26-…»), es ese
 *   proveedor, aunque su nombre y su CIF no se hayan podido leer;
 * - si al nº le falta la serie de ese proveedor («2/10989» y siempre ha sido
 *   «GA26/…»), se la pone.
 */
export function completarConHistorial(r: GastoLeido, anteriores: GastoAnterior[]): GastoLeido {
  if (!anteriores.length) return r;
  const out = { ...r };
  const serie = serieNumero(out.numero);
  if (serie && !out.proveedorId && !out.cif) {
    const deLaSerie = [...new Map(anteriores.filter((a) => serieNumero(a.numero) === serie).map((a) => [normalizarGasto(a.proveedor), a])).values()];
    if (deLaSerie.length === 1) {
      const a = deLaSerie[0]!;
      Object.assign(out, { proveedor: a.proveedor, cif: a.cif, categoria: (a.categoria as CategoriaGasto) ?? out.categoria });
    }
  }
  const mismo = anteriores.filter((a) => (out.cif && a.cif === out.cif) || (out.proveedor && normalizarGasto(a.proveedor) === normalizarGasto(out.proveedor)));
  const series = [...new Set(mismo.map((a) => serieNumero(a.numero)).filter(Boolean))];
  const suya = series.length === 1 ? series[0] : null;
  const cola = out.numero?.toUpperCase().replace(/\s+/g, "").match(/(\d{3,})$/)?.[1];
  // Solo si lo leído no trae serie propia (un proveedor puede tener varias: «APAS/…» y «APAN/…»).
  if (suya && cola && serieNumero(out.numero) === null) out.numero = `${suya}${cola}`;
  return out;
}

/**
 * Las columnas de la tabla, iguales en todas las líneas: la cantidad, el precio
 * y el importe se toman de la columna en la que ese dato aparece en más líneas
 * (en Ipardis la cantidad es «Cant. Fra.», aunque el «Peso» coincida en varias
 * filas), y en cada línea se marca el trozo de esa columna con su valor.
 */
export function alinearColumnas(lineas: LineaLeida[], cajas: OcrCaja[]): LineaLeida[] {
  if (lineas.filter((l) => l.pos).length < 2) return lineas;
  // Los números sueltos: un trozo del OCR puede juntar varios («1 22,83»); cada
  // uno ocupa su parte del trozo, según dónde cae en el texto.
  type Pieza = { valor: number; x: number; y: number; w: number; h: number; cx: number; cy: number };
  const piezas: Pieza[] = [];
  for (const c of cajas) {
    const largo = c.text.length || 1;
    for (const m of c.text.matchAll(/\S+/g)) {
      const v = m[0].match(/^-?\d{1,6}(?:[.,'’]\d{1,4})?/);
      if (!v) continue;
      const valor = aNumero(v[0]);
      if (valor == null) continue;
      const x = c.x + (c.width * m.index!) / largo;
      const w = (c.width * m[0].length) / largo;
      piezas.push({ valor, x, y: c.y, w, h: c.height, cx: x + w / 2, cy: c.y + c.height / 2 });
    }
  }
  if (!piezas.length) return lineas;
  const anchoTipico = piezas.map((p) => p.w).sort((a, b) => a - b)[Math.floor(piezas.length / 2)]!;
  // Lo que se aparta de su columna un número de la misma columna (alineados a
  // la derecha o centrados, los centros bailan medio número como mucho).
  const tolerancia = Math.max(12, anchoTipico * 0.6);
  const igual = (a: number, b: number | null) => b != null && Math.abs(a - b) < Math.max(0.006, Math.abs(b) * 0.001);

  // La franja de cada línea: la altura de sus trozos ya situados.
  const franja = (l: LineaLeida) => {
    const rs = [l.pos?.importe, l.pos?.precio, l.pos?.cantidad, ...(l.pos?.nombre ?? [])].filter((r): r is Rect => !!r);
    if (!rs.length) return null;
    return { cy: rs.reduce((s, r) => s + r[1] + r[3] / 2, 0) / rs.length, h: Math.max(...rs.map((r) => r[3])) };
  };
  const franjas = lineas.map(franja);
  // Lo que puede ocupar cada línea: su franja o, si no se situó, el hueco entre
  // la línea de arriba y la de abajo.
  const altoFila = franjas.filter((f) => f).map((f) => f!.h).sort((a, b) => a - b)[0] ?? 20;
  const hueco = (i: number): [number, number] | null => {
    const f = franjas[i];
    if (f) return [f.cy - Math.max(f.h, altoFila) * 0.75, f.cy + Math.max(f.h, altoFila) * 0.75];
    let arriba: number | null = null;
    for (let k = i - 1; k >= 0 && arriba == null; k--) if (franjas[k]) arriba = franjas[k]!.cy;
    let abajo: number | null = null;
    for (let k = i + 1; k < lineas.length && abajo == null; k++) if (franjas[k]) abajo = franjas[k]!.cy;
    if (arriba == null && abajo == null) return null;
    return [arriba != null ? arriba + altoFila * 0.5 : abajo! - altoFila * 4, abajo != null ? abajo - altoFila * 0.5 : arriba! + altoFila * 4];
  };
  const huecos = lineas.map((_, i) => hueco(i));
  const enFila = (i: number) => {
    const r = huecos[i];
    return r ? piezas.filter((p) => p.cy >= r[0] && p.cy <= r[1]) : [];
  };
  const filas = lineas.map((_, i) => enFila(i));
  const situadas = lineas.map((l, i) => (franjas[i] ? i : -1)).filter((i) => i >= 0);

  type Columna = (y: number) => number;
  const usadas: Columna[] = [];
  const libre = (p: Pieza) => usadas.every((col) => Math.abs(p.cx - col(p.cy)) >= tolerancia);
  const salida = lineas.map((l) => ({ ...l, pos: l.pos ? { ...l.pos } : undefined }));
  const rect = (p: Pieza): Rect => [Math.round(p.x), Math.round(p.y), Math.round(p.w), Math.round(p.h)];
  // Cada dato, su propia columna: primero el importe (la de más a la derecha si
  // empata, p. ej. con el precio cuando la cantidad es 1), luego precio y cantidad.
  for (const campo of ["importe", "precio", "cantidad"] as const) {
    // Los números de cada línea ya situada con su valor, fuera de las columnas tomadas.
    const opciones = situadas.map((i) => filas[i]!.filter((p) => libre(p) && igual(p.valor, lineas[i]![campo])));
    // La columna: la que más líneas cruzan con su valor.
    let ancla: Pieza | null = null;
    let apoyo: Pieza[] = [];
    for (const c of opciones.flat()) {
      const suyos = opciones
        .map((o) => o.filter((p) => Math.abs(p.cx - c.cx) < tolerancia).sort((a, b) => Math.abs(a.cx - c.cx) - Math.abs(b.cx - c.cx))[0])
        .filter((p): p is Pieza => !!p);
      if (suyos.length > apoyo.length || (suyos.length === apoyo.length && campo === "importe" && ancla && c.cx > ancla.cx)) [ancla, apoyo] = [c, suyos];
    }
    if (!ancla || apoyo.length < 2) continue;
    // Recta de la columna (la foto puede estar torcida): x según la altura.
    const n = apoyo.length;
    const my = apoyo.reduce((s, p) => s + p.cy, 0) / n;
    const mx = apoyo.reduce((s, p) => s + p.cx, 0) / n;
    const syy = apoyo.reduce((s, p) => s + (p.cy - my) ** 2, 0);
    const pendiente = n >= 3 && syy > 0 ? Math.max(-0.1, Math.min(0.1, apoyo.reduce((s, p) => s + (p.cy - my) * (p.cx - mx), 0) / syy)) : 0;
    const columna: Columna = (y) => mx + pendiente * (y - my);
    usadas.push(columna);
    salida.forEach((l, i) => {
      const valor = lineas[i]![campo];
      if (valor == null) return;
      const p = filas[i]!
        .filter((k) => igual(k.valor, valor) && Math.abs(k.cx - columna(k.cy)) < tolerancia)
        .sort((a, b) => Math.abs(a.cx - columna(a.cy)) - Math.abs(b.cx - columna(b.cy)))[0];
      if (p) l.pos = { ...(l.pos ?? {}), [campo]: rect(p) };
      // Si en su columna no está ese valor, no se marca en otra columna cualquiera.
      else if (l.pos?.[campo]) {
        const [x, y, w, h] = l.pos[campo]!;
        if (Math.abs(x + w / 2 - columna(y + h / 2)) >= tolerancia) delete l.pos[campo];
      }
    });
  }
  // Con las columnas ya sabidas, una línea que no se encontró en ellas no se
  // busca por toda la hoja (saldría en una columna que no es la suya).
  if (usadas.length) for (const l of salida) l.pos ??= {};
  // El concepto no salta columnas de números: lo que queda al otro lado de una
  // (la unidad, «KG», «UNI», «BARQ»…) no es el concepto. Vale también cuando la
  // cantidad va antes del concepto (Condor).
  if (usadas.length)
    for (const l of salida) {
      if (!l.pos?.nombre?.length) continue;
      const centro = (r: Rect) => r[0] + r[2] / 2;
      const principal = [...l.pos.nombre].sort((a, b) => b[2] - a[2])[0]!;
      const nombre = l.pos.nombre.filter((r) => {
        const y = r[1] + r[3] / 2;
        const [a, b] = [centro(principal), centro(r)].sort((m, n) => m - n) as [number, number];
        return !usadas.some((col) => col(y) > a && col(y) < b);
      });
      l.pos = { ...l.pos, nombre };
      if (!nombre.length) delete l.pos.nombre;
    }
  return salida;
}

// Cargos y descuentos que van fuera de las líneas, con el nombre con que se apuntan.
const AJUSTES: [RegExp, string, 1 | -1][] = [
  [/\b(descuento|dto\.?\s*p\.?\s*pago|pronto\s+pago)\b/i, "Descuento", -1],
  [/\bbonifica/i, "Bonificación", -1],
  [/\bservi(cio)?\b/i, "Servicio", 1],
  [/\bpunto\s+verde\b/i, "Punto verde", 1],
  [/\b(portes|transporte)\b/i, "Portes", 1],
  [/\benvases?\b/i, "Envases", 1],
  [/\becotasa\b/i, "Ecotasa", 1],
];

/**
 * Los cargos y descuentos del pie (Emicar: «DESCUENTO % 6,00 · 11,79 €»;
 * Zubillaga: «Servicio 2,20 · Punto verde 0,09»; Lagun-On: «Servi 1,00») que
 * explican justo la diferencia entre la base y la suma de las líneas. Si no la
 * explican exacta, nada: mejor avisar de que no cuadra que inventarse algo.
 */
export function ajustesDelPie(cajas: OcrCaja[], diferencia: number): LineaLeida[] {
  if (Math.abs(diferencia) < 0.05) return [];
  const importe = /^\s*-?\d{1,5}[.,]\d{2}\s*(€|eur)?\s*$/i;
  const numeros = cajas.filter((c) => importe.test(c.text));
  const ocasiones: { texto: string; signo: 1 | -1; etiqueta: OcrCaja; valores: OcrCaja[] }[] = [];
  for (const c of cajas) {
    if (c.text.length > 30) continue;
    const a = AJUSTES.find(([re]) => re.test(c.text));
    if (!a) continue;
    const cy = c.y + c.height / 2;
    // El importe a su derecha en la misma fila, o debajo en su columna.
    const derecha = numeros
      .filter((n) => Math.abs(n.y + n.height / 2 - cy) < Math.max(c.height, n.height) * 0.6 && n.x > c.x + c.width * 0.5)
      .sort((p, q) => p.x - q.x)[0];
    const debajo = numeros
      .filter((n) => n.y > cy && n.y + n.height / 2 - cy < c.height * 4 && n.x + n.width / 2 > c.x - c.width * 0.5 && n.x + n.width / 2 < c.x + c.width * 1.5)
      .sort((p, q) => p.y - q.y)
      .slice(0, 2);
    const valores = [...new Set([derecha, ...debajo].filter((n): n is OcrCaja => !!n))];
    if (valores.length) ocasiones.push({ texto: a[1], signo: a[2], etiqueta: c, valores });
  }
  if (!ocasiones.length || ocasiones.length > 8) return [];
  // La combinación más corta que da justo la diferencia (cada importe, una vez).
  let mejor: { o: (typeof ocasiones)[number]; v: OcrCaja }[] | null = null;
  const probar = (i: number, elegidos: { o: (typeof ocasiones)[number]; v: OcrCaja }[], suma: number) => {
    if (elegidos.length && Math.abs(suma - diferencia) < 0.015 && (!mejor || elegidos.length < mejor.length)) mejor = [...elegidos];
    if (i >= ocasiones.length) return;
    probar(i + 1, elegidos, suma);
    const o = ocasiones[i]!;
    for (const v of o.valores) {
      if (elegidos.some((e) => e.v === v)) continue;
      probar(i + 1, [...elegidos, { o, v }], suma + o.signo * Math.abs(aNumero(v.text.replace(/€|eur/gi, "")) ?? 0));
    }
  };
  probar(0, [], 0);
  const r4 = (c: OcrCaja): Rect => [Math.round(c.x), Math.round(c.y), Math.round(c.width), Math.round(c.height)];
  return (mejor ?? ([] as { o: (typeof ocasiones)[number]; v: OcrCaja }[])).map(({ o, v }) => ({
    texto: o.texto,
    cantidad: null,
    precio: null,
    importe: redondear(o.signo * Math.abs(aNumero(v.text.replace(/€|eur/gi, "")) ?? 0)),
    estado: "ok" as const,
    pos: { nombre: [r4(o.etiqueta)], importe: r4(v) },
  }));
}

export function sumaLineas(lineas: { importe: number | null }[]): number {
  return redondear(lineas.reduce((t, l) => t + (l.importe ?? 0), 0));
}
