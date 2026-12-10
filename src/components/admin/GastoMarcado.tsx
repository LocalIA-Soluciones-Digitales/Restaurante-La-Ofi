"use client";

import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { Icon } from "@/components/ui/Icon";
import type { MarcasGasto, TipoMarca } from "@/lib/gastos/marcas";

// Un color por cada dato: el mismo en la foto y junto a su casilla del
// formulario, para ver de un vistazo de dónde ha salido cada cosa (como en
// el lector de albaranes de Arrantza).
export const COLOR_MARCA: Record<TipoMarca, string> = {
  proveedor: "#8b5cf6",
  cif: "#6366f1",
  fecha: "#0ea5e9",
  numero: "#84cc16",
  producto: "#f59e0b",
  cantidad: "#3b82f6",
  precio: "#ec4899",
  importe: "#14b8a6",
  iva: "#f97316",
  total: "#dc2626",
  texto: "#94a3b8",
};

const NOMBRE_MARCA: Record<TipoMarca, string> = {
  proveedor: "Proveedor",
  cif: "CIF",
  fecha: "Fecha",
  numero: "Número",
  producto: "Concepto",
  cantidad: "Cantidad",
  precio: "Precio",
  importe: "Importe",
  iva: "IVA",
  total: "Total",
  texto: "Resto del texto",
};

const ORDEN: TipoMarca[] = ["proveedor", "cif", "fecha", "numero", "producto", "cantidad", "precio", "importe", "iva", "total"];
const ZOOM = [1, 1.5, 2, 3, 4];

export function PuntoColor({ tipo }: { tipo: TipoMarca }) {
  return <span aria-hidden className="inline-block h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: COLOR_MARCA[tipo] }} />;
}

/** Etiqueta de casilla con el punto del color de su recuadro en la foto. */
export function Etiqueta({ tipo, children }: { tipo?: TipoMarca; children: string }) {
  if (!tipo) return children;
  return (
    <span className="inline-flex items-center gap-1.5">
      <PuntoColor tipo={tipo} />
      {children}
    </span>
  );
}

/** La foto con los recuadros encima: un único SVG escalado con la imagen. */
// Sin nada elegido, los recuadros van suaves (solo el borde, fino) para que se
// lea el papel; el dato elegido en la leyenda sale fuerte y el resto casi se apaga.
function Lienzo({ src, marcas, resto, foco, onClick }: { src: string; marcas: MarcasGasto | null; resto: boolean; foco: TipoMarca | "ninguno" | null; onClick?: () => void }) {
  const rects = useMemo(
    () =>
      foco === "ninguno"
        ? []
        : (marcas?.m ?? [])
            .filter(([k]) => resto || k !== "texto")
            .map(([k, x, y, w, h], i) => {
              const elegido = foco != null && k === foco;
              const apagado = foco != null && k !== foco;
              const gris = k === "texto";
              return (
                <rect
                  key={i}
                  x={x - 2}
                  y={y - 2}
                  width={w + 4}
                  height={h + 4}
                  rx={2}
                  fill={elegido ? COLOR_MARCA[k] : "none"}
                  fillOpacity={elegido ? 0.1 : 0}
                  stroke={COLOR_MARCA[k]}
                  strokeOpacity={elegido ? 1 : apagado ? 0.12 : gris ? 0.45 : 0.6}
                  strokeWidth={elegido ? 2.5 : 1.25}
                  vectorEffect="non-scaling-stroke"
                />
              );
            }),
    [marcas, resto, foco],
  );
  return (
    <div className="relative overflow-hidden rounded-xl border border-carbon/10 bg-white dark:border-crema/10" onClick={onClick}>
      {/* eslint-disable-next-line @next/next/no-img-element -- blob: o enlace firmado temporal */}
      <img src={src} alt="Documento del gasto" className="block h-auto w-full select-none" draggable={false} />
      {rects.length ? (
        <svg viewBox="0 0 1000 1000" preserveAspectRatio="none" className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden>
          {rects}
        </svg>
      ) : null}
    </div>
  );
}

type Foco = TipoMarca | "ninguno" | null;

/** Los datos marcados: tocar uno lo resalta en la foto; «Sin colores» deja la foto limpia. */
function Leyenda({ marcas, foco, setFoco, resto, setResto, oscuro = false }: {
  marcas: MarcasGasto;
  foco: Foco;
  setFoco: (f: (x: Foco) => Foco) => void;
  resto: boolean;
  setResto: (v: boolean) => void;
  oscuro?: boolean;
}) {
  const presentes = new Set(marcas.m.map(([k]) => k));
  const chips = ORDEN.filter((k) => presentes.has(k));
  return (
    <div className="grid gap-2">
      {chips.length ? (
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Resaltar un dato en la foto">
          {chips.map((k) => (
            <button
              key={k}
              type="button"
              aria-pressed={foco === k}
              onClick={() => setFoco((f) => (f === k ? null : k))}
              className={`inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-xs font-semibold transition-opacity ${
                foco === k
                  ? "border-marino bg-marino text-white dark:border-neon dark:bg-neon dark:text-noche"
                  : oscuro
                    ? "border-crema/25 text-crema"
                    : "border-carbon/15 dark:border-crema/15"
              } ${foco && foco !== k ? "opacity-50" : ""}`}
            >
              <PuntoColor tipo={k} />
              {NOMBRE_MARCA[k]}
            </button>
          ))}
          <button
            type="button"
            aria-pressed={foco === "ninguno"}
            onClick={() => setFoco((f) => (f === "ninguno" ? null : "ninguno"))}
            className={`inline-flex h-8 items-center gap-1.5 rounded-full border border-dashed px-3 text-xs font-semibold ${
              foco === "ninguno"
                ? "border-marino bg-marino text-white dark:border-neon dark:bg-neon dark:text-noche"
                : oscuro
                  ? "border-crema/25 text-crema"
                  : "border-carbon/20 text-carbon-muted dark:border-crema/20 dark:text-crema/70"
            }`}
          >
            Sin colores
          </button>
        </div>
      ) : (
        <p className={`text-xs ${oscuro ? "text-crema/70" : "text-carbon-muted dark:text-crema/60"}`}>No ha sabido situar ningún dato en la foto: revísalo todo a mano.</p>
      )}
      <label className={`inline-flex items-center gap-2 text-xs ${oscuro ? "text-crema/70" : "text-carbon-muted dark:text-crema/60"}`}>
        <input type="checkbox" checked={resto} onChange={(e) => setResto(e.target.checked)} />
        Ver también el resto del texto leído (gris)
      </label>
    </div>
  );
}

// La foto con los recuadros encima y, debajo, la leyenda, que resalta un dato al
// tocarlo. «Ampliar» (o tocar la foto) la abre a pantalla completa con zoom.
export function FotoMarcada({ src, marcas }: { src: string; marcas: MarcasGasto | null }) {
  const [resto, setResto] = useState(false);
  const [foco, setFoco] = useState<Foco>(null);
  const [ampliada, setAmpliada] = useState(false);

  return (
    <div className="grid gap-3">
      {/* En el móvil, la foto recortada (un ticket largo ocuparía toda la pantalla): se toca para verla entera. */}
      <div className="relative max-h-[40svh] cursor-zoom-in overflow-hidden rounded-xl lg:max-h-none">
        <Lienzo src={src} marcas={marcas} resto={resto} foco={foco} onClick={() => setAmpliada(true)} />
        <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-noche/50 to-transparent lg:hidden" />
        <button
          type="button"
          onClick={() => setAmpliada(true)}
          className="absolute right-2 top-2 inline-flex h-10 items-center gap-1.5 rounded-full bg-noche/80 px-3 text-xs font-semibold text-crema shadow-lift backdrop-blur hover:bg-noche"
        >
          <Icon name="fullscreen" className="h-4 w-4" />
          Ampliar
        </button>
      </div>
      {marcas ? <Leyenda marcas={marcas} foco={foco} setFoco={setFoco} resto={resto} setResto={setResto} /> : null}
      {ampliada ? <Ampliada src={src} marcas={marcas} foco={foco} setFoco={setFoco} resto={resto} setResto={setResto} onClose={() => setAmpliada(false)} /> : null}
    </div>
  );
}

/** La foto a pantalla completa: zoom con los botones o con doble toque, y desplazarse arrastrando. */
function Ampliada({
  src,
  marcas,
  foco,
  setFoco,
  resto,
  setResto,
  onClose,
}: {
  src: string;
  marcas: MarcasGasto | null;
  foco: Foco;
  setFoco: (f: (x: Foco) => Foco) => void;
  resto: boolean;
  setResto: (v: boolean) => void;
  onClose: () => void;
}) {
  const [nivel, setNivel] = useState(0);
  const zoom = ZOOM[nivel]!;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
      if (e.key === "+" || e.key === "=") setNivel((n) => Math.min(ZOOM.length - 1, n + 1));
      if (e.key === "-") setNivel((n) => Math.max(0, n - 1));
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  const boton = "grid h-11 w-11 place-items-center rounded-full bg-crema/10 text-crema hover:bg-crema/20 disabled:opacity-30";
  return createPortal(
    <div role="dialog" aria-modal="true" aria-label="Foto del documento ampliada" className="fixed inset-0 z-[100] flex flex-col bg-noche/95 text-crema">
      <div className="flex shrink-0 items-center gap-2 px-4 py-3">
        <button type="button" onClick={() => setNivel((n) => Math.max(0, n - 1))} disabled={nivel === 0} className={boton}>
          <Icon name="minus" className="h-5 w-5" />
          <span className="sr-only">Alejar</span>
        </button>
        <span className="w-14 text-center text-sm font-semibold tabular-nums">{Math.round(zoom * 100)} %</span>
        <button type="button" onClick={() => setNivel((n) => Math.min(ZOOM.length - 1, n + 1))} disabled={nivel === ZOOM.length - 1} className={boton}>
          <Icon name="plus" className="h-5 w-5" />
          <span className="sr-only">Acercar</span>
        </button>
        <span className="ml-2 hidden text-xs text-crema/60 sm:inline">Doble toque para acercar · arrastra para moverte</span>
        <button type="button" onClick={onClose} className={`${boton} ml-auto`}>
          <Icon name="close" className="h-5 w-5" />
          <span className="sr-only">Cerrar</span>
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-auto overscroll-contain px-4">
        <div className="mx-auto" style={{ width: `min(${zoom * 100}%, ${zoom * 900}px)` }} onDoubleClick={() => setNivel((n) => (n === 0 ? 2 : 0))}>
          <Lienzo src={src} marcas={marcas} resto={resto} foco={foco} />
        </div>
      </div>
      {marcas ? (
        <div className="shrink-0 border-t border-crema/10 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3">
          <Leyenda marcas={marcas} foco={foco} setFoco={setFoco} resto={resto} setResto={setResto} oscuro />
        </div>
      ) : null}
    </div>,
    document.body,
  );
}
