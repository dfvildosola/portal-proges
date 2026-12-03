// Abrir un servicio y enlazarle su orden de Odoo en un solo paso (ADR 0018 y 0019).
//
// Antes eran dos viajes: «Abrir servicio» desde la columna «Entró» y, después, ir a la ficha a
// enlazar la orden. Mientras tanto el presupuesto seguía en «Entró». Es como entregar una carta
// y su sobre por separado: ahora van juntos. Un presupuesto de Odoo es UN servicio, con sus líneas
// adentro (decisión de Diego, 2026-12-03).
//
// Todo o nada: el servicio, la orden, sus partidas y la cuenta analítica se guardan en la misma
// transacción. Si dos personas abren la misma orden a la vez, la base deja pasar a una sola (llave
// única de la orden) y la otra recibe 409 sin dejar un servicio huérfano. Odoo solo se lee.
import { db, ORG_PROGES } from "@proges/db";
import type { ServicioTipo } from "@proges/db/enums";
import type * as contrato from "@proges/contrato";
import type { Quien } from "../../acceso/quien";
import { ErrorApi } from "../../errores";
import type { Odoo } from "../../integraciones/tipos";
import { espacioParaEscribirEn, exigirEquipo } from "../../permisos";
import { FAMILIA_COMPLEMENTARIOS, TIPOS_SERVICIO } from "../trabajo/servicios";
import {
  cuentaParaGuardar,
  exigirNoCancelada,
  exigirOrdenNoEnlazada,
  explicarChoque,
  guardarEnlace,
  planOError,
  traerOrden,
} from "./orden-enlace";
import { COMISION_DE_CORRETAJE, tipoDeOrden, type LineaParaTipo } from "./tipo-de-orden";

// Cómo se dice «abierto» de cada tipo, para el mensaje («Obra abierta…», «Arriendo abierto…»).
const ABIERTO: Record<ServicioTipo, string> = {
  EVALUACION: "Evaluación abierta",
  INSPECCION: "Inspección y toma de posesión abierta",
  VENTA: "Venta abierta",
  ARRIENDO: "Arriendo abierto",
  OBRA: "Obra abierta",
  ADMINISTRACION: "Administración abierta",
};

// El prefijo del código antes del guion («RR-001» → «RR»).
const familiaDe = (codigo: string | null) => (codigo ?? "").trim().toUpperCase().split("-")[0];

// Qué servicio del catálogo lleva el servicio que se abre. Una obra usa el general de su familia
// («RR-0»). Los demás usan el de la línea con más plata cuya familia es propia del tipo (sin SC,
// que vale para todos; en un arriendo también la comisión SC-600, que es de arriendo) y que exista
// en el catálogo. Si no hay, el general de la familia principal del tipo («NV-0» para venta y
// arriendo) o, si la familia no tiene general, su primero por código («ET-100» para una evaluación).
async function servicioDelCatalogo(tipo: ServicioTipo, lineas: LineaParaTipo[]): Promise<string> {
  const propias = TIPOS_SERVICIO[tipo].familias.filter((f) => f !== FAMILIA_COMPLEMENTARIOS);
  const esPropia = (codigo: string) =>
    propias.includes(familiaDe(codigo)) || (tipo === "ARRIENDO" && codigo.toUpperCase() === COMISION_DE_CORRETAJE);
  if (tipo !== "OBRA") {
    const candidatas = lineas
      .map((l) => ({ codigo: (l.codigo ?? "").trim(), subtotal: l.subtotal }))
      .filter((l) => l.codigo && esPropia(l.codigo))
      .sort((a, b) => b.subtotal - a.subtotal)
      .map((l) => l.codigo);
    const existentes = await db.servicio.findMany({
      where: { organizationId: ORG_PROGES, activo: true, codigo: { in: candidatas } },
      orderBy: { id: "asc" },
      select: { id: true, codigo: true },
    });
    const elegido = candidatas.map((c) => existentes.find((s) => s.codigo === c)).find(Boolean);
    if (elegido) return elegido.id;
  }
  const deLaFamilia = await db.servicio.findMany({
    where: { organizationId: ORG_PROGES, activo: true, familia: propias[0] },
    orderBy: [{ codigo: "asc" }, { nombre: "asc" }],
    select: { id: true, codigo: true },
  });
  const general = deLaFamilia.find((s) => s.codigo === `${propias[0]}-0`) ?? deLaFamilia[0];
  if (!general) {
    const mensaje = `No hay ningún servicio activo de la familia ${propias[0]} en el catálogo para abrir ${TIPOS_SERVICIO[tipo].nombre.toLowerCase()}. Avísale a quien administra el catálogo.`;
    throw new ErrorApi(400, mensaje, { tipo: mensaje });
  }
  return general.id;
}

export async function abrirDesdeOrden(
  odoo: Odoo,
  quien: Quien,
  numero: string,
  datos: contrato.OrdenAbrir,
): Promise<contrato.OrdenAbierta> {
  const persona = exigirEquipo(quien);
  // El espacio es el de la propiedad, no uno que mande la web.
  const propiedad = await db.property.findUnique({
    where: { id: datos.propiedadId },
    select: { id: true, organizationId: true, direccion: true, odooCuentaAnalitica: true },
  });
  const orgId = await espacioParaEscribirEn(quien, propiedad?.organizationId);
  // `espacioParaEscribirEn` responde 404 si no hay propiedad, así que aquí sí existe.
  const prop = propiedad as NonNullable<typeof propiedad>;

  // La orden se lee de Odoo ahora mismo: lo que se mostró en pantalla no se da por bueno.
  const leida = await traerOrden(odoo, numero);
  const { orden } = leida;
  exigirNoCancelada(leida);
  await exigirOrdenNoEnlazada(orden);
  const plan = planOError(orden, []);

  const lineas = orden.lineas.map((l) => ({ codigo: l.codigo, subtotal: l.subtotal }));
  const tipo = datos.tipo ?? tipoDeOrden(lineas).tipoSugerido;
  if (!tipo) throw new ErrorApi(400, "Elige el tipo de servicio.", { tipo: "Elige el tipo de servicio." });
  const servicioId = await servicioDelCatalogo(tipo, lineas);

  const cuenta = cuentaParaGuardar(prop, orden);
  try {
    // Todo o nada. El servicio nace sin responsable y ya confirmado (no «por confirmar» ni «por
    // revisar»). Si la orden choca con la llave única, se deshace también el servicio.
    const creado = await db.$transaction(
      async (tx) => {
        const servicio = await tx.servicioEnCurso.create({
          data: { organizationId: orgId, propertyId: prop.id, servicioId, tipo },
          select: { id: true },
        });
        await guardarEnlace(tx, { orgId, servicioId: servicio.id, propiedadId: prop.id, leida, plan, cuenta, usuarioId: persona.usuario.id });
        return servicio;
      },
      { timeout: 20_000 },
    );
    const n = plan.nuevas.length;
    return {
      servicioId: creado.id,
      mensaje: `${ABIERTO[tipo]} en ${prop.direccion} con la orden ${orden.numero} (${n} ${n === 1 ? "línea" : "líneas"}).`,
    };
  } catch (e) {
    throw explicarChoque(e, orden.numero);
  }
}
