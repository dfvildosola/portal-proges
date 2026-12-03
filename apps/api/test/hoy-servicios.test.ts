// Pruebas de «De mis servicios» en Hoy (GET /v1/tareas?vista=hoy → deMisServicios): las tareas de
// otros (o de nadie) en los servicios que llevo, con las atrasadas primero.
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { db, ORG_PROGES } from "@proges/db";
import { crearEscenario, type Escenario } from "./ayuda";
import { hoyChile, sumarDias } from "../src/util/fechas";

const dia = (n: number) => sumarDias(hoyChile(), n);
const unico = Math.floor(Math.random() * 900_000) + 100_000;

let e: Escenario;
let catalogoId: string;
let propiedadId: string;
let mio: string; // lo llevo yo (equipo)
let delOtro: string; // lo lleva la jefatura
let cerrado: string; // lo llevo yo, pero ya terminó
let sinResponsable: string; // no lo lleva nadie

const nuevoServicio = (extra: object) =>
  db.servicioEnCurso
    .create({ data: { organizationId: e.ids.clienteA, propertyId: propiedadId, servicioId: catalogoId, tipo: "ADMINISTRACION", ...extra } })
    .then((s) => s.id);
const tarea = (servicioEnCursoId: string, que: string, extra: { responsableId?: string | null; vence?: Date | null; esRevision?: boolean; hechaEl?: Date } = {}) =>
  db.tarea.create({
    data: { organizationId: e.ids.clienteA, servicioEnCursoId, que, creadaPorId: e.ids.admin, ...extra },
  });

before(async () => {
  e = await crearEscenario();
  catalogoId = (
    await db.servicio.create({ data: { organizationId: ORG_PROGES, codigo: `PRUEBA-HOY-${unico}`, familia: "AD", nombre: `Prueba hoy ${unico}` } })
  ).id;
  propiedadId = (
    await db.property.create({
      data: { organizationId: e.ids.clienteA, tipo: "DEPARTAMENTO", direccion: `Hoy 1 (${unico})`, comuna: "Santiago", region: "Metropolitana" },
    })
  ).id;
  mio = await nuevoServicio({ responsableId: e.ids.equipo });
  delOtro = await nuevoServicio({ responsableId: e.ids.jefatura });
  cerrado = await nuevoServicio({ responsableId: e.ids.equipo, estado: "TERMINADO" });
  sinResponsable = await nuevoServicio({});
});

after(async () => {
  await e.limpiar();
  await db.servicio.deleteMany({ where: { id: catalogoId } });
});

const hoy = async (quien: "equipo" | "jefatura" = "equipo") => {
  const r = await e.pedir(quien, "GET", "/v1/tareas?vista=hoy");
  assert.equal(r.estado, 200, JSON.stringify(r.cuerpo));
  return r.cuerpo;
};
const textos = (lista: { que: string }[]) => lista.map((t) => t.que);

describe("«De mis servicios» en Hoy", () => {
  test("sin tareas ajenas, la lista viene vacía", async () => {
    assert.deepEqual((await hoy()).deMisServicios, []);
  });

  test("veo las tareas de otros y de nadie en mis servicios, con su responsable; las atrasadas primero y las sin fecha al final", async () => {
    await tarea(mio, "sin fecha", { responsableId: e.ids.admin });
    await tarea(mio, "de la semana", { responsableId: e.ids.jefatura, vence: dia(5) });
    await tarea(mio, "atrasada de nadie", { vence: dia(-2) });
    await tarea(mio, "muy atrasada", { responsableId: e.ids.admin, vence: dia(-9) });

    const r = await hoy();
    assert.deepEqual(textos(r.deMisServicios), ["muy atrasada", "atrasada de nadie", "de la semana", "sin fecha"]);
    const [muy, nadie] = r.deMisServicios;
    assert.equal(muy.responsable.id, e.ids.admin);
    assert.equal(nadie.responsable, null);
    assert.equal(muy.servicio.id, mio);
    assert.ok(muy.propiedad.direccion.startsWith("Hoy 1"));
    assert.equal(muy.cliente.id, e.ids.clienteA);
  });

  test("mis propias tareas van arriba en Hoy y no se repiten en «De mis servicios»", async () => {
    await tarea(mio, "mía en mi servicio", { responsableId: e.ids.equipo, vence: dia(-1) });
    const r = await hoy();
    assert.ok(textos(r.atrasadas).includes("mía en mi servicio"));
    assert.ok(!textos(r.deMisServicios).includes("mía en mi servicio"));
  });

  test("no entran las de servicios ajenos, las de servicios cerrados, las hechas ni «Revisar y repartir»", async () => {
    await tarea(delOtro, "en servicio ajeno", { responsableId: e.ids.admin, vence: dia(-3) });
    await tarea(sinResponsable, "en servicio sin responsable", { vence: dia(-3) });
    await tarea(cerrado, "en servicio cerrado", { responsableId: e.ids.admin, vence: dia(-3) });
    await tarea(mio, "ya hecha", { responsableId: e.ids.admin, hechaEl: new Date() });
    await tarea(mio, "Revisar y repartir", { esRevision: true, vence: dia(-3) });

    const r = await hoy();
    for (const que of ["en servicio ajeno", "en servicio sin responsable", "en servicio cerrado", "ya hecha", "Revisar y repartir"]) {
      assert.ok(!textos(r.deMisServicios).includes(que), que);
    }
    assert.equal(r.deMisServicios.length, 4);
  });

  test("cada quien ve lo suyo: la jefatura ve las tareas de otros en el servicio que lleva, y yo no las suyas", async () => {
    const r = await hoy("jefatura");
    // En el servicio de la jefatura, la tarea es de admin (otra persona): sí; las de «mio», no.
    assert.deepEqual(textos(r.deMisServicios), ["en servicio ajeno"]);
    // La tarea que la jefatura tiene en el servicio de otro es suya, no «de mis servicios».
    assert.ok(!textos(r.deMisServicios).includes("de la semana"));
  });

  test("la carga del equipo y la semana no cambian: siguen contando las tareas abiertas de todos", async () => {
    const carga = await e.pedir("equipo", "GET", "/v1/tareas?vista=equipo");
    assert.equal(carga.estado, 200);
    const admin = carga.cuerpo.personas.find((p: { persona: { id: string } }) => p.persona.id === e.ids.admin);
    // admin: «sin fecha», «muy atrasada» e «en servicio ajeno» (la hecha no cuenta).
    assert.equal(admin.abiertas, 3);
  });

  test("el dueño y la llave no ven Hoy (403)", async () => {
    for (const quien of ["clienteA", "llaveA"] as const) {
      assert.equal((await e.pedir(quien, "GET", "/v1/tareas?vista=hoy")).estado, 403, quien);
    }
  });
});
