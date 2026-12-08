import type { DatosFiscales } from "@/lib/print/ticket";
import { SITE, TITULAR } from "@/lib/site";

/**
 * Los datos del propio restaurante, que salen como «cliente» en todos los
 * albaranes (LA OFI, OROTELA S.L., B16982597): el lector no debe tomarlos por
 * el proveedor. Lo del panel (ajuste «fiscal») manda; si falta, los de la escritura.
 */
export function datosPropios(fiscal: DatosFiscales | null | undefined): { nombres: string[]; cif: string | null } {
  const nombres = [SITE.name, SITE.shortName, fiscal?.razon_social, TITULAR.razonSocial].filter((n): n is string => !!n);
  return { nombres: [...new Set(nombres)], cif: fiscal?.nif || TITULAR.nif };
}
