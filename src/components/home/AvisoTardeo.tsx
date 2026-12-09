"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Countdown } from "@/components/eventos/Countdown";
import { Icon } from "@/components/ui/Icon";
import { PromoGinebraAviso } from "@/components/home/PromoGinebraAviso";
import { useDialogA11y } from "@/hooks/useDialogA11y";
import { formatCentimos } from "@/lib/format";
import { SITE } from "@/lib/site";
import cartel from "../../../public/images/promo/tardeo-navidad.webp";

const CLAVE = "laofi-aviso-tardeo-2026";
// El rojo del cartel: el aviso se viste como él, no con la paleta crema de la web.
const ROJO = "#E3342B";

const TEXTO_COMPARTIR =
  "Tardeo de cuadrillas Pre-Navidad en La Ofi 🎸 Sábado 19 de diciembre, de 17:00 a 23:30, con Edu & Tara (The Art DJ's). Navidad sí, villancicos no.";

type Tardeo = { slug: string; fecha: string; hora: string; fin: string };
/** Con el evento dado de alta en la base: su ficha y, si quedan plazas, «Apuntarme». */
type Inscripcion = { verHref: string; reservarHref: string | null };

/**
 * Aviso emergente del Tardeo de cuadrillas Pre-Navidad (sábado 19/12/2026, 17:00–23:30,
 * Edu & Tara · The Art DJ's), vestido como su cartel. Funciona como AvisoEvento (el del
 * «Vermuteo y tardeo»): sale al entrar, una vez por sesión, nunca al reservar ni en la
 * ficha del propio evento, y con el evento en la base lleva «Apuntarme» y «Ver el evento».
 * Cuando el tardeo se acaba, en su lugar sale el pack de ginebra (`ginebraDespues`).
 */
export function AvisoTardeo({
  tardeo,
  anunciado,
  precioCentimos,
  inscripcion,
  ginebraDespues,
}: {
  tardeo: Tardeo;
  /** false: quitado el «Anunciar» en el panel. No sale, pero tampoco la ginebra hasta que acabe. */
  anunciado: boolean;
  precioCentimos: number | null;
  inscripcion: Inscripcion | null;
  ginebraDespues: boolean;
}) {
  const [abierto, setAbierto] = useState(false);
  const [acabado, setAcabado] = useState(false);
  const pathname = usePathname();

  useEffect(() => {
    // La página puede venir de caché de antes del tardeo: la hora la manda el navegador.
    if (Date.now() >= Date.parse(tardeo.fin)) return setAcabado(true);
    if (!anunciado) return;
    if (pathname.includes(`/eventos/${tardeo.slug}`) || pathname.includes("/reservar") || pathname.includes("/vinos/encargar")) return;
    try {
      if (sessionStorage.getItem(CLAVE) === "1") return;
    } catch {
      // Sin almacenamiento (navegación privada estricta): se enseña igual.
    }
    // Como AvisoEvento: espera a que suba la cortina de la intro, si la hay.
    const intro = document.getElementById("intro-ofi");
    const conIntro = !!intro && window.getComputedStyle(intro).display !== "none";
    const abrirEn = conIntro ? 3300 : performance.now() + 1200;
    const t = window.setTimeout(() => setAbierto(true), Math.max(0, abrirEn - performance.now()));
    return () => window.clearTimeout(t);
    // Solo al entrar: cambiar de página no lo vuelve a abrir.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (acabado) return ginebraDespues ? <PromoGinebraAviso /> : null;
  if (!abierto) return null;
  const cerrar = () => {
    setAbierto(false);
    try {
      sessionStorage.setItem(CLAVE, "1");
    } catch {
      // Sin almacenamiento: volverá a salir al recargar.
    }
  };
  return <Dialogo tardeo={tardeo} precioCentimos={precioCentimos} inscripcion={inscripcion} onClose={cerrar} />;
}

/** .ics para el calendario del móvil (hora de Madrid). */
function descargarCalendario() {
  const ics = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//La Ofi//Tardeo//ES",
    "BEGIN:VEVENT",
    "UID:tardeo-navidad-2026@laofi",
    "DTSTAMP:20261209T000000Z",
    "DTSTART;TZID=Europe/Madrid:20261219T170000",
    "DTEND;TZID=Europe/Madrid:20261219T233000",
    "SUMMARY:Tardeo de cuadrillas Pre-Navidad · La Ofi",
    "DESCRIPTION:Edu & Tara (The Art DJ's). Navidad sí\\, villancicos no.",
    `LOCATION:La Ofi\\, ${SITE.address.street}\\, ${SITE.address.postalCode} ${SITE.address.locality}`,
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");
  const url = URL.createObjectURL(new Blob([ics], { type: "text/calendar;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = "tardeo-la-ofi.ics";
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function avisarCuadrilla(ruta: string | null) {
  const url = `${window.location.origin}${ruta ?? ""}`;
  if (navigator.share) {
    try {
      await navigator.share({ title: "Tardeo de cuadrillas · La Ofi", text: TEXTO_COMPARTIR, url });
      return;
    } catch (e) {
      if ((e as Error).name === "AbortError") return;
    }
  }
  window.open(`https://wa.me/?text=${encodeURIComponent(`${TEXTO_COMPARTIR} ${url}`)}`, "_blank", "noopener,noreferrer");
}

const boton = "inline-flex h-12 w-full items-center justify-center gap-2 rounded-full px-3 font-semibold transition active:scale-[0.98]";
const botonRojo = "bg-[var(--rojo)] text-white shadow-[0_10px_30px_-10px_rgb(227_52_43/0.8)] hover:brightness-110";
const botonLinea = "border border-white/25 hover:border-crema hover:bg-white/5";
const enlace = "inline-flex items-center gap-1.5 py-1 underline decoration-crema/25 underline-offset-4 transition hover:text-crema hover:decoration-crema";

function Dialogo({
  tardeo,
  precioCentimos,
  inscripcion,
  onClose,
}: {
  tardeo: Tardeo;
  precioCentimos: number | null;
  inscripcion: Inscripcion | null;
  onClose: () => void;
}) {
  const ref = useDialogA11y<HTMLDivElement>(onClose);

  const precio = precioCentimos === null ? null : precioCentimos === 0 ? "Entrada libre" : formatCentimos(precioCentimos);
  const datos: { icono: "calendar" | "clock" | "music" | "pin" | "tag"; texto: string; href?: string }[] = [
    { icono: "calendar", texto: "Sábado 19 de diciembre" },
    { icono: "clock", texto: "De 17:00 a 23:30" },
    { icono: "music", texto: "Edu & Tara · The Art DJ's" },
    { icono: "pin", texto: "La Ofi · Edificio 502", href: SITE.maps.directions },
    ...(precio ? [{ icono: "tag" as const, texto: precio }] : []),
  ];

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm motion-safe:animate-fade-in sm:p-6" onClick={onClose}>
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby="aviso-tardeo-titulo"
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        style={{ ["--rojo" as string]: ROJO }}
        className="relative flex max-h-[min(90svh,46rem)] w-[clamp(19rem,calc(52svh*0.5625),24rem)] max-w-full flex-col overflow-hidden rounded-3xl bg-[#0d0a09] text-crema shadow-[0_0_0_1px_rgb(227_52_43/0.35),0_30px_100px_-20px_rgb(227_52_43/0.45)] motion-safe:animate-fade-up lg:h-[min(86svh,44rem)] lg:max-h-none lg:w-auto lg:max-w-[calc(100vw-3rem)] lg:flex-row"
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Cerrar"
          className="absolute right-3 top-3 z-20 grid h-9 w-9 place-items-center rounded-full bg-black/60 text-crema ring-1 ring-white/15 backdrop-blur transition-colors hover:bg-[var(--rojo)]"
        >
          <Icon name="close" className="h-4 w-4" />
        </button>

        {/* El cartel entero, sin recortar: en el móvil arriba (hasta media pantalla, con el
            sobrante relleno del propio cartel difuminado); en escritorio, columna a todo el alto. */}
        <div className="relative isolate aspect-[9/16] max-h-[48svh] w-full shrink-0 overflow-hidden bg-black lg:h-full lg:max-h-none lg:w-auto">
          <Image src={cartel} alt="" aria-hidden="true" fill sizes="24rem" className="-z-10 scale-150 object-cover blur-3xl brightness-50 saturate-150" />
          <Image
            src={cartel}
            alt="Cartel del Tardeo de cuadrillas Pre-Navidad en La Ofi, sábado 19 de diciembre de 17:00 a 23:30, con Edu & Tara, The Art DJ's"
            fill
            priority
            placeholder="blur"
            sizes="(min-width: 1024px) 28rem, 24rem"
            className="object-contain motion-safe:animate-[cartel-in_0.9s_cubic-bezier(0.16,1,0.3,1)_both]"
          />
          <span aria-hidden="true" className="pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-gradient-to-b from-transparent to-[#0d0a09] lg:hidden" />
        </div>

        <div className="relative flex min-h-0 flex-1 flex-col lg:w-[26rem] lg:flex-none">
          {/* Brillo rojo de fondo, como la luz del escenario. */}
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-[radial-gradient(120%_60%_at_100%_0%,rgb(227_52_43/0.22),transparent_60%)]"
          />
          <div className="relative min-h-0 flex-1 overflow-y-auto px-5 pb-3 pt-3 [scrollbar-width:none] lg:px-10 lg:pb-6 lg:pt-10">
            <p className="flex items-center gap-2 text-[0.7rem] font-bold uppercase tracking-[0.2em] text-[var(--rojo)]">
              <span aria-hidden="true" className="relative flex h-2 w-2">
                <span className="absolute inline-flex h-full w-full rounded-full bg-[var(--rojo)] opacity-75 motion-safe:animate-ping" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-[var(--rojo)]" />
              </span>
              Tardeo · Pre-Navidad
            </p>
            <h2 id="aviso-tardeo-titulo" className="mt-2 font-display text-[1.75rem] leading-[1.05] lg:mt-3 lg:pr-8 lg:text-[2.6rem]">
              Tardeo de cuadrillas
            </h2>
            <p className="mt-1.5 font-display text-lg italic text-[var(--rojo)] lg:mt-3 lg:text-2xl">Navidad sí, villancicos no.</p>

            <ul className="mt-4 grid gap-1.5 text-[0.95rem] lg:mt-5 lg:gap-2">
              {datos.map((d) => (
                <li key={d.texto} className="flex items-center gap-2.5">
                  <Icon name={d.icono} className="h-4 w-4 shrink-0 text-[var(--rojo)]" />
                  {d.href ? (
                    <a href={d.href} target="_blank" rel="noopener noreferrer" className="underline decoration-crema/25 underline-offset-4 hover:decoration-crema">
                      {d.texto}
                    </a>
                  ) : (
                    <span className={d.icono === "calendar" ? "font-semibold" : undefined}>{d.texto}</span>
                  )}
                </li>
              ))}
            </ul>

            <p className="mt-5 hidden text-[0.95rem] leading-relaxed text-crema/70 lg:block">
              Música toda la tarde y ni un villancico. Aquí se viene a bailar y a beber: junta a tu cuadrilla.
            </p>

            <div className="mt-5 lg:mt-6">
              <p className="mb-2 text-[0.66rem] font-semibold uppercase tracking-[0.16em] text-crema/50">Faltan</p>
              <Countdown fechaISO={tardeo.fecha} hora={tardeo.hora} compacto />
            </div>
          </div>

          <div className="relative grid shrink-0 gap-2 border-t border-white/10 bg-black/40 px-5 pb-4 pt-3 lg:px-10 lg:pb-7 lg:pt-5">
            {inscripcion ? (
              <div className="grid grid-cols-2 gap-2.5">
                {inscripcion.reservarHref ? (
                  <Link href={inscripcion.reservarHref} onClick={onClose} className={`${boton} ${botonRojo}`}>
                    <Icon name="users" className="h-4 w-4" />
                    Apuntarme
                  </Link>
                ) : null}
                <Link href={inscripcion.verHref} onClick={onClose} className={`${boton} ${botonLinea} ${inscripcion.reservarHref ? "" : "col-span-2"}`}>
                  <span className="whitespace-nowrap">Ver el evento</span>
                  <Icon name="arrow" className="hidden h-4 w-4 sm:block" />
                </Link>
              </div>
            ) : (
              <button type="button" onClick={() => void avisarCuadrilla(null)} className={`${boton} ${botonRojo}`}>
                <Icon name="whatsapp" className="h-4 w-4" />
                Avisar a la cuadrilla
              </button>
            )}
            <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-sm text-crema/70">
              {inscripcion ? (
                <button type="button" onClick={() => void avisarCuadrilla(inscripcion.verHref)} className={enlace}>
                  <Icon name="whatsapp" className="h-3.5 w-3.5" />
                  Avisar a la cuadrilla
                </button>
              ) : null}
              <button type="button" onClick={descargarCalendario} className={enlace}>
                <Icon name="calendar" className="h-3.5 w-3.5" />
                Al calendario
              </button>
              {inscripcion ? null : (
                <a href={SITE.maps.directions} target="_blank" rel="noopener noreferrer" className={enlace}>
                  <Icon name="pin" className="h-3.5 w-3.5" />
                  Cómo llegar
                </a>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
