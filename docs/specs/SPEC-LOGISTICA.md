# SPEC · Pantallas de Logística (Inovatech)

**Fecha:** 2026-12-03 · **Versión:** 1.0, **propuesta aprobada por David el 2026-12-03** · **Base:** maquetas del rediseño
de Logística (vista Administrador) aprobadas por David el 2026-12-03 y código de
`production-board-v2/apps/web/src/components/logistica/`.

**Qué cubre.** Las pantallas del módulo Logística: qué vistas existen, qué muestra cada una, dónde vive cada acción y qué
se retiró. **No cambia reglas de negocio**: ni la API (`apps/api/src/modulos/logistica/`), ni las migraciones, ni los
permisos, ni los ajustes, ni la SPEC funcional `specs/12-logistica/spec.md` (LOG-FR-001 a LOG-FR-095). Cada vista cita las
LOG-FR que aplica. Lo que esta SPEC no nombra sigue como está en el código.

**Precedencia.** Las respuestas del laboratorio (`docs/DECISIONES-RESPUESTAS-LABORATORIO-*.md`) y las decisiones anotadas
(`docs/DECISIONES-DISCREPANCIAS-SPEC.md`) mandan sobre esta SPEC, y esta SPEC manda sobre el código (AGENTS.md). Lo que
esta SPEC deduce va marcado **[I]**, con su fundamento. Solo lo que David decidió lleva fecha.

## 1. Decisiones de David

| Clave | Fecha | Decisión |
|---|---|---|
| D-L1 | 2026-12-03 | El panel lateral «Resumen» de Logística se vuelve el botón «Resumen», que abre una ventana (como en Órdenes, Producción y Equipos). |
| D-L2 | 2026-12-03 | La barra muestra cuatro vistas: Tablero, Envíos, Rutas y Entregas. En «Más» van Recolecciones, Acuses, Almacén de salida, Caja, Cadena de custodia y Alertas. |
| D-L3 | 2026-12-03 | Se quita «Flujo y Entregas». Sus dos cifras útiles, el tiempo promedio de tránsito y las entregas en riesgo, pasan al Resumen. |
| D-L4 | 2026-12-03 | El Tablero conserva las 7 columnas por paso. El clic en una tarjeta abre un panel con sus datos, «Listo para salir» (4 puntos) y un solo botón «Ir a …» que lleva a la vista donde se hace. El Tablero ya no crea envíos. |
| D-L5 | 2026-12-03 | «Envíos» une Consolidador y Empaque: lista de envíos y, al abrir uno (página con «← Envíos»), sus trabajos, sus bultos, la lista de empaque de cada bulto, el sello y la etiqueta. «Armar envío» vive solo en la lista. |
| D-L6 | 2026-12-03 | Cada acción en un solo lugar: iniciar y recolectar una recolección y «No entregado» se registran en Entregas; Recolecciones programa, recibe y vincula órdenes; Acuses cierra el acuse. Recepción se divide en Recolecciones y Acuses. |
| D-L7 | 2026-12-03 | Ninguna pantalla de Logística muestra fórmulas, definiciones ni reglas internas («N partidas → M bultos», «append-only», «≠», «derivada, no se marca a mano», «el servidor vuelve a autorizar», «modo sin conexión no existe», «Rastreo GPS no disponible», nombres de ajustes como `logistica.transito`), ni la insignia «Coordinación logística / Solo lectura». Se conservan los recuadros que avisan de datos que solo da el laboratorio. Es la misma regla de D-P7 (Producción) y D-E7 (Equipos). |
| D-L8 | 2026-12-03 | Filtros con nombre visible («Estado: Todos»), «Quitar filtros» cuando hay alguno puesto y el contador «Mostrando N de M». No se muestra un filtro con una sola opción (no hay filtro de sede). |
| D-L9 | 2026-12-03 | Nombres llanos: «trabajo» (no «UP»), «Listo para salir» (no «readiness»), «Armar envío» (no «Consolidar»), «Asignar a ruta» (no «Rutear»). |
| D-L10 | 2026-12-03 | La vista propia del mensajero («Mi ruta», LOG-03) no cambia. |
| D-L11 | 2026-12-05 | «NINGUNA nota con fórmulas» (David, 2026-12-05, regla B5 del ERP): es ley para todo el ERP, sin excepciones. Ninguna pantalla explica con notas cómo se calcula un importe, una cifra, una fecha o un estado: ni abierta, ni plegable, ni en un `title`, ni como «¿Cómo se calcula?» o «¿Cómo funciona?». Como máximo, una línea de uso en lenguaje llano. Prevalece sobre cualquier otra parte de esta SPEC. |

**No cambian:** las reglas de salida (LOG-FR-031, LOG-FR-050), el candado del material del dentista (HR-1, LOG-FR-040 a
LOG-FR-044), la foto por marca (DV-1202-01), la segregación de la caja (quien entrega el efectivo no confirma su
recepción, LOG-FR-072) y el aviso de «Resguardo» (PEND-12-001).

## 2. Estructura del módulo

**RL-01.** La barra de Logística muestra **Tablero**, **Envíos**, **Rutas** y **Entregas**, cada una con su conteo. Las
demás van en **«Más»**: Recolecciones, Acuses, Almacén de salida, Caja, Cadena de custodia y Alertas. Si la vista abierta
está en «Más», se muestra también en la barra, marcada.

**RL-02.** Claves internas: `tablero`, `envios`, `rutas`, `entregas`, `recolecciones`, `acuses`, `almacen`, `caja`,
`custodia`, `alertas`. Los enlaces y avisos que usan claves anteriores siguen funcionando y llevan a la vista nueva:
`centro` y `flujo` → `tablero`; `consolidador` y `empaque` → `envios`; `despacho` → `rutas`; `mensajero` → `entregas`;
`recepcion` → `recolecciones` (Inteligencia, Finanzas, notificaciones y direcciones guardadas).

**RL-03 · Un solo renglón.** (sin «← Órdenes»: AUD-66 anulada por David el 2026-12-05; el logo lleva al inicio) Logística no tiene renglón de título ni subtítulo. En el renglón de la barra: en el centro las
vistas; a la derecha «Resumen» y «Actualizar». Sin insignia de permisos (D-L7): lo que la sesión no puede hacer no se
ofrece o se muestra apagado, como hoy.

**RL-04 · Conteos de la barra** (de `GET /logistica/resumen`, sin cambios en la API). Tablero: trabajos y envíos del
tablero (`centro`). Envíos: envíos abiertos o en resguardo (`consolidador`). Rutas: por asignar a ruta (`despacho`).
Entregas: paradas pendientes (`mensajero`). Recolecciones: pendientes (`recolecciones_pendientes`). Acuses: abiertos
(`acuses_abiertos`). Almacén: celdas ocupadas (`almacen`). Caja: pendientes (`caja`, solo con permiso de caja). Alertas:
críticas (`alertas`).

**RL-05 · Permisos.** No cambian. Logística se abre con `logistica.leer`; sin él y con `logistica.mensajero` se ve
«Mi ruta» (LOG-03); sin ninguno, la pantalla dice que el perfil no tiene permiso. Caja se muestra solo a quien custodia o
recibe efectivo (`logistica.caja` o `finanzas.leer`, LOG-FR-074, `pestanaVisible`); las acciones piden
`logistica.operar` (o su permiso propio) y el servidor vuelve a autorizar cada una.

## 3. Resumen

**RL-10.** El botón «Resumen» abre una ventana con: En camino (envíos en ruta), Por armar (trabajos en «Armar envío»),
Empaque pendiente, Celdas ocupadas, Por asignar a ruta, Recolecciones pendientes, Acuses abiertos, Efectivo en custodia
(solo con permiso de caja), Alertas, **Tiempo promedio de tránsito** y **Entregas en riesgo** (D-L3; de
`GET /logistica/flujo`, `kpis.transito_promedio_min` y `kpis.con_riesgo`; la lectura no cambia). Cada cifra lleva a su vista. Si el tránsito o el umbral de
riesgo no están configurados, la cifra dice «Sin configurar» y el recuadro de datos del laboratorio lo explica sin
nombrar el ajuste. Se recarga al cambiar algo en Logística y cada minuto, como el panel que sustituye.

## 4. Vistas de la barra

**RL-20 · Tablero** (D-L4; LOG-FR-010, LOG-FR-091). Siete columnas por paso: Por liberar, Armar envío, Empacar, Ubicar,
Asignar a ruta, Entregar y Resolver. Cada tarjeta dice el trabajo o el envío, la clínica y lo que le falta. El clic abre
un panel a la derecha con sus datos, «Listo para salir» (liberación de Calidad, empaque sellado, ubicado en almacén,
ventana de entrega confirmada: cada uno con palomita o pendiente) y **un** botón «Ir a <paso>» (Envíos, Almacén de
salida, Rutas o Entregas). En «Por liberar» el botón dice «Esperando liberación de Calidad» y está apagado. El
Tablero no crea envíos.

**RL-21 · Envíos** (D-L5; LOG-FR-010 a LOG-FR-017). Lista de envíos con código, clínica, trabajos, bultos, estado y
ventana, con filtros por estado y clínica. Arriba, «Trabajos listos para armar envío» con la acción **«Armar envío»**
(única en el módulo). Al abrir un envío, página con «← Envíos»: datos y ventana (editar), trabajos (agregar, quitar,
mover entre bultos), bultos (nuevo bulto, contenido y peso, descartar el vacío), **lista de empaque** de cada bulto con
casillas, número de sello, «Sellar», «Reabrir» con motivo, «Imprimir etiqueta» (LOG-FR-017), incidencias de armado y
«Cancelar envío» con motivo.

**RL-22 · Rutas** (LOG-FR-030 a LOG-FR-034, LOG-FR-040, LOG-FR-041). Rutas del día elegido con mensajero, zona, ventana,
estado y ocupación; paradas en orden con flechas; «Nueva ruta», editar, «Publicar ruta» con confirmación, cerrar y
cancelar con motivo. «Envíos por asignar» con su estado («Listo» o «No listo: falta …») y «Asignar a ruta». El
**material del dentista** se registra aquí («Se regresa» / «Va en el trabajo», corrección con motivo). «Descargar
manifiesto» con fecha y clínica.

**RL-23 · Entregas** (D-L6; LOG-FR-050 a LOG-FR-057, LOG-FR-003). Ruta del día de un mensajero (selector «Mensajero»
para quien coordina; el mensajero ve la suya): paradas con «Cargar», **«Entregar»** (diálogo con quién recibe, foto de la
entrega, bultos entregados y cobro en efectivo si tiene permiso de caja), **«No entregado»** (motivo y foto) e
incidencias. Debajo, sus recolecciones del día con **«Iniciar»** y **«Marcar recolectada»**. «Mi ruta» (D-L10) es esta
misma vista sin selector y sin el resto del módulo.

## 5. Vistas de «Más»

**RL-30 · Recolecciones** (D-L6; LOG-FR-001 a LOG-FR-005). Lista por fecha y estado (con «Pendientes de vincular»):
«Programar recolección», editar la programada, **«Recibir»** (casos recibidos; también en mostrador), **«Vincular
orden»** y desvincular con motivo, cancelar con motivo e incidencias de recolección. No inicia ni recolecta (eso vive en
Entregas).

**RL-31 · Acuses** (D-L6; LOG-FR-054, LOG-FR-074). Acuses abiertos con bultos recibidos y devueltos, estado y
**«Cerrar acuse»**; cerrados del día. El importe cobrado solo con permiso de caja. No registra «No entregado» (eso vive en
Entregas) **[I]**: es la misma devolución (LOG-FR-053) y D-L6 la pone donde trabaja el mensajero.

**RL-32 · Almacén de salida** (LOG-FR-020, LOG-FR-021). Celdas con su ocupación; bultos sellados por ubicar; elegir bulto
y celda → «Ubicar»; «Nueva celda»; bloquear y desbloquear con motivo (permiso de configurar).

**RL-33 · Caja** (LOG-FR-070 a LOG-FR-075, LOG-FR-095). Anticipos por validar (10 % por pago anticipado) con «Validar» y
«Rechazar»; movimientos de efectivo con saldo esperado de la orden; «Registrar efectivo recibido», «Entregar a
Finanzas», «Confirmar recepción» (apagado para quien lo entregó), conciliar y reabrir con motivo.

**RL-34 · Cadena de custodia** (LOG-FR-060). Buscar un bulto o envío y ver su línea de tiempo (quién lo tenía y cuándo) y
los pasos recorridos.

**RL-35 · Alertas** (LOG-FR-080, LOG-FR-092). Lista de alertas por severidad con la vista que la atiende. El botón
«Evaluar y avisar» se llama **«Revisar ahora»** y conserva sus condiciones (operar y umbrales configurados). El recuadro
de umbrales sin configurar se conserva sin nombrar el ajuste.

## 6. Reglas de texto y de estado

**RL-40 · Sin fórmulas (D-L7).** Ningún texto visible explica cómo se calcula algo ni nombra reglas internas o ajustes.
Los comentarios del código sí pueden explicarlas. Los títulos de los botones apagados dicen qué falta en palabras llanas
(«Falta sellar el bulto»), no el permiso técnico.

**RL-41 · Filtros (D-L8).** Nombre visible, «Quitar filtros» solo con filtros puestos y «Mostrando N de M» en las listas
filtrables.

**RL-42 · Nombres llanos (D-L9).** «trabajo» en lugar de «UP» en todo texto visible; «Armar envío», «Asignar a ruta»,
«Listo para salir», «No entregado». Los códigos (ENV-, BULT-, RUT-, RC-, CJ-) se conservan.

**RL-43 · Un lugar por acción (D-L6).** Armar envío en Envíos; ubicar en Almacén; asignar a ruta y material del dentista
en Rutas; cargar, entregar, «No entregado», iniciar y recolectar en Entregas; programar, recibir y vincular en
Recolecciones; cerrar acuse en Acuses; efectivo en Caja.

## 7. Afecta a otros módulos

| Módulo | Qué cambia |
|---|---|
| Navegación | `lib/navegacion.js` lista las vistas de RL-02 y traduce las claves anteriores. `lib/orderConfig.js` conserva la regla de Caja con la clave `caja`. |
| Layout | Se retira el panel lateral de Logística (`layout/summaries/LogisticaSummary.jsx`); su contenido pasa al Resumen (RL-10). |
| Inteligencia | «Ver despacho» lleva a `rutas` y «Ver seguimiento» a `entregas` (o por RL-02). |
| Finanzas | El botón que lleva a Logística › Caja no cambia (`caja`). |
| Producción, Órdenes | Sin cambio. |

**SPECs y documentos.** `specs/12-logistica/spec.md` no cambia sus reglas; sus menciones a las pestañas Centro, Flujo y
Entregas, Consolidador, Empaque, Despacho, Mensajero y Recepción y al panel lateral (LOG-FR-090, LOG-FR-091, LOG-FR-094)
se leen con los nombres de esta SPEC; LOG-FR-090 queda: diez vistas, la inicial es «Tablero».

## 8. Pruebas y criterios de aceptación

Se ajustan, sin perder aserciones de comportamiento, las pruebas de navegador de Logística y de navegación que nombran
las pestañas anteriores: cada acción se prueba en su nuevo lugar. Se conservan los `data-testid` y `aria-label`
existentes; el que desaparezca porque su control se duplicaba se anota en el PR.

- CA-L01: la barra muestra Tablero, Envíos, Rutas y Entregas, y «Más» con Recolecciones, Acuses, Almacén de salida,
  Caja (con permiso), Cadena de custodia y Alertas.
- CA-L02: sin panel lateral ni renglón de título ni «← Órdenes»; «Resumen» y «Actualizar» van en el renglón de la barra.
- CA-L03: el Resumen muestra tránsito promedio y entregas en riesgo, y cada cifra abre su vista.
- CA-L04: la tarjeta del Tablero abre su panel con «Listo para salir» y un solo «Ir a …»; el Tablero no crea envíos.
- CA-L05: un envío se arma en Envíos y se empaca, sella e imprime en su página; «← Envíos» regresa a la lista.
- CA-L06: «No entregado», iniciar y recolectar solo en Entregas; recibir y vincular solo en Recolecciones; cerrar acuse
  solo en Acuses.
- CA-L07: los enlaces con claves anteriores (RL-02) abren la vista nueva.
- CA-L08: «Mi ruta» del mensajero sigue igual (LOG-03).
- CA-L09: ningún texto visible contiene las frases prohibidas de D-L7.
- CA-L10: el material del dentista sigue impidiendo cargar y entregar hasta registrarse (HR-1).

## 9. Discrepancias SPEC–código

Ninguna detectada al escribir esta SPEC: el rediseño cambia pantallas aprobadas por David, no reglas.

**Fuera de alcance.** Reglas de negocio, API, migraciones, permisos y ajustes de Logística; la vista de Inteligencia.
