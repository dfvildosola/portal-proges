// La orden de Odoo de un servicio, para mirarla (GET /v1/servicios/{id}/orden; ADR 0018).
//
// Vale para cualquier tipo de servicio: en una obra las líneas son las mismas partidas del panel;
// en una venta o una administración, una lista para leer. Aquí se lee de la base (nunca de Odoo:
// se muestra la foto que se guardó al enlazar o actualizar, con su fecha) y se arma lo que ve cada
// uno.
//
// El recorte del dueño arma un objeto NUEVO, campo por campo (la regla de oro de LEEME.md): solo
// el número, el estado, el total y lo que incluye, sin el precio de cada línea ni las líneas que
// Odoo ya no trae. Y solo si la orden ya se le envió o está confirmada: un borrador todavía no es
// una oferta y uno cancelado no le sirve (ADR 0018 §4).
import { db } from "@proges/db";
import type * as contrato from "@proges/contrato";
import { aFechaHoraISO, aFechaISO, aMonto } from "../../util/al-contrato";
import { estadoParaDueno } from "./orden-odoo";

// `servicio` ya pasó por los permisos (legible). Todo se filtra por el servicio Y por su espacio.
export async function cargarOrdenDelServicio(servicio: { id: string; organizationId: string }) {
  const orden = await db.ordenDueno.findFirst({
    where: { servicioEnCursoId: servicio.id, organizationId: servicio.organizationId },
    select: {
      id: true,
      numero: true,
      odooOrderId: true,
      estado: true,
      facturacion: true,
      total: true,
      moneda: true,
      facturado: true,
      traidaEl: true,
    },
  });
  if (!orden) return null;
  // Solo las líneas de esta orden (no las anotadas a mano), en el orden en que vienen en Odoo.
  const lineas = await db.partida.findMany({
    where: { ordenId: orden.id, servicioEnCursoId: servicio.id, organizationId: servicio.organizationId },
    orderBy: { posicion: "asc" },
    select: {
      id: true,
      recinto: true,
      codigo: true,
      descripcion: true,
      cantidad: true,
      unidad: true,
      precioDueno: true,
      moneda: true,
      quitadaEnOdoo: true,
      // La tarea abierta de la línea (una sola; la más antigua), para el equipo.
      tareas: {
        where: { hechaEl: null },
        orderBy: { createdAt: "asc" },
        take: 1,
        select: { id: true, que: true, vence: true, responsable: { select: { id: true, nombre: true } } },
      },
    },
  });
  return { ...orden, lineas };
}

export type OrdenDelServicioCargada = Awaited<ReturnType<typeof cargarOrdenDelServicio>>;

export function ordenParaEquipo(orden: OrdenDelServicioCargada): contrato.OrdenDelServicioEquipo {
  if (!orden) return { vista: "equipo", orden: null };
  return {
    vista: "equipo",
    orden: {
      numero: orden.numero,
      odooOrderId: orden.odooOrderId,
      estado: orden.estado,
      facturacion: orden.facturacion,
      total: aMonto(orden.total, orden.moneda),
      facturadoAlDueno: aMonto(orden.facturado, orden.moneda),
      traidaEl: aFechaHoraISO(orden.traidaEl),
      lineas: orden.lineas.map((l) => ({
        id: l.id,
        recinto: l.recinto,
        codigo: l.codigo,
        descripcion: l.descripcion,
        cantidad: l.cantidad === null ? null : l.cantidad.toFixed(),
        unidad: l.unidad,
        precio: l.precioDueno === null ? null : aMonto(l.precioDueno, l.moneda),
        quitadaEnOdoo: l.quitadaEnOdoo,
        tarea: l.tareas[0]
          ? {
              id: l.tareas[0].id,
              que: l.tareas[0].que,
              responsable: l.tareas[0].responsable ? { id: l.tareas[0].responsable.id, nombre: l.tareas[0].responsable.nombre } : null,
              vence: l.tareas[0].vence ? aFechaISO(l.tareas[0].vence) : null,
            }
          : null,
      })),
    },
  };
}

export function ordenParaDueno(orden: OrdenDelServicioCargada): contrato.OrdenDelServicioDueno {
  const estado = orden ? estadoParaDueno(orden.estado) : null;
  if (!orden || !estado) return { vista: "dueno", orden: null };
  return {
    vista: "dueno",
    orden: {
      numero: orden.numero,
      estado,
      total: aMonto(orden.total, orden.moneda),
      // Lo que Odoo ya no trae no existe para el dueño.
      lineas: orden.lineas
        .filter((l) => !l.quitadaEnOdoo)
        .map((l) => ({
          recinto: l.recinto,
          descripcion: l.descripcion,
          cantidad: l.cantidad === null ? null : l.cantidad.toFixed(),
          unidad: l.unidad,
        })),
    },
  };
}
