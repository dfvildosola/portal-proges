// Pruebas de las tareas que nacen de las líneas de la orden (POST /v1/servicios/{id}/tareas/desde-orden)
// y de la tarea de cada línea en GET /v1/servicios/{id}/orden. Con un Odoo falso: nunca se toca el
// de verdad.
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { db, ORG_PROGES } from "@proges/db";
import { clavesInternas, crearEscenario, type Escenario } from "./ayuda";
import type { OrdenOdoo } from "../src/integraciones/odoo";
import { hoyChile, sumarDias } from "../src/util/fechas";

const unico = Math.floor(Math.random() * 900_000) + 100_000; // ids de Odoo únicos por corrida
const dia = (n: number) => sumarDias(hoyChile(), n).toISOString().slice(0, 10);

function linea(id: number, posicion: number, recinto: string | null, codigo: string, descripcion: string, precio: number) {
  return { id, posicion, recinto, codigo, descripcion, detalle: null, cantidad: 1, unidad: "un", precioUnitario: precio, subtotal: precio };
}
const orden = (n: number, tag: string, lineas: OrdenOdoo["lineas"], recintos: string[] = []): OrdenOdoo => ({
  id: 760_000_000 + n * 1_000 + unico,
  numero: `${tag}${unico}`,
  estado: "sale",
  facturacion: "to invoice",
  cliente: "Cliente de prueba",
  total: 1_000_000,
  moneda: "CLP",
  cuentasAnaliticas: [],
  recintos,
  lineas,
  anticipos: [],
});
const ADMIN = orden(1, "TA", [
  linea(1, 0, null, "ADMP-500", "Gestión de desalojos", 500_000),
  linea(2, 1, null, "ADMP-300", "Coordinación", 100_000),
  linea(3, 2, null, "SC-600", "Comisión por servicio de corretaje", 400_000),
  linea(4, 3, null, "ADMP-100", "Revisión   de   contratos", 50_000),
]);
const OTRA = orden(2, "TB", [linea(11, 0, null, "ADMP-900", "Línea de otro servicio", 10_000)]);
const OBRA = orden(3, "TO", [linea(21, 0, "Cocina", "RR-102", "Pintura de muros", 300_000)], ["Cocina"]);
const CERRADA = orden(4, "TC", [linea(31, 0, null, "ADMP-700", "Línea de un servicio cerrado", 10_000)]);
const SALIDA = orden(5, "TS", [linea(41, 0, null, "ADMP-410", "Línea con responsable que se fue", 10_000)]);
const ANULADA = orden(6, "TX", [linea(51, 0, null, "ADMP-420", "Línea de una orden cancelada", 10_000)]);
const enOdoo = new Map([ADMIN, OTRA, OBRA, CERRADA, SALIDA, ANULADA].map((o) => [o.numero, o]));

let e: Escenario;
let catalogoId: string;
let propiedadId: string;
let servicioId: string; // ADMINISTRACION que lleva la jefatura
let otroId: string;
let obraId: string;
let cerradoId: string;
let salidaId: string;
let anuladaId: string;
let lineas: Record<string, string>; // código → id de la partida (del servicio principal)

const nuevoServicio = (tipo: "ADMINISTRACION" | "OBRA", extra: object = {}) =>
  db.servicioEnCurso
    .create({ data: { organizationId: e.ids.clienteA, propertyId: propiedadId, servicioId: catalogoId, tipo, ...extra } })
    .then((s) => s.id);
const enlazar = async (id: string, numero: string) => {
  const r = await e.pedir("equipo", "POST", `/v1/servicios/${id}/orden`, { numero, confirmar: true });
  assert.equal(r.estado, 200, JSON.stringify(r.cuerpo));
};
const partidaDe = async (servicio: string, codigo: string) =>
  (await db.partida.findFirstOrThrow({ where: { servicioEnCursoId: servicio, codigo } })).id;
const lote = (id: string, tareas: object[], quien: "equipo" | "clienteA" | "llaveA" | "anonimo" = "equipo") =>
  e.pedir(quien, "POST", `/v1/servicios/${id}/tareas/desde-orden`, { tareas });
const abiertas = (partidaId: string) => db.tarea.count({ where: { partidaId, hechaEl: null } });

before(async () => {
  e = await crearEscenario({
    odoo: {
      leerOrden: async (numero) => {
        const o = enOdoo.get(numero.trim().toUpperCase());
        if (!o) throw new Error(`No existe la orden ${numero} en Odoo.`);
        return o;
      },
    },
  });
  catalogoId = (
    await db.servicio.create({ data: { organizationId: ORG_PROGES, codigo: `PRUEBA-OTAR-${unico}`, familia: "AD", nombre: `Prueba tareas ${unico}` } })
  ).id;
  propiedadId = (
    await db.property.create({
      data: { organizationId: e.ids.clienteA, tipo: "DEPARTAMENTO", direccion: `Tareas 1 (${unico})`, comuna: "Santiago", region: "Metropolitana" },
    })
  ).id;
  servicioId = await nuevoServicio("ADMINISTRACION", { responsableId: e.ids.jefatura });
  otroId = await nuevoServicio("ADMINISTRACION");
  obraId = await nuevoServicio("OBRA");
  cerradoId = await nuevoServicio("ADMINISTRACION", { responsableId: e.ids.jefatura });
  await enlazar(servicioId, ADMIN.numero);
  await enlazar(otroId, OTRA.numero);
  await enlazar(obraId, OBRA.numero);
  await enlazar(cerradoId, CERRADA.numero);
  await db.servicioEnCurso.update({ where: { id: cerradoId }, data: { estado: "TERMINADO" } });
  salidaId = await nuevoServicio("ADMINISTRACION", { responsableId: e.ids.jefatura });
  anuladaId = await nuevoServicio("ADMINISTRACION", { responsableId: e.ids.jefatura });
  await enlazar(salidaId, SALIDA.numero);
  await enlazar(anuladaId, ANULADA.numero);
  lineas = Object.fromEntries(
    await Promise.all(["ADMP-500", "ADMP-300", "SC-600", "ADMP-100"].map(async (c) => [c, await partidaDe(servicioId, c)] as const)),
  );
});

after(async () => {
  // Las tareas se borran con el servicio (en cascada) y las partidas con su orden.
  await e.limpiar();
  await db.servicio.deleteMany({ where: { id: catalogoId } });
});

describe("tareas desde las líneas de la orden", () => {
  test("antes de crear nada, ninguna línea trae tarea", async () => {
    const r = await e.pedir("equipo", "GET", `/v1/servicios/${servicioId}/orden`);
    assert.equal(r.estado, 200);
    assert.ok(r.cuerpo.orden.lineas.every((l: { tarea: unknown }) => l.tarea === null));
  });

  test("crea una tarea por línea con el texto de la línea; sin responsable va el del servicio, y con él, el que se elige", async () => {
    const r = await lote(servicioId, [
      { partidaId: lineas["ADMP-500"] },
      { partidaId: lineas["ADMP-300"], responsableId: e.ids.admin, vence: dia(-1) },
      { partidaId: lineas["SC-600"], responsableId: null },
    ]);
    assert.equal(r.estado, 201, JSON.stringify(r.cuerpo));
    const [a, b, c] = r.cuerpo.tareas;
    assert.equal(a.que, "ADMP-500 Gestión de desalojos");
    assert.equal(a.responsable.id, e.ids.jefatura); // el responsable del servicio
    assert.equal(a.vence, null);
    assert.equal(b.que, "ADMP-300 Coordinación");
    assert.equal(b.responsable.id, e.ids.admin);
    assert.equal(b.vence, dia(-1));
    assert.equal(c.responsable, null); // un null explícito es «sin responsable»
    assert.equal(a.hecha, false);
    // Cada tarea queda amarrada a su línea y a su servicio, y la deja anotada quien la creó.
    const guardada = await db.tarea.findFirstOrThrow({ where: { partidaId: lineas["ADMP-500"] } });
    assert.deepEqual([guardada.servicioEnCursoId, guardada.creadaPorId, guardada.esRevision], [servicioId, e.ids.equipo, false]);
  });

  test("GET orden trae la tarea abierta de cada línea (y null en las que no tienen)", async () => {
    const r = await e.pedir("equipo", "GET", `/v1/servicios/${servicioId}/orden`);
    const porCodigo = Object.fromEntries(r.cuerpo.orden.lineas.map((l: { codigo: string }) => [l.codigo, l]));
    assert.deepEqual(porCodigo["ADMP-300"].tarea, {
      id: porCodigo["ADMP-300"].tarea.id,
      que: "ADMP-300 Coordinación",
      responsable: { id: e.ids.admin, nombre: porCodigo["ADMP-300"].tarea.responsable.nombre },
      vence: dia(-1),
    });
    assert.equal(porCodigo["ADMP-500"].tarea.responsable.id, e.ids.jefatura);
    assert.equal(porCodigo["SC-600"].tarea.responsable, null);
    assert.equal(porCodigo["ADMP-100"].tarea, null);
  });

  test("el dueño no ve las tareas de las líneas", async () => {
    for (const quien of ["clienteA", "llaveA"] as const) {
      const r = await e.pedir(quien, "GET", `/v1/servicios/${servicioId}/orden`);
      assert.equal(r.estado, 200, quien);
      assert.equal(r.cuerpo.vista, "dueno");
      assert.ok(!JSON.stringify(r.cuerpo).includes("tarea"), quien);
      assert.ok(!JSON.stringify(r.cuerpo).includes(e.ids.admin), quien);
      assert.deepEqual(clavesInternas(r.cuerpo), [], quien);
    }
  });

  test("una línea con tarea abierta responde 409 y dice cuál; el lote es todo o nada", async () => {
    const antes = await db.tarea.count({ where: { servicioEnCursoId: servicioId } });
    const r = await lote(servicioId, [{ partidaId: lineas["ADMP-100"] }, { partidaId: lineas["ADMP-500"] }]);
    assert.equal(r.estado, 409, JSON.stringify(r.cuerpo));
    assert.match(r.cuerpo.error.mensaje, /ADMP-500 Gestión de desalojos.*ya tiene una tarea abierta \(de jefatura/);
    assert.equal(await db.tarea.count({ where: { servicioEnCursoId: servicioId } }), antes);
    assert.equal(await abiertas(lineas["ADMP-100"]), 0); // la que sí estaba libre tampoco se creó
  });

  test("dos lotes a la vez con la misma línea: uno pasa, el otro da 409, y la línea no se duplica", async () => {
    const [x, y] = await Promise.all([lote(servicioId, [{ partidaId: lineas["ADMP-100"] }]), lote(servicioId, [{ partidaId: lineas["ADMP-100"] }])]);
    assert.deepEqual([x.estado, y.estado].sort(), [201, 409], JSON.stringify([x.cuerpo, y.cuerpo]));
    assert.equal(await abiertas(lineas["ADMP-100"]), 1);
    // El espacio de las líneas se normaliza: «Revisión   de   contratos» queda con un solo espacio.
    const creada = await db.tarea.findFirstOrThrow({ where: { partidaId: lineas["ADMP-100"] } });
    assert.equal(creada.que, "ADMP-100 Revisión de contratos");
  });

  test("al hacer la tarea, la línea se puede ofrecer de nuevo", async () => {
    const tarea = await db.tarea.findFirstOrThrow({ where: { partidaId: lineas["SC-600"], hechaEl: null } });
    assert.equal((await e.pedir("equipo", "PATCH", `/v1/tareas/${tarea.id}`, { hecha: true })).estado, 200);
    const r = await lote(servicioId, [{ partidaId: lineas["SC-600"] }]);
    assert.equal(r.estado, 201, JSON.stringify(r.cuerpo));
    assert.equal(await abiertas(lineas["SC-600"]), 1);
  });

  test("deshacer una tarea cuya línea ya tiene otra abierta responde 409 y dice cuál; sin la otra, sí se reabre", async () => {
    // SC-600: la primera tarea quedó hecha en la prueba anterior y la segunda (abierta) la creó el lote.
    const hecha = await db.tarea.findFirstOrThrow({ where: { partidaId: lineas["SC-600"], hechaEl: { not: null } } });
    const abierta = await db.tarea.findFirstOrThrow({ where: { partidaId: lineas["SC-600"], hechaEl: null } });
    const r = await e.pedir("equipo", "PATCH", `/v1/tareas/${hecha.id}`, { hecha: false });
    assert.equal(r.estado, 409, JSON.stringify(r.cuerpo));
    assert.match(r.cuerpo.error.mensaje, /Esta línea del presupuesto ya tiene otra tarea abierta: «SC-600 .*» \(de jefatura[^)]*\)\. Márcala hecha o bórrala antes de reabrir esta\./);
    assert.equal(await abiertas(lineas["SC-600"]), 1);
    assert.notEqual((await db.tarea.findUniqueOrThrow({ where: { id: hecha.id } })).hechaEl, null);
    // Cerrada la otra, la primera se puede reabrir.
    assert.equal((await e.pedir("equipo", "PATCH", `/v1/tareas/${abierta.id}`, { hecha: true })).estado, 200);
    const ok = await e.pedir("equipo", "PATCH", `/v1/tareas/${hecha.id}`, { hecha: false });
    assert.equal(ok.estado, 200, JSON.stringify(ok.cuerpo));
    assert.equal(ok.cuerpo.hecha, false);
    assert.equal(await abiertas(lineas["SC-600"]), 1);
  });

  test("si el responsable del servicio ya no está activo, la tarea queda sin responsable (sin error)", async () => {
    await db.usuario.update({ where: { id: e.ids.jefatura }, data: { activo: false } });
    try {
      const r = await lote(salidaId, [{ partidaId: await partidaDe(salidaId, "ADMP-410") }]);
      assert.equal(r.estado, 201, JSON.stringify(r.cuerpo));
      assert.equal(r.cuerpo.tareas[0].responsable, null);
    } finally {
      await db.usuario.update({ where: { id: e.ids.jefatura }, data: { activo: true } });
    }
  });

  test("una orden cancelada en Odoo responde 409 y no crea tareas", async () => {
    const partidaId = await partidaDe(anuladaId, "ADMP-420");
    await db.ordenDueno.update({ where: { servicioEnCursoId: anuladaId }, data: { estado: "CANCELADA" } });
    const r = await lote(anuladaId, [{ partidaId }]);
    assert.equal(r.estado, 409, JSON.stringify(r.cuerpo));
    assert.match(r.cuerpo.error.mensaje, /La orden está cancelada en Odoo: sus líneas ya no son trabajo por hacer\./);
    assert.equal(await abiertas(partidaId), 0);
  });

  test("una obra responde 409: sus partidas se trabajan con avance y recepción", async () => {
    const r = await lote(obraId, [{ partidaId: await partidaDe(obraId, "RR-102") }]);
    assert.equal(r.estado, 409);
    assert.match(JSON.stringify(r.cuerpo), /obra/);
    assert.equal(await db.tarea.count({ where: { servicioEnCursoId: obraId } }), 0);
  });

  test("un servicio cerrado responde 409", async () => {
    const r = await lote(cerradoId, [{ partidaId: await partidaDe(cerradoId, "ADMP-700") }]);
    assert.equal(r.estado, 409);
  });

  test("una línea que Odoo ya no trae no se vuelve tarea (400)", async () => {
    const quitada = await partidaDe(otroId, "ADMP-900");
    await db.partida.update({ where: { id: quitada }, data: { quitadaEnOdoo: true } });
    const r = await lote(otroId, [{ partidaId: quitada }]);
    assert.equal(r.estado, 400, JSON.stringify(r.cuerpo));
    assert.match(JSON.stringify(r.cuerpo), /Odoo/);
    assert.equal(await abiertas(quitada), 0);
  });

  test("una línea de otro servicio, o que no existe, responde 404", async () => {
    const ajena = await partidaDe(otroId, "ADMP-900");
    for (const partidaId of [ajena, "no_existe"]) {
      const r = await lote(servicioId, [{ partidaId }]);
      assert.equal(r.estado, 404, partidaId);
    }
    assert.equal(await abiertas(ajena), 0);
    assert.equal((await lote("no_existe", [{ partidaId: ajena }])).estado, 404);
  });

  test("lotes mal armados: vacío, de más de 50, línea repetida y responsable que no es del equipo (400, sin crear nada)", async () => {
    assert.equal((await lote(servicioId, [])).estado, 400);
    assert.equal((await lote(servicioId, Array.from({ length: 51 }, (_, i) => ({ partidaId: `p${i}` })))).estado, 400);
    const repetida = await lote(servicioId, [{ partidaId: lineas["ADMP-300"] }, { partidaId: lineas["ADMP-300"] }]);
    assert.equal(repetida.estado, 400);
    // Un dueño no es del equipo: no puede quedar de responsable.
    const libre = await db.partida.update({ where: { id: await partidaDe(otroId, "ADMP-900") }, data: { quitadaEnOdoo: false } });
    const r = await lote(otroId, [{ partidaId: libre.id, responsableId: e.ids.usuarioA }]);
    assert.equal(r.estado, 400, JSON.stringify(r.cuerpo));
    assert.equal(await abiertas(libre.id), 0);
  });

  test("solo el equipo: el dueño y la llave dan 403, y sin sesión 401", async () => {
    const libre = await partidaDe(otroId, "ADMP-900");
    for (const quien of ["clienteA", "llaveA"] as const) {
      assert.equal((await lote(otroId, [{ partidaId: libre }], quien)).estado, 403, quien);
    }
    assert.equal((await lote(otroId, [{ partidaId: libre }], "anonimo")).estado, 401);
    assert.equal(await abiertas(libre), 0);
  });
});
