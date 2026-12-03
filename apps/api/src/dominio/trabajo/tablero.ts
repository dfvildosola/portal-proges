// El tablero de servicios: los abiertos en seis columnas que se calculan solas, de izquierda a
// derecha según cuánto falta para tenerlos andando. Funciones puras; nadie mueve una tarjeta a mano.
//
//   ENTRÓ            un pedido del dueño que el equipo todavía no acepta ni rechaza (porRevisar).
//   SIN RESPONSABLE  nadie lo lleva, o se dedujo de la carga inicial y nadie lo confirma
//                    (porConfirmar).
//   ESPERANDO        ya tiene responsable y se espera a alguien de afuera (conservador, notaría,
//                    maestro…), aunque tenga tareas pendientes.
//   EN MARCHA        ya tiene responsable, no se espera a nadie y hay tareas pendientes.
//   PARA CERRAR      ya tiene responsable, no se espera a nadie, tuvo tareas y todas están hechas:
//                    falta cerrarlo.
//   SIN PRÓXIMA TAREA ya tiene responsable, no se espera a nadie y nunca tuvo tareas: nadie sabe
//                    qué sigue.
// La primera regla que calza manda, en ese orden: un servicio sin responsable no tiene a quién
// tocarle la pelota. La tarea «Revisar y repartir» no cuenta como pendiente ni como hecha: si
// contara como hecha, un pedido recién aceptado caería en «Para cerrar».
import type { ServicioTableroItem } from "@proges/contrato";

// Desde cuántos días de espera un servicio se considera «trabado» (Inicio de la jefatura).
export const DIAS_TRABADO = 10;

export type GrupoDelTablero = "entro" | "sinResponsable" | "sinProximaTarea" | "enMarcha" | "esperando" | "paraCerrar";

// Un servicio es «nuevo» mientras nadie lo ha tomado: un pedido del dueño sin aceptar, uno de la
// carga inicial sin confirmar, o uno sin responsable. Son las columnas «Entró» y «Sin responsable»
// juntas, y la misma regla usan la lista de propiedades y la ficha, para que ninguna pantalla diga
// otra cosa.
export function esNuevo(s: { porRevisar: boolean; porConfirmar: boolean; sinResponsable: boolean }): boolean {
  return s.porRevisar || s.porConfirmar || s.sinResponsable;
}

export function grupoDelTablero(s: {
  porRevisar: boolean;
  porConfirmar: boolean;
  sinResponsable: boolean;
  esperando: boolean;
  tareasPendientes: number;
  tareasTotal: number;
}): GrupoDelTablero {
  if (s.porRevisar) return "entro";
  if (s.porConfirmar || s.sinResponsable) return "sinResponsable";
  if (s.esperando) return "esperando";
  if (s.tareasPendientes > 0) return "enMarcha";
  return s.tareasTotal > 0 ? "paraCerrar" : "sinProximaTarea";
}

// `tareasTotal` cuenta las hechas y las pendientes, sin la tarea «Revisar y repartir»: sirve solo
// para distinguir «nunca tuvo tareas» de «todas hechas»; no sale hacia la web.
export type FilaDeTablero = { tareasTotal: number; item: ServicioTableroItem };

export type TableroAgrupado = {
  entro: ServicioTableroItem[];
  sinResponsable: ServicioTableroItem[];
  sinProximaTarea: ServicioTableroItem[];
  enMarcha: ServicioTableroItem[];
  esperando: ServicioTableroItem[];
  paraCerrar: ServicioTableroItem[];
};

const masAntiguoPrimero = (a: ServicioTableroItem, b: ServicioTableroItem) => a.abiertoEl.localeCompare(b.abiertoEl);

// Por el vencimiento de la próxima tarea: las atrasadas vencen antes que hoy, así que quedan
// primero por la fecha misma; las que no tienen fecha, al final. A igual fecha, el más antiguo.
function porProximaTarea(a: ServicioTableroItem, b: ServicioTableroItem): number {
  const fa = a.proximaTarea?.vence ?? null;
  const fb = b.proximaTarea?.vence ?? null;
  if (fa && fb) return fa.localeCompare(fb) || masAntiguoPrimero(a, b);
  if (fa) return -1;
  if (fb) return 1;
  return masAntiguoPrimero(a, b);
}

// Reparte las filas en las seis columnas. Cada una sale ordenada: los más antiguos primero, salvo
// «En marcha» (por la próxima tarea) y «Esperando» (los que más esperan arriba).
export function agruparTablero(filas: readonly FilaDeTablero[]): TableroAgrupado {
  const grupos: TableroAgrupado = {
    entro: [],
    sinResponsable: [],
    sinProximaTarea: [],
    enMarcha: [],
    esperando: [],
    paraCerrar: [],
  };
  for (const { tareasTotal, item } of filas) {
    const grupo = grupoDelTablero({
      porRevisar: item.porRevisar,
      porConfirmar: item.porConfirmar,
      sinResponsable: item.responsable === null,
      esperando: item.esperando !== null,
      tareasPendientes: item.tareasPendientes,
      tareasTotal,
    });
    grupos[grupo].push(item);
  }
  grupos.entro.sort(masAntiguoPrimero);
  grupos.sinResponsable.sort(masAntiguoPrimero);
  grupos.sinProximaTarea.sort(masAntiguoPrimero);
  grupos.paraCerrar.sort(masAntiguoPrimero);
  grupos.enMarcha.sort(porProximaTarea);
  grupos.esperando.sort((a, b) => (b.esperando?.dias ?? 0) - (a.esperando?.dias ?? 0) || masAntiguoPrimero(a, b));
  return grupos;
}

// Los que nadie ha tomado: «Entró» y «Sin responsable» juntas, «Entró» primero.
export function nuevos(g: TableroAgrupado): ServicioTableroItem[] {
  return [...g.entro, ...g.sinResponsable];
}

// Los abiertos menos los pedidos del dueño que todavía no se aceptan (esos aún no son un servicio
// en curso). Es la cifra «servicios en curso» del Inicio.
export function enCurso(g: TableroAgrupado): number {
  return (
    g.sinResponsable.length + g.sinProximaTarea.length + g.enMarcha.length + g.esperando.length + g.paraCerrar.length
  );
}

// Los servicios esperando hace más de DIAS_TRABADO días.
export function esperandoMasDeLoNormal(items: readonly ServicioTableroItem[]): ServicioTableroItem[] {
  return items.filter((i) => (i.esperando?.dias ?? 0) > DIAS_TRABADO);
}

// Todo lo que espera a alguien de afuera, esté en la columna que esté. Un servicio por confirmar o
// sin responsable va a «Sin responsable» (o un pedido a «Entró»), pero igual puede llevar días
// esperando al conservador: si se mirara solo la columna «Esperando», esa espera no saldría en
// «Trabado» ni en las cifras del Inicio. (Las demás columnas no tienen espera, por definición.)
// Los que más esperan, primero.
export function conEspera(g: TableroAgrupado): ServicioTableroItem[] {
  return [...g.esperando, ...nuevos(g).filter((i) => i.esperando !== null)].sort(
    (a, b) => (b.esperando?.dias ?? 0) - (a.esperando?.dias ?? 0),
  );
}
