// De qué tipo de servicio parece una orden de Odoo, según lo que tiene adentro. Función pura:
// no toca la base ni Odoo.
//
// Piensa en una boleta del supermercado: por lo que más plata suma (verdura, aseo, carne) dices
// «fue una compra de feria». Igual acá: cada línea tiene un código («RR-001») y un subtotal; el
// prefijo del código dice a qué familia pertenece, y la familia con más plata decide el tipo
// sugerido. Los demás tipos que calzan con lo que trae la orden quedan como «posibles», para que
// el equipo pueda elegir otro.
import type { ServicioTipo } from "@proges/db/enums";
import { tiposDeFamilia } from "../trabajo/catalogo";
import { TIPOS_SERVICIO } from "../trabajo/servicios";

// Lo único que se mira de cada línea: su código de producto y lo que cuesta entera (sin impuesto).
export type LineaParaTipo = { codigo: string | null; subtotal: number };

export type TipoDeOrden = {
  tipoSugerido: ServicioTipo | null;
  tiposPosibles: ServicioTipo[];
};

// A qué tipo suma cada familia de código. Las demás familias (SC-0, SC-400, SC-800…) no cuentan:
// son servicios complementarios que acompañan a cualquier servicio, no dicen de qué es la orden.
const TIPO_DE_FAMILIA: Record<string, ServicioTipo> = {
  RR: "OBRA",
  ADMP: "ADMINISTRACION",
  NV: "VENTA",
  IRP: "INSPECCION",
  ET: "EVALUACION",
};

// La comisión de corretaje es la única línea SC que sí cuenta. En el catálogo se llama «Comision
// por servicio de corretaje arriendo»: suma al arriendo, y la venta queda como posible.
export const COMISION_DE_CORRETAJE = "SC-600";

// A qué tipo suma una línea y qué tipos deja como posibles, o null si no cuenta.
function queCuenta(codigo: string | null): { tipo: ServicioTipo; posibles: ServicioTipo[] } | null {
  const limpio = (codigo ?? "").trim().toUpperCase();
  if (limpio === COMISION_DE_CORRETAJE) return { tipo: "ARRIENDO", posibles: ["ARRIENDO", "VENTA"] };
  const familia = limpio.split("-")[0];
  if (!Object.hasOwn(TIPO_DE_FAMILIA, familia)) return null;
  return { tipo: TIPO_DE_FAMILIA[familia], posibles: tiposDeFamilia(familia) };
}

export function tipoDeOrden(lineas: LineaParaTipo[]): TipoDeOrden {
  // Cuánta plata suma cada tipo, y qué tipos quedan posibles (en el orden en que aparecieron).
  const plataPorTipo = new Map<ServicioTipo, number>();
  const otrosPosibles: ServicioTipo[] = [];
  for (const l of lineas) {
    const cuenta = queCuenta(l.codigo);
    if (!cuenta) continue;
    otrosPosibles.push(...cuenta.posibles);
    plataPorTipo.set(cuenta.tipo, (plataPorTipo.get(cuenta.tipo) ?? 0) + l.subtotal);
  }

  // Si ninguna línea cuenta no se adivina nada: se puede elegir cualquier tipo.
  if (plataPorTipo.size === 0) {
    return { tipoSugerido: null, tiposPosibles: Object.keys(TIPOS_SERVICIO) as ServicioTipo[] };
  }

  // El tipo con más plata. A igual plata gana el que apareció primero (el `>` no reemplaza).
  let tipoSugerido: ServicioTipo | null = null;
  let mayor = -Infinity;
  for (const [tipo, plata] of plataPorTipo) {
    if (plata > mayor) {
      tipoSugerido = tipo;
      mayor = plata;
    }
  }

  // El sugerido va primero; el Set no repite.
  const posibles = new Set<ServicioTipo>([...(tipoSugerido ? [tipoSugerido] : []), ...otrosPosibles]);
  return { tipoSugerido, tiposPosibles: [...posibles] };
}
