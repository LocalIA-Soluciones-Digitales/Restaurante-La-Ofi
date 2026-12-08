import type { Metadata } from "next";
import { ControlGastos, type MesGasto } from "@/components/admin/ControlGastos";
import type { Gasto, ProveedorGasto } from "@/components/admin/GastosPanel";
import { Aviso, Cabecera } from "@/components/admin/ui";
import { listar } from "@/lib/admin/actions";
import { gastosEntre } from "@/lib/admin/gastos-actions";
import { aIndice, fechaValida, hoyMadrid, inicioDeMeses, periodo, sumarDias, ultimosMeses, type TipoPeriodo } from "@/lib/gastos/control";
import type { DatosFiscales } from "@/lib/print/ticket";
import { SITE } from "@/lib/site";

export const metadata: Metadata = { title: "Gastos" };
export const dynamic = "force-dynamic";

const TIPOS: TipoPeriodo[] = ["dia", "semana", "mes"];

/**
 * Control de gastos para el encargado: lo gastado por día, semana y mes, con
 * albaranes leídos por OCR y búsqueda al instante por número o proveedor. Una
 * sola llamada trae el periodo, el anterior y los últimos 12 meses (para la
 * evolución, la bodega y el índice de búsqueda).
 */
export default async function GastosPage({ searchParams }: { searchParams: Promise<{ p?: string; f?: string; mes?: string; abrir?: string }> }) {
  const q = await searchParams;
  const hoy = hoyMadrid();
  const tipo: TipoPeriodo = TIPOS.includes(q.p as TipoPeriodo) ? (q.p as TipoPeriodo) : "mes";
  // ?mes=AAAA-MM: enlaces antiguos de /admin/gastos.
  const fecha = fechaValida(q.f) ? q.f : q.mes && /^\d{4}-(0[1-9]|1[0-2])$/.test(q.mes) ? `${q.mes}-01` : hoy;
  const p = periodo(tipo, fecha);
  const desde = [p.anterior.desde, inicioDeMeses(p.hasta, 12)].sort()[0]!;

  const [r, ajustes] = await Promise.all([
    // Hasta hoy aunque se mire un mes pasado: la búsqueda tiene que encontrar lo último.
    gastosEntre<{ gastos: Gasto[]; proveedores: ProveedorGasto[] }>(desde, p.hasta > hoy ? p.hasta : hoy),
    listar<{ valor: DatosFiscales }>("ajustes", { clave: "fiscal" }),
  ]);

  const cabecera = (
    <Cabecera
      titulo="Gastos"
      texto="Lo que se gasta cada día, semana y mes. Haz una foto al albarán: se lee solo, lo revisas y queda guardado. Busca cualquier albarán por su número o por el proveedor."
    />
  );
  if (!r.ok || !r.data) {
    return (
      <>
        {cabecera}
        <Aviso>{r.ok ? "Sin acceso." : r.error}</Aviso>
      </>
    );
  }

  const todos = r.data.gastos;
  const enRango = (g: Gasto, a: string, b: string) => g.fecha >= a && g.fecha <= b;
  // Con el periodo a medias (esta semana, este mes), se compara con el mismo
  // tramo del anterior: del 1 al 8 de noviembre frente al 1 al 8 de diciembre.
  const pasados = p.dias.filter((d) => d <= hoy).length;
  const parcial = tipo !== "dia" && pasados > 0 && pasados < p.dias.length;
  const antHasta = parcial ? [sumarDias(p.anterior.desde, pasados - 1), p.anterior.hasta].sort()[0]! : p.anterior.hasta;
  const anteriores = todos.filter((g) => enRango(g, p.anterior.desde, antHasta));
  const meses: MesGasto[] = ultimosMeses(p.hasta, 12).map((mes) => {
    const delMes = todos.filter((g) => g.fecha.startsWith(mes));
    return {
      mes,
      total: delMes.reduce((t, g) => t + g.total_centimos, 0),
      bebida: delMes.filter((g) => g.categoria === "bebida").reduce((t, g) => t + g.total_centimos, 0),
      docs: delMes.length,
    };
  });
  const fiscal = ajustes.ok ? (ajustes.data[0]?.valor ?? {}) : {};

  return (
    <>
      {cabecera}
      <ControlGastos
        tipo={tipo}
        fecha={fecha}
        hoy={hoy}
        abrir={q.abrir ?? null}
        gastos={todos.filter((g) => enRango(g, p.desde, p.hasta))}
        anterior={{
          total: anteriores.reduce((t, g) => t + g.total_centimos, 0),
          bebida: anteriores.filter((g) => g.categoria === "bebida").reduce((t, g) => t + g.total_centimos, 0),
          docs: anteriores.length,
          parcial,
        }}
        meses={meses}
        indice={todos.map(aIndice)}
        indiceDesde={desde}
        proveedores={r.data.proveedores}
        propios={{ nombres: [SITE.name, SITE.shortName, ...(fiscal.razon_social ? [fiscal.razon_social] : [])], cif: fiscal.nif ?? null }}
      />
    </>
  );
}
