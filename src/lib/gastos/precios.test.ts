import { describe, expect, it } from "vitest";
import { cambioDePrecio } from "./precios";

const conocidos = [
  { texto: "CROQUETA GOURMET 60G JAMON IBERICO", precio: 10.05, fecha: "2026-11-26" },
  { texto: "TARTA QUESO MANCHEGO 1,5K", precio: 21.45, fecha: "2026-11-26" },
];

describe("cambioDePrecio", () => {
  it("avisa si sube, con el precio y la fecha de antes", () => {
    expect(cambioDePrecio("CROQUETA GOURMET 60G JAMON IBERICO", 10.61, conocidos)).toEqual({ antes: 10.05, ahora: 10.61, fecha: "2026-11-26", pct: 5.6 });
  });
  it("y si baja", () => {
    expect(cambioDePrecio("TARTA QUESO MANCHEGO 1,5K", 19.9, conocidos)?.pct).toBe(-7.2);
  });
  it("no avisa de cambios pequeños ni de productos que no conoce", () => {
    expect(cambioDePrecio("TARTA QUESO MANCHEGO 1,5K", 21.6, conocidos)).toBeNull();
    expect(cambioDePrecio("LANGOSTINO ECUADOR 30/40", 10.2, conocidos)).toBeNull();
    expect(cambioDePrecio("CROQUETA GOURMET 60G JAMON IBERICO", null, conocidos)).toBeNull();
  });
});
