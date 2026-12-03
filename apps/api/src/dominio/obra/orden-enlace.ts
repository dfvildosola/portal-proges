// Traer la orden de Odoo a un servicio: revisar, enlazar, volver a traer y desenlazar (ADR 0012,
// 0014 y 0018).
//
// Piensa en copiar a mano una cotización: primero la lees entera y confirmas que es del cliente
// correcto (revisar, no escribe nada); después la copias (enlazar). Odoo no se toca nunca: solo se
// lee. La orden se vuelve a leer de Odoo en cada paso: lo que se mostró en pantalla no se da por
// bueno. Las reglas de comparación (cuenta analítica, qué líneas son nuevas o quedaron quitadas,
// qué estado es cuál) viven en orden-odoo.ts como funciones puras.
//
// Nada de esto mira el tipo del servicio: una obra, una venta o una administración enlazan su
// orden igual (ADR 0018). En una obra las líneas son partidas con avance; en lo demás, una lista.
import { db, Prisma } from "@proges/db";
import type * as contrato from "@proges/contrato";
import { ErrorApi } from "../../errores";
import type { OrdenOdoo } from "../../integraciones/odoo";
import type { Odoo } from "../../integraciones/tipos";
import { aMonto } from "../../util/al-contrato";
import {
  codigosDeCuentas,
  compararCuenta,
  estadoDeOrden,
  facturacionDeOrden,
  planDeOrden,
  type PartidaExistente,
  type PlanDeOrden,
} from "./orden-odoo";
import { exigirAbierto, type servicioParaEscribir } from "./permisos-obra";

type ServicioCargado = Awaited<ReturnType<typeof servicioParaEscribir>>["servicio"];

// Lo que se lee de Odoo, con el estado y la facturación ya en las palabras del portal.
export type OrdenLeida = { orden: OrdenOdoo; estado: contrato.EstadoOrden; facturacion: contrato.FacturacionOrden };

// Lee la orden en Odoo, en cualquier estado. Una orden que no existe es 404 con el campo `numero`;
// Odoo caído, o un estado que el portal no conoce, 502.
export async function traerOrden(odoo: Odoo, numero: string): Promise<OrdenLeida> {
  let orden: OrdenOdoo;
  try {
    orden = await odoo.leerOrden(numero);
  } catch (e) {
    const mensaje = e instanceof Error ? e.message : "No se pudo leer la orden en Odoo.";
    if (/^No existe la orden/.test(mensaje)) throw new ErrorApi(404, mensaje, { numero: mensaje });
    // «Odoo no respondió en 15 segundos.» ya dice que es Odoo: no se le antepone de nuevo.
    throw new ErrorApi(502, mensaje.startsWith("Odoo") ? mensaje : `Odoo no respondió: ${mensaje}`);
  }
  try {
    return { orden, estado: estadoDeOrden(orden.estado), facturacion: facturacionDeOrden(orden.facturacion) };
  } catch (e) {
    throw new ErrorApi(502, `${orden.numero}: ${e instanceof Error ? e.message : "Odoo entregó algo que el portal no entiende."}`);
  }
}

// La orden que está en Odoo con ese número tiene que ser la misma que se enlazó (mismo id).
function exigirMismaOrden(leida: OrdenLeida, odooOrderId: number): void {
  if (leida.orden.id !== odooOrderId) {
    throw new ErrorApi(
      409,
      `En Odoo, ${leida.orden.numero} ya no es la misma orden que se enlazó. Avísale a quien administra el portal.`,
    );
  }
}

// Una cancelada no se enlaza: ya no corre. (Si se cancela después de enlazarla, se desenlaza.)
export function exigirNoCancelada(leida: OrdenLeida): void {
  if (leida.estado === "CANCELADA") {
    const mensaje = `La orden ${leida.orden.numero} está cancelada en Odoo.`;
    throw new ErrorApi(409, mensaje, { numero: mensaje });
  }
}

// Una orden se enlaza a un solo servicio: si ya cuelga de otro, 409.
export async function exigirOrdenNoEnlazada(orden: OrdenOdoo): Promise<void> {
  const otra = await db.ordenDueno.findFirst({
    where: { odooOrderId: orden.id },
    select: { servicioEnCurso: { select: { property: { select: { direccion: true } }, servicio: { select: { nombre: true } } } } },
  });
  if (otra) {
    const { property, servicio: catalogo } = otra.servicioEnCurso;
    const mensaje = `La orden ${orden.numero} ya está enlazada a otro servicio: «${catalogo.nombre}» en ${property.direccion}.`;
    throw new ErrorApi(409, mensaje, { numero: mensaje });
  }
}

// Además, un servicio lleva una sola orden.
async function exigirOrdenLibre(servicio: ServicioCargado, orden: OrdenOdoo): Promise<void> {
  if (servicio.orden) {
    throw new ErrorApi(409, `Este servicio ya tiene la orden ${servicio.orden.numero}. Usa «Volver a traer la orden» para ponerla al día.`, {
      numero: "Este servicio ya tiene una orden enlazada.",
    });
  }
  await exigirOrdenNoEnlazada(orden);
}

// Las columnas de la llave única que chocó en un P2002 («ya existe uno igual»). Prisma 7 con el
// adaptador de Postgres no llena `meta.target`: las trae en `meta.driverAdapterError.cause.
// constraint.fields`, entre comillas ("odooOrderId"). Se leen los dos lugares, sin las comillas.
function camposDelChoque(e: Prisma.PrismaClientKnownRequestError): string[] {
  const meta = e.meta as
    | { target?: unknown; driverAdapterError?: { cause?: { constraint?: { fields?: unknown } } } }
    | undefined;
  const campos = meta?.target ?? meta?.driverAdapterError?.cause?.constraint?.fields;
  if (typeof campos === "string") return [campos.replaceAll('"', "")];
  return Array.isArray(campos) ? campos.map((c) => String(c).replaceAll('"', "")) : [];
}

// Dos enlaces a la vez: el segundo choca con una llave única. Cuál dice qué pasó. Devuelve el error
// para lanzarlo (`throw explicarChoque(e, numero)`): si no es un choque conocido, devuelve el mismo.
export function explicarChoque(e: unknown, numero: string): unknown {
  if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
    const campos = camposDelChoque(e);
    if (campos.includes("odooOrderId")) {
      const mensaje = `La orden ${numero} ya está enlazada a otro servicio.`;
      return new ErrorApi(409, mensaje, { numero: mensaje });
    }
    if (campos.includes("servicioEnCursoId")) return new ErrorApi(409, "Este servicio ya tiene una orden enlazada.");
  }
  return e;
}

// Si la propiedad aún no tiene su cuenta analítica y la orden trae una sola, esa cuenta queda
// guardada para la próxima orden. Si trae varias (cubre varias unidades), no se adivina cuál es la
// de esta. Devuelve la cuenta a guardar, o null si no hay nada que guardar.
export function cuentaParaGuardar(propiedad: { odooCuentaAnalitica: string | null }, orden: OrdenOdoo): string | null {
  const codigos = codigosDeCuentas(orden.cuentasAnaliticas);
  return !propiedad.odooCuentaAnalitica && codigos.length === 1 ? codigos[0] : null;
}

// Lo que se guarda al enlazar una orden, dentro de una transacción que arma quien llama (así el
// servicio recién creado, si lo hay, queda en la misma): la orden con su estado y facturación, sus
// partidas y la cuenta analítica de la propiedad. La comparten «enlazar a un servicio» y «abrir
// el servicio desde la orden».
export async function guardarEnlace(
  tx: Prisma.TransactionClient,
  d: {
    orgId: string;
    servicioId: string;
    propiedadId: string;
    leida: OrdenLeida;
    plan: PlanDeOrden;
    cuenta: string | null;
    usuarioId: string;
  },
): Promise<void> {
  const { orden, estado, facturacion } = d.leida;
  const creada = await tx.ordenDueno.create({
    data: {
      organizationId: d.orgId,
      servicioEnCursoId: d.servicioId,
      numero: orden.numero,
      odooOrderId: orden.id,
      total: d.plan.total,
      moneda: d.plan.moneda,
      facturado: d.plan.facturado,
      estado,
      facturacion,
    },
  });
  await tx.partida.createMany({
    data: d.plan.nuevas.map((p) => ({
      organizationId: d.orgId,
      servicioEnCursoId: d.servicioId,
      ordenId: creada.id,
      moneda: d.plan.moneda,
      ...p,
    })),
  });
  if (d.cuenta !== null) {
    await tx.property.update({ where: { id: d.propiedadId }, data: { odooCuentaAnalitica: d.cuenta, modificadoPorId: d.usuarioId } });
  }
}

// Lo que el equipo tiene que saber antes de confirmar.
function avisosDeOrden(estado: contrato.EstadoOrden, plan: PlanDeOrden): string[] {
  const avisos: string[] = [];
  if (estado === "PRESUPUESTO") avisos.push("Es un presupuesto en borrador: el dueño no lo verá hasta que se le envíe.");
  if (estado === "ENVIADO") avisos.push("Es un presupuesto enviado, todavía sin aprobar: puede cambiar.");
  if (plan.totalPartidas === 0) avisos.push("La orden no tiene líneas de trabajo.");
  return avisos;
}

// planDeOrden rechaza una moneda que no sea CLP ni UF con un Error común: hacia la web, un 400.
export function planOError(orden: OrdenOdoo, existentes: PartidaExistente[]): PlanDeOrden {
  try {
    return planDeOrden(orden, existentes);
  } catch (e) {
    const mensaje = e instanceof Error ? e.message : "No se pudo leer la orden.";
    throw new ErrorApi(400, mensaje, { numero: mensaje });
  }
}

async function revisionDe(servicio: ServicioCargado, leida: OrdenLeida, plan: PlanDeOrden): Promise<contrato.OrdenRevision> {
  const { orden } = leida;
  // Las propiedades del mismo cliente: una cuenta puede cubrir dos deptos.
  const delCliente = await db.property.findMany({
    where: { organizationId: servicio.organizationId },
    select: { id: true, direccion: true, rolSII: true, odooCuentaAnalitica: true },
  });
  const veredicto = compararCuenta(orden.cuentasAnaliticas, servicio.property, delCliente);
  return {
    numero: orden.numero,
    clienteOdoo: orden.cliente,
    estado: leida.estado,
    facturacion: leida.facturacion,
    total: aMonto(plan.total, plan.moneda),
    facturadoAlDueno: aMonto(plan.facturado, plan.moneda),
    anticipos: plan.anticipos,
    recintos: plan.recintos,
    partidas: plan.totalPartidas,
    cuentasAnaliticas: codigosDeCuentas(orden.cuentasAnaliticas),
    propiedad: servicio.property.direccion,
    veredicto: veredicto.tipo,
    mensajeCuenta: veredicto.mensaje,
    avisos: avisosDeOrden(leida.estado, plan),
  };
}

// Revisa (confirmar = false) o enlaza (confirmar = true) la orden de Odoo a este servicio.
export async function revisarOEnlazarOrden(
  odoo: Odoo,
  servicio: ServicioCargado,
  usuarioId: string,
  numero: string,
  confirmar: boolean,
): Promise<contrato.OrdenRespuesta> {
  exigirAbierto(servicio.estado);
  const leida = await traerOrden(odoo, numero);
  const { orden } = leida;
  exigirNoCancelada(leida);
  await exigirOrdenLibre(servicio, orden);
  const plan = planOError(orden, []);
  const revision = await revisionDe(servicio, leida, plan);
  if (!confirmar) return { enlazada: false, revision, mensaje: null };

  const orgId = servicio.organizationId;
  const cuenta = cuentaParaGuardar(servicio.property, orden);

  try {
    // Todo o nada: la orden, sus partidas y la cuenta quedan juntas, o no queda nada. Si otra
    // persona enlazó esta orden (o una orden a este servicio) mientras tanto, la base lo rechaza
    // con sus llaves únicas y el catch de abajo lo explica.
    await db.$transaction((tx) =>
      guardarEnlace(tx, { orgId, servicioId: servicio.id, propiedadId: servicio.property.id, leida, plan, cuenta, usuarioId }),
    );
  } catch (e) {
    throw explicarChoque(e, orden.numero);
  }
  return { enlazada: true, revision, mensaje: `Orden ${orden.numero} enlazada: ${plan.nuevas.length} líneas.` };
}

// Pone al día lo que Odoo cambió sin perder avance, recepción ni maestro. También trae de nuevo el
// estado y la facturación: así el portal sabe si el presupuesto ya se envió, se confirmó, se
// facturó o se canceló.
export async function actualizarOrden(odoo: Odoo, servicio: ServicioCargado): Promise<contrato.OrdenActualizada> {
  exigirAbierto(servicio.estado);
  if (!servicio.orden) throw new ErrorApi(409, "Este servicio todavía no tiene una orden enlazada.");
  const ordenId = servicio.orden.id;

  const leida = await traerOrden(odoo, servicio.orden.numero);
  exigirMismaOrden(leida, servicio.orden.odooOrderId);
  const { orden, estado, facturacion } = leida;

  // Cancelada en Odoo: no es un error, es una noticia. Se guarda el estado y las líneas se dejan
  // como estaban (pueden tener trabajo encima); el equipo decide si la desenlaza.
  if (estado === "CANCELADA") {
    await db.ordenDueno.update({ where: { id: ordenId }, data: { estado, facturacion, traidaEl: new Date() } });
    return {
      nuevas: 0,
      cambiadas: 0,
      quitadasEnOdoo: 0,
      estado,
      mensaje: `La orden ${orden.numero} está cancelada en Odoo. Si ya no corre para este servicio, se puede desenlazar.`,
    };
  }

  const filas = await db.partida.findMany({ where: { ordenId, servicioEnCursoId: servicio.id } });
  const existentes: PartidaExistente[] = filas.map((f) => ({
    id: f.id,
    odooLineId: f.odooLineId,
    quitadaEnOdoo: f.quitadaEnOdoo,
    recinto: f.recinto,
    codigo: f.codigo,
    descripcion: f.descripcion,
    cantidad: f.cantidad === null ? null : Number(f.cantidad),
    unidad: f.unidad,
    precioDueno: f.precioDueno === null ? null : Number(f.precioDueno),
    posicion: f.posicion,
  }));
  const plan = planOError(orden, existentes);

  const orgId = servicio.organizationId;
  await db.$transaction(
    async (tx) => {
      await tx.ordenDueno.update({
        where: { id: ordenId },
        data: { total: plan.total, moneda: plan.moneda, facturado: plan.facturado, estado, facturacion, traidaEl: new Date() },
      });
      if (plan.nuevas.length > 0) {
        await tx.partida.createMany({
          data: plan.nuevas.map((p) => ({
            organizationId: orgId,
            servicioEnCursoId: servicio.id,
            ordenId,
            moneda: plan.moneda,
            ...p,
          })),
        });
      }
      // Solo se escriben los campos que vienen de Odoo: avance, recepción y maestro no se tocan.
      for (const a of plan.actualizadas) {
        await tx.partida.update({ where: { id: a.id }, data: a.datos });
      }
      if (plan.quitadas.length > 0) {
        await tx.partida.updateMany({ where: { id: { in: plan.quitadas }, ordenId }, data: { quitadaEnOdoo: true } });
      }
    },
    { timeout: 20_000 },
  );

  const partes: string[] = [];
  if (plan.nuevas.length > 0) partes.push(`${plan.nuevas.length} líneas nuevas`);
  if (plan.actualizadas.length > 0) partes.push(`${plan.actualizadas.length} cambiadas`);
  if (plan.quitadas.length > 0) partes.push(`${plan.quitadas.length} quitadas en Odoo`);
  return {
    nuevas: plan.nuevas.length,
    cambiadas: plan.actualizadas.length,
    quitadasEnOdoo: plan.quitadas.length,
    estado,
    mensaje: partes.length > 0 ? `Orden al día: ${partes.join(", ")}.` : "La orden ya estaba al día.",
  };
}

// ----------------------------------------------------------------------------
// Desenlazar una orden cancelada (ADR 0018 §5)
// ----------------------------------------------------------------------------

const COMO_ESTA: Record<Exclude<contrato.EstadoOrden, "CANCELADA">, string> = {
  PRESUPUESTO: "es un presupuesto en borrador",
  ENVIADO: "es un presupuesto enviado",
  CONFIRMADA: "está confirmada",
};

// Lo que una línea tiene encima y se perdería al borrarla. Vacío = se puede borrar sin perder nada.
function trabajoEncima(p: { avance: number; recepcion: string; maestroId: string | null; _count: { fotos: number; presupuestos: number } }): string[] {
  const hay: string[] = [];
  if (p.avance > 0) hay.push(`avance ${p.avance} %`);
  if (p.recepcion !== "PENDIENTE") hay.push("recepción");
  if (p.maestroId) hay.push("maestro");
  if (p._count.fotos > 0) hay.push("fotos");
  if (p._count.presupuestos > 0) hay.push("presupuesto de maestro");
  return hay;
}

// Suelta la orden del servicio y borra sus líneas. Solo si Odoo dice, ahora mismo, que está
// cancelada (lo guardado puede estar viejo), y solo si ninguna línea tiene trabajo encima: borrar
// una línea con avance o fotos perdería ese trabajo sin aviso.
export async function desenlazarOrden(odoo: Odoo, servicio: ServicioCargado): Promise<contrato.OrdenDesenlazada> {
  exigirAbierto(servicio.estado);
  if (!servicio.orden) throw new ErrorApi(409, "Este servicio no tiene una orden enlazada.");
  const { id: ordenId, numero, odooOrderId } = servicio.orden;

  const leida = await traerOrden(odoo, numero);
  exigirMismaOrden(leida, odooOrderId);
  if (leida.estado !== "CANCELADA") {
    throw new ErrorApi(
      409,
      `La orden ${numero} no está cancelada en Odoo (${COMO_ESTA[leida.estado]}). Solo se desenlaza una orden cancelada: anúlala primero en Odoo.`,
    );
  }

  const borradas = await db.$transaction(async (tx) => {
    // Primero se bloquean las líneas de la orden, como poner un candado en cada una: quien quiera
    // marcar avance, recibir, asignar maestro o colgarle una foto o un presupuesto espera a que
    // esto termine (y entonces la línea ya no existe: ver partidas.ts). Si alguien estaba
    // marcando avance justo antes, aquí se espera a que termine y la revisión de abajo ya lo ve.
    // Sin el candado, ese avance se podía guardar entre la revisión y el borrado, y perderse.
    await tx.$queryRaw`SELECT id FROM "Partida" WHERE "ordenId" = ${ordenId} ORDER BY id FOR UPDATE`;
    const lineas = await tx.partida.findMany({
      where: { ordenId, servicioEnCursoId: servicio.id },
      orderBy: { posicion: "asc" },
      select: { descripcion: true, avance: true, recepcion: true, maestroId: true, _count: { select: { fotos: true, presupuestos: true } } },
    });
    const conTrabajo = lineas.map((l) => ({ descripcion: l.descripcion, hay: trabajoEncima(l) })).filter((l) => l.hay.length > 0);
    if (conTrabajo.length > 0) {
      // No se aconseja «quitar el trabajo»: una recepción o una foto no se deshacen. Solo se dice
      // cuáles líneas lo tienen y que por eso la orden queda enlazada.
      const MAX = 5;
      const lista = conTrabajo
        .slice(0, MAX)
        .map((l) => `«${l.descripcion}» (${l.hay.join(", ")})`)
        .join("; ");
      const resto = conTrabajo.length > MAX ? ` y ${conTrabajo.length - MAX} más` : "";
      const cuantas = conTrabajo.length === 1 ? "una línea tiene" : `${conTrabajo.length} líneas tienen`;
      throw new ErrorApi(
        409,
        `No se puede desenlazar la orden ${numero}: desenlazar borra sus líneas, y ${cuantas} trabajo encima que se perdería: ${lista}${resto}.`,
      );
    }
    // Las líneas de la orden se borran solas con ella (en la base, «en cascada»).
    await tx.ordenDueno.delete({ where: { id: ordenId } });
    return lineas.length;
  });

  return { mensaje: `Orden ${numero} desenlazada: se borraron sus ${borradas} líneas.` };
}
