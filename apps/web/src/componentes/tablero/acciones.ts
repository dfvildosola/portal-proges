"use server";
// Lo que se guarda desde las tarjetas «Entró» del tablero de Servicios: abrir un servicio a mano,
// abrirlo o enlazarlo desde un presupuesto de Odoo, y aceptar o rechazar el pedido de un dueño.
// Ninguna navega a otra pantalla: cada acción llama a la API y, si sale bien, refresca todas las
// pantallas que muestran lo mismo desde otro ángulo. Las que mueven un servicio de columna vuelven
// al mismo tablero con `?nuevo=<id>`, que marca la tarjeta y la trae a la vista: si no, con 30
// tarjetas en una columna, parece que desapareció (Diego, 2026-12-03).
import { redirect } from "next/navigation";
import { ejecutar, textoDe, type ResultadoAccion } from "@/lib/acciones";
import { llamar } from "@/lib/api";

const REFRESCAR = ["/servicios", "/inicio", "/repartir", "/hoy"];

// Después de mover un servicio de columna: el mismo tablero, con su tarjeta marcada. `redirect`
// funciona lanzando una excepción especial de Next, por eso se llama fuera de `ejecutar`.
function mostrarEnElTablero(resultado: ResultadoAccion, servicioId: string | null): ResultadoAccion {
  if (resultado.ok && servicioId) redirect(`/servicios?nuevo=${encodeURIComponent(servicioId)}`);
  return resultado;
}

// Un campo de «elige a alguien» vacío significa «sin responsable»: la API lo espera como null.
function responsableDe(datos: FormData): string | null {
  return textoDe(datos, "responsableId") ?? null;
}

/**
 * Abre un servicio a mano en una propiedad. Se queda en el tablero, con la tarjeta nueva marcada
 * en su columna.
 */
export async function abrirServicio(_anterior: ResultadoAccion | null, datos: FormData): Promise<ResultadoAccion> {
  let servicioId: string | null = null;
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
      servicioId = ficha.id;
    },
    { revalidar: REFRESCAR },
  );
  return mostrarEnElTablero(resultado, servicioId);
}

/**
 * Abre un servicio desde un presupuesto de Odoo sin servicio y le enlaza la orden, todo en un
 * paso. Se queda en el tablero: la tarjeta sale de «Entró» y el servicio aparece marcado en «Sin
 * responsable». Si la API rechaza (falta el tipo, otra persona ya lo enlazó), el mensaje se ve en
 * la tarjeta.
 */
export async function abrirDesdeOrden(_anterior: ResultadoAccion | null, datos: FormData): Promise<ResultadoAccion> {
  const numero = textoDe(datos, "numero");
  if (!numero) return { ok: false, error: "Falta el número del presupuesto.", campos: {} };
  let servicioId: string | null = null;
  const resultado = await ejecutar(
    async () => {
      const abierto = await llamar<{ servicioId: string }>("POST", `/v1/odoo/ordenes/${encodeURIComponent(numero)}/abrir`, {
        cuerpo: { propiedadId: textoDe(datos, "propiedadId") ?? "", tipo: textoDe(datos, "tipo") },
      });
      servicioId = abierto.servicioId;
    },
    { revalidar: REFRESCAR },
  );
  return mostrarEnElTablero(resultado, servicioId);
}

/**
 * Enlaza un presupuesto de Odoo a un servicio que ya existe. Sin ficha de por medio: el equipo ya
 * vio el servicio en la tarjeta y tocó «Enlazar a…», así que se manda confirmado.
 */
export async function enlazarOrden(_anterior: ResultadoAccion | null, datos: FormData): Promise<ResultadoAccion> {
  const numero = textoDe(datos, "numero");
  const servicioId = textoDe(datos, "servicioId");
  if (!numero || !servicioId) return { ok: false, error: "Falta el presupuesto o el servicio.", campos: {} };
  const resultado = await ejecutar(
    () => llamar("POST", `/v1/servicios/${encodeURIComponent(servicioId)}/orden`, { cuerpo: { numero, confirmar: true } }),
    { revalidar: [...REFRESCAR, `/servicios/${servicioId}`] },
  );
  return mostrarEnElTablero(resultado, servicioId);
}

/** Acepta un pedido de cliente: elige el servicio del catálogo y quién lo lleva. */
export async function aceptarPedido(_anterior: ResultadoAccion | null, datos: FormData): Promise<ResultadoAccion> {
  const pedidoId = textoDe(datos, "pedidoId");
  if (!pedidoId) return { ok: false, error: "Falta elegir el pedido.", campos: {} };
  let servicioId: string | null = null;
  const resultado = await ejecutar(
    async () => {
      // La API responde con el pedido ya aceptado, que trae el servicio abierto.
      const pedido = await llamar<{ servicioId: string | null }>("POST", `/v1/pedidos/${pedidoId}/aceptar`, {
        cuerpo: {
          servicioId: textoDe(datos, "servicioId") ?? "",
          responsableId: responsableDe(datos),
          nota: textoDe(datos, "nota") ?? null,
        },
      });
      servicioId = pedido.servicioId;
    },
    { revalidar: REFRESCAR },
  );
  return mostrarEnElTablero(resultado, servicioId);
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
