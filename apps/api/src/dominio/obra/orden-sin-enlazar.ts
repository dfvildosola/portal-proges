// Los presupuestos y órdenes de Odoo que siguen vivos y no tienen servicio: la bandeja de Repartir
// (GET /v1/odoo/ordenes-sin-enlazar; ADR 0018 §7). Solo la ve el equipo.
//
// Piensa en una bandeja de papeles sueltos: cada presupuesto que se hizo en Odoo y todavía no se
// colgó de ningún servicio. Al lado de cada uno, el portal sugiere de qué propiedad parece ser,
// por su cuenta analítica, y qué servicios abiertos tiene esa propiedad. El equipo siempre
// confirma: desde ahí se va a Revisar y Enlazar, como desde la ficha.
//
// Si Odoo no responde, Repartir no se cae: la bandeja viene vacía y con el mensaje del error, y
// el resto de la pantalla sigue funcionando.
import { db } from "@proges/db";
import type * as contrato from "@proges/contrato";
import type { Quien } from "../../acceso/quien";
import type { Odoo } from "../../integraciones/tipos";
import { espaciosQueLee } from "../../permisos";
import { aFechaISO, aMonto } from "../../util/al-contrato";
import { calzaConAlguna, codigosDeCuentas, estadoDeOrden, facturacionDeOrden, monedaDeOrden } from "./orden-odoo";

// Lo de Odoo ya traducido a las palabras del portal.
type OrdenSuelta = {
  id: number;
  numero: string;
  estado: contrato.EstadoOrden;
  facturacion: contrato.FacturacionOrden;
  clienteOdoo: string | null;
  fecha: Date | null;
  total: contrato.Monto;
  lineas: string[];
  cuentasAnaliticas: string[];
};

// De la más nueva a la más vieja; las sin fecha al final. A igual fecha, la de id mayor (la que
// se creó después en Odoo) primero.
export function deLaMasNueva(a: { id: number; fecha: Date | null }, b: { id: number; fecha: Date | null }): number {
  const fa = a.fecha?.getTime() ?? -Infinity;
  const fb = b.fecha?.getTime() ?? -Infinity;
  return fa !== fb ? fb - fa : b.id - a.id;
}

// Lee Odoo y lo traduce. Un estado o una moneda que el portal no conoce cuenta como falla de Odoo:
// se avisa con su mensaje, no se adivina.
async function leerVivas(odoo: Odoo): Promise<{ vivas: OrdenSuelta[]; odooError: null } | { vivas: []; odooError: string }> {
  try {
    const vivas = (await odoo.ordenesVivas()).map((o) => ({
      id: o.id,
      numero: o.numero,
      estado: estadoDeOrden(o.estado),
      facturacion: facturacionDeOrden(o.facturacion),
      clienteOdoo: o.cliente,
      fecha: o.fecha,
      total: aMonto(o.total, monedaDeOrden(o.moneda)),
      lineas: o.lineas,
      cuentasAnaliticas: codigosDeCuentas(o.cuentasAnaliticas),
    }));
    return { vivas, odooError: null };
  } catch (e) {
    const mensaje = e instanceof Error ? e.message : "error desconocido";
    return { vivas: [], odooError: mensaje.startsWith("Odoo") ? mensaje : `Odoo no respondió: ${mensaje}` };
  }
}

export async function ordenesSinEnlazar(odoo: Odoo, quien: Quien): Promise<contrato.OrdenesSinEnlazar> {
  const { vivas, odooError } = await leerVivas(odoo);
  if (odooError !== null) return { items: [], odooError };

  // Las que ya cuelgan de un servicio, en cualquier espacio: una orden se enlaza una sola vez.
  const enlazadas = new Set(
    (
      await db.ordenDueno.findMany({ where: { odooOrderId: { in: vivas.map((o) => o.id) } }, select: { odooOrderId: true } })
    ).map((o) => o.odooOrderId),
  );
  const sueltas = vivas.filter((o) => !enlazadas.has(o.id)).sort(deLaMasNueva);

  // Las propiedades candidatas, solo de los espacios que la persona lee. La base preselecciona las
  // que contienen alguno de los códigos; la comparación exacta (sin espacios a los lados y en
  // mayúsculas, igual que en Revisar) la hace calzaConAlguna.
  const codigos = [...new Set(sueltas.flatMap((o) => o.cuentasAnaliticas))];
  const candidatas =
    codigos.length === 0
      ? []
      : await db.property.findMany({
          where: {
            organizationId: { in: await espaciosQueLee(quien) },
            OR: codigos.flatMap((c) => [
              { odooCuentaAnalitica: { contains: c.trim(), mode: "insensitive" as const } },
              { rolSII: { contains: c.trim(), mode: "insensitive" as const } },
            ]),
          },
          orderBy: { direccion: "asc" },
          select: { id: true, organizationId: true, direccion: true, comuna: true, rolSII: true, odooCuentaAnalitica: true },
        });

  const [servicios, clientes] = await Promise.all([
    candidatas.length === 0
      ? []
      : db.servicioEnCurso.findMany({
          // Los abiertos que el equipo ya revisó: a uno de ellos se puede enlazar la orden.
          where: {
            propertyId: { in: candidatas.map((p) => p.id) },
            organizationId: { in: [...new Set(candidatas.map((p) => p.organizationId))] },
            estado: "ABIERTO",
            porRevisar: false,
          },
          orderBy: { abiertoEl: "asc" },
          select: { id: true, tipo: true, propertyId: true, servicio: { select: { nombre: true } } },
        }),
    candidatas.length === 0
      ? []
      : db.organizacion.findMany({
          where: { id: { in: [...new Set(candidatas.map((p) => p.organizationId))] } },
          select: { id: true, nombre: true },
        }),
  ]);
  const nombreCliente = new Map(clientes.map((c) => [c.id, c.nombre]));

  const items: contrato.OrdenSinEnlazar[] = sueltas.map((o) => ({
    numero: o.numero,
    estado: o.estado,
    facturacion: o.facturacion,
    clienteOdoo: o.clienteOdoo,
    fecha: o.fecha ? aFechaISO(o.fecha) : null,
    total: o.total,
    lineas: o.lineas,
    cuentasAnaliticas: o.cuentasAnaliticas,
    propiedades: candidatas
      .filter((p) => calzaConAlguna(o.cuentasAnaliticas, p))
      .map((p) => ({
        id: p.id,
        direccion: p.direccion,
        comuna: p.comuna,
        clienteNombre: nombreCliente.get(p.organizationId) ?? "",
        serviciosAbiertos: servicios
          .filter((s) => s.propertyId === p.id)
          .map((s) => ({ id: s.id, tipo: s.tipo, nombre: s.servicio.nombre })),
      })),
  }));
  return { items, odooError: null };
}
