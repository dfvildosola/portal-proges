// Pruebas puras de la orden de Odoo y de los formularios de la obra (pieza E): sin base ni Odoo.
// La orden se arma a mano (recintos, líneas y anticipos), como lo hacía legado/scripts/probar-obra.ts.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { OrdenOdoo } from "../src/integraciones/odoo";
import {
  calzaConAlguna,
  compararCuenta,
  estadoDeOrden,
  estadoParaDueno,
  facturacionDeOrden,
  monedaDeOrden,
  ordenQueCuenta,
  planDeOrden,
  type PartidaExistente,
  type PropiedadParaCuenta,
} from "../src/dominio/obra/orden-odoo";
import { aFechaCivil, archivosDe, esPdf, textoDeTareaCorreccion, validarFotos } from "../src/dominio/obra/formulario";

function linea(id: number, posicion: number, recinto: string, codigo: string, descripcion: string, cantidad: number, unidad: string, precioUnitario: number) {
  return { id, posicion, recinto, codigo, descripcion, detalle: null, cantidad, unidad, precioUnitario, subtotal: cantidad * precioUnitario };
}
const L101 = linea(101, 0, "Cocina", "RR-001", "Cambio de piso", 12.5, "m2", 40_000);
const L102 = linea(102, 1, "Cocina", "RR-002", "Pintura de muros", 30, "m2", 8_000);
const L103 = linea(103, 2, "Baño", "RR-003", "Cambio de tina", 1, "un", 250_000);
const L104 = linea(104, 3, "Baño", "RR-004", "Grifería", 2, "un", 45_000);
const L105 = linea(105, 3, "Baño", "RR-005", "Espejo", 1, "un", 60_000);

const ORDEN_1: OrdenOdoo = {
  id: 1,
  numero: "S1",
  estado: "sale",
  facturacion: "to invoice",
  cliente: "Cliente de prueba",
  total: 20_000_000,
  moneda: "CLP",
  cuentasAnaliticas: [{ codigo: "4390-15", nombre: "Monjitas 550 dpto 15" }],
  recintos: ["Cocina", "Baño"],
  lineas: [L101, L102, L103, L104],
  anticipos: [
    { id: 901, descripcion: "Anticipo (ref: FAC 000826 el 12/08/2026)", monto: 300_000 },
    { id: 902, descripcion: "Anticipo (ref: FAC 000840 el 02/09/2026)", monto: 200_000 },
  ],
};
// Lo que hace Odoo entre una traída y otra: sube el precio del piso (101), quita la tina (103) y
// agrega un espejo (105); la grifería (104) sube un lugar.
const DESPUES: OrdenOdoo = {
  ...ORDEN_1,
  lineas: [{ ...L101, precioUnitario: 42_000, subtotal: 12.5 * 42_000 }, L102, { ...L104, posicion: 2 }, L105],
};

function comoExistente(odooLineId: number, l = [L101, L102, L103, L104].find((x) => x.id === odooLineId)!): PartidaExistente {
  return {
    id: `p${odooLineId}`,
    odooLineId,
    quitadaEnOdoo: false,
    recinto: l.recinto,
    codigo: l.codigo,
    descripcion: l.descripcion,
    cantidad: l.cantidad,
    unidad: l.unidad,
    precioDueno: l.subtotal,
    posicion: l.posicion,
  };
}

describe("la orden de Odoo (pura)", () => {
  
  test("recintos, líneas y anticipos (los anticipos no son partidas)", () => {
    const plan = planDeOrden(ORDEN_1, []);
    assert.equal(plan.recintos, 2);
    assert.equal(plan.totalPartidas, 4);
    assert.deepEqual(plan.nuevas.map((p) => p.odooLineId), [101, 102, 103, 104]);
    assert.equal(plan.anticipos, 2);
    assert.equal(plan.facturado, 500_000);
    assert.equal(plan.moneda, "CLP");
  });

  test("precioDueno es el total de la línea (cantidad × precio), no el precio de una unidad", () => {
    const plan = planDeOrden(ORDEN_1, []);
    assert.deepEqual(plan.nuevas.map((p) => p.precioDueno), [500_000, 240_000, 250_000, 90_000]);
    // Y si Odoo aplicó un descuento, lo que se guarda es lo que Odoo cobra de verdad.
    const conDescuento: OrdenOdoo = { ...ORDEN_1, lineas: [{ ...L101, subtotal: 450_000 }] }; // 10 % menos
    assert.equal(planDeOrden(conDescuento, []).nuevas[0].precioDueno, 450_000);
  });

  test("lo que viene de Odoo nunca incluye avance, recepción, observación ni maestro", () => {
    const plan = planDeOrden(DESPUES, [comoExistente(101)]);
    const claves = [...plan.nuevas, ...plan.actualizadas.map((a) => a.datos)].flatMap((o) => Object.keys(o));
    for (const prohibida of ["avance", "recepcion", "observacion", "maestroId", "recibidaEl", "recibidaPorId"]) {
      assert.equal(claves.includes(prohibida), false, `el plan trae «${prohibida}»`);
    }
  });

  test("sin cambios en Odoo, volver a traer no hace nada; si cambió: una nueva, dos cambiadas, una quitada", () => {
    const todas = [101, 102, 103, 104].map((n) => comoExistente(n));
    const igual = planDeOrden(ORDEN_1, todas);
    assert.deepEqual([igual.nuevas.length, igual.actualizadas.length, igual.quitadas.length, igual.sinCambios], [0, 0, 0, 4]);
    const cambio = planDeOrden(DESPUES, todas);
    assert.deepEqual(cambio.nuevas.map((p) => p.odooLineId), [105]);
    assert.deepEqual(cambio.actualizadas.map((a) => a.id).sort(), ["p101", "p104"]);
    assert.deepEqual(cambio.quitadas, ["p103"]);
    assert.equal(cambio.sinCambios, 1);
  });

  test("una partida anotada a mano (sin línea de Odoo) nunca se marca quitada", () => {
    const aMano: PartidaExistente = { ...comoExistente(101), id: "a-mano", odooLineId: null };
    assert.deepEqual(planDeOrden(DESPUES, [aMano]).quitadas, []);
  });

  test("una moneda que no es CLP ni UF se rechaza con un error claro", () => {
    assert.equal(monedaDeOrden("UF"), "UF");
    assert.equal(monedaDeOrden(" clp "), "CLP");
    assert.throws(() => monedaDeOrden("USD"), /solo maneja CLP y UF/);
  });

  test("cuenta analítica: calza, es de otra propiedad, no calza con ninguna o no hay cuenta", () => {
    const propia: PropiedadParaCuenta = { id: "p1", direccion: "Monjitas 550 dpto 15", rolSII: "4390-15", odooCuentaAnalitica: null };
    const vecina: PropiedadParaCuenta = { id: "p2", direccion: "Monjitas 550 dpto 16", rolSII: null, odooCuentaAnalitica: "4390-16" };
    const gemela: PropiedadParaCuenta = { id: "p3", direccion: "Monjitas 550 dpto 17", rolSII: null, odooCuentaAnalitica: "4390-15" };
    const cuenta = (codigo: string | null) => ({ codigo, nombre: "x" });
    assert.equal(compararCuenta([cuenta("4390-15")], propia, [propia, vecina]).tipo, "calza");
    const otra = compararCuenta([cuenta("4390-16")], propia, [propia, vecina]);
    assert.equal(otra.tipo, "otra");
    assert.deepEqual(otra.otras.map((o) => o.id), ["p2"]);
    assert.equal(compararCuenta([cuenta("9999-99")], propia, [propia]).tipo, "ninguna");
    assert.equal(compararCuenta([], propia, [propia]).tipo, "sin-cuenta");
    // Una cuenta sin código no sirve para comparar.
    assert.equal(compararCuenta([cuenta(null)], propia, [propia]).tipo, "sin-cuenta");
    // Una cuenta que cubre dos unidades calza, pero avisa de la otra para que se confirme.
    const doble = compararCuenta([cuenta("4390-15")], propia, [propia, gemela]);
    assert.equal(doble.tipo, "calza");
    assert.deepEqual(doble.otras.map((o) => o.id), ["p3"]);
  });

  test("cuenta analítica de una lista: calza si cualquiera calza, con o sin espacios y mayúsculas", () => {
    const propia: PropiedadParaCuenta = { id: "p1", direccion: "Agustinas 715 dpto 708", rolSII: null, odooCuentaAnalitica: "70-99-106" };
    const vecina: PropiedadParaCuenta = { id: "p2", direccion: "Agustinas 715 dpto 709", rolSII: "70-99-107", odooCuentaAnalitica: null };
    // La orden cubre dos unidades: la segunda cuenta es la de esta propiedad.
    const varias = [
      { codigo: "70-99-107", nombre: "dpto 709" },
      { codigo: " 70-99-106 ", nombre: "dpto 708" },
    ];
    const veredicto = compararCuenta(varias, propia, [propia, vecina]);
    assert.equal(veredicto.tipo, "calza");
    assert.deepEqual(veredicto.otras.map((o) => o.id), ["p2"]);
    assert.match(veredicto.mensaje, /70-99-106 calza con esta propiedad/);
    assert.match(veredicto.mensaje, /también trae 70-99-107/);
    // Ninguna de las dos es de una propiedad sin cuenta ni rol.
    assert.equal(compararCuenta(varias, { ...propia, odooCuentaAnalitica: null }, []).tipo, "ninguna");
    // La misma limpieza sirve para sugerir la propiedad en «Entró».
    assert.equal(calzaConAlguna(["70-99-106"], { rolSII: null, odooCuentaAnalitica: "70-99-106  " }), true);
    assert.equal(calzaConAlguna(["ab-1"], { rolSII: "AB-1", odooCuentaAnalitica: null }), true);
    assert.equal(calzaConAlguna(["AB-1"], { rolSII: null, odooCuentaAnalitica: null }), false);
    assert.equal(calzaConAlguna([""], { rolSII: "", odooCuentaAnalitica: "" }), false); // vacío no calza con vacío
  });

  test("el estado y la facturación de Odoo, en palabras del portal; lo desconocido se avisa", () => {
    assert.equal(estadoDeOrden("draft"), "PRESUPUESTO");
    assert.equal(estadoDeOrden("sent"), "ENVIADO");
    assert.equal(estadoDeOrden("sale"), "CONFIRMADA");
    assert.equal(estadoDeOrden("done"), "CONFIRMADA");
    assert.equal(estadoDeOrden("cancel"), "CANCELADA");
    assert.throws(() => estadoDeOrden("raro"), /«raro»/);
    assert.equal(facturacionDeOrden("no"), "NADA");
    assert.equal(facturacionDeOrden("to invoice"), "POR_FACTURAR");
    assert.equal(facturacionDeOrden("invoiced"), "FACTURADA");
    assert.equal(facturacionDeOrden("upselling"), "FACTURADA");
    assert.throws(() => facturacionDeOrden("partial"), /«partial»/);
  });

  test("el dueño solo ve un presupuesto enviado o una orden confirmada", () => {
    assert.equal(estadoParaDueno("PRESUPUESTO"), null);
    assert.equal(estadoParaDueno("ENVIADO"), "ENVIADO");
    assert.equal(estadoParaDueno("CONFIRMADA"), "CONFIRMADA");
    assert.equal(estadoParaDueno("CANCELADA"), null);
  });

  test("solo una orden confirmada cuenta como plata cobrada", () => {
    const orden = (estado: "PRESUPUESTO" | "ENVIADO" | "CONFIRMADA" | "CANCELADA") => ({ estado, total: 1000 });
    assert.equal(ordenQueCuenta(orden("PRESUPUESTO")), null);
    assert.equal(ordenQueCuenta(orden("ENVIADO")), null);
    assert.equal(ordenQueCuenta(orden("CANCELADA")), null);
    assert.deepEqual(ordenQueCuenta(orden("CONFIRMADA")), { estado: "CONFIRMADA", total: 1000 });
    assert.equal(ordenQueCuenta(null), null);
  });
});

describe("formularios de la obra (puros)", () => {
  const foto = (tipo: string, bytes = 10) => new File([new Uint8Array(bytes)], "f", { type: tipo });

  test("un PDF de verdad empieza con %PDF; una foto renombrada no", () => {
    assert.equal(esPdf(new TextEncoder().encode("%PDF-1.7 ...")), true);
    assert.equal(esPdf(new Uint8Array([0xff, 0xd8, 0xff, 0xe0])), false);
  });

  test("las fotos: máximo 6, solo JPG/PNG/WebP, hasta 4 MB", () => {
    validarFotos([foto("image/jpeg"), foto("image/png"), foto("image/webp")]);
    assert.throws(() => validarFotos(Array.from({ length: 7 }, () => foto("image/jpeg"))), /Máximo 6/);
    assert.throws(() => validarFotos([foto("application/pdf")]), /JPG, PNG o WebP/);
    assert.throws(() => validarFotos([foto("image/jpeg", 4 * 1024 * 1024 + 1)]), /pesa demasiado/);
  });

  test("un archivo solo, varios o ninguno; un archivo vacío no cuenta; un texto no es archivo", () => {
    const uno = foto("image/jpeg");
    assert.deepEqual(archivosDe(uno, "fotos"), [uno]);
    assert.deepEqual(archivosDe([uno, uno], "fotos"), [uno, uno]);
    assert.deepEqual(archivosDe(undefined, "fotos"), []);
    assert.deepEqual(archivosDe(new File([], "vacio"), "fotos"), []);
    assert.throws(() => archivosDe("texto", "fotos"), /archivo/);
  });

  test("la tarea de una observada y las fechas «solo fecha»", () => {
    assert.equal(textoDeTareaCorreccion("Cambio de tina", "Quedó chueca"), "Corregir: Cambio de tina: Quedó chueca");
    assert.ok(textoDeTareaCorreccion("x".repeat(100), "obs").length < 100);
    assert.equal(aFechaCivil("2026-11-19").toISOString(), "2026-11-19T00:00:00.000Z");
  });
});

