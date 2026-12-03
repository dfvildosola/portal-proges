// Pruebas de «abrir el servicio desde la orden» (POST /v1/odoo/ordenes/{numero}/abrir), por la API
// y con un Odoo falso: abre el servicio y le enlaza la orden en un solo paso, elige el tipo y el
// servicio del catálogo, no deja un servicio huérfano si dos personas abren la misma orden a la
// vez y deja la bandeja de «Entró» sin esa orden. Nunca se toca el Odoo de verdad.
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { db, ORG_PROGES } from "@proges/db";
import { crearEscenario, type Escenario } from "./ayuda";
import type { OrdenOdoo, OrdenViva } from "../src/integraciones/odoo";

const unico = Math.floor(Math.random() * 900_000) + 100_000; // ids de Odoo únicos por corrida
let siguienteId = 770_000_000 + unico;
let siguienteLinea = 1;

function linea(posicion: number, codigo: string | null, precio: number) {
  return {
    id: siguienteLinea++,
    posicion,
    recinto: null,
    codigo,
    descripcion: `Línea ${codigo ?? "sin código"}`,
    detalle: null,
    cantidad: 1,
    unidad: "un",
    precioUnitario: precio,
    subtotal: precio,
  };
}

// Lo que «Odoo» tiene: cada orden por su número. `nueva` arma una orden confirmada con esas
// líneas [código, precio], con su id y su número propios.
const enOdoo = new Map<string, OrdenOdoo>();
function nueva(nombre: string, lineas: [string | null, number][], extra: Partial<OrdenOdoo> = {}): OrdenOdoo {
  siguienteId += 1;
  const o: OrdenOdoo = {
    id: siguienteId,
    numero: `AB${nombre}-${unico}`,
    estado: "sale",
    facturacion: "no",
    cliente: "Cliente de prueba",
    total: lineas.reduce((suma, [, precio]) => suma + precio, 0),
    moneda: "CLP",
    cuentasAnaliticas: [],
    recintos: [],
    lineas: lineas.map(([codigo, precio], i) => linea(i, codigo, precio)),
    anticipos: [],
    ...extra,
  };
  enOdoo.set(o.numero, o);
  return o;
}
let vivas: OrdenViva[] = [];

let e: Escenario;
let propiedadId: string;
let otraPropiedadId: string;
const catalogo: string[] = []; // los servicios del catálogo que crea esta prueba

const abrir = (o: OrdenOdoo, cuerpo: object, quien: "equipo" | "clienteA" | "llaveA" = "equipo") =>
  e.pedir(quien, "POST", `/v1/odoo/ordenes/${o.numero}/abrir`, cuerpo);
const serviciosDelCliente = () => db.servicioEnCurso.count({ where: { organizationId: e.ids.clienteA } });
const servicioDe = (id: string) => db.servicioEnCurso.findUniqueOrThrow({ where: { id }, include: { servicio: true, orden: true } });

before(async () => {
  e = await crearEscenario({
    odoo: {
      leerOrden: async (numero) => {
        const o = enOdoo.get(numero.trim().toUpperCase());
        if (!o) throw new Error(`No existe la orden ${numero} en Odoo.`);
        return o;
      },
      ordenesVivas: async () => vivas,
    },
  });
  // El catálogo de Proges: los generales (RR-0, ADMP-0, NV-0…) son el catálogo base fijo que deja
  // scripts/probar.mjs. Aquí se suma uno con código propio, con el número único en el nombre para
  // no chocar con otras pruebas.
  for (const codigo of ["ADMP-300", "SC-600"]) {
    const nombre = `Prueba abrir ${codigo} ${unico}`;
    catalogo.push((await db.servicio.create({ data: { organizationId: ORG_PROGES, codigo, familia: codigo.split("-")[0], nombre } })).id);
  }
  const propiedad = (direccion: string) =>
    db.property.create({
      data: { organizationId: e.ids.clienteA, tipo: "DEPARTAMENTO", direccion, comuna: "Santiago", region: "Metropolitana" },
    });
  propiedadId = (await propiedad(`Agustinas 715 dpto 708 (${unico})`)).id;
  otraPropiedadId = (await propiedad(`Monjitas 550 dpto 16 (${unico})`)).id;
});

after(async () => {
  await e.limpiar();
  await db.servicio.deleteMany({ where: { id: { in: catalogo } } });
});

// Una orden viva como la devuelve Odoo; con `plata` trae lo que cuesta cada línea.
const viva = (id: number, numero: string, lineas: string[], plata?: { codigo: string; subtotal: number }[]): OrdenViva =>
  ({
    id,
    numero,
    estado: "sent",
    facturacion: "no",
    cliente: null,
    total: 1,
    moneda: "CLP",
    fecha: new Date("2026-12-01T00:00:00Z"),
    lineas,
    cuentasAnaliticas: [],
    ...(plata ? { plataPorLinea: plata } : {}),
  }) as OrdenViva;

describe("abrir el servicio desde la orden", () => {
  test("una orden RR abre una OBRA con el catálogo RR-0, la orden enlazada y sus partidas; la bandeja ya no la trae", async () => {
    const cuenta = `4390-${unico}`;
    const o = nueva("OBRA", [["RR-001", 400_000], ["RR-102", 250_000], ["RR-904", 100_000], [null, 5_000], ["SC-0", 1_000]], {
      cuentasAnaliticas: [{ codigo: cuenta, nombre: "La propiedad" }],
    });
    // Antes de abrirla sale en la bandeja, con el tipo sugerido.
    vivas = [viva(o.id, o.numero, ["RR-001 Cambio de piso"], o.lineas.map((l) => ({ codigo: l.codigo ?? "", subtotal: l.subtotal })))];
    const antes = await e.pedir("equipo", "GET", "/v1/odoo/ordenes-sin-enlazar");
    assert.equal(antes.estado, 200, JSON.stringify(antes.cuerpo));
    assert.deepEqual(antes.cuerpo.items.map((i: { numero: string }) => i.numero), [o.numero]);
    assert.equal(antes.cuerpo.items[0].tipoSugerido, "OBRA");
    assert.deepEqual(antes.cuerpo.items[0].tiposPosibles, ["OBRA"]);

    const r = await abrir(o, { propiedadId });
    assert.equal(r.estado, 201, JSON.stringify(r.cuerpo));
    assert.equal(r.cuerpo.mensaje, `Obra abierta en Agustinas 715 dpto 708 (${unico}) con la orden ${o.numero} (5 líneas).`);
    const s = await servicioDe(r.cuerpo.servicioId);
    assert.equal(s.tipo, "OBRA");
    assert.equal(s.servicio.codigo, "RR-0");
    assert.equal(s.estado, "ABIERTO");
    assert.equal(s.responsableId, null);
    assert.equal(s.porConfirmar, false);
    assert.equal(s.porRevisar, false);
    assert.equal(s.organizationId, e.ids.clienteA);
    assert.equal(s.propertyId, propiedadId);
    assert.deepEqual([s.orden?.numero, s.orden?.odooOrderId, s.orden?.estado, s.orden?.facturacion], [o.numero, o.id, "CONFIRMADA", "NADA"]);
    assert.equal(await db.partida.count({ where: { servicioEnCursoId: s.id, ordenId: s.orden?.id } }), 5);
    // La propiedad no tenía cuenta analítica y la orden trae una sola: queda guardada.
    assert.equal((await db.property.findUniqueOrThrow({ where: { id: propiedadId } })).odooCuentaAnalitica, cuenta);

    // Ya no sale en «Entró», y la ficha del servicio muestra la orden enlazada.
    const despues = await e.pedir("equipo", "GET", "/v1/odoo/ordenes-sin-enlazar");
    assert.deepEqual(despues.cuerpo.items, []);
    const vista = await e.pedir("equipo", "GET", `/v1/servicios/${s.id}/orden`);
    assert.equal(vista.cuerpo.orden.numero, o.numero);
    assert.equal(vista.cuerpo.orden.lineas.length, 5);
    // En el tablero, la tarjeta del servicio lleva el número de la orden para reconocerla.
    const tablero = await e.pedir("equipo", "GET", "/v1/servicios?vista=tablero");
    assert.equal(tablero.estado, 200, JSON.stringify(tablero.cuerpo));
    const tarjeta = tablero.cuerpo.sinResponsable.find((i: { id: string }) => i.id === s.id);
    assert.equal(tarjeta?.numeroOrden, o.numero);
  });

  test("la bandeja sugiere por la plata cuando el lector la trae y por cantidad de líneas cuando no", async () => {
    const lineas = ["ADMP-300 Coordinación", "RR-001 Pintura", "RR-002 Piso"];
    vivas = [
      viva(780_000_001 + unico, `SIN-${unico}`, lineas),
      viva(780_000_002 + unico, `CON-${unico}`, lineas, [
        { codigo: "ADMP-300", subtotal: 900_000 },
        { codigo: "RR-001", subtotal: 50_000 },
        { codigo: "RR-002", subtotal: 50_000 },
      ]),
    ];
    const r = await e.pedir("equipo", "GET", "/v1/odoo/ordenes-sin-enlazar");
    const por = (n: string) => r.cuerpo.items.find((i: { numero: string }) => i.numero === n);
    assert.equal(por(`SIN-${unico}`).tipoSugerido, "OBRA"); // dos líneas RR contra una ADMP
    assert.equal(por(`CON-${unico}`).tipoSugerido, "ADMINISTRACION"); // la plata manda
    assert.ok(por(`CON-${unico}`).tiposPosibles.includes("OBRA"));
    vivas = [];
  });

  test("una comisión de corretaje se abre como arriendo con SC-600; si se elige venta, gana el tipo del cuerpo y va con NV-0", async () => {
    const o = nueva("ARR", [["SC-600", 1_500_000], ["RR-602", 80_000]]);
    const r = await abrir(o, { propiedadId: otraPropiedadId });
    assert.equal(r.estado, 201, JSON.stringify(r.cuerpo));
    assert.match(r.cuerpo.mensaje, /^Arriendo abierto en Monjitas 550 dpto 16 .* con la orden .* \(2 líneas\)\.$/);
    const s = await servicioDe(r.cuerpo.servicioId);
    assert.equal(s.tipo, "ARRIENDO");
    assert.equal(s.servicio.codigo, "SC-600"); // la comisión es de arriendo: es su servicio del catálogo
    const otra = nueva("VEN", [["SC-600", 1_500_000], ["RR-602", 80_000]]);
    const v = await abrir(otra, { propiedadId: otraPropiedadId, tipo: "VENTA" });
    assert.equal(v.estado, 201, JSON.stringify(v.cuerpo));
    const sv = await servicioDe(v.cuerpo.servicioId);
    assert.deepEqual([sv.tipo, sv.servicio.codigo], ["VENTA", "NV-0"]); // ninguna línea NV: el primero de la familia
  });

  test("sin una línea propia del tipo, va el primer servicio de su familia: una evaluación usa ET-100 (no hay ET-0)", async () => {
    const o = nueva("EVA", [["SC-800", 100_000]]);
    const r = await abrir(o, { propiedadId: otraPropiedadId, tipo: "EVALUACION" });
    assert.equal(r.estado, 201, JSON.stringify(r.cuerpo));
    assert.equal((await servicioDe(r.cuerpo.servicioId)).servicio.codigo, "ET-100");
  });

  test("una mezcla ADMP + RR se abre por la plata: obra con RR-0, o administración con el ADMP de la línea más cara", async () => {
    const masObra = nueva("MIX1", [["ADMP-300", 100_000], ["RR-001", 900_000]]);
    const a = await abrir(masObra, { propiedadId });
    assert.equal(a.estado, 201, JSON.stringify(a.cuerpo));
    const sa = await servicioDe(a.cuerpo.servicioId);
    assert.deepEqual([sa.tipo, sa.servicio.codigo], ["OBRA", "RR-0"]);

    const masAdmin = nueva("MIX2", [["RR-001", 100_000], ["ADMP-300", 900_000], ["ADMP-999", 50_000]]);
    const b = await abrir(masAdmin, { propiedadId });
    assert.equal(b.estado, 201, JSON.stringify(b.cuerpo));
    const sb = await servicioDe(b.cuerpo.servicioId);
    // ADMP-300 existe en el catálogo y es la línea con más plata; ADMP-999 no existe.
    assert.deepEqual([sb.tipo, sb.servicio.codigo], ["ADMINISTRACION", "ADMP-300"]);

    // Administración sin ninguna línea ADMP: cae en el general ADMP-0.
    const forzada = nueva("MIX3", [["RR-001", 100_000]]);
    const c = await abrir(forzada, { propiedadId, tipo: "ADMINISTRACION" });
    assert.equal(c.estado, 201, JSON.stringify(c.cuerpo));
    assert.equal((await servicioDe(c.cuerpo.servicioId)).servicio.codigo, "ADMP-0");
  });

  test("una orden cancelada en Odoo responde 409 y no crea nada", async () => {
    const o = nueva("CAN", [["RR-001", 100_000]], { estado: "cancel" });
    const antes = await serviciosDelCliente();
    const r = await abrir(o, { propiedadId });
    assert.equal(r.estado, 409);
    assert.match(r.cuerpo.error.mensaje, /está cancelada en Odoo/);
    assert.equal(await serviciosDelCliente(), antes);
  });

  test("una orden ya enlazada a otro servicio responde 409 con el mismo mensaje de siempre, y no queda otro servicio", async () => {
    const o = nueva("YA", [["RR-001", 100_000]]);
    assert.equal((await abrir(o, { propiedadId })).estado, 201);
    const antes = await serviciosDelCliente();
    const r = await abrir(o, { propiedadId: otraPropiedadId });
    assert.equal(r.estado, 409);
    assert.match(r.cuerpo.error.mensaje, new RegExp(`La orden ${o.numero} ya está enlazada a otro servicio: «[^»]+» en Agustinas 715`));
    assert.equal(await serviciosDelCliente(), antes);
  });

  test("dos personas abren la misma orden a la vez: una recibe 201, la otra 409, y queda un solo servicio", async () => {
    const o = nueva("DOS", [["RR-001", 100_000], ["RR-002", 200_000]]);
    const antes = await serviciosDelCliente();
    const respuestas = await Promise.all([abrir(o, { propiedadId }), abrir(o, { propiedadId: otraPropiedadId })]);
    assert.deepEqual(respuestas.map((r) => r.estado).sort(), [201, 409], JSON.stringify(respuestas.map((r) => r.cuerpo)));
    assert.match(respuestas.find((r) => r.estado === 409)?.cuerpo.error.mensaje, /ya está enlazada a otro servicio/);
    assert.equal(await db.ordenDueno.count({ where: { odooOrderId: o.id } }), 1);
    // Ningún servicio huérfano: solo se sumó el del 201, y es el que tiene la orden.
    const ganador = respuestas.find((r) => r.estado === 201)?.cuerpo.servicioId;
    const conEstaOrden = await db.servicioEnCurso.findMany({ where: { orden: { odooOrderId: o.id } }, select: { id: true } });
    assert.deepEqual(conEstaOrden.map((s) => s.id), [ganador]);
    assert.equal(await serviciosDelCliente(), antes + 1);
  });

  test("un dueño y una llave no abren servicios (403), ni cambian nada", async () => {
    const o = nueva("PER", [["RR-001", 100_000]]);
    const antes = await serviciosDelCliente();
    for (const quien of ["clienteA", "llaveA"] as const) {
      assert.equal((await abrir(o, { propiedadId }, quien)).estado, 403, quien);
    }
    assert.equal(await serviciosDelCliente(), antes);
  });

  test("sin tipo posible responde 400 «Elige el tipo de servicio.»; con tipo, sí abre", async () => {
    const o = nueva("SINTIPO", [["SC-800", 300_000], [null, 10_000]]);
    const antes = await serviciosDelCliente();
    const r = await abrir(o, { propiedadId });
    assert.equal(r.estado, 400);
    assert.equal(r.cuerpo.error.mensaje, "Elige el tipo de servicio.");
    assert.equal(r.cuerpo.error.campos.tipo, "Elige el tipo de servicio.");
    assert.equal(await serviciosDelCliente(), antes);
    const ok = await abrir(o, { propiedadId, tipo: "ADMINISTRACION" });
    assert.equal(ok.estado, 201, JSON.stringify(ok.cuerpo));
  });

  test("moneda rara responde 400, una propiedad que no existe 404 y una orden que no existe en Odoo 404; nada queda a medias", async () => {
    const usd = nueva("USD", [["RR-001", 100_000]], { moneda: "USD" });
    const antes = await serviciosDelCliente();
    const r = await abrir(usd, { propiedadId });
    assert.equal(r.estado, 400);
    assert.match(r.cuerpo.error.mensaje, /USD/);
    const ok = nueva("PROP", [["RR-001", 100_000]]);
    assert.equal((await abrir(ok, { propiedadId: "no-existe" })).estado, 404);
    const falsa = await e.pedir("equipo", "POST", `/v1/odoo/ordenes/NOEXISTE-${unico}/abrir`, { propiedadId });
    assert.equal(falsa.estado, 404);
    assert.equal(await serviciosDelCliente(), antes);
  });
});
