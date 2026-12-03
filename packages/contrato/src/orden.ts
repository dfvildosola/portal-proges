// Contrato del área: la orden de venta de Odoo de un servicio (ADR 0012, 0014 y 0018).
//
// En Odoo, un presupuesto y una orden son el mismo papel con el mismo folio (S00047): primero es
// un borrador, después se le manda al dueño, y cuando lo aprueba queda confirmado. Es como una
// cotización a la que se le pone el timbre «aprobada»: no cambia de número. Por eso el portal
// enlaza ese papel a un servicio una sola vez, en cualquier estado, y después solo lo pone al día.
//
// Vale para todo tipo de servicio (obra, toma de posesión, corretaje, administración…). En una
// obra las líneas son partidas con avance y recepción (ver obra.ts); en los demás, una lista para
// leer. El portal nunca escribe en Odoo: solo lee.
import { z } from "zod";
import { FechaHoraISO, FechaISO, Id, Monto } from "./comun";
import { ServicioTipo, Tarea, TrabajoPersona } from "./trabajo";

// ---------------------------------------------------------------------------
// Piezas que se repiten
// ---------------------------------------------------------------------------

export const EstadoOrden = z
  .enum(["PRESUPUESTO", "ENVIADO", "CONFIRMADA", "CANCELADA"])
  .meta({
    id: "EstadoOrden",
    description:
      "En qué está la orden en Odoo: PRESUPUESTO (borrador, todavía no es una oferta), ENVIADO (se le mandó al dueño y espera su aprobación), CONFIRMADA (el dueño la aprobó) o CANCELADA (se anuló en Odoo).",
  });
export type EstadoOrden = z.infer<typeof EstadoOrden>;

export const FacturacionOrden = z
  .enum(["NADA", "POR_FACTURAR", "FACTURADA"])
  .meta({
    id: "FacturacionOrden",
    description: "Cuánto se le facturó al dueño según Odoo: NADA (no hay nada que facturar todavía), POR_FACTURAR o FACTURADA (todo; el trabajo se da por terminado).",
  });
export type FacturacionOrden = z.infer<typeof FacturacionOrden>;

// ---------------------------------------------------------------------------
// Revisar y enlazar
// ---------------------------------------------------------------------------

export const OrdenPedido = z
  .object({
    numero: z.string().trim().min(1, "Escribe el número de la orden (por ejemplo S00047).").max(30, "El número es demasiado largo."),
    confirmar: z
      .boolean()
      .default(false)
      .meta({ description: "false (por defecto): solo revisa y dice qué se enlazaría, sin guardar nada. true: el equipo ya confirmó que la orden es de esta unidad; la guarda y crea sus líneas." }),
  })
  .meta({ id: "OrdenPedido", description: "Trae una orden de Odoo a un servicio. Primero se revisa; después se confirma." });
export type OrdenPedido = z.infer<typeof OrdenPedido>;

export const OrdenRevision = z
  .object({
    numero: z.string(),
    clienteOdoo: z.string().nullable(),
    estado: EstadoOrden,
    facturacion: FacturacionOrden,
    total: Monto,
    facturadoAlDueno: Monto.meta({ description: "Lo facturado con anticipos (lo usa la obra)." }),
    anticipos: z.number().int(),
    recintos: z.number().int(),
    partidas: z.number().int().meta({ description: "Cuántas líneas de trabajo trae la orden." }),
    cuentasAnaliticas: z
      .array(z.string())
      .meta({ description: "Los códigos de las cuentas analíticas de las líneas de la orden (casi siempre una; a veces varias, cuando la orden cubre varias unidades)." }),
    propiedad: z.string().meta({ description: "La dirección de la propiedad del servicio." }),
    veredicto: z.enum(["calza", "otra", "ninguna", "sin-cuenta"]).meta({
      description: "La unidad sugerida por la cuenta analítica: calza (es esta propiedad), otra (es de otra del mismo cliente), ninguna (no calza con ninguna) o sin-cuenta. El equipo siempre confirma.",
    }),
    mensajeCuenta: z.string(),
    avisos: z.array(z.string()),
  })
  .meta({ id: "OrdenRevision", description: "Lo que se va a enlazar, para que el equipo confirme." });
export type OrdenRevision = z.infer<typeof OrdenRevision>;

export const OrdenRespuesta = z
  .object({
    enlazada: z.boolean().meta({ description: "false: fue solo una revisión. true: la orden quedó enlazada." }),
    revision: OrdenRevision,
    mensaje: z.string().nullable(),
  })
  .meta({ id: "OrdenRespuesta" });
export type OrdenRespuesta = z.infer<typeof OrdenRespuesta>;

export const OrdenActualizada = z
  .object({
    nuevas: z.number().int(),
    cambiadas: z.number().int(),
    quitadasEnOdoo: z.number().int(),
    estado: EstadoOrden.meta({ description: "El estado que trajo de Odoo." }),
    mensaje: z.string(),
  })
  .meta({ id: "OrdenActualizada", description: "Lo que cambió al volver a traer la orden. El avance, la recepción y el maestro de cada partida no se tocan." });
export type OrdenActualizada = z.infer<typeof OrdenActualizada>;

export const OrdenDesenlazada = z
  .object({ mensaje: z.string() })
  .meta({ id: "OrdenDesenlazada", description: "La orden cancelada en Odoo ya no está enlazada al servicio, y sus líneas se borraron." });
export type OrdenDesenlazada = z.infer<typeof OrdenDesenlazada>;

// ---------------------------------------------------------------------------
// La orden de un servicio (GET /v1/servicios/{id}/orden)
// ---------------------------------------------------------------------------

const TareaDeLinea = z
  .object({
    id: Id,
    que: z.string(),
    responsable: TrabajoPersona.nullable().meta({ description: "Quién la hace; null si no la lleva nadie." }),
    vence: FechaISO.nullable(),
  })
  .meta({ id: "TareaDeLinea", description: "La tarea abierta de una línea de la orden." });

const LineaOrdenEquipo = z
  .object({
    id: Id,
    recinto: z.string().nullable(),
    codigo: z.string().nullable().meta({ description: "El código del catálogo («SC-600»)." }),
    descripcion: z.string(),
    cantidad: z.string().nullable(),
    unidad: z.string().nullable(),
    precio: Monto.nullable().meta({ description: "Lo que se le cobra al dueño por la línea entera (sin impuesto)." }),
    quitadaEnOdoo: z.boolean().meta({ description: "Odoo ya no trae esta línea." }),
    tarea: TareaDeLinea.nullable().meta({
      description: "La tarea abierta de esta línea, si la hay. Una línea con tarea abierta no se ofrece de nuevo como tarea.",
    }),
  })
  .meta({ id: "LineaOrdenEquipo" });

export const OrdenDelServicioEquipo = z
  .object({
    vista: z.literal("equipo"),
    orden: z
      .object({
        numero: z.string(),
        odooOrderId: z.number().int(),
        estado: EstadoOrden,
        facturacion: FacturacionOrden,
        total: Monto.meta({ description: "Lo que se le cobra al dueño (sin impuesto)." }),
        facturadoAlDueno: Monto.meta({ description: "Lo facturado con anticipos." }),
        traidaEl: FechaHoraISO,
        lineas: z.array(LineaOrdenEquipo),
      })
      .nullable()
      .meta({ description: "null si el servicio todavía no tiene una orden enlazada." }),
  })
  .meta({ id: "OrdenDelServicioEquipo", description: "La orden de Odoo de un servicio, como la ve el equipo." });
export type OrdenDelServicioEquipo = z.infer<typeof OrdenDelServicioEquipo>;

const LineaOrdenDueno = z
  .object({
    recinto: z.string().nullable(),
    descripcion: z.string(),
    cantidad: z.string().nullable(),
    unidad: z.string().nullable(),
  })
  .meta({ id: "LineaOrdenDueno" });

export const OrdenDelServicioDueno = z
  .object({
    vista: z.literal("dueno"),
    orden: z
      .object({
        numero: z.string(),
        estado: z.enum(["ENVIADO", "CONFIRMADA"]).meta({ description: "El dueño solo ve un presupuesto ya enviado o una orden confirmada." }),
        total: Monto.meta({ description: "Lo que se le cobra (sin impuesto)." }),
        lineas: z.array(LineaOrdenDueno).meta({ description: "Lo que incluye. Sin el precio de cada línea." }),
      })
      .nullable()
      .meta({ description: "null si no hay orden, o si está en borrador o cancelada." }),
  })
  .meta({ id: "OrdenDelServicioDueno", description: "La orden de Odoo de un servicio, como la ve un dueño o la llave de un cliente." });
export type OrdenDelServicioDueno = z.infer<typeof OrdenDelServicioDueno>;

export const OrdenDelServicio = z
  .union([OrdenDelServicioEquipo, OrdenDelServicioDueno])
  .meta({ id: "OrdenDelServicio", description: "La orden de Odoo de un servicio. El campo `vista` dice cuál es." });
export type OrdenDelServicio = z.infer<typeof OrdenDelServicio>;

// ---------------------------------------------------------------------------
// Tareas desde las líneas (POST /v1/servicios/{id}/tareas/desde-orden)
// ---------------------------------------------------------------------------

export const TareaDesdeOrden = z
  .object({
    partidaId: Id.meta({ description: "La línea de la orden de este servicio que se vuelve tarea." }),
    responsableId: Id.nullable()
      .optional()
      .meta({ description: "Una persona del equipo. Sin valor, el responsable del servicio; null, sin responsable." }),
    vence: FechaISO.nullable().optional(),
  })
  .meta({ id: "TareaDesdeOrden" });
export type TareaDesdeOrden = z.infer<typeof TareaDesdeOrden>;

export const TareasDesdeOrden = z
  .object({
    tareas: z
      .array(TareaDesdeOrden)
      .min(1, "Elige al menos una línea.")
      .max(50, "Máximo 50 líneas a la vez."),
  })
  .meta({
    id: "TareasDesdeOrden",
    description: "Líneas de la orden que se vuelven tareas. Todas o ninguna. El texto de cada tarea es el de su línea.",
  });
export type TareasDesdeOrden = z.infer<typeof TareasDesdeOrden>;

export const TareasCreadas = z.object({ tareas: z.array(Tarea) }).meta({ id: "TareasCreadas", description: "Las tareas creadas, en el orden en que se pidieron." });
export type TareasCreadas = z.infer<typeof TareasCreadas>;

// ---------------------------------------------------------------------------
// Los presupuestos enviados y las órdenes confirmadas sin servicio (GET /v1/odoo/ordenes-sin-enlazar,
// para la columna «Entró» del tablero; ADR 0019)
// ---------------------------------------------------------------------------

const ServicioAbiertoDeLaPropiedad = z
  .object({ id: Id, tipo: ServicioTipo, nombre: z.string().meta({ description: "El nombre del servicio del catálogo." }) })
  .meta({ id: "ServicioAbiertoDeLaPropiedad" });

const PropiedadSugerida = z
  .object({
    id: Id,
    direccion: z.string(),
    comuna: z.string(),
    clienteNombre: z.string(),
    serviciosAbiertos: z.array(ServicioAbiertoDeLaPropiedad).meta({ description: "Los servicios abiertos de la propiedad: a uno de ellos se puede enlazar la orden." }),
  })
  .meta({ id: "PropiedadSugerida" });

export const OrdenSinEnlazar = z
  .object({
    numero: z.string(),
    estado: EstadoOrden,
    facturacion: FacturacionOrden,
    clienteOdoo: z.string().nullable(),
    fecha: FechaISO.nullable().meta({ description: "La fecha de la orden en Odoo." }),
    total: Monto,
    lineas: z.array(z.string()).meta({ description: "Las líneas de trabajo, como «SC-600 Comisión por servicio de corretaje», para reconocerla." }),
    cuentasAnaliticas: z.array(z.string()),
    tipoSugerido: ServicioTipo.nullable().meta({
      description:
        "De qué tipo de servicio parece la orden, según el código de sus líneas: gana el tipo que suma más (RR obra, ADMP administración, NV venta, IRP inspección, ET evaluación, y la comisión de corretaje SC-600, que en el catálogo es de arriendo, cuenta como arriendo). Por ahora suma líneas, no plata: la lectura de Odoo de esta lista no trae el subtotal de cada línea. null si ninguna línea dice nada. Es una sugerencia: el equipo puede elegir otro de `tiposPosibles`.",
    }),
    tiposPosibles: z.array(ServicioTipo).meta({
      description:
        "Los tipos de servicio que calzan con lo que trae la orden, el sugerido primero. Si ninguna línea dice nada, son todos los tipos.",
    }),
    propiedades: z
      .array(PropiedadSugerida)
      .meta({ description: "Las propiedades cuya cuenta analítica o rol calza con la de la orden (puede ser más de una, o ninguna). El equipo elige." }),
  })
  .meta({ id: "OrdenSinEnlazar", description: "Un presupuesto u orden de Odoo que sigue vivo (no cancelado ni facturado entero) y no está enlazado a ningún servicio." });
export type OrdenSinEnlazar = z.infer<typeof OrdenSinEnlazar>;

export const OrdenesSinEnlazar = z
  .object({
    items: z.array(OrdenSinEnlazar),
    odooError: z
      .string()
      .nullable()
      .meta({
        description:
          "null si todo bien. Si Odoo no respondió, el mensaje, y `items` viene vacío. Si solo algunas órdenes no se pudieron leer (una moneda o un estado que el portal no conoce), dice cuáles y por qué, y `items` trae las demás.",
      }),
  })
  .meta({ id: "OrdenesSinEnlazar" });
export type OrdenesSinEnlazar = z.infer<typeof OrdenesSinEnlazar>;

// ---------------------------------------------------------------------------
// Abrir el servicio y enlazarle la orden de una vez (POST /v1/odoo/ordenes/{numero}/abrir)
// ---------------------------------------------------------------------------

export const OrdenAbrir = z
  .object({
    propiedadId: Id.meta({ description: "La propiedad donde se abre el servicio." }),
    tipo: ServicioTipo.optional().meta({
      description:
        "El tipo de servicio que se abre. Si se omite se usa el sugerido por las líneas de la orden (`tipoSugerido`); si la orden no sugiere ninguno, hay que mandarlo.",
    }),
  })
  .meta({
    id: "OrdenAbrir",
    description: "Abrir un servicio en una propiedad y enlazarle esta orden de Odoo en el mismo paso.",
  });
export type OrdenAbrir = z.infer<typeof OrdenAbrir>;

export const OrdenAbierta = z
  .object({
    servicioId: Id.meta({ description: "El servicio recién abierto, ya con la orden enlazada." }),
    mensaje: z.string().meta({ description: "Para mostrar: qué se abrió y con qué orden («Obra abierta en Agustinas 715 con la orden S00076 (5 líneas).»)." }),
  })
  .meta({ id: "OrdenAbierta", description: "El servicio abierto desde una orden de Odoo." });
export type OrdenAbierta = z.infer<typeof OrdenAbierta>;
