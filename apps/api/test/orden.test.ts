// Pruebas de la orden de Odoo en cualquier servicio (ADR 0018), por la API y con un Odoo falso:
// enlazar en un servicio que no es obra, qué ve el dueño según el estado, actualizar una cancelada,
// desenlazar y la bandeja de Repartir. Nunca se toca el Odoo de verdad.
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { OpenAPIHono } from "@hono/zod-openapi";
import { db, ORG_PROGES } from "@proges/db";
import { clavesInternas, crearEscenario, type Escenario } from "./ayuda";
import type { OrdenOdoo, OrdenViva } from "../src/integraciones/odoo";
import { orden as rutasDeOrden } from "../src/rutas/orden";

const unico = Math.floor(Math.random() * 900_000) + 100_000; // ids de Odoo únicos por corrida
const ROL = `R-${unico}`; // el ROL de la propiedad de la venta: la cuenta de su orden
const CUENTA_REPARTIR = `C2-${unico}`; // la cuenta guardada en la otra propiedad

function linea(id: number, posicion: number, recinto: string | null, codigo: string, descripcion: string, precio: number) {
  return { id, posicion, recinto, codigo, descripcion, detalle: null, cantidad: 1, unidad: "un", precioUnitario: precio, subtotal: precio };
}

// Una comisión de corretaje en borrador, de la propiedad de la venta (su cuenta es el ROL).
const VENTA: OrdenOdoo = {
  id: 740_000_000 + unico,
  numero: `V${unico}`,
  estado: "draft",
  facturacion: "no",
  cliente: "Cliente de prueba",
  total: 1_200_000,
  moneda: "CLP",
  cuentasAnaliticas: [{ codigo: ROL, nombre: "La propiedad de la venta" }],
  recintos: [],
  lineas: [
    linea(201, 0, null, "SC-600", "Comisión por servicio de corretaje", 1_000_000),
    linea(202, 1, null, "SC-0", "Servicios complementarios", 200_000),
  ],
  anticipos: [],
};
// Una administración ya confirmada (se cancelará en Odoo).
const ADMIN: OrdenOdoo = {
  ...VENTA,
  id: 741_000_000 + unico,
  numero: `A${unico}`,
  estado: "sale",
  facturacion: "to invoice",
  cuentasAnaliticas: [],
  lineas: [linea(301, 0, null, "ADMP-500", "Gestión de desalojos", 500_000), linea(302, 1, null, "ADMP-300", "Coordinación", 100_000)],
};
// Una obra en borrador.
const OBRA: OrdenOdoo = {
  ...VENTA,
  id: 742_000_000 + unico,
  numero: `O${unico}`,
  cuentasAnaliticas: [],
  recintos: ["Cocina"],
  lineas: [linea(401, 0, "Cocina", "RR-102", "Pintura de muros", 300_000), linea(402, 1, "Cocina", "RR-904", "Muebles", 700_000)],
};

// Lo que «Odoo» tiene en este momento: cada prueba lo cambia como si alguien trabajara en Odoo.
const enOdoo = new Map<string, OrdenOdoo>([VENTA, ADMIN, OBRA].map((o) => [o.numero, o]));
let vivas: OrdenViva[] = [];
let odooCaido = false;

let e: Escenario;
let catalogoId: string;
let propiedadVentaId: string;
let propiedadRepartirId: string;
let ventaId: string;
let adminId: string;
let obraId: string;
let abiertoRepartirId: string;

before(async () => {
  e = await crearEscenario({
    odoo: {
      leerOrden: async (numero) => {
        const o = enOdoo.get(numero.trim().toUpperCase());
        if (!o) throw new Error(`No existe la orden ${numero} en Odoo.`);
        return o;
      },
      ordenesVivas: async () => {
        if (odooCaido) throw new Error("Odoo respondió 503 en object.execute_kw");
        return vivas;
      },
    },
  });
  catalogoId = (
    await db.servicio.create({ data: { organizationId: ORG_PROGES, codigo: `PRUEBA-ORDEN-${unico}`, familia: "RR", nombre: `Prueba orden ${unico}` } })
  ).id;
  const propiedad = (direccion: string, extra: object) =>
    db.property.create({
      data: { organizationId: e.ids.clienteA, tipo: "DEPARTAMENTO", direccion, comuna: "Santiago", region: "Metropolitana", ...extra },
    });
  propiedadVentaId = (await propiedad(`Agustinas 715 dpto 708 (${unico})`, { rolSII: ROL })).id;
  propiedadRepartirId = (await propiedad(`Monjitas 550 dpto 16 (${unico})`, { odooCuentaAnalitica: CUENTA_REPARTIR })).id;
  const servicio = (propertyId: string, tipo: "VENTA" | "ARRIENDO" | "ADMINISTRACION" | "OBRA", extra: object = {}) =>
    db.servicioEnCurso.create({ data: { organizationId: e.ids.clienteA, propertyId, servicioId: catalogoId, tipo, ...extra } });
  ventaId = (await servicio(propiedadVentaId, "VENTA")).id;
  adminId = (await servicio(propiedadVentaId, "ADMINISTRACION")).id;
  obraId = (await servicio(propiedadVentaId, "OBRA")).id;
  abiertoRepartirId = (await servicio(propiedadRepartirId, "VENTA")).id;
  // Estos dos no se sugieren en Repartir: uno espera que la jefatura lo revise y el otro ya terminó.
  await servicio(propiedadRepartirId, "OBRA", { porRevisar: true });
  await servicio(propiedadRepartirId, "ARRIENDO", { estado: "TERMINADO" });
});

after(async () => {
  await e.limpiar();
  await db.servicio.deleteMany({ where: { id: catalogoId } });
});

const enlazar = (servicioId: string, numero: string, confirmar = true) =>
  e.pedir("equipo", "POST", `/v1/servicios/${servicioId}/orden`, { numero, confirmar });

describe("la orden en un servicio que no es obra", () => {
  test("enlazar en una VENTA: revisa sin guardar, enlaza con su estado y el GET trae sus líneas", async () => {
    const revision = await enlazar(ventaId, VENTA.numero, false);
    assert.equal(revision.estado, 200, JSON.stringify(revision.cuerpo));
    assert.equal(revision.cuerpo.enlazada, false);
    const r = revision.cuerpo.revision;
    assert.equal(r.estado, "PRESUPUESTO");
    assert.equal(r.facturacion, "NADA");
    assert.deepEqual(r.cuentasAnaliticas, [ROL]);
    assert.equal(r.veredicto, "calza"); // la cuenta es el ROL de la propiedad
    assert.deepEqual(r.avisos, ["Es un presupuesto en borrador: el dueño no lo verá hasta que se le envíe."]);
    assert.equal(await db.ordenDueno.count({ where: { servicioEnCursoId: ventaId } }), 0);

    const enlazada = await enlazar(ventaId, VENTA.numero);
    assert.equal(enlazada.estado, 200, JSON.stringify(enlazada.cuerpo));
    assert.equal(enlazada.cuerpo.enlazada, true);
    const guardada = await db.ordenDueno.findFirstOrThrow({ where: { servicioEnCursoId: ventaId } });
    assert.deepEqual([guardada.estado, guardada.facturacion], ["PRESUPUESTO", "NADA"]);
    // La propiedad no tenía cuenta y la orden trae una sola: queda guardada.
    assert.equal((await db.property.findUniqueOrThrow({ where: { id: propiedadVentaId } })).odooCuentaAnalitica, ROL);

    const vista = await e.pedir("equipo", "GET", `/v1/servicios/${ventaId}/orden`);
    assert.equal(vista.estado, 200, JSON.stringify(vista.cuerpo));
    assert.equal(vista.cuerpo.vista, "equipo");
    assert.equal(vista.cuerpo.orden.estado, "PRESUPUESTO");
    assert.deepEqual(vista.cuerpo.orden.total, { valor: "1200000", moneda: "CLP" });
    assert.deepEqual(
      vista.cuerpo.orden.lineas.map((l: { codigo: string; precio: { valor: string } }) => [l.codigo, l.precio.valor]),
      [
        ["SC-600", "1000000"],
        ["SC-0", "200000"],
      ],
    );
    // Un servicio sin orden responde orden: null.
    assert.deepEqual((await e.pedir("equipo", "GET", `/v1/servicios/${abiertoRepartirId}/orden`)).cuerpo, { vista: "equipo", orden: null });
  });

  test("el dueño no ve un presupuesto en borrador, y sí uno enviado, sin precios ni lo quitado en Odoo", async () => {
    const ruta = `/v1/servicios/${ventaId}/orden`;
    for (const quien of ["clienteA", "llaveA"] as const) {
      const r = await e.pedir(quien, "GET", ruta);
      assert.equal(r.estado, 200, quien);
      assert.deepEqual(r.cuerpo, { vista: "dueno", orden: null }, quien);
    }
    assert.equal((await e.pedir("clienteB", "GET", ruta)).estado, 404);

    // En Odoo se envía al dueño y se quita la línea de servicios complementarios.
    enOdoo.set(VENTA.numero, { ...VENTA, estado: "sent", lineas: [VENTA.lineas[0]], total: 1_000_000 });
    const actualizada = await e.pedir("equipo", "POST", `${ruta}/actualizar`);
    assert.equal(actualizada.estado, 200, JSON.stringify(actualizada.cuerpo));
    assert.equal(actualizada.cuerpo.estado, "ENVIADO");
    assert.equal(actualizada.cuerpo.quitadasEnOdoo, 1);

    for (const quien of ["clienteA", "llaveA"] as const) {
      const r = await e.pedir(quien, "GET", ruta);
      assert.equal(r.estado, 200, quien);
      assert.deepEqual(r.cuerpo, {
        vista: "dueno",
        orden: {
          numero: VENTA.numero,
          estado: "ENVIADO",
          total: { valor: "1000000", moneda: "CLP" },
          lineas: [{ recinto: null, descripcion: "Comisión por servicio de corretaje", cantidad: "1", unidad: "un" }],
        },
      });
      assert.deepEqual(clavesInternas(r.cuerpo), [], quien);
    }
    // El equipo sigue viendo la quitada, marcada.
    const equipo = await e.pedir("equipo", "GET", ruta);
    assert.deepEqual(equipo.cuerpo.orden.lineas.map((l: { quitadaEnOdoo: boolean }) => l.quitadaEnOdoo), [false, true]);
  });

  test("un dueño no ve la orden de un servicio por revisar (404), igual que la obra", async () => {
    const s = await db.servicioEnCurso.create({
      data: { organizationId: e.ids.clienteA, propertyId: propiedadVentaId, servicioId: catalogoId, tipo: "VENTA", porRevisar: true },
    });
    assert.equal((await e.pedir("clienteA", "GET", `/v1/servicios/${s.id}/orden`)).estado, 404);
    assert.equal((await e.pedir("equipo", "GET", `/v1/servicios/${s.id}/orden`)).estado, 200);
  });

  test("actualizar una orden cancelada en Odoo no falla: la deja CANCELADA y avisa que se puede desenlazar", async () => {
    assert.equal((await enlazar(adminId, ADMIN.numero)).estado, 200);
    enOdoo.set(ADMIN.numero, { ...ADMIN, estado: "cancel", facturacion: "no" });
    const r = await e.pedir("equipo", "POST", `/v1/servicios/${adminId}/orden/actualizar`);
    assert.equal(r.estado, 200, JSON.stringify(r.cuerpo));
    assert.equal(r.cuerpo.estado, "CANCELADA");
    assert.match(r.cuerpo.mensaje, /desenlazar/);
    const guardada = await db.ordenDueno.findFirstOrThrow({ where: { servicioEnCursoId: adminId } });
    assert.deepEqual([guardada.estado, guardada.facturacion], ["CANCELADA", "NADA"]);
    assert.equal(await db.partida.count({ where: { servicioEnCursoId: adminId } }), 2); // las líneas quedan
    // Una cancelada no se puede enlazar a otro servicio.
    assert.equal((await enlazar(abiertoRepartirId, ADMIN.numero, false)).estado, 409);
  });
});

describe("desenlazar", () => {
  test("una orden que no está cancelada en Odoo no se desenlaza", async () => {
    const r = await e.pedir("equipo", "DELETE", `/v1/servicios/${ventaId}/orden`);
    assert.equal(r.estado, 409);
    assert.match(r.cuerpo.error.mensaje, /no está cancelada en Odoo \(es un presupuesto enviado\)/);
    assert.equal(await db.ordenDueno.count({ where: { servicioEnCursoId: ventaId } }), 1);
  });

  test("una llave o un dueño no desenlazan (403)", async () => {
    for (const quien of ["llaveA", "clienteA"] as const) {
      assert.equal((await e.pedir(quien, "DELETE", `/v1/servicios/${adminId}/orden`)).estado, 403, quien);
    }
  });

  test("cancelada pero con avance en una línea: se niega y dice por qué; sin trabajo, la suelta y borra sus líneas", async () => {
    const [primera] = await db.partida.findMany({ where: { servicioEnCursoId: adminId }, orderBy: { posicion: "asc" } });
    await db.partida.update({ where: { id: primera.id }, data: { avance: 25 } });
    const negada = await e.pedir("equipo", "DELETE", `/v1/servicios/${adminId}/orden`);
    assert.equal(negada.estado, 409);
    assert.match(negada.cuerpo.error.mensaje, /«Gestión de desalojos» \(avance 25 %\)/);
    assert.equal(await db.ordenDueno.count({ where: { servicioEnCursoId: adminId } }), 1);

    await db.partida.update({ where: { id: primera.id }, data: { avance: 0 } });
    const ok = await e.pedir("equipo", "DELETE", `/v1/servicios/${adminId}/orden`);
    assert.equal(ok.estado, 200, JSON.stringify(ok.cuerpo));
    assert.match(ok.cuerpo.mensaje, /desenlazada: se borraron sus 2 líneas/);
    assert.equal(await db.ordenDueno.count({ where: { servicioEnCursoId: adminId } }), 0);
    assert.equal(await db.partida.count({ where: { servicioEnCursoId: adminId } }), 0);
    // Sin orden, no hay nada que desenlazar.
    assert.equal((await e.pedir("equipo", "DELETE", `/v1/servicios/${adminId}/orden`)).estado, 409);
  });
});

describe("Repartir: las órdenes vivas sin servicio", () => {
  const viva = (id: number, numero: string, fecha: string, codigos: string[]): OrdenViva => ({
    id,
    numero,
    estado: "draft",
    facturacion: "no",
    cliente: "INVERSIONES DE PRUEBA",
    total: 500_000,
    moneda: "CLP",
    fecha: new Date(`${fecha}T00:00:00Z`),
    lineas: ["SC-600 Comisión por servicio de corretaje"],
    cuentasAnaliticas: codigos.map((codigo) => ({ codigo, nombre: "x" })),
  });

  test("saca las enlazadas, ordena de la más nueva a la más vieja y sugiere la propiedad por su cuenta", async () => {
    vivas = [
      viva(VENTA.id, VENTA.numero, "2026-11-25", [ROL]), // ya enlazada a la venta: no sale
      // La cuenta llega en minúsculas y con espacios: calza igual con «C2-…».
      viva(743_000_000 + unico, `N1-${unico}`, "2026-11-01", [` ${CUENTA_REPARTIR.toLowerCase()} `]),
      viva(744_000_000 + unico, `N2-${unico}`, "2026-11-20", []),
    ];
    const r = await e.pedir("equipo", "GET", "/v1/odoo/ordenes-sin-enlazar");
    assert.equal(r.estado, 200, JSON.stringify(r.cuerpo));
    assert.equal(r.cuerpo.odooError, null);
    assert.deepEqual(r.cuerpo.items.map((o: { numero: string }) => o.numero), [`N2-${unico}`, `N1-${unico}`]);
    const [n2, n1] = r.cuerpo.items;
    assert.deepEqual(n2.propiedades, []);
    assert.equal(n1.fecha, "2026-11-01");
    assert.equal(n1.estado, "PRESUPUESTO");
    assert.deepEqual(n1.total, { valor: "500000", moneda: "CLP" });
    assert.deepEqual(n1.propiedades, [
      {
        id: propiedadRepartirId,
        direccion: `Monjitas 550 dpto 16 (${unico})`,
        comuna: "Santiago",
        clienteNombre: (await db.organizacion.findUniqueOrThrow({ where: { id: e.ids.clienteA } })).nombre,
        // Solo el abierto ya revisado: ni el «por revisar» ni el terminado.
        serviciosAbiertos: [{ id: abiertoRepartirId, tipo: "VENTA", nombre: `Prueba orden ${unico}` }],
      },
    ]);
  });

  test("un dueño o una llave no la ven (403)", async () => {
    for (const quien of ["clienteA", "llaveA"] as const) {
      assert.equal((await e.pedir(quien, "GET", "/v1/odoo/ordenes-sin-enlazar")).estado, 403, quien);
    }
  });

  test("si Odoo falla, responde 200 con la lista vacía y el mensaje", async () => {
    odooCaido = true;
    const r = await e.pedir("equipo", "GET", "/v1/odoo/ordenes-sin-enlazar");
    odooCaido = false;
    assert.equal(r.estado, 200);
    assert.deepEqual(r.cuerpo, { items: [], odooError: "Odoo respondió 503 en object.execute_kw" });
  });
});

describe("la obra con la orden en borrador", () => {
  test("el dueño no ve la orden ni sus partidas hasta que se le envía; el equipo ve su estado", async () => {
    assert.equal((await enlazar(obraId, OBRA.numero)).estado, 200);
    // Una partida anotada a mano (sin orden) sí la ve: el avance se cuenta solo con lo que ve.
    await db.partida.create({
      data: { organizationId: e.ids.clienteA, servicioEnCursoId: obraId, descripcion: "Revisión previa", avance: 50, posicion: 9 },
    });

    const equipo = await e.pedir("equipo", "GET", `/v1/servicios/${obraId}/obra`);
    assert.equal(equipo.estado, 200, JSON.stringify(equipo.cuerpo));
    assert.equal(equipo.cuerpo.orden.estado, "PRESUPUESTO");
    assert.equal(equipo.cuerpo.orden.facturacion, "NADA");
    assert.equal(equipo.cuerpo.partidas.length, 3);

    for (const quien of ["clienteA", "llaveA"] as const) {
      const r = await e.pedir(quien, "GET", `/v1/servicios/${obraId}/obra`);
      assert.equal(r.estado, 200, quien);
      assert.equal(r.cuerpo.orden, null, quien);
      assert.equal(JSON.stringify(r.cuerpo).includes("Pintura de muros"), false, `${quien}: se ve una partida del borrador`);
      assert.deepEqual(
        r.cuerpo.recintos.map((x: { partidas: { descripcion: string }[] }) => x.partidas.map((p) => p.descripcion)),
        [["Revisión previa"]],
      );
      assert.equal(r.cuerpo.avance, 50);
      assert.equal(r.cuerpo.recepcion.total, 1);
    }

    // Se le envía en Odoo: ahora la ve, con todas sus partidas.
    enOdoo.set(OBRA.numero, { ...OBRA, estado: "sent" });
    assert.equal((await e.pedir("equipo", "POST", `/v1/servicios/${obraId}/orden/actualizar`)).estado, 200);
    const visto = await e.pedir("clienteA", "GET", `/v1/servicios/${obraId}/obra`);
    assert.equal(visto.cuerpo.orden.estado, "ENVIADO");
    assert.equal(visto.cuerpo.recepcion.total, 3);
  });
});

test("las rutas de la orden aparecen en la documentación con su descripción", () => {
  const solo = new OpenAPIHono();
  solo.route("/v1", rutasDeOrden);
  const doc = solo.getOpenAPI31Document({ openapi: "3.1.0", info: { title: "prueba", version: "v1" } }) as unknown as {
    paths: Record<string, Record<string, { description?: string }>>;
  };
  for (const [ruta, metodo] of [
    ["/v1/servicios/{id}/orden", "get"],
    ["/v1/servicios/{id}/orden", "post"],
    ["/v1/servicios/{id}/orden", "delete"],
    ["/v1/servicios/{id}/orden/actualizar", "post"],
    ["/v1/odoo/ordenes-sin-enlazar", "get"],
  ]) {
    assert.ok(doc.paths[ruta]?.[metodo]?.description, `falta ${metodo.toUpperCase()} ${ruta} o su descripción`);
  }
});
