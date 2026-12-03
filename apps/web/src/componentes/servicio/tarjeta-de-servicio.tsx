// Un servicio dentro del tablero: un título, una línea de contexto y una acción principal.
// Tocar cualquier parte de la tarjeta abre la ficha: el enlace es el título, estirado sobre toda
// la tarjeta (`after:absolute after:inset-0`). Un botón no puede ir dentro de un enlace, por eso la
// fila de acciones de abajo va aparte, encima del enlace (acciones-de-tarjeta.tsx).
//   Título    «Tipo · Dirección», y el número de la orden de Odoo si tiene («S00053»): sin él, el
//             presupuesto que se abrió desde «Entró» no se reconoce en el tablero (Diego, 2026-12-03).
//   Contexto  depende de la columna: en «Entró», qué pidió el dueño y quién; en «Sin responsable»
//             y «Sin próxima tarea», de qué servicio se trata; en «En marcha», la próxima tarea
//             con su responsable y su fecha (en rojo si ya se pasó) y cuántas más quedan; en
//             «Esperando a otro», a quién y hace cuántos días; en «Para cerrar», que todo está hecho.
//   Acción    la de su columna.
import Link from "next/link";
import type { CatalogoServicio, EquipoPersona, ServicioTableroItem, ServiciosTablero } from "@proges/contrato";
import { ChipEsperando } from "@/componentes/comunes/chip-esperando";
import { Fecha } from "@/componentes/comunes/fecha";
import { Insignia } from "@/componentes/ui/insignia";
import { Tarjeta } from "@/componentes/ui/tarjeta";
import { ETIQUETA_TIPO_SERVICIO } from "@/lib/etiquetas";
import { diaChile, haceCuanto } from "@/lib/formato";
import { cn } from "@/lib/utils";
import { AccionesDeTarjeta } from "./acciones-de-tarjeta";
import { IrALaTarjeta } from "./ir-a-la-tarjeta";

export type ColumnaDelTablero = keyof Omit<ServiciosTablero, "vista">;

const DE_QUE_SE_TRATA = (s: ServicioTableroItem) => `${s.nombre} · ${s.cliente.nombre}`;

function Contexto({ servicio, columna }: { servicio: ServicioTableroItem; columna: ColumnaDelTablero }) {
  switch (columna) {
    case "entro": {
      const pedido = servicio.pedido;
      return (
        <>
          {pedido ? (
            <span className="text-xs break-words text-soft">
              <b className="font-semibold text-fg">{pedido.pedidoPor.nombre}</b> · {pedido.cliente.nombre} · {haceCuanto(diaChile(pedido.creadoEl))}
              <span className="mt-0.5 line-clamp-3 block whitespace-pre-line">{pedido.descripcion}</span>
            </span>
          ) : (
            <span className="text-xs break-words text-soft">{DE_QUE_SE_TRATA(servicio)}</span>
          )}
          {servicio.esperando && <ChipEsperando esperando={servicio.esperando} />}
        </>
      );
    }
    case "sinResponsable":
      return (
        <>
          {servicio.responsable && servicio.porConfirmar ? (
            <span className="text-xs break-words text-soft">Lo lleva {servicio.responsable.nombre} · falta confirmar</span>
          ) : (
            <>
              <span className="text-xs break-words text-soft">{DE_QUE_SE_TRATA(servicio)}</span>
              {servicio.porConfirmar && <Insignia tono="warn">Por confirmar</Insignia>}
            </>
          )}
          {servicio.esperando && <ChipEsperando esperando={servicio.esperando} />}
        </>
      );
    case "sinProximaTarea":
      return (
        <span className="text-xs break-words text-soft">
          {DE_QUE_SE_TRATA(servicio)}
          {servicio.responsable && <> · lo lleva {servicio.responsable.nombre}</>}
        </span>
      );
    case "enMarcha": {
      const proxima = servicio.proximaTarea;
      if (!proxima) return <span className="text-xs break-words text-soft">{DE_QUE_SE_TRATA(servicio)}</span>;
      const otras = servicio.tareasPendientes - 1;
      return (
        <span className={cn("text-xs break-words", proxima.atrasada && "text-bad")}>
          <span className="font-bold">{proxima.que}</span>
          {proxima.responsable && <> · {proxima.responsable.nombre}</>}
          {proxima.vence ? (
            <>
              {" · "}
              <Fecha valor={proxima.vence} className="font-semibold" />
              {proxima.atrasada ? <span className="sr-only"> (atrasada)</span> : null}
            </>
          ) : null}
          {otras > 0 ? <span className={cn("ml-1", !proxima.atrasada && "text-soft")}>+{otras}</span> : null}
        </span>
      );
    }
    case "esperando":
      return <ChipEsperando esperando={servicio.esperando} />;
    case "paraCerrar":
      return (
        <span className="text-xs break-words text-soft">
          Todo hecho · {servicio.responsable ? `lo lleva ${servicio.responsable.nombre}` : DE_QUE_SE_TRATA(servicio)}
        </span>
      );
  }
}

export function TarjetaDeServicio({
  servicio,
  columna,
  personas,
  catalogo,
  resaltada = false,
}: {
  servicio: ServicioTableroItem;
  columna: ColumnaDelTablero;
  personas: EquipoPersona[];
  catalogo: CatalogoServicio[];
  /** La que se acaba de abrir, enlazar o aceptar: se marca y se trae a la vista. */
  resaltada?: boolean;
}) {
  // Cada servicio sale una sola vez en el tablero, así que su id basta para que este no se repita.
  const tituloId = `tarjeta-${servicio.id}`;
  return (
    <Tarjeta tono="item" className={cn("relative gap-1 bg-card hover:border-ink", resaltada && "border-ok ring-2 ring-ok/30")}>
      {resaltada && (
        <>
          <Insignia tono="ok" className="self-start">
            Quedó aquí
          </Insignia>
          <IrALaTarjeta idDelTitulo={tituloId} />
        </>
      )}
      {/* El foco se ve como un anillo alrededor de toda la tarjeta (el ::after que la cubre). */}
      <Link
        id={tituloId}
        href={`/servicios/${servicio.id}`}
        className="rounded-[10px] text-[13px] font-bold break-words outline-none after:absolute after:inset-0 after:rounded-[10px] focus-visible:after:ring-2 focus-visible:after:ring-ink/40"
      >
        {ETIQUETA_TIPO_SERVICIO[servicio.tipo]} · {servicio.propiedad.direccion}
        {servicio.numeroOrden && (
          <>
            {" "}
            <span className="font-mono text-[11px] font-normal text-soft">{servicio.numeroOrden}</span>
          </>
        )}
      </Link>
      <Contexto servicio={servicio} columna={columna} />
      <AccionesDeTarjeta servicio={servicio} columna={columna} personas={personas} catalogo={catalogo} tituloId={tituloId} />
    </Tarjeta>
  );
}
