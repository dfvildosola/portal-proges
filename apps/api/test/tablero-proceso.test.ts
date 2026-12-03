// El tablero del proceso por HTTP (GET /v1/servicios?vista=tablero): las seis columnas que se
// calculan solas, el pedido dentro de la tarjeta de «Entró», el responsable de la próxima tarea,
// que elegir responsable confirma, y que un dueño o una llave no ven nada de esto.
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { db, ORG_PROGES } from "@proges/db";
import { crearEscenario, clavesInternas, type Escenario } from "./ayuda";
import { hoyChile, sumarDias } from "../src/util/fechas";

const dia = (n: number) => sumarDias(hoyChile(), n).toISOString().slice(0, 10);
const COLUMNAS = ["entro", "sinResponsable", "sinProximaTarea", "enMarcha", "esperando", "paraCerrar"] as const;
type Item = { id: string; pedido: { id: string } | null; proximaTarea: { que: string; atrasada: boolean; responsable: { id: string; nombre: string } | null } | null; porConfirmar: boolean; tareasPendientes: number };

let e: Escenario;
let catalogoId: string;
let propiedad: string;

before(async () => {
  e = await crearEscenario();
  const sufijo = e.ids.clienteA.slice(-14);
  catalogoId = (
    await db.servicio.create({
      data: { organizationId: ORG_PROGES, codigo: `ET-P${sufijo}`, familia: "ET", nombre: `Evaluación de prueba ${sufijo}` },
    })
  ).id;
  propiedad = (
    await db.property.create({
      data: { organizationId: e.ids.clienteA, tipo: "CASA", direccion: `Calle P ${sufijo}`, comuna: "Ñuñoa", region: "RM" },
    })
  ).id;
});

after(async () => {
  await e.limpiar();
  await db.servicio.deleteMany({ where: { id: catalogoId } });
});

const nuevoServicio = (extra: object = {}) =>
  db.servicioEnCurso.create({
    data: { organizationId: e.ids.clienteA, propertyId: propiedad, servicioId: catalogoId, tipo: "EVALUACION", ...extra },
  });
const nuevaTarea = (servicioEnCursoId: string, extra: object = {}) =>
  db.tarea.create({ data: { organizationId: e.ids.clienteA, servicioEnCursoId, que: "Hacer algo", creadaPorId: e.ids.equipo, ...extra } });

// El tablero de este cliente, con las columnas y dónde cayó cada servicio.
async function tablero() {
  const r = await e.pedir("equipo", "GET", `/v1/servicios?vista=tablero&cliente=${e.ids.clienteA}`);
  assert.equal(r.estado, 200, JSON.stringify(r.cuerpo));
  const cuerpo = r.cuerpo as Record<(typeof COLUMNAS)[number], Item[]> & { vista: string };
  const columnaDe = (id: string) => {
    const donde = COLUMNAS.filter((c) => cuerpo[c].some((i) => i.id === id));
    assert.ok(donde.length <= 1, `${id} salió en más de una columna: ${donde.join(", ")}`);
    return donde[0] ?? null;
  };
  const item = (id: string) => COLUMNAS.flatMap((c) => cuerpo[c]).find((i) => i.id === id);
  return { cuerpo, columnaDe, item };
}

describe("el tablero del proceso", () => {
  test("seis columnas, cada servicio abierto en una sola, y ya no están las cuatro de antes", async () => {
    const equipo = e.ids.equipo;
    const sinResponsable = await nuevoServicio();
    const porConfirmar = await nuevoServicio({ responsableId: equipo, porConfirmar: true });
    const sinTareas = await nuevoServicio({ responsableId: equipo });
    const enMarcha = await nuevoServicio({ responsableId: equipo });
    await nuevaTarea(enMarcha.id);
    const esperando = await nuevoServicio({ responsableId: equipo, esperandoA: "NOTARIA", esperandoDesde: hoyChile() });
    await nuevaTarea(esperando.id); // espera aunque tenga tareas pendientes
    const paraCerrar = await nuevoServicio({ responsableId: equipo });
    await nuevaTarea(paraCerrar.id, { hechaEl: new Date(), hechaPorId: equipo });
    // Aceptado hace un rato: solo tiene su tarea «Revisar y repartir», ya hecha. No es «Para cerrar».
    const soloRevision = await nuevoServicio({ responsableId: equipo });
    await nuevaTarea(soloRevision.id, { esRevision: true, hechaEl: new Date(), hechaPorId: equipo });
    const pedido = await e.pedir("clienteA", "POST", "/v1/pedidos", {
      tipo: "EVALUACION",
      descripcion: "Necesito evaluar mi casa de Ñuñoa",
      propiedadId: propiedad,
    });
    assert.equal(pedido.estado, 201, JSON.stringify(pedido.cuerpo));

    const t = await tablero();
    assert.equal(t.cuerpo.vista, "tablero");
    assert.deepEqual(Object.keys(t.cuerpo).sort(), ["vista", ...COLUMNAS].sort());
    assert.equal(t.columnaDe(pedido.cuerpo.servicioId), "entro");
    assert.equal(t.columnaDe(sinResponsable.id), "sinResponsable");
    assert.equal(t.columnaDe(porConfirmar.id), "sinResponsable");
    assert.equal(t.columnaDe(sinTareas.id), "sinProximaTarea");
    assert.equal(t.columnaDe(enMarcha.id), "enMarcha");
    assert.equal(t.columnaDe(esperando.id), "esperando");
    assert.equal(t.columnaDe(paraCerrar.id), "paraCerrar");
    assert.equal(t.columnaDe(soloRevision.id), "sinProximaTarea", "la tarea de revisión no cuenta como hecha");
    // Cada servicio abierto del cliente está en el tablero.
    const abiertos = await db.servicioEnCurso.findMany({ where: { organizationId: e.ids.clienteA, estado: "ABIERTO" }, select: { id: true } });
    for (const { id } of abiertos) assert.ok(t.columnaDe(id), `${id} no salió en ninguna columna`);
  });

  test("la tarjeta de «Entró» trae el pedido; las demás, null; aceptarlo lo manda a «Sin próxima tarea»", async () => {
    const r = await e.pedir("clienteA", "POST", "/v1/pedidos", {
      tipo: "EVALUACION",
      descripcion: "Pedido para aceptar desde la tarjeta",
      propiedadId: propiedad,
    });
    assert.equal(r.estado, 201, JSON.stringify(r.cuerpo));
    const normal = await nuevoServicio({ responsableId: e.ids.equipo });

    let t = await tablero();
    const tarjeta = t.item(r.cuerpo.servicioId);
    assert.equal(t.columnaDe(r.cuerpo.servicioId), "entro");
    assert.equal(tarjeta?.pedido?.id, r.cuerpo.pedidoId);
    // El mismo pedido que la bandeja de GET /v1/pedidos: lo que la web necesita para aceptarlo o rechazarlo.
    const bandeja = await e.pedir("equipo", "GET", `/v1/pedidos?cliente=${e.ids.clienteA}`);
    const enBandeja = bandeja.cuerpo.items.find((p: { id: string }) => p.id === r.cuerpo.pedidoId);
    assert.deepEqual(tarjeta?.pedido, enBandeja);
    assert.equal(enBandeja.pedidoPor.id, e.ids.usuarioA);
    assert.equal(t.item(normal.id)?.pedido, null);
    // Un pedido por revisar solo tiene su tarea de revisión: no hay «próxima tarea» ni pendientes.
    assert.equal(tarjeta?.proximaTarea, null);
    assert.equal(tarjeta?.tareasPendientes, 0);

    const aceptado = await e.pedir("equipo", "POST", `/v1/pedidos/${r.cuerpo.pedidoId}/aceptar`, {
      servicioId: catalogoId,
      responsableId: e.ids.equipo,
    });
    assert.equal(aceptado.estado, 200, JSON.stringify(aceptado.cuerpo));
    t = await tablero();
    assert.equal(t.columnaDe(r.cuerpo.servicioId), "sinProximaTarea");
    assert.equal(t.item(r.cuerpo.servicioId)?.pedido, null);
  });

  test("rechazar un pedido desde su tarjeta lo saca del tablero", async () => {
    const r = await e.pedir("clienteA", "POST", "/v1/pedidos", {
      tipo: "EVALUACION",
      descripcion: "Pedido para rechazar desde la tarjeta",
      propiedadId: propiedad,
    });
    assert.equal((await tablero()).columnaDe(r.cuerpo.servicioId), "entro");
    const ok = await e.pedir("equipo", "POST", `/v1/pedidos/${r.cuerpo.pedidoId}/rechazar`, { motivo: "Fuera de zona" });
    assert.equal(ok.estado, 200, JSON.stringify(ok.cuerpo));
    assert.equal((await tablero()).columnaDe(r.cuerpo.servicioId), null);
  });

  test("la próxima tarea trae quién la hace; las atrasadas de «En marcha» van primero", async () => {
    const otra = await nuevoServicio({ responsableId: e.ids.equipo });
    const atrasado = await nuevoServicio({ responsableId: e.ids.equipo });
    const sinFecha = await nuevoServicio({ responsableId: e.ids.equipo });
    const hecha = await e.pedir("equipo", "POST", `/v1/servicios/${atrasado.id}/tareas`, {
      que: "Se pasó",
      responsableId: e.ids.jefatura,
      vence: dia(-2),
    });
    assert.equal(hecha.estado, 201, JSON.stringify(hecha.cuerpo));
    const futura = await e.pedir("equipo", "POST", `/v1/servicios/${otra.id}/tareas`, { que: "Mañana", responsableId: e.ids.equipo, vence: dia(1) });
    assert.equal(futura.estado, 201, JSON.stringify(futura.cuerpo));
    await e.pedir("equipo", "POST", `/v1/servicios/${sinFecha.id}/tareas`, { que: "Sin fecha" });

    const t = await tablero();
    const a = t.item(atrasado.id);
    assert.equal(t.columnaDe(atrasado.id), "enMarcha");
    assert.equal(a?.proximaTarea?.que, "Se pasó");
    assert.equal(a?.proximaTarea?.atrasada, true);
    assert.equal(a?.proximaTarea?.responsable?.id, e.ids.jefatura);
    assert.equal(t.item(otra.id)?.proximaTarea?.responsable?.id, e.ids.equipo);
    assert.equal(t.item(sinFecha.id)?.proximaTarea?.responsable, null);
    const orden = t.cuerpo.enMarcha.map((i) => i.id);
    assert.ok(orden.indexOf(atrasado.id) < orden.indexOf(otra.id), "la atrasada, antes que la de mañana");
    assert.ok(orden.indexOf(otra.id) < orden.indexOf(sinFecha.id), "la sin fecha, al final");
  });
});

describe("elegir responsable también confirma", () => {
  test("PATCH con responsableId confirma un servicio «por confirmar» en la misma escritura", async () => {
    const s = await nuevoServicio({ porConfirmar: true });
    // El dueño no lo ve mientras está por confirmar.
    assert.equal((await e.pedir("clienteA", "GET", `/v1/servicios/${s.id}`)).estado, 404);
    assert.equal((await tablero()).columnaDe(s.id), "sinResponsable");

    // Dejarlo sin responsable (null) no lo confirma.
    const sin = await e.pedir("equipo", "PATCH", `/v1/servicios/${s.id}`, { responsableId: null });
    assert.equal(sin.estado, 200, JSON.stringify(sin.cuerpo));
    assert.equal(sin.cuerpo.porConfirmar, true);

    const r = await e.pedir("equipo", "PATCH", `/v1/servicios/${s.id}`, { responsableId: e.ids.equipo });
    assert.equal(r.estado, 200, JSON.stringify(r.cuerpo));
    assert.equal(r.cuerpo.porConfirmar, false);
    assert.equal(r.cuerpo.responsable.id, e.ids.equipo);
    assert.equal(r.cuerpo.nuevo, false);
    assert.equal((await db.servicioEnCurso.findUniqueOrThrow({ where: { id: s.id } })).porConfirmar, false);
    assert.equal((await tablero()).columnaDe(s.id), "sinProximaTarea");
    // Ahora el dueño sí lo ve.
    assert.equal((await e.pedir("clienteA", "GET", `/v1/servicios/${s.id}`)).estado, 200);
  });

  test("cambiar solo «esperando a» no confirma", async () => {
    const s = await nuevoServicio({ porConfirmar: true });
    const r = await e.pedir("equipo", "PATCH", `/v1/servicios/${s.id}`, { esperandoA: "BANCO" });
    assert.equal(r.estado, 200, JSON.stringify(r.cuerpo));
    assert.equal(r.cuerpo.porConfirmar, true);
  });
});

describe("el tablero es solo del equipo", () => {
  test("un dueño y una llave reciben 403, también con filtros", async () => {
    for (const quien of ["clienteA", "clienteB", "llaveA"] as const) {
      assert.equal((await e.pedir(quien, "GET", "/v1/servicios?vista=tablero")).estado, 403, quien);
      assert.equal((await e.pedir(quien, "GET", `/v1/servicios?vista=tablero&cliente=${e.ids.clienteA}`)).estado, 403, quien);
    }
    assert.equal((await e.pedir("anonimo", "GET", "/v1/servicios?vista=tablero")).estado, 401);
  });

  test("la lista que ve el dueño no trae pedido, responsable ni tareas de ninguna tarjeta", async () => {
    const s = await nuevoServicio({ responsableId: e.ids.equipo });
    await nuevaTarea(s.id, { responsableId: e.ids.equipo, vence: new Date(`${dia(-1)}T00:00:00.000Z`) });
    const r = await e.pedir("clienteA", "GET", "/v1/servicios?vista=lista");
    assert.equal(r.estado, 200, JSON.stringify(r.cuerpo));
    const llaves = clavesInternas(r.cuerpo);
    assert.deepEqual(llaves, [], "nada interno sale hacia el dueño");
    const texto = JSON.stringify(r.cuerpo);
    for (const prohibida of ["proximaTarea", "pedidoPor", "responsable", "tareasPendientes", "porRevisar", "porConfirmar"]) {
      assert.ok(!texto.includes(`"${prohibida}"`), prohibida);
    }
    const llave = await e.pedir("llaveA", "GET", "/v1/servicios?vista=lista");
    assert.equal(llave.estado, 200, JSON.stringify(llave.cuerpo));
    assert.ok(!JSON.stringify(llave.cuerpo).includes('"proximaTarea"'));
  });
});
