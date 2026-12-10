import { describe, expect, it } from "vitest";
import { buscarEnGastos, fechaValida, moverPeriodo, noCuadra, periodo, ultimosMeses, type GastoIndice } from "./control";

describe("periodos", () => {
  it("día: su anterior es el día de antes", () => {
    const p = periodo("dia", "2026-12-01");
    expect([p.desde, p.hasta]).toEqual(["2026-12-01", "2026-12-01"]);
    expect(p.anterior).toEqual({ desde: "2026-11-30", hasta: "2026-11-30" });
  });

  it("semana: de lunes a domingo, aunque la fecha sea domingo", () => {
    const p = periodo("semana", "2026-12-13"); // domingo
    expect([p.desde, p.hasta]).toEqual(["2026-12-07", "2026-12-13"]);
    expect(p.anterior).toEqual({ desde: "2026-11-30", hasta: "2026-12-06" });
    expect(p.dias).toHaveLength(7);
  });

  it("mes: del 1 al último día, y el anterior entero (también en enero)", () => {
    const p = periodo("mes", "2026-01-20");
    expect([p.desde, p.hasta]).toEqual(["2026-01-01", "2026-01-31"]);
    expect(p.anterior).toEqual({ desde: "2025-12-01", hasta: "2025-12-31" });
    expect(periodo("mes", "2028-02-10").dias).toHaveLength(29);
  });

  it("mover un periodo adelante y atrás", () => {
    expect(moverPeriodo("dia", "2026-12-31", 1)).toBe("2027-01-01");
    expect(moverPeriodo("semana", "2026-12-08", -1)).toBe("2026-12-01");
    expect(moverPeriodo("mes", "2026-03-31", -1)).toBe("2026-02-01");
  });

  it("últimos 12 meses, del más antiguo al actual", () => {
    const m = ultimosMeses("2026-12-08", 12);
    expect(m[0]).toBe("2026-01");
    expect(m[11]).toBe("2026-12");
  });

  it("valida fechas", () => {
    expect(fechaValida("2026-02-30")).toBe(false);
    expect(fechaValida("2026-02-28")).toBe(true);
    expect(fechaValida("hoy")).toBe(false);
  });
});

describe("búsqueda", () => {
  const g = (id: string, proveedor: string, numero: string | null, fecha = "2026-12-01", cif: string | null = null): GastoIndice => ({
    id,
    fecha,
    tipo: "albaran",
    proveedor,
    numero,
    cif,
    categoria: "bebida",
    total_centimos: 1000,
  });
  const lista = [
    g("1", "Bodegas Muga", "A / 129", "2026-11-01"),
    g("2", "Makro Bilbao", "12900", "2026-12-02"),
    g("3", "Distribuciones Señorío", "77-1", "2026-12-03", "B95123456"),
    g("4", "Bodegas Muga", "A-130", "2026-12-04"),
  ];

  it("por número, sin importar barras, guiones o espacios", () => {
    expect(buscarEnGastos(lista, "a129").map((x) => x.id)).toEqual(["1"]);
    expect(buscarEnGastos(lista, "A/130").map((x) => x.id)).toEqual(["4"]);
  });

  it("el número exacto va primero", () => {
    expect(buscarEnGastos(lista, "129").map((x) => x.id)).toEqual(["1", "2"]);
    expect(buscarEnGastos(lista, "12900")[0]?.id).toBe("2");
  });

  it("por proveedor, sin acentos y con varias palabras", () => {
    expect(buscarEnGastos(lista, "senorio").map((x) => x.id)).toEqual(["3"]);
    expect(buscarEnGastos(lista, "muga").map((x) => x.id)).toEqual(["4", "1"]);
    expect(buscarEnGastos(lista, "muga 130").map((x) => x.id)).toEqual(["4"]);
  });

  it("por CIF", () => {
    expect(buscarEnGastos(lista, "b95123").map((x) => x.id)).toEqual(["3"]);
  });

  it("sin consulta, nada", () => {
    expect(buscarEnGastos(lista, "  ")).toEqual([]);
  });
});

describe("noCuadra", () => {
  it("cuadra: base + IVA = total y los conceptos = base", () => {
    expect(noCuadra({ total_centimos: 20310, iva: [{ base_centimos: 18464, cuota_centimos: 1846 }], lineas: [{ importe_centimos: 19643 }, { importe_centimos: -1179 }] })).toBeNull();
  });
  it("avisa si los conceptos no llegan a la base (descuento sin apuntar)", () => {
    expect(noCuadra({ total_centimos: 20310, iva: [{ base_centimos: 18464, cuota_centimos: 1846 }], lineas: [{ importe_centimos: 19643 }] })).toBe("Los conceptos pasan de la base: sobran 11,79 €");
  });
  it("sin IVA, los conceptos contra el total; un céntimo de redondeo no cuenta", () => {
    expect(noCuadra({ total_centimos: 1750, lineas: [{ importe_centimos: 1750 }] })).toBeNull();
    expect(noCuadra({ total_centimos: 3642, iva: [{ base_centimos: 3299, cuota_centimos: 342 }], lineas: [{ importe_centimos: 3299 }] })).toBeNull();
  });
});
