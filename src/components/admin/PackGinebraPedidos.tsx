"use client";

import { useEffect, useState } from "react";
import { Modal } from "@/components/admin/Modal";
import { Aviso, Campo, botonPrimario, botonSecundario, card, input } from "@/components/admin/ui";
import { rpcAdmin } from "@/lib/admin/actions";
import type { PackGinebraPedido } from "@/lib/admin/types";
import { formatearFechaCorta, hoyEnMadrid } from "@/lib/format";
import { Icon } from "@/components/ui/Icon";

type Datos = { stock: number; pedidos: PackGinebraPedido[] };

/** Solo el texto del estado (sin insignia aparte): en el móvil, con el teléfono y la cantidad, no cabía. */
const ESTADOS: Record<PackGinebraPedido["estado"], { label: string; clase: string }> = {
  RESERVADO: { label: "Reservado", clase: "text-marino dark:text-neon" },
  RECOGIDO: { label: "Recogido", clase: "text-oliva dark:text-oliva-soft" },
  CANCELADO: { label: "Cancelado", clase: "text-carbon-muted line-through dark:text-crema/50" },
};

/** Los que faltan por recoger y les toca hoy o ya tocaba, primero; luego el resto por fecha; al final, recogidos y cancelados. */
function ordenPedidos(a: PackGinebraPedido, b: PackGinebraPedido, hoy: string): number {
  const prioridad = (p: PackGinebraPedido) => {
    if (p.estado === "RESERVADO") return p.recogida && p.recogida <= hoy ? 0 : 1;
    return p.estado === "RECOGIDO" ? 2 : 3;
  };
  const pa = prioridad(a);
  const pb = prioridad(b);
  if (pa !== pb) return pa - pb;
  return (a.recogida ?? "9999").localeCompare(b.recogida ?? "9999");
}

/** Cuántos tocan hoy o ya tocaba, sin recoger: eso siempre se ve entero. Al menos 3 filas visibles. */
const MINIMO_VISIBLE = 3;

/**
 * Pedidos del pack de Navidad (ginebra Le Tribute + 6 tónicas, edición limitada): los que
 * llegan por teléfono o WhatsApp (el aviso emergente de la web no vende online) se apuntan aquí a
 * mano, y el total de arriba dice cuántos quedan de los que haya en laofi.pack_ginebra_stock().
 */
export function PackGinebraPedidos() {
  const [datos, setDatos] = useState<Datos | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [abierto, setAbierto] = useState<PackGinebraPedido | "nuevo" | null>(null);
  const [verTodos, setVerTodos] = useState(false);

  const cargar = async () => {
    const r = await rpcAdmin<Datos>("laofi_admin_pack_ginebra_pedidos");
    if (r.ok) {
      setDatos(r.data);
      setError(null);
    } else setError(r.error);
  };

  useEffect(() => {
    void cargar();
  }, []);

  if (!datos && !error) return null;

  const reservados = datos ? datos.pedidos.filter((p) => p.estado !== "CANCELADO").reduce((a, p) => a + p.cantidad, 0) : 0;
  const quedan = datos ? datos.stock - reservados : 0;
  const hoy = hoyEnMadrid();

  const cambiarEstado = async (p: PackGinebraPedido, estado: PackGinebraPedido["estado"]) => {
    const r = await rpcAdmin<PackGinebraPedido>("laofi_admin_pack_ginebra_estado", { p_id: p.id, p_estado: estado });
    if (!r.ok) return setError(r.error);
    setDatos((d) => (d ? { ...d, pedidos: d.pedidos.map((x) => (x.id === p.id ? r.data : x)) } : d));
  };

  const borrar = async (p: PackGinebraPedido) => {
    const r = await rpcAdmin<null>("laofi_admin_pack_ginebra_borrar", { p_id: p.id });
    if (!r.ok) return setError(r.error);
    setDatos((d) => (d ? { ...d, pedidos: d.pedidos.filter((x) => x.id !== p.id) } : d));
  };

  return (
    <div className={`${card} grid gap-3 p-5`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="grid h-8 w-8 place-items-center rounded-lg bg-brasa-soft text-brasa dark:bg-brasa/25">
            <Icon name="gift" className="h-4 w-4" />
          </span>
          <h2 className="text-sm font-semibold">Pack de ginebra (Navidad)</h2>
        </div>
        {datos ? (
          <span
            className={`rounded-full px-3 py-1 text-sm font-semibold tabular-nums ${
              quedan <= 0 ? "bg-terracota-soft text-terracota" : quedan <= 5 ? "bg-brasa-soft text-brasa" : "bg-oliva-soft text-oliva"
            }`}
          >
            {quedan <= 0 ? "Agotado" : `Quedan ${quedan} de ${datos.stock}`}
          </span>
        ) : null}
      </div>

      {error ? <Aviso>{error}</Aviso> : null}

      {datos && datos.pedidos.length ? (
        (() => {
          const ordenados = [...datos.pedidos].sort((a, b) => ordenPedidos(a, b, hoy));
          const urgentes = ordenados.filter((p) => p.estado === "RESERVADO" && !!p.recogida && p.recogida <= hoy).length;
          const numVisible = verTodos ? ordenados.length : Math.min(ordenados.length, Math.max(urgentes, MINIMO_VISIBLE));
          const visibles = ordenados.slice(0, numVisible);
          const ocultos = ordenados.length - visibles.length;
          return (
            <>
              <ul className="grid gap-2">
                {visibles.map((p) => {
                  const esHoy = p.estado === "RESERVADO" && p.recogida === hoy;
                  const atrasado = p.estado === "RESERVADO" && !!p.recogida && p.recogida < hoy;
                  return (
                    <li key={p.id} className="flex items-center gap-2.5 rounded-xl bg-arena/60 px-3 py-2.5 dark:bg-noche-3">
                      <button type="button" onClick={() => setAbierto(p)} className="min-w-0 flex-1 text-left">
                        <span className="flex items-baseline gap-2">
                          <span className="truncate font-semibold">{p.nombre}</span>
                          <span className="shrink-0 text-sm font-semibold tabular-nums text-carbon-muted dark:text-crema/65">
                            {p.cantidad} {p.cantidad === 1 ? "pack" : "packs"}
                          </span>
                        </span>
                        <span className="flex min-w-0 items-center gap-1 text-xs text-carbon-muted dark:text-crema/60">
                          <span className={`shrink-0 font-semibold ${ESTADOS[p.estado].clase}`}>{ESTADOS[p.estado].label}</span>
                          {/* El teléfono no cabe aquí con la fecha: se ve al tocar el pedido, como en el resto de Reservas. */}
                          {p.recogida ? (
                            <span className={`min-w-0 truncate font-semibold ${esHoy || atrasado ? "text-terracota" : ""}`}>
                              · {esHoy ? "recoge hoy" : atrasado ? `recogía el ${formatearFechaCorta(p.recogida).dia} ${formatearFechaCorta(p.recogida).mes}` : `recoge el ${formatearFechaCorta(p.recogida).dia} ${formatearFechaCorta(p.recogida).mes}`}
                            </span>
                          ) : null}
                        </span>
                      </button>
                      {p.estado === "RESERVADO" ? (
                        <button
                          type="button"
                          onClick={() => void cambiarEstado(p, "RECOGIDO")}
                          title="Marcar como recogido"
                          aria-label={`Marcar como recogido: ${p.nombre}`}
                          className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-oliva text-crema"
                        >
                          <Icon name="check" className="h-4 w-4" />
                        </button>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
              {ocultos > 0 || verTodos ? (
                <button type="button" onClick={() => setVerTodos((v) => !v)} className="text-center text-sm font-semibold text-carbon-muted underline underline-offset-4 dark:text-crema/65">
                  {verTodos ? "Ver menos" : `Ver todos (${ordenados.length})`}
                </button>
              ) : null}
            </>
          );
        })()
      ) : (
        <p className="text-sm text-carbon-muted dark:text-crema/60">Todavía no hay nadie apuntado.</p>
      )}

      <button type="button" onClick={() => setAbierto("nuevo")} disabled={quedan <= 0} className={`${botonSecundario} disabled:cursor-not-allowed`}>
        <Icon name="plus" className="h-4 w-4" />
        Apuntar un pedido
      </button>

      {abierto ? (
        <FormularioPedido
          pedido={abierto === "nuevo" ? null : abierto}
          quedan={abierto === "nuevo" ? quedan : quedan + abierto.cantidad}
          onClose={() => setAbierto(null)}
          onGuardado={(p) => {
            setDatos((d) => (d ? { ...d, pedidos: d.pedidos.some((x) => x.id === p.id) ? d.pedidos.map((x) => (x.id === p.id ? p : x)) : [...d.pedidos, p] } : d));
            setAbierto(null);
          }}
          onCancelar={
            abierto !== "nuevo" && abierto.estado !== "CANCELADO"
              ? () => {
                  void cambiarEstado(abierto, "CANCELADO");
                  setAbierto(null);
                }
              : undefined
          }
          onBorrar={
            abierto !== "nuevo"
              ? () => {
                  void borrar(abierto);
                  setAbierto(null);
                }
              : undefined
          }
        />
      ) : null}
    </div>
  );
}

function FormularioPedido({
  pedido,
  quedan,
  onClose,
  onGuardado,
  onCancelar,
  onBorrar,
}: {
  pedido: PackGinebraPedido | null;
  /** Cuántos quedarían libres si este pedido no contara (para poder subir su propia cantidad). */
  quedan: number;
  onClose: () => void;
  onGuardado: (p: PackGinebraPedido) => void;
  onCancelar?: () => void;
  onBorrar?: () => void;
}) {
  const [nombre, setNombre] = useState(pedido?.nombre ?? "");
  const [telefono, setTelefono] = useState(pedido?.telefono ?? "");
  const [email, setEmail] = useState(pedido?.email ?? "");
  const [cantidad, setCantidad] = useState(pedido?.cantidad ?? 1);
  const [recogida, setRecogida] = useState(pedido?.recogida ?? "");
  const [notas, setNotas] = useState(pedido?.notas ?? "");
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);

  const guardar = async () => {
    setError(null);
    if (!nombre.trim() || !telefono.trim()) return setError("Falta el nombre o el teléfono");
    setGuardando(true);
    const r = await rpcAdmin<PackGinebraPedido>("laofi_admin_pack_ginebra_guardar", {
      p: { ...(pedido ? { id: pedido.id } : {}), nombre, telefono, email, cantidad, recogida: recogida || null, notas },
    });
    setGuardando(false);
    if (!r.ok) return setError(r.error);
    onGuardado(r.data);
  };

  return (
    <Modal titulo={pedido ? `Pedido de ${pedido.nombre}` : "Apuntar un pedido"} onClose={onClose}>
      <div className="grid gap-4">
        <Campo label="Nombre">
          <input value={nombre} onChange={(e) => setNombre(e.target.value)} className={input} />
        </Campo>
        <Campo label="Teléfono">
          <input value={telefono} onChange={(e) => setTelefono(e.target.value)} inputMode="tel" className={input} />
        </Campo>
        <Campo label="Email (opcional)">
          <input value={email ?? ""} onChange={(e) => setEmail(e.target.value)} type="email" className={input} />
        </Campo>
        <div className="grid grid-cols-2 items-start gap-3">
          <Campo label="Cuántos packs" ayuda={`Quedan ${quedan} libres`}>
            <input
              type="number"
              min={1}
              max={quedan}
              value={cantidad}
              onChange={(e) => setCantidad(Number(e.target.value))}
              className={input}
            />
          </Campo>
          <Campo label="Día de recogida">
            <input type="date" value={recogida ?? ""} onChange={(e) => setRecogida(e.target.value)} className={input} />
          </Campo>
        </div>
        <Campo label="Notas (opcional)">
          <input value={notas ?? ""} onChange={(e) => setNotas(e.target.value)} placeholder="P. ej. «Lo recoge su hijo»" className={input} />
        </Campo>
        {error ? <Aviso>{error}</Aviso> : null}
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => void guardar()} disabled={guardando} className={botonPrimario}>
            {guardando ? "Guardando…" : "Guardar"}
          </button>
          {onCancelar ? (
            <button type="button" onClick={onCancelar} className={botonSecundario}>
              Cancelar pedido
            </button>
          ) : null}
          {onBorrar ? (
            <button type="button" onClick={onBorrar} className="ml-auto text-sm font-semibold text-terracota hover:underline">
              Borrar
            </button>
          ) : null}
        </div>
      </div>
    </Modal>
  );
}
