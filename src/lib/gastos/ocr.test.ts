import { describe, expect, it } from "vitest";
import {
  aNumero,
  adivinarCategoria,
  cifValido,
  completarConHistorial,
  completarIva,
  emparejarEnOrden,
  leerCifs,
  leerGasto,
  leerIva,
  lineaDeNumeros,
  limpiarNombre,
  resolverLinea,
  serieNumero,
  type GastoLeido,
  type OcrCaja,
  type ProveedorMemoria,
} from "./ocr";

/** Las líneas sin las posiciones en la foto (eso lo prueban las marcas). */
const sinPos = (lineas: { pos?: unknown }[]) => lineas.map((l) => Object.fromEntries(Object.entries(l).filter(([k]) => k !== "pos")));

/**
 * Documento simulado: cada renglón se parte en trozos separados por 2+ espacios
 * (como los devuelve el OCR por cajas), con su posición por columnas.
 */
function doc(renglones: string[]): OcrCaja[] {
  const cajas: OcrCaja[] = [];
  renglones.forEach((r, fila) => {
    for (const m of r.matchAll(/\S+(?: \S+)*/g)) cajas.push({ text: m[0], x: m.index! * 10, y: fila * 30, width: m[0].length * 10, height: 20 });
  });
  return cajas;
}

const PROPIOS = { nombres: ["Restaurante La Ofi", "La Ofi"], cif: "B95000000" };

describe("números y piezas", () => {
  it("lee números con miles y decimales", () => {
    expect(aNumero("1.520,62")).toBe(1520.62);
    expect(aNumero("11,600")).toBe(11.6);
    expect(aNumero("-14,50")).toBe(-14.5);
    expect(aNumero("31'94")).toBe(31.94);
  });

  it("cuadra líneas con descuento y columnas extra", () => {
    expect(lineaDeNumeros("x", [2, 6.5, 13])).toMatchObject({ cantidad: 2, precio: 6.5, estado: "ok" });
    expect(lineaDeNumeros("x", [10, 1.2, 5, 11.4])).toMatchObject({ cantidad: 10, precio: 1.2, importe: 11.4, estado: "ok" });
    expect(lineaDeNumeros("x", [3, 4.1, 12.4])).toMatchObject({ precio: 4.1333, estado: "corregida" });
  });

  it("limpia códigos y lotes del nombre", () => {
    expect(limpiarNombre("0041 HARINA TRIGO 25KG L2026091")).toBe("HARINA TRIGO 25KG");
    expect(limpiarNombre("ACEITE OLIVA 5L 12")).toBe("ACEITE OLIVA 5L");
  });

  it("encuentra CIF aunque vengan con puntos o guiones", () => {
    expect(leerCifs(["CIF: B-95.719.746", "NIF 12345678Z"])).toEqual(["B95719746", "12345678Z"]);
  });

  it("lee el desglose de IVA", () => {
    expect(leerIva(["BASE  IVA %  CUOTA", "100,00  10,00%  10,00", "50,00  21%  10,50"])).toEqual([
      { tipo: 21, base: 50, cuota: 10.5 },
      { tipo: 10, base: 100, cuota: 10 },
    ]);
  });

  it("adivina la categoría por palabras", () => {
    expect(adivinarCategoria("Iberdrola Clientes")).toBe("suministros");
    expect(adivinarCategoria("Bodegas Txakoli Gorka")).toBe("bebida");
    expect(adivinarCategoria("Frutas y Verduras Txomin")).toBe("comida");
    expect(adivinarCategoria("Nada que ver")).toBeNull();
  });
});

describe("leerGasto", () => {
  it("albarán con cantidades enteras", () => {
    const r = leerGasto(
      doc([
        "DISTRIBUCIONES BEBIDAS ARRIGORRIAGA S.L.",
        "CIF: B48123456",
        "Cliente: RESTAURANTE LA OFI   B95000000",
        "ALBARÁN Nº 2026/1543        Fecha: 14/10/2026",
        "CÓDIGO  DESCRIPCIÓN                 CANT.   PRECIO    IMPORTE",
        "1001    COCA COLA 35CL CAJA 24      6       12,50     75,00",
        "1002    AGUA MINERAL 1,5L PACK      4       3,20      12,80",
        "BASE IMPONIBLE  87,80",
        "IVA 10%  87,80  8,78",
        "TOTAL  96,58",
      ]),
      { propios: PROPIOS },
    );
    expect(r).toMatchObject({
      tipo: "albaran",
      proveedor: "DISTRIBUCIONES BEBIDAS ARRIGORRIAGA S.L.",
      cif: "B48123456",
      fecha: "2026-10-14",
      numero: "2026/1543",
      total: 96.58,
      categoria: "bebida",
      iva: [{ tipo: 10, base: 87.8, cuota: 8.78 }],
    });
    expect(sinPos(r.lineas)).toEqual([
      { texto: "COCA COLA 35CL CAJA", cantidad: 6, precio: 12.5, importe: 75, estado: "ok" },
      { texto: "AGUA MINERAL 1,5L PACK", cantidad: 4, precio: 3.2, importe: 12.8, estado: "ok" },
    ]);
  });

  it("ticket de supermercado sin IVA desglosado", () => {
    const r = leerGasto(
      doc([
        "EROSKI CITY",
        "FACTURA SIMPLIFICADA  T-0045-88123",
        "17/10/2026 10:32",
        "LEJIA 2L               1,85",
        "BAYETAS PACK 3         2,40",
        "TOTAL                  4,25",
        "TARJETA                4,25",
      ]),
    );
    expect(r).toMatchObject({ tipo: "ticket", fecha: "2026-10-17", total: 4.25, categoria: "limpieza", numero: "T-0045-88123" });
  });

  it("reconoce al proveedor por la memoria aunque el nombre salga mal", () => {
    const memoria: ProveedorMemoria[] = [{ id: "p1", nombre: "Carnicería Zubiaur", cif: "B48999999", pistas: ["carniceria zubiaur"], categoria: "comida" }];
    const r = leerGasto(doc(["CARN1CERIA ZUBIAUR", "N.I.F. B48999999", "FACTURA 778  03/10/2026", "TOTAL 120,00"]), { memoria });
    expect(r).toMatchObject({ proveedor: "Carnicería Zubiaur", proveedorId: "p1", categoria: "comida", numero: "778", total: 120 });
  });

  it("conserva las filas cuyo nombre no ha leído el OCR si cantidad × precio cuadra", () => {
    const r = leerGasto(doc(["FACTURA 9", "DESCRIPCIÓN  CANT.  PRECIO  IMPORTE", "                   6  12,50  75,00", "VINO RIOJA         4  3,20  12,80", "TOTAL 87,80"]));
    expect(sinPos(r.lineas)).toEqual([
      { texto: "", cantidad: 6, precio: 12.5, importe: 75, estado: "ok" },
      { texto: "VINO RIOJA", cantidad: 4, precio: 3.2, importe: 12.8, estado: "ok" },
    ]);
  });

  it("deduce el precio si solo se leyeron la cantidad y el importe", () => {
    const r = leerGasto(doc(["FACTURA 9", "DESCRIPCIÓN  CANT.  PRECIO  IMPORTE", "CERVEZA BARRIL 30L  2         178,00", "TOTAL 178,00"]));
    expect(sinPos(r.lineas)).toEqual([{ texto: "CERVEZA BARRIL 30L", cantidad: 2, precio: 89, importe: 178, estado: "corregida" }]);
  });

  it("no toma al restaurante como proveedor", () => {
    const r = leerGasto(doc(["RESTAURANTE LA OFI S.L.", "Pescados Mendiola S.L.", "FACTURA 55", "TOTAL 10,00"]), { propios: PROPIOS });
    expect(r.proveedor).toBe("Pescados Mendiola S.L.");
  });
});

describe("reglas aprendidas con albaranes reales", () => {
  it("comprueba el control de CIF, DNI y NIE", () => {
    expect(cifValido("B48765242")).toBe(true);
    expect(cifValido("B48765243")).toBe(false);
    expect(cifValido("12345678Z")).toBe(true);
    expect(cifValido("X1234567L")).toBe(true);
  });

  it("lee el CIF con «ES» delante, el del TicketBAI y la «B» leída como «8»", () => {
    expect(leerCifs(["CIF: ESB48765242"])).toEqual(["B48765242"]);
    expect(leerCifs(["CIF 848765242"])).toEqual(["B48765242"]);
    const r = leerGasto(doc(["CARNES PRUEBA", "TBAI-B48765242-041226-AbCdEf-042", "TOTAL 10,00"]));
    expect(r).toMatchObject({ cif: "B48765242", fecha: "2026-12-04" });
  });

  it("deduce el tipo de IVA de la cuenta aunque no lleve «%»", () => {
    expect(leerIva(["Base IVA  %IVA  Imp.IVA", "449,20  21  94,33", "1.517,19  10  151,72"])).toEqual([
      { tipo: 21, base: 449.2, cuota: 94.33 },
      { tipo: 10, base: 1517.19, cuota: 151.72 },
    ]);
    expect(leerIva(["Base Imponible:  174.00€", "Impuestos:  6.96€"])).toEqual([{ tipo: 4, base: 174, cuota: 6.96 }]);
  });

  it("calcula la cuota que no se leyó si con ella cuadra el total", () => {
    const filas = ["Bases Imp.  %IVA  Cuota IVA", "57,57  10,00  5,76", "21,74  21,00", "TOTAL  89,64"];
    expect(completarIva(filas, [{ tipo: 10, base: 57.57, cuota: 5.76 }], 89.64)).toEqual([
      { tipo: 21, base: 21.74, cuota: 4.57 },
      { tipo: 10, base: 57.57, cuota: 5.76 },
    ]);
  });

  it("lee el nº en la casilla bajo su título y la fecha en formato 2026-12-02", () => {
    const r = leerGasto(doc(["FECHA     ALBARÁN     CLIENTE", "04/12/26  SD 64886    430000501", "TOTAL  10,00"]));
    expect(r.numero).toBe("SD 64886");
    expect(leerGasto(doc(["2026-12-02 ALBARAN APAS/26/246447", "TOTAL ALBARAN:  17,50"]))).toMatchObject({ numero: "APAS/26/246447", fecha: "2026-12-02" });
  });

  it("aprende de lo guardado: la serie del nº y el proveedor por su serie", () => {
    expect(serieNumero("GA26/10989")).toBe("GA26/");
    expect(serieNumero("2/10989")).toBeNull();
    const base = { tipo: "albaran", proveedorLeido: null, proveedorId: null, fecha: null, categoria: null, total: 10, iva: [], lineas: [], texto: [] } as unknown as GastoLeido;
    const anteriores = [
      { proveedor: "Envases Prueba S.L.", cif: "B48765242", numero: "GA26/10950", categoria: "otros" },
      { proveedor: "Embutidos Prueba S.L.", cif: "B12345674", numero: "ALB26-4300", categoria: "comida" },
    ];
    expect(completarConHistorial({ ...base, proveedor: "Envases Prueba S.L.", cif: "B48765242", numero: "2/10989" }, anteriores).numero).toBe("GA26/10989");
    expect(completarConHistorial({ ...base, proveedor: null, cif: null, numero: "ALB26-4359" }, anteriores)).toMatchObject({ proveedor: "Embutidos Prueba S.L.", categoria: "comida" });
  });

  it("lee el concepto aunque vaya entre el peso y el precio, sin el lote ni los envases", () => {
    const r = leerGasto(
      doc([
        "REFER.  CANT.  PESO      ARTÍCULO                       PRECIO   IMPORTE",
        "352     6      3,1760    TAJADA DE BACALAO              30,50    96,87",
        "                         LOTE 14/2648PS",
        "271     24     24,0000   PALETA IBERICA                 5,95     142,80",
        "00111   CROQUETA JAMON 60G  1 CARTON  1 CARTON   3,000  10,609  31,83",
        "TOTAL  271,50",
      ]),
    );
    expect(r.lineas.map((l) => [l.texto, l.cantidad, l.precio, l.importe])).toEqual([
      ["TAJADA DE BACALAO", 3.176, 30.5, 96.87],
      ["PALETA IBERICA", 24, 5.95, 142.8],
      ["CROQUETA JAMON 60G", 3, 10.609, 31.83],
    ]);
  });

  it("cuadra las líneas con descuento, con la cantidad suelta o con el IVA dentro", () => {
    const l = (nums: number[], enteros: number[] = []) => {
      const r = resolverLinea("x", nums, enteros);
      return r && [r.cantidad, r.precio, r.importe];
    };
    expect(l([10, 33.54, -0.1, 334.4])).toEqual([10, 33.54, 334.4]); // descuento por unidad
    expect(l([10, 2.49, 0.75, 14.19], [6])).toEqual([6, 2.49, 14.19]); // descuento en euros, cantidad «6U»
    expect(l([12, 25, 285], [5])).toEqual([12, 25, 285]); // 5 % de descuento
    expect(l([9.95, 39.8])).toEqual([4, 9.95, 39.8]); // cantidad que no se leyó
    expect(l([2.9, 180.96], [60])).toEqual([60, 2.9, 174]); // importe con el 4 % de IVA dentro
    expect(l([7.3, 12.1])).toBeNull();
  });

  it("empareja nombres y filas en orden aunque la hoja esté torcida o falte un nombre", () => {
    // Los números salen un renglón por encima de su nombre y el segundo nombre no se leyó.
    expect(emparejarEnOrden([130, 190, 220, 250], [100, 130, 160, 190, 220], 30)).toEqual([0, -1, 1, 2, 3]);
    expect(emparejarEnOrden([100, 130], [100, 130], 30)).toEqual([0, 1]);
  });
});
