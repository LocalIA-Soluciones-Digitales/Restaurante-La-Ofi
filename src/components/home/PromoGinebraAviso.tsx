"use client";

import Image from "next/image";
import { useEffect, useState } from "react";
import { Icon } from "@/components/ui/Icon";
import { useDialogA11y } from "@/hooks/useDialogA11y";
import { formatearFechaLarga, hoyEnMadrid } from "@/lib/format";
import { reservarPackGinebra } from "@/lib/pack-ginebra/actions";
import { SITE } from "@/lib/site";
import foto from "../../../public/images/promo/pack-ginebra.webp";

const CLAVE = "laofi-aviso-ginebra";
const campo = "h-12 w-full rounded-xl border border-carbon/15 bg-white px-4 text-base text-carbon focus:border-marino focus:outline-none";
// Se recoge durante las Navidades (hasta Reyes): igual que el tope fijo en la RPC
// (laofi_crear_pack_ginebra, 20261130130000). Lo que de verdad lo corta son las existencias.
const RECOGIDA_HASTA = "2027-01-06";

/**
 * Aviso emergente del pack de Navidad (ginebra Le Tribute + 6 tónicas, edición limitada):
 * sale nada más entrar en la web, una vez por sesión del navegador (como AvisoEvento).
 * Si ya hay un evento anunciado al entrar, ese manda y este no se enseña (un aviso cada vez).
 */
export function PromoGinebraAviso() {
  const [abierto, setAbierto] = useState(false);

  useEffect(() => {
    try {
      if (sessionStorage.getItem(CLAVE) === "1") return;
    } catch {
      // Sin almacenamiento (navegación privada estricta): se enseña igual.
    }
    const intro = document.getElementById("intro-ofi");
    const conIntro = !!intro && window.getComputedStyle(intro).display !== "none";
    const abrirEn = conIntro ? 3300 : performance.now() + 1200;
    const t = window.setTimeout(() => setAbierto(true), Math.max(0, abrirEn - performance.now()));
    return () => window.clearTimeout(t);
  }, []);

  if (!abierto) return null;
  const cerrar = () => {
    setAbierto(false);
    try {
      sessionStorage.setItem(CLAVE, "1");
    } catch {
      // Sin almacenamiento: volverá a salir al recargar.
    }
  };
  return <Dialogo onClose={cerrar} />;
}

type Paso = "info" | "form" | "ok";

function Dialogo({ onClose }: { onClose: () => void }) {
  const ref = useDialogA11y<HTMLDivElement>(onClose);
  const [paso, setPaso] = useState<Paso>("info");
  const [f, setF] = useState({ nombre: "", telefono: "", email: "", cantidad: 1, recogida: "", web: "" });
  const [minFecha, setMinFecha] = useState<string | undefined>(undefined);
  useEffect(() => setMinFecha(hoyEnMadrid()), []);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [numero, setNumero] = useState<number | null>(null);
  const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-carbon/60 p-4 backdrop-blur-sm motion-safe:animate-fade-in sm:p-6" onClick={onClose}>
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby="aviso-ginebra-titulo"
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        className="relative flex max-h-[92svh] w-[27rem] max-w-full flex-col overflow-hidden rounded-3xl bg-crema text-carbon shadow-[0_30px_90px_-20px_rgb(34_30_26/0.6)] motion-safe:animate-fade-up"
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Cerrar"
          className="absolute right-3 top-3 z-20 grid h-9 w-9 place-items-center rounded-full bg-carbon/55 text-crema backdrop-blur transition-colors hover:bg-carbon"
        >
          <Icon name="close" className="h-4 w-4" />
        </button>

        {/* El pack entero (botella + las 6 tónicas): aspect-ratio, no una altura fija, para
            que no se recorte raro si el diálogo acaba siendo más estrecho. Se encoge en el
            paso del formulario para dejar sitio a los campos. */}
        <div className={`relative w-full shrink-0 bg-carbon transition-[height] ${paso === "form" ? "h-28" : "aspect-[5/4]"}`}>
          <Image src={foto} alt="" fill sizes="27rem" placeholder="blur" className="object-cover" />
          <span aria-hidden="true" className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-b from-transparent to-crema" />
        </div>

        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-5 pb-5 pt-5 [scrollbar-width:none] sm:px-7">
          {paso === "ok" ? (
            <div role="status">
              <Icon name="check" className="h-8 w-8 text-ok" />
              <p className="mt-3 font-display text-2xl">¡Pack reservado!</p>
              <p className="mt-2 text-[0.95rem] leading-relaxed text-carbon-muted">
                Nº {numero}. Te esperamos el <span className="font-semibold text-carbon first-letter:uppercase">{formatearFechaLarga(f.recogida)}</span> para
                recogerlo y pagarlo en el local.
              </p>
              <p className="mt-4 text-sm text-carbon-muted">
                ¿Algún cambio? Llámanos al{" "}
                <a href={SITE.phone.href} className="font-semibold text-carbon underline decoration-carbon/30 underline-offset-4">
                  {SITE.phone.display}
                </a>
                .
              </p>
              <button type="button" onClick={onClose} className="btn-primary mt-6 w-full">
                Entendido
              </button>
            </div>
          ) : paso === "form" ? (
            <form
              className="grid gap-3.5"
              onSubmit={async (e) => {
                e.preventDefault();
                setEnviando(true);
                setError(null);
                const r = await reservarPackGinebra(f);
                setEnviando(false);
                if (!r.ok) return setError(r.error);
                setNumero(r.data.numero);
                setPaso("ok");
              }}
            >
              <button type="button" onClick={() => setPaso("info")} className="-mt-1 mb-1 flex items-center gap-1.5 text-sm font-semibold text-carbon-muted hover:text-carbon">
                <Icon name="chevronLeft" className="h-4 w-4" />
                Volver
              </button>
              <h2 className="font-display text-xl">Reserva tu pack</h2>
              <label className="grid gap-1 text-sm">
                <span className="font-semibold">Nombre</span>
                <input required autoComplete="name" value={f.nombre} onChange={(e) => set({ nombre: e.target.value.slice(0, 60) })} className={campo} />
              </label>
              <label className="grid gap-1 text-sm">
                <span className="font-semibold">Teléfono</span>
                <input
                  required
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  minLength={9}
                  value={f.telefono}
                  onChange={(e) => set({ telefono: e.target.value.replace(/[^0-9+ ]/g, "").slice(0, 16) })}
                  className={campo}
                />
              </label>
              <label className="grid gap-1 text-sm">
                <span className="font-semibold">
                  Email <span className="font-normal text-carbon-muted">(opcional)</span>
                </span>
                <input type="email" autoComplete="email" value={f.email} onChange={(e) => set({ email: e.target.value.slice(0, 120) })} className={campo} />
              </label>
              <div className="grid grid-cols-2 gap-3">
                <label className="grid gap-1 text-sm">
                  <span className="font-semibold">Packs</span>
                  <select value={f.cantidad} onChange={(e) => set({ cantidad: Number(e.target.value) })} className={campo}>
                    {[1, 2, 3, 4].map((n) => (
                      <option key={n} value={n}>
                        {n}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="grid gap-1 text-sm">
                  <span className="font-semibold">Día de recogida</span>
                  <input type="date" required min={minFecha} max={RECOGIDA_HASTA} value={f.recogida} onChange={(e) => set({ recogida: e.target.value })} className={campo} />
                </label>
              </div>
              {/* Campo trampa anti-bots: oculto a personas y lectores de pantalla. */}
              <div aria-hidden="true" className="absolute -left-[9999px]">
                <label>
                  Web
                  <input tabIndex={-1} autoComplete="off" value={f.web} onChange={(e) => set({ web: e.target.value })} />
                </label>
              </div>
              {error ? (
                <p role="alert" className="text-sm font-semibold text-terracota">
                  {error}
                </p>
              ) : null}
              <button type="submit" disabled={enviando} className="btn-primary mt-1 w-full">
                {enviando ? "Enviando…" : "Confirmar reserva"}
              </button>
              <p className="text-xs text-carbon-muted">Se paga al recogerlo en el local. Recogida durante toda la Navidad, hasta fin de existencias. Más de 4 packs: llámanos.</p>
            </form>
          ) : (
            <>
              <p className="kicker flex items-center gap-2 text-brasa">
                <Icon name="gift" className="h-3.5 w-3.5" />
                Edición limitada · Navidad
              </p>
              <h2 id="aviso-ginebra-titulo" className="mt-3 font-display text-[1.65rem] leading-tight">
                El pack de Navidad: <em className="text-brasa">Le Tribute</em>
              </h2>
              <p className="mt-3 text-[0.92rem] leading-relaxed text-carbon-muted">
                Una ginebra Le Tribute con sus 6 tónicas, lista para regalar o para abrir en casa estas fiestas.
              </p>
              <p className="mt-5 flex items-baseline gap-2.5 font-display text-carbon">
                <span className="text-4xl font-light tabular-nums">49,90 €</span>
                <span className="text-sm text-carbon-muted">el pack</span>
              </p>
              <p className="mt-2.5 inline-flex w-fit items-center gap-1.5 rounded-full bg-brasa-soft px-3 py-1 text-xs font-semibold text-brasa">
                <Icon name="tag" className="h-3.5 w-3.5" />
                Packs limitados: resérvalo antes de que se agoten
              </p>

              <div className="mt-6 grid gap-2 border-t border-tinta-line pt-5">
                <button type="button" onClick={() => setPaso("form")} className="btn-primary w-full">
                  <Icon name="calendar" className="h-4 w-4" />
                  Reservar y elegir día de recogida
                </button>
                <p className="mt-1 text-center text-sm text-carbon-muted">
                  O llama al{" "}
                  <a href={SITE.phone.href} className="font-semibold text-carbon underline decoration-carbon/30 underline-offset-4">
                    {SITE.phone.display}
                  </a>
                  {SITE.whatsapp ? (
                    <>
                      {" "}
                      ·{" "}
                      <a
                        href={`${SITE.whatsapp.href}?text=${encodeURIComponent("Hola, quiero reservar el pack de Navidad de Le Tribute (ginebra + 6 tónicas)")}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-semibold text-carbon underline decoration-carbon/30 underline-offset-4"
                      >
                        WhatsApp
                      </a>
                    </>
                  ) : null}
                </p>
              </div>
              <p className="mt-3 text-xs text-carbon-muted">Se paga al recogerlo en el local, como los encargos de vino.</p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
