// Rutas de la orden de venta de Odoo de un servicio: mirarla, revisarla y enlazarla, ponerla al
// día, desenlazar una cancelada y la bandeja de órdenes sin servicio para la columna «Entró» del
// tablero (ADR 0012, 0014, 0018 y 0019).
//
// En Odoo un presupuesto y una orden son el mismo papel con el mismo folio (S00047): borrador,
// enviado al dueño, confirmado (o cancelado). Cualquier tipo de servicio puede llevar el suyo, no
// solo una obra. El portal nunca escribe en Odoo: solo lee. La ruta solo lee, llama al dominio y
// responde; las reglas viven en dominio/obra/orden-*.ts.
//
// Quién puede qué:
//  - Mirar la orden: el equipo la ve entera; un dueño o la llave de su cliente, recortada (sin
//    precio por línea) y solo si ya se le envió o está confirmada.
//  - Enlazar, actualizar y desenlazar: solo el equipo, en el espacio del propio servicio. Una
//    llave o un dueño reciben 403.
//  - La bandeja de «Entró»: solo el equipo.
import { createRoute, z } from "@hono/zod-openapi";
import { db } from "@proges/db";
import { Id, OrdenActualizada, OrdenDelServicio, OrdenDesenlazada, OrdenesSinEnlazar, OrdenPedido, OrdenRespuesta } from "@proges/contrato";
import { actualizarOrden, desenlazarOrden, revisarOEnlazarOrden } from "../dominio/obra/orden-enlace";
import { ordenesSinEnlazar } from "../dominio/obra/orden-sin-enlazar";
import { cargarOrdenDelServicio, ordenParaDueno, ordenParaEquipo } from "../dominio/obra/orden-vista";
import { servicioParaEscribir } from "../dominio/obra/permisos-obra";
import { ErrorApi } from "../errores";
import { nuevoRouter } from "../entorno";
import { esDueno, exigirEquipo, legible } from "../permisos";
import { errores, json } from "./ayuda";

export const orden = nuevoRouter();

const paramsServicio = z.object({ id: Id.meta({ description: "El id del servicio." }) });
const cuerpo = <T extends z.ZodType>(schema: T) => ({ content: { "application/json": { schema } }, required: true as const });

// ---------------------------------------------------------------------------
// Mirar la orden de un servicio
// ---------------------------------------------------------------------------

orden.openapi(
  createRoute({
    method: "get",
    path: "/servicios/{id}/orden",
    tags: ["Orden de Odoo"],
    summary: "La orden de Odoo de un servicio",
    description:
      "El presupuesto u orden de venta de Odoo enlazado a un servicio de cualquier tipo, con sus líneas en el orden de Odoo. Es la foto guardada la última vez que se trajo (`traidaEl`): no consulta Odoo. Para el equipo (`vista: \"equipo\"`): el estado, la facturación, el total, lo facturado con anticipos y cada línea con su precio, incluidas las que Odoo ya no trae (marcadas). Para un dueño o la llave de un cliente (`vista: \"dueno\"`): solo si ya se le envió o está confirmada, el número, el estado, el total y lo que incluye, sin el precio de cada línea; un borrador o una cancelada sale como `orden: null`. `orden: null` también si el servicio no tiene orden.",
    request: { params: paramsServicio },
    responses: { 200: json(OrdenDelServicio, "La orden del servicio."), ...errores(401, 404) },
  }),
  async (c) => {
    const quien = c.get("quien");
    const { id } = c.req.valid("param");
    const servicio = await legible(
      quien,
      await db.servicioEnCurso.findUnique({
        where: { id },
        select: { id: true, organizationId: true, estado: true, porConfirmar: true, porRevisar: true },
      }),
    );
    if (esDueno(quien)) {
      // Igual que el panel de la obra: un servicio cancelado, por confirmar o por revisar no existe
      // todavía para el dueño.
      if (servicio.estado === "CANCELADO" || servicio.porConfirmar || servicio.porRevisar) {
        throw new ErrorApi(404, "No se encontró lo que buscas.");
      }
      return c.json(ordenParaDueno(await cargarOrdenDelServicio(servicio)), 200);
    }
    return c.json(ordenParaEquipo(await cargarOrdenDelServicio(servicio)), 200);
  },
);

// ---------------------------------------------------------------------------
// Enlazar, poner al día y desenlazar
// ---------------------------------------------------------------------------

orden.openapi(
  createRoute({
    method: "post",
    path: "/servicios/{id}/orden",
    tags: ["Orden de Odoo"],
    summary: "Revisar o enlazar la orden de Odoo",
    description:
      "Trae el presupuesto u orden de venta de Odoo (por su número, «S00047») a un servicio de cualquier tipo, en dos pasos. Con `confirmar: false` solo la lee y dice qué se enlazaría: su estado, su facturación, sus cuentas analíticas y si alguna calza con esta propiedad (`veredicto`), sin guardar nada. Con `confirmar: true`, cuando el equipo ya confirmó que es de esta unidad, guarda la orden con su estado y crea sus líneas (en una obra, las partidas). Se enlaza en cualquier estado menos cancelada (409). Una orden se enlaza a un solo servicio. Odoo solo se lee.",
    request: { params: paramsServicio, body: cuerpo(OrdenPedido) },
    responses: { 200: json(OrdenRespuesta, "La revisión, o la orden ya enlazada."), ...errores(400, 401, 403, 404, 409, 502) },
  }),
  async (c) => {
    const quien = c.get("quien");
    const { id } = c.req.valid("param");
    const { numero, confirmar } = c.req.valid("json");
    const { persona, servicio } = await servicioParaEscribir(quien, id);
    return c.json(await revisarOEnlazarOrden(c.get("dep").odoo, servicio, persona.usuario.id, numero, confirmar), 200);
  },
);

orden.openapi(
  createRoute({
    method: "post",
    path: "/servicios/{id}/orden/actualizar",
    tags: ["Orden de Odoo"],
    summary: "Volver a traer la orden de Odoo",
    description:
      "Trae de nuevo el estado, la facturación y las líneas: las nuevas se agregan, las cambiadas se actualizan y las que Odoo ya no trae se marcan «quitadas en Odoo» (nunca se borran). El avance, la recepción y el maestro de cada partida no se tocan. Si la orden quedó cancelada en Odoo no es un error: se guarda CANCELADA, las líneas quedan como estaban y el mensaje avisa que se puede desenlazar.",
    request: { params: paramsServicio },
    responses: { 200: json(OrdenActualizada, "Lo que cambió y el estado que trajo."), ...errores(401, 403, 404, 409, 502) },
  }),
  async (c) => {
    const { id } = c.req.valid("param");
    const { servicio } = await servicioParaEscribir(c.get("quien"), id);
    return c.json(await actualizarOrden(c.get("dep").odoo, servicio), 200);
  },
);

orden.openapi(
  createRoute({
    method: "delete",
    path: "/servicios/{id}/orden",
    tags: ["Orden de Odoo"],
    summary: "Desenlazar una orden cancelada",
    description:
      "Suelta la orden del servicio y borra sus líneas. Solo si Odoo dice, en este momento, que está cancelada (si no, 409), y solo si ninguna línea tiene trabajo encima: avance, recepción, maestro, fotos o un presupuesto de maestro (409, diciendo cuáles). El servicio queda sin orden y se le puede enlazar otra. Odoo no se toca.",
    request: { params: paramsServicio },
    responses: { 200: json(OrdenDesenlazada, "La orden, desenlazada."), ...errores(401, 403, 404, 409, 502) },
  }),
  async (c) => {
    const { id } = c.req.valid("param");
    const { servicio } = await servicioParaEscribir(c.get("quien"), id);
    return c.json(await desenlazarOrden(c.get("dep").odoo, servicio), 200);
  },
);

// ---------------------------------------------------------------------------
// «Entró» del tablero: los presupuestos enviados y las órdenes confirmadas sin servicio
// ---------------------------------------------------------------------------

orden.openapi(
  createRoute({
    method: "get",
    path: "/odoo/ordenes-sin-enlazar",
    tags: ["Orden de Odoo"],
    summary: "Presupuestos y órdenes de Odoo sin servicio",
    description:
      "Solo el equipo. Los presupuestos enviados y las órdenes confirmadas de Odoo que siguen vivos (ni facturados enteros) y no están enlazados a ningún servicio (los borradores no entran: ADR 0019), de la más nueva a la más vieja. Cada una trae las propiedades cuya cuenta analítica o ROL calza con alguna de sus cuentas, con sus servicios abiertos: el equipo elige y la enlaza pasando por Revisar. Si Odoo no responde, responde igual (200) con `items` vacío y el mensaje en `odooError`.",
    responses: { 200: json(OrdenesSinEnlazar, "Las órdenes sin servicio."), ...errores(401, 403) },
  }),
  async (c) => {
    const quien = c.get("quien");
    exigirEquipo(quien);
    return c.json(await ordenesSinEnlazar(c.get("dep").odoo, quien), 200);
  },
);
