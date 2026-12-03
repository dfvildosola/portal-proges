# 0019 — El tablero del proceso: un servicio avanza solo por seis columnas

Fecha: 2026-12-03 · Estado: aceptada por Diego (plan «El tablero del proceso», versión 1: d1 b, d2 a, sin supuestos marcados). Cambia el tablero de «Servicios» y la página «Repartir» del ADR 0013, y usa la orden de todo servicio del ADR 0018.

## Contexto

Diego, 2026-12-01: «no me queda claro cómo se gestiona el proceso. quizás hacer una especie de kanban». En la página «Quién hace qué» contó cómo funciona hoy en Proges: el reparto no queda en ninguna parte, el avance se sabe porque se llaman, y ante el dueño responde quien lleva el servicio.

Hasta acá el portal tenía dos lugares que se pisaban:

- **«Servicios»**, un tablero de cuatro columnas: Nuevo, Nos toca, Esperando y Por entregar.
- **«Repartir»**, una página con los pedidos del dueño, los presupuestos de Odoo sin servicio, los servicios sin responsable y la semana de cada persona.

Ninguno de los dos decía qué servicio estaba parado porque nadie sabía qué seguía.

Al aprobar el plan, Diego agregó: «La idea es que el KANBAN sea sencillo y directo. sin muchas cosas q lo bloqueen.»

## Decisión

1. **Un solo tablero, en «Servicios», con seis columnas:** Entró, Sin responsable, Sin próxima tarea, En marcha, Esperando a otro y Para cerrar.
   - Es como el tablero de corcho de una oficina, pero las tarjetas no se mueven con la mano. Cada tarjeta se ubica sola según lo que pasa en el servicio: elegir responsable, crear una tarea, marcarla hecha, esperar a alguien.
   - No existe ninguna forma de mover una tarjeta a mano. Así, el tablero nunca miente.
2. **La columna se calcula en la API, en este orden:**
   1. Un pedido del dueño que nadie ha aceptado va en **Entró**.
   2. Un servicio sin responsable, o «por confirmar» (de la carga inicial), va en **Sin responsable**.
   3. Uno que espera a otro va en **Esperando a otro**, aunque tenga tareas pendientes.
   4. Uno con tareas pendientes va en **En marcha**.
   5. Uno que tuvo tareas y las tiene todas hechas va en **Para cerrar**.
   6. Uno que nunca tuvo tareas va en **Sin próxima tarea**.

   Las tareas «Revisar y repartir» que crea un pedido aceptado no cuentan: si contaran, un pedido recién aceptado caería en «Para cerrar».
3. **En «Entró» también van los presupuestos de Odoo sin servicio, solo los enviados y los confirmados (d1).** Un borrador todavía no es trabajo. Esa parte de la columna tiene su propia espera, así que un Odoo lento no frena el tablero.
4. **Cada tarjeta lleva un título, una línea de contexto y una sola acción, a un toque:**
   - **Entró:** aceptar o rechazar el pedido, o abrir el servicio del presupuesto.
   - **Sin responsable:** elegir quién lo lleva.
   - **Sin próxima tarea:** crear la tarea.
   - **En marcha:** la próxima tarea y de quién es.
   - **Esperando a otro:** «Ya respondió».
   - **Para cerrar:** ir a cerrarlo.

   No hay diálogos de confirmación.
5. **Elegir responsable a un servicio «por confirmar» también lo confirma.** Antes eran dos pasos. Que alguien lo tome ya dice que el servicio es real.
6. **Las líneas del presupuesto se pueden volver tareas.** En la tarjeta del presupuesto de un servicio que no es obra, cada línea sin tarea abierta trae una casilla. Las marcadas se crean de una vez, con su responsable (por defecto, el del servicio) y su fecha.
   - Una línea no puede tener dos tareas abiertas. La base lo cuida aunque dos personas lo hagan a la vez.
   - Al desenlazar la orden, las tareas se quedan, porque son trabajo hecho o por hacer.
   - En una obra no se ofrece esto: sus partidas ya tienen avance, maestro y recepción.
7. **El responsable del servicio responde por todo.** En «Hoy» ve, debajo de lo suyo, «De mis servicios»: las tareas de otras personas en los servicios que lleva, con las atrasadas arriba. «Hoy» entra al menú del computador.
8. **«Repartir» queda solo con la semana de cada persona.** Lo demás que tenía pasó al tablero.
9. **El Inicio se queda (d2)** y cuenta con las columnas nuevas: «nuevos» es lo que entró más lo que no tiene responsable.

10. **Un presupuesto de Odoo se abre como un servicio, con sus líneas adentro, de un toque y sin salir del tablero** (ajuste del 2026-12-03, antes de mezclar).
    - Diego, al ver el tablero: «nosotros debemos gestionar los servicios ofrecidos dentro de un presupuesto. si abro un servicio el presupuesto sigue ahí… No me gusta q cuando abro un servicio me lleve a la pagina del servicio». Antes, «Abrir servicio» creaba el servicio y mandaba a la ficha a revisar y enlazar la orden; mientras tanto el presupuesto seguía en «Entró».
    - Ahora la tarjeta del presupuesto abre el servicio y le enlaza la orden en una sola operación de la base (todo o nada), y se queda en el tablero: la tarjeta pasa a «Sin responsable». «Enlazar a» un servicio que ya existe también se hace ahí mismo.
    - **El tipo lo sugieren las líneas.** Cada línea cuenta para el tipo de su familia de códigos (RR → Obra, ADMP → Administración, NV → Venta, IRP → Inspección, ET → Evaluación, y la comisión SC-600, que en el catálogo es «de corretaje arriendo», → Arriendo); gana el tipo que más suma, y se puede cambiar en la tarjeta. Es como leer una cotización: si 58 de 60 ítems son de reparación, es una obra aunque traiga una coordinación. Por ahora la tarjeta cuenta líneas y no plata, porque la lectura de Odoo de «Entró» no trae el subtotal de cada línea; con los 10 presupuestos del 2026-12-03 da lo mismo.
    - **Si Odoo no sugiere la propiedad, nada viene elegido**: abrir en la propiedad equivocada deja el presupuesto a la vista de otro dueño, y hoy no se deshace desde el portal.
    - **Por qué no un servicio por línea:** 9 de los 10 presupuestos de «Entró» son reparaciones con decenas de líneas (el S00047 trae 60), que son las partidas de una sola obra. En los servicios que no son obra, cada línea se puede volver tarea (punto 6).
    - **La tarjeta lleva el número de la orden de Odoo** («S00053») junto al título: sin él, el presupuesto abierto no se reconocía en el tablero (Diego: «en el tablero no aparece en ningún lado S00053»).
    - **La tarjeta que se movió se marca («Quedó aquí») y el tablero la trae a la vista.** Al probarlo, Diego abrió el S00053 y «desapareció la tarjeta»: se había ido al final de «Sin responsable», entre 30. Vale para abrir, enlazar y aceptar un pedido.
    - Crear la propiedad desde la cuenta de Odoo cuando todavía no existe va en la tarea «La propiedad con rol».

## Alternativas descartadas

- **Arrastrar tarjetas entre columnas**, como en Trello. Es intuitivo, pero la columna dejaría de decir la verdad: alguien puede dejar en «En marcha» un servicio que nadie está trabajando. Además, en el celular arrastrar es incómodo.
- **Mostrar en «Entró» todos los presupuestos vivos, borradores incluidos (d1 a).** Eran 17 tarjetas, 7 de ellas borradores que quizás nunca se envíen.
- **Reemplazar el Inicio por el tablero (d2 b).** Se decide cuando se vea el tablero en uso.
- **Avisar por WhatsApp o correo cuando una tarea se atrasa.** Sigue la regla del ADR 0013: se ve al entrar.
- **Un servicio por cada línea del presupuesto, o por cada familia de códigos.** Una reparación de 60 partidas serían 60 servicios; por familia, un presupuesto como el S00053 (comisión y aseo) quedaría partido en dos con la plata repartida. Diego eligió un presupuesto, un servicio (2026-12-03).
- **Ofrecer las líneas como tareas también en una obra.** La obra ya sigue cada partida con su avance, y la recepción usa la tarea de la partida.

## Lo que queda fuera (y qué lo gatilla)

- **Tareas que crea el portal solo** (por ejemplo, «Cobrar» al confirmar la orden). Se revisa cuando el tablero muestre que siempre faltan las mismas.
- **Avisos de tareas atrasadas.** Cuando «De mis servicios» no alcance.
- **Una columna por tipo de servicio, o filtros guardados.** Cuando el tablero pase de unas 60 tarjetas.
- **Que el dueño vea en qué columna está su servicio.** El dueño sigue viendo sus etapas (ADR 0011).
