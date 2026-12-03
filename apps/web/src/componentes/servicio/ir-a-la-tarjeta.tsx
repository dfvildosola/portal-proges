"use client";
// Lleva la vista hasta la tarjeta que se acaba de abrir, enlazar o aceptar en el tablero.
//
// Diego, 2026-12-03: al abrir el S00053 «desapareció la tarjeta». Se había ido al final de «Sin
// responsable», que pone primero lo más antiguo, entre 30 tarjetas. Es como cuando el mozo te
// cambia de mesa: hay que mostrarte adónde. Al llegar con `?nuevo=<id>`, el tablero marca esa
// tarjeta y este componente la trae a la vista. Después saca `nuevo` de la dirección, para que al
// recargar no vuelva a saltar.
import { useEffect } from "react";

// Cuánto rato se sigue la tarjeta mientras la página termina de cargar.
const SEGUIR_MS = 10_000;

export function IrALaTarjeta({ idDelTitulo }: { idDelTitulo: string }) {
  useEffect(() => {
    const llevar = (behavior: ScrollBehavior) =>
      document.getElementById(idDelTitulo)?.scrollIntoView({ behavior, block: "center", inline: "center" });
    llevar("smooth");

    const url = new URL(window.location.href);
    if (url.searchParams.has("nuevo")) {
      url.searchParams.delete("nuevo");
      window.history.replaceState(window.history.state, "", url);
    }

    // Lo de Odoo, en «Entró», carga después; en el celular va arriba, así que al llegar empuja la
    // tarjeta fuera de la vista. Mientras la persona no se mueva, cada vez que la página cambia de
    // alto se vuelve a traer. Apenas toca, desliza o usa el teclado, se le deja tranquila.
    let quieta = true;
    const seMovio = () => {
      quieta = false;
    };
    const observador = new ResizeObserver(() => {
      if (quieta) llevar("auto");
    });
    observador.observe(document.body);
    const eventos = ["wheel", "touchstart", "keydown", "mousedown"] as const;
    for (const e of eventos) window.addEventListener(e, seMovio, { passive: true });
    const fin = window.setTimeout(() => observador.disconnect(), SEGUIR_MS);
    return () => {
      observador.disconnect();
      window.clearTimeout(fin);
      for (const e of eventos) window.removeEventListener(e, seMovio);
    };
  }, [idDelTitulo]);
  return null;
}
