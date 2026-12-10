"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { Etiqueta, FotoMarcada } from "@/components/admin/GastoMarcado";
import { Modal } from "@/components/admin/Modal";
import { Aviso, Campo, Cifra, aEuros, botonPeligro, botonPrimario, botonSecundario, card, input } from "@/components/admin/ui";
import { Icon } from "@/components/ui/Icon";
import { borrarGasto, contextoProveedor, documentosEntre, editarProveedorGasto, guardarGasto, marcasDeGasto, subirDocumentoGasto, verDocumentoGasto } from "@/lib/admin/gastos-actions";
import { descargarCsv } from "@/lib/export-csv";
import { formatCentimos } from "@/lib/format";
import type { DocumentoLeido, EstadoLectura } from "@/lib/gastos/documento";
import { calcularMarcas, type MarcasGasto, type TipoMarca } from "@/lib/gastos/marcas";
import { conciliar, juntaAlbaranes, periodoPorDefecto, queCuentan, type DocGasto } from "@/lib/gastos/conciliar";
import { agruparPaginas } from "@/lib/gastos/lote";
import { noCuadra } from "@/lib/gastos/control";
import { cambioDePrecio, type CambioPrecio } from "@/lib/gastos/precios";
import {
  completarConHistorial,
  completarLineas,
  leerGasto,
  sumaLineas,
  type CategoriaGasto,
  type GastoAnterior,
  type GastoLeido,
  type ProductoConocido,
  type ProveedorMemoria,
  type TipoGasto,
} from "@/lib/gastos/ocr";
import { supabaseNavegador } from "@/lib/supabase/browser";
import type { ResultadoAccion } from "@/lib/pedidos/types";

export interface Gasto {
  id: string;
  fecha: string;
  tipo: TipoGasto;
  proveedor_id: string | null;
  proveedor: string;
  cif: string | null;
  numero: string | null;
  categoria: CategoriaGasto;
  base_centimos: number | null;
  iva_centimos: number | null;
  total_centimos: number;
  iva: { tipo: number; base_centimos: number; cuota_centimos: number }[];
  lineas: { texto: string; cantidad: number | null; precio_centimos: number | null; importe_centimos: number | null }[];
  metodo_pago: "efectivo" | "tarjeta" | "transferencia" | "domiciliacion" | null;
  notas: string | null;
  documento_path: string | null;
  /** Factura de fin de mes: el periodo de albaranes que junta (no se suma al gasto). */
  agrupa_desde?: string | null;
  agrupa_hasta?: string | null;
}

export interface ProveedorGasto extends ProveedorMemoria {
  veces: number;
}

export const CATEGORIAS: Record<CategoriaGasto, string> = {
  comida: "Comida",
  bebida: "Bebida",
  limpieza: "Limpieza",
  suministros: "Luz, agua y teléfono",
  alquiler: "Alquiler",
  personal: "Personal",
  servicios: "Servicios y gestoría",
  mantenimiento: "Mantenimiento",
  impuestos: "Impuestos y tasas",
  otros: "Otros",
};
export const TIPOS: Record<TipoGasto, string> = { albaran: "Albarán", factura: "Factura", ticket: "Ticket", otro: "Otro" };
export const PAGOS = { efectivo: "Efectivo", tarjeta: "Tarjeta", transferencia: "Transferencia", domiciliacion: "Domiciliación" } as const;
export const ESTADOS: Record<EstadoLectura, string> = {
  preparando: "Preparando el documento…",
  "cargando-lector": "Descargando el lector (solo la primera vez, unos 27 MB)…",
  leyendo: "Leyendo el documento…",
};

/** Euros (texto, admite signo para abonos) → céntimos. */
function centimos(texto: string): number | null {
  const limpio = texto.replace(/\s|€/g, "").replace(",", ".");
  if (!limpio || limpio === "-") return null;
  const n = Number(limpio);
  return Number.isFinite(n) ? Math.round(n * 100) : null;
}
const euros = (n: number | null | undefined) => (n == null ? "" : String(Math.round(n * 100) / 100).replace(".", ","));
const eurosC = (c: number | null | undefined) => (c == null ? "" : c < 0 ? `-${aEuros(-c)}` : aEuros(c));
const hoy = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Madrid" }).format(new Date());
const nombreDeMes = (fecha: string) =>
  new Intl.DateTimeFormat("es-ES", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(Number(fecha.slice(0, 4)), Number(fecha.slice(5, 7)) - 1, 1)));

export interface Borrador {
  id?: string;
  fecha: string;
  tipo: TipoGasto;
  proveedor: string;
  cif: string;
  numero: string;
  categoria: CategoriaGasto;
  total: string;
  iva: { tipo: string; base: string; cuota: string }[];
  lineas: { texto: string; cantidad: string; precio: string; importe: string }[];
  metodo_pago: Gasto["metodo_pago"] | "";
  notas: string;
  documento_path: string | null;
  /** Factura de fin de mes: los albaranes que junta. */
  agrupa: { desde: string; hasta: string } | null;
  // Solo al escanear:
  jpeg?: Blob;
  leido?: GastoLeido;
  marcas?: MarcasGasto;
  ms?: number;
  /** Para la cola de varias fotos: identifica el borrador y cuántas páginas junta. */
  clave?: string;
  paginas?: number;
}

export const vacio = (): Borrador => ({
  fecha: hoy(),
  tipo: "factura",
  proveedor: "",
  cif: "",
  numero: "",
  categoria: "otros",
  total: "",
  iva: [],
  lineas: [],
  metodo_pago: "",
  notas: "",
  documento_path: null,
  agrupa: null,
});

export const deGasto = (g: Gasto): Borrador => ({
  id: g.id,
  fecha: g.fecha,
  tipo: g.tipo,
  proveedor: g.proveedor,
  cif: g.cif ?? "",
  numero: g.numero ?? "",
  categoria: g.categoria,
  total: eurosC(g.total_centimos),
  iva: g.iva.map((i) => ({ tipo: String(i.tipo), base: eurosC(i.base_centimos), cuota: eurosC(i.cuota_centimos) })),
  lineas: g.lineas.map((l) => ({ texto: l.texto, cantidad: l.cantidad == null ? "" : String(l.cantidad).replace(".", ","), precio: eurosC(l.precio_centimos), importe: eurosC(l.importe_centimos) })),
  metodo_pago: g.metodo_pago ?? "",
  notas: g.notas ?? "",
  documento_path: g.documento_path,
  agrupa: g.agrupa_desde && g.agrupa_hasta ? { desde: g.agrupa_desde, hasta: g.agrupa_hasta } : null,
});

/** Los colores de la foto; si algo falla al situarlos, el documento se lee igual, sin colores. */
function marcasSeguras(doc: DocumentoLeido, r: GastoLeido): MarcasGasto | undefined {
  try {
    return calcularMarcas(doc.cajas, r, doc.ancho, doc.alto);
  } catch (e) {
    console.warn("[gastos] marcas", e);
    return undefined;
  }
}

/** Importes siempre con dos decimales («203,10», no «203,1»). */
const euros2 = (n: number | null | undefined) => (n == null ? "" : n.toFixed(2).replace(".", ","));

/** Lo leído → formulario. `lineas`: las mismas con los nombres ya aprendidos del proveedor (las marcas van con las leídas). */
export const deLectura = (r: GastoLeido, doc: DocumentoLeido, lineas: GastoLeido["lineas"] = r.lineas): Borrador => ({
  ...vacio(),
  fecha: r.fecha ?? hoy(),
  tipo: r.tipo,
  proveedor: r.proveedor ?? "",
  cif: r.cif ?? "",
  numero: r.numero ?? "",
  categoria: r.categoria ?? "otros",
  total: euros2(r.total ?? (r.lineas.length ? sumaLineas(r.lineas) : null)),
  iva: r.iva.map((i) => ({ tipo: String(i.tipo), base: euros2(i.base), cuota: euros2(i.cuota) })),
  lineas: lineas.map((l) => ({ texto: l.texto, cantidad: l.cantidad == null ? "" : String(l.cantidad).replace(".", ","), precio: euros(l.precio), importe: euros2(l.importe) })),
  metodo_pago: r.tipo === "ticket" ? "tarjeta" : "",
  jpeg: doc.jpeg,
  leido: r,
  marcas: marcasSeguras(doc, r),
  ms: doc.ms,
});

/**
 * Leer una o varias fotos a la vez. Cada albarán va por su cuenta; las páginas
 * seguidas de un mismo documento se juntan en uno (con todas sus páginas en la
 * foto). Lo que ya está apuntado se descarta avisando, y los conceptos se
 * completan con lo ya guardado de ese proveedor. Deja una cola para revisar.
 */
export function useEscaneo({ proveedores, propios, anteriores }: { proveedores: ProveedorGasto[]; propios: { nombres: string[]; cif: string | null }; anteriores: GastoAnterior[] }) {
  const [estado, setEstado] = useState<string | null>(null);
  const [cola, setCola] = useState<Borrador[]>([]);
  const [aviso, setAviso] = useState<{ tono: "ok" | "error" | "info"; texto: string } | null>(null);

  const escanear = async (lista: FileList | File[] | null | undefined) => {
    const files = [...(lista ?? [])];
    if (!files.length) return;
    setAviso(null);
    setEstado(ESTADOS.preparando);
    try {
      const { leerDocumento, unirDocumentos } = await import("@/lib/gastos/documento");
      const docs: DocumentoLeido[] = [];
      const fallos: string[] = [];
      for (const [i, f] of files.entries()) {
        const delante = files.length > 1 ? `Foto ${i + 1} de ${files.length}: ` : "";
        try {
          docs.push(await leerDocumento(f, (e) => setEstado(delante ? delante + ESTADOS[e].charAt(0).toLowerCase() + ESTADOS[e].slice(1) : ESTADOS[e])));
        } catch (e) {
          fallos.push(`${f.name} (${e instanceof Error ? e.message : "no se pudo leer"})`);
        }
      }
      const leer = (d: DocumentoLeido) => completarConHistorial(leerGasto(d.cajas, { memoria: proveedores, propios }), anteriores);
      const grupos = agruparPaginas(docs.map(leer));
      const nuevos: Borrador[] = [];
      const repetidos: string[] = [];
      for (const g of grupos) {
        const doc = await unirDocumentos(g.map((k) => docs[k]!));
        const r = leer(doc);
        setEstado(`Comprobando ${r.proveedor ?? "el documento"}…`);
        const ctx = await contextoProveedor({ proveedor: r.proveedor, cif: r.cif, numero: r.numero }).catch(() => null);
        if (ctx?.duplicado) {
          const d = ctx.duplicado;
          repetidos.push(`${d.proveedor} nº ${d.numero} (${d.fecha.slice(8, 10)}/${d.fecha.slice(5, 7)})`);
          continue;
        }
        nuevos.push({ ...deLectura(r, doc, completarLineas(r.lineas, ctx?.productos ?? [])), clave: crypto.randomUUID(), paginas: g.length });
      }
      const partes = [
        repetidos.length ? `Ya estaban apuntados y se han descartado: ${repetidos.join(", ")}.` : "",
        grupos.some((g) => g.length > 1) ? `Se han juntado las páginas de un mismo documento (${grupos.filter((g) => g.length > 1).map((g) => `${g.length} páginas`).join(", ")}).` : "",
        fallos.length ? `No se han podido leer: ${fallos.join(", ")}.` : "",
      ].filter(Boolean);
      if (partes.length) setAviso({ tono: fallos.length ? "error" : "info", texto: partes.join(" ") });
      setCola((c) => [...c, ...nuevos]);
    } catch (e) {
      setAviso({ tono: "error", texto: e instanceof Error ? `No se ha podido leer: ${e.message}` : "No se ha podido leer el documento." });
    } finally {
      setEstado(null);
    }
  };

  return { estado, cola, aviso, setAviso, escanear, siguiente: () => setCola((c) => c.slice(1)) };
}

export function GastosPanel({
  mes,
  gastos,
  proveedores,
  propios,
}: {
  mes: string; // YYYY-MM
  gastos: Gasto[];
  proveedores: ProveedorGasto[];
  propios: { nombres: string[]; cif: string | null };
}) {
  const router = useRouter();
  const [vista, setVista] = useState<"gastos" | "proveedores">("gastos");
  const [editando, setEditando] = useState<Borrador | null>(null);
  const escaneo = useEscaneo({ proveedores, propios, anteriores: gastos });
  const { aviso, setAviso } = escaneo;
  const leyendo = escaneo.estado;
  const [filtro, setFiltro] = useState<CategoriaGasto | "">("");
  const fotoRef = useRef<HTMLInputElement>(null);
  const archivoRef = useRef<HTMLInputElement>(null);

  // Las facturas de fin de mes no suman: ya cuentan sus albaranes.
  const cuentan = queCuentan(gastos);
  const total = cuentan.reduce((t, g) => t + g.total_centimos, 0);
  const iva = cuentan.reduce((t, g) => t + (g.iva_centimos ?? 0), 0);
  const porCategoria = useMemo(() => {
    const m = new Map<CategoriaGasto, number>();
    for (const g of queCuentan(gastos)) m.set(g.categoria, (m.get(g.categoria) ?? 0) + g.total_centimos);
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [gastos]);
  const lista = filtro ? gastos.filter((g) => g.categoria === filtro) : gastos;

  const [anio, numMes] = mes.split("-").map(Number) as [number, number];
  const nombreMes = nombreDeMes(mes);
  const irMes = (delta: number) => {
    const d = new Date(Date.UTC(anio, numMes - 1 + delta, 1));
    router.push(`/admin/contabilidad?vista=gastos&mes=${d.toISOString().slice(0, 7)}`);
  };

  const escanear = (files: FileList | null) => {
    void escaneo.escanear(files ? [...files] : []);
    if (fotoRef.current) fotoRef.current.value = "";
    if (archivoRef.current) archivoRef.current.value = "";
  };

  const exportar = () =>
    descargarCsv(
      `gastos-${mes}.csv`,
      gastos.map((g) => ({
        Fecha: g.fecha,
        Tipo: TIPOS[g.tipo],
        Proveedor: g.proveedor,
        CIF: g.cif,
        Número: g.numero,
        Categoría: CATEGORIAS[g.categoria],
        Base: g.base_centimos == null ? null : g.base_centimos / 100,
        IVA: g.iva_centimos == null ? null : g.iva_centimos / 100,
        Total: g.total_centimos / 100,
        "Forma de pago": g.metodo_pago ? PAGOS[g.metodo_pago] : null,
        "Junta albaranes": g.agrupa_desde ? `Del ${g.agrupa_desde} al ${g.agrupa_hasta} (no suma)` : null,
        Notas: g.notas,
      })),
    );

  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-center gap-2">
        <div className={`${card} flex items-center gap-1 p-1`}>
          <button type="button" onClick={() => irMes(-1)} className="grid h-10 w-10 place-items-center rounded-lg hover:bg-arena dark:hover:bg-noche-3">
            <Icon name="chevronLeft" className="h-4 w-4" />
            <span className="sr-only">Mes anterior</span>
          </button>
          <span className="min-w-36 text-center font-semibold first-letter:uppercase">{nombreMes}</span>
          <button type="button" onClick={() => irMes(1)} className="grid h-10 w-10 place-items-center rounded-lg hover:bg-arena dark:hover:bg-noche-3">
            <Icon name="chevronRight" className="h-4 w-4" />
            <span className="sr-only">Mes siguiente</span>
          </button>
        </div>
        <div className="ml-auto flex flex-wrap gap-2">
          <input ref={fotoRef} type="file" accept="image/*" capture="environment" hidden onChange={(e) => escanear(e.target.files)} />
          <input ref={archivoRef} type="file" accept="image/*,application/pdf" multiple hidden onChange={(e) => escanear(e.target.files)} />
          <button type="button" disabled={!!leyendo} onClick={() => fotoRef.current?.click()} className={botonPrimario}>
            <Icon name="receipt" className="h-4 w-4" />
            Hacer foto
          </button>
          <button type="button" disabled={!!leyendo} onClick={() => archivoRef.current?.click()} className={botonSecundario}>
            <Icon name="download" className="h-4 w-4 rotate-180" />
            Subir fotos o PDF
          </button>
          <button type="button" onClick={() => setEditando(vacio())} className={botonSecundario}>
            <Icon name="plus" className="h-4 w-4" />A mano
          </button>
          <button type="button" disabled={!gastos.length} onClick={exportar} className={botonSecundario}>
            <Icon name="download" className="h-4 w-4" />
            CSV
          </button>
        </div>
      </div>

      {leyendo ? (
        <p role="status" className={`${card} flex items-center gap-3 p-4 text-sm font-semibold`}>
          <span className="h-4 w-4 animate-spin rounded-full border-2 border-marino border-t-transparent dark:border-neon dark:border-t-transparent" />
          {leyendo}
        </p>
      ) : null}
      {aviso ? <Aviso tono={aviso.tono}>{aviso.texto}</Aviso> : null}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4">
        <Cifra label="Gastos del mes" valor={formatCentimos(total)} icon="receipt" />
        <Cifra label="IVA soportado" valor={formatCentimos(iva)} icon="tag" />
        <Cifra label="Documentos" valor={gastos.length} icon="grid" />
      </div>

      {porCategoria.length ? (
        <section aria-label="Por categoría" className={`${card} p-5`}>
          <ul className="grid gap-2">
            {porCategoria.map(([c, v]) => (
              <li key={c}>
                <button type="button" onClick={() => setFiltro(filtro === c ? "" : c)} className={`grid w-full gap-1 rounded-lg p-1 text-left text-sm ${filtro === c ? "bg-arena dark:bg-noche-3" : ""}`}>
                  <span className="flex justify-between gap-2">
                    <span className="font-semibold">{CATEGORIAS[c]}</span>
                    <span className="tabular-nums">{formatCentimos(v)}</span>
                  </span>
                  <span className="h-2 overflow-hidden rounded-full bg-carbon/[0.06] dark:bg-crema/10">
                    <span className="block h-full rounded-full bg-marino dark:bg-neon" style={{ width: `${total > 0 ? Math.max(2, (v / total) * 100) : 0}%` }} />
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <div role="tablist" className="flex gap-2">
        {(
          [
            ["gastos", `Gastos${filtro ? ` · ${CATEGORIAS[filtro]}` : ""}`],
            ["proveedores", `Proveedores aprendidos (${proveedores.length})`],
          ] as const
        ).map(([v, label]) => (
          <button key={v} type="button" role="tab" aria-selected={vista === v} onClick={() => setVista(v)} className={vista === v ? botonPrimario : botonSecundario}>
            {label}
          </button>
        ))}
      </div>

      {vista === "gastos" ? (
        <ListaGastos gastos={lista} onEditar={(g) => setEditando(deGasto(g))} />
      ) : (
        <ListaProveedores proveedores={proveedores} onCambio={() => router.refresh()} />
      )}

      {editando ?? escaneo.cola[0] ? (
        <EditorGasto
          key={editando ? (editando.id ?? "nuevo") : escaneo.cola[0]!.clave}
          inicial={(editando ?? escaneo.cola[0])!}
          paso={!editando && escaneo.cola.length > 1 ? (escaneo.cola.length === 2 ? "queda 1 más" : `quedan ${escaneo.cola.length - 1} más`) : undefined}
          proveedores={proveedores}
          onClose={() => (editando ? setEditando(null) : escaneo.siguiente())}
          onAviso={(texto) => setAviso({ tono: "error", texto })}
          onGuardado={(texto, fecha) => {
            if (editando) setEditando(null);
            else escaneo.siguiente();
            // Un gasto de otro mes (la fecha es la del documento) no saldría
            // en el que se está viendo: se va a su mes.
            if (fecha && fecha.slice(0, 7) !== mes) {
              setAviso({ tono: "ok", texto: `${texto} Está en ${nombreDeMes(fecha)}, que es la fecha del documento.` });
              router.push(`/admin/contabilidad?vista=gastos&mes=${fecha.slice(0, 7)}`);
            } else {
              setAviso({ tono: "ok", texto });
              router.refresh();
            }
          }}
        />
      ) : null}
    </div>
  );
}

function ListaGastos({ gastos, onEditar }: { gastos: Gasto[]; onEditar: (g: Gasto) => void }) {
  if (!gastos.length) {
    return (
      <p className={`${card} grid place-items-center gap-2 p-10 text-center text-sm opacity-70`}>
        <Icon name="receipt" className="h-6 w-6" />
        No hay gastos este mes. Haz una foto a un albarán, factura o ticket para empezar.
      </p>
    );
  }
  return (
    <ul className={`${card} divide-y divide-carbon/10 dark:divide-crema/10`}>
      {gastos.map((g) => (
        <li key={g.id}>
          <button type="button" onClick={() => onEditar(g)} className="flex w-full items-center gap-3 p-4 text-left hover:bg-arena/60 dark:hover:bg-noche-3">
            <span className="w-14 shrink-0 text-xs tabular-nums text-carbon-muted dark:text-crema/60">
              {g.fecha.slice(8, 10)}/{g.fecha.slice(5, 7)}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate font-semibold">{g.proveedor}</span>
              <span className="block truncate text-xs text-carbon-muted dark:text-crema/60">
                {TIPOS[g.tipo]}
                {g.numero ? ` nº ${g.numero}` : ""} · {CATEGORIAS[g.categoria]}
                {g.metodo_pago ? ` · ${PAGOS[g.metodo_pago]}` : ""}
                {juntaAlbaranes(g) ? " · junta albaranes (no suma)" : ""}
              </span>
              {noCuadra(g) ? <span className="mt-0.5 block text-xs font-semibold text-terracota">! No cuadra · {noCuadra(g)}</span> : null}
            </span>
            {g.documento_path ? <Icon name="eye" className="h-4 w-4 shrink-0 opacity-50" /> : null}
            <span className={`shrink-0 font-display text-lg tabular-nums ${g.total_centimos < 0 ? "text-oliva" : ""}`}>{formatCentimos(g.total_centimos)}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function ListaProveedores({ proveedores, onCambio }: { proveedores: ProveedorGasto[]; onCambio: () => void }) {
  const [error, setError] = useState<string | null>(null);
  const cambiar = async (id: string, p: Record<string, unknown>) => {
    setError(null);
    const r = await editarProveedorGasto(id, p);
    if (!r.ok) return setError(r.error);
    onCambio();
  };
  if (!proveedores.length) {
    return (
      <p className={`${card} p-6 text-sm opacity-70`}>
        Aún no hay proveedores. Cada gasto que guardas le enseña al lector el proveedor (por su CIF y por cómo sale escrito) y su categoría, y la
        próxima vez lo reconoce solo.
      </p>
    );
  }
  return (
    <div className="grid gap-3">
      <p className="text-sm text-carbon-muted dark:text-crema/65">
        Lo que el lector ha aprendido de tus correcciones. Si reconoce mal a un proveedor, corrige aquí su categoría u olvida cómo lo leía.
      </p>
      {error ? <Aviso>{error}</Aviso> : null}
      <ul className={`${card} divide-y divide-carbon/10 dark:divide-crema/10`}>
        {proveedores.map((p) => (
          <li key={p.id} className="flex flex-wrap items-center gap-3 p-4">
            <div className="min-w-0 flex-1">
              <p className="truncate font-semibold">{p.nombre}</p>
              <p className="text-xs text-carbon-muted dark:text-crema/60">
                {p.cif ?? "Sin CIF"} · {p.veces} {p.veces === 1 ? "documento" : "documentos"}
                {p.pistas.length ? ` · también lo reconoce como «${p.pistas.slice(-2).join("», «")}»` : ""}
              </p>
            </div>
            <select aria-label={`Categoría de ${p.nombre}`} value={p.categoria} onChange={(e) => cambiar(p.id, { categoria: e.target.value })} className={`${input} w-auto`}>
              {Object.entries(CATEGORIAS).map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
            {p.pistas.length ? (
              <button type="button" onClick={() => cambiar(p.id, { olvidar_pistas: true })} className={botonSecundario}>
                Olvidar lecturas
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => confirm(`¿Olvidar a ${p.nombre}? Sus gastos se conservan.`) && cambiar(p.id, { borrar: true })}
              className="grid h-11 w-11 place-items-center rounded-xl border border-carbon/15 text-terracota dark:border-crema/15"
            >
              <Icon name="trash" className="h-4 w-4" />
              <span className="sr-only">Olvidar proveedor</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** La promesa o un error si tarda más de `ms`. */
function conLimite<T>(p: Promise<T>, ms: number, mensaje: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = window.setTimeout(() => reject(new Error(mensaje)), ms);
    p.then(
      (v) => {
        window.clearTimeout(t);
        resolve(v);
      },
      (e) => {
        window.clearTimeout(t);
        reject(e);
      },
    );
  });
}

/**
 * Sube la foto directa del navegador a Storage (sin pasar por el servidor de la
 * web, que con fotos de varios cientos de KB era el paso lento) y, si no se
 * puede (sin sesión de Supabase, backend local), por el servidor como antes.
 */
async function subirFoto(jpeg: Blob): Promise<ResultadoAccion<string | null>> {
  const sb = supabaseNavegador();
  if (sb) {
    const ruta = `${new Date().getFullYear()}/${crypto.randomUUID()}.jpg`;
    const { error } = await sb.storage.from("laofi-gastos").upload(ruta, jpeg, { contentType: "image/jpeg", upsert: false });
    if (!error) return { ok: true, data: ruta };
    console.warn("[gastos] subida directa", error.message);
  }
  const form = new FormData();
  form.append("documento", jpeg, "documento.jpg");
  return subirDocumentoGasto(form);
}

/** Sube la foto de un gasto ya guardado y se la engancha (en segundo plano: el formulario ya se ha cerrado). */
async function subirFotoDespues(jpeg: Blob, datos: Record<string, unknown>, onAviso?: (texto: string) => void) {
  const t0 = performance.now();
  try {
    const s = await conLimite(subirFoto(jpeg), 90_000, "la foto tarda demasiado en subir");
    if (!s.ok) throw new Error(s.error);
    if (!s.data) return; // Sin almacén de fotos (backend local).
    const r = await conLimite(guardarGasto({ ...datos, documento_path: s.data }), 30_000, "no se ha podido enganchar la foto al gasto");
    if (!r.ok) throw new Error(r.error);
    console.info(`[gastos] foto subida en ${Math.round(performance.now() - t0)} ms`);
  } catch (e) {
    console.warn("[gastos] foto", e);
    onAviso?.(`El gasto ${String(datos.proveedor ?? "")} ${datos.numero ? `nº ${String(datos.numero)} ` : ""}se ha guardado, pero sin su foto (${e instanceof Error ? e.message : "error al subirla"}).`);
  }
}

export function EditorGasto({
  inicial,
  proveedores,
  onClose,
  onGuardado,
  paso: pasoCola,
  onAviso,
}: {
  inicial: Borrador;
  proveedores: ProveedorGasto[];
  onClose: () => void;
  onGuardado: (texto: string, fecha?: string) => void;
  /** En la cola de varias fotos: cuántos quedan. */
  paso?: string;
  /** Para avisar de lo que pase después de cerrar (la foto que sube en segundo plano). */
  onAviso?: (texto: string) => void;
}) {
  const [b, setB] = useState(inicial);
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [imagen, setImagen] = useState<string | null>(null);
  const [verTexto, setVerTexto] = useState(false);
  const set = (p: Partial<Borrador>) => setB((x) => ({ ...x, ...p }));
  // El punto de color junto a cada casilla, solo si ese dato está marcado en la foto.
  const marcados = useMemo(() => new Set(b.marcas?.m.map(([k]) => k)), [b.marcas]);
  const m = (k: TipoMarca) => (marcados.has(k) ? k : undefined);
  // Lo leído de un documento de otro mes no sale en el mes actual: se avisa.
  const fueraDeMes = !!b.leido && b.fecha.slice(0, 7) !== hoy().slice(0, 7);

  // Vista previa: la foto recién leída o, al editar, un enlace temporal.
  useEffect(() => {
    if (inicial.jpeg) {
      const url = URL.createObjectURL(inicial.jpeg);
      setImagen(url);
      return () => URL.revokeObjectURL(url);
    }
    if (inicial.documento_path) {
      let vivo = true;
      verDocumentoGasto(inicial.documento_path).then((r) => vivo && r.ok && setImagen(r.data));
      // Los colores de lo que se leyó al escanearlo (si se escaneó).
      if (inicial.id && !inicial.marcas) marcasDeGasto(inicial.id).then((marcas) => vivo && marcas && setB((x) => ({ ...x, marcas })));
      return () => {
        vivo = false;
      };
    }
  }, [inicial]);

  // Los precios de la última vez de este proveedor, para avisar si algo sube o baja.
  const [conocidos, setConocidos] = useState<ProductoConocido[]>([]);
  useEffect(() => {
    if (!b.proveedor.trim() && !b.cif.trim()) return setConocidos([]);
    let vivo = true;
    const t = setTimeout(() => {
      contextoProveedor({ proveedor: b.proveedor.trim() || null, cif: b.cif.trim() || null, numero: null, excluirId: b.id })
        .then((c) => vivo && setConocidos(c.productos))
        .catch(() => {});
    }, 500);
    return () => {
      vivo = false;
      clearTimeout(t);
    };
  }, [b.proveedor, b.cif, b.id]);
  const cambios = useMemo(() => b.lineas.map((l) => cambioDePrecio(l.texto, centimos(l.precio) == null ? null : centimos(l.precio)! / 100, conocidos)), [b.lineas, conocidos]);

  // Al elegir un proveedor conocido, su CIF y su categoría.
  const elegirProveedor = (nombre: string) => {
    const p = proveedores.find((x) => x.nombre === nombre);
    set(p ? { proveedor: nombre, cif: p.cif ?? b.cif, categoria: p.categoria } : { proveedor: nombre });
  };

  const sumaIva = b.iva.reduce((t, i) => ({ base: t.base + (centimos(i.base) ?? 0), cuota: t.cuota + (centimos(i.cuota) ?? 0) }), { base: 0, cuota: 0 });
  const totalC = centimos(b.total);

  const guardar = async () => {
    setError(null);
    if (!b.proveedor.trim()) return setError("Falta el proveedor.");
    if (totalC == null) return setError("Falta el total.");
    setGuardando(true);
    // Primero el gasto, sin esperar a la foto: subir la foto era lo que dejaba
    // «Guardando…» colgado. La foto sube después, en segundo plano, y se le
    // engancha al gasto; si falla, el gasto queda guardado sin foto y se avisa.
    const t0 = performance.now();
    const { texto, ...lectura } = b.leido ?? { texto: null };
    const agrupa = b.tipo === "factura" ? b.agrupa : null;
    const datos = {
      id: b.id,
      fecha: b.fecha,
      tipo: b.tipo,
      proveedor: b.proveedor.trim(),
      cif: b.cif,
      numero: b.numero,
      categoria: b.categoria,
      total_centimos: totalC,
      base_centimos: b.iva.length ? sumaIva.base : null,
      iva_centimos: b.iva.length ? sumaIva.cuota : null,
      iva: b.iva
        .filter((i) => centimos(i.base) != null)
        .map((i) => ({ tipo: Number(i.tipo.replace(",", ".")) || 0, base_centimos: centimos(i.base), cuota_centimos: centimos(i.cuota) ?? 0 })),
      lineas: b.lineas
        .filter((l) => l.texto.trim() || centimos(l.importe) != null)
        .map((l) => ({
          texto: l.texto.trim(),
          cantidad: l.cantidad ? Number(l.cantidad.replace(",", ".")) || null : null,
          precio_centimos: centimos(l.precio),
          importe_centimos: centimos(l.importe),
        })),
      metodo_pago: b.metodo_pago || null,
      notas: b.notas,
      documento_path: b.documento_path,
      proveedor_leido: b.leido?.proveedorLeido ?? null,
      ocr_texto: texto ? texto.join("\n") : null,
      ocr_lectura: b.leido ? { ...lectura, ms: b.ms, marcas: b.marcas ?? null } : null,
      agrupa_desde: agrupa?.desde ?? null,
      agrupa_hasta: agrupa?.hasta ?? null,
    };
    try {
      const r = await conLimite(
        guardarGasto<Record<string, unknown>>(datos),
        30_000,
        "El guardado no responde. Revisa la conexión y vuelve a darle a Guardar.",
      );
      console.info(`[gastos] guardado en ${Math.round(performance.now() - t0)} ms`);
      if (!r.ok) return setError(r.error);
      // Sin la migración de la factura de fin de mes, se guardaría como una factura más (y sumaría dos veces).
      if (agrupa && r.data && !("agrupa_desde" in r.data)) {
        return setError("Se ha guardado como factura normal: falta activar las facturas de fin de mes en la base de datos. Avisa a quien lleva la web.");
      }
      const id = typeof r.data?.id === "string" ? r.data.id : b.id;
      if (b.jpeg && !b.documento_path && id) void subirFotoDespues(b.jpeg, { ...datos, id }, onAviso);
      onGuardado(
        agrupa ? "Factura de fin de mes guardada. No se suma al gasto: ya cuentan sus albaranes." : b.id ? "Gasto actualizado." : "Gasto guardado. El lector ya recuerda a este proveedor.",
        b.fecha,
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se ha podido guardar. Vuelve a intentarlo.");
    } finally {
      setGuardando(false);
    }
  };

  const eliminar = async () => {
    if (!b.id || !confirm("¿Borrar este gasto y su documento?")) return;
    const r = await borrarGasto(b.id);
    if (!r.ok) return setError(r.error);
    onGuardado("Gasto borrado.");
  };

  const lineaCambia = (i: number, p: Partial<Borrador["lineas"][number]>) => set({ lineas: b.lineas.map((l, k) => (k === i ? { ...l, ...p } : l)) });
  const ivaCambia = (i: number, p: Partial<Borrador["iva"][number]>) => set({ iva: b.iva.map((l, k) => (k === i ? { ...l, ...p } : l)) });

  return (
    <Modal
      titulo={`${b.id ? "Editar gasto" : b.leido ? "Revisa lo leído" : "Nuevo gasto"}${b.paginas && b.paginas > 1 ? ` · ${b.paginas} páginas` : ""}${pasoCola ? ` (${pasoCola})` : ""}`} onClose={onClose} ancho={imagen ? "max-w-6xl" : "max-w-2xl"}>
      <div className={imagen ? "grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]" : "grid gap-5"}>
        {imagen ? (
          <div className="lg:sticky lg:top-0 lg:max-h-[78svh] lg:overflow-auto">
            <FotoMarcada src={imagen} marcas={b.marcas ?? null} />
          </div>
        ) : null}
        <div className="grid content-start gap-4">
          {b.leido ? (
            <Aviso tono="info">
              Leído{b.ms ? ` en ${(b.ms / 1000).toFixed(1)} s` : ""}. Cada color de la foto es un dato del formulario: revísalos y corrige lo que esté mal, que lo
              aprende para la próxima vez.
            </Aviso>
          ) : null}
          <div className="grid gap-3 sm:grid-cols-2">
            <Campo label={<Etiqueta tipo={m("proveedor")}>Proveedor</Etiqueta>}>
              <input list="gastos-proveedores" value={b.proveedor} onChange={(e) => elegirProveedor(e.target.value)} className={input} />
              <datalist id="gastos-proveedores">
                {proveedores.map((p) => (
                  <option key={p.id} value={p.nombre} />
                ))}
              </datalist>
            </Campo>
            <Campo label={<Etiqueta tipo={m("cif")}>CIF / NIF</Etiqueta>}>
              <input value={b.cif} onChange={(e) => set({ cif: e.target.value.toUpperCase() })} className={input} />
            </Campo>
            <Campo label="Tipo">
              <select value={b.tipo} onChange={(e) => set({ tipo: e.target.value as TipoGasto })} className={input}>
                {Object.entries(TIPOS).map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </select>
            </Campo>
            <Campo label={<Etiqueta tipo={m("numero")}>Número</Etiqueta>}>
              <input value={b.numero} onChange={(e) => set({ numero: e.target.value })} className={input} />
            </Campo>
            <Campo label={<Etiqueta tipo={m("fecha")}>Fecha</Etiqueta>} ayuda={
                b.leido && !b.leido.fecha
                  ? "No se ha podido leer la fecha: se ha puesto la de hoy. Cámbiala si el albarán es de otro día."
                  : fueraDeMes
                    ? `Se apuntará en ${nombreDeMes(b.fecha)}. Cámbiala si el gasto es de otro día.`
                    : undefined
              }
            >
              <input type="date" value={b.fecha} onChange={(e) => set({ fecha: e.target.value })} className={input} />
            </Campo>
            <Campo label="Categoría">
              <select value={b.categoria} onChange={(e) => set({ categoria: e.target.value as CategoriaGasto })} className={input}>
                {Object.entries(CATEGORIAS).map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </select>
            </Campo>
            <Campo label={<Etiqueta tipo={m("total")}>Total (€)</Etiqueta>} ayuda="Negativo si es un abono.">
              <input inputMode="decimal" value={b.total} onChange={(e) => set({ total: e.target.value })} className={`${input} font-semibold`} />
            </Campo>
            <Campo label="Forma de pago">
              <select value={b.metodo_pago ?? ""} onChange={(e) => set({ metodo_pago: e.target.value as Borrador["metodo_pago"] })} className={input}>
                <option value="">Sin indicar</option>
                {Object.entries(PAGOS).map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </select>
            </Campo>
          </div>

          {b.tipo === "factura" ? <FacturaMensual b={b} totalC={totalC} onCambio={(agrupa) => set({ agrupa })} /> : null}

          <section className="grid gap-2" aria-labelledby="iva-titulo">
            <div>
              <h3 id="iva-titulo" className="text-sm font-semibold">
                <Etiqueta tipo={m("iva")}>IVA del documento</Etiqueta>
              </h3>
              <p className="text-xs text-carbon-muted dark:text-crema/60">Una fila por cada tipo de IVA: lo que vale sin IVA (base) y el IVA que se paga. Base + IVA = total.</p>
            </div>
            {b.iva.length ? (
              <div className="grid grid-cols-[4.25rem_1fr_1fr_2.75rem] gap-1.5 px-0.5 text-[0.7rem] font-semibold uppercase tracking-wide text-carbon-muted dark:text-crema/55">
                <span>Tipo</span>
                <span>Base (sin IVA)</span>
                <span>IVA</span>
                <span />
              </div>
            ) : null}
            {b.iva.map((i, k) => (
              <div key={k} className="grid grid-cols-[4.25rem_1fr_1fr_2.75rem] items-center gap-1.5">
                <div className="relative">
                  <input aria-label="Tipo de IVA (%)" inputMode="decimal" value={i.tipo} onChange={(e) => ivaCambia(k, { tipo: e.target.value })} className={`${input} pr-6 text-center`} />
                  <span aria-hidden className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-sm text-carbon-muted dark:text-crema/50">%</span>
                </div>
                <input aria-label="Base sin IVA" placeholder="0,00" inputMode="decimal" value={i.base} onChange={(e) => ivaCambia(k, { base: e.target.value })} className={`${input} text-right tabular-nums`} />
                <input aria-label="IVA que se paga" placeholder="0,00" inputMode="decimal" value={i.cuota} onChange={(e) => ivaCambia(k, { cuota: e.target.value })} className={`${input} text-right tabular-nums`} />
                <button type="button" onClick={() => set({ iva: b.iva.filter((_, x) => x !== k) })} className="grid h-11 w-11 place-items-center rounded-xl border border-carbon/15 dark:border-crema/15">
                  <Icon name="trash" className="h-4 w-4" />
                  <span className="sr-only">Quitar este tipo de IVA</span>
                </button>
              </div>
            ))}
            <button type="button" onClick={() => set({ iva: [...b.iva, { tipo: "10", base: "", cuota: "" }] })} className={`${botonSecundario} justify-self-start`}>
              <Icon name="plus" className="h-4 w-4" />
              Añadir tipo de IVA
            </button>
          </section>

          <Comprobacion b={b} totalC={totalC} sumaIva={sumaIva} cambios={cambios} />

          <section className="grid gap-2" aria-labelledby="lineas-titulo">
            <div className="flex flex-wrap items-baseline justify-between gap-x-2">
              <h3 id="lineas-titulo" className="text-sm font-semibold">
                <Etiqueta tipo={m("producto")}>{`Conceptos (${b.lineas.length})`}</Etiqueta>
              </h3>
              {b.lineas.length ? <span className="text-xs text-carbon-muted dark:text-crema/60">Lo que corrijas lo aprende</span> : null}
            </div>
            {b.lineas.length ? (
              <div className="hidden grid-cols-[minmax(0,1fr)_4.5rem_5.5rem_5.5rem_2.5rem] gap-1.5 px-0.5 text-[0.7rem] font-semibold uppercase tracking-wide text-carbon-muted dark:text-crema/55 sm:grid">
                <span>Concepto</span>
                <span><Etiqueta tipo={m("cantidad")}>Cant.</Etiqueta></span>
                <span><Etiqueta tipo={m("precio")}>Precio</Etiqueta></span>
                <span><Etiqueta tipo={m("importe")}>Importe</Etiqueta></span>
                <span />
              </div>
            ) : null}
            <ul className="grid gap-2 sm:gap-1.5">
              {b.lineas.map((l, k) => {
                // Cantidad × precio = importe (con 2 céntimos de margen); si no, la línea se resalta para revisarla.
                const [cant, precio, importe] = [Number(l.cantidad.replace(",", ".")), centimos(l.precio), centimos(l.importe)];
                const cuadraLinea = !l.cantidad || precio == null || importe == null || !Number.isFinite(cant) || precio === 0 || Math.abs(cant * precio - importe) <= 2;
                const numero = (campo: "cantidad" | "precio" | "importe", etiqueta: string) => (
                  <label className="grid gap-0.5">
                    <span className="text-[0.65rem] font-semibold uppercase tracking-wide text-carbon-muted dark:text-crema/55 sm:sr-only">{etiqueta}</span>
                    <input
                      inputMode="decimal"
                      value={l[campo]}
                      onChange={(e) => lineaCambia(k, { [campo]: e.target.value })}
                      className={`${input} px-2 text-right text-sm tabular-nums ${campo === "importe" ? "font-semibold" : ""}`}
                    />
                  </label>
                );
                return (
                  <li
                    key={k}
                    className={`grid grid-cols-[1fr_1fr_1fr_2.5rem] items-end gap-1.5 rounded-2xl border p-2.5 sm:grid-cols-[minmax(0,1fr)_4.5rem_5.5rem_5.5rem_2.5rem] sm:items-center sm:rounded-none sm:border-0 sm:bg-transparent sm:p-0 ${
                      cuadraLinea ? "border-carbon/10 bg-white dark:border-crema/10 dark:bg-noche-3/40" : "border-terracota/40 bg-terracota-soft/40"
                    }`}
                  >
                    <input
                      aria-label="Concepto"
                      placeholder="Concepto sin leer: escríbelo"
                      value={l.texto}
                      onChange={(e) => lineaCambia(k, { texto: e.target.value })}
                      className={`${input} col-span-4 text-sm font-medium sm:col-span-1 ${l.texto.trim() ? "" : "border-dashed"}`}
                    />
                    {numero("cantidad", "Cant.")}
                    {numero("precio", "Precio")}
                    {numero("importe", "Importe")}
                    <button
                      type="button"
                      onClick={() => set({ lineas: b.lineas.filter((_, x) => x !== k) })}
                      className="grid h-11 w-10 place-items-center rounded-xl text-carbon-muted hover:bg-arena dark:text-crema/60 dark:hover:bg-noche-3"
                    >
                      <Icon name="trash" className="h-4 w-4" />
                      <span className="sr-only">Quitar este concepto</span>
                    </button>
                    {cambios[k] ? <AvisoPrecio cambio={cambios[k]!} /> : null}
                  </li>
                );
              })}
            </ul>
            <button type="button" onClick={() => set({ lineas: [...b.lineas, { texto: "", cantidad: "", precio: "", importe: "" }] })} className={`${botonSecundario} justify-self-start`}>
              <Icon name="plus" className="h-4 w-4" />
              Añadir concepto
            </button>
          </section>

          <Campo label="Notas">
            <textarea value={b.notas} onChange={(e) => set({ notas: e.target.value })} rows={2} className={`${input} h-auto py-2`} />
          </Campo>

          {b.leido?.texto.length ? (
            <div>
              <button type="button" onClick={() => setVerTexto(!verTexto)} className="text-xs font-semibold text-carbon-muted underline dark:text-crema/60">
                {verTexto ? "Ocultar" : "Ver"} el texto leído
              </button>
              {verTexto ? <pre className="mt-2 max-h-60 overflow-auto rounded-xl bg-arena p-3 text-xs dark:bg-noche-3">{b.leido.texto.join("\n")}</pre> : null}
            </div>
          ) : null}

          {error ? <Aviso>{error}</Aviso> : null}
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={guardando} onClick={guardar} className={botonPrimario}>
              <Icon name="check" className="h-4 w-4" />
              {guardando ? "Guardando…" : "Guardar gasto"}
            </button>
            <button type="button" onClick={onClose} className={botonSecundario}>
              Cancelar
            </button>
            {b.id ? (
              <button type="button" onClick={eliminar} className={`${botonPeligro} ml-auto`}>
                <Icon name="trash" className="h-4 w-4" />
                Borrar
              </button>
            ) : null}
          </div>
        </div>
      </div>
    </Modal>
  );
}

/**
 * Factura de fin de mes: la que junta los albaranes del mes. No se suma al
 * gasto (ya cuentan sus albaranes) y sirve para comprobar que están todos
 * apuntados y que el importe coincide.
 */
function FacturaMensual({ b, totalC, onCambio }: { b: Borrador; totalC: number | null; onCambio: (agrupa: Borrador["agrupa"]) => void }) {
  const [docs, setDocs] = useState<DocGasto[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const sugerido = useRef(false);
  const periodo = b.agrupa ?? periodoPorDefecto(b.fecha);

  // Los documentos del periodo (al cambiar el periodo; y, al leer una factura, para proponerla).
  useEffect(() => {
    if (!b.agrupa && (!b.leido || sugerido.current)) return;
    let vivo = true;
    documentosEntre(periodo.desde, periodo.hasta).then((r) => {
      if (!vivo) return;
      if (!r.ok) return setError(r.error);
      setDocs(r.data);
    });
    return () => {
      vivo = false;
    };
  }, [b.agrupa, b.leido, periodo.desde, periodo.hasta]);

  const c =
    docs && b.proveedor.trim()
      ? conciliar({ id: b.id, proveedor: b.proveedor, cif: b.cif || null, total_centimos: totalC ?? 0, agrupa_desde: periodo.desde, agrupa_hasta: periodo.hasta }, docs, b.leido?.texto)
      : null;

  // Una factura recién leída de un proveedor con varios albaranes en el mes: se propone como factura de fin de mes.
  useEffect(() => {
    if (sugerido.current || b.agrupa || !b.leido || !c) return;
    sugerido.current = true;
    if (c.albaranes.length >= 2) onCambio(periodo);
  }, [c, b.agrupa, b.leido, onCambio, periodo]);

  const euros = (n: number) => formatCentimos(Math.abs(n));
  return (
    <section className="grid gap-3 rounded-2xl border border-carbon/10 p-4 dark:border-crema/15">
      <label className="flex items-start gap-3 text-sm">
        <input
          type="checkbox"
          checked={!!b.agrupa}
          onChange={(e) => onCambio(e.target.checked ? periodoPorDefecto(b.fecha) : null)}
          className="mt-0.5 h-5 w-5 shrink-0 accent-[theme(colors.marino.DEFAULT)]"
        />
        <span>
          <b>Factura de fin de mes</b> que junta albaranes ya apuntados
          <span className="block text-xs text-carbon-muted dark:text-crema/60">No se vuelve a sumar al gasto: sirve para comprobar que los albaranes están todos y cuadran.</span>
        </span>
      </label>

      {b.agrupa ? (
        <>
          <div className="grid grid-cols-2 gap-3">
            <Campo label="Albaranes desde">
              <input type="date" value={b.agrupa.desde} onChange={(e) => e.target.value && onCambio({ ...b.agrupa!, desde: e.target.value })} className={input} />
            </Campo>
            <Campo label="hasta">
              <input type="date" value={b.agrupa.hasta} onChange={(e) => e.target.value && onCambio({ ...b.agrupa!, hasta: e.target.value })} className={input} />
            </Campo>
          </div>
          {error ? <Aviso>{error}</Aviso> : null}
          {!b.proveedor.trim() ? (
            <p className="text-sm text-carbon-muted dark:text-crema/60">Pon el proveedor para buscar sus albaranes.</p>
          ) : !c ? (
            <p className="text-sm text-carbon-muted dark:text-crema/60">Buscando sus albaranes…</p>
          ) : (
            <div className="grid gap-2">
              <p
                role="status"
                className={`rounded-xl px-3 py-2 text-sm font-semibold ${
                  c.cuadra && !c.sinApuntar.length
                    ? "bg-oliva-soft text-oliva dark:bg-oliva/25 dark:text-oliva-soft"
                    : "bg-terracota-soft text-terracota dark:bg-terracota/25 dark:text-terracota-soft"
                }`}
              >
                {!c.albaranes.length
                  ? "No hay albaranes apuntados de este proveedor en esas fechas."
                  : c.cuadra
                    ? `Cuadra: ${c.albaranes.length} albaranes suman ${formatCentimos(c.suma)}.`
                    : `No cuadra: la factura es ${euros(c.diferencia)} ${c.diferencia > 0 ? "más" : "menos"} que los ${c.albaranes.length} albaranes apuntados (${formatCentimos(c.suma)}).`}
              </p>
              {c.sinApuntar.length ? (
                <p className="text-sm font-semibold text-terracota">En la factura y sin apuntar: {c.sinApuntar.join(", ")}</p>
              ) : null}
              {c.albaranes.length ? (
                <ul className="divide-y divide-carbon/10 rounded-xl bg-arena/60 text-sm dark:divide-crema/10 dark:bg-noche-3">
                  {c.albaranes.map((a) => (
                    <li key={a.id} className="flex items-center gap-3 px-3 py-2">
                      <span className="w-12 shrink-0 tabular-nums text-carbon-muted dark:text-crema/60">
                        {a.fecha.slice(8, 10)}/{a.fecha.slice(5, 7)}
                      </span>
                      <span className="min-w-0 flex-1 truncate">
                        {a.numero ? `nº ${a.numero}` : "sin número"}
                        {a.enFactura === false ? <b className="ml-2 text-terracota">no sale en la factura</b> : a.enFactura ? <span className="ml-2 text-oliva">✓ en la factura</span> : null}
                      </span>
                      <span className="shrink-0 tabular-nums">{formatCentimos(a.total_centimos)}</span>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          )}
        </>
      ) : null}
    </section>
  );
}

/**
 * Las cuentas del documento de un vistazo: base + IVA frente al total y lo que
 * suman los conceptos. En verde si cuadra; si no, cuánto falta o sobra.
 */
const fechaCorta = (f: string) => `${f.slice(8, 10)}/${f.slice(5, 7)}`;
const eurosPrecio = (n: number) => `${n.toLocaleString("es-ES", { minimumFractionDigits: 2, maximumFractionDigits: 3 })} €`;

/** Bajo el concepto: el precio ha subido (o bajado) desde la última vez. */
function AvisoPrecio({ cambio }: { cambio: CambioPrecio }) {
  const sube = cambio.pct > 0;
  return (
    <p
      className={`col-span-4 flex flex-wrap items-center gap-x-2 rounded-xl px-2.5 py-1.5 text-xs sm:col-span-5 ${
        sube ? "bg-terracota-soft/60 text-terracota dark:bg-terracota/15" : "bg-oliva/10 text-oliva"
      }`}
    >
      <span className="font-semibold">
        {sube ? "▲ Sube" : "▼ Baja"} {Math.abs(cambio.pct).toLocaleString("es-ES")} %
      </span>
      <span className="tabular-nums text-carbon-muted dark:text-crema/65">
        {eurosPrecio(cambio.antes)} → {eurosPrecio(cambio.ahora)}
        {cambio.fecha ? ` · antes, el ${fechaCorta(cambio.fecha)}` : ""}
      </span>
    </p>
  );
}

function Comprobacion({ b, totalC, sumaIva, cambios }: { b: Borrador; totalC: number | null; sumaIva: { base: number; cuota: number }; cambios: (CambioPrecio | null)[] }) {
  if (totalC == null) return null;
  const lineas = b.lineas.reduce((t, l) => t + (centimos(l.importe) ?? 0), 0);
  const conIva = sumaIva.base + sumaIva.cuota;
  const filas: { etiqueta: string; valor: string; ok: boolean | null; nota: string }[] = [];
  if (b.iva.length) {
    const d = totalC - conIva;
    filas.push({
      etiqueta: "Base + IVA",
      valor: `${formatCentimos(sumaIva.base)} + ${formatCentimos(sumaIva.cuota)} = ${formatCentimos(conIva)}`,
      ok: Math.abs(d) <= 2,
      nota: Math.abs(d) <= 2 ? "Cuadra con el total" : `El total es ${formatCentimos(totalC)}: ${d > 0 ? "faltan" : "sobran"} ${formatCentimos(Math.abs(d))}`,
    });
  }
  if (b.lineas.length) {
    const ref = b.iva.length ? sumaIva.base : totalC;
    const d = ref - lineas;
    filas.push({
      etiqueta: "Suma de los conceptos",
      valor: formatCentimos(lineas),
      ok: Math.abs(d) <= 2 ? true : null,
      nota:
        Math.abs(d) <= 2
          ? b.iva.length
            ? "Igual que la base sin IVA"
            : "Igual que el total"
          : `${b.iva.length ? "La base" : "El total"} es ${formatCentimos(ref)}: diferencia de ${formatCentimos(Math.abs(d))} (descuentos, portes o algún concepto sin leer)`,
    });
  }
  const suben = cambios.filter((c) => c && c.pct > 0).length;
  const bajan = cambios.filter((c) => c && c.pct < 0).length;
  if (suben || bajan) {
    const n = (k: number, una: string, varias: string) => `${k} ${k === 1 ? una : varias}`;
    filas.push({
      etiqueta: "Precios",
      valor: [suben ? `▲ ${suben}` : "", bajan ? `▼ ${bajan}` : ""].filter(Boolean).join("  "),
      ok: suben ? null : true,
      nota: [suben ? n(suben, "concepto sube", "conceptos suben") : "", bajan ? n(bajan, "concepto baja", "conceptos bajan") : ""].filter(Boolean).join(" y ") + " respecto a la última vez (lo ves en cada concepto)",
    });
  }
  if (!filas.length) return null;
  return (
    <section aria-label="Comprobación de las cuentas" className="grid gap-2 rounded-2xl bg-arena/70 p-3 dark:bg-noche-3">
      {filas.map((f) => (
        <div key={f.etiqueta} className="flex items-start gap-2.5 text-sm">
          <span
            aria-hidden
            className={`mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full text-[0.7rem] font-bold text-white ${
              f.ok === true ? "bg-oliva" : f.ok === false ? "bg-terracota" : "bg-ratan"
            }`}
          >
            {f.ok === true ? "✓" : "!"}
          </span>
          <span className="min-w-0 flex-1">
            <span className="flex flex-wrap justify-between gap-x-3">
              <span className="font-semibold">{f.etiqueta}</span>
              <span className="tabular-nums">{f.valor}</span>
            </span>
            <span className={`block text-xs ${f.ok === false ? "font-semibold text-terracota" : "text-carbon-muted dark:text-crema/60"}`}>{f.nota}</span>
          </span>
        </div>
      ))}
    </section>
  );
}
