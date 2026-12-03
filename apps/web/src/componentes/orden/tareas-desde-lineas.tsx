"use client";
// Las líneas del presupuesto de Odoo y, con ellas, el atajo para volverlas tareas (ADR 0019).
//
// Cada línea sin tarea trae una casilla, marcada de entrada: lo normal es que casi todas sean
// trabajo por hacer, y las que solo cobran (la comisión, por ejemplo) se desmarcan a mano. Debajo
// se elige a quién y para cuándo, y un solo botón crea todas las marcadas. Se puede repetir con
// otras líneas y otra persona. No pregunta «¿estás seguro?»: si algo sale mal, se deshace con la
// tarea en la ficha del servicio.
//
// `LineaDeOrden` también la usa la tarjeta cuando no hay nada que ofrecer (servicio cerrado).
import type { EquipoPersona, OrdenDelServicioEquipo } from "@proges/contrato";
import { useState } from "react";
import { CampoFormulario } from "@/componentes/comunes/campo-formulario";
import { ErrorDeFormulario } from "@/componentes/comunes/error-de-formulario";
import { Fecha } from "@/componentes/comunes/fecha";
import { Monto } from "@/componentes/comunes/monto";
import { Boton } from "@/componentes/ui/boton";
import { CampoTexto } from "@/componentes/ui/campo-texto";
import { Casilla } from "@/componentes/ui/casilla";
import { Select } from "@/componentes/ui/select";
import { Tarjeta } from "@/componentes/ui/tarjeta";
import { useFormulario } from "@/lib/usar-formulario";
import { cn } from "@/lib/utils";
import { crearTareasDesdeOrden } from "@/componentes/obra/acciones";

export type LineaDeOrdenDatos = NonNullable<OrdenDelServicioEquipo["orden"]>["lineas"][number];

/** Una línea de la orden. Con `casilla`, toda la tarjeta es tocable para marcarla o desmarcarla. */
export function LineaDeOrden({
  linea,
  casilla,
}: {
  linea: LineaDeOrdenDatos;
  casilla?: { marcada: boolean; alCambiar: (marcada: boolean) => void };
}) {
  const contenido = (
    <div className="flex min-w-0 flex-1 flex-col gap-1">
      <div className="flex items-start justify-between gap-3">
        <p className={cn("min-w-0 text-[13px] font-semibold", linea.quitadaEnOdoo && "line-through")}>
          {linea.codigo && <span className="mr-1.5 font-mono text-xs text-soft">{linea.codigo}</span>}
          {linea.descripcion}
        </p>
        <Monto valor={linea.precio} className="shrink-0 text-[13px]" />
      </div>
      <p className="text-xs text-soft">
        {linea.cantidad ? `${linea.cantidad} ${linea.unidad ?? ""}`.trim() : "Sin cantidad"}
        {linea.quitadaEnOdoo && " · Odoo ya no trae esta línea"}
      </p>
      {linea.tarea && (
        <p className="text-xs text-soft">
          Tarea: {linea.tarea.responsable?.nombre ?? "sin responsable"} ·{" "}
          {linea.tarea.vence ? <Fecha valor={linea.tarea.vence} /> : "sin fecha"}
        </p>
      )}
    </div>
  );

  return (
    <Tarjeta tono="item" className={cn(linea.quitadaEnOdoo && "opacity-60")}>
      {casilla ? (
        <Casilla
          name="partidaIds"
          value={linea.id}
          checked={casilla.marcada}
          onChange={(evento) => casilla.alCambiar(evento.target.checked)}
          className="min-h-0 items-start py-0.5 lg:min-h-0"
        >
          {contenido}
        </Casilla>
      ) : (
        contenido
      )}
    </Tarjeta>
  );
}

export function TareasDesdeLineas({
  servicioId,
  lineas,
  personas,
  responsableId,
}: {
  servicioId: string;
  lineas: LineaDeOrdenDatos[];
  personas: EquipoPersona[];
  /** El responsable del servicio: aparece elegido en «A quién». Sin él, «Sin responsable». */
  responsableId: string | null;
}) {
  // Se guardan las desmarcadas (no las marcadas): una línea nueva, que llega al actualizar la
  // orden, entra marcada sin hacer nada.
  const [desmarcadas, setDesmarcadas] = useState<ReadonlySet<string>>(new Set());
  const { formProps, pendiente, errorGeneral, errorDe } = useFormulario(crearTareasDesdeOrden, { vaciarAlExito: false });

  const sePuedeOfrecer = (linea: LineaDeOrdenDatos) => !linea.tarea && !linea.quitadaEnOdoo;
  const cuantas = lineas.filter((linea) => sePuedeOfrecer(linea) && !desmarcadas.has(linea.id)).length;

  function cambiar(id: string, marcada: boolean) {
    setDesmarcadas((antes) => {
      const ahora = new Set(antes);
      if (marcada) ahora.delete(id);
      else ahora.add(id);
      return ahora;
    });
  }

  return (
    <form {...formProps} className="flex flex-col gap-3">
      <input type="hidden" name="servicioId" value={servicioId} />
      <ul className="flex flex-col gap-1.5">
        {lineas.map((linea) => (
          <li key={linea.id}>
            <LineaDeOrden
              linea={linea}
              casilla={sePuedeOfrecer(linea) ? { marcada: !desmarcadas.has(linea.id), alCambiar: (m) => cambiar(linea.id, m) } : undefined}
            />
          </li>
        ))}
      </ul>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <CampoFormulario etiqueta="A quién" error={errorDe("responsableId")}>
          <Select name="responsableId" defaultValue={responsableId ?? ""}>
            <option value="">Sin responsable</option>
            {personas.map((persona) => (
              <option key={persona.id} value={persona.id}>
                {persona.nombre}
              </option>
            ))}
          </Select>
        </CampoFormulario>
        <CampoFormulario etiqueta="Para cuándo (opcional)" error={errorDe("vence")}>
          <CampoTexto name="vence" type="date" />
        </CampoFormulario>
      </div>
      <ErrorDeFormulario mensaje={errorGeneral} />
      <Boton type="submit" disabled={pendiente || cuantas === 0}>
        {pendiente ? "Creando…" : cuantas === 1 ? "Crear 1 tarea" : `Crear ${cuantas} tareas`}
      </Boton>
    </form>
  );
}
