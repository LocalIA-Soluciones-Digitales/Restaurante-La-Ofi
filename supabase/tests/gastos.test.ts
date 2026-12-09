// Gastos: alta y edición, memoria de proveedores (lo que «aprende» el lector),
// duplicados, permisos y reversión.
import { beforeAll, describe, expect, it } from "vitest";
import { crearBd, read, revertirHasta, STAFF_LAOFI, STAFF_OTRO, type TestDb } from "./helpers";

let t: TestDb;

async function admin<T>(fn: string, ...args: unknown[]): Promise<T> {
  const ph = args.map((_, i) => `$${i + 1}`).join(", ");
  return t.como("authenticated", STAFF_LAOFI, "dueno@laofi.test", async () => (await t.one<{ r: T }>(`select public.${fn}(${ph}) as r`, args)).r);
}
const guardar = (p: Record<string, unknown>) => admin<{ id: string; proveedor: string; proveedor_id: string; cif: string | null }>("laofi_admin_guardar_gasto", JSON.stringify(p));
const proveedores = async () => (await admin<{ proveedores: { nombre: string; cif: string | null; pistas: string[]; categoria: string; veces: number }[] }>("laofi_admin_gastos", "2000-01-01", "2100-01-01")).proveedores;

beforeAll(async () => {
  t = await crearBd();
}, 60_000);

describe("gastos", () => {
  it("guarda un gasto y da de alta el proveedor con su pista", async () => {
    const g = await guardar({
      fecha: "2026-10-20", tipo: "albaran", proveedor: "Makro Autoservicio Mayorista, S.A.", cif: "a-28647451", numero: "A 123",
      categoria: "comida", total_centimos: 12100, base_centimos: 11000, iva_centimos: 1100,
      iva: [{ tipo: 10, base_centimos: 11000, cuota_centimos: 1100 }], proveedor_leido: "MAKR0 AUTOSERVICIO",
    });
    expect(g).toMatchObject({ proveedor: "Makro Autoservicio Mayorista, S.A.", cif: "A28647451" });
    expect(await proveedores()).toEqual([
      expect.objectContaining({ nombre: "Makro Autoservicio Mayorista, S.A.", cif: "A28647451", pistas: ["makr0 autoservicio"], categoria: "comida", veces: 1 }),
    ]);
  });

  it("reconoce al proveedor por el CIF aunque el nombre llegue distinto, y aprende la corrección", async () => {
    const g = await guardar({ fecha: "2026-10-21", proveedor: "Makro", cif: "A28647451", numero: "A 124", categoria: "bebida", total_centimos: 500, proveedor_leido: "MAKRO CASH" });
    const [p] = await proveedores();
    expect(p).toMatchObject({ nombre: "Makro", veces: 2, categoria: "bebida", pistas: ["makr0 autoservicio", "makro cash"] });
    expect(g.proveedor).toBe("Makro");
  });

  it("no deja apuntar dos veces el mismo documento", async () => {
    await expect(guardar({ proveedor: "Makro", cif: "A28647451", numero: "a 124", total_centimos: 500 })).rejects.toThrow(/ya está apuntado/);
  });

  it("edita sin volver a contar el proveedor y borra devolviendo la ruta del documento", async () => {
    const g = await guardar({ proveedor: "Frutas Txomin", total_centimos: 3000, documento_path: "2026/x.jpg" });
    await guardar({ id: g.id, proveedor: "Frutas Txomin", total_centimos: 3200 });
    const p = (await proveedores()).find((x) => x.nombre === "Frutas Txomin");
    expect(p?.veces).toBe(1);
    expect(await admin<string>("laofi_admin_borrar_gasto", g.id)).toBe("2026/x.jpg");
  });

  it("guarda la factura de fin de mes con el periodo que junta (y lo quita al editarla)", async () => {
    const guardarF = (p: Record<string, unknown>) =>
      admin<{ id: string; agrupa_desde: string | null; agrupa_hasta: string | null }>("laofi_admin_guardar_gasto", JSON.stringify(p));
    const f = await guardarF({ tipo: "factura", proveedor: "Makro", cif: "A28647451", numero: "F-2026/11", total_centimos: 12600, agrupa_desde: "2026-10-01", agrupa_hasta: "2026-10-31" });
    expect(f).toMatchObject({ agrupa_desde: "2026-10-01", agrupa_hasta: "2026-10-31" });
    expect(await guardarF({ id: f.id, tipo: "factura", proveedor: "Makro", cif: "A28647451", numero: "F-2026/11", total_centimos: 12600 })).toMatchObject({
      agrupa_desde: null,
      agrupa_hasta: null,
    });
    await expect(guardarF({ proveedor: "Makro", total_centimos: 1, agrupa_desde: "2026-10-31", agrupa_hasta: "2026-10-01" })).rejects.toThrow(/periodo/);
    await expect(guardarF({ proveedor: "Makro", total_centimos: 1, agrupa_desde: "2026-10-01" })).rejects.toThrow(/periodo/);
  });

  it("devuelve las marcas de colores de un gasto guardado", async () => {
    const marcas = { v: 1, m: [["total", 700, 800, 100, 20]] };
    const g = await guardar({ proveedor: "Makro", total_centimos: 990, ocr_lectura: { tipo: "ticket", marcas } });
    expect(await admin("laofi_admin_gasto_marcas", g.id)).toEqual(marcas);
    const sin = await guardar({ proveedor: "Makro", total_centimos: 100 });
    expect(await admin("laofi_admin_gasto_marcas", sin.id)).toBeNull();
  });

  it("la semilla de proveedores junta los mal leídos y arregla nombre, CIF y categoría de sus gastos", async () => {
    await guardar({ proveedor: "KsuaBerri", numero: "APAS/26/1", total_centimos: 1750, categoria: "otros", proveedor_leido: "KsuaBerri" });
    await guardar({ proveedor: "AsuaBerrr", numero: "APAN/26/2", total_centimos: 2633, categoria: "otros", proveedor_leido: "AsuaBerrr" });
    await guardar({ proveedor: "EUSKODIS, S.LUL", numero: "A614061336", total_centimos: 55388, categoria: "otros" });
    const semilla = read("seed/la_ofi_proveedores_gastos.sql");
    await t.db.exec(semilla);
    await t.db.exec(semilla); // se puede repetir
    const provs = await proveedores();
    const asua = provs.filter((p) => /asua|ksua/i.test(p.nombre));
    expect(asua).toEqual([expect.objectContaining({ nombre: "AsuaBerri", categoria: "comida", veces: 2 })]);
    expect(asua[0]!.pistas).toEqual(expect.arrayContaining(["ksuaberri", "asuaberrr"]));
    expect(provs.find((p) => p.cif === "B48765176")).toMatchObject({ nombre: "Euskodis, S.L.U.", categoria: "bebida" });
    expect(provs.find((p) => p.nombre === "Enarlax Solutions S.L.")).toMatchObject({ cif: "B95820056", categoria: "limpieza" });
    const { gastos } = await admin<{ gastos: { proveedor: string; cif: string | null; categoria: string; numero: string }[] }>("laofi_admin_gastos", "2000-01-01", "2100-01-01");
    expect(gastos.filter((g) => /^APA[SN]/.test(g.numero)).map((g) => [g.proveedor, g.categoria])).toEqual([
      ["AsuaBerri", "comida"],
      ["AsuaBerri", "comida"],
    ]);
    expect(gastos.find((g) => g.numero === "A614061336")).toMatchObject({ proveedor: "Euskodis, S.L.U.", cif: "B48765176", categoria: "bebida" });
  });

  it("guarda las marcas rehechas al editar sin perder el resto de la lectura", async () => {
    const g = await guardar({ proveedor: "Makro", numero: "M-1", total_centimos: 500, ocr_lectura: { tipo: "ticket", ms: 900, marcas: { v: 1, m: [["total", 1, 1, 1, 1]] } } });
    const nuevas = { v: 1, m: [["producto", 10, 20, 30, 40]] };
    await guardar({ id: g.id, proveedor: "Makro", numero: "M-1", total_centimos: 500, ocr_marcas: nuevas });
    expect(await admin("laofi_admin_gasto_marcas", g.id)).toEqual(nuevas);
    // Editar sin marcas nuevas no las borra.
    await guardar({ id: g.id, proveedor: "Makro", numero: "M-1", total_centimos: 600 });
    expect(await admin("laofi_admin_gasto_marcas", g.id)).toEqual(nuevas);
  });

  it("exige rol de gestión y aísla a otros negocios", async () => {
    await t.db.exec(`insert into laofi.staff (user_id, nombre, rol) values ('${STAFF_LAOFI}', 'Dueño', 'admin') on conflict (user_id) do nothing`);
    await expect(
      t.como("authenticated", STAFF_OTRO, "otro@bar.test", () => t.one("select public.laofi_admin_gastos('2000-01-01', '2100-01-01')")),
    ).rejects.toThrow(/NO_AUTORIZADO/);
    await expect(t.como("anon", STAFF_OTRO, "", () => t.one("select count(*) from laofi.gastos"))).rejects.toThrow(/permission denied/);
  });

  it("se revierte limpia", async () => {
    await revertirHasta(t.db, "20261022100000");
    const { n } = await t.one<{ n: number }>("select count(*)::int as n from pg_class c join pg_namespace s on s.oid = c.relnamespace where s.nspname = 'laofi' and c.relname like 'gastos%'");
    expect(n).toBe(0);
  });
});
