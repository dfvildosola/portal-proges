"use server";
// Lo que se guarda desde Repartir (las tareas de la semana por persona). Cada acción llama a la
// API y, si sale bien, refresca las pantallas que muestran tareas: el tablero de Servicios, Inicio,
// Repartir y Hoy.
import { ejecutar, textoDe, type ResultadoAccion } from "@/lib/acciones";
import { llamar } from "@/lib/api";

const REFRESCAR = ["/servicios", "/inicio", "/repartir", "/hoy"];

/** Le cambia el responsable a una tarea (se llama directo desde el selector «Pasar a…»). */
export async function pasarTarea(tareaId: string, responsableId: string | null): Promise<ResultadoAccion> {
  return ejecutar(() => llamar("PATCH", `/v1/tareas/${tareaId}`, { cuerpo: { responsableId } }), {
    revalidar: REFRESCAR,
  });
}

/** Crea una tarea en un servicio: qué, quién y para cuándo. */
export async function crearTarea(_anterior: ResultadoAccion | null, datos: FormData): Promise<ResultadoAccion> {
  const servicioId = textoDe(datos, "servicioId");
  if (!servicioId) {
    return { ok: false, error: "Elige en qué servicio va la tarea.", campos: { servicioId: "Elige un servicio." } };
  }
  return ejecutar(
    () =>
      llamar("POST", `/v1/servicios/${servicioId}/tareas`, {
        cuerpo: {
          que: textoDe(datos, "que") ?? "",
          responsableId: textoDe(datos, "responsableId") ?? null,
          vence: textoDe(datos, "vence") ?? null,
        },
      }),
    { revalidar: [...REFRESCAR, `/servicios/${servicioId}`] },
  );
}
