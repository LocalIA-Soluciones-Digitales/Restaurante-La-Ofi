import { describe, expect, it } from "vitest";
import { conciliar, periodoPorDefecto, queCuentan, type DocGasto } from "./conciliar";

const alb = (id: string, fecha: string, numero: string, euros: number, proveedor = "Distribuciones Prueba S.L."): DocGasto => ({
  id,
  fecha,
  tipo: "albaran",
  proveedor,
  cif: proveedor.startsWith("Distribuciones") ? "B48765242" : null,
  numero,
  total_centimos: Math.round(euros * 100),
});

const gastos = [
  alb("a1", "2026-11-03", "26-00/12001", 120.5),
  alb("a2", "2026-11-15", "26-00/12210", 80),
  alb("a3", "2026-11-28", "26-00/12400", 99.5),
  alb("x1", "2026-11-10", "A/55", 40, "Otro Proveedor"),
  alb("a4", "2026-12-02", "26-00/12600", 10),
];
const factura = { id: "f1", proveedor: "DISTRIBUCIONES PRUEBA, S.L.", cif: "B48765242", total_centimos: 30000, agrupa_desde: "2026-11-01", agrupa_hasta: "2026-11-30" };

describe("factura de fin de mes", () => {
  it("el periodo por defecto: el mes anterior si es de los primeros días, si no el suyo", () => {
    expect(periodoPorDefecto("2026-12-01")).toEqual({ desde: "2026-11-01", hasta: "2026-11-30" });
    expect(periodoPorDefecto("2026-11-30")).toEqual({ desde: "2026-11-01", hasta: "2026-11-30" });
    expect(periodoPorDefecto("2027-01-05")).toEqual({ desde: "2026-12-01", hasta: "2026-12-31" });
  });

  it("suma los albaranes del proveedor en el periodo y dice si cuadra", () => {
    const c = conciliar(factura, gastos);
    expect(c.albaranes.map((a) => a.id)).toEqual(["a1", "a2", "a3"]);
    expect(c).toMatchObject({ suma: 30000, diferencia: 0, cuadra: true, sinApuntar: [] });
    expect(conciliar({ ...factura, total_centimos: 31250 }, gastos)).toMatchObject({ diferencia: 1250, cuadra: false });
  });

  it("con el texto de la factura: qué albaranes salen en ella y cuáles faltan por apuntar", () => {
    const texto = ["Albarán 26-00/12001 03/11/2026 120,50", "Albarán 26-00/12210 15/11/2026 80,00", "Albarán 26-00/12333 20/11/2026 12,50", "TOTAL 312,50"];
    const c = conciliar({ ...factura, total_centimos: 31250 }, gastos, texto);
    expect(c.albaranes.map((a) => [a.id, a.enFactura])).toEqual([
      ["a1", true],
      ["a2", true],
      ["a3", false],
    ]);
    expect(c.sinApuntar).toEqual(["26-00/12333"]);
  });

  it("no junta las facturas sueltas del proveedor, solo sus albaranes", () => {
    const facturaSuelta = { ...alb("f0", "2026-11-20", "F3839", 50), tipo: "factura" };
    expect(conciliar(factura, [...gastos, facturaSuelta]).albaranes.map((a) => a.id)).toEqual(["a1", "a2", "a3"]);
  });

  it("las facturas que juntan albaranes no se suman al gasto", () => {
    const f = { ...alb("f1", "2026-11-30", "F-11", 300), tipo: "factura", agrupa_desde: "2026-11-01", agrupa_hasta: "2026-11-30" };
    expect(queCuentan([...gastos, f]).map((g) => g.id)).not.toContain("f1");
  });
});
