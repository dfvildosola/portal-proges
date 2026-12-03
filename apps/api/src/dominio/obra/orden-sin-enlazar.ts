// Los presupuestos y órdenes de Odoo que siguen vivos y no tienen servicio: la columna «Entró» del
// tablero (GET /v1/odoo/ordenes-sin-enlazar; ADR 0018 §7 y 0019). Solo la ve el equipo. Entran los
// presupuestos ENVIADOS y las órdenes CONFIRMADAS; los borradores no: todavía no se le ofrecieron
// al cliente.
//
// Piensa en una bandeja de papeles sueltos: cada presupuesto que se hizo en Odoo y todavía no se
// colgó de ningún servicio. Al lado de cada uno, el portal sugiere de qué propiedad parece ser,
// por su cuenta analítica, y qué servicios abiertos tiene esa propiedad. El equipo siempre
// confirma: desde ahí se va a Revisar y Enlazar, como desde la ficha.
//
// Si Odoo no responde, el tablero no se cae: la bandeja viene vacía y con el mensaje del error, y
// el resto de la pantalla sigue funcionando. Si solo una orden trae algo raro (una moneda que no
// es CLP ni UF), se salta esa y se avisa cuál: las demás se muestran.
import { db } from "@proges/db";
import type * as contrato from "@proges/contrato";
import type { Quien } from "../../acceso/quien";
import type { OrdenViva } from "../../integraciones/odoo";
import type { Odoo } from "../../integraciones/tipos";
import { espaciosQueLee } from "../../permisos";
import { aFechaISO, aMonto } from "../../util/al-contrato";
import { calzaConAlguna, codigosDeCuentas, estadoDeOrden, facturacionDeOrden, monedaDeOrden } from "./orden-odoo";
import { tipoDeOrden, type LineaParaTipo, type TipoDeOrden } from "./tipo-de-orden";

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
} & TipoDeOrden;

// Las líneas de una orden viva con su código y su plata, para sugerir el tipo de servicio. Si el
// lector de Odoo trae la plata de cada línea (`plataPorLinea`), se usa. Si no, se saca el código
// del texto de cada línea («RR-001 Cambio de piso») y todas pesan igual: gana la familia con más
// líneas. Es menos fino, pero nunca deja la sugerencia en blanco.
function lineasParaTipo(o: OrdenViva & { plataPorLinea?: LineaParaTipo[] }): LineaParaTipo[] {
  if (o.plataPorLinea) return o.plataPorLinea;
  return o.lineas.map((texto) => {
    const primera = texto.split(" ")[0];
    return { codigo: /^[A-Za-z]+-\d+$/.test(primera) ? primera : null, subtotal: 1 };
  });
}

// De la más nueva a la más vieja; las sin fecha al final. A igual fecha, la de id mayor (la que
// se creó después en Odoo) primero.
export function deLaMasNueva(a: { id: number; fecha: Date | null }, b: { id: number; fecha: Date | null }): number {
  const fa = a.fecha?.getTime() ?? -Infinity;
  const fb = b.fecha?.getTime() ?? -Infinity;
  return fa !== fb ? fb - fa : b.id - a.id;
}

// Una orden de Odoo en las palabras del portal. Un estado, una facturación o una moneda que el
// portal no conoce lanza un Error con el motivo: no se adivina.
function traducir(o: OrdenViva): OrdenSuelta {
  return {
    id: o.id,
    numero: o.numero,
    estado: estadoDeOrden(o.estado),
    facturacion: facturacionDeOrden(o.facturacion),
    clienteOdoo: o.cliente,
    fecha: o.fecha,
    total: aMonto(o.total, monedaDeOrden(o.moneda)),
    lineas: o.lineas,
    cuentasAnaliticas: codigosDeCuentas(o.cuentasAnaliticas),
    ...tipoDeOrden(lineasParaTipo(o)),
  };
}

// El motivo, para ir entre paréntesis después del número: sin el punto final y con minúscula
// («la orden está en USD…»), salvo que empiece con «Odoo».
function motivoDe(e: unknown): string {
  const texto = (e instanceof Error ? e.message : "no se pudo leer").trim().replace(/\.$/, "");
  return texto.startsWith("Odoo") ? texto : texto.charAt(0).toLowerCase() + texto.slice(1);
}

type Lectura = { caido: true; mensaje: string } | { caido: false; vivas: OrdenSuelta[]; aviso: string | null };

// Lee Odoo y traduce orden por orden. Si Odoo no respondió, no hay nada que mostrar. Si solo
// algunas órdenes traen algo que el portal no entiende, esas se saltan y el aviso dice cuáles y
// por qué; las demás se muestran igual (una orden en dólares no vacía la bandeja entera).
async function leerVivas(odoo: Odoo): Promise<Lectura> {
  let crudas: OrdenViva[];
  try {
    crudas = await odoo.ordenesVivas();
  } catch (e) {
    const mensaje = e instanceof Error ? e.message : "error desconocido";
    return { caido: true, mensaje: mensaje.startsWith("Odoo") ? mensaje : `Odoo no respondió: ${mensaje}` };
  }
  const vivas: OrdenSuelta[] = [];
  const saltadas: string[] = [];
  for (const o of crudas) {
    try {
      // Los borradores y las canceladas no se muestran, así que tampoco se avisa de ellas: el
      // estado se mira antes de traducir lo demás (moneda, facturación…). Un estado que el portal
      // no conoce sí avisa: no se sabe si se mostraría.
      const estado = estadoDeOrden(o.estado);
      if (estado !== "ENVIADO" && estado !== "CONFIRMADA") continue;
      vivas.push(traducir(o));
    } catch (e) {
      saltadas.push(`${o.numero} (${motivoDe(e)})`);
    }
  }
  return { caido: false, vivas, aviso: saltadas.length > 0 ? `No se muestran: ${saltadas.join("; ")}.` : null };
}

export async function ordenesSinEnlazar(odoo: Odoo, quien: Quien): Promise<contrato.OrdenesSinEnlazar> {
  const lectura = await leerVivas(odoo);
  if (lectura.caido) return { items: [], odooError: lectura.mensaje };
  const { aviso } = lectura;
  const { vivas } = lectura;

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
          // Los abiertos que el equipo ya revisó y todavía no tienen orden: a uno de ellos se puede
          // enlazar (un servicio lleva 0 o 1 orden; al que ya tiene una, enlazar le daría 409).
          where: {
            propertyId: { in: candidatas.map((p) => p.id) },
            organizationId: { in: [...new Set(candidatas.map((p) => p.organizationId))] },
            estado: "ABIERTO",
            porRevisar: false,
            orden: null,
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
    tipoSugerido: o.tipoSugerido,
    tiposPosibles: o.tiposPosibles,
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
  return { items, odooError: aviso };
}
