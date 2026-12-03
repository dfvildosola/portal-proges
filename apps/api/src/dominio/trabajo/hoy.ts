// «De mis servicios» en Hoy: lo que otros (o nadie) tienen que hacer en los servicios que yo llevo.
//
// Quien responde ante el dueño por un servicio es su responsable, aunque las tareas las haga otra
// persona. Esta consulta es solo para eso: no toca `tareasAbiertas`, que usan la carga del equipo,
// la semana y el Inicio y no deben cambiar.
import { db } from "@proges/db";
import type { TareaConServicio } from "@proges/contrato";
import { clientesPorId } from "./consultas";
import { tareaConServicio } from "./recorte";
import { seleccionTareaConServicio } from "./selecciones";
import { porVencimiento } from "./tareas";

// Las tareas abiertas de servicios ABIERTOS que llevo yo y que tienen otro responsable o ninguno.
// Las mías no se repiten aquí (ya están arriba en Hoy). No entra «Revisar y repartir». Salen las
// que vencen antes primero (las atrasadas quedan arriba) y las sin fecha al final.
export async function tareasDeMisServicios(orgIds: string[], personaId: string): Promise<TareaConServicio[]> {
  const filas = await db.tarea.findMany({
    where: {
      organizationId: { in: orgIds },
      hechaEl: null,
      esRevision: false,
      servicioEnCurso: { estado: "ABIERTO", responsableId: personaId },
      // `not` no deja pasar los null en SQL: «sin responsable» se pide aparte.
      OR: [{ responsableId: null }, { responsableId: { not: personaId } }],
    },
    select: seleccionTareaConServicio,
  });
  filas.sort((a, b) => porVencimiento(a, b) || a.createdAt.getTime() - b.createdAt.getTime());
  const clienteDe = await clientesPorId(filas.map((t) => t.organizationId));
  return filas.map((t) => tareaConServicio(t, clienteDe(t.organizationId)));
}
