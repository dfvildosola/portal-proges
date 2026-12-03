# 0018 — El presupuesto de venta de Odoo en todo servicio, con su estado

Fecha: 2026-12-01 · Estado: aceptada por Diego (a, b, c y d, en el chat del 2026-12-01). Amplía los ADR 0012 (un proyecto lleva 0 o 1 orden) y 0014 (la orden de una obra).

## Contexto

Diego preguntó si el portal se podía vincular con los presupuestos de venta de Odoo de los servicios y las comisiones, no solo los de una obra. Lo dijo así: «en el fondo el portal es para gestionar los trabajos; lo que ya está facturado se entiende que está terminado».

En Odoo, un **presupuesto** y una **orden** son el mismo papel, con el mismo folio (S00047). Es como una cotización a la que se le pone el timbre «aprobada»: primero es un borrador, después se le manda al dueño, y cuando el dueño la aprueba queda confirmada. El folio no cambia en ningún paso.

Lo que había el 2026-12-01 en Odoo (79 órdenes, leídas sin tocar nada):

- **Hay 9 presupuestos abiertos**: 8 en borrador y 1 enviado. El S00086 (Agustinas 715, depto 708, cuyo dueño es Inversiones Monjitas 550) se creó ese mismo día.
- **Las comisiones de corretaje (SC-600) están en unas 35 órdenes**, y casi todas se facturan apenas se cierra el negocio. El trabajo que gana la comisión (visitas, ofertas, negociación) es el mismo servicio de venta o arriendo.
- **Muchas órdenes mezclan familias**: la S00030 lleva comisión, investigación de títulos y aseo.
- **La cuenta analítica (el código de la propiedad) está en cada línea**, no en la cabecera de la orden. El portal la buscaba en la cabecera, que siempre viene vacía, así que el aviso «calza con esta propiedad» nunca funcionaba. 70 de las 79 órdenes la traen en sus líneas, y 4 traen varias cuentas, porque cubren varias unidades.

Hasta acá, el portal solo dejaba enlazar la orden en un servicio de tipo Obra, no guardaba en qué estado estaba, y una orden cancelada dejaba trabado al servicio.

## Decisión

1. **Todo servicio puede llevar su orden de Odoo**, no solo la obra, con el mismo camino de siempre: número, Revisar, Enlazar. En una obra las líneas siguen siendo partidas con avance y recepción. En los demás servicios son **una lista para leer** (d): las etapas y tareas del servicio ya dicen cómo va. Esto deja de lado, por ahora, las «casillas para marcar» que imaginaba el ADR 0012. (Desde el ADR 0019, cada línea se puede volver una tarea del servicio.)
2. **Una orden se enlaza a un solo servicio** (b), el principal, aunque traiga líneas de otras familias. Las otras líneas se ven dentro de él. Sigue la regla del ADR 0012: un proyecto lleva 0 o 1 orden. La base lo asegura con un índice único, aunque dos personas la enlacen en el mismo instante: si no, lo cobrado se contaría dos veces.
3. **El portal guarda en qué está la orden**: presupuesto (borrador), enviado, confirmada o cancelada. También guarda si está facturada: nada, por facturar o facturada entera. «Volver a traer la orden» trae los dos de nuevo. Las órdenes que ya estaban enlazadas antes de este cambio quedan como presupuesto hasta que alguien las vuelve a traer: si no se sabe en qué están, es mejor que el dueño no las vea a que vea «Aprobado» en algo que no aprobó. Se guardan como una foto con su fecha («traída de Odoo hace 2 días»), igual que el total: el número vive en Odoo y el portal muestra cuándo lo miró.
4. **El dueño ve el presupuesto solo cuando se le envió o ya está confirmado** (a): el número, el estado, el total y lo que incluye, sin el precio de cada línea. Un borrador todavía no es una oferta, y uno cancelado no le sirve. En una obra pasa lo mismo: con la orden en borrador, el dueño no ve ni la orden ni sus partidas.
5. **Una orden cancelada en Odoo se puede desenlazar.** Se borran el enlace y sus líneas, pero solo si ninguna línea tiene trabajo encima: avance, recepción, maestro, fotos o presupuesto de maestro. Si lo tiene, el portal se niega y dice por qué. Una orden que no está cancelada no se desenlaza.
6. **La cuenta analítica se lee de las líneas.** Si alguna de las cuentas de la orden calza con la propiedad, «calza». Si la propiedad todavía no tiene su cuenta y la orden trae una sola, queda guardada.
7. **Repartir muestra los presupuestos y órdenes vivos que no tienen servicio** (c). (Desde el ADR 0019 van en la columna «Entró» del tablero, y solo los enviados y confirmados.) Vivo es lo que no está cancelado ni facturado entero: lo facturado ya está terminado. Cada uno trae la propiedad sugerida por su cuenta analítica. Desde ahí se enlaza a un servicio abierto de esa propiedad o se abre uno nuevo, siempre pasando por Revisar y Enlazar, porque el equipo confirma. (Desde el ajuste del ADR 0019, del 2026-12-03, abrir el servicio y enlazar la orden es un solo toque en la tarjeta: confirmar la propiedad y el tipo ahí ya es la revisión del equipo. La regla de esta decisión b no cambia: una orden, un servicio.) Las órdenes viejas ya facturadas no aparecen, pero se pueden enlazar a mano desde la ficha.
8. **Solo una orden confirmada cuenta como plata cobrada.** Esto vale para lo cobrado y el margen de la ficha de la propiedad, la pestaña de reparaciones y Resultados. Un presupuesto, aunque ya se haya enviado, todavía no es una venta. En la pestaña de reparaciones el dueño ve solo las líneas de la orden aprobada y las anotadas a mano. El panel de una obra sí muestra el margen con la orden en presupuesto, porque ahí se ve su estado al lado: es el margen que tendría si el dueño la aprueba.

## Alternativas descartadas

- **Repartir una orden entre varios servicios** (cada uno con sus líneas). Calza con órdenes como la S00030, pero obliga a decidir línea por línea y complica saber cuándo termina cada cosa. Si en el uso aparecen muchas órdenes así, se revisa.
- **Mostrar en Repartir todas las órdenes sin servicio**, incluidas las facturadas. Serían unas 55 viejas que nadie va a enlazar y taparían las 20 que importan.
- **Que el dueño vea también los borradores.** Vería números que todavía pueden cambiar sin que nadie se los haya ofrecido.
- **Leer el estado de Odoo cada vez que se mira la ficha**, sin guardarlo. Sería siempre exacto, pero cada ficha y la lista del dueño dependerían de que Odoo responda. Se guarda la foto con su fecha, como el total.

## Lo que queda fuera (y qué lo gatilla)

- **Casillas para marcar las líneas de un servicio suelto:** cuando en el uso se vea que las etapas y tareas no bastan para seguir un servicio con varias líneas.
- **Cerrar solo un servicio cuando su orden queda facturada entera:** hoy el portal lo muestra («Facturada») y una persona lo cierra. Se revisa cuando cerrar a mano canse.
- **Poner al día todas las órdenes enlazadas de una vez** (todas las noches, por ejemplo): cuando apretar «Actualizar» servicio por servicio no alcance.
- **Escribir en Odoo** (crear el presupuesto desde el portal o marcarle la cuenta analítica): sigue fuera, como en el ADR 0014.
