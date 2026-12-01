// «Presupuesto», como lo ve el dueño (ADR 0018): solo cuando Proges se lo envió o él ya lo aprobó.
// Dice el número, si está por aprobar o aprobado, el total y lo que incluye. Sin el precio de cada
// línea: la API no se lo entrega. Si no hay nada que mostrar (sin orden, en borrador o anulada),
// no dibuja nada, ni siquiera un cuadro vacío.
import type { OrdenDelServicio } from "@proges/contrato";
import { ErrorDeCarga } from "@/componentes/comunes/error-de-carga";
import { Monto } from "@/componentes/comunes/monto";
import { Insignia } from "@/componentes/ui/insignia";
import { Tarjeta, TarjetaTitulo } from "@/componentes/ui/tarjeta";
import { ErrorDeApi, pedir } from "@/lib/api";
import { ESTADO_ORDEN_DUENO } from "@/lib/etiquetas";

export async function PresupuestoDelDueno({ servicioId }: { servicioId: string }) {
  let datos: OrdenDelServicio;
  try {
    datos = await pedir<OrdenDelServicio>(`/v1/servicios/${encodeURIComponent(servicioId)}/orden`);
  } catch (error) {
    if (error instanceof ErrorDeApi) return <ErrorDeCarga mensaje={error.mensaje} />;
    throw error;
  }
  // Como en la ficha: si llegara la vista del equipo, algo se rompió en los permisos y se para.
  if (datos.vista !== "dueno") throw new Error("La API entregó la orden del equipo en una pantalla del dueño.");
  const { orden } = datos;
  if (!orden) return null;

  const estado = ESTADO_ORDEN_DUENO[orden.estado];
  return (
    <Tarjeta>
      <TarjetaTitulo>
        <span>Presupuesto</span>
        <span className="font-mono normal-case">{orden.numero}</span>
      </TarjetaTitulo>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Insignia tono={estado.tono}>{estado.texto}</Insignia>
        <span className="text-sm">
          <span className="mr-1.5 text-xs text-soft">Total</span>
          <Monto valor={orden.total} className="font-bold" />
        </span>
      </div>
      {orden.lineas.length > 0 && (
        <ul className="flex flex-col gap-1.5">
          {orden.lineas.map((linea, i) => (
            <li key={i}>
              <Tarjeta tono="item" className="flex-row items-start justify-between gap-3">
                <p className="min-w-0 text-[13px] font-semibold">{linea.descripcion}</p>
                {linea.cantidad && (
                  <span className="shrink-0 text-xs text-soft">
                    {linea.cantidad} {linea.unidad ?? ""}
                  </span>
                )}
              </Tarjeta>
            </li>
          ))}
        </ul>
      )}
    </Tarjeta>
  );
}
