"use server";
// Lo que se guarda desde las tarjetas «Entró» del tablero de Servicios: abrir un servicio a mano
// (o desde un presupuesto de Odoo) y aceptar o rechazar el pedido de un dueño. Cada acción llama a
// la API y, si sale bien, refresca todas las pantallas que muestran lo mismo desde otro ángulo.
import { redirect } from "next/navigation";
import { ejecutar, textoDe, type ResultadoAccion } from "@/lib/acciones";
import { llamar } from "@/lib/api";

const REFRESCAR = ["/servicios", "/inicio", "/repartir", "/hoy"];

// Un campo de «elige a alguien» vacío significa «sin responsable»: la API lo espera como null.
function responsableDe(datos: FormData): string | null {
  return textoDe(datos, "responsableId") ?? null;
}

/**
 * Abre un servicio a mano en una propiedad. Si viene `numeroOrden` (cuando se abre desde un
 * presupuesto de Odoo sin servicio), al abrir bien lleva a la ficha del servicio nuevo con el
 * número ya escrito para enlazarlo. Sin número, se queda en el tablero y la tarjeta nueva aparece.
 */
export async function abrirServicio(_anterior: ResultadoAccion | null, datos: FormData): Promise<ResultadoAccion> {
  let nuevoId: string | null = null;
  const resultado = await ejecutar(
    async () => {
      // La API responde 201 con la ficha del servicio nuevo; de ahí sale su id.
      const ficha = await llamar<{ id: string }>("POST", "/v1/servicios", {
        cuerpo: {
          propiedadId: textoDe(datos, "propiedadId") ?? "",
          servicioId: textoDe(datos, "servicioId") ?? "",
          tipo: textoDe(datos, "tipo"),
          responsableId: responsableDe(datos),
          nota: textoDe(datos, "nota") ?? null,
        },
      });
      nuevoId = ficha.id;
    },
    { revalidar: REFRESCAR },
  );
  const numeroOrden = textoDe(datos, "numeroOrden");
  // `redirect` va afuera de `ejecutar`: funciona lanzando una excepción especial de Next.
  if (resultado.ok && numeroOrden && nuevoId) {
    redirect(`/servicios/${encodeURIComponent(nuevoId)}?orden=${encodeURIComponent(numeroOrden)}`);
  }
  return resultado;
}

/** Acepta un pedido de cliente: elige el servicio del catálogo y quién lo lleva. */
export async function aceptarPedido(_anterior: ResultadoAccion | null, datos: FormData): Promise<ResultadoAccion> {
  const pedidoId = textoDe(datos, "pedidoId");
  if (!pedidoId) return { ok: false, error: "Falta elegir el pedido.", campos: {} };
  return ejecutar(
    () =>
      llamar("POST", `/v1/pedidos/${pedidoId}/aceptar`, {
        cuerpo: {
          servicioId: textoDe(datos, "servicioId") ?? "",
          responsableId: responsableDe(datos),
          nota: textoDe(datos, "nota") ?? null,
        },
      }),
    { revalidar: REFRESCAR },
  );
}

/** Rechaza un pedido; el motivo lo ve quien lo pidió. */
export async function rechazarPedido(_anterior: ResultadoAccion | null, datos: FormData): Promise<ResultadoAccion> {
  const pedidoId = textoDe(datos, "pedidoId");
  if (!pedidoId) return { ok: false, error: "Falta elegir el pedido.", campos: {} };
  return ejecutar(
    () => llamar("POST", `/v1/pedidos/${pedidoId}/rechazar`, { cuerpo: { motivo: textoDe(datos, "motivo") ?? "" } }),
    { revalidar: REFRESCAR },
  );
}
