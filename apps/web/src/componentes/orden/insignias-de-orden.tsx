// Las dos insignias de una orden de Odoo: en qué está («Enviado · por aprobar») y cuánto se
// facturó («Por facturar»). Las usan la tarjeta de la obra, la del presupuesto de los demás
// servicios y la columna «Entró» del tablero, para que todas digan lo mismo con los mismos colores.
import type { EstadoOrden, FacturacionOrden } from "@proges/contrato";
import { Insignia } from "@/componentes/ui/insignia";
import { ESTADO_ORDEN, FACTURACION_ORDEN } from "@/lib/etiquetas";

export function InsigniasDeOrden({ estado, facturacion }: { estado: EstadoOrden; facturacion?: FacturacionOrden }) {
  return (
    <>
      <Insignia tono={ESTADO_ORDEN[estado].tono}>{ESTADO_ORDEN[estado].texto}</Insignia>
      {facturacion && <Insignia tono={FACTURACION_ORDEN[facturacion].tono}>{FACTURACION_ORDEN[facturacion].texto}</Insignia>}
    </>
  );
}
