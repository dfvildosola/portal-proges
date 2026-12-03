# TAREA: el tablero del proceso

- **Estado:** plan v1 aprobado por Diego el 2026-12-03, con workflow.
- **Página:** https://claude.ai/artifact/WrMEjXh8ksT4Qn7rfJTW49 (versión 1 aprobada; versión 3 publicada el 2026-12-03 en estado de cierre, con el ajuste E)
- **Piezas:** ✅ A · ✅ B · ✅ C · ✅ D (workflow wf_22c4ded8-ccc, ninguna fallada) · ✅ ADR 0019 y docs · ✅ `/code-review` (10 hallazgos, todos arreglados) · ✅ ajuste E «abrir desde la orden» · ⏳ cierre
- **Paso siguiente:** Diego recorre la página en modo cierre y pega el resumen; se borra este archivo y se mezcla a `main` (sin subir).

**Ajuste E: abrir desde la orden** (mediano; cambia la decisión b del ADR 0018 para lo que entra por «Entró»). Diego, 2026-12-03, al ver el tablero: «nosotros debemos gestionar los servicios ofrecidos dentro de un presupuesto. si abro un servicio el presupuesto sigue ahí… No me gusta q cuando abro un servicio me lleve a la pagina del servicio. debería quedarme en la misma vista.» Se le mostró que 9 de los 10 presupuestos son reparaciones con decenas de líneas (S00047 trae 60), y respondió «a sí»: un presupuesto es un servicio con sus líneas adentro.

- ✅ E1 API (Sonnet): `POST /v1/odoo/ordenes/{numero}/abrir` crea el servicio y enlaza la orden en una sola transacción; el tipo lo sugiere la plata de cada familia de códigos (RR → Obra, ADMP → Administración, SC-600 → Venta) y se puede cambiar. `ordenes-sin-enlazar` suma `tipoSugerido` y `tiposPosibles`.
- ✅ E2 web (Sonnet): la tarjeta de Odoo en «Entró» abre de un toque con el tipo propuesto y se queda en el tablero; «Abrir servicio» de arriba también se queda.
- ✅ ADR 0019 (punto 10) y ADR 0018 (la decisión b sigue: una orden, un servicio; lo nuevo es que se abren juntos).
- Ajustes del coordinador al probarlo: «Enlazar a» solo se ofrece a servicios de un tipo que calza con el presupuesto (una reparación no se enlaza a la venta de la misma propiedad); el botón se parte en dos líneas en vez de cortarse.
- Arreglo de pruebas: los archivos que corren a la vez se pisaban con el catálogo (un pedido tomaba la fila de prueba de otro archivo y su limpieza fallaba). `scripts/probar.mjs` deja un catálogo base fijo en `proges_test`.
- Sin hacer: el tipo que sugiere «Entró» cuenta líneas en vez de sumar su plata, porque la lectura de Odoo de la bandeja no trae el subtotal y el subagente no tenía permiso para tocar `integraciones/odoo.ts`. Con los 10 presupuestos de hoy da lo mismo. Pregunta abierta a Diego.

**Lo que encontró el `revisor` (Opus) y cómo quedó:**

- Un toque equivocado no se deshace: no se le puede cambiar la propiedad a un servicio, una obra no se cancela y la orden solo se suelta si está cancelada en Odoo. **Decisión abierta de Diego.** Mientras, si Odoo no sugiere la propiedad, nada viene elegido.
- El tipo sale de contar líneas, no de la plata: queda dicho en el contrato y en el ADR 0019; arreglarlo es la pregunta de arriba.
- El servicio general «ET-0» no existe en el catálogo real: si no hay línea propia, se usa el general de la familia o, si no tiene, el primero por código (ET-100). La base de pruebas siembra los códigos reales.
- SC-600 se llama «Comision por servicio de corretaje arriendo»: sugiere Arriendo (Venta queda posible), y un arriendo abierto desde ella lleva SC-600 como servicio del catálogo.
- Dos «Enlazar a» iguales en una propiedad con dos servicios del mismo tipo: llevan el nombre del catálogo.
- Quedó sin uso el `?orden=` de la ficha: se sacó.
- No se muestra el mensaje «Obra abierta en…»: lo descarté, y Diego lo encontró al probar («cuando puse abrir servicio desapareció la tarjeta S00053»): se había ido al final de «Sin responsable». Arreglado sin avisos flotantes: al abrir, enlazar o aceptar un pedido, el tablero vuelve con `?nuevo=<id>`, marca la tarjeta con «Quedó aquí» y la trae a la vista, también en el celular mientras carga lo de Odoo. Y la tarjeta lleva el número de la orden de Odoo junto al título, para reconocer el presupuesto que se abrió (Diego: «en el tablero no aparece en ningún lado S00053»).
- Crear la propiedad desde Odoo cuando no existe quedó en el plan «La propiedad con rol», versión 2 (Diego: «b dentro de propiedad con rol»).

**Lo que encontró `/code-review high` y cómo quedó** (arreglado por dos subagentes en Sonnet, API y web a la vez):

- Deshacer una tarea hecha podía dejar dos tareas abiertas en una línea: ahora bloquea la línea y responde 409.
- La tarjeta de Odoo solo ofrecía el primer servicio de la primera propiedad: ahora ofrece cada servicio abierto de cada propiedad sugerida, y «Abrir servicio» siempre.
- Un «por confirmar» que ya tenía responsable salía con el selector vacío: ahora trae la persona y «Confirmar».
- «Sin responsable» y «Entró» perdieron el aviso de a quién se espera: vuelve.
- Con filtros, «Entró» no muestra los presupuestos de Odoo y lo dice.
- La API rechaza tareas de una orden cancelada; el responsable por defecto inactivo deja la tarea sin responsable; el aviso «No se muestran» ya no nombra borradores; el DELETE de «Revisar y repartir» ya no manda a «Pedidos»; «Hoy» ya no recalcula «atrasada» para ordenar «De mis servicios».
- Queda como estaba: `FilaDeTarea` decide el rojo de «atrasada» con el reloj de la web, en todas las pantallas que la usan.

**Ajustes del coordinador después del workflow** (ninguno cambia una decisión):

- En el celular las columnas van una debajo de otra (supuesto s5); en el encargo de C había quedado que se deslizaran de lado.
- En el celular los filtros quedan detrás de «Filtrar».
- «Entró» no lleva número en el encabezado: cada grupo tiene el suyo («Del dueño · N», «De Odoo · N»). Antes decía 0 con 10 tarjetas abajo.
- Una orden cancelada no ofrece sus líneas como tareas.
- Los avisos que mandaban a Repartir a aceptar un pedido (la banda de la ficha, la tarea «Revisar pedido» y el 409 de la API) ahora mandan a «Entró».
- Los textos del contrato que hablaban de la columna «Nuevo» o de Repartir quedaron al día.

**Respuesta de Diego, tal cual:**

```
ok, con workflow
Plan: tablero del proceso, versión 1

Decisiones:
- ¿Qué presupuestos de Odoo entran a «Entró»? Enviados y confirmados
- ¿Qué pasa con el Inicio? Se queda, contando con las columnas nuevas

Supuestos que no son así:
- ninguno marcado

Supuestos que no sé:
- ninguno marcado

Supuestos sin revisar: 5 de 5
```

Y agregó: «La idea es que el KANBAN sea sencillo y directo. sin muchas cosas q lo bloqueen.»

**Lo que eso cambia, decidido por el coordinador al aprobar** (ninguna decisión del plan cambia):

- **Regla de diseño para toda pieza.** Cada tarjeta lleva un título, una línea de contexto y una acción principal, a un toque. No lleva diálogos de confirmación ni validaciones que no protejan datos.
- **Elegir responsable a un servicio «por confirmar» también lo confirma.** Hoy son dos pasos («Confirmar» y elegir responsable). Tomar el servicio ya dice que es real.
- **Aceptar o rechazar un pedido se hace en la misma tarjeta de «Entró».** Ya no se manda a Repartir.
- **Las tareas «Revisar y repartir» (`esRevision`) no cuentan para las columnas.** Si contaran, un pedido recién aceptado caería en «Para cerrar».
- **Supuestos:** Diego no marcó ninguno, así que se dan por ciertos.

## Por qué

Diego, 2026-12-01: «no me queda claro cómo se gestiona el proceso. quizás hacer una especie de kanban». Hoy en Proges el reparto no queda en ninguna parte, el avance se sabe porque se llaman, y ante el dueño responde quien lleva el servicio. En la página «Quién hace qué» marcó lo que le molesta (B) y eligió A, B y C:

- **A:** al enlazar el presupuesto, el portal ofrece cada línea como tarea.
- **B:** el responsable del servicio responde por todo, y en «Hoy» ve también las tareas de otros en sus servicios.
- **C + kanban:** un solo tablero, Entró → Sin responsable → Sin próxima tarea → En marcha → Esperando a otro → Para cerrar, donde las tarjetas avanzan solas.

## 1. Qué va a existir

- **Jefatura (Cecilia, Álvaro):** ve todo el proceso en un tablero de seis columnas en «Servicios». Desde la tarjeta abre el servicio de lo que entró, acepta el pedido y elige responsable. Ve de un vistazo los servicios que nadie sabe qué sigue («Sin próxima tarea»).
- **Responsable del servicio:**
  - Al enlazar el presupuesto, crea tareas de sus líneas: elige cuáles, a quién y para cuándo.
  - En «Hoy» ve también las tareas de otros en sus servicios, con las atrasadas arriba. «Hoy» se suma al menú del computador.
- **Equipo en terreno:** igual que hoy («Hoy» y «Anotar» en el celular).
- **Repartir:** queda solo con «Tareas de la semana por persona».
- **Dueño:** no cambia nada.

**Listo es:**
- Pasa `npm run verificar`.
- Un servicio recorre las seis columnas solo con acciones de verdad, sin arrastrar tarjetas.
- Al enlazar S00063 se ofrece su línea como tarea. Al crearla, la tarea aparece en «Hoy» de esa persona y el servicio pasa a «En marcha».
- El responsable de un servicio ve en su «Hoy» la tarea atrasada de otra persona en ese servicio.
- El ADR 0019 está escrito y `PENDIENTES.md` al día.

## 2. Flujo de los usuarios

1. **El portal:** un pedido del dueño o un presupuesto de Odoo sin servicio aparece en «Entró».
2. **Jefatura:** desde la tarjeta abre el servicio, o acepta el pedido. Pasa a «Sin responsable», o directo a «Sin próxima tarea» si eligió responsable al abrir.
3. **Jefatura:** elige responsable en la tarjeta. Pasa a «Sin próxima tarea».
4. **Responsable:** en la ficha enlaza el presupuesto, y en su tarjeta crea tareas de las líneas. Pasa a «En marcha».
5. **Equipo en terreno:** hace su tarea y la marca en «Hoy».
6. **Responsable:** en «Hoy», sección «De mis servicios», sigue las tareas de otros en sus servicios.
7. **Responsable:** marca «Esperamos a…» y pasa a «Esperando a otro». Vuelve con «Ya respondió». Esto ya existe.
8. **Responsable:** cuando todas las tareas están hechas, el servicio pasa a «Para cerrar» y lo cierra en la ficha. Cerrar ya existe.

Sin avisos por WhatsApp ni correo: se ve al entrar (ADR 0013).

## 3. Flujo de datos

Sin cambios en la base: `Tarea.partidaId` ya existe. Lo nuevo y lo que cambia está en la API y la web.

- **Odoo `sale.order`:** pasa a la API `GET /v1/odoo/ordenes-sin-enlazar`, y de ahí a la columna «Entró». Cambia: filtra por estado, según d1.
- **`ServicioEnCurso` y `Tarea`:** pasan a `GET /v1/servicios?vista=tablero`, que entrega seis columnas en vez de cuatro, y de ahí al tablero de «Servicios».
- **`Solicitud`:** sus datos del pedido (qué pidió y quién) viajan en la tarjeta de «Entró», para aceptar o rechazar ahí mismo.
- **`GET /v1/inicio`:** cuenta con las columnas nuevas, según d2.
- **`Tarea` del servicio que llevo:** pasa a `GET /v1/tareas?vista=hoy`, que suma `deMisServicios`, y de ahí a «Hoy».
- **`Partida` con su tarea abierta:** pasa a `GET /v1/servicios/{id}/orden`, que suma la tarea de cada línea, y de ahí a la tarjeta del presupuesto.
- **`POST /v1/servicios/{id}/tareas/desde-orden` (nuevo):** crea varias tareas con su `partidaId`, todas o ninguna.

## 4. Permisos

No aplica: no hay permisos nuevos. Todo es del equipo, con los permisos de hoy. El dueño y las llaves siguen sin ver el tablero ni las tareas, y las pruebas de 403 se mantienen.

## 5. Decisiones

**De Diego:**
- **d1. ¿Qué presupuestos de Odoo entran a «Entró»?**
  - a) Todos los vivos, como Repartir hoy.
  - b) Enviados y confirmados. **Recomendada.**
  - c) Solo los confirmados.
- **d2. ¿Qué pasa con el Inicio?**
  - a) Se queda, contando con las columnas nuevas. **Recomendada.**
  - b) Lo reemplaza el tablero, con una franja de «trabado» arriba.

**Cerradas por Claude:**
- **Precedencia de columnas:** Entró (pedido sin aceptar) → Sin responsable (incluye «por confirmar») → Esperando a otro → En marcha (tareas pendientes) → Para cerrar (tuvo tareas y están todas hechas) → Sin próxima tarea (nunca tuvo tareas). Se calcula en una función pura de la API, como hoy.
- **Las tareas desde las líneas se ofrecen en la tarjeta del presupuesto,** justo después de enlazar y también más tarde. Cada línea trae una casilla, a quién (por defecto, el responsable del servicio) y para cuándo. Una línea que ya tiene tarea abierta no se ofrece.
- **En una obra no se ofrecen las líneas como tareas:** sus partidas ya tienen avance, maestro y recepción, y la recepción usa la tarea de la partida.
- **Al desenlazar la orden, las tareas se quedan** (pierden el vínculo con la línea): son trabajo hecho o por hacer.
- **«De mis servicios» es una sección aparte en «Hoy»,** debajo de lo mío. No cambia la carga del equipo ni la vista de la semana.
- **«Hoy» entra al menú del computador,** porque el responsable trabaja desde ahí.
- **Se mantienen los nombres** «Servicios» (ahora el tablero) y «Repartir» (la semana).
- **Pruebas nuevas en archivos nuevos:** `trabajo.test.ts` tiene 798 líneas.

## 6. Supuestos

- s1. Si el servicio espera a otro, va en «Esperando a otro» aunque tenga tareas pendientes.
- s2. Un servicio «por confirmar» de la carga inicial va en «Sin responsable» hasta que alguien lo confirma y lo toma.
- s3. La mayoría de las líneas de un presupuesto son trabajo por hacer. Las que solo cobran (por ejemplo, la comisión SC-600) se desmarcan a mano.
- s4. El responsable de un servicio también trabaja desde «Hoy».
- s5. La jefatura mira el tablero en el computador; en el celular basta con que las columnas se apilen.

## 7. Lo que no debe pasar

- **Mover una tarjeta a mano.** Se comprueba que no exista ninguna ruta para cambiar la columna.
- **Un servicio abierto queda fuera del tablero, o en dos columnas.** Lo cubre una prueba pura con todas las combinaciones.
- **El dueño o una llave ven el tablero, las tareas o el responsable de una tarea.** Las pruebas de 403 siguen pasando, y `itemDelTablero` no tiene versión para el dueño.
- **La web calcula la columna.** Se comprueba con un grep: la columna viene de la API.
- **La misma línea genera dos tareas abiertas.** Una prueba repite el lote y la línea no se duplica.
- **El tablero espera a Odoo.** La columna «Entró» de Odoo va en su propio Suspense; una prueba con Odoo caído responde 200.
- **Cambia lo que ven la semana o la carga del equipo.** `tareasAbiertas` no cambia, y sus pruebas siguen pasando.

## 8. Piezas y orden

Tres olas: A; después B y C a la vez; después D. Cada pieza verifica solo su parte del repo (B y C corren juntas), y el coordinador corre `npm run verificar` completo cuando termina el workflow. El ADR y los documentos los escribe el coordinador durante la ola 1.

- **A. API: el tablero del proceso** (Sonnet).
  - Archivos:
    - `apps/api/src/dominio/trabajo/`: `tablero.ts`, `consultas.ts`, `recorte.ts`, `selecciones.ts` e `inicio.ts`.
    - `apps/api/src/rutas/servicios.ts` y `rutas/inicio.ts`.
    - `apps/api/src/dominio/obra/orden-sin-enlazar.ts` (el filtro de d1).
    - `packages/contrato/src/trabajo.ts`: las seis columnas, la próxima tarea con su responsable y el pedido en la tarjeta.
    - Las pruebas: `apps/api/test/tablero.test.ts` y el nuevo `tablero-proceso.test.ts`.
  - Verificación: `npm run tipos -w @proges/contrato -w @proges/api && npm run lint -w @proges/contrato -w @proges/api && npm run prueba -w @proges/api && npm run largo`. Solo la API y el contrato, porque la web se arregla en C.
- **B. API: tareas desde la orden y «De mis servicios»** (Sonnet). Depende de A, porque comparten `contrato/trabajo.ts`.
  - Archivos:
    - `apps/api/src/rutas/tareas.ts`.
    - Uno nuevo: `apps/api/src/dominio/trabajo/hoy.ts`.
    - `apps/api/src/dominio/obra/orden-vista.ts`.
    - `packages/contrato/src/trabajo.ts` (`TareasHoy` y el lote) y `packages/contrato/src/orden.ts` (la tarea de cada línea).
    - Las pruebas nuevas `hoy-servicios.test.ts` y `orden-tareas.test.ts`.
  - Verificación: `npm run tipos -w @proges/contrato -w @proges/api && npm run lint -w @proges/contrato -w @proges/api && npm run prueba -w @proges/api && npm run largo`.
- **C. Web: tablero, Repartir, Inicio y menús** (Sonnet). Depende de A.
  - Archivos:
    - `apps/web/src/componentes/servicio/`: `tablero-de-servicios.tsx`, `tarjeta-de-servicio.tsx` y `acciones-de-tarjeta.tsx`.
    - La columna «Entró», con las piezas de Repartir movidas a `componentes/tablero/`.
    - Las páginas en `app/(equipo)/`: `servicios/page.tsx`, `repartir/page.tsx`, `anotar/page.tsx` e `inicio/*`.
    - `componentes/layout/menu-lateral.tsx`.
  - Verificación: `npm run tipos -w @proges/web && npm run lint -w @proges/web && npm run build -w @proges/web && npm run largo`. El coordinador lo prueba en el navegador.
- **D. Web: «De mis servicios» y tareas desde las líneas** (Sonnet). Depende de B y C.
  - Archivos:
    - `app/(equipo)/hoy/page.tsx` y `componentes/tareas/*`.
    - `componentes/orden/presupuesto-odoo.tsx` y uno nuevo, `componentes/orden/tareas-desde-lineas.tsx`.
    - La acción en `componentes/obra/acciones.ts`.
  - Verificación: `npm run tipos -w @proges/web && npm run lint -w @proges/web && npm run build -w @proges/web && npm run largo`, y el navegador.

## 9. Riesgos

- **R1. El tablero se ve como antes, con 30 servicios sin responsable** (probabilidad 3, impacto 1). Se evita con un pendiente: la jefatura los reparte la primera semana.
- **R2. Las cifras del Inicio cambian de significado** (2, 2). Una sola definición en la API, con pruebas.
- **R3. Tareas duplicadas desde las líneas** (2, 1). Una línea con tarea abierta no se ofrece de nuevo.
- **R4. Odoo lento frena el tablero** (2, 2). Lo de Odoo va en su propio Suspense, como hoy en Repartir.
- **R5. Choque al mezclar con «Propiedad con rol»** (2, 1). Las dos tocan `contrato/trabajo.ts` (el pedido con propiedad nueva). La segunda en mezclar se pone al día con `main` en su espacio.
- **R6. Producción.** No hay migración. Publicar es la web y la API de siempre, y espera el ok de Diego.

## 10. Documentos y lo que queda fuera

**Documentos:**
- **ADR 0019 «El tablero del proceso»:** nuevo. Reemplaza las cuatro columnas del ADR 0017 y la mitad de arriba de Repartir.
- **ADR 0018 §1:** las líneas ahora se pueden volver tareas.
- **`docs/api.md` y `apps/web/LEEME.md`:** las rutas y las pantallas.
- **`PENDIENTES.md`:** repartir los 30 servicios sin responsable, y dos semanas de uso antes de rediseñar el Inicio.
- **`TAREA.md`:** se borra en el último commit.

**Queda fuera:**
- Avisos por WhatsApp o correo.
- Arrastrar tarjetas.
- Estados de tarea («haciendo»).
- Etapas por tipo de servicio.
- Tareas desde las partidas de una obra.
- La vista del dueño.
- Rediseñar el Inicio, si d2 es a.

## 11. Qué revisar una vez construido

**Diego:**
- v1. Abre Servicios. Debe mostrar seis columnas, con los servicios sin responsable en «Sin responsable», y no debe faltar ninguno.
- v2. En «Entró», abre un servicio para un presupuesto enviado. Debe aparecer en «Sin responsable», y el presupuesto sale de «Entró».
- v3. Elige responsable en la tarjeta. Pasa a «Sin próxima tarea».
- v4. En la ficha, enlaza el presupuesto y crea una tarea de su línea para otra persona, con fecha de ayer. La tarjeta pasa a «En marcha», en rojo, con la tarea y el nombre de esa persona.
- v5. Entra como el responsable a «Hoy». «De mis servicios» muestra arriba esa tarea atrasada.
- v6. Vuelve a la tarjeta del presupuesto. La línea con tarea ya no se ofrece.
- v7. Marca hechas todas las tareas. Pasa a «Para cerrar».
- v8. Abre Repartir. Debe mostrar solo la semana por persona.

**Claude:**
- `npm run verificar`.
- Pruebas nuevas de columnas (todas las combinaciones), de «De mis servicios» y del lote.
- El navegador a 1280 y 390 px.
- `/code-review` antes de mezclar.
