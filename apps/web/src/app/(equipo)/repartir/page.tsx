// Repartir: las tareas de la semana por persona (hoy a 7 días), para decidir quién hace qué. Lo
// demás que antes vivía aquí (los pedidos, los presupuestos de Odoo y los servicios sin
// responsable) pasó al tablero de Servicios (ADR 0019). Aquí solo se piden la semana, el equipo
// y los servicios abiertos, que el botón «Nueva tarea» ofrece para elegir.
import type { Metadata } from "next";
import type { EquipoRespuesta, ServiciosTablero, TareasRespuesta } from "@proges/contrato";
import { EncabezadoDePagina } from "@/componentes/comunes/encabezado-de-pagina";
import { Seccion } from "@/componentes/comunes/seccion";
import { pedir } from "@/lib/api";
import { fechaDelDia, hoyChile } from "@/lib/formato";
import { DialogoNuevaTarea } from "./dialogo-nueva-tarea";
import { TableroDeTareas } from "./tablero-de-tareas";

type TareasSemana = Extract<TareasRespuesta, { vista: "semana" }>;

export const metadata: Metadata = { title: "Repartir" };

export default async function Pagina() {
  const [semana, tablero, equipo] = await Promise.all([
    pedir<TareasSemana>("/v1/tareas", { consulta: { vista: "semana" } }),
    pedir<ServiciosTablero>("/v1/servicios", { consulta: { vista: "tablero" } }),
    pedir<EquipoRespuesta>("/v1/equipo"),
  ]);

  const personas = equipo.items;
  // Una tarea nueva puede ir en cualquier servicio abierto, salvo en un pedido que todavía no se
  // acepta (ese servicio aún no existe de verdad: primero se acepta, en «Entró»).
  const abiertos = [
    ...tablero.sinResponsable,
    ...tablero.sinProximaTarea,
    ...tablero.enMarcha,
    ...tablero.esperando,
    ...tablero.paraCerrar,
  ].filter((s) => !s.porRevisar);
  const hoy = hoyChile();

  return (
    <div className="flex flex-col gap-5">
      <EncabezadoDePagina titulo="Repartir" subtitulo={`Tareas de hoy a 7 días · hoy es ${fechaDelDia(hoy)}`}>
        <DialogoNuevaTarea servicios={abiertos} personas={personas} />
      </EncabezadoDePagina>

      <Seccion titulo="Tareas de la semana por persona">
        <TableroDeTareas semana={semana} personas={personas} hoy={hoy} />
      </Seccion>
    </div>
  );
}
