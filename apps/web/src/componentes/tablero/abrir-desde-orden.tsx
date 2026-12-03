"use client";
// Las acciones de la tarjeta de un presupuesto de Odoo sin servicio en «Entró» (ADR 0019, punto
// 10). Un presupuesto es UN servicio con sus líneas adentro, así que todo se hace sin salir del
// tablero: al tocar, la API abre o enlaza, el tablero se refresca y la tarjeta desaparece de
// «Entró». Si algo falla, el mensaje de la API se ve en la misma tarjeta. Sin diálogos de «¿seguro?».
//
//   - «Enlazar a «Tipo · dirección»»: un botón por cada servicio abierto de la propiedad sugerida
//     (una venta no se enlaza a una administración por error).
//   - «Abrir servicio»: abre uno nuevo y le enlaza la orden en un paso. La propiedad y el tipo
//     solo se preguntan cuando hay duda (Odoo sugiere cero o varias propiedades; la orden calza con
//     más de un tipo). En el caso típico es un solo botón.
import { FolderPlus, Link2 } from "lucide-react";
import type { PropiedadResumen, ServicioTipo } from "@proges/contrato";
import { ErrorDeFormulario } from "@/componentes/comunes/error-de-formulario";
import { Boton } from "@/componentes/ui/boton";
import { Select } from "@/componentes/ui/select";
import { ETIQUETA_TIPO_SERVICIO } from "@/lib/etiquetas";
import { useFormulario } from "@/lib/usar-formulario";
import { abrirDesdeOrden, enlazarOrden } from "./acciones";

type PropiedadOpcion = Pick<PropiedadResumen, "id" | "direccion" | "comuna" | "clienteNombre">;

/** `detalle`: el nombre del catálogo, solo cuando la propiedad tiene dos servicios abiertos del mismo tipo. */
export type ServicioParaEnlazar = { servicioId: string; tipo: ServicioTipo; direccion: string; detalle?: string };

function EnlazarA({ numero, servicio }: { numero: string; servicio: ServicioParaEnlazar }) {
  const { formProps, pendiente, errorGeneral } = useFormulario(enlazarOrden);
  return (
    <form {...formProps} className="flex min-w-0 flex-col items-start gap-1.5">
      <input type="hidden" name="numero" value={numero} />
      <input type="hidden" name="servicioId" value={servicio.servicioId} />
      {/* El nombre del servicio se parte en dos líneas si no cabe: cortado no se sabe a cuál se enlaza. */}
      <Boton
        type="submit"
        variante="contorno"
        tamano="compacto"
        disabled={pendiente}
        className="h-auto min-h-11 max-w-full py-1.5 text-left whitespace-normal lg:h-auto lg:min-h-8"
      >
        <Link2 aria-hidden />
        <span className="min-w-0 break-words">
          {pendiente ? "Enlazando…" : `Enlazar a «${ETIQUETA_TIPO_SERVICIO[servicio.tipo]} · ${servicio.direccion}${servicio.detalle ? ` · ${servicio.detalle}` : ""}»`}
        </span>
      </Boton>
      <ErrorDeFormulario mensaje={errorGeneral} className="w-full text-xs" />
    </form>
  );
}

function AbrirServicio({
  numero,
  sugeridas,
  otras,
  tipoSugerido,
  tiposPosibles,
  discreto,
}: {
  numero: string;
  /** Las propiedades que sugiere Odoo para esta orden. */
  sugeridas: PropiedadOpcion[];
  /** El resto de las propiedades del tablero (solo hace falta si hay que elegir). */
  otras: PropiedadOpcion[];
  tipoSugerido: ServicioTipo | null;
  tiposPosibles: ServicioTipo[];
  /** true cuando «Enlazar a…» es la acción principal y este botón queda más discreto. */
  discreto: boolean;
}) {
  const { formProps, pendiente, errorGeneral, errorDe } = useFormulario(abrirDesdeOrden);
  const preguntaPropiedad = sugeridas.length !== 1;
  const preguntaTipo = tiposPosibles.length > 1;
  const errorPropiedad = errorDe("propiedadId");
  const errorTipo = errorDe("tipo");
  return (
    <form {...formProps} className="flex min-w-0 flex-col gap-1.5">
      <input type="hidden" name="numero" value={numero} />
      {preguntaPropiedad ? (
        <>
          {/* Nada viene elegido: abrir en la propiedad equivocada deja el presupuesto a la vista de otro dueño. */}
          <Select name="propiedadId" aria-label="Propiedad" defaultValue="" required>
            <option value="" disabled>
              Propiedad…
            </option>
            {[...sugeridas, ...otras].map((p) => (
              <option key={p.id} value={p.id}>
                {p.direccion}, {p.comuna} · {p.clienteNombre}
              </option>
            ))}
          </Select>
          {errorPropiedad && <span role="alert" className="text-xs font-semibold text-bad">{errorPropiedad}</span>}
        </>
      ) : (
        <input type="hidden" name="propiedadId" value={sugeridas[0]?.id ?? ""} />
      )}
      {preguntaTipo ? (
        <>
          <Select name="tipo" aria-label="Tipo de servicio" defaultValue={tipoSugerido ?? ""} required>
            <option value="" disabled>
              Tipo…
            </option>
            {tiposPosibles.map((t) => (
              <option key={t} value={t}>
                {ETIQUETA_TIPO_SERVICIO[t]}
              </option>
            ))}
          </Select>
          {errorTipo && <span role="alert" className="text-xs font-semibold text-bad">{errorTipo}</span>}
        </>
      ) : (
        tiposPosibles[0] && <input type="hidden" name="tipo" value={tiposPosibles[0]} />
      )}
      <Boton type="submit" variante={discreto ? "fantasma" : "contorno"} tamano="compacto" disabled={pendiente} className="self-start">
        <FolderPlus aria-hidden /> {pendiente ? "Abriendo…" : "Abrir servicio"}
      </Boton>
      <ErrorDeFormulario mensaje={errorGeneral} className="text-xs" />
    </form>
  );
}

export function AccionesDeOrden({
  numero,
  paraEnlazar,
  ...abrir
}: {
  numero: string;
  paraEnlazar: ServicioParaEnlazar[];
} & Omit<Parameters<typeof AbrirServicio>[0], "numero" | "discreto">) {
  return (
    <div className="mt-1.5 flex min-w-0 flex-col gap-1.5">
      {paraEnlazar.map((servicio) => (
        <EnlazarA key={servicio.servicioId} numero={numero} servicio={servicio} />
      ))}
      <AbrirServicio numero={numero} discreto={paraEnlazar.length > 0} {...abrir} />
    </div>
  );
}
