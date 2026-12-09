import type { Metadata, Viewport } from "next";
import { Figtree, Fraunces } from "next/font/google";
import { notFound } from "next/navigation";
import { AvisoEvento, type AvisoEventoDatos } from "@/components/eventos/AvisoEvento";
import { AvisoTardeo } from "@/components/home/AvisoTardeo";
import { PromoGinebraAviso } from "@/components/home/PromoGinebraAviso";
import { Footer } from "@/components/layout/Footer";
import { Header } from "@/components/layout/Header";
import { ReservarFlotante } from "@/components/layout/ReservarFlotante";
import { mainNav, primaryNav } from "@/components/layout/nav";
import { JsonLd } from "@/components/ui/JsonLd";
import { getDictionary } from "@/i18n/dictionaries";
import { IS_DEMO, SITE_URL } from "@/lib/env";
import { resolverHorario } from "@/lib/horario";
import { ENABLED_LOCALES, HTML_LANG, href, isEnabledLocale } from "@/lib/i18n";
import { PACK_GINEBRA, PROXIMAMENTE, TARDEO_NAVIDAD } from "@/lib/lanzamiento";
import { restaurantJsonLd } from "@/lib/restaurant/jsonld";
import { getCierres, getEventos, getHorario } from "@/lib/restaurant/queries";
import type { Evento } from "@/lib/restaurant/types";
import { getTitularResuelto } from "@/lib/restaurant/titular";
import { SITE } from "@/lib/site";
import "../../globals.css";

const display = Fraunces({
  subsets: ["latin"],
  variable: "--font-display",
  display: "swap",
  // Cursiva real para los acentos editoriales (sin eje óptico: pesa la mitad).
  style: ["normal", "italic"],
});

const sans = Figtree({
  subsets: ["latin"],
  variable: "--font-sans",
  display: "swap",
});

// Sin `dynamicParams = false`: con él, la revalidación bajo demanda desde /admin
// deja las páginas en 404 (NoFallbackError de Next 15). Un idioma no publicado ya
// da 404 abajo (isEnabledLocale) y el middleware lo redirige antes.

export function generateStaticParams() {
  return ENABLED_LOCALES.map((locale) => ({ locale }));
}

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: `${SITE.name} — ${SITE.tagline} · Derio`,
    template: `%s · ${SITE.name}`,
  },
  description: SITE.description,
  applicationName: SITE.name,
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  themeColor: "#FAF5EC",
  width: "device-width",
  initialScale: 1,
};

export default async function LocaleLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!isEnabledLocale(locale)) notFound();

  const t = getDictionary(locale);
  const items = mainNav(locale, t);
  // Los eventos van también en la demo: el aviso es contenido real que publica Carlos.
  const [horarioBd, cierres, titular, eventos] = await Promise.all(
    IS_DEMO ? [null, null, null, getEventos()] : [getHorario(), getCierres(), getTitularResuelto(), getEventos()],
  );
  const horario = IS_DEMO ? null : resolverHorario(horarioBd, cierres);
  const aviso = eventoParaAviso(eventos);
  const tardeo = tardeoParaAviso(eventos);

  // Mientras reservar mesa es «Próximamente», el botón principal lleva a pedir para llevar.
  const cta = PROXIMAMENTE.reservas
    ? { href: href(locale, "/pedir"), corto: "Para llevar", largo: "Pedir para llevar", icono: "bag" as const }
    : { href: href(locale, "/reservar"), corto: t.cta.reservar, largo: t.cta.reservarMesa, icono: "calendar" as const };

  return (
    // suppressHydrationWarning: el script de IntroOfi marca <html> con «intro-vista» antes de hidratar.
    <html lang={HTML_LANG[locale]} className={`${display.variable} ${sans.variable}`} suppressHydrationWarning>
      <body className="flex min-h-screen flex-col">
        <a
          href="#contenido"
          className="sr-only z-50 rounded-md bg-carbon px-5 py-3 text-crema focus:not-sr-only focus:fixed focus:left-4 focus:top-4"
        >
          {t.common.saltarContenido}
        </a>
        {horario ? <JsonLd data={restaurantJsonLd(horario.semana, horario.cierres, titular?.email ?? null)} /> : null}
        <Header
          homeHref={href(locale)}
          reservarHref={cta.href}
          ctaIcono={cta.icono}
          items={items}
          primary={primaryNav(locale, t)}
          phoneHref={SITE.phone.href}
          phoneDisplay={SITE.phone.display}
          labels={{
            reservar: cta.corto,
            llamar: t.cta.llamar,
            abrirMenu: t.cta.abrirMenu,
            cerrarMenu: t.cta.cerrarMenu,
          }}
        />
        {/* tabIndex -1: el enlace «Saltar al contenido» mueve el foco aquí también en Safari. */}
        <main id="contenido" tabIndex={-1} className="flex-1 focus:outline-none">
          {children}
        </main>
        <Footer locale={locale} items={items} />
        <ReservarFlotante href={cta.href} label={cta.largo} />
        {tardeo && (tardeo.anunciado || !aviso) ? (
          <AvisoTardeo
            tardeo={tardeo.config}
            anunciado={tardeo.anunciado}
            precioCentimos={tardeo.evento?.precio_centimos ?? null}
            inscripcion={
              tardeo.evento
                ? {
                    verHref: href(locale, `/eventos/${tardeo.evento.slug}`),
                    reservarHref: tardeo.evento.estado === "proximo" ? href(locale, `/reservar?espacio=evento&evento=${tardeo.evento.slug}`) : null,
                  }
                : null
            }
            ginebraDespues={PACK_GINEBRA}
          />
        ) : aviso ? (
          <AvisoEvento
            evento={aviso}
            verHref={href(locale, `/eventos/${aviso.slug}`)}
            reservarHref={href(locale, `/reservar?espacio=evento&evento=${aviso.slug}`)}
            agendaHref={href(locale, "/eventos")}
          />
        ) : PACK_GINEBRA ? (
          <PromoGinebraAviso />
        ) : null}
      </body>
    </html>
  );
}

/**
 * El Tardeo de Navidad (TARDEO_NAVIDAD) con su aviso propio, con el cartel del local. Si su
 * evento está en la base, manda el panel: sale mientras siga «Anunciado» (y con él,
 * «Apuntarme»); si aún no está, sale igual, sin inscripción. Hasta que se acabe, el pack de
 * ginebra no sale aunque Carlos le quite el «Anunciar» (sin aviso, o el de otro evento).
 * Que se haya acabado lo mira AvisoTardeo en el navegador (la página puede venir de caché):
 * entonces enseña el pack de ginebra.
 */
function tardeoParaAviso(eventos: Evento[] | null) {
  const config = TARDEO_NAVIDAD;
  if (!config || Date.now() >= Date.parse(config.fin)) return null;
  const evento = (eventos ?? []).find((e) => e.slug === config.slug) ?? null;
  const anunciado = !evento || (evento.aviso_web === true && (evento.estado === "proximo" || evento.estado === "agotado"));
  return { config, evento, anunciado };
}

/**
 * El evento que Carlos ha elegido anunciar al entrar (si marca varios, el más
 * cercano: los eventos ya vienen por fecha). Las imágenes van en orden: portada,
 * los carteles de cada parte del programa y la galería, sin repetir.
 */
function eventoParaAviso(eventos: Evento[] | null): AvisoEventoDatos | null {
  const e = (eventos ?? []).find((x) => x.aviso_web === true && (x.estado === "proximo" || x.estado === "agotado"));
  if (!e) return null;
  const programa = e.programa ?? [];
  const media: AvisoEventoDatos["media"] = [];
  const anadir = (m: AvisoEventoDatos["media"][number]) => {
    if (!media.some((x) => x.url === m.url)) media.push(m);
  };
  if (e.imagen_url) anadir({ tipo: "imagen", url: e.imagen_url });
  for (const p of programa) if (p.imagen) anadir({ tipo: "imagen", url: p.imagen });
  for (const m of e.media ?? []) anadir(m);
  return {
    id: e.id,
    slug: e.slug,
    titulo: e.titulo,
    tipo: e.tipo,
    descripcion: e.descripcion,
    fecha: e.fecha,
    hora: e.hora,
    precioCentimos: e.precio_centimos,
    reservable: e.estado === "proximo",
    media,
    programa,
  };
}
