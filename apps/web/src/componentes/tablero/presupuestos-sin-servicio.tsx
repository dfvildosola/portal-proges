// Los presupuestos de Odoo sin servicio, en versión compacta para la columna «Entró» del tablero
// (ADR 0018 y 0019): presupuestos enviados y confirmados que todavía no están enlazados a ningún
// servicio. Es la lista de «esto se vendió o se está ofreciendo y nadie lo está trabajando».
//
// Cada tarjeta lleva el número, el estado, el total y la propiedad que sugiere Odoo, con UNA
// acción: «Enlazar a «X»» si esa propiedad ya tiene un servicio abierto, o «Abrir servicio» (con
// el número ya escrito) si no. En los dos casos se termina en la ficha, donde se revisa y se
// confirma: el portal nunca enlaza solo.
import Link from "next/link";
import type { CatalogoServicio, EquipoPersona, OrdenesSinEnlazar, OrdenSinEnlazar, PropiedadResumen } from "@proges/contrato";
import { Monto } from "@/componentes/comunes/monto";
import { InsigniasDeOrden } from "@/componentes/orden/insignias-de-orden";
import { estiloBoton } from "@/componentes/ui/boton";
import { Tarjeta } from "@/componentes/ui/tarjeta";
import { pedir } from "@/lib/api";
import { cn } from "@/lib/utils";
import { DialogoAbrirServicio } from "./dialogo-abrir-servicio";

type Propiedades = Pick<PropiedadResumen, "id" | "direccion" | "comuna" | "clienteNombre">[];

// La línea de contexto: la propiedad sugerida y, si Odoo sugiere más de una, cuántas más caben.
function contexto(orden: OrdenSinEnlazar): string {
  const primera = orden.propiedades[0];
  if (!primera) return orden.clienteOdoo ? `${orden.clienteOdoo} · sin propiedad sugerida` : "Sin propiedad sugerida";
  const otras = orden.propiedades.length - 1;
  return `${primera.direccion} · ${primera.clienteNombre}${otras > 0 ? ` · y ${otras} propiedad${otras === 1 ? "" : "es"} más` : ""}`;
}

function TarjetaDeOrden({
  orden,
  propiedades,
  catalogo,
  personas,
}: {
  orden: OrdenSinEnlazar;
  propiedades: Propiedades;
  catalogo: CatalogoServicio[];
  personas: EquipoPersona[];
}) {
  const primera = orden.propiedades[0];
  const servicio = primera?.serviciosAbiertos[0];
  // La lista del tablero trae solo las primeras 100 propiedades: las que sugiere Odoo se suman
  // para que el diálogo pueda dejarlas elegidas.
  const opciones = [...propiedades, ...orden.propiedades.filter((s) => !propiedades.some((p) => p.id === s.id))];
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
      <div className="mt-1.5 flex flex-wrap items-start gap-2">
        {servicio ? (
          <Link
            href={`/servicios/${encodeURIComponent(servicio.id)}?orden=${encodeURIComponent(orden.numero)}`}
            className={cn(estiloBoton({ variante: "contorno", tamano: "compacto" }), "max-w-full")}
          >
            <span className="min-w-0 truncate">Enlazar a «{servicio.nombre}»</span>
          </Link>
        ) : (
          <DialogoAbrirServicio
            propiedades={opciones}
            catalogo={catalogo}
            personas={personas}
            propiedadInicial={primera?.id}
            numeroOrden={orden.numero}
            variante="contorno"
            tamano="compacto"
          />
        )}
      </div>
    </Tarjeta>
  );
}

// Pide su propio dato a la API dentro de su `Suspense` (ver servicios/page.tsx): si Odoo anda
// lento, el resto del tablero se ve igual y solo este pedazo de «Entró» queda en «Cargando…».
export async function PresupuestosSinServicio({
  propiedades,
  catalogo,
  personas,
}: {
  propiedades: Propiedades;
  catalogo: CatalogoServicio[];
  personas: EquipoPersona[];
}) {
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
                <TarjetaDeOrden orden={orden} propiedades={propiedades} catalogo={catalogo} personas={personas} />
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}
