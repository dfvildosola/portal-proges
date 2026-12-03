"use client";
// Los dos botones de un pedido del dueño en la tarjeta de «Entró»: «Aceptar» y «Rechazar».
// Aceptar abre una ventana con lo mínimo que pide la API (qué servicio del catálogo y quién lo
// lleva); rechazar pide el motivo, que ve quien hizo el pedido. Si otra persona lo revisó antes,
// la API avisa y el mensaje aparece en la ventana. No hay preguntas de «¿seguro?».
import { useState } from "react";
import type { CatalogoServicio, EquipoPersona, PedidoEquipo } from "@proges/contrato";
import { CampoFormulario } from "@/componentes/comunes/campo-formulario";
import { ErrorDeFormulario } from "@/componentes/comunes/error-de-formulario";
import { AreaTexto } from "@/componentes/ui/area-texto";
import { Boton } from "@/componentes/ui/boton";
import { Dialogo, DialogoCerrar, DialogoContenido, DialogoDisparador, DialogoPie, DialogoTitulo } from "@/componentes/ui/dialogo";
import { Select } from "@/componentes/ui/select";
import { ETIQUETA_TIPO_SERVICIO } from "@/lib/etiquetas";
import { useFormulario } from "@/lib/usar-formulario";
import { aceptarPedido, rechazarPedido } from "./acciones";
import { OpcionesDePersonas } from "./opciones-de-personas";

function Resumen({ pedido }: { pedido: PedidoEquipo }) {
  return (
    <p className="text-sm text-soft">
      {ETIQUETA_TIPO_SERVICIO[pedido.tipo]} · {pedido.propiedad.direccion} · {pedido.cliente.nombre}
    </p>
  );
}

function Aceptar({ pedido, catalogo, personas }: { pedido: PedidoEquipo; catalogo: CatalogoServicio[]; personas: EquipoPersona[] }) {
  const [abierto, setAbierto] = useState(false);
  const { formProps, pendiente, errorGeneral, errorDe } = useFormulario(aceptarPedido, { alExito: () => setAbierto(false) });
  // Solo los servicios del catálogo que se pueden ofrecer para el tipo que pidió el cliente. Si
  // hay uno solo, ya sale elegido: un campo menos que tocar.
  const opciones = catalogo.filter((s) => s.tipos.includes(pedido.tipo));
  const unico = opciones.length === 1 ? (opciones[0]?.id ?? "") : "";
  return (
    <Dialogo open={abierto} onOpenChange={setAbierto}>
      <DialogoDisparador render={<Boton tamano="compacto" />}>Aceptar</DialogoDisparador>
      <DialogoContenido>
        <DialogoTitulo>Aceptar el pedido</DialogoTitulo>
        <form {...formProps} className="flex flex-col gap-3">
          <input type="hidden" name="pedidoId" value={pedido.id} />
          <Resumen pedido={pedido} />
          <p className="text-[13px] whitespace-pre-line">{pedido.descripcion}</p>
          <CampoFormulario etiqueta="Servicio del catálogo" error={errorDe("servicioId")}>
            <Select name="servicioId" defaultValue={unico} required>
              <option value="" disabled>
                Elige el servicio…
              </option>
              {opciones.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.codigo} · {s.nombre}
                </option>
              ))}
            </Select>
          </CampoFormulario>
          <CampoFormulario etiqueta="Quién lo lleva" error={errorDe("responsableId")}>
            <Select name="responsableId" defaultValue="">
              <OpcionesDePersonas personas={personas} sinNadie="Sin responsable por ahora" />
            </Select>
          </CampoFormulario>
          <CampoFormulario etiqueta="Nota para quien lo lleva (opcional)" error={errorDe("nota")}>
            <AreaTexto name="nota" rows={2} />
          </CampoFormulario>
          <ErrorDeFormulario mensaje={errorGeneral} />
          <DialogoPie>
            <DialogoCerrar render={<Boton variante="contorno" />}>Cancelar</DialogoCerrar>
            <Boton type="submit" disabled={pendiente}>
              {pendiente ? "Aceptando…" : "Aceptar pedido"}
            </Boton>
          </DialogoPie>
        </form>
      </DialogoContenido>
    </Dialogo>
  );
}

function Rechazar({ pedido }: { pedido: PedidoEquipo }) {
  const [abierto, setAbierto] = useState(false);
  const { formProps, pendiente, errorGeneral, errorDe } = useFormulario(rechazarPedido, { alExito: () => setAbierto(false) });
  return (
    <Dialogo open={abierto} onOpenChange={setAbierto}>
      <DialogoDisparador render={<Boton variante="peligro" tamano="compacto" />}>Rechazar</DialogoDisparador>
      <DialogoContenido>
        <DialogoTitulo>Rechazar el pedido</DialogoTitulo>
        <form {...formProps} className="flex flex-col gap-3">
          <input type="hidden" name="pedidoId" value={pedido.id} />
          <Resumen pedido={pedido} />
          <p className="text-sm text-soft">El motivo lo ve quien hizo el pedido.</p>
          <CampoFormulario etiqueta="Por qué se rechaza" error={errorDe("motivo")}>
            <AreaTexto name="motivo" required />
          </CampoFormulario>
          <ErrorDeFormulario mensaje={errorGeneral} />
          <DialogoPie>
            <DialogoCerrar render={<Boton variante="contorno" />}>Cancelar</DialogoCerrar>
            <Boton type="submit" variante="peligro" disabled={pendiente}>
              {pendiente ? "Rechazando…" : "Rechazar pedido"}
            </Boton>
          </DialogoPie>
        </form>
      </DialogoContenido>
    </Dialogo>
  );
}

export function AccionesDePedido({
  pedido,
  catalogo,
  personas,
}: {
  pedido: PedidoEquipo;
  catalogo: CatalogoServicio[];
  personas: EquipoPersona[];
}) {
  return (
    <>
      <Aceptar pedido={pedido} catalogo={catalogo} personas={personas} />
      <Rechazar pedido={pedido} />
    </>
  );
}
