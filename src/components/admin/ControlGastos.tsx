"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { CATEGORIAS, ESTADOS, EditorGasto, TIPOS, deGasto, deLectura, vacio, type Borrador, type Gasto, type ProveedorGasto } from "@/components/admin/GastosPanel";
import { BarrasPrevision, Delta, Sparkline } from "@/components/admin/graficos";
import { Aviso, botonPrimario, botonSecundario, card, input } from "@/components/admin/ui";
import { Icon, type IconName } from "@/components/ui/Icon";
import { buscarGastosHistorial } from "@/lib/admin/gastos-actions";
import { buscarEnGastos, moverPeriodo, periodo, type GastoIndice, type TipoPeriodo } from "@/lib/gastos/control";
import type { EstadoLectura } from "@/lib/gastos/documento";
import { leerGasto, type CategoriaGasto } from "@/lib/gastos/ocr";
import { descargarCsv } from "@/lib/export-csv";
import { formatCentimos } from "@/lib/format";

export interface MesGasto {
  mes: string; // AAAA-MM
  total: number;
  bebida: number;
  docs: number;
}

const PERIODOS: { key: TipoPeriodo; label: string }[] = [
  { key: "dia", label: "Día" },
  { key: "semana", label: "Semana" },
  { key: "mes", label: "Mes" },
];
const NOMBRE_PERIODO: Record<TipoPeriodo, { este: string; anterior: string; parcial: string }> = {
  dia: { este: "hoy", anterior: "vs el día anterior", parcial: "vs el día anterior" },
  semana: { este: "esta semana", anterior: "vs la semana anterior", parcial: "vs los mismos días de la semana anterior" },
  mes: { este: "este mes", anterior: "vs el mes anterior", parcial: "vs los mismos días del mes anterior" },
};

const fechaUTC = (f: string) => new Date(`${f}T00:00:00Z`);
const fmtFecha = (f: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("es-ES", { timeZone: "UTC", ...o }).format(fechaUTC(f));
const fechaCorta = (f: string) => fmtFecha(f, { day: "numeric", month: "short", year: "2-digit" });
const nombreMesCorto = (mes: string) => fmtFecha(`${mes}-01`, { month: "short" }).replace(".", "");
/** Euros sin céntimos, para cifras grandes de un vistazo. */
const eurosRedondos = (c: number) => `${Math.round(c / 100).toLocaleString("es-ES")} €`;

/**
 * Control de gastos del encargado: cuánto se gasta (día, semana, mes) frente al
 * periodo anterior, en qué y a quién, cuánto se va en bebida (la bodega es dinero
 * parado) y búsqueda al instante de cualquier albarán por número o proveedor.
 */
export function ControlGastos({
  tipo,
  fecha,
  hoy,
  abrir,
  gastos,
  anterior,
  meses,
  indice,
  indiceDesde,
  proveedores,
  propios,
}: {
  tipo: TipoPeriodo;
  fecha: string;
  hoy: string;
  abrir: string | null;
  gastos: Gasto[];
  anterior: { total: number; bebida: number; docs: number; parcial: boolean };
  meses: MesGasto[];
  indice: GastoIndice[];
  indiceDesde: string;
  proveedores: ProveedorGasto[];
  propios: { nombres: string[]; cif: string | null };
}) {
  const router = useRouter();
  const [cargando, startTransition] = useTransition();
  const [editando, setEditando] = useState<Borrador | null>(null);
  const [leyendo, setLeyendo] = useState<EstadoLectura | null>(null);
  const [aviso, setAviso] = useState<{ tono: "ok" | "error"; texto: string } | null>(null);
  const [filtro, setFiltro] = useState<CategoriaGasto | "">("");
  const fotoRef = useRef<HTMLInputElement>(null);
  const archivoRef = useRef<HTMLInputElement>(null);

  const p = useMemo(() => periodo(tipo, fecha), [tipo, fecha]);
  const contieneHoy = p.desde <= hoy && hoy <= p.hasta;

  const ir = (t: TipoPeriodo, f: string, extra = "") => startTransition(() => router.push(`/admin/gastos?p=${t}&f=${f}${extra}`));

  // Abrir un gasto al llegar desde la búsqueda (?abrir=id).
  const abiertoRef = useRef<string | null>(null);
  useEffect(() => {
    if (!abrir || abiertoRef.current === abrir) return;
    const g = gastos.find((x) => x.id === abrir);
    if (g) {
      abiertoRef.current = abrir;
      setEditando(deGasto(g));
    }
  }, [abrir, gastos]);

  // --- Cifras del periodo -----------------------------------------------------------------
  const total = gastos.reduce((t, g) => t + g.total_centimos, 0);
  const iva = gastos.reduce((t, g) => t + (g.iva_centimos ?? 0), 0);
  const bebida = gastos.filter((g) => g.categoria === "bebida").reduce((t, g) => t + g.total_centimos, 0);
  const variacion = (a: number, b: number) => (b > 0 ? (a - b) / b : null);
  // Días que ya han pasado (en el periodo en curso, la media no cuenta los que faltan).
  const diasPasados = Math.max(1, p.dias.filter((d) => d <= hoy).length || p.dias.length);
  const mediaDia = total / diasPasados;
  const proyeccion = tipo !== "dia" && contieneHoy && diasPasados < p.dias.length ? Math.round(mediaDia * p.dias.length) : null;

  const porDia = useMemo(() => {
    const m = new Map<string, { total: number; n: number }>();
    for (const g of gastos) {
      const x = m.get(g.fecha) ?? { total: 0, n: 0 };
      m.set(g.fecha, { total: x.total + g.total_centimos, n: x.n + 1 });
    }
    return m;
  }, [gastos]);

  const porCategoria = useMemo(() => {
    const m = new Map<CategoriaGasto, number>();
    for (const g of gastos) m.set(g.categoria, (m.get(g.categoria) ?? 0) + g.total_centimos);
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [gastos]);

  const porProveedor = useMemo(() => {
    const m = new Map<string, { total: number; n: number; bebida: number }>();
    for (const g of gastos) {
      const x = m.get(g.proveedor) ?? { total: 0, n: 0, bebida: 0 };
      m.set(g.proveedor, { total: x.total + g.total_centimos, n: x.n + 1, bebida: x.bebida + (g.categoria === "bebida" ? g.total_centimos : 0) });
    }
    return [...m.entries()].map(([nombre, v]) => ({ nombre, ...v })).sort((a, b) => b.total - a.total);
  }, [gastos]);

  // Bodega: el mes del periodo frente a la media de los meses anteriores con datos.
  const mesActual = meses[meses.length - 1];
  const mesesPrevios = meses.slice(0, -1).filter((m) => m.docs > 0);
  const mediaBebida = mesesPrevios.length ? mesesPrevios.reduce((t, m) => t + m.bebida, 0) / mesesPrevios.length : null;
  const mediaMensual = mesesPrevios.length ? mesesPrevios.reduce((t, m) => t + m.total, 0) / mesesPrevios.length : undefined;
  const bebidaAnio = meses.reduce((t, m) => t + m.bebida, 0);
  // Si el mes va por la mitad, lo que se compara con la media es su proyección.
  const diasMes = mesActual ? Number(new Date(Date.UTC(Number(mesActual.mes.slice(0, 4)), Number(mesActual.mes.slice(5, 7)), 0)).getUTCDate()) : 0;
  const diaHoy = mesActual && hoy.startsWith(mesActual.mes) ? Number(hoy.slice(8)) : null;
  const bebidaProyectada = mesActual && diaHoy !== null && diaHoy < diasMes ? Math.round((mesActual.bebida / diaHoy) * diasMes) : null;

  // --- Escanear ---------------------------------------------------------------------------
  const escanear = async (file: File | undefined) => {
    if (!file) return;
    setAviso(null);
    setLeyendo("preparando");
    try {
      const { leerDocumento } = await import("@/lib/gastos/documento");
      const doc = await leerDocumento(file, setLeyendo);
      setEditando(deLectura(leerGasto(doc.cajas, { memoria: proveedores, propios }), doc));
    } catch (e) {
      setAviso({ tono: "error", texto: e instanceof Error ? `No se ha podido leer: ${e.message}` : "No se ha podido leer el documento." });
    } finally {
      setLeyendo(null);
      if (fotoRef.current) fotoRef.current.value = "";
      if (archivoRef.current) archivoRef.current.value = "";
    }
  };

  const exportar = () =>
    descargarCsv(
      `gastos-${p.desde}-${p.hasta}.csv`,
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
      })),
    );

  // --- Búsqueda ---------------------------------------------------------------------------
  const [consulta, setConsulta] = useState("");
  const [historial, setHistorial] = useState<{ q: string; datos: GastoIndice[] } | null>(null);
  const [buscandoHistorial, setBuscandoHistorial] = useState(false);
  const buscadorRef = useRef<HTMLInputElement>(null);
  const buscando = consulta.trim().length > 0;

  // «/» lleva al buscador (en el ordenador).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.key === "/" && !editando && !(t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable))) {
        e.preventDefault();
        buscadorRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [editando]);

  const resultados = useMemo(() => {
    if (!buscando) return [];
    const locales = buscarEnGastos(indice, consulta);
    if (!historial || historial.q !== consulta) return locales;
    const vistos = new Set(locales.map((g) => g.id));
    return buscarEnGastos([...locales, ...historial.datos.filter((g) => !vistos.has(g.id))], consulta);
  }, [buscando, indice, consulta, historial]);

  const buscarTodo = async () => {
    setBuscandoHistorial(true);
    const r = await buscarGastosHistorial(consulta);
    setBuscandoHistorial(false);
    if (!r.ok) return setAviso({ tono: "error", texto: r.error });
    setHistorial({ q: consulta, datos: r.data });
  };

  const abrirGasto = (g: GastoIndice) => {
    const enPeriodo = gastos.find((x) => x.id === g.id);
    if (enPeriodo) setEditando(deGasto(enPeriodo));
    else {
      abiertoRef.current = null;
      ir("dia", g.fecha, `&abrir=${g.id}`);
    }
    setConsulta("");
  };

  const lista = filtro ? gastos.filter((g) => g.categoria === filtro) : gastos;

  return (
    <div className="grid min-w-0 gap-5 pb-24 lg:pb-0 [&>*]:min-w-0">
      {/* Periodo y acciones */}
      <div className="flex flex-wrap items-center gap-2">
        <div role="tablist" aria-label="Periodo" className="grid w-full grid-cols-3 gap-1 rounded-xl bg-arena p-1 dark:bg-noche-2 sm:w-auto">
          {PERIODOS.map((x) => (
            <button
              key={x.key}
              type="button"
              role="tab"
              aria-selected={tipo === x.key}
              onClick={() => ir(x.key, contieneHoy ? hoy : fecha)}
              className="min-h-10 rounded-lg px-5 text-sm font-semibold transition-colors aria-selected:bg-marino aria-selected:text-crema dark:aria-selected:bg-neon dark:aria-selected:text-noche"
            >
              {x.label}
            </button>
          ))}
        </div>
        <div className={`${card} flex w-full items-center gap-1 p-1 sm:w-auto`}>
          <button type="button" onClick={() => ir(tipo, moverPeriodo(tipo, fecha, -1))} className="grid h-10 w-10 place-items-center rounded-lg hover:bg-arena dark:hover:bg-noche-3">
            <Icon name="chevronLeft" className="h-4 w-4" />
            <span className="sr-only">Anterior</span>
          </button>
          <span className="flex-1 text-center font-semibold first-letter:uppercase sm:min-w-44">{p.etiqueta}</span>
          <button
            type="button"
            disabled={p.hasta >= hoy}
            onClick={() => ir(tipo, moverPeriodo(tipo, fecha, 1))}
            className="grid h-10 w-10 place-items-center rounded-lg hover:bg-arena disabled:opacity-30 dark:hover:bg-noche-3"
          >
            <Icon name="chevronRight" className="h-4 w-4" />
            <span className="sr-only">Siguiente</span>
          </button>
        </div>
        {!contieneHoy ? (
          <button type="button" onClick={() => ir(tipo, hoy)} className={botonSecundario}>
            Volver a hoy
          </button>
        ) : null}
        {cargando ? <span className="h-4 w-4 animate-spin rounded-full border-2 border-marino border-t-transparent dark:border-neon dark:border-t-transparent" aria-label="Cargando" /> : null}

        <div className="ml-auto hidden flex-wrap gap-2 lg:flex">
          <input ref={fotoRef} type="file" accept="image/*" capture="environment" hidden onChange={(e) => escanear(e.target.files?.[0])} />
          <input ref={archivoRef} type="file" accept="image/*,application/pdf" hidden onChange={(e) => escanear(e.target.files?.[0])} />
          <button type="button" disabled={!!leyendo} onClick={() => archivoRef.current?.click()} className={botonPrimario}>
            <Icon name="receipt" className="h-4 w-4" />
            Subir albarán
          </button>
          <button type="button" onClick={() => setEditando({ ...vacio(), tipo: "albaran" })} className={botonSecundario}>
            <Icon name="plus" className="h-4 w-4" />A mano
          </button>
          <button type="button" disabled={!gastos.length} onClick={exportar} className={botonSecundario} title="Descargar en CSV (Excel)">
            <Icon name="download" className="h-4 w-4" />
            Excel
          </button>
        </div>
      </div>

      {/* Buscador */}
      <div className="relative">
        <Icon name="search" className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-carbon-muted dark:text-crema/50" />
        <input
          ref={buscadorRef}
          type="text"
          inputMode="search"
          autoComplete="off"
          value={consulta}
          onChange={(e) => setConsulta(e.target.value)}
          onKeyDown={(e) => e.key === "Escape" && setConsulta("")}
          placeholder="Buscar nº de albarán, proveedor o CIF"
          aria-label="Buscar gastos"
          enterKeyHint="search"
          className={`${input} h-14 rounded-2xl pl-12 pr-12 text-base shadow-card`}
        />
        {buscando ? (
          <button type="button" onClick={() => setConsulta("")} className="absolute right-2 top-1/2 grid h-10 w-10 -translate-y-1/2 place-items-center rounded-xl hover:bg-arena dark:hover:bg-noche-3">
            <Icon name="close" className="h-4 w-4" />
            <span className="sr-only">Borrar búsqueda</span>
          </button>
        ) : (
          <kbd className="absolute right-4 top-1/2 hidden -translate-y-1/2 rounded-md border border-carbon/15 px-1.5 text-xs text-carbon-muted dark:border-crema/15 dark:text-crema/50 lg:block">/</kbd>
        )}
      </div>

      {leyendo ? (
        <p role="status" className={`${card} flex items-center gap-3 p-4 text-sm font-semibold`}>
          <span className="h-4 w-4 animate-spin rounded-full border-2 border-marino border-t-transparent dark:border-neon dark:border-t-transparent" />
          {ESTADOS[leyendo]}
        </p>
      ) : null}
      {aviso ? <Aviso tono={aviso.tono}>{aviso.texto}</Aviso> : null}

      {buscando ? (
        <Resultados
          consulta={consulta}
          resultados={resultados}
          indiceDesde={indiceDesde}
          historialHecho={historial?.q === consulta}
          buscandoHistorial={buscandoHistorial}
          onHistorial={buscarTodo}
          onAbrir={abrirGasto}
        />
      ) : (
        <div className={`grid min-w-0 gap-5 transition-opacity [&>*]:min-w-0 ${cargando ? "opacity-60" : ""}`}>
          {/* Cifras */}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
            <div className={`${card} col-span-2 flex flex-col gap-2 p-5`}>
              <p className="flex items-center justify-between text-sm font-medium text-carbon-muted dark:text-crema/65">
                Gastado {contieneHoy ? NOMBRE_PERIODO[tipo].este : "en el periodo"}
                <Insignia icon="receipt" />
              </p>
              <p className="font-display text-4xl tabular-nums tracking-tight sm:text-5xl">{formatCentimos(total)}</p>
              <Delta valor={variacion(total, anterior.total)} invertir sufijo={`${anterior.parcial ? NOMBRE_PERIODO[tipo].parcial : NOMBRE_PERIODO[tipo].anterior} (${eurosRedondos(anterior.total)})`} />
              <p className="text-xs text-carbon-muted dark:text-crema/55">
                {gastos.length} {gastos.length === 1 ? "documento" : "documentos"} · IVA soportado {formatCentimos(iva)}
                {proyeccion !== null ? (
                  <>
                    {" "}
                    · a este ritmo, <b className="text-carbon dark:text-crema">{eurosRedondos(proyeccion)}</b> al cerrar {tipo === "mes" ? "el mes" : "la semana"}
                  </>
                ) : null}
              </p>
            </div>
            <Mini label="Media por día" valor={eurosRedondos(mediaDia)} icon="calendar" nota={tipo === "dia" ? "El gasto de hoy" : `${diasPasados} ${diasPasados === 1 ? "día" : "días"} contados`} />
            <Mini
              label="Bebida y vino"
              valor={eurosRedondos(bebida)}
              icon="wine"
              nota={total > 0 ? `${Math.round((bebida / total) * 100)} % del gasto` : "Sin compras"}
              delta={variacion(bebida, anterior.bebida)}
            />
          </div>

          {/* Gasto por día + categorías */}
          <div className="grid gap-5 lg:grid-cols-3 [&>*]:min-w-0">
            {tipo !== "dia" ? (
              <section className={`${card} p-5 lg:col-span-2`}>
                <BarrasPrevision
                  titulo={tipo === "mes" ? "Gasto de cada día" : "Gasto de la semana, día a día"}
                  formato={eurosRedondos}
                  ajustar
                  media={total > 0 ? mediaDia : undefined}
                  datos={p.dias.map((d) => {
                    const x = porDia.get(d);
                    return {
                      etiqueta: tipo === "mes" ? String(Number(d.slice(8))) : fmtFecha(d, { weekday: "short", day: "numeric" }).replace(".", ""),
                      valor: x?.total ?? 0,
                      detalle: `${fmtFecha(d, { weekday: "long", day: "numeric", month: "long" })} · ${x?.n ?? 0} doc.`,
                    };
                  })}
                />
                <p className="mt-2 text-xs text-carbon-muted dark:text-crema/55">Pasa el dedo o el ratón por una barra para ver el día. Toca un día en la lista de abajo para ver sus albaranes.</p>
              </section>
            ) : null}
            <section className={`${card} p-5 ${tipo === "dia" ? "lg:col-span-3" : ""}`}>
              <h2 className="mb-3 flex items-center justify-between text-sm font-semibold">
                En qué se gasta
                {filtro ? (
                  <button type="button" onClick={() => setFiltro("")} className="text-xs font-semibold text-marino underline dark:text-neon">
                    Ver todo
                  </button>
                ) : null}
              </h2>
              {porCategoria.length ? (
                <ul className={`grid gap-2 ${tipo === "dia" ? "sm:grid-cols-2 sm:gap-x-6" : ""}`}>
                  {porCategoria.map(([c, v]) => (
                    <li key={c}>
                      <button
                        type="button"
                        onClick={() => setFiltro(filtro === c ? "" : c)}
                        aria-pressed={filtro === c}
                        className={`grid w-full gap-1 rounded-lg p-1.5 text-left text-sm transition-colors hover:bg-arena/70 dark:hover:bg-noche-3 ${filtro === c ? "bg-arena dark:bg-noche-3" : ""} ${filtro && filtro !== c ? "opacity-50" : ""}`}
                      >
                        <span className="flex justify-between gap-2">
                          <span className="font-semibold">{CATEGORIAS[c]}</span>
                          <span className="tabular-nums">
                            {eurosRedondos(v)} <span className="text-carbon-muted dark:text-crema/55">· {total > 0 ? Math.round((v / total) * 100) : 0} %</span>
                          </span>
                        </span>
                        <span className="h-2 overflow-hidden rounded-full bg-carbon/[0.06] dark:bg-crema/10">
                          <span
                            className={`block h-full rounded-full ${c === "bebida" ? "bg-ratan" : "bg-marino dark:bg-neon"}`}
                            style={{ width: `${total > 0 ? Math.max(2, (v / total) * 100) : 0}%` }}
                          />
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="py-4 text-sm text-carbon-muted dark:text-crema/55">Sin gastos en este periodo.</p>
              )}
            </section>
          </div>

          {/* Documentos + proveedores */}
          <div className="grid gap-5 lg:grid-cols-3 [&>*]:min-w-0">
            <section className="lg:col-span-2">
              <h2 className="mb-2 flex items-baseline justify-between gap-2 px-1 text-sm font-semibold">
                <span>
                  Albaranes y facturas{filtro ? ` · ${CATEGORIAS[filtro]}` : ""}
                </span>
                <span className="text-xs font-normal text-carbon-muted dark:text-crema/55">Toca uno para verlo o corregirlo</span>
              </h2>
              <ListaPorDia gastos={lista} tipo={tipo} onAbrir={(g) => setEditando(deGasto(g))} onDia={(d) => ir("dia", d)} />
            </section>
            <section className={`${card} self-start p-5`}>
              <h2 className="mb-3 text-sm font-semibold">A quién se paga</h2>
              {porProveedor.length ? (
                <ol className="grid gap-1">
                  {porProveedor.slice(0, 8).map((x, i) => (
                    <li key={x.nombre}>
                      <button type="button" onClick={() => setConsulta(x.nombre)} className="flex w-full items-center gap-3 rounded-lg p-1.5 text-left hover:bg-arena/70 dark:hover:bg-noche-3">
                        <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-arena text-xs font-bold tabular-nums dark:bg-noche-3">{i + 1}</span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-semibold">{x.nombre}</span>
                          <span className="block text-xs text-carbon-muted dark:text-crema/55">
                            {x.n} {x.n === 1 ? "documento" : "documentos"}
                            {x.bebida > 0 ? " · bebida" : ""}
                          </span>
                        </span>
                        <span className="shrink-0 text-sm font-semibold tabular-nums">{eurosRedondos(x.total)}</span>
                      </button>
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="text-sm text-carbon-muted dark:text-crema/55">Aún no hay proveedores en este periodo.</p>
              )}
              {porProveedor.length ? <p className="mt-3 text-xs text-carbon-muted dark:text-crema/55">Toca un proveedor para ver todos sus albaranes.</p> : null}
            </section>
          </div>

          {/* Evolución y bodega */}
          <div className="grid gap-5 lg:grid-cols-3 [&>*]:min-w-0">
            <section className={`${card} p-5 lg:col-span-2`}>
              <BarrasPrevision
                titulo="Últimos 12 meses"
                formato={eurosRedondos}
                ajustar
                media={mediaMensual}
                alto={230}
                datos={meses.map((m) => ({
                  etiqueta: nombreMesCorto(m.mes),
                  valor: m.total,
                  detalle: `${fmtFecha(`${m.mes}-01`, { month: "long", year: "numeric" })} · bebida ${eurosRedondos(m.bebida)} · ${m.docs} doc.`,
                }))}
              />
            </section>
            <Bodega mes={mesActual} proyeccion={bebidaProyectada} media={mediaBebida} anio={bebidaAnio} serie={meses.map((m) => m.bebida)} proveedores={porProveedor.filter((x) => x.bebida > 0).slice(0, 3)} />
          </div>
        </div>
      )}

      {/* Escanear: botón fijo al alcance del pulgar en el móvil */}
      <div className="fixed inset-x-0 bottom-0 z-20 flex gap-2 border-t border-carbon/10 bg-crema/90 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur-md dark:border-crema/10 dark:bg-noche/90 lg:hidden print:hidden">
        <button type="button" disabled={!!leyendo} onClick={() => fotoRef.current?.click()} className={`${botonPrimario} min-h-12 flex-1 text-base`}>
          <Icon name="receipt" className="h-5 w-5" />
          Foto al albarán
        </button>
        <button type="button" disabled={!!leyendo} onClick={() => archivoRef.current?.click()} className={`${botonSecundario} min-h-12`} title="Subir foto o PDF">
          <Icon name="download" className="h-5 w-5 rotate-180" />
          <span className="sr-only">Subir foto o PDF</span>
        </button>
        <button type="button" onClick={() => setEditando({ ...vacio(), tipo: "albaran" })} className={`${botonSecundario} min-h-12`} title="Apuntar a mano">
          <Icon name="edit" className="h-5 w-5" />
          <span className="sr-only">Apuntar a mano</span>
        </button>
      </div>

      {editando ? (
        <EditorGasto
          inicial={editando}
          proveedores={proveedores}
          onClose={() => setEditando(null)}
          onGuardado={(texto, f) => {
            setEditando(null);
            if (f && (f < p.desde || f > p.hasta)) {
              setAviso({ tono: "ok", texto: `${texto} Está apuntado el ${fmtFecha(f, { day: "numeric", month: "long", year: "numeric" })}, la fecha del documento.` });
              ir("dia", f);
            } else {
              setAviso({ tono: "ok", texto });
              startTransition(() => router.refresh());
            }
          }}
        />
      ) : null}
    </div>
  );
}

function Insignia({ icon }: { icon: IconName }) {
  return (
    <span className="grid h-8 w-8 place-items-center rounded-xl bg-marino/[0.08] text-marino dark:bg-neon/15 dark:text-neon">
      <Icon name={icon} className="h-4 w-4" />
    </span>
  );
}

function Mini({ label, valor, icon, nota, delta }: { label: string; valor: string; icon: IconName; nota?: string; delta?: number | null }) {
  return (
    <div className={`${card} flex flex-col gap-1.5 p-4 sm:p-5`}>
      <p className="flex items-center justify-between gap-2 text-sm font-medium text-carbon-muted dark:text-crema/65">
        {label}
        <Insignia icon={icon} />
      </p>
      <p className="font-display text-2xl tabular-nums tracking-tight sm:text-3xl">{valor}</p>
      {delta !== undefined && delta !== null ? <Delta valor={delta} invertir sufijo="" /> : null}
      {nota ? <p className="text-xs text-carbon-muted dark:text-crema/55">{nota}</p> : null}
    </div>
  );
}

/** Lo que se compra de bebida: la bodega es dinero parado hasta que se vende. */
function Bodega({
  mes,
  proyeccion,
  media,
  anio,
  serie,
  proveedores,
}: {
  mes: MesGasto | undefined;
  proyeccion: number | null;
  media: number | null;
  anio: number;
  serie: number[];
  proveedores: { nombre: string; bebida: number }[];
}) {
  const valor = mes?.bebida ?? 0;
  const comparado = proyeccion ?? valor;
  const delta = media ? (comparado - media) / media : null;
  const alto = delta !== null && delta > 0.1;
  return (
    <section className={`${card} flex flex-col gap-3 p-5`}>
      <h2 className="flex items-center justify-between text-sm font-semibold">
        Bodega · compras de bebida
        <span className="grid h-8 w-8 place-items-center rounded-xl bg-ratan/15 text-ratan">
          <Icon name="wine" className="h-4 w-4" />
        </span>
      </h2>
      <div>
        <p className="text-xs text-carbon-muted first-letter:uppercase dark:text-crema/55">{mes ? fmtFecha(`${mes.mes}-01`, { month: "long", year: "numeric" }) : ""}</p>
        <p className="font-display text-3xl tabular-nums tracking-tight">{eurosRedondos(valor)}</p>
        {proyeccion !== null ? (
          <p className="mb-1 text-xs text-carbon-muted dark:text-crema/55">
            A este ritmo, <b className="text-carbon dark:text-crema">{eurosRedondos(proyeccion)}</b> al cerrar el mes
          </p>
        ) : null}
        {media !== null ? <Delta valor={delta} invertir sufijo={`${proyeccion !== null ? "al ritmo de ahora " : ""}vs la media mensual (${eurosRedondos(media)})`} /> : null}
      </div>
      <Sparkline valores={serie} etiqueta="Compras de bebida en los últimos 12 meses" />
      <p className="text-xs text-carbon-muted dark:text-crema/55">
        {eurosRedondos(anio)} en bebida en los últimos 12 meses.
      </p>
      <p
        className={`rounded-xl px-3 py-2 text-xs font-semibold ${
          alto ? "bg-terracota-soft text-terracota dark:bg-terracota/25 dark:text-terracota-soft" : "bg-oliva-soft text-oliva dark:bg-oliva/25 dark:text-oliva-soft"
        }`}
      >
        {media === null
          ? "Cada botella comprada es dinero parado hasta que se vende: con unos meses de albaranes verás aquí si compras por encima de lo normal."
          : alto
            ? "Este mes se compra más bebida de lo normal. Antes del próximo pedido, mira lo que ya hay en bodega: es dinero parado."
            : "Por debajo o en la media: menos dinero parado en botellas."}
      </p>
      {proveedores.length ? (
        <ul className="grid gap-1 border-t border-carbon/10 pt-3 text-sm dark:border-crema/10">
          {proveedores.map((x) => (
            <li key={x.nombre} className="flex justify-between gap-2">
              <span className="truncate">{x.nombre}</span>
              <span className="shrink-0 tabular-nums">{eurosRedondos(x.bebida)}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

function ListaPorDia({ gastos, tipo, onAbrir, onDia }: { gastos: Gasto[]; tipo: TipoPeriodo; onAbrir: (g: Gasto) => void; onDia: (d: string) => void }) {
  const [todos, setTodos] = useState(false);
  const dias = useMemo(() => {
    const m = new Map<string, Gasto[]>();
    for (const g of gastos) m.set(g.fecha, [...(m.get(g.fecha) ?? []), g]);
    return [...m.entries()].sort((a, b) => b[0].localeCompare(a[0]));
  }, [gastos]);

  if (!gastos.length) {
    return (
      <div className={`${card} grid place-items-center gap-2 p-10 text-center text-sm text-carbon-muted dark:text-crema/60`}>
        <Icon name="receipt" className="h-7 w-7" />
        No hay albaranes en este periodo.
        <span className="text-xs">Haz una foto a un albarán y se apunta solo.</span>
      </div>
    );
  }

  // Muchos días (un mes entero): se enseñan los primeros y el resto con un botón.
  const LIMITE = 40;
  let mostrados = 0;
  const visibles = todos
    ? dias
    : dias.filter(([, gs]) => {
        if (mostrados >= LIMITE) return false;
        mostrados += gs.length;
        return true;
      });

  return (
    <div className="grid gap-3">
      {visibles.map(([dia, gs]) => (
        <div key={dia} className={`${card} overflow-hidden`}>
          <div className="flex items-center justify-between gap-2 border-b border-carbon/[0.06] bg-arena/50 px-4 py-2 dark:border-crema/10 dark:bg-noche-3/60">
            {tipo === "dia" ? (
              <span className="text-sm font-semibold first-letter:uppercase">{fmtFecha(dia, { weekday: "long", day: "numeric", month: "long" })}</span>
            ) : (
              <button type="button" onClick={() => onDia(dia)} className="text-sm font-semibold underline-offset-2 first-letter:uppercase hover:underline">
                {fmtFecha(dia, { weekday: "long", day: "numeric", month: "long" })}
              </button>
            )}
            <span className="text-sm font-semibold tabular-nums">{formatCentimos(gs.reduce((t, g) => t + g.total_centimos, 0))}</span>
          </div>
          <ul className="divide-y divide-carbon/[0.06] dark:divide-crema/10">
            {gs.map((g) => (
              <li key={g.id}>
                <FilaGasto g={g} onClick={() => onAbrir(g)} />
              </li>
            ))}
          </ul>
        </div>
      ))}
      {visibles.length < dias.length ? (
        <button type="button" onClick={() => setTodos(true)} className={`${botonSecundario} justify-self-center`}>
          Ver los {dias.length - visibles.length} días restantes
        </button>
      ) : null}
    </div>
  );
}

function FilaGasto({ g, onClick, conFecha = false }: { g: GastoIndice; onClick: () => void; conFecha?: boolean }) {
  const bebida = g.categoria === "bebida";
  return (
    <button type="button" onClick={onClick} className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-arena/60 dark:hover:bg-noche-3">
      <span
        className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${bebida ? "bg-ratan/15 text-ratan" : "bg-marino/[0.08] text-marino dark:bg-neon/15 dark:text-neon"}`}
        aria-hidden="true"
      >
        <Icon name={bebida ? "wine" : "receipt"} className="h-5 w-5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-semibold">{g.proveedor}</span>
        <span className="block truncate text-xs text-carbon-muted dark:text-crema/60">
          {conFecha ? `${fechaCorta(g.fecha)} · ` : ""}
          {TIPOS[g.tipo as keyof typeof TIPOS] ?? "Documento"}
          {g.numero ? (
            <>
              {" "}
              nº <b className="font-semibold text-carbon dark:text-crema">{g.numero}</b>
            </>
          ) : (
            " sin número"
          )}
          {" · "}
          {CATEGORIAS[g.categoria as CategoriaGasto] ?? g.categoria}
        </span>
      </span>
      {g.documento_path ? <Icon name="eye" className="hidden h-4 w-4 shrink-0 opacity-40 sm:block" /> : null}
      <span className={`shrink-0 font-display text-lg tabular-nums ${g.total_centimos < 0 ? "text-oliva" : ""}`}>{formatCentimos(g.total_centimos)}</span>
    </button>
  );
}

function Resultados({
  consulta,
  resultados,
  indiceDesde,
  historialHecho,
  buscandoHistorial,
  onHistorial,
  onAbrir,
}: {
  consulta: string;
  resultados: GastoIndice[];
  indiceDesde: string;
  historialHecho: boolean;
  buscandoHistorial: boolean;
  onHistorial: () => void;
  onAbrir: (g: GastoIndice) => void;
}) {
  const total = resultados.reduce((t, g) => t + g.total_centimos, 0);
  return (
    <section aria-live="polite" className="grid gap-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2 px-1">
        <p className="text-sm">
          <b>{resultados.length}</b> {resultados.length === 1 ? "documento" : "documentos"} para «{consulta.trim()}»
          {resultados.length ? (
            <>
              {" "}
              · <b className="tabular-nums">{formatCentimos(total)}</b>
            </>
          ) : null}
        </p>
        <p className="text-xs text-carbon-muted dark:text-crema/55">{historialHecho ? "En todo el historial" : `Desde el ${fechaCorta(indiceDesde)}`}</p>
      </div>
      {resultados.length ? (
        <ul className={`${card} divide-y divide-carbon/[0.06] overflow-hidden dark:divide-crema/10`}>
          {resultados.map((g) => (
            <li key={g.id}>
              <FilaGasto g={g} conFecha onClick={() => onAbrir(g)} />
            </li>
          ))}
        </ul>
      ) : (
        <p className={`${card} p-8 text-center text-sm text-carbon-muted dark:text-crema/60`}>No hay ningún albarán con ese número o proveedor{historialHecho ? "." : " en los últimos meses."}</p>
      )}
      {!historialHecho ? (
        <button type="button" disabled={buscandoHistorial} onClick={onHistorial} className={`${botonSecundario} justify-self-center`}>
          <Icon name="search" className="h-4 w-4" />
          {buscandoHistorial ? "Buscando…" : "Buscar también en años anteriores"}
        </button>
      ) : null}
    </section>
  );
}
