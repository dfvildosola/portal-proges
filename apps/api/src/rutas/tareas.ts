// Rutas de tareas (qué, quién y para cuándo). Las escribe la pieza D.
//
// Una tarea es lo mínimo (ADR 0013): qué hay que hacer, quién, para cuándo y si está hecha. Sin
// estados intermedios. Todo es del equipo: la lectura filtra por espaciosQueLee y cada escritura
// toma el espacio de la tarea o del servicio donde vive, nunca de la petición.
import { createRoute, z } from "@hono/zod-openapi";
import { db, ORG_PROGES, Prisma } from "@proges/db";
import { Id, Tarea, TareaCambiar, TareaNueva, TareasConsulta, TareasCreadas, TareasDesdeOrden, TareasRespuesta } from "@proges/contrato";
import { nuevoRouter } from "../entorno";
import { ErrorApi } from "../errores";
import { espacioParaEscribirEn, espaciosQueLee, exigirEquipo } from "../permisos";
import { aFechaISO } from "../util/al-contrato";
import { hoyChile } from "../util/fechas";
import { equipoActivo, tareasAbiertas } from "../dominio/trabajo/consultas";
import { tareasDeMisServicios } from "../dominio/trabajo/hoy";
import { exigirResponsableValido } from "../dominio/trabajo/pedidos";
import { tareaAContrato } from "../dominio/trabajo/recorte";
import { seleccionTarea } from "../dominio/trabajo/selecciones";
import { cargaDelEquipo, clasificarPorDia, clasificarPorSemana, fechaDesdeISO, porVencimiento } from "../dominio/trabajo/tareas";
import { errores, json } from "./ayuda";

export const tareas = nuevoRouter();

const ParamId = z.object({ id: Id });

// ---------------------------------------------------------------------------
// Leer
// ---------------------------------------------------------------------------

tareas.openapi(
  createRoute({
    method: "get",
    path: "/tareas",
    tags: ["Tareas"],
    summary: "Las tareas abiertas, según la vista",
    description:
      "Solo el equipo. vista=hoy: mis tareas (atrasadas, de hoy y de mañana, con su propiedad y servicio) y, en `deMisServicios`, las tareas abiertas de otros (o de nadie) en los servicios que llevo, las atrasadas primero. vista=equipo: la carga de cada persona (abiertas, atrasadas y de esta semana). vista=semana: las tareas de cada persona y las que no tiene nadie, para Repartir. Una tarea de un servicio ya cerrado no cuenta.",
    request: { query: TareasConsulta },
    responses: { 200: json(TareasRespuesta, "Las tareas, agrupadas."), ...errores(400, 401, 403) },
  }),
  async (c) => {
    const quien = c.get("quien");
    const persona = exigirEquipo(quien);
    const { vista, cliente } = c.req.valid("query");
    const hoy = hoyChile();
    const orgIds = await espaciosQueLee(quien, cliente);

    if (vista === "hoy") {
      const [mias, deMisServicios] = await Promise.all([
        tareasAbiertas(orgIds, { responsableId: persona.usuario.id }),
        tareasDeMisServicios(orgIds, persona.usuario.id),
      ]);
      const g = clasificarPorDia(mias, hoy);
      return c.json(
        {
          vista: "hoy" as const,
          fecha: aFechaISO(hoy),
          atrasadas: g.atrasadas.map((t) => t.contrato),
          hoy: g.hoy.map((t) => t.contrato),
          manana: g.manana.map((t) => t.contrato),
          masAdelante: g.masAdelante.length,
          deMisServicios,
        },
        200,
      );
    }

    const [abiertas, equipo] = await Promise.all([tareasAbiertas(orgIds), equipoActivo()]);
    if (vista === "equipo") {
      return c.json({ vista: "equipo" as const, personas: cargaDelEquipo(equipo, abiertas, hoy) }, 200);
    }
    return c.json(
      {
        vista: "semana" as const,
        personas: equipo.map((p) => {
          const g = clasificarPorSemana(
            abiertas.filter((t) => t.responsableId === p.id),
            hoy,
          );
          return {
            persona: p,
            atrasadas: g.atrasadas.map((t) => t.contrato),
            estaSemana: g.estaSemana.map((t) => t.contrato),
          };
        }),
        // Las que no tiene nadie, todas (las que vencen antes, primero): es lo que Repartir tiene que repartir.
        sinResponsable: abiertas
          .filter((t) => t.responsableId === null)
          .sort(porVencimiento)
          .map((t) => t.contrato),
      },
      200,
    );
  },
);

// ---------------------------------------------------------------------------
// Agregar
// ---------------------------------------------------------------------------

tareas.openapi(
  createRoute({
    method: "post",
    path: "/servicios/{id}/tareas",
    tags: ["Tareas"],
    summary: "Agregar una tarea a un servicio",
    description:
      "Solo el equipo. Qué hay que hacer, quién (una persona del equipo, o nadie) y para cuándo. Un servicio ya cerrado no recibe tareas nuevas (409).",
    request: { params: ParamId, body: { content: { "application/json": { schema: TareaNueva } }, required: true } },
    responses: { 201: json(Tarea, "La tarea creada."), ...errores(400, 401, 403, 404, 409) },
  }),
  async (c) => {
    const quien = c.get("quien");
    const persona = exigirEquipo(quien);
    const { id } = c.req.valid("param");
    const datos = c.req.valid("json");

    const servicio = await db.servicioEnCurso.findUnique({ where: { id }, select: { organizationId: true, estado: true } });
    const orgId = await espacioParaEscribirEn(quien, servicio?.organizationId);
    if (!servicio) throw new ErrorApi(404, "No se encontró lo que buscas.");
    if (servicio.estado !== "ABIERTO") throw new ErrorApi(409, "Este servicio ya está cerrado.");
    await exigirResponsableValido(datos.responsableId);

    const creada = await db.tarea.create({
      data: {
        organizationId: orgId,
        servicioEnCursoId: id,
        que: datos.que,
        responsableId: datos.responsableId ?? null,
        vence: datos.vence ? fechaDesdeISO(datos.vence) : null,
        creadaPorId: persona.usuario.id,
      },
      select: seleccionTarea,
    });
    return c.json(tareaAContrato(creada), 201);
  },
);

// ---------------------------------------------------------------------------
// Agregar varias a la vez, desde las líneas de la orden
// ---------------------------------------------------------------------------

const MAX_QUE = 300;

// El responsable si sigue activo en el equipo de Proges; si no (se fue, o ya no es del equipo), nadie.
async function responsableActivo(responsableId: string | null): Promise<string | null> {
  if (!responsableId) return null;
  const r = await db.usuario.findFirst({
    where: { id: responsableId, organizationId: ORG_PROGES, rol: "EQUIPO", activo: true },
    select: { id: true },
  });
  return r ? r.id : null;
}

tareas.openapi(
  createRoute({
    method: "post",
    path: "/servicios/{id}/tareas/desde-orden",
    tags: ["Tareas"],
    summary: "Volver tareas las líneas de la orden",
    description:
      "Solo el equipo. De 1 a 50 líneas de la orden de Odoo del servicio se vuelven tareas, todas o ninguna. El texto de cada tarea es el de su línea («ADMP-500 Gestión de desalojos»). Sin `responsableId` va el responsable del servicio; `null` es sin responsable. Si el responsable del servicio ya no está activo en el equipo, la tarea queda sin responsable. Responde 409 si el servicio está cerrado, si su orden está cancelada en Odoo, si es una obra (sus partidas se trabajan con su avance y su recepción) o si una línea ya tiene una tarea abierta (dice cuál); 404 si una línea no es de la orden de este servicio; 400 si una línea ya no está en Odoo o un responsable no es del equipo.",
    request: { params: ParamId, body: { content: { "application/json": { schema: TareasDesdeOrden } }, required: true } },
    responses: { 201: json(TareasCreadas, "Las tareas creadas."), ...errores(400, 401, 403, 404, 409) },
  }),
  async (c) => {
    const quien = c.get("quien");
    const persona = exigirEquipo(quien);
    const { id } = c.req.valid("param");
    const { tareas: pedidas } = c.req.valid("json");

    const servicio = await db.servicioEnCurso.findUnique({
      where: { id },
      select: { organizationId: true, estado: true, tipo: true, responsableId: true },
    });
    const orgId = await espacioParaEscribirEn(quien, servicio?.organizationId);
    if (!servicio) throw new ErrorApi(404, "No se encontró lo que buscas.");
    if (servicio.estado !== "ABIERTO") throw new ErrorApi(409, "Este servicio ya está cerrado.");
    if (servicio.tipo === "OBRA") {
      throw new ErrorApi(409, "En una obra las partidas se trabajan con su avance y su recepción: no se vuelven tareas.");
    }
    const ids = pedidas.map((t) => t.partidaId);
    if (new Set(ids).size !== ids.length) throw new ErrorApi(400, "Una misma línea viene dos veces.");
    for (const responsableId of new Set(pedidas.map((t) => t.responsableId))) await exigirResponsableValido(responsableId);
    // El responsable del servicio puede haberse ido del equipo: si ya no es válido, la tarea queda sin responsable.
    const responsablePorDefecto = await responsableActivo(servicio.responsableId);

    const creadas = await db.$transaction(async (tx) => {
      // Primero se bloquean las líneas, como un candado en cada una (igual que al desenlazar la
      // orden): si dos lotes piden la misma línea a la vez, el segundo espera al primero y recién
      // entonces ve su tarea abierta, así que no se duplica.
      await tx.$queryRaw`SELECT id FROM "Partida" WHERE id IN (${Prisma.join(ids)}) ORDER BY id FOR UPDATE`;
      const ordenDelServicio = await tx.ordenDueno.findUnique({ where: { servicioEnCursoId: id }, select: { estado: true } });
      if (ordenDelServicio?.estado === "CANCELADA") {
        throw new ErrorApi(409, "La orden está cancelada en Odoo: sus líneas ya no son trabajo por hacer.");
      }
      const lineas = await tx.partida.findMany({
        where: { id: { in: ids } },
        select: {
          id: true,
          organizationId: true,
          servicioEnCursoId: true,
          ordenId: true,
          codigo: true,
          descripcion: true,
          quitadaEnOdoo: true,
          tareas: { where: { hechaEl: null }, take: 1, select: { que: true, responsable: { select: { nombre: true } } } },
        },
      });
      const porId = new Map(lineas.map((l) => [l.id, l]));

      const hechas = [];
      for (const pedida of pedidas) {
        const linea = porId.get(pedida.partidaId);
        if (!linea || linea.servicioEnCursoId !== id || linea.organizationId !== orgId || linea.ordenId === null) {
          throw new ErrorApi(404, "Una de las líneas no es de la orden de este servicio.");
        }
        const que = `${linea.codigo ? `${linea.codigo} ` : ""}${linea.descripcion}`.replace(/\s+/g, " ").trim().slice(0, MAX_QUE);
        if (linea.quitadaEnOdoo) {
          throw new ErrorApi(400, `La línea «${que}» ya no está en Odoo: no se vuelve tarea.`);
        }
        const abierta = linea.tareas[0];
        if (abierta) {
          const deQuien = abierta.responsable ? `de ${abierta.responsable.nombre}` : "sin responsable";
          throw new ErrorApi(409, `La línea «${que}» ya tiene una tarea abierta (${deQuien}).`);
        }
        hechas.push(
          await tx.tarea.create({
            data: {
              organizationId: orgId,
              servicioEnCursoId: id,
              partidaId: linea.id,
              que,
              // Sin valor, el responsable del servicio; un null explícito es «sin responsable».
              responsableId: pedida.responsableId === undefined ? responsablePorDefecto : pedida.responsableId,
              vence: pedida.vence ? fechaDesdeISO(pedida.vence) : null,
              creadaPorId: persona.usuario.id,
            },
            select: seleccionTarea,
          }),
        );
      }
      return hechas;
    });
    return c.json({ tareas: creadas.map(tareaAContrato) }, 201);
  },
);

// ---------------------------------------------------------------------------
// Cambiar: editar, marcar hecha o deshacer
// ---------------------------------------------------------------------------

tareas.openapi(
  createRoute({
    method: "patch",
    path: "/tareas/{id}",
    tags: ["Tareas"],
    summary: "Cambiar una tarea o marcarla hecha",
    description:
      "Solo el equipo. Cambia qué, quién o para cuándo (solo si no está hecha), y/o la marca hecha: true la marca, false la deshace. Responde 409 si otra persona la cambió justo antes, si es la tarea «Revisar y repartir» de un pedido (se cierra aceptando o rechazando el pedido) o si su servicio ya está cerrado.",
    request: { params: ParamId, body: { content: { "application/json": { schema: TareaCambiar } }, required: true } },
    responses: { 200: json(Tarea, "La tarea ya cambiada."), ...errores(400, 401, 403, 404, 409) },
  }),
  async (c) => {
    const quien = c.get("quien");
    const persona = exigirEquipo(quien);
    const { id } = c.req.valid("param");
    const cambio = c.req.valid("json");

    const previa = await db.tarea.findUnique({
      where: { id },
      select: { organizationId: true, esRevision: true, partidaId: true, servicioEnCurso: { select: { estado: true } } },
    });
    const orgId = await espacioParaEscribirEn(quien, previa?.organizationId);
    // La tarea de revisión de un pedido la cierra el pedido, no una persona a mano.
    if (previa?.esRevision) {
      throw new ErrorApi(409, "Esta tarea se cierra al aceptar o rechazar el pedido en la columna «Entró» de Servicios.");
    }
    if (previa?.servicioEnCurso.estado !== "ABIERTO") {
      throw new ErrorApi(409, "Este servicio ya está cerrado: sus tareas no se cambian.");
    }
    await exigirResponsableValido(cambio.responsableId);

    // El filtro por estado evita pisar el cambio de otra persona: marcar solo sirve si sigue
    // abierta, deshacer solo si sigue hecha, y editar solo si no está hecha.
    const { hecha } = cambio;
    const cambiar = (cliente: Prisma.TransactionClient | typeof db) =>
      cliente.tarea.updateMany({
        where: { id, organizationId: orgId, hechaEl: hecha === false ? { not: null } : null },
        data: {
          ...(cambio.que !== undefined ? { que: cambio.que } : {}),
          ...(cambio.responsableId !== undefined ? { responsableId: cambio.responsableId } : {}),
          ...(cambio.vence !== undefined ? { vence: cambio.vence ? fechaDesdeISO(cambio.vence) : null } : {}),
          ...(hecha === true ? { hechaEl: new Date(), hechaPorId: persona.usuario.id } : {}),
          ...(hecha === false ? { hechaEl: null, hechaPorId: null } : {}),
        },
      });
    // Reabrir la tarea de una línea del presupuesto: una línea no puede quedar con dos tareas
    // abiertas. Se bloquea la línea (igual que el lote) y se mira que no haya otra abierta.
    const partidaId = previa.partidaId;
    const { count } =
      hecha === false && partidaId
        ? await db.$transaction(async (tx) => {
            await tx.$queryRaw`SELECT id FROM "Partida" WHERE id = ${partidaId} FOR UPDATE`;
            const otra = await tx.tarea.findFirst({
              where: { partidaId, hechaEl: null, id: { not: id } },
              select: { que: true, responsable: { select: { nombre: true } } },
            });
            if (otra) {
              const deQuien = otra.responsable ? `de ${otra.responsable.nombre}` : "sin responsable";
              throw new ErrorApi(
                409,
                `Esta línea del presupuesto ya tiene otra tarea abierta: «${otra.que}» (${deQuien}). Márcala hecha o bórrala antes de reabrir esta.`,
              );
            }
            return cambiar(tx);
          })
        : await cambiar(db);
    if (count !== 1) {
      throw new ErrorApi(
        409,
        hecha === false
          ? "Esa tarea ya estaba abierta."
          : hecha === true
            ? "Esa tarea ya estaba hecha."
            : "La tarea ya está hecha: deshazla antes de editarla.",
      );
    }
    const actual = await db.tarea.findUniqueOrThrow({ where: { id }, select: seleccionTarea });
    return c.json(tareaAContrato(actual), 200);
  },
);

// ---------------------------------------------------------------------------
// Borrar
// ---------------------------------------------------------------------------

tareas.openapi(
  createRoute({
    method: "delete",
    path: "/tareas/{id}",
    tags: ["Tareas"],
    summary: "Borrar una tarea",
    description:
      "Solo el equipo. Solo se borra una tarea sin hacer: lo hecho queda como historia del servicio. La tarea «Revisar y repartir» de un pedido no se borra: se resuelve aceptando o rechazando el pedido.",
    request: { params: ParamId },
    responses: { 204: { description: "Borrada." }, ...errores(401, 403, 404, 409) },
  }),
  async (c) => {
    const quien = c.get("quien");
    exigirEquipo(quien);
    const { id } = c.req.valid("param");

    const previa = await db.tarea.findUnique({ where: { id }, select: { organizationId: true, esRevision: true } });
    const orgId = await espacioParaEscribirEn(quien, previa?.organizationId);
    if (previa?.esRevision) {
      throw new ErrorApi(409, "Esta tarea la abrió un pedido: se resuelve aceptándolo o rechazándolo en la columna «Entró» de Servicios.");
    }
    const { count } = await db.tarea.deleteMany({ where: { id, organizationId: orgId, hechaEl: null } });
    if (count !== 1) throw new ErrorApi(409, "Una tarea hecha no se borra: deshazla antes.");
    return c.body(null, 204);
  },
);
