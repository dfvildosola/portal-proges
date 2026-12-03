// El bloque de la orden de Odoo: el contrato con el dueño. Si todavía no se enlazó, el formulario
// para enlazarla; si ya está, su número, en qué estado va, lo que se le cobra y cuándo se trajo.
// Si Odoo la canceló, se puede desenlazar para que el servicio no quede amarrado a un papel anulado.
import type { ObraEquipo } from "@proges/contrato";
import { Fecha } from "@/componentes/comunes/fecha";
import { Monto } from "@/componentes/comunes/monto";
import { InsigniasDeOrden } from "@/componentes/orden/insignias-de-orden";
import { Tarjeta, TarjetaTitulo } from "@/componentes/ui/tarjeta";
import { ActualizarOrden } from "./actualizar-orden";
import { DesenlazarOrden } from "./desenlazar-orden";
import { FormularioOrden } from "./formulario-orden";

export function OrdenObra({
  servicioId,
  orden,
  editable,
  numeroInicial,
}: {
  servicioId: string;
  orden: ObraEquipo["orden"];
  editable: boolean;
  /** El número que viene de «Entró» del tablero (`?orden=S00086`), para dejarlo ya escrito en el formulario. */
  numeroInicial?: string;
}) {
  return (
    <Tarjeta>
      <TarjetaTitulo>
        <span>Orden de Odoo</span>
        {orden && <span className="font-mono normal-case">{orden.numero}</span>}
      </TarjetaTitulo>
      {!orden ? (
        editable ? (
          <FormularioOrden servicioId={servicioId} numeroInicial={numeroInicial} />
        ) : (
          <p className="text-sm text-soft">Este servicio no tiene una orden de Odoo enlazada.</p>
        )
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <InsigniasDeOrden estado={orden.estado} facturacion={orden.facturacion} />
          </div>
          <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-sm sm:grid-cols-3">
            <div>
              <dt className="text-xs text-soft">Se le cobra al dueño</dt>
              <dd><Monto valor={orden.total} /></dd>
            </div>
            <div>
              <dt className="text-xs text-soft">Ya facturado al dueño</dt>
              <dd><Monto valor={orden.facturadoAlDueno} /></dd>
            </div>
            <div>
              <dt className="text-xs text-soft">Traída de Odoo</dt>
              <dd><Fecha valor={orden.traidaEl} formato="relativa" /></dd>
            </div>
          </dl>
          <div className="flex flex-wrap items-start gap-2">
            {editable && <ActualizarOrden servicioId={servicioId} />}
            {editable && orden.estado === "CANCELADA" && <DesenlazarOrden servicioId={servicioId} numero={orden.numero} />}
          </div>
        </>
      )}
    </Tarjeta>
  );
}
