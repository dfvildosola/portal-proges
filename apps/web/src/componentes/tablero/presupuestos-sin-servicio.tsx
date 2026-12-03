// Los presupuestos de Odoo sin servicio, en versión compacta para la columna «Entró» del tablero
// (ADR 0018 y 0019): presupuestos enviados y confirmados que todavía no están enlazados a ningún
// servicio. Es la lista de «esto se vendió o se está ofreciendo y nadie lo está trabajando».
//
// Un presupuesto es UN servicio con sus líneas adentro. Cada tarjeta lleva el número, el total, el
// estado, la propiedad que sugiere Odoo y una línea de qué trae («Obra · 60 líneas: Pintura de
// muros, Pisos…»). La acción es un toque y no sale del tablero (abrir-desde-orden.tsx): «Abrir
// servicio» crea el servicio y le enlaza la orden; si la propiedad sugerida ya tiene un servicio
// abierto de un tipo que calza con el presupuesto, «Enlazar a «Tipo · dirección»» pasa a ser la principal y «Abrir servicio» queda
// debajo. Al terminar, la tarjeta sale de «Entró» y el servicio aparece en «Sin responsable».
import type { OrdenesSinEnlazar, OrdenSinEnlazar, PropiedadResumen } from "@proges/contrato";
import { Monto } from "@/componentes/comunes/monto";
import { ETIQUETA_TIPO_SERVICIO } from "@/lib/etiquetas";
import { InsigniasDeOrden } from "@/componentes/orden/insignias-de-orden";
import { Tarjeta } from "@/componentes/ui/tarjeta";
import { pedir } from "@/lib/api";
import { AccionesDeOrden } from "./abrir-desde-orden";

type Propiedades = Pick<PropiedadResumen, "id" | "direccion" | "comuna" | "clienteNombre">[];

// La línea de contexto: la propiedad sugerida y, si Odoo sugiere más de una, cuántas más caben.
function contexto(orden: OrdenSinEnlazar): string {
  const primera = orden.propiedades[0];
  if (!primera) return orden.clienteOdoo ? `${orden.clienteOdoo} · sin propiedad sugerida` : "Sin propiedad sugerida";
  const otras = orden.propiedades.length - 1;
  return `${primera.direccion} · ${primera.clienteNombre}${otras > 0 ? ` · y ${otras} propiedad${otras === 1 ? "" : "es"} más` : ""}`;
}

// Qué trae el presupuesto, en una línea: «Obra · 60 líneas: Pintura de muros, Pisos…». Los nombres
// de las dos primeras líneas van sin el código («RR-301 Pintura de muros» → «Pintura de muros»).
function queTrae(orden: OrdenSinEnlazar): string | null {
  const n = orden.lineas.length;
  const tipo = orden.tipoSugerido ? ETIQUETA_TIPO_SERVICIO[orden.tipoSugerido] : null;
  const cuantas = n > 0 ? `${n} línea${n === 1 ? "" : "s"}` : null;
  const nombres = orden.lineas.slice(0, 2).map((l) => l.replace(/^[A-Z0-9]+-[A-Z0-9]+\s+/, ""));
  const detalle = nombres.length > 0 ? `${nombres.join(", ")}${n > 2 ? "…" : ""}` : null;
  const cabeza = [tipo, cuantas].filter(Boolean).join(" · ");
  if (!cabeza) return null;
  return detalle ? `${cabeza}: ${detalle}` : cabeza;
}

function TarjetaDeOrden({ orden, propiedades }: { orden: OrdenSinEnlazar; propiedades: Propiedades }) {
  const sugeridas = orden.propiedades.map(({ id, direccion, comuna, clienteNombre }) => ({ id, direccion, comuna, clienteNombre }));
  // Solo si hay que elegir la propiedad hace falta el resto de la lista (la del tablero trae las
  // primeras 100); así no se manda a cada tarjeta una lista que no se va a mostrar.
  const otras = sugeridas.length === 1 ? [] : propiedades.filter((p) => !sugeridas.some((s) => s.id === p.id));
  // Solo se ofrece enlazar a un servicio del tipo que calza con lo que trae el presupuesto: una
  // reparación no se enlaza a la venta de esa misma propiedad por error.
  const paraEnlazar = orden.propiedades.flatMap((p) => {
    const calzan = p.serviciosAbiertos.filter((servicio) => orden.tiposPosibles.includes(servicio.tipo));
    // Dos servicios del mismo tipo en la misma propiedad se distinguen por su nombre del catálogo.
    const repetido = (tipo: string) => calzan.filter((s) => s.tipo === tipo).length > 1;
    return calzan.map((servicio) => ({
      servicioId: servicio.id,
      tipo: servicio.tipo,
      direccion: p.direccion,
      detalle: repetido(servicio.tipo) ? servicio.nombre : undefined,
    }));
  });
  const trae = queTrae(orden);
  return (
    <Tarjeta tono="item" className="gap-1 bg-card">
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
        <b className="font-mono text-[13px]">{orden.numero}</b>
        <Monto valor={orden.total} className="text-[13px] font-bold" />
      </div>
      <div className="flex flex-wrap items-center gap-1">
        <InsigniasDeOrden estado={orden.estado} />
      </div>
      <span className="text-xs break-words text-soft">{contexto(orden)}</span>
      {trae && <span className="truncate text-xs text-soft">{trae}</span>}
      <AccionesDeOrden
        numero={orden.numero}
        paraEnlazar={paraEnlazar}
        sugeridas={sugeridas}
        otras={otras}
        tipoSugerido={orden.tipoSugerido}
        tiposPosibles={orden.tiposPosibles}
      />
    </Tarjeta>
  );
}

// Pide su propio dato a la API dentro de su `Suspense` (ver servicios/page.tsx): si Odoo anda
// lento, el resto del tablero se ve igual y solo este pedazo de «Entró» queda en «Cargando…».
export async function PresupuestosSinServicio({ propiedades }: { propiedades: Propiedades }) {
  // Siempre responde 200: si Odoo falla, trae `odooError` y la columna lo dice en una línea.
  const ordenes = await pedir<OrdenesSinEnlazar>("/v1/odoo/ordenes-sin-enlazar");
  return (
    <>
      {ordenes.odooError && (
        // Odoo no respondió, o alguna orden no se pudo leer (las demás sí se muestran abajo).
        // La API ya lo dice entero: «Odoo no respondió: …» o «No se muestran: S00012 (…)».
        <p role="alert" className="rounded-[10px] bg-bad-soft px-3 py-2 text-xs font-semibold text-bad">
          {ordenes.odooError}
        </p>
      )}
      {ordenes.items.length === 0 && !ordenes.odooError && (
        <p className="text-xs text-soft">No hay presupuestos de Odoo por abrir como servicio.</p>
      )}
      {ordenes.items.length > 0 && (
        <>
          <p className="mt-1 text-[11px] font-bold tracking-[0.07em] text-soft uppercase">De Odoo · {ordenes.items.length}</p>
          <ul className="flex flex-col gap-2">
            {ordenes.items.map((orden) => (
              <li key={orden.numero}>
                <TarjetaDeOrden orden={orden} propiedades={propiedades} />
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}
