"use client";
// El botón principal de una tarjeta del tablero. Las columnas no se arrastran: salen del estado del
// servicio, así que cada acción cambia ese estado y la tarjeta cambia de columna sola cuando la
// acción revalida /servicios. Una acción por tarjeta, a un toque y sin preguntas de «¿seguro?»:
//   Entró           «Aceptar» y «Rechazar» el pedido del dueño, ahí mismo.
//   Sin responsable un selector «¿Quién lo lleva?» que guarda al elegir (elegir ya lo confirma). Si
//                   ya tiene responsable pero falta confirmarlo (viene de la carga inicial), «Confirmar».
//   Sin próxima tarea «Nueva tarea»: qué, quién (por defecto el responsable) y para cuándo.
//   En marcha       «Esperamos a…», discreto: lo principal es la tarea que se muestra.
//   Esperando       «Ya respondió»: deja de esperar, con un toque.
//   Para cerrar     «Cerrar»: lleva a la ficha, donde se pide el motivo.
import Link from "next/link";
import { Plus } from "lucide-react";
import { useState, useTransition } from "react";
import type { CatalogoServicio, EquipoPersona, ServicioTableroItem } from "@proges/contrato";
import { ErrorDeFormulario } from "@/componentes/comunes/error-de-formulario";
import { AccionesDePedido } from "@/componentes/tablero/pedido-por-revisar";
import { ConfirmarServicio } from "@/componentes/servicio/confirmar-servicio";
import { FormularioDeTarea } from "@/componentes/tareas/formulario-de-tarea";
import { Boton, estiloBoton } from "@/componentes/ui/boton";
import { Dialogo, DialogoContenido, DialogoDisparador, DialogoTitulo } from "@/componentes/ui/dialogo";
import { yaNoEsperamos } from "@/app/(equipo)/servicios/[id]/acciones";
import { CambiarEspera } from "./cambiar-espera";
import { CambiarResponsable } from "./cambiar-responsable";
import type { ColumnaDelTablero } from "./tarjeta-de-servicio";

// «Ya respondió»: un toque y deja de esperar. Si la API lo rechaza, el mensaje queda debajo.
function YaRespondio({ servicioId }: { servicioId: string }) {
  const [error, setError] = useState<string | null>(null);
  const [pendiente, empezar] = useTransition();

  function alTocar() {
    setError(null);
    empezar(async () => {
      const resultado = await yaNoEsperamos(servicioId);
      if (!resultado.ok) setError(resultado.error);
    });
  }

  return (
    <div className="flex flex-col gap-1">
      <Boton tamano="compacto" onClick={alTocar} disabled={pendiente}>
        {pendiente ? "Guardando…" : "Ya respondió"}
      </Boton>
      <ErrorDeFormulario mensaje={error} />
    </div>
  );
}

// «Nueva tarea»: el formulario de tareas de siempre, con el responsable del servicio ya elegido.
function NuevaTareaDelServicio({ servicio, personas }: { servicio: ServicioTableroItem; personas: EquipoPersona[] }) {
  const [abierto, setAbierto] = useState(false);
  return (
    <Dialogo open={abierto} onOpenChange={setAbierto}>
      <DialogoDisparador render={<Boton tamano="compacto" />}>
        <Plus aria-hidden /> Nueva tarea
      </DialogoDisparador>
      <DialogoContenido>
        <DialogoTitulo>Nueva tarea</DialogoTitulo>
        <p className="text-sm text-soft">
          {servicio.nombre} · {servicio.propiedad.direccion}
        </p>
        <FormularioDeTarea
          servicioId={servicio.id}
          personas={personas}
          responsablePorDefecto={servicio.responsable?.id ?? ""}
          alExito={() => setAbierto(false)}
        />
      </DialogoContenido>
    </Dialogo>
  );
}

type Datos = {
  servicio: ServicioTableroItem;
  columna: ColumnaDelTablero;
  personas: EquipoPersona[];
  catalogo: CatalogoServicio[];
};

// Qué va según la columna; null si no hay nada (así no se dibuja una fila vacía).
function accionesSegunColumna({ servicio, columna, personas, catalogo }: Datos): React.ReactNode {
  switch (columna) {
    case "entro":
      return servicio.pedido ? <AccionesDePedido pedido={servicio.pedido} catalogo={catalogo} personas={personas} /> : null;
    case "sinResponsable": {
      const selector = (
        <CambiarResponsable
          servicioId={servicio.id}
          responsableId={servicio.responsable?.id ?? null}
          personas={personas}
          deshabilitado={false}
          compacto
          vacio="¿Quién lo lleva?"
          etiqueta="¿Quién lleva este servicio?"
          className="min-w-0 flex-1"
        />
      );
      // Ya tiene a alguien pero falta confirmarlo: «Confirmar» a un toque. Elegir a otra persona en
      // el selector también lo confirma (la API lo hace al cambiar el responsable).
      if (servicio.responsable && servicio.porConfirmar) {
        return (
          <>
            <ConfirmarServicio servicioId={servicio.id} compacto />
            {selector}
          </>
        );
      }
      return selector;
    }
    case "sinProximaTarea":
      return <NuevaTareaDelServicio servicio={servicio} personas={personas} />;
    case "enMarcha":
      return <CambiarEspera servicioId={servicio.id} esperando={servicio.esperando} variante="contorno" compacto texto="Esperamos a…" />;
    case "esperando":
      return <YaRespondio servicioId={servicio.id} />;
    case "paraCerrar":
      return (
        <Link href={`/servicios/${servicio.id}`} className={estiloBoton({ variante: "principal", tamano: "compacto" })}>
          Cerrar
        </Link>
      );
  }
}

// `relative z-10` pone la fila encima del enlace que cubre la tarjeta, para que tocar un botón no
// abra la ficha. La fila misma deja pasar los clics (`pointer-events-none`) y solo sus controles
// los toman: así, tocar el espacio libre al lado de un botón sigue abriendo la ficha.
// `tituloId`: el id del título de la tarjeta. Los controles se agrupan con ese nombre, para que un
// lector de pantalla diga de qué servicio es cada botón.
export function AccionesDeTarjeta({ tituloId, ...props }: Datos & { tituloId: string }) {
  const contenido = accionesSegunColumna(props);
  if (!contenido) return null;
  return (
    <div
      role="group"
      aria-labelledby={tituloId}
      className="pointer-events-none relative z-10 mt-1.5 flex flex-wrap items-start gap-2 [&>*]:pointer-events-auto"
    >
      {contenido}
    </div>
  );
}
