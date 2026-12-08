import { describe, expect, it } from "vitest";
import { agruparPaginas, paginaDe } from "./lote";
import { completarLineas, parecidoNombres, type GastoLeido } from "./ocr";

const leido = (p: Partial<GastoLeido>): GastoLeido => ({
  tipo: "albaran",
  proveedor: null,
  proveedorLeido: null,
  proveedorId: null,
  cif: null,
  fecha: null,
  numero: null,
  categoria: null,
  total: null,
  iva: [],
  lineas: [],
  texto: [],
  ...p,
});

describe("varias fotos a la vez", () => {
  it("lee el nº de página", () => {
    expect(paginaDe(["Albarán  Fecha  Pág", "26-00/12754  30/11/2026  Pág. 2/3"])).toEqual({ n: 2, de: 3 });
    expect(paginaDe(["HOJA 1 DE 1"])).toEqual({ n: 1, de: 1 });
    expect(paginaDe(["Total 12,50"])).toBeNull();
  });

  it("cada albarán por su cuenta y las páginas seguidas de uno solo, juntas", () => {
    const fotos = [
      leido({ proveedor: "Distribuciones Prueba S.L.", cif: "B48765242", numero: "26-00/1", texto: ["Pág 1/3"] }),
      leido({ proveedor: "Distribuciones Prueba S.L.", cif: "B48765242", numero: "26-00/1", texto: ["Pág 2/3"] }),
      leido({ proveedor: null, numero: null, texto: ["Pág 3/3"], total: 120 }),
      leido({ proveedor: "Distribuciones Prueba S.L.", cif: "B48765242", numero: "26-00/2", texto: ["Pág 1/1"] }),
      leido({ proveedor: "Pescados Prueba", numero: "B1/289" }),
      leido({ proveedor: "Pescados Prueba", numero: "B1/290" }),
    ];
    expect(agruparPaginas(fotos)).toEqual([[0, 1, 2], [3], [4], [5]]);
  });
});

describe("aprender los conceptos de lo ya guardado", () => {
  const conocidos = [
    { texto: "GBECH ALCACHOFA FLOR CONFITADA 11P", precio: 16.2 },
    { texto: "TARTA LIMON MERENGUE PASQUIER 900G", precio: 10.507 },
    { texto: "LANGOSTINO ECUADOR 30/40 2K", precio: 10.2 },
  ];
  const linea = (texto: string, precio: number) => ({ texto, cantidad: 1, precio, importe: precio, estado: "ok" as const });

  it("mide el parecido por palabras, con una letra de margen", () => {
    expect(parecidoNombres("TARTA LIMON MERENGUE PASQUIER 00", "TARTA LIMON MERENGUE PASQUIER 900G")).toBeGreaterThanOrEqual(0.6);
    expect(parecidoNombres("LANGOSTINO ECUADOR", "TARTA LIMON")).toBe(0);
  });

  it("pone el nombre del producto que más se parece o, si es ilegible, el del mismo precio", () => {
    expect(completarLineas([linea("TARTA LIMON MERENGE PASQUIER 00", 10.507), linea("CH CACH OR CONI 11P", 16.2), linea("COSA NUEVA", 3.1)], conocidos).map((l) => l.texto)).toEqual([
      "TARTA LIMON MERENGUE PASQUIER 900G",
      "GBECH ALCACHOFA FLOR CONFITADA 11P",
      "COSA NUEVA",
    ]);
  });
});
