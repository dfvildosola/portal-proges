// Pruebas puras de tipoDeOrden: de qué tipo de servicio parece una orden según sus líneas.
// No tocan la base ni Odoo.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { tipoDeOrden } from "../src/dominio/obra/tipo-de-orden";

const l = (codigo: string | null, subtotal: number) => ({ codigo, subtotal });

describe("tipoDeOrden", () => {
  test("una reparación pura (RR) es una OBRA y solo una obra", () => {
    const r = tipoDeOrden([l("RR-001", 400_000), l("RR-102", 250_000), l("RR-904", 100_000)]);
    assert.deepEqual(r, { tipoSugerido: "OBRA", tiposPosibles: ["OBRA"] });
  });

  test("administración con reparación: gana la que tiene más plata, y las dos quedan como posibles", () => {
    const r = tipoDeOrden([l("ADMP-300", 100_000), l("RR-001", 900_000), l("RR-002", 300_000)]);
    assert.equal(r.tipoSugerido, "OBRA");
    assert.ok(r.tiposPosibles.includes("ADMINISTRACION"));
    assert.equal(r.tiposPosibles[0], "OBRA"); // el sugerido primero
    // Al revés, con más plata en administración, gana ADMINISTRACION.
    const alReves = tipoDeOrden([l("ADMP-300", 900_000), l("RR-001", 100_000)]);
    assert.equal(alReves.tipoSugerido, "ADMINISTRACION");
    assert.equal(alReves.tiposPosibles[0], "ADMINISTRACION");
    assert.ok(alReves.tiposPosibles.includes("OBRA"));
  });

  test("comisión de corretaje (de arriendo, según el catálogo) con un aseo RR chico: es ARRIENDO, y VENTA también es posible", () => {
    const r = tipoDeOrden([l("SC-600", 1_500_000), l("RR-602", 80_000)]);
    assert.equal(r.tipoSugerido, "ARRIENDO");
    assert.deepEqual(r.tiposPosibles, ["ARRIENDO", "VENTA", "OBRA"]);
  });

  test("solo servicios complementarios que no cuentan (SC-800, SC-0) o líneas sin código: no se sugiere nada y se puede elegir cualquier tipo", () => {
    for (const lineas of [[l("SC-800", 300_000)], [l("SC-0", 10), l("SC-400", 20), l(null, 500_000)], []]) {
      const r = tipoDeOrden(lineas);
      assert.equal(r.tipoSugerido, null);
      assert.deepEqual([...r.tiposPosibles].sort(), ["ADMINISTRACION", "ARRIENDO", "EVALUACION", "INSPECCION", "OBRA", "VENTA"]);
    }
  });

  test("cada familia suma al suyo: NV venta, IRP inspección, ET evaluación; el código se lee sin importar mayúsculas ni espacios", () => {
    assert.equal(tipoDeOrden([l("NV-100", 1)]).tipoSugerido, "VENTA");
    assert.equal(tipoDeOrden([l("IRP-100", 1)]).tipoSugerido, "INSPECCION");
    assert.equal(tipoDeOrden([l("ET-100", 1)]).tipoSugerido, "EVALUACION");
    assert.equal(tipoDeOrden([l(" rr-001 ", 1)]).tipoSugerido, "OBRA");
  });

  test("las líneas sin código o SC no le quitan ni le suman plata a un tipo", () => {
    const r = tipoDeOrden([l("RR-001", 100_000), l("SC-800", 9_000_000), l(null, 9_000_000)]);
    assert.equal(r.tipoSugerido, "OBRA");
  });
});
