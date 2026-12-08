# SPEC · Equipos (Inovatech)

**Fecha:** 2026-12-03 · **Versión:** 1.0, **propuesta aprobada por David el 2026-12-03** · **Base:** maquetas del rediseño
de Equipos (vista Administrador) aprobadas por David el 2026-12-03 y código implementado en
`production-board-v2/apps/web/src/components/equipos/`.

**Qué cubre.** Las pantallas del módulo Equipos: qué vistas existen, qué muestra cada una, dónde vive cada acción y qué
se retiró. **No cambia reglas de negocio**: ni la API (`apps/api/src/modulos/equipos.js`), ni las migraciones, ni los
permisos, ni los ajustes, ni la SPEC funcional `specs/09-equipos/spec.md` (EQU-FR-001 a EQU-FR-048). Cada vista cita las
EQU-FR que aplica. Lo que esta SPEC no nombra sigue como está en el código.

**Precedencia.** Las respuestas del laboratorio (`docs/DECISIONES-RESPUESTAS-LABORATORIO-*.md`) y las decisiones anotadas
(`docs/DECISIONES-DISCREPANCIAS-SPEC.md`) mandan sobre esta SPEC, y esta SPEC manda sobre el código (AGENTS.md). Lo que
esta SPEC deduce va marcado **[I]**, con su fundamento. Solo lo que David decidió lleva fecha.

## 1. Decisiones de David

| Clave | Fecha | Decisión |
|---|---|---|
| D-E1 | 2026-12-03 | El panel lateral «Resumen» de Equipos se vuelve el botón «Resumen», que abre una ventana (como en Órdenes y Producción). |
| D-E2 | 2026-12-03 | La primera vista es «Por atender»: una sola lista de lo que hay que hacer (mantenimientos vencidos y próximos, uso cerca del límite, fallas abiertas y bloqueos vigentes). Cada renglón lleva una sola acción, la que corresponde. Sustituye a «Alertas». |
| D-E3 | 2026-12-03 | «Equipos» une Catálogo y Ficha técnica: tarjetas; el clic abre la ficha (página con «← Equipos») con los apartados Datos, Mantenimiento, Uso, Bloqueos e Historial de ese equipo y sus acciones. |
| D-E4 | 2026-12-03 | «Mantenimiento» es la agenda de todo el laboratorio: planes y órdenes de mantenimiento, abiertas y cerradas, con sus costos. |
| D-E5 | 2026-12-03 | «Más ▾» contiene Uso real, Historial, Bloqueos (lista completa del laboratorio) y Vida útil y costos (une Vida útil y Financiero). |
| D-E6 | 2026-12-03 | El dinero tiene un solo lugar. Equipos dice continuar, evaluar o reponer y cuánto costó el mantenimiento. La reserva, el remanente y la depreciación viven solo en Finanzas › Activos; Equipos solo enlaza a ellas. |
| D-E7 | 2026-12-03 | Ninguna pantalla de Equipos muestra fórmulas, definiciones ni reglas internas («estimación lineal», «calculado en el servidor», «inmutable», «aviso configurado: X %», etc.), ni «¿Cómo se calcula?». Es la misma regla de D-P7 de Producción. |
| D-E8 | 2026-12-03 | Un filtro con una sola opción no se muestra (no hay filtro «Sede» mientras haya una sola). Los filtros llevan nombre («Tipo: Todos»), con «Quitar filtros» cuando hay alguno puesto y el contador «Mostrando N de M». |
| D-E9 | 2026-12-03 | Inventarios › «Equipos y mantenimiento» se reduce a refacciones, «Solicitar repuesto» y un enlace a la ficha del equipo. Se hace al rediseñar Inventarios; hasta entonces **queda como pendiente anotado** (§7) y la pestaña sigue como está. |
| D-E10 | 2026-12-03 | Equipos tiene SPEC propia (este documento) y se ajustan las SPECs de Finanzas e Inventarios (§7). |
| D-E11 | 2026-12-03 | Equipos no tiene renglón de título. Un solo renglón: la barra de vistas y, a la derecha, el acceso, «Resumen» y «Actualizar». |
| D-E12 | 2026-12-05 | «NINGUNA nota con fórmulas» (David, 2026-12-05, regla B5 del ERP): es ley para todo el ERP, sin excepciones. Ninguna pantalla explica con notas cómo se calcula un importe, una cifra, una fecha o un estado: ni abierta, ni plegable, ni en un `title`, ni como «¿Cómo se calcula?» o «¿Cómo funciona?». Como máximo, una línea de uso en lenguaje llano. Prevalece sobre cualquier otra parte de esta SPEC. |

**DEC-4 no cambia** (David, 2026-11-30, DV-1130-08): un equipo bloqueado impide que entren piezas a su estación
cuando la estación está configurada como «Detiene», y un supervisor (`produccion.supervisar`) puede forzar el paso con un
motivo en la bitácora (EQU-FR-030). El rediseño solo cambia dónde se ve el bloqueo y dónde se libera.

Reglas comunes de diseño que ya aplican en Órdenes y Producción: menú de módulos en una fila con desborde a «Más», sin
panel lateral. Se anotan en las reglas de diseño comunes, no aquí **[I]**.

## 2. Estructura del módulo

**RE-01.** La barra de Equipos muestra tres vistas: **Por atender**, **Equipos** y **Mantenimiento**, cada una con su
conteo. Las demás van en **«Más»**: Uso real, Historial, Bloqueos y Vida útil y costos. Si la vista abierta está en
«Más», se muestra también en la barra, marcada.

**RE-02.** Claves internas de las vistas: `atender`, `equipos`, `mantenimiento`, `uso`, `historial`, `bloqueos`,
`vidautil`. Los enlaces y avisos que usaban claves anteriores siguen funcionando y llevan a la vista nueva:
`alertas` → `atender`; `catalogo` y `ficha` → `equipos`; `financiero` → `vidautil` (Inteligencia, notificaciones y
direcciones guardadas).

**RE-03 · Un solo renglón (D-E11).** (sin «← Órdenes»: AUD-66 anulada por David el 2026-12-05; el logo lleva al inicio) Equipos no tiene título aparte. En el renglón de la barra: en el centro las vistas; a la
derecha el acceso («Gestión de equipos» o «Solo lectura» según los permisos de la sesión), «Resumen» y «Actualizar».

**RE-04 · Conteos de la barra.** Por atender: alertas del servidor (`alertas_total`). Equipos: registrados más dados de
baja. Mantenimiento: órdenes abiertas. Bloqueos: bloqueos vigentes. Los conteos salen de `GET /equipos/resumen`.

**RE-05 · Permisos.** No cambian. Equipos se abre con `equipos.leer`; sin él, la pantalla dice que el perfil no tiene
permiso. Las acciones de gestión piden `equipos.gestionar`; los importes, `finanzas.leer` o `finanzas.activos`
(EQU-FR-005, EQU-FR-023); el servidor vuelve a autorizar cada acción.

## 3. Resumen

**RE-10.** El botón «Resumen» (a la derecha de la barra) abre una ventana con los datos de `GET /equipos/resumen` (D-E1;
antes `EquiposSummary` en el panel lateral, EQU-FR-042). Muestra: equipos por estado (Disponibles, En mantenimiento, Con
falla, Bloqueados, Dados de baja), Mantenimientos vencidos, Mantenimientos próximos («—» si falta la configuración),
cuántos están disponibles hoy de los que están en servicio y el próximo mantenimiento. Cada cifra lleva a la vista que la
explica: Disponibles y Dados de baja a Equipos, En mantenimiento a Mantenimiento, Con falla y los dos conteos de
mantenimiento a Por atender, Bloqueados a Bloqueos.

## 4. Vistas de la barra

**RE-20 · Por atender** (D-E2; EQU-FR-032 a EQU-FR-035). Lista única de lo pendiente, agrupada por urgencia: **Ahora**
(vencido, de hoy, fallas, bloqueos y uso en el límite), **Esta semana** (en los próximos 7 días o uso cerca del límite)
y **Próximo**. El grupo se decide con la fecha del laboratorio que da el servidor (`today` de `GET /equipos/alertas`), nunca
con el reloj de la computadora. Cada renglón lleva la pastilla de urgencia, el equipo, la frase corta, el dato clave (por ejemplo «Abierta
hoy», «Vencido hace 3 días», «Detiene la estación Fresado · 4 piezas esperando») y «Ver ficha». Filtros con nombre:
«Qué» (Fallas, Bloqueos, Mantenimiento, Uso) y «Cuándo» (los tres grupos), «Quitar filtros» y «Mostrando N de M».

- Una sola acción por renglón, solo con `equipos.gestionar`: falla → «Iniciar reparación»; bloqueo → «Liberar bloqueo»
  (pide la nota, EQU-FR-031); mantenimiento y uso → «Programar».
- «Ver ficha» abre la ficha en el apartado Bloqueos (bloqueos) o Mantenimiento (los demás).
- «Avisar al panel» emite los avisos pendientes de calendario y uso (EQU-FR-034). Quien gestiona los emite además al abrir
  la vista, como antes; cada alerta avisa una sola vez (EQU-FR-033).
- Sin configuración de mantenimiento, el aviso dice que falta y solo se muestran vencimientos, fallas y bloqueos
  (EQU-FR-046). Sin pendientes: «Nada por atender».

**RE-21 · Equipos** (D-E3; EQU-FR-001 a EQU-FR-008). Tarjetas de equipos con código, tipo, nombre, marca y modelo, pastilla
de estado, próximo servicio («sin plan» si no tiene; «Dado de baja» si fue retirado) y estación. Búsqueda por código,
nombre, marca o serie; filtros «Tipo» y «Estado»; «Sede» solo si hay más de una (D-E8). «Nuevo equipo» solo con
`equipos.gestionar`; al guardarlo abre su ficha. Con el catálogo vacío se conserva el recuadro «el laboratorio da estos
datos» (`aviso-datos-equipos`, EQU-FR-048). El clic en una tarjeta abre la ficha (RE-30).

**RE-22 · Mantenimiento** (D-E4; EQU-FR-011 a EQU-FR-024). Agenda de todo el laboratorio con tres segmentos: **Órdenes
abiertas** (con conteo), **Planes** (con conteo) y **Cerradas**. Filtros «Equipo» y «Tipo» (Preventiva, Correctiva) con
«Quitar filtros». La tabla de órdenes trae Folio, Equipo, Tipo, Qué se hace, Desde, Quién, Estado y, en Cerradas con
permiso económico, Costo. Debajo, «Próximos mantenimientos» (hasta cinco planes activos). Acciones:
- En el renglón de la orden: «Iniciar» (abierta) o «Cerrar» (en proceso); en «⋯»: Cerrar orden, Agregar refacción o costo
  (con `equipos.gestionar` o permiso de valorar) y Cancelar orden.
- «Nuevo plan» pide primero el equipo y luego el plan; «Programar» en un plan genera su orden.

**RE-23 · Uso real** (en «Más»; EQU-FR-025 a EQU-FR-027). Una fila por equipo: estado, estación, trabajos de su estación
en 30 días y acumulados (EQU-FR-027), ciclos, horas, operador y última actividad; totales arriba. Búsqueda por equipo u operador y filtro «Tipo».
«Ver registros» abre los últimos registros; «Registrar uso» solo con `equipos.gestionar`.

**RE-24 · Historial** (en «Más»; EQU-FR-041). Línea de tiempo de todo el laboratorio: tipo de evento, folio, quién y
cuándo, resolución y repuestos. Búsqueda por equipo, folio o persona; filtros «Equipo», «Evento» y «Estado» (abierta, en
proceso, resuelta, cancelada), como el filtro de estado que ya tenía. «Registrar falla» no va aquí: vive en la ficha (RE-31).

**RE-25 · Bloqueos** (en «Más»; EQU-FR-028 a EQU-FR-031). Lista completa del laboratorio con segmentos Vigentes,
Programados, Liberados y Todos, cada uno con su conteo. Columnas: Folio, Equipo, Desde, Hasta, Motivo, Estación, Piezas y
Estado; «Detiene la estación» cuando la estación está configurada así. «Liberar» pide nota; «Registrar bloqueo» solo con
`equipos.gestionar`. En un bloqueo vigente, con `equipos.gestionar`, se conserva «Registrar reparación», como antes: si el
bloqueo tiene una orden correctiva abierta, la cierra con la liberación del bloqueo marcada de entrada; si no la tiene, abre
una orden correctiva para ese equipo.

**RE-26 · Vida útil y costos** (en «Más»; D-E5 y D-E6; EQU-FR-036 a EQU-FR-040; une las antiguas Vida útil y Financiero).
Tarjetas «Por reponer» y «Por evaluar» y, solo con permiso económico, «Costo de mantenimiento, N meses». Tabla: Equipo,
años de uso contra vida útil, recomendación (Continuar operación, Evaluar reposición, Reponer, con la fecha de reposición
si existe) y, con permiso económico, el costo de mantenimiento del periodo. Filtro «Recomendación». «Planificar
reposición» solo con `equipos.gestionar`. Sin configuración de vida útil, avisa que falta y no inventa valores
(EQU-FR-040). Con permiso para abrir Finanzas › Activos, al pie va el enlace «Finanzas › Activos», que lleva a esa
pestaña (RE-40). Equipos no muestra reserva, remanente ni depreciación.

## 5. Ficha del equipo

**RE-30 · Ficha** (D-E3). Página dentro de la vista Equipos con «← Equipos». Encabezado: código, tipo, pastilla de estado,
nombre y ubicación. Si hay un bloqueo vigente, una banda roja con su folio y motivo y, con `equipos.gestionar`,
«Liberar bloqueo». Si el equipo tiene una falla abierta y no está bloqueado, una banda «Con falla · tiene una orden
correctiva abierta» con «Ver la orden», que abre el apartado Mantenimiento, como avisaba la ficha anterior. Cinco apartados: **Datos**, **Mantenimiento**, **Uso**, **Bloqueos** e **Historial**. Los últimos
cuatro son los mismos componentes de las vistas del laboratorio, filtrados al equipo (en Historial se oculta el filtro
«Equipo»; en Bloqueos, la columna «Equipo»).

**RE-31 · Acciones de la ficha** (cada una vive aquí una sola vez).
- Con `equipos.gestionar`: «Registrar falla» y «Programar mantenimiento» (no en equipos dados de baja), «Editar ficha» y,
  en «⋯», «Registrar bloqueo» (si no hay uno vigente) y «Dar de baja» o «Reactivar», con motivo (EQU-FR-006).
- «Solicitar repuesto»: con `inventario.comprar`; sin él se ve desactivado con su razón. Crea la solicitud de compra en
  Inventarios (EQU-FR-047).
- Dentro de Mantenimiento: «Programar mantenimiento», «Nuevo plan», «Reprogramar», «Editar plan» y, en cada orden,
  Iniciar, Cerrar, Refacciones y costos y Cancelar. En Uso: «Registrar uso».
- Sin permiso de gestión se ve «Solo lectura».

**RE-32 · Datos.** Identificación; compra y garantía (el costo de adquisición solo con permiso económico, EQU-FR-005);
manual técnico; vida útil estimada con el botón «Ver vida útil y costos» (lleva a RE-26); archivos; y refacciones
registradas (con su importe solo con permiso económico). Un equipo dado de baja muestra su motivo.

## 6. Reglas de texto y de estado

**RE-40 · Dinero en un solo lugar (D-E6).** La reserva, el remanente y la depreciación se ven solo en Finanzas › Activos
(FIN-FR-059). Equipos › Vida útil y costos enlaza ahí con `onNavigateModule('finanzas', 'activos')`, y Finanzas › Activos
enlaza de regreso a Equipos › «Vida útil y costos» (clave `vidautil`, antes `financiero`). Ver §7.

**RE-41 · Sin fórmulas (D-E7).** Ningún texto visible de Equipos explica cómo se calcula algo ni cuál es la regla
interna. Si sirve, va en un comentario de código; si no, se elimina. Los recuadros de «nada viene precargado» y los
avisos de falta de configuración **no son reglas internas**: se conservan (EQU-FR-048).

**RE-42 · Filtros (D-E8).** Los filtros llevan nombre visible, no se muestra el que tiene una sola opción y «Quitar
filtros» aparece solo si hay alguno puesto. Los listados largos conservan «Mostrar más» y el contador «Mostrando N de M».

**RE-43 · Estados del equipo.** El estado se deriva en el servidor (EQU-FR-009: retirado, bloqueado, fallando,
mantenimiento, disponible) y las pastillas lo muestran sin cambiar su regla. Nombres visibles aprobados: **Disponible**,
**En mantenimiento**, **Con falla**, **Bloqueado** (con candado) y **Dado de baja**. Decidido por David el 2026-12-03 (§9-1).

**RE-44 · Un lugar por acción.** Cada acción aparece una vez por pantalla: «Liberar bloqueo» en Por atender o en la ficha
o en Bloqueos, según donde se esté; no se repite en la misma zona.

## 7. Afecta a otros módulos

Se ajustan en sus SPECs en el mismo PR que esta SPEC (D-E10).

| Módulo | Qué cambia |
|---|---|
| Finanzas | Finanzas › Activos es el único lugar de reserva, remanente y depreciación (D-E6). Enlaza de regreso a Equipos › «Vida útil y costos» (clave `vidautil`). Ver «Frontera con Equipos» en `specs/11-finanzas/spec.md`. El cálculo no cambia. |
| Inventarios | **Pendiente (D-E9):** al rediseñar Inventarios, «Equipos y mantenimiento» se reduce a refacciones, «Solicitar repuesto» y el enlace a la ficha. Hasta entonces sigue como está (EQU-FR-047, INV-FR-138). Ver `specs/15-inventarios/spec.md`. |
| Inteligencia y notificaciones | Sus enlaces a Equipos con claves anteriores (`alertas`, `catalogo`, `ficha`, `financiero`) siguen funcionando por RE-02. |
| Producción | Sin cambio. DEC-4 y su forzado por supervisor no se tocan. |
| Navegación | `lib/navegacion.js` lista las vistas de Equipos con las claves de RE-02. |

**SPECs y documentos.** `specs/09-equipos/spec.md` no cambia sus reglas; sus menciones al panel lateral (EQU-FR-042), a
«Alertas», «Ficha técnica», «Vida útil» y «Financiero» como pestañas se leen con los nombres de esta SPEC.

## 8. Pruebas y criterios de aceptación

Se ajustan, sin perder aserciones de comportamiento, las pruebas de navegador del módulo Equipos y de navegación que
nombran las pestañas anteriores. Se conservan los `data-testid` y `aria-label` existentes; el que desaparezca porque su
control se duplicaba se anota en el PR.

- CA-E01: la barra muestra Por atender, Equipos y Mantenimiento, y «Más» con Uso real, Historial, Bloqueos y Vida útil y
  costos.
- CA-E02: Equipos no tiene panel lateral, renglón de título ni «← Órdenes»; «Resumen» y «Actualizar» van en el renglón de
  la barra.
- CA-E03: cada renglón de Por atender tiene una sola acción y solo con `equipos.gestionar`.
- CA-E04: la ficha de un equipo se abre desde una tarjeta, muestra los cinco apartados y su «← Equipos» regresa a la lista.
- CA-E05: ningún texto de Equipos contiene fórmulas, definiciones ni «¿Cómo se calcula?».
- CA-E06: Vida útil y costos no muestra reserva, remanente ni depreciación y enlaza a Finanzas › Activos; Finanzas ›
  Activos enlaza de regreso a esta vista.
- CA-E07: los enlaces de otros módulos que todavía usen las claves anteriores (`alertas`, `catalogo`, `ficha`,
  `financiero`) abren la vista nueva.
- CA-E08: un equipo bloqueado sigue deteniendo su estación y el supervisor sigue pudiendo forzar el paso con motivo.
- CA-E09: sin filtros con una sola opción; «Quitar filtros» solo con filtros puestos.
- CA-E10: los estados se muestran como Disponible, En mantenimiento, Con falla, Bloqueado y Dado de baja (§9-1).
- CA-E11: en Bloqueos, «Registrar reparación» sigue disponible en el bloqueo vigente con `equipos.gestionar` (RE-25).
- CA-E12: la ficha de un equipo con falla abierta y sin bloqueo muestra el aviso de la falla (RE-30).

Además de ajustar las suites existentes, una suite de navegador nueva de Equipos recorre, con un perfil que gestiona y con
uno de solo lectura: el Resumen y sus cifras, Por atender (grupos y acción por renglón), la ficha con sus cinco apartados y
sus acciones, la agenda de Mantenimiento (segmentos, filtros, «Nuevo plan» con elección de equipo), Bloqueos (segmentos y
«Registrar reparación»), Historial (filtros), Uso real y Vida útil y costos con y sin permiso económico, y el enlace desde
Finanzas › Activos. La traducción de claves anteriores en la dirección la prueba `tests/navegacion-etapa6.test.mjs`. El perfil de solo lectura no ve ninguna acción de gestión.

## 9. Discrepancias SPEC–código (decididas por David el 2026-12-03)

Detectadas al escribir esta SPEC; no se corrigen por cuenta propia (AGENTS.md).

| # | Qué choca | Salidas |
|---|---|---|
| 1 | ~~Nombres de estado de `meta.js` («Fallando», «Bloqueo productivo», «Retirado») frente a los de las maquetas.~~ **Decidido** (David, 2026-12-03, `DECISIONES-DISCREPANCIAS-SPEC.md`): prevalecen las maquetas, «Con falla», «Bloqueado» y «Dado de baja»; RE-43 vale tal cual. | — |
| 2 | ~~Fila D-2 de `specs/09-equipos/spec.md` contra DV-1130-08.~~ **Decidido** (David, 2026-12-03): prevalece la SPEC 09 corregida; la fila D-2 ya solo remite a DV-1130-08 y EQU-FR-030. | — |

**Fuera de alcance.** Reglas de negocio, API, migraciones, permisos, ajustes de Equipos, Inventarios (D-E9, pendiente) y
Finanzas más allá del enlace.
