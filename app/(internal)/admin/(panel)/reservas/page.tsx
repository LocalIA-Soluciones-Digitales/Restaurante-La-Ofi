import type { Metadata } from "next";
import { PackGinebraPedidos } from "@/components/admin/PackGinebraPedidos";
import { ReservasBoard, type EventoLite } from "@/components/admin/ReservasBoard";
import { Aviso, Cabecera } from "@/components/admin/ui";
import { listar, salon } from "@/lib/admin/actions";
import { obtenerSesionAdmin } from "@/lib/admin/session";
import type { SalonData } from "@/lib/admin/types";

export const metadata: Metadata = { title: "Reservas" };
export const dynamic = "force-dynamic";

export default async function ReservasAdmin() {
  const [s, ev, sesion] = await Promise.all([salon<SalonData>(), listar<EventoLite & { publicado: boolean }>("eventos"), obtenerSesionAdmin()]);
  if (!s.ok || !s.data) return <Aviso>{s.ok ? "Sin acceso." : s.error}</Aviso>;
  const hoy = new Date().toISOString().slice(0, 10);
  return (
    <>
      <Cabecera titulo="Reservas" texto="Las que llegan desde la web entran como pendientes: confírmalas o llama al cliente." />
      <div className="mb-4">
        <PackGinebraPedidos />
      </div>
      <ReservasBoard
        mesas={s.data.mesas}
        zonas={s.data.zonas}
        eventos={ev.ok ? ev.data.filter((e) => e.publicado && e.fecha >= hoy) : []}
        // El encargado no trabaja con mesas: sin la vista «Por mesas».
        conMesas={sesion?.rol !== "encargado"}
      />
    </>
  );
}
