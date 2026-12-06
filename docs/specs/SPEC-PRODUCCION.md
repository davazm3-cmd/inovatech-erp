# SPEC · Producción (Inovatech)

**Fecha:** 2026-11-28 · **Versión:** 1.0, **aprobada por David el 2026-11-28** · **Base:** maquetas del rediseño aprobadas por
David el 2026-11-28 (lienzo «Rediseño · Producción (Administrador)», versión 18) y lectura completa del código de
Producción hecha el 2026-11-27.

**Qué cubre.** Las pantallas del módulo Producción: qué vistas existen, qué muestra cada una, cómo se llaman las cosas y
qué se retiró. **No cambia los cálculos del servidor** (`/produccion/resumen`, `/produccion/tablero`,
`dominio/tablero-produccion.js`, `shared/flujo/motor.js` y `operacion.js`), ni los permisos, ni las reglas del flujo
(estaciones, rutas, inspección, no conformidades, retrabajos, destajo). Lo que esta SPEC no nombra sigue como está en el
código.

**Precedencia.** Las respuestas del laboratorio (`docs/DECISIONES-RESPUESTAS-LABORATORIO-*.md`) y las decisiones anotadas
(`docs/DECISIONES-DISCREPANCIAS-SPEC.md`) mandan sobre esta SPEC, y esta SPEC manda sobre el código (AGENTS.md). Lo que
esta SPEC deduce va marcado **[I]**, con su fundamento. Solo lo que David decidió lleva fecha.

## 1. Decisiones de David

| Clave | Fecha | Decisión |
|---|---|---|
| D-P1 | 2026-11-28 | Producción no tiene panel lateral de resumen. Los indicadores del día van en una sola franja arriba del tablero. |
| D-P2 | 2026-11-28 | La «Validación operacional N/N reglas» sale de la pantalla: es una revisión para desarrollo, no para el usuario. |
| D-P3 | 2026-11-28 | «Eventos de flujo» se integra en Historial. Trazabilidad queda solo con materiales. |
| D-P4 | 2026-11-28 | Se retira la sub-pestaña «Supervisión de trabajo en proceso» de Rutas. Su único dato propio, el aviso de tiempo real contra estándar, pasa a Capacidad. |
| D-P5 | 2026-11-28 | «Estaciones y líneas» sale de Producción › Rutas. Se editan solo en Configuración › Estaciones. |
| D-P6 | 2026-11-28 | «Detalle de partida» se integra en el detalle de la unidad. «Detalle de orden» deja de ser pestaña de Producción: la orden se abre desde la unidad. |
| D-P7 | 2026-11-28 | Ninguna nota con fórmulas, definiciones ni validaciones internas en pantalla, tampoco como «¿Cómo se calcula?». Si sirve, va en el código; si no, se elimina. |
| D-P8 | 2026-11-28 | La pestaña «Restricciones» se fusiona con Capacidad. Se quitan el «Plan de 5 pasos», el «Índice y costo» del ranking y la tendencia repetida en Analítica. |
| D-P9 | 2026-11-28 | La estación que frena la producción se llama **«Cuello de botella»** en todo el ERP. La vista se llama «Capacidad y cuellos de botella». |
| D-P10 | 2026-11-28 | El rediseño de Producción no toca Inventarios: en el laboratorio sí hay lotes retenidos, no vencidos. «Restricción vigente» de los lotes es otro concepto y no se renombra. |
| D-P11 | 2026-11-28 | Lo que estos cambios afecten en otros módulos se ajusta en su código y en sus SPECs, en el mismo trabajo, para que todo quede alineado con esta SPEC (§7). |
| D-P12 | 2026-11-28 | Se retiran la lista `GET /produccion/rutas/partidas` y la vista `restricciones` de `GET /produccion/tablero`, que quedan sin uso. El detalle `GET /produccion/rutas/partidas/:id` no se retira: pasa a `GET /produccion/unidades/:id/detalle`, con los mismos datos y permiso, y alimenta el detalle de la unidad (corrección de David, 2026-11-28: los eventos no traen materiales ni retrabajos). |
| D-P13 | 2026-11-28 | Inteligencia › Operacional: además de los nombres y las notas, se quita la tendencia del cuello de botella, que solo queda en Producción › Capacidad. |
| D-P14 | 2026-11-28 | Se borra el código que queda sin uso: la revisión `validateModel` (`model.validacion`) y el botón Desplegar / Compactar de la barra ejecutiva. |
| D-P15 | 2026-12-05 | «NINGUNA nota con fórmulas» (David, 2026-12-05, regla B5 del ERP): es ley para todo el ERP, sin excepciones. Ninguna pantalla explica con notas cómo se calcula un importe, una cifra, una fecha o un estado: ni abierta, ni plegable, ni en un `title`, ni como «¿Cómo se calcula?» o «¿Cómo funciona?». Como máximo, una línea de uso en lenguaje llano. Prevalece sobre cualquier otra parte de esta SPEC. |

Reglas comunes del rediseño que ya aplican en Órdenes (David, 2026-11-27): menú de módulos en una fila con desborde a
«Más», sin panel lateral, aviso «Faltan ajustes» y franja de indicadores solo en Producción, prioridad «Alta / Normal».
Esas reglas son de todos los módulos y se anotan en las reglas de diseño comunes, no aquí **[I]**.

## 2. Estructura del módulo

**RP-01.** Producción muestra cuatro vistas en su barra: **Tablero de flujo**, **Capacidad**, **Riesgo de entrega** y
**Calidad**. Las demás van en **«Más»**: Analítica de flujo, Trazabilidad, Destajo, Rutas de producción e Historial.

**RP-02.** Calidad agrupa en pestañas internas **Inspección**, **No conformidades** y **Retrabajos**, cada una con su conteo.

**RP-03.** Se retiran las pestañas `restricciones` («Restricciones») y `orden` («Detalle de orden»). Los enlaces que
llevaban a ellas llevan a Capacidad y al detalle de la unidad (§7). Las claves internas de las demás pestañas no cambian
(`tablero`, `capacidad`, `riesgo-sla`, `analitica`, `inspeccion`, `no-conformidades`, `retrabajos`, `trazabilidad`,
`destajo`, `rutas`, `historial`).

**RP-04.** Los permisos no cambian: Producción se abre con `produccion.leer` o `calidad.leer`; Destajo pide
`destajo.leer` o `destajo.registrar`.

## 3. Tablero de flujo

**RP-10 · Franja de indicadores del día.** Producción del día, Trabajo en proceso, Entregas a tiempo, Tiempo de ciclo y
Riesgo de entrega. El valor que no puede calcularse porque falta un ajuste muestra «—». Junto a la franja, el aviso
«Faltan N ajustes para calcular los “—”» con el botón «Configurar». Sin ayudas con fórmulas (D-P7).

**RP-11 · Filtros.** Tipo (Todos, Fija, Removible, Implantología, Barras), Prioridad (Toda, Alta, Normal), Compromiso en
segmentos (Todos, En tiempo, En riesgo, Incumplido) y «Más filtros» con los que ya existen (dentista, clínica). Con
filtros activos, la línea «Mostrando N de M» y «Quitar filtros».

**RP-12 · Columnas por estación.** Encabezado en dos líneas: nombre y total de unidades; espera promedio. Las
estaciones sin unidades se pliegan como «Estación · sin unidades». «Ver indicadores» despliega: Responsable, Técnicos,
Capacidad, Proceso estimado, Eficiencia estimada e Índice de cuello de botella. La estación que es cuello de botella
lleva la insignia «Cuello de botella» y su botón abre Capacidad (§4). Cada columna se puede plegar (David, 2026-12-05, «como en Trello»):
plegada queda como franja angosta con el nombre en vertical, el total y la marca de cuello de botella, y un clic la
despliega. Lo plegado se guarda por persona en su navegador, como las columnas de Órdenes; las estaciones sin unidades
conservan su plegado automático y también se pueden plegar.

**RP-13 · Tarjeta de la unidad.** UP, tipo, orden, trabajo, paciente · dentista, «Paso N de M» con barra, compromiso con
espera y estado de material. Acción visible «Completar estación»; en «⋯»: Línea de tiempo, Iniciar en la estación,
Adelantar a… y Regresar a estación…, con los permisos de hoy.

**RP-14 · Detalle de la unidad** (absorbe Detalle de partida, D-P6). Encabezado con UP, tipo, compromiso, trabajo,
paciente · dentista y el enlace «Orden N ›», que abre el detalle de la orden (el mismo componente que usa Órdenes).
Secciones: Dónde va (la ruta con la estación actual), Estación actual y paso, Fecha compromiso, Entrega estimada, Lo que
pide la orden para esta estación (instrucciones, material y archivos), Tiempos, Materiales (artículo, surtido contra
requerido y estado), Regresos y retrabajos, y Línea de tiempo. Acciones: Completar estación, Iniciar y Regresar a
estación…

**RP-15.** En pantallas de 1280 px el tablero conserva columnas y franja; lo que no cabe en la barra pasa a «Más».

## 4. Capacidad y cuellos de botella

**RP-20.** La vista Capacidad absorbe Restricciones (D-P8). Segmentos: Hoy, Próxima semana, Semana en curso.

**RP-21 · Hoy.** Tarjetas: Capacidad total, Utilizada, Disponible (con libres y reservadas), Utilización (con su nivel
de saturación configurado) y **Cuello de botella** (la estación que limita la producción de hoy). Debajo, el aviso de
tiempo real contra estándar de la estación que lo rebasa, que antes estaba en Supervisión (D-P4), con «Ver tiempos».

**RP-22 · Por estación.** Tabla con Estación, Técnicos, Utilizada / total, Disponible, Utilización, Espera y Acción
sugerida. El cuello de botella va primero, con su insignia; al abrir su fila se ven sus unidades. La acción sugerida sale
de «Acciones sugeridas por cuello de botella» de Configuración; sin acciones configuradas, la columna queda vacía.

**RP-23 · Cuello de botella de cada día.** Franja con la estación que fue cuello de botella en cada uno de los últimos 30
días y su conteo por estación. El texto dice 30 días, que es lo que guarda el historial.

**RP-24 · Próxima semana.** «De la capacidad a la producción esperada» (capacidad de la semana, menos unidades frenadas
en el cuello de botella, materiales y calidad, igual a producción esperada), «Por qué hay diferencia», carga conocida
contra capacidad por día y saturación prevista por estación. Se dice «carga conocida», no «demanda prevista». Las gráficas con datos reales no dicen «serie de referencia».

**RP-25.** Los umbrales de saturación se muestran como están configurados, no como valores fijos.

## 5. Las demás vistas

**RP-30 · Riesgo de entrega.** Tarjetas: Órdenes en riesgo, Unidades en riesgo, Capacidad comprometida y Probabilidad de
cumplimiento («—» si falta su ajuste). Aviso de estimación incompleta cuando a algún paso le falta tiempo, con
«Configurar tiempos». Barra «Margen hasta la fecha compromiso» por tramos y tabla de unidades en riesgo (Por unidad / Por
orden), menor margen primero.

**RP-31 · Calidad.** Inspección: lista de pendientes con segmentos (Pendientes, Hoy, Alta prioridad, Bloqueadas,
Liberadas) y detalle con checklist configurado por el laboratorio, notas, evidencias e historial; acciones Liberar
calidad, Registrar no conformidad y Devolver a estación. No conformidades y Retrabajos: lista con buscador, filtros y
alta. Sin notas de conteo ni de cálculo (D-P7).

**RP-32 · Analítica de flujo.** Ocho indicadores (Producción diaria, Tiempo de ciclo, Eficiencia de flujo, Trabajo en
proceso, Retrabajo, Entregas a tiempo, Días de trabajo en proceso, Precisión del pronóstico) y seis gráficas por día.
«Producción de hoy por hora» va plegada. Sin la tendencia del cuello de botella, que vive en Capacidad (D-P8).

**RP-33 · Trazabilidad de materiales.** Solo materiales (D-P3): surtido, consumo, devolución y merma por unidad, con su
lote, y material pendiente de surtir.

**RP-34 · Destajo.** Sin cambio de contenido: participantes por unidad y estimado referencial; el pago se aprueba en
Finanzas › Nómina productiva y las tarifas viven en Configuración.

**RP-35 · Rutas de producción.** Cinco sub-pestañas: Rutas, Editor de rutas, Versiones, Ruteo del catálogo y Recetas. Sin
Estaciones y líneas (D-P5), con el aviso «Las estaciones y líneas se editan en Configuración» e «Ir a Estaciones». Sin
Supervisión (D-P4) ni Detalle de partida (D-P6).

**RP-36 · Historial** (absorbe Eventos de flujo, D-P3). Línea de tiempo de cada movimiento: quién, cuándo y en qué
estación, con buscador y el filtro «Eventos» (Todos, Asignaciones, Inicios y procesadas, Inspección, Regresos y
retrabajo, Listas y entregas, Evidencias, Movimientos excepcionales, Esperas). Usa el mismo servicio
`GET /produccion/eventos`. Sin tarjetas de conteo arriba.

## 6. Qué se retira

| Retirado | Dónde estaba | A dónde va |
|---|---|---|
| Panel lateral de resumen | `layout/summaries/ProduccionSummary.jsx` | Franja de indicadores (RP-10) |
| Validación operacional | Panel lateral (`model.validacion`) | Se borra con `validateModel` (D-P14) |
| Pestaña Restricciones | `produccion/Bottlenecks.jsx` | Capacidad (RP-21 a RP-23) |
| Plan de 5 pasos e Índice y costo | Restricciones | Se eliminan |
| Tendencia de la restricción | Analítica | Solo en Capacidad (RP-23) |
| Eventos de flujo | Trazabilidad | Historial (RP-36) |
| Supervisión de trabajo en proceso | `rutas/SupervisionRutas.jsx` | Su aviso pasa a Capacidad (RP-21) |
| Estaciones y líneas | `rutas/EstacionesLineas.jsx` | Configuración › Estaciones |
| Detalle de partida | `rutas/DetallePartida.jsx` | Detalle de la unidad (RP-14) |
| Pestaña Detalle de orden | `ProduccionPage` (`orden`) | Enlace «Orden N ›» en la unidad |
| Notas con fórmulas y definiciones | Capacidad, Restricciones, Riesgo, Analítica, Retrabajos, barra ejecutiva, panel lateral | Se eliminan |
| Botón Desplegar / Compactar | Nunca se mostraba en Producción | Se elimina (D-P14) |

La lista `GET /produccion/rutas/partidas` solo la usaba Detalle de partida y se retira. Su detalle (`/:id`) pasa a
`GET /produccion/unidades/:id/detalle` (ruta, tiempos por paso contra el estimado, regresos, retrabajos y materiales) y,
junto con los eventos y el contenido de la unidad, alimenta el detalle de la unidad (RP-14). La vista `restricciones` de
`GET /produccion/tablero` pierde su cliente y se retira con ella (D-P12).

## 7. Afecta a otros módulos

Se cambian en el mismo trabajo que la implementación (D-P11). Solo cambian textos visibles; las claves internas
(`produccion.restricciones`, `produccion.acciones_restriccion`, `costo_hora_restriccion`) no se renombran.

| Módulo | Qué cambia |
|---|---|
| Configuración | Títulos: «Restricción y saturación» → «Cuello de botella y saturación»; «Pesos del índice de restricción» → «Pesos del índice de cuello de botella»; «Costo por hora de la restricción» → «Costo por hora del cuello de botella»; «Acciones sugeridas por restricción» → «Acciones sugeridas por cuello de botella», y los demás textos de esa sección (`configuracion/estructura.js`, `apps/api/src/ajustes/base.js`). El texto del botón «Abrir Producción» de Estaciones deja de mencionar Estaciones y líneas en Rutas. Configuración › Estaciones queda como único lugar para editar estaciones y líneas. |
| Inteligencia | Operacional: «Restricciones», «Índice de restricción», «Frecuencia como restricción» y «Restricción activa» pasan a «cuello de botella»; se quitan sus notas explicativas (D-P7) y la tendencia del cuello de botella (D-P13). Logística › Activos y el aviso del servidor (`modulos/inteligencia.js`) que remiten a «Restricción y saturación» usan el nombre nuevo. |
| Finanzas | Economía de flujo y su configuración: «Costo de restricción», «Restricción activa», «Sin restricción activa» y «Costo de una hora de la restricción» pasan a «cuello de botella». Sin notas ni subtítulos con fórmulas (D-P7 extendida a Economía de flujo, David 2026-11-28). El cálculo no cambia. |
| Órdenes | Sigue usando `OrdenDetalle`; el componente se queda aunque deje de ser pestaña de Producción. Sus botones «Ver en producción» no cambian. |
| Barra ejecutiva y navegación | El indicador del cuello de botella lleva a Capacidad, no a Restricciones; textos «Restricción activa», «Índice de Restricción» y «(Teoría de Restricciones)» pasan a «cuello de botella» y se quitan sus ayudas con fórmulas. `lib/navegacion.js` deja de listar `restricciones` y `orden`. Las recomendaciones de `lib/simulacion.js` usan el nombre nuevo. |
| Servidor | Factor «Restricciones» y texto «Restricción activa hoy» de `shared/flujo/motor.js`, que se pintan en Capacidad, pasan a «cuello de botella». Se retiran los servicios del §6. |
| Inventarios | Sin cambio (D-P10). |

**Ajustes del laboratorio.** Ninguno queda sin uso: los pesos ordenan las estaciones para elegir el cuello de botella,
el costo por hora lo usa Finanzas y las acciones sugeridas alimentan la columna de Capacidad y las recomendaciones de
Inteligencia. La nota informativa D-PRO-03 (`docs/DECISIONES-RESPUESTAS-LABORATORIO-20261206-REGISTRO.md` §4) no cambia.

**SPECs y documentos.** La SPEC de Captura no menciona pestañas ni textos de Producción afectados: no cambia. En el mismo
PR de la implementación se actualizan `production-board-v2/docs/ERP-MATRIZ-COBERTURA.md`, `ERP-ESTIMACIONES.md`,
`ERP-DECISIONES-PENDIENTES.md` (RUT-10, PRO-03 a PRO-05, INT-16), `ERP-PENDIENTES.md` y `ERP-PRODUCCION.md` (la mención a
«13 pestañas»).

## 8. Pruebas

En el mismo PR se ajustan, sin perder aserciones de comportamiento: unitarias de navegación y títulos
(`tests/navegacion-pestanas`, `tests/navegacion-etapa6`); navegador `rutas-browser` (los pasos de Estaciones y líneas se
pasan a Configuración), `erp-pantallas-aud53-55`, `erp-browser` (Detalle de partida pasa al detalle de la unidad),
`erp-uxresto-etapa6` (sin la pestaña `orden`), `erp-bloques`, `configuracion-browser/f1-ambitos`, `f2-roles` y
`f2-equipos` (títulos nuevos), `instalacion` (Capacidad fusionada); API `rutas.test.js` (la lista de partidas se retira y
el detalle se consulta en `/produccion/unidades/:id/detalle`).

**Criterios de aceptación.**
- CA-P01: la barra de Producción muestra las cuatro vistas de RP-01 y «Más» con las cinco restantes.
- CA-P02: ninguna pantalla del ERP muestra «Restricción» en el sentido de la estación que frena; Inventarios conserva
  «Restricción vigente» de lotes.
- CA-P03: no hay fórmulas, definiciones ni «¿Cómo se calcula?» en las pantallas de Producción, en la barra ejecutiva,
  en Inteligencia › Operacional ni en Finanzas › Economía de flujo.
- CA-P04: el enlace del cuello de botella de la barra ejecutiva y el de la columna de la estación abren Capacidad.
- CA-P05: el detalle de la unidad muestra materiales, regresos y retrabajos y abre la orden con «Orden N ›».
- CA-P06: Historial filtra por los ocho tipos de evento; Trazabilidad solo muestra materiales.
- CA-P07: las estaciones y líneas solo se editan en Configuración › Estaciones.

## 9. Fuera de alcance

Cálculos del servidor, permisos, reglas del flujo, Inventarios (D-P10), y la tabla de Órdenes (se rediseña aparte).
