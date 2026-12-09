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

const boton = "relative inline-flex h-12 w-full items-center justify-center gap-2 overflow-hidden rounded-full px-3 font-semibold transition active:scale-[0.97]";
const botonRojo = "bg-gradient-to-b from-[#ef4a40] to-[var(--rojo)] text-white shadow-[0_10px_30px_-10px_rgb(227_52_43/0.9),inset_0_1px_0_rgb(255_255_255/0.25)] hover:brightness-110";
const botonLinea = "border border-white/25 hover:border-crema hover:bg-white/5";
const enlace = "inline-flex items-center gap-1.5 py-1.5 underline decoration-crema/25 underline-offset-4 transition hover:text-crema hover:decoration-crema";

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

  const faltan = useFaltan(tardeo);
  // Entrada escalonada del texto (escritorio): cada línea un poco después de la anterior.
  const paso = (i: number) => ({ animationDelay: `${300 + i * 70}ms` });
  const entra = "motion-safe:animate-fade-up";

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/80 p-4 backdrop-blur-md motion-safe:animate-fade-in sm:p-6"
      onClick={onClose}
      style={{ ["--rojo" as string]: ROJO }}
    >
      {/* Foco rojo de escenario detrás del aviso. */}
      <span aria-hidden="true" className="pointer-events-none absolute inset-0 bg-[radial-gradient(60%_50%_at_50%_45%,rgb(227_52_43/0.28),transparent_70%)]" />

      <div className="relative max-w-full motion-safe:animate-[tardeo-in_0.8s_cubic-bezier(0.16,1,0.3,1)_both]">
        {/* Halo que respira alrededor de la tarjeta. */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -inset-3 rounded-[2.25rem] bg-[var(--rojo)] opacity-50 blur-2xl motion-safe:animate-[latido_3.6s_ease-in-out_infinite]"
        />
        <div
          ref={ref}
          role="dialog"
          aria-modal="true"
          aria-labelledby="aviso-tardeo-titulo"
          tabIndex={-1}
          onClick={(e) => e.stopPropagation()}
          // Móvil: tan ancha como para que el cartel entero quepa en alto junto a la barra de abajo (9rem).
          className="relative flex w-[min(calc(100vw-2rem),24rem,calc((100svh-2rem-9rem)*0.5625))] flex-col overflow-hidden rounded-3xl bg-[#0d0a09] text-crema ring-1 ring-[rgb(227_52_43/0.45)] lg:h-[min(86svh,44rem)] lg:w-auto lg:max-w-[calc(100vw-3rem)] lg:flex-row"
        >
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="absolute right-2.5 top-2.5 z-20 grid h-9 w-9 place-items-center rounded-full bg-black/60 text-crema ring-1 ring-white/20 backdrop-blur transition duration-300 hover:rotate-90 hover:bg-[var(--rojo)]"
          >
            <Icon name="close" className="h-4 w-4" />
          </button>

          {/* El cartel entero, a su medida exacta (9:16): sin recortes ni bandas. */}
          <div className="relative aspect-[9/16] w-full shrink-0 overflow-hidden bg-black lg:h-full lg:w-auto">
            <Image
              src={cartel}
              alt="Cartel del Tardeo de cuadrillas Pre-Navidad en La Ofi, sábado 19 de diciembre de 17:00 a 23:30, con Edu & Tara, The Art DJ's"
              fill
              priority
              placeholder="blur"
              sizes="(min-width: 1024px) 28rem, 24rem"
              className="object-cover motion-safe:animate-[cartel-in_1.1s_cubic-bezier(0.16,1,0.3,1)_0.15s_both]"
            />
            {/* Reflejo de foco que cruza el cartel cada pocos segundos. */}
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 left-0 w-1/3 -translate-x-[130%] bg-gradient-to-r from-transparent via-white/25 to-transparent mix-blend-overlay motion-safe:animate-[brillo_6s_ease-in-out_1.2s_infinite]"
            />
            {/* Viñeta suave para asentar el cartel en la tarjeta. */}
            <span aria-hidden="true" className="pointer-events-none absolute inset-0 shadow-[inset_0_0_60px_rgb(0_0_0/0.55)]" />
          </div>

          <div className="relative flex min-h-0 flex-col lg:w-[26rem] lg:flex-none">
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 hidden bg-[radial-gradient(120%_60%_at_100%_0%,rgb(227_52_43/0.22),transparent_60%)] lg:block"
            />
            {/* En el móvil el cartel ya lo cuenta todo: el texto queda para lectores de pantalla. */}
            <div className="relative min-h-0 flex-1 overflow-y-auto [scrollbar-width:none] max-lg:sr-only lg:px-10 lg:pb-6 lg:pt-10">
              <p style={paso(0)} className={`${entra} flex items-center gap-2 text-[0.7rem] font-bold uppercase tracking-[0.2em] text-[var(--rojo)]`}>
                <Vivo />
                Tardeo · Pre-Navidad
              </p>
              <h2 id="aviso-tardeo-titulo" style={paso(1)} className={`${entra} mt-3 pr-8 font-display text-[2.6rem] leading-[1.05]`}>
                Tardeo de cuadrillas
              </h2>
              <p style={paso(2)} className={`${entra} mt-3 font-display text-2xl italic text-[var(--rojo)]`}>
                Navidad sí, villancicos no.
              </p>

              <ul className="mt-5 grid gap-2 text-[0.95rem]">
                {datos.map((d, i) => (
                  <li key={d.texto} style={paso(3 + i)} className={`${entra} flex items-center gap-2.5`}>
                    <Icon name={d.icono} className="h-4 w-4 shrink-0 text-[var(--rojo)]" />
                    {d.href ? (
                      <a href={d.href} target="_blank" rel="noopener noreferrer" className="underline decoration-crema/25 underline-offset-4 hover:decoration-crema">
                        {d.texto}
                      </a>
                    ) : (
                      <span className={d.icono === "calendar" || d.icono === "tag" ? "font-semibold" : undefined}>{d.texto}</span>
                    )}
                  </li>
                ))}
              </ul>

              <p style={paso(3 + datos.length)} className={`${entra} mt-5 text-[0.95rem] leading-relaxed text-crema/70`}>
                Música toda la tarde y ni un villancico. Aquí se viene a bailar y a beber: junta a tu cuadrilla.
              </p>

              <div style={paso(4 + datos.length)} className={`${entra} mt-6`}>
                <p className="mb-2 text-[0.66rem] font-semibold uppercase tracking-[0.16em] text-crema/50">Faltan</p>
                <Countdown fechaISO={tardeo.fecha} hora={tardeo.hora} compacto />
              </div>
            </div>

            <div className="relative grid shrink-0 gap-2 border-t border-white/10 bg-black/50 px-4 pb-3.5 pt-3 lg:px-10 lg:pb-7 lg:pt-5">
              {/* Móvil: lo que el cartel no dice (precio y cuánto falta), en una línea. */}
              <p className="flex items-center justify-center gap-2 whitespace-nowrap text-[0.66rem] font-bold uppercase tracking-[0.12em] text-crema/80 lg:hidden">
                <Vivo />
                {[precio, faltan].filter(Boolean).join(" · ") || "Sábado 19 · 17:00"}
              </p>
              {inscripcion ? (
                <div className="grid grid-cols-2 gap-2">
                  {inscripcion.reservarHref ? (
                    <Link href={inscripcion.reservarHref} onClick={onClose} className={`${boton} ${botonRojo}`}>
                      <Brillo />
                      <Icon name="users" className="h-4 w-4" />
                      Apuntarme
                    </Link>
                  ) : null}
                  <Link href={inscripcion.verHref} onClick={onClose} className={`${boton} ${botonLinea} group ${inscripcion.reservarHref ? "" : "col-span-2"}`}>
                    <span className="whitespace-nowrap">Ver el evento</span>
                    <Icon name="arrow" className="hidden h-4 w-4 transition-transform group-hover:translate-x-1 sm:block" />
                  </Link>
                </div>
              ) : (
                <button type="button" onClick={() => void avisarCuadrilla(null)} className={`${boton} ${botonRojo}`}>
                  <Brillo />
                  <Icon name="whatsapp" className="h-4 w-4" />
                  Avisar a la cuadrilla
                </button>
              )}
              <div className="flex flex-wrap items-center justify-center gap-x-4 text-[0.8rem] text-crema/70 lg:text-sm">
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
    </div>
  );
}

/** Punto rojo «en directo». */
function Vivo() {
  return (
    <span aria-hidden="true" className="relative flex h-2 w-2 shrink-0">
      <span className="absolute inline-flex h-full w-full rounded-full bg-[var(--rojo)] opacity-75 motion-safe:animate-ping" />
      <span className="relative inline-flex h-2 w-2 rounded-full bg-[var(--rojo)]" />
    </span>
  );
}

/** Destello que cruza el botón principal de vez en cuando. */
function Brillo() {
  return (
    <span
      aria-hidden="true"
      className="pointer-events-none absolute inset-y-0 left-0 w-1/3 -translate-x-[130%] bg-gradient-to-r from-transparent via-white/40 to-transparent motion-safe:animate-[brillo_4.5s_ease-in-out_2s_infinite]"
    />
  );
}

/** «Faltan 9 d 21 h» hasta que empiece; el mismo día, «Hoy a las 17:00» y luego «En marcha». */
function useFaltan(tardeo: Tardeo) {
  const [ahora, setAhora] = useState<number | null>(null);
  useEffect(() => {
    setAhora(Date.now());
    const id = window.setInterval(() => setAhora(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, []);
  if (ahora === null) return null;
  // Hora de Madrid en diciembre: UTC+1.
  const ms = Date.parse(`${tardeo.fecha}T${tardeo.hora}:00+01:00`) - ahora;
  if (ms <= 0) return "En marcha";
  const dias = Math.floor(ms / 86_400_000);
  const horas = Math.floor((ms / 3_600_000) % 24);
  if (dias === 0 && horas < 12) return `Hoy a las ${tardeo.hora}`;
  return dias > 0 ? `Faltan ${dias} d ${horas} h` : `Faltan ${horas} h`;
}
