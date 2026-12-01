// Los nombres con que se escriben en pantalla las listas de valores de la API (las que en el
// contrato son MAYÚSCULAS: «NOTARIA», «DUENO»). Un solo lugar, para que todas las pantallas digan
// lo mismo.
import type { Esperando, EsperandoA, EstadoOrden, FacturacionOrden, ServicioEstado, ServicioTipo } from "@proges/contrato";
import type { TonoDeInsignia } from "@/componentes/ui/insignia";

export const ETIQUETA_ESPERANDO_A: Record<EsperandoA, string> = {
  CONSERVADOR: "Conservador",
  NOTARIA: "Notaría",
  MUNICIPALIDAD: "Municipalidad",
  MAESTRO: "Maestro",
  DUENO: "Dueño",
  BANCO: "Banco",
  OTRO: "Otro",
};

// A quién se espera, en minúscula para ir dentro de una frase («Esperando a notaría»). «Otro» no
// dice nada solo: se usa el detalle que escribió el equipo, tal cual.
export function aQuienSeEspera(esperando: Esperando): string {
  return esperando.a === "OTRO" && esperando.detalle ? esperando.detalle : ETIQUETA_ESPERANDO_A[esperando.a].toLowerCase();
}

export const ETIQUETA_TIPO_SERVICIO: Record<ServicioTipo, string> = {
  EVALUACION: "Evaluación",
  INSPECCION: "Inspección",
  VENTA: "Venta",
  ARRIENDO: "Arriendo",
  OBRA: "Obra",
  ADMINISTRACION: "Administración",
};

export const ETIQUETA_ESTADO_SERVICIO: Record<ServicioEstado, string> = {
  ABIERTO: "En curso",
  TERMINADO: "Terminado",
  CANCELADO: "Cancelado",
};

/** Pasados estos días esperando a alguien, el servicio se considera trabado (se pinta de rojo). */
export const DIAS_PARA_TRABADO = 10;

// La orden de venta de Odoo (ADR 0018). Cada estado lleva su texto y el color de su insignia:
// `ok` quiere decir «el dueño ya dijo que sí» y `bad`, «se anuló».
export const ESTADO_ORDEN: Record<EstadoOrden, { texto: string; tono: TonoDeInsignia }> = {
  PRESUPUESTO: { texto: "Presupuesto (borrador)", tono: "neutro" },
  ENVIADO: { texto: "Enviado · por aprobar", tono: "warn" },
  CONFIRMADA: { texto: "Confirmada", tono: "ok" },
  CANCELADA: { texto: "Cancelada en Odoo", tono: "bad" },
};

export const FACTURACION_ORDEN: Record<FacturacionOrden, { texto: string; tono: TonoDeInsignia }> = {
  NADA: { texto: "Sin facturar", tono: "neutro" },
  POR_FACTURAR: { texto: "Por facturar", tono: "warn" },
  FACTURADA: { texto: "Facturada", tono: "ok" },
};

/** Lo que ve el dueño: solo dos estados, porque un borrador o una orden anulada no se le muestran. */
export const ESTADO_ORDEN_DUENO: Record<"ENVIADO" | "CONFIRMADA", { texto: string; tono: TonoDeInsignia }> = {
  ENVIADO: { texto: "Por aprobar", tono: "warn" },
  CONFIRMADA: { texto: "Aprobado", tono: "ok" },
};
