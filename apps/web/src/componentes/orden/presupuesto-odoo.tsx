// «Presupuesto de Odoo»: la orden de venta de Odoo en un servicio que NO es una obra (corretaje,
// toma de posesión, administración…; ADR 0018). Es una tarjeta para leer: el número, en qué estado
// va, lo que se cobra y las líneas. A diferencia de la obra, las líneas no llevan avance ni
// recepción: el servicio ya se sigue con sus etapas y tareas.
//
// Es un Server Component: pide su propio dato a la API (`GET /v1/servicios/{id}/orden`).
import type { EquipoPersona, OrdenDelServicio, OrdenDelServicioEquipo } from "@proges/contrato";
import { ErrorDeCarga } from "@/componentes/comunes/error-de-carga";
import { Fecha } from "@/componentes/comunes/fecha";
import { Monto } from "@/componentes/comunes/monto";
import { ActualizarOrden } from "@/componentes/obra/actualizar-orden";
import { DesenlazarOrden } from "@/componentes/obra/desenlazar-orden";
import { FormularioOrden } from "@/componentes/obra/formulario-orden";
import { Tarjeta, TarjetaTitulo } from "@/componentes/ui/tarjeta";
import { ErrorDeApi, pedir } from "@/lib/api";
import { InsigniasDeOrden } from "./insignias-de-orden";
import { LineaDeOrden, TareasDesdeLineas } from "./tareas-desde-lineas";

type Orden = NonNullable<OrdenDelServicioEquipo["orden"]>;

function LineasDeLaOrden({ lineas }: { lineas: Orden["lineas"] }) {
  if (lineas.length === 0) return <p className="text-sm text-soft">La orden no trae líneas.</p>;
  return (
    <ul className="flex flex-col gap-1.5">
      {lineas.map((linea) => (
        <li key={linea.id}>
          <LineaDeOrden linea={linea} />
        </li>
      ))}
    </ul>
  );
}

export async function PresupuestoOdoo({
  servicioId,
  editable,
  numeroInicial,
  personas,
  responsableId,
}: {
  servicioId: string;
  /** El servicio está abierto y ya repartido: se puede enlazar, actualizar. */
  editable: boolean;
  /** El número que viene de «Entró» del tablero (`?orden=S00086`), para dejarlo ya escrito en el formulario. */
  numeroInicial?: string;
  /** El equipo, para elegir a quién se le asigna cada tarea creada desde las líneas. */
  personas: EquipoPersona[];
  /** El responsable del servicio: la persona elegida de entrada al crear tareas. */
  responsableId: string | null;
}) {
  let datos: OrdenDelServicio;
  try {
    datos = await pedir<OrdenDelServicio>(`/v1/servicios/${encodeURIComponent(servicioId)}/orden`);
  } catch (error) {
    // Un fallo de esta tarjeta no tumba la ficha: se dice qué pasó, en su lugar.
    if (error instanceof ErrorDeApi) return <ErrorDeCarga mensaje={error.mensaje} />;
    throw error;
  }
  if (datos.vista !== "equipo") {
    return <ErrorDeCarga mensaje="La API entregó la vista del dueño en una pantalla del equipo." />;
  }
  const { orden } = datos;
  // Las líneas se ofrecen como tareas solo si se puede editar y alguna no tiene tarea ni la quitó Odoo.
  // Una orden cancelada ya no es trabajo por hacer: sus líneas no se ofrecen como tareas.
  const ofreceTareas =
    editable && !!orden && orden.estado !== "CANCELADA" && orden.lineas.some((linea) => !linea.tarea && !linea.quitadaEnOdoo);

  return (
    <Tarjeta>
      <TarjetaTitulo>
        <span>Presupuesto de Odoo</span>
        {orden && <span className="font-mono normal-case">{orden.numero}</span>}
      </TarjetaTitulo>
      {!orden ? (
        editable ? (
          <FormularioOrden servicioId={servicioId} numeroInicial={numeroInicial} />
        ) : (
          <p className="text-sm text-soft">Este servicio no tiene un presupuesto de Odoo enlazado.</p>
        )
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <InsigniasDeOrden estado={orden.estado} facturacion={orden.facturacion} />
          </div>
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className="text-xs text-soft">
              Traída de Odoo <Fecha valor={orden.traidaEl} formato="relativa" />
            </span>
            <span>
              <span className="mr-1.5 text-xs text-soft">Total</span>
              <Monto valor={orden.total} className="font-bold" />
            </span>
          </div>
          {ofreceTareas ? (
            <TareasDesdeLineas servicioId={servicioId} lineas={orden.lineas} personas={personas} responsableId={responsableId} />
          ) : (
            <LineasDeLaOrden lineas={orden.lineas} />
          )}
          <div className="flex flex-wrap items-start gap-2">
            {editable && <ActualizarOrden servicioId={servicioId} />}
            {editable && orden.estado === "CANCELADA" && <DesenlazarOrden servicioId={servicioId} numero={orden.numero} />}
          </div>
        </>
      )}
    </Tarjeta>
  );
}
