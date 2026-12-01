"use client";
// «Desenlazar» una orden que se canceló en Odoo, para que el servicio no quede amarrado a un
// papel anulado. Pide confirmar con una ventana de la página (no con las del navegador), porque se
// borran el enlace y las líneas de la orden. Si alguna línea ya tiene trabajo encima (avance,
// recepción, maestro), la API se niega y su mensaje aparece en la ventana.
import { DialogoConfirmar } from "./dialogo-confirmar";
import { desenlazarOrden } from "./acciones";

export function DesenlazarOrden({ servicioId, numero }: { servicioId: string; numero: string }) {
  return (
    <DialogoConfirmar
      boton="Desenlazar"
      titulo={`¿Desenlazar la orden ${numero}?`}
      descripcion="La orden está cancelada en Odoo. Se borran su enlace y sus líneas en este servicio; en Odoo no se toca nada. Si alguna línea ya tiene avance, recepción o maestro, no se podrá."
      textoConfirmar="Sí, desenlazar"
      varianteConfirmar="peligro"
      accion={() => desenlazarOrden(servicioId)}
    />
  );
}
