// Lectura de Odoo, SOLO lectura: el portal mira lo que Odoo ya tiene y nunca escribe.
//
// Piensa en una ventanilla de vidrio: se puede mirar lo que hay adentro (órdenes de venta,
// proveedores, facturas de proveedor) pero no hay forma de tocarlo. Esa garantía no depende de
// que nadie se acuerde: `leer` se niega a llamar cualquier método que no esté en LECTURA.
//
// Es de SERVIDOR: lee la clave de Odoo del .env, así que solo se importa desde Server
// Components, server actions y rutas del servidor; nunca desde un componente "use client".
// (No usa `import "server-only"` para poder correr en los scripts con tsx.)
//
// Parte de scripts/leer-odoo.ts (mismo patrón de JSON-RPC). Las variables ODOO_URL, ODOO_DB,
// ODOO_USERNAME y ODOO_API_KEY se leen al USAR una función, no al importar el archivo, para que
// importarlo nunca rompa una página. La clave no se imprime ni se guarda en ningún mensaje.

import { hoyChile } from "../util/fechas";

// Los únicos métodos que se pueden llamar. Agregar uno que escriba (create, write, unlink,
// action_*) rompe la promesa de arriba y tiene que pasar por revisión.
const LECTURA = new Set(["search_read", "search_count", "read", "fields_get"]);

function variable(nombre: string): string {
  const valor = process.env[nombre];
  if (!valor) throw new Error(`Falta ${nombre} en el .env: no se puede leer Odoo.`);
  return valor;
}

// Cuánto se le espera a Odoo en cada llamada. Sin tope, un Odoo colgado dejaría la pantalla
// cargando hasta que el navegador se rinda; con él, la persona ve un mensaje claro y puede
// volver a intentar.
const ESPERA_MAXIMA_MS = 15_000;

// Odoo habla JSON-RPC en /jsonrpc: se le dice qué servicio, qué método y con qué argumentos.
async function rpc(service: string, method: string, args: unknown[]): Promise<unknown> {
  const url = variable("ODOO_URL").replace(/\/+$/, "");
  try {
    const res = await fetch(`${url}/jsonrpc`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", method: "call", params: { service, method, args }, id: 1 }),
      // El tope cubre también leer la respuesta (res.json), no solo que conteste.
      signal: AbortSignal.timeout(ESPERA_MAXIMA_MS),
    });
    if (!res.ok) throw new Error(`Odoo respondió ${res.status} en ${service}.${method}`);
    const json = (await res.json()) as {
      result?: unknown;
      error?: { data?: { message?: string }; message?: string };
    };
    if (json.error) throw new Error(`Odoo: ${json.error.data?.message ?? json.error.message}`);
    return json.result;
  } catch (e) {
    if ((e as { name?: string }).name === "TimeoutError") {
      throw new Error(`Odoo no respondió en ${ESPERA_MAXIMA_MS / 1000} segundos.`);
    }
    throw e;
  }
}

// El número de usuario de Odoo, que se pide una vez y se guarda mientras viva el servidor.
let uid: number | null = null;
async function entrar(): Promise<number> {
  if (uid !== null) return uid;
  const r = await rpc("common", "authenticate", [
    variable("ODOO_DB"),
    variable("ODOO_USERNAME"),
    variable("ODOO_API_KEY"),
    {},
  ]);
  if (!r) {
    throw new Error("Odoo no aceptó el usuario y la clave (revisa ODOO_DB, ODOO_USERNAME y ODOO_API_KEY).");
  }
  uid = r as number;
  return uid;
}

type Fila = Record<string, unknown>;

async function leer(modelo: string, metodo: string, args: unknown[], kw: Record<string, unknown> = {}) {
  if (!LECTURA.has(metodo)) throw new Error(`Método ${metodo} no permitido: el portal solo lee Odoo.`);
  return rpc("object", "execute_kw", [
    variable("ODOO_DB"),
    await entrar(),
    variable("ODOO_API_KEY"),
    modelo,
    metodo,
    args,
    kw,
  ]);
}

const buscar = (modelo: string, dominio: unknown[], campos: string[], kw: Record<string, unknown> = {}) =>
  leer(modelo, "search_read", [dominio], { fields: campos, ...kw }) as Promise<Fila[]>;

const contar = (modelo: string, dominio: unknown[]) => leer(modelo, "search_count", [dominio]) as Promise<number>;

// Odoo entrega un many2one como [id, "nombre"] o false si está vacío.
const nombreDe = (v: unknown): string | null => (Array.isArray(v) ? String(v[1]) : null);
const idDe = (v: unknown): number | null => (Array.isArray(v) ? Number(v[0]) : null);
// Un texto vacío en Odoo viene como false.
const texto = (v: unknown): string | null => (typeof v === "string" && v.trim() !== "" ? v : null);

// Una fecha de Odoo («2026-08-12») como fecha civil: medianoche UTC (convención de fechas.ts).
function fechaCivil(v: unknown): Date | null {
  return typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v) ? new Date(`${v.slice(0, 10)}T00:00:00Z`) : null;
}

// ----------------------------------------------------------------------------
// Órdenes de venta (lo que el dueño aprobó)
// ----------------------------------------------------------------------------

export type LineaOrden = {
  id: number; // id de la línea en Odoo: así se reconoce al volver a traer la orden
  posicion: number; // orden en que aparece en Odoo, desde 0
  recinto: string | null; // la sección bajo la que está, si hay
  codigo: string | null; // código del producto («RR-001»)
  descripcion: string;
  detalle: string | null; // el resto del texto de la línea y las notas que la siguen
  cantidad: number;
  unidad: string | null;
  precioUnitario: number;
  // Lo que cuesta la línea entera sin impuesto (`price_subtotal` de Odoo: cantidad × precio unitario
  // menos el descuento). La suma de los subtotales es el total de la orden.
  subtotal: number;
};

export type AnticipoOrden = {
  id: number;
  descripcion: string; // «Anticipo (ref: FAC 000826 el 12/08/2026)»
  monto: number; // lo facturado al dueño con ese anticipo
};

// Una cuenta analítica de Odoo: en Proges, el código de una propiedad («4390-15», su ROL).
export type CuentaAnaliticaOdoo = { codigo: string | null; nombre: string };

export type OrdenOdoo = {
  id: number;
  numero: string;
  estado: string; // `state` de Odoo: draft, sent, sale, done o cancel
  facturacion: string; // `invoice_status` de Odoo: no, to invoice, invoiced o upselling
  cliente: string | null;
  total: number; // sin impuesto
  moneda: string; // «CLP»
  // Las cuentas de las líneas de trabajo, la más usada primero (casi siempre una sola).
  cuentasAnaliticas: CuentaAnaliticaOdoo[];
  recintos: string[]; // las secciones de trabajo, en orden (sin la de anticipos)
  lineas: LineaOrden[]; // solo las líneas de trabajo, en orden
  anticipos: AnticipoOrden[];
};

// Odoo escribe «[RR-001] Cambio de piso» como nombre de la línea cuando hay producto.
// Se separa el código del texto y se deja la primera línea como descripción.
function partirNombre(nombre: string): { descripcion: string; detalle: string | null } {
  const [primera, ...resto] = nombre.split("\n");
  const descripcion = primera.replace(/^\[[^\]]*\]\s*/, "").trim();
  const detalle = resto.join("\n").trim();
  return { descripcion, detalle: detalle || null };
}

// Una línea de trabajo es la que no es sección, nota ni anticipo.
const esDeTrabajo = (f: Fila) => !f.display_type && !f.is_downpayment;

// Los ids de las cuentas analíticas de una línea. En Odoo 19 la cuenta no está en la cabecera de
// la orden (`project_account_id` viene vacío) sino en cada línea, en `analytic_distribution`: un
// objeto { "<id>": 100 } que dice qué porcentaje va a cada cuenta. Una llave puede juntar varias
// cuentas de distintos planes («12,34»), así que se parte por la coma.
function cuentasDeLinea(f: Fila): number[] {
  const distribucion = f.analytic_distribution;
  if (!distribucion || typeof distribucion !== "object") return [];
  return Object.keys(distribucion)
    .flatMap((llave) => llave.split(","))
    .map((id) => Number(id.trim()))
    .filter((id) => Number.isInteger(id) && id > 0);
}

// Cuántas líneas de trabajo usa cada cuenta. El Map recuerda en qué orden aparecieron, para que
// un empate quede en el orden de la orden.
function contarCuentas(filas: Fila[]): Map<number, number> {
  const conteo = new Map<number, number>();
  for (const f of filas.filter(esDeTrabajo)) {
    // Una línea cuenta una vez por cuenta, aunque la nombre en dos llaves.
    for (const id of new Set(cuentasDeLinea(f))) conteo.set(id, (conteo.get(id) ?? 0) + 1);
  }
  return conteo;
}

// Lee de una vez las cuentas analíticas (código y nombre) de esos ids.
async function leerCuentas(ids: number[]): Promise<Map<number, CuentaAnaliticaOdoo>> {
  const cuentas = new Map<number, CuentaAnaliticaOdoo>();
  if (ids.length === 0) return cuentas;
  for (const c of await buscar("account.analytic.account", [["id", "in", ids]], ["code", "name"])) {
    cuentas.set(Number(c.id), { codigo: texto(c.code), nombre: String(c.name) });
  }
  return cuentas;
}

// Las cuentas de una orden, la más usada primero. Una cuenta que Odoo ya no tiene (borrada) se
// salta: no hay nada que mostrar de ella.
function cuentasOrdenadas(conteo: Map<number, number>, cuentas: Map<number, CuentaAnaliticaOdoo>): CuentaAnaliticaOdoo[] {
  return [...conteo.entries()]
    .sort((a, b) => b[1] - a[1]) // sort es estable: los empates quedan en su orden
    .flatMap(([id]) => {
      const cuenta = cuentas.get(id);
      return cuenta ? [cuenta] : [];
    });
}

// Los códigos de producto («RR-001») de esas líneas: viven en el producto, no en la línea, así
// que se piden todos juntos.
async function codigosDeProductos(filas: Fila[]): Promise<Map<number, string | null>> {
  const ids = [...new Set(filas.map((f) => idDe(f.product_id)).filter((id): id is number => id !== null))];
  const codigos = new Map<number, string | null>();
  if (ids.length === 0) return codigos;
  for (const p of await buscar("product.product", [["id", "in", ids]], ["default_code"])) {
    codigos.set(Number(p.id), texto(p.default_code));
  }
  return codigos;
}

const CAMPOS_LINEA = [
  "order_id",
  "display_type",
  "name",
  "product_id",
  "product_uom_qty",
  "product_uom_id",
  "price_unit",
  "price_subtotal",
  "is_downpayment",
  "analytic_distribution",
];

// Lee una orden de venta por su número («S00047»): cabecera, recintos, líneas, anticipos y las
// cuentas analíticas de sus líneas. La lee en cualquier estado (también cancelada): qué hacer con
// cada estado lo decide quien llama.
export async function leerOrden(numero: string): Promise<OrdenOdoo> {
  const limpio = numero.trim().toUpperCase();
  if (!limpio) throw new Error("Escribe el número de la orden (por ejemplo S00047).");

  const [o] = await buscar("sale.order", [["name", "=", limpio]], [
    "name",
    "state",
    "invoice_status",
    "partner_id",
    "amount_untaxed",
    "currency_id",
  ]);
  if (!o) throw new Error(`No existe la orden ${limpio} en Odoo.`);

  const filas = await buscar("sale.order.line", [["order_id", "=", o.id]], CAMPOS_LINEA, { order: "sequence asc, id asc" });
  const codigos = await codigosDeProductos(filas);
  const conteo = contarCuentas(filas);
  const cuentasAnaliticas = cuentasOrdenadas(conteo, await leerCuentas([...conteo.keys()]));

  // Se recorre en orden: una sección abre un recinto; las líneas siguientes son suyas hasta
  // la próxima sección. La sección de anticipos no es un recinto de trabajo.
  const lineas: LineaOrden[] = [];
  const anticipos: AnticipoOrden[] = [];
  const seccionesConTrabajo = new Set<string>();
  const seccionesConAnticipo = new Set<string>();
  const secciones: string[] = []; // en orden, con repetidos por si dos secciones se llaman igual
  let recinto: string | null = null;
  let ultima: LineaOrden | null = null;

  for (const f of filas) {
    const nombre = String(f.name ?? "");
    if (f.display_type === "line_section") {
      recinto = nombre.trim();
      secciones.push(recinto);
      ultima = null;
    } else if (f.display_type === "line_note") {
      // Una nota explica la línea anterior: se suma a su detalle.
      if (ultima) ultima.detalle = [ultima.detalle, nombre.trim()].filter(Boolean).join("\n");
    } else if (f.is_downpayment) {
      if (recinto) seccionesConAnticipo.add(recinto);
      // En un anticipo la cantidad es 0: el monto está en el precio unitario.
      anticipos.push({ id: Number(f.id), descripcion: nombre.split("\n")[0].trim(), monto: Number(f.price_unit) });
      ultima = null;
    } else {
      if (recinto) seccionesConTrabajo.add(recinto);
      const { descripcion, detalle } = partirNombre(nombre);
      const productoId = idDe(f.product_id);
      ultima = {
        id: Number(f.id),
        posicion: lineas.length,
        recinto,
        codigo: productoId !== null ? (codigos.get(productoId) ?? null) : null,
        descripcion,
        detalle,
        cantidad: Number(f.product_uom_qty),
        unidad: nombreDe(f.product_uom_id),
        precioUnitario: Number(f.price_unit),
        subtotal: Number(f.price_subtotal),
      };
      lineas.push(ultima);
    }
  }

  // Una sección que solo tiene anticipos (la de «Anticipos») no es un recinto.
  const recintos = secciones.filter((s) => seccionesConTrabajo.has(s) || !seccionesConAnticipo.has(s));

  return {
    id: Number(o.id),
    numero: String(o.name),
    estado: String(o.state),
    facturacion: String(o.invoice_status),
    cliente: nombreDe(o.partner_id),
    total: Number(o.amount_untaxed),
    moneda: nombreDe(o.currency_id) ?? "CLP",
    cuentasAnaliticas,
    recintos,
    lineas,
    anticipos,
  };
}

// ----------------------------------------------------------------------------
// Las órdenes vivas (para la columna «Entró» del tablero, ADR 0018 y 0019)
// ----------------------------------------------------------------------------

export type OrdenViva = {
  id: number;
  numero: string;
  estado: string; // `state` de Odoo
  facturacion: string; // `invoice_status` de Odoo
  cliente: string | null;
  total: number; // sin impuesto
  moneda: string;
  fecha: Date | null; // el día de la orden en Chile, como fecha civil
  lineas: string[]; // las líneas de trabajo, para reconocerla: «SC-600 Comisión por servicio de corretaje»
  cuentasAnaliticas: CuentaAnaliticaOdoo[]; // la más usada primero
};

// `date_order` es un momento en UTC («2026-12-01 14:30:00»). El día que vale es el de Chile: una
// orden creada a las 22:00 del 30 de noviembre en Santiago ya es 1 de diciembre en UTC.
function diaDeChile(v: unknown): Date | null {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/.test(v)) return fechaCivil(v);
  return hoyChile(new Date(`${v.slice(0, 10)}T${v.slice(11, 19)}Z`));
}

// Los presupuestos y órdenes que siguen vivos: ni cancelados ni facturados enteros (lo facturado
// ya está terminado, ADR 0018). Son cuatro llamadas en total, no una por orden: las órdenes, todas
// sus líneas juntas, los productos y las cuentas analíticas.
export async function ordenesVivas(): Promise<OrdenViva[]> {
  const ordenes = await buscar(
    "sale.order",
    [
      ["state", "!=", "cancel"],
      // «upselling» es facturada entera con algo más por vender: para el portal, ya facturada.
      ["invoice_status", "not in", ["invoiced", "upselling"]],
    ],
    ["name", "state", "invoice_status", "partner_id", "amount_untaxed", "currency_id", "date_order"],
    { order: "date_order desc, id desc" },
  );
  if (ordenes.length === 0) return [];

  const filas = await buscar("sale.order.line", [["order_id", "in", ordenes.map((o) => Number(o.id))]], CAMPOS_LINEA, {
    order: "order_id asc, sequence asc, id asc",
  });
  const codigos = await codigosDeProductos(filas);

  const filasDe = new Map<number, Fila[]>();
  for (const f of filas) {
    const ordenId = idDe(f.order_id);
    if (ordenId !== null) filasDe.set(ordenId, [...(filasDe.get(ordenId) ?? []), f]);
  }
  const conteos = new Map(ordenes.map((o) => [Number(o.id), contarCuentas(filasDe.get(Number(o.id)) ?? [])]));
  const cuentas = await leerCuentas([...new Set([...conteos.values()].flatMap((c) => [...c.keys()]))]);

  return ordenes.map((o) => {
    const id = Number(o.id);
    const lineas = (filasDe.get(id) ?? []).filter(esDeTrabajo).map((f) => {
      const productoId = idDe(f.product_id);
      const codigo = productoId !== null ? codigos.get(productoId) : null;
      const { descripcion } = partirNombre(String(f.name ?? ""));
      return codigo ? `${codigo} ${descripcion}` : descripcion;
    });
    return {
      id,
      numero: String(o.name),
      estado: String(o.state),
      facturacion: String(o.invoice_status),
      cliente: nombreDe(o.partner_id),
      total: Number(o.amount_untaxed),
      moneda: nombreDe(o.currency_id) ?? "CLP",
      fecha: diaDeChile(o.date_order),
      lineas,
      cuentasAnaliticas: cuentasOrdenadas(conteos.get(id) ?? new Map(), cuentas),
    };
  });
}

// ----------------------------------------------------------------------------
// Proveedores (los maestros) y sus facturas
// ----------------------------------------------------------------------------

export type ProveedorOdoo = {
  id: number; // res.partner: es el `odooPartnerId` del Maestro
  nombre: string;
  rut: string | null;
  telefono: string | null;
  correo: string | null;
  facturas: number; // cuántas facturas de proveedor tiene: ayuda a reconocer al correcto
};

// «Diseño» → «Diseno»: Odoo a veces guarda los nombres sin tilde y a veces con.
const sinTildes = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "");

const CAMPOS_PROVEEDOR = ["name", "vat", "phone", "email"];

// Una ficha de res.partner de Odoo, como la usa el portal; cuenta sus facturas de proveedor.
async function aProveedor(s: Fila): Promise<ProveedorOdoo> {
  return {
    id: Number(s.id),
    nombre: String(s.name),
    rut: texto(s.vat),
    telefono: texto(s.phone),
    correo: texto(s.email),
    facturas: await contar("account.move", [
      ["move_type", "=", "in_invoice"],
      ["commercial_partner_id", "=", Number(s.id)],
    ]),
  };
}

// Busca proveedores por nombre. Cada palabra tiene que aparecer (en cualquier orden, con o sin
// tilde): «diseño espacios» encuentra «SOCIEDAD DISENO Y ESPACIOS LIMITADA». Muestra primero a
// los que tienen más facturas de proveedor.
export async function buscarProveedores(textoBuscado: string): Promise<ProveedorOdoo[]> {
  const palabras = textoBuscado.trim().split(/\s+/).filter((p) => p.length >= 2);
  if (palabras.length === 0) return [];

  const dominio: unknown[] = [["parent_id", "=", false]]; // los contactos sueltos de una empresa no
  for (const p of palabras) {
    const alternativa = sinTildes(p);
    if (alternativa === p) dominio.push(["name", "ilike", p]);
    else dominio.push("|", ["name", "ilike", p], ["name", "ilike", alternativa]);
  }

  const socios = await buscar("res.partner", dominio, CAMPOS_PROVEEDOR, {
    limit: 15,
    order: "name asc",
  });
  const proveedores = await Promise.all(socios.map(aProveedor));
  return proveedores.sort((a, b) => b.facturas - a.facturas);
}

// Un proveedor por su id de Odoo, o null si no existe (o es un contacto suelto de una empresa).
// Es la forma de confirmar que el id que mandó la web es de verdad un proveedor, sin buscarlo por
// nombre.
export async function leerProveedor(id: number): Promise<ProveedorOdoo | null> {
  const socios = await buscar("res.partner", [["id", "=", id], ["parent_id", "=", false]], CAMPOS_PROVEEDOR, { limit: 1 });
  return socios.length > 0 ? aProveedor(socios[0]) : null;
}

export type EstadoFactura = "borrador" | "publicada" | "anulada";

export type FacturaOdoo = {
  id: number; // account.move: es el `odooMoveId` de FacturaMaestro
  numero: string; // «FAC 000209»; un borrador sin número usa la referencia o «Borrador»
  fecha: Date | null; // fecha civil de la factura
  total: number;
  estado: EstadoFactura;
  pendiente: number; // lo que falta pagar; un borrador no tiene nada pagado: pendiente = total
};

const ESTADOS: Record<string, EstadoFactura> = { draft: "borrador", posted: "publicada", cancel: "anulada" };

const CAMPOS_FACTURA = ["name", "ref", "invoice_date", "amount_total", "amount_residual", "state"];

function aFactura(f: Fila): FacturaOdoo {
  const estado = ESTADOS[String(f.state)];
  if (!estado) throw new Error(`Odoo entregó la factura ${f.id} con un estado desconocido: ${String(f.state)}`);
  const total = Number(f.amount_total);
  const nombre = texto(f.name);
  return {
    id: Number(f.id),
    numero: nombre && nombre !== "/" ? nombre : (texto(f.ref) ?? "Borrador"),
    fecha: fechaCivil(f.invoice_date),
    total,
    estado,
    // Solo una factura publicada puede estar pagada en parte; en las demás no se pagó nada.
    pendiente: estado === "publicada" ? Number(f.amount_residual) : total,
  };
}

// Las facturas de proveedor de un maestro (res.partner), la más reciente primero. Incluye
// las de sus contactos hijos (commercial_partner_id).
export async function facturasDeProveedor(odooPartnerId: number): Promise<FacturaOdoo[]> {
  const filas = await buscar(
    "account.move",
    [
      ["move_type", "=", "in_invoice"],
      ["commercial_partner_id", "=", odooPartnerId],
    ],
    CAMPOS_FACTURA,
    { order: "invoice_date desc, id desc" },
  );
  return filas.map(aFactura);
}

// Las facturas de proveedor con esos ids (las que ya están asignadas a un proyecto): para
// mostrar su estado y su pago al día cada vez que se mira.
export async function leerFacturas(ids: number[]): Promise<FacturaOdoo[]> {
  if (ids.length === 0) return [];
  const filas = await buscar(
    "account.move",
    [
      ["move_type", "=", "in_invoice"],
      ["id", "in", ids],
    ],
    CAMPOS_FACTURA,
  );
  return filas.map(aFactura);
}
