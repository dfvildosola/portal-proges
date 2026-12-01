// «Presupuestos de Odoo sin servicio» (ADR 0018): presupuestos y órdenes vivos en Odoo (ni
// cancelados ni facturados enteros) que todavía no están enlazados a ningún servicio. Es la lista
// de «esto se vendió o se está ofreciendo y nadie lo está trabajando».
//
// Cada orden trae las propiedades que calzan con su cuenta analítica. De ahí el equipo elige: o
// la enlaza a un servicio abierto de esa propiedad, o abre un servicio nuevo. En los dos casos se
// termina en la ficha del servicio, con el número ya escrito, donde se revisa y se confirma:
// el portal nunca enlaza solo.
import Link from "next/link";
import type { CatalogoServicio, EquipoPersona, OrdenesSinEnlazar, OrdenSinEnlazar, PropiedadResumen } from "@proges/contrato";
import { Fecha } from "@/componentes/comunes/fecha";
import { Monto } from "@/componentes/comunes/monto";
import { Seccion } from "@/componentes/comunes/seccion";
import { InsigniasDeOrden } from "@/componentes/orden/insignias-de-orden";
import { estiloBoton } from "@/componentes/ui/boton";
import { Tarjeta } from "@/componentes/ui/tarjeta";
import { ETIQUETA_TIPO_SERVICIO } from "@/lib/etiquetas";
import { pedir } from "@/lib/api";
import { cn } from "@/lib/utils";
import { DialogoAbrirServicio } from "./dialogo-abrir-servicio";

type Propiedades = Pick<PropiedadResumen, "id" | "direccion" | "comuna" | "clienteNombre">[];
type Sugerida = OrdenSinEnlazar["propiedades"][number];

const LINEAS_VISIBLES = 3;

function Propiedad({
  orden,
  propiedad,
  propiedades,
  catalogo,
  personas,
}: {
  orden: OrdenSinEnlazar;
  propiedad: Sugerida;
  propiedades: Propiedades;
  catalogo: CatalogoServicio[];
  personas: EquipoPersona[];
}) {
  // La lista de Repartir trae solo las primeras 100 propiedades: si la sugerida no está, se suma
  // para que el diálogo pueda dejarla elegida.
  const opciones = propiedades.some((p) => p.id === propiedad.id) ? propiedades : [...propiedades, propiedad];
  return (
    <Tarjeta tono="item" className="gap-2">
      <div className="min-w-0">
        <p className="text-[13px] font-semibold">{propiedad.direccion}</p>
        <p className="text-xs text-soft">
          {propiedad.comuna} · {propiedad.clienteNombre}
        </p>
      </div>
      <div className="flex flex-col gap-1.5">
        {propiedad.serviciosAbiertos.map((servicio) => (
          <Link
            key={servicio.id}
            href={`/servicios/${encodeURIComponent(servicio.id)}?orden=${encodeURIComponent(orden.numero)}`}
            className={cn(estiloBoton({ variante: "suave", tamano: "compacto" }), "w-full justify-start")}
          >
            <span className="min-w-0 truncate">
              Enlazar a «{servicio.nombre}»
              <span className="font-normal"> · {ETIQUETA_TIPO_SERVICIO[servicio.tipo]}</span>
            </span>
          </Link>
        ))}
        <DialogoAbrirServicio
          propiedades={opciones}
          catalogo={catalogo}
          personas={personas}
          propiedadInicial={propiedad.id}
          numeroOrden={orden.numero}
          variante="contorno"
          tamano="compacto"
        />
      </div>
    </Tarjeta>
  );
}

function OrdenSinServicio({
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
  const lineasOcultas = orden.lineas.length - LINEAS_VISIBLES;
  return (
    <Tarjeta className="gap-3">
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <b className="font-mono text-sm">{orden.numero}</b>
          <InsigniasDeOrden estado={orden.estado} facturacion={orden.facturacion} />
        </div>
        <Monto valor={orden.total} className="text-sm font-bold" />
      </div>
      <p className="text-xs text-soft">
        {orden.clienteOdoo ?? "Sin cliente en Odoo"}
        {orden.fecha && (
          <>
            {" · "}
            <Fecha valor={orden.fecha} formato="conAnio" />
          </>
        )}
      </p>

      {orden.lineas.length > 0 && (
        <ul className="flex flex-col gap-0.5 text-[13px]">
          {orden.lineas.slice(0, LINEAS_VISIBLES).map((linea, i) => (
            <li key={i}>{linea}</li>
          ))}
          {lineasOcultas > 0 && <li className="text-xs text-soft">y {lineasOcultas} más</li>}
        </ul>
      )}

      {orden.propiedades.length > 0 ? (
        <div className="flex flex-col gap-2">
          <p className="text-xs font-bold tracking-[0.07em] text-soft uppercase">
            {orden.propiedades.length === 1 ? "Propiedad sugerida" : "Propiedades sugeridas"}
          </p>
          {orden.propiedades.map((propiedad) => (
            <Propiedad
              key={propiedad.id}
              orden={orden}
              propiedad={propiedad}
              propiedades={propiedades}
              catalogo={catalogo}
              personas={personas}
            />
          ))}
        </div>
      ) : (
        <div className="flex flex-col items-start gap-2">
          <p className="text-sm text-soft">
            {orden.cuentasAnaliticas.length > 0
              ? `Ninguna propiedad calza con su cuenta analítica (${orden.cuentasAnaliticas.join(", ")}).`
              : "La orden no trae cuenta analítica en Odoo: elige la propiedad a mano."}
          </p>
          <DialogoAbrirServicio
            propiedades={propiedades}
            catalogo={catalogo}
            personas={personas}
            numeroOrden={orden.numero}
            variante="contorno"
            tamano="compacto"
          />
        </div>
      )}
    </Tarjeta>
  );
}

// Pide su propio dato a la API dentro de su `Suspense` (ver page.tsx): si Odoo anda lento, el resto
// de Repartir se ve igual y solo esta sección queda «Cargando…».
export async function PresupuestosSinServicio({
  propiedades,
  catalogo,
  personas,
}: {
  propiedades: Propiedades;
  catalogo: CatalogoServicio[];
  personas: EquipoPersona[];
}) {
  // Siempre responde 200: si Odoo falla, trae `odooError` y la sección lo dice sin romper la página.
  const ordenes = await pedir<OrdenesSinEnlazar>("/v1/odoo/ordenes-sin-enlazar");
  return (
    <Seccion
      titulo="Presupuestos de Odoo sin servicio"
      derecha={ordenes.items.length > 0 && <span className="text-xs font-bold text-soft">{ordenes.items.length}</span>}
    >
      {ordenes.odooError && (
        // Odoo no respondió (y no hay nada que mostrar) o alguna orden no se pudo leer (y las
        // demás sí se muestran abajo): en los dos casos se dice aquí.
        <p role="alert" className="rounded-xl bg-bad-soft p-4 text-sm font-semibold text-bad">
          {/* La API ya lo dice entero: «Odoo no respondió: …» o «No se muestran: S00012 (…)». */}
          {ordenes.odooError}
        </p>
      )}
      {ordenes.items.length === 0 && !ordenes.odooError && <p className="text-sm text-soft">No hay presupuestos de Odoo sin servicio.</p>}
      {ordenes.items.length > 0 && (
        <div className="grid grid-cols-1 items-start gap-2 md:grid-cols-2 lg:grid-cols-3">
          {ordenes.items.map((orden) => (
            <OrdenSinServicio key={orden.numero} orden={orden} propiedades={propiedades} catalogo={catalogo} personas={personas} />
          ))}
        </div>
      )}
    </Seccion>
  );
}
