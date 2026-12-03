"use server";
// Lo que se guarda desde las tarjetas «Entró» del tablero de Servicios: abrir un servicio a mano,
// abrirlo o enlazarlo desde un presupuesto de Odoo, y aceptar o rechazar el pedido de un dueño.
// Ninguna navega a otra pantalla: cada acción llama a la API y, si sale bien, refresca todas las
// pantallas que muestran lo mismo desde otro ángulo (el tablero queda donde estaba).
import { ejecutar, textoDe, type ResultadoAccion } from "@/lib/acciones";
import { llamar } from "@/lib/api";

const REFRESCAR = ["/servicios", "/inicio", "/repartir", "/hoy"];

// Un campo de «elige a alguien» vacío significa «sin responsable»: la API lo espera como null.
function responsableDe(datos: FormData): string | null {
  return textoDe(datos, "responsableId") ?? null;
}

/**
 * Abre un servicio a mano en una propiedad. No navega: el tablero se refresca y la tarjeta nueva
 * aparece en «Sin responsable».
 */
export async function abrirServicio(_anterior: ResultadoAccion | null, datos: FormData): Promise<ResultadoAccion> {
  return ejecutar(
    () =>
      llamar("POST", "/v1/servicios", {
        cuerpo: {
          propiedadId: textoDe(datos, "propiedadId") ?? "",
          servicioId: textoDe(datos, "servicioId") ?? "",
          tipo: textoDe(datos, "tipo"),
          responsableId: responsableDe(datos),
          nota: textoDe(datos, "nota") ?? null,
        },
      }),
    { revalidar: REFRESCAR },
  );
}

/**
 * Abre un servicio desde un presupuesto de Odoo sin servicio y le enlaza la orden, todo en un
 * paso. Se queda en el tablero: la tarjeta sale de «Entró» y el servicio aparece en «Sin
 * responsable». Si la API rechaza (falta el tipo, otra persona ya lo enlazó), el mensaje se ve en
 * la tarjeta.
 */
export async function abrirDesdeOrden(_anterior: ResultadoAccion | null, datos: FormData): Promise<ResultadoAccion> {
  const numero = textoDe(datos, "numero");
  if (!numero) return { ok: false, error: "Falta el número del presupuesto.", campos: {} };
  return ejecutar(
    () =>
      llamar("POST", `/v1/odoo/ordenes/${encodeURIComponent(numero)}/abrir`, {
        cuerpo: { propiedadId: textoDe(datos, "propiedadId") ?? "", tipo: textoDe(datos, "tipo") },
      }),
    { revalidar: REFRESCAR },
  );
}

/**
 * Enlaza un presupuesto de Odoo a un servicio que ya existe. Sin ficha de por medio: el equipo ya
 * vio el servicio en la tarjeta y tocó «Enlazar a…», así que se manda confirmado.
 */
export async function enlazarOrden(_anterior: ResultadoAccion | null, datos: FormData): Promise<ResultadoAccion> {
  const numero = textoDe(datos, "numero");
  const servicioId = textoDe(datos, "servicioId");
  if (!numero || !servicioId) return { ok: false, error: "Falta el presupuesto o el servicio.", campos: {} };
  return ejecutar(
    () => llamar("POST", `/v1/servicios/${encodeURIComponent(servicioId)}/orden`, { cuerpo: { numero, confirmar: true } }),
    { revalidar: [...REFRESCAR, `/servicios/${servicioId}`] },
  );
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
