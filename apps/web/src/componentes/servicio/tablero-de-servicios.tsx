// El tablero del proceso: los servicios abiertos en seis columnas que se calculan solas (la API
// decide la columna; aquí no se calcula nada y las tarjetas no se arrastran). De izquierda a
// derecha es el camino de un servicio: Entró → Sin responsable → Sin próxima tarea → En marcha →
// Esperando a otro → Para cerrar.
//
// En un computador de 1280 px caben las seis. En una tablet las columnas se desplazan de lado
// dentro de su propio contenedor, con un tope en cada una (`snap`); la página nunca se desplaza
// de lado. En el celular van una debajo de otra, en el mismo orden (supuesto s5 del plan).
import type { ReactNode } from "react";
import type { CatalogoServicio, EquipoPersona, ServicioTableroItem, ServiciosTablero } from "@proges/contrato";
import { Vacio } from "@/componentes/comunes/vacio";
import { TarjetaDeServicio, type ColumnaDelTablero } from "./tarjeta-de-servicio";

type Columna = {
  clave: ColumnaDelTablero;
  titulo: string;
  ayuda: string;
  vacio: string;
};

const COLUMNAS: Columna[] = [
  {
    clave: "entro",
    titulo: "Entró",
    ayuda: "Pedidos y presupuestos nuevos",
    vacio: "No hay pedidos por revisar.",
  },
  {
    clave: "sinResponsable",
    titulo: "Sin responsable",
    ayuda: "Nadie lo lleva todavía",
    vacio: "Todos tienen responsable.",
  },
  {
    clave: "sinProximaTarea",
    titulo: "Sin próxima tarea",
    ayuda: "Nadie sabe qué sigue",
    vacio: "Todos tienen algo que hacer.",
  },
  {
    clave: "enMarcha",
    titulo: "En marcha",
    ayuda: "Con tareas pendientes",
    vacio: "Nada en marcha.",
  },
  {
    clave: "esperando",
    titulo: "Esperando a otro",
    ayuda: "Los que llevan más días, primero",
    vacio: "No estamos esperando a nadie.",
  },
  {
    clave: "paraCerrar",
    titulo: "Para cerrar",
    ayuda: "Todo hecho: falta cerrarlos",
    vacio: "Nada por cerrar.",
  },
];

// `personas` es el equipo y `catalogo` los servicios que se pueden ofrecer: las tarjetas los usan
// para elegir responsable, crear tareas y aceptar pedidos. `odoo` es lo de Odoo que va en «Entró»:
// la página lo trae en su propio Suspense para que un Odoo lento no frene el tablero.
export function TableroDeServicios({
  tablero,
  personas,
  catalogo,
  odoo,
  resaltado,
}: {
  tablero: ServiciosTablero;
  personas: EquipoPersona[];
  catalogo: CatalogoServicio[];
  odoo: ReactNode;
  /** El id del servicio que se acaba de abrir, enlazar o aceptar (`?nuevo=`): su tarjeta se marca. */
  resaltado?: string;
}) {
  return (
    <div className="flex flex-col gap-5 sm:flex-row sm:snap-x sm:snap-mandatory sm:items-start sm:gap-2 sm:overflow-x-auto sm:pb-2 xl:snap-none xl:overflow-x-visible xl:pb-0">
      {COLUMNAS.map((columna) => {
        const servicios: ServicioTableroItem[] = tablero[columna.clave];
        const esEntro = columna.clave === "entro";
        return (
          <section
            key={columna.clave}
            aria-labelledby={`columna-${columna.clave}`}
            className="flex flex-col gap-2 sm:w-60 sm:shrink-0 sm:snap-start xl:w-0 xl:min-w-0 xl:shrink xl:grow"
          >
            <div>
              <h2
                id={`columna-${columna.clave}`}
                className="flex items-center justify-between gap-2 text-xs font-bold tracking-[0.07em] text-soft uppercase"
              >
                {columna.titulo}
                {/* En «Entró» lo de Odoo carga aparte: cada grupo lleva su número abajo, para que el
                    encabezado no diga 0 sobre diez tarjetas. */}
                {!esEntro && (
                  <span className="rounded-full bg-line px-2 py-0.5 text-[10.5px] text-soft">{servicios.length}</span>
                )}
              </h2>
              <p className="text-[11.5px] text-soft">{columna.ayuda}</p>
            </div>
            {servicios.length === 0 && !esEntro && <Vacio texto={columna.vacio} className="px-2 py-5" />}
            {esEntro && servicios.length > 0 && (
              <p className="mt-1 text-[11px] font-bold tracking-[0.07em] text-soft uppercase">
                Del dueño · {servicios.length}
              </p>
            )}
            {servicios.length > 0 && (
              <ul className="flex flex-col gap-2">
                {servicios.map((s) => (
                  <li key={s.id}>
                    <TarjetaDeServicio
                      servicio={s}
                      columna={columna.clave}
                      personas={personas}
                      catalogo={catalogo}
                      resaltada={s.id === resaltado}
                    />
                  </li>
                ))}
              </ul>
            )}
            {esEntro && odoo}
          </section>
        );
      })}
    </div>
  );
}
