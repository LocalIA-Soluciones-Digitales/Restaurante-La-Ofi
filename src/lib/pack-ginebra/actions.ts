"use server";

import { createHash } from "node:crypto";
import { headers } from "next/headers";
import type { ResultadoAccion } from "@/lib/pedidos/types";
import { rpcPublica } from "@/lib/supabase/rpc";

// Reserva del pack de Navidad desde PromoGinebraAviso: sin pago online, se paga al
// recogerlo (como los encargos de vino). Entra como RESERVADO en /admin/reservas.

export interface PackGinebraWeb {
  nombre: string;
  telefono: string;
  email?: string;
  cantidad: number;
  /** Cuándo pasa a recogerlo, en Madrid: AAAA-MM-DD. */
  recogida: string;
  /** Campo trampa: los humanos no lo ven; si llega relleno, es un bot. */
  web?: string;
}

const NO_ACTIVO = "No hemos podido enviar la reserva: llámanos y te lo dejamos apartado.";

export async function reservarPackGinebra(r: PackGinebraWeb): Promise<ResultadoAccion<{ id: string; numero: number }>> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(r.recogida)) return { ok: false, error: "Elige el día de recogida.", codigo: "ERROR" };
  if (!Number.isInteger(r.cantidad) || r.cantidad < 1 || r.cantidad > 4) {
    return { ok: false, error: "Entre 1 y 4 packs; para más, llámanos.", codigo: "ERROR" };
  }
  const p = {
    nombre: String(r.nombre ?? "").trim().slice(0, 60),
    telefono: String(r.telefono ?? "").slice(0, 16),
    email: String(r.email ?? "").trim().slice(0, 120),
    cantidad: r.cantidad,
    recogida: r.recogida,
    web: r.web,
    ip_hash: await hashIp(),
  };
  const res = await rpcPublica<{ id: string; numero: number }>("laofi_crear_pack_ginebra", { p });
  if (!res) return { ok: false, error: NO_ACTIVO, codigo: "NO_ACTIVO" };
  if (res.error) {
    if (res.error.code === "P0001") return { ok: false, error: res.error.message, codigo: "ERROR" };
    // La RPC aún no existe en la base de datos (proyecto sin migrar).
    if (res.error.code === "PGRST202" || res.error.code === "42883") return { ok: false, error: NO_ACTIVO, codigo: "NO_ACTIVO" };
    console.error("[pack-ginebra]", res.error.code, res.error.message);
    return { ok: false, error: "No hemos podido enviar la reserva. Inténtalo de nuevo o llámanos.", codigo: "ERROR" };
  }
  return { ok: true, data: res.data! };
}

/** SHA-256 de la IP con sal (igual que en reservas y encargos): limita abusos sin guardar la IP. */
async function hashIp(): Promise<string | undefined> {
  const h = await headers();
  const ip = (h.get("x-forwarded-for") ?? h.get("x-real-ip") ?? "").split(",")[0]!.trim();
  if (!ip) return undefined;
  return createHash("sha256").update(`${process.env.LAOFI_SITE_KEY ?? "laofi"}:${ip}`).digest("hex");
}
