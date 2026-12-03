// Pruebas del tablero de servicios y del Inicio: a qué columna va cada servicio, las cifras de
// arriba y la próxima tarea de cada tarjeta. Son funciones puras: sin base y con «hoy» fijo.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { ServicioTableroItem } from "@proges/contrato";
import { cifrasDelInicio } from "../src/dominio/trabajo/inicio";
import { itemDelTablero } from "../src/dominio/trabajo/recorte";
import type { FilaDeServicio, TareaDelTableroDeBase } from "../src/dominio/trabajo/selecciones";
import {
  agruparTablero,
  conEspera,
  esNuevo,
  grupoDelTablero,
  nuevos,
  type FilaDeTablero,
  type GrupoDelTablero,
} from "../src/dominio/trabajo/tablero";
import { proximaTarea } from "../src/dominio/trabajo/tareas";

describe("tablero e inicio", () => {
  const HOY = new Date(Date.UTC(2026, 10, 19)); // 2026-11-19
  const d = (n: number) => new Date(Date.UTC(2026, 10, 19 + n));

  test("tablero: cada combinación cae en una sola columna, y la columna es la esperada", () => {
    // Todas las combinaciones de lo que decide la columna. Las tareas hechas son total - pendientes.
    const si = [true, false];
    const tareas = [
      { tareasPendientes: 0, tareasTotal: 0 }, // nunca tuvo tareas
      { tareasPendientes: 0, tareasTotal: 3 }, // todas hechas
      { tareasPendientes: 2, tareasTotal: 3 }, // algunas pendientes
    ];
    let combinaciones = 0;
    for (const porRevisar of si)
      for (const porConfirmar of si)
        for (const sinResponsable of si)
          for (const esperando of si)
            for (const t of tareas) {
              combinaciones += 1;
              const quien = JSON.stringify({ porRevisar, porConfirmar, sinResponsable, esperando, ...t });
              let esperada: GrupoDelTablero;
              if (porRevisar) esperada = "entro";
              else if (porConfirmar || sinResponsable) esperada = "sinResponsable";
              else if (esperando) esperada = "esperando";
              else if (t.tareasPendientes > 0) esperada = "enMarcha";
              else esperada = t.tareasTotal > 0 ? "paraCerrar" : "sinProximaTarea";
              assert.equal(grupoDelTablero({ porRevisar, porConfirmar, sinResponsable, esperando, ...t }), esperada, quien);
            }
    assert.equal(combinaciones, 48);
  });

  test("tablero: los casos de cada columna, dichos con palabras", () => {
    const listo = { porRevisar: false, porConfirmar: false, sinResponsable: false, esperando: false };
    // Un pedido sin aceptar es «Entró», aunque no tenga responsable ni tareas.
    assert.equal(grupoDelTablero({ ...listo, porRevisar: true, sinResponsable: true, tareasPendientes: 0, tareasTotal: 0 }), "entro");
    // Sin responsable o por confirmar: «Sin responsable», aunque espere o tenga tareas.
    assert.equal(grupoDelTablero({ ...listo, sinResponsable: true, esperando: true, tareasPendientes: 1, tareasTotal: 1 }), "sinResponsable");
    assert.equal(grupoDelTablero({ ...listo, porConfirmar: true, tareasPendientes: 0, tareasTotal: 4 }), "sinResponsable");
    // Esperando a otro gana aunque tenga tareas pendientes, o ninguna.
    assert.equal(grupoDelTablero({ ...listo, esperando: true, tareasPendientes: 3, tareasTotal: 3 }), "esperando");
    assert.equal(grupoDelTablero({ ...listo, esperando: true, tareasPendientes: 0, tareasTotal: 0 }), "esperando");
    // Con tareas pendientes: en marcha. Con todas hechas: para cerrar. Sin ninguna: sin próxima tarea.
    assert.equal(grupoDelTablero({ ...listo, tareasPendientes: 1, tareasTotal: 4 }), "enMarcha");
    assert.equal(grupoDelTablero({ ...listo, tareasPendientes: 0, tareasTotal: 4 }), "paraCerrar");
    assert.equal(grupoDelTablero({ ...listo, tareasPendientes: 0, tareasTotal: 0 }), "sinProximaTarea");
  });

  test("tablero: «esNuevo» sigue siendo por revisar, por confirmar o sin responsable (Entró + Sin responsable)", () => {
    const listo = { porRevisar: false, porConfirmar: false, sinResponsable: false };
    assert.equal(esNuevo(listo), false);
    for (const campo of ["porRevisar", "porConfirmar", "sinResponsable"] as const) assert.equal(esNuevo({ ...listo, [campo]: true }), true, campo);
    // Es exactamente lo que cae en las dos primeras columnas.
    for (const porRevisar of [true, false])
      for (const porConfirmar of [true, false])
        for (const sinResponsable of [true, false]) {
          const s = { porRevisar, porConfirmar, sinResponsable };
          const grupo = grupoDelTablero({ ...s, esperando: false, tareasPendientes: 1, tareasTotal: 1 });
          assert.equal(esNuevo(s), grupo === "entro" || grupo === "sinResponsable", JSON.stringify(s));
        }
  });

  // Una fila del tablero de prueba; cada prueba cambia lo que le importa.
  const fila = (id: string, cambios: Partial<ServicioTableroItem> = {}, tareasTotal = 0): FilaDeTablero => ({
    tareasTotal,
    item: {
      id,
      tipo: "VENTA",
      nombre: "x",
      propiedad: { id: "p", direccion: "d", comuna: "c" },
      cliente: { id: "c", nombre: "n" },
      responsable: { id: "r", nombre: "Ana Pérez" },
      esperando: null,
      porRevisar: false,
      porConfirmar: false,
      tareasPendientes: 0,
      proximaTarea: null,
      pedido: null,
      numeroOrden: null,
      abiertoEl: "2026-11-01",
      ...cambios,
    },
  });
  const proxima = (vence: string | null) => ({ que: "algo", vence, atrasada: vence !== null && vence < "2026-11-19", responsable: null });

  test("tablero: agruparTablero manda cada fila a su columna y ninguna se pierde ni se repite", () => {
    const filas = [
      fila("revisar", { porRevisar: true, responsable: null }),
      fila("confirmar", { porConfirmar: true }),
      fila("sin-dueno", { responsable: null, tareasPendientes: 2 }, 2),
      fila("sin-tarea"),
      fila("marcha", { tareasPendientes: 1 }, 1),
      fila("espera", { esperando: { a: "NOTARIA", detalle: null, desde: "2026-11-01", dias: 3 } }),
      fila("cerrar", {}, 2),
    ];
    const g = agruparTablero(filas);
    assert.deepEqual(g.entro.map((i) => i.id), ["revisar"]);
    assert.deepEqual(g.sinResponsable.map((i) => i.id).sort(), ["confirmar", "sin-dueno"]);
    assert.deepEqual(g.sinProximaTarea.map((i) => i.id), ["sin-tarea"]);
    assert.deepEqual(g.enMarcha.map((i) => i.id), ["marcha"]);
    assert.deepEqual(g.esperando.map((i) => i.id), ["espera"]);
    assert.deepEqual(g.paraCerrar.map((i) => i.id), ["cerrar"]);
    const todos = Object.values(g).flat().map((i) => i.id).sort();
    assert.deepEqual(todos, filas.map((f) => f.item.id).sort());
  });

  test("tablero: orden dentro de cada columna", () => {
    const antiguoPrimero = (columna: "entro" | "sinResponsable" | "sinProximaTarea" | "paraCerrar", base: Partial<ServicioTableroItem>, total = 0) => {
      const g = agruparTablero([
        fila("nuevo", { ...base, abiertoEl: "2026-11-15" }, total),
        fila("viejo", { ...base, abiertoEl: "2026-10-01" }, total),
        fila("medio", { ...base, abiertoEl: "2026-11-02" }, total),
      ]);
      assert.deepEqual(g[columna].map((i) => i.id), ["viejo", "medio", "nuevo"], columna);
    };
    antiguoPrimero("entro", { porRevisar: true });
    antiguoPrimero("sinResponsable", { responsable: null });
    antiguoPrimero("sinProximaTarea", {});
    antiguoPrimero("paraCerrar", {}, 2);

    // En marcha: por el vencimiento de la próxima tarea, atrasadas primero y sin fecha al final.
    const marcha = (id: string, vence: string | null, abiertoEl = "2026-11-01") =>
      fila(id, { tareasPendientes: 1, proximaTarea: proxima(vence), abiertoEl }, 1);
    const g = agruparTablero([
      marcha("sin-fecha", null),
      marcha("en-una-semana", "2026-11-26"),
      marcha("atrasada", "2026-11-10"),
      marcha("manana", "2026-11-20"),
      marcha("sin-fecha-vieja", null, "2026-10-01"),
    ]);
    assert.deepEqual(g.enMarcha.map((i) => i.id), ["atrasada", "manana", "en-una-semana", "sin-fecha-vieja", "sin-fecha"]);

    // Esperando: los que llevan más días, primero; a igual espera, el más antiguo.
    const espera = (id: string, dias: number, abiertoEl = "2026-11-01") =>
      fila(id, { esperando: { a: "NOTARIA", detalle: null, desde: "2026-11-01", dias }, abiertoEl });
    const e = agruparTablero([espera("a", 2), espera("b", 12), espera("c", 5), espera("d", 5, "2026-10-01")]);
    assert.deepEqual(e.esperando.map((i) => i.id), ["b", "d", "c", "a"]);
  });

  test("tablero: la tarea «Revisar y repartir» no cuenta ni como pendiente ni como hecha", () => {
    const servicio = {
      id: "s1",
      organizationId: "o1",
      tipo: "VENTA",
      estado: "ABIERTO",
      porRevisar: false,
      porConfirmar: false,
      abiertoEl: d(-5),
      cerradoEl: null,
      esperandoA: null,
      esperandoDetalle: null,
      esperandoDesde: null,
      servicio: { nombre: "x" },
      property: { id: "p", direccion: "d", comuna: "c" },
      responsable: { id: "r", nombre: "Ana" },
    } satisfies FilaDeServicio;
    const t = (que: string, cambios: Partial<TareaDelTableroDeBase> = {}): TareaDelTableroDeBase => ({
      que,
      vence: null,
      hechaEl: null,
      createdAt: d(-4),
      esRevision: false,
      responsable: null,
      ...cambios,
    });
    const revisionHecha = t("Revisar y repartir: pedido", { esRevision: true, hechaEl: d(-1) });

    // Solo la tarea de revisión (hecha): el servicio no tiene tareas de verdad.
    const soloRevision = itemDelTablero(servicio, HOY, { id: "c", nombre: "n" }, [revisionHecha]);
    assert.equal(soloRevision.tareasPendientes, 0);
    assert.equal(soloRevision.proximaTarea, null);
    // Y una pendiente de revisión tampoco es «la próxima».
    const revisionAbierta = itemDelTablero(servicio, HOY, { id: "c", nombre: "n" }, [t("Revisar", { esRevision: true })]);
    assert.equal(revisionAbierta.tareasPendientes, 0);
    assert.equal(revisionAbierta.proximaTarea, null);

    // Con una tarea de verdad pendiente, la próxima es esa y trae su responsable.
    const ana = { id: "r", nombre: "Ana" };
    const conTarea = itemDelTablero(servicio, HOY, { id: "c", nombre: "n" }, [
      revisionHecha,
      t("Más tarde", { vence: d(5), responsable: { id: "x", nombre: "Otro" } }),
      t("Visitar", { vence: d(-2), responsable: ana }),
    ]);
    assert.equal(conTarea.tareasPendientes, 2);
    assert.deepEqual(conTarea.proximaTarea, { que: "Visitar", vence: "2026-11-17", atrasada: true, responsable: ana });
    // Una próxima sin responsable lo dice con null.
    const sinNadie = itemDelTablero(servicio, HOY, { id: "c", nombre: "n" }, [t("Suelta")]);
    assert.equal(sinNadie.proximaTarea?.responsable, null);
  });

  test("inicio: «nuevos» son Entró y Sin responsable, y «en curso» solo deja afuera los pedidos sin aceptar", () => {
    const g = agruparTablero([
      fila("revisar", { porRevisar: true, responsable: null }),
      fila("confirmar-1", { porConfirmar: true, responsable: null }),
      fila("confirmar-2", { porConfirmar: true, responsable: null }),
      fila("sin-dueno", { responsable: null }),
      fila("marcha", { tareasPendientes: 1 }, 1),
      fila("espera", { esperando: { a: "BANCO", detalle: null, desde: "2026-11-01", dias: 12 } }),
      fila("sin-tarea"),
      fila("cerrar", {}, 2),
    ]);
    const c = cifrasDelInicio(g, 4);
    assert.equal(c.nuevosSinRepartir, 4);
    assert.equal(c.serviciosEnCurso, 7, "todos menos el pedido todavía no aceptado");
    assert.equal(c.esperando, 1);
    assert.equal(c.esperandoMasDe10Dias, 1);
    assert.equal(c.tareasAtrasadas, 4);
    // Lo nuevo del Inicio son las dos columnas juntas, «Entró» primero.
    assert.equal(nuevos(g)[0]?.id, "revisar");
    assert.equal(nuevos(g).length, 4);
    // El caso real de Diego: 32 por confirmar y sin responsable ya no dicen «0 en curso».
    const todosNuevos = agruparTablero(Array.from({ length: 32 }, (_, i) => fila(`n${i}`, { porConfirmar: true, responsable: null })));
    assert.equal(cifrasDelInicio(todosNuevos, 0).nuevosSinRepartir, 32);
    assert.equal(cifrasDelInicio(todosNuevos, 0).serviciosEnCurso, 32);
  });

  test("inicio: lo que espera a alguien cuenta y sale en «Trabado» aunque siga en Sin responsable o Entró", () => {
    // Un servicio por confirmar (o sin responsable) al que ya se le puso «esperando a conservador»
    // va a «Sin responsable», pero su espera no se puede perder: la revisión del 2026-11-20 lo pilló.
    const espera = (dias: number) => ({ a: "CONSERVADOR" as const, detalle: null, desde: "2026-11-01", dias });
    const g = agruparTablero([
      fila("confirmado", { esperando: espera(12) }),
      fila("por-confirmar", { porConfirmar: true, esperando: espera(15) }),
      fila("sin-dueno", { responsable: null, esperando: espera(20) }),
      fila("pedido", { porRevisar: true, responsable: null, esperando: espera(11) }),
      fila("nuevo-sin-espera", { porConfirmar: true }),
    ]);
    assert.deepEqual(g.esperando.map((i) => i.id), ["confirmado"]);
    assert.deepEqual(
      conEspera(g).map((i) => i.id),
      ["sin-dueno", "por-confirmar", "confirmado", "pedido"],
      "los que más esperan, primero",
    );
    const c = cifrasDelInicio(g, 0);
    assert.equal(c.esperando, 4);
    assert.equal(c.esperandoMasDe10Dias, 4);
  });

  test("próxima tarea: la que vence primero, las sin fecha al final, y «atrasada» según hoy", () => {
    const t = (que: string, vence: Date | null, creada = 0, hecha = false) => ({
      que,
      vence,
      hechaEl: hecha ? d(-1) : null,
      createdAt: d(creada),
    });
    assert.equal(proximaTarea([], HOY), null);
    // Solo hechas: no hay próxima.
    assert.equal(proximaTarea([t("a", d(1), 0, true)], HOY), null);
    const p = proximaTarea([t("sin fecha", null), t("después", d(5)), t("antes", d(2)), t("hecha", d(-9), 0, true)], HOY);
    assert.deepEqual(p, { que: "antes", vence: d(2), atrasada: false });
    // Vencida ayer: atrasada. Vence hoy: no.
    assert.equal(proximaTarea([t("ayer", d(-1))], HOY)?.atrasada, true);
    assert.equal(proximaTarea([t("hoy", d(0))], HOY)?.atrasada, false);
    // Sin fecha nunca está atrasada; entre dos sin fecha gana la más antigua.
    assert.deepEqual(proximaTarea([t("nueva", null, 3), t("vieja", null, 1)], HOY), { que: "vieja", vence: null, atrasada: false });
    // Una atrasada le gana a una de mañana.
    assert.equal(proximaTarea([t("mañana", d(1)), t("atrasada", d(-3))], HOY)?.que, "atrasada");
  });
});
