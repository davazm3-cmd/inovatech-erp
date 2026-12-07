# SPEC · Pantallas de Inteligencia de negocios (Inovatech)

**Fecha:** 2026-12-03 · **Versión:** 1.0, **maquetas aprobadas por David el 2026-12-03** («aprobadas») · **Base:** maquetas
del rediseño (vista Administrador, lienzo «Rediseño · Inteligencia de negocios») y código de
`production-board-v2/apps/web/src/components/inteligencia/`.

**Qué cubre.** Las pantallas del módulo Inteligencia de negocios: qué vistas existen, qué muestra cada una, dónde vive cada
cifra y qué se retiró. **No cambia reglas de negocio**: ni la API (`apps/api/src/modulos/inteligencia*`,
`apps/api/src/dominio/inteligencia*`), ni las migraciones, ni los ajustes, ni los permisos. Lo que el servidor omite sin
permiso (importes sin `ordenes.economia`/`finanzas.leer`, costos sin `inventario.costos`) se sigue omitiendo igual. Lo que
esta SPEC no nombra sigue como está en el código.

**Precedencia.** Las respuestas del laboratorio y las decisiones anotadas (`docs/DECISIONES-DISCREPANCIAS-SPEC.md`) mandan
sobre esta SPEC, y esta SPEC manda sobre el código (AGENTS.md). Lo que esta SPEC deduce va marcado **[I]**, con su
fundamento. Solo lo que David decidió lleva fecha.

## 1. Decisiones de David

| Clave | Fecha | Decisión |
|---|---|---|
| D-B1 | 2026-12-03 | Opción A. La barra muestra cinco vistas: Hoy, Producción, Calidad, Ventas y clientes, y Metas y estrategias. En «Más» van Áreas y Confianza de los datos. A la derecha, «Periodo» y «Actualizar». |
| D-B2 | 2026-12-03 | «Hoy» es la vista inicial y sustituye el panel lateral de Inteligencia, que se retira. La SPEC funcional se actualiza (INT-FR-025). |
| D-B3 | 2026-12-03 | Se unen: Producción = «Inteligencia Operacional» + «Producción» («Flujo y pronóstico \| Producción del periodo»); Calidad = «Calidad» + «Productividad y calidad» («Calidad \| Por estación y persona»); Ventas y clientes = «Rentabilidad» + «Clientes» («Rentabilidad \| Clientes»). «Estrategias» se llama «Metas y estrategias»; «Salud del dato», «Confianza de los datos». |
| D-B4 | 2026-12-03 | «Áreas» sustituye las pestañas «Finanzas», «Inventario/Compras» y «Logística/Activos»: de cada área muestra solo sus cifras clave y un botón «Ir a …» a su módulo; las tablas que copiaban esos módulos se retiran. La tabla «Costo directo y margen por orden» sale de Rentabilidad (vive en Finanzas › Rentabilidad); queda el botón «Ver margen por orden en Finanzas». |
| D-B5 | 2026-12-03 | Ninguna pantalla muestra fórmulas, definiciones, frescura, cobertura técnica, «hechos autorizados», «capa transversal derivada», nombres de ajustes o permisos, ni siglas (BI, OT, UP, NC, OC, DSO). Se retiran las insignias «Con economía / Sin economía» y «Con costos / Sin costos» (el servidor sigue omitiendo lo que no se puede ver). «Ver hechos autorizados» se llama «Ver detalle». Misma regla que D-F7 y D-I7. |
| D-B6 | 2026-12-03 | Filtros con nombre visible, «Quitar filtros» cuando hay alguno puesto y «Mostrando N de M» en las listas. |
| D-B7 | 2026-12-05 | «NINGUNA nota con fórmulas» (David, 2026-12-05, regla B5 del ERP): es ley para todo el ERP, sin excepciones. Ninguna pantalla explica con notas cómo se calcula un importe, una cifra, una fecha o un estado: ni abierta, ni plegable, ni en un `title`, ni como «¿Cómo se calcula?» o «¿Cómo funciona?». Como máximo, una línea de uso en lenguaje llano. Prevalece sobre cualquier otra parte de esta SPEC. |

**No cambian:** los permisos de lectura (`inteligencia.leer` ve todas las vistas, ninguna se oculta por permiso) y de
gestión (`inteligencia.gestionar` para metas, estrategias y pronóstico), el detalle con «primeros 200», las metas con
motivo y revisión (`REVISION_CAMBIO`), el pronóstico único por semana, la meta de entregas a tiempo que se fija en
Producción, «Baja» para clientes inactivos (INT-FR-027) y los avisos de datos que solo da el laboratorio (configuración
pendiente, muestra mínima, capacidad sin configurar).

## 2. Estructura del módulo

**RB-01.** La barra muestra **Hoy**, **Producción**, **Calidad**, **Ventas y clientes** y **Metas y estrategias**. «Más»
(`inteligencia-mas`) lleva **Áreas** y **Confianza de los datos**. Si la vista abierta está en «Más», se muestra también en
la barra, marcada (como en los demás módulos).

**RB-02.** Claves internas: `hoy`, `produccion`, `calidad`, `ventas`, `metas`, `areas`, `confianza`. Subvistas:
`produccion` › `flujo` | `periodo`; `calidad` › `calidad` | `estacion`; `ventas` › `rentabilidad` | `clientes`. Las claves
anteriores siguen funcionando (avisos, enlaces de otros módulos, direcciones guardadas): `operacional` → `produccion` ›
`flujo`; `productividad` → `calidad` › `estacion`; `rentabilidad` → `ventas` › `rentabilidad`; `clientes` → `ventas` ›
`clientes`; `finanzas`, `inventario`, `logistica` → `areas`; `estrategias` → `metas`; `salud` → `confianza`.

**RB-03 · Un solo renglón.** (sin «← Órdenes»: AUD-66 anulada por David el 2026-12-05; el logo lleva al inicio) Inteligencia no tiene renglón de título, subtítulo ni el aviso «BI es una capa transversal
derivada…». En el renglón de la barra: en el centro las vistas; a la
derecha el selector **Periodo** (solo en las vistas con periodo; en Hoy, Flujo y pronóstico, Metas y Confianza no se
muestra **[I]**: hoy se mostraba deshabilitado con «Al corte (sin periodo)», que no aporta) y **Actualizar**, que vuelve a
leer la vista abierta.

**RB-04 · Permisos.** Sin cambios (INT-FR-025): toda vista exige `inteligencia.leer`; las acciones de escritura exigen
`inteligencia.gestionar`.

## 3. Vistas

**RB-10 · Hoy** (antes «Hoy» + panel lateral). Sus seis cifras del día con su comparación «vs. ayer a la misma hora»,
«Necesita atención» con su botón «Ir a …», «Agenda del día» y «Para tomar en cuenta» (antes «Observaciones derivadas»).
La «Cobranza del día» y las alertas que daba el panel ya están en Hoy.

**RB-11 · Producción › Flujo y pronóstico** (antes «Inteligencia Operacional»): Capacidad (carga por estación ahora),
Cuello de botella («Dónde se atora»), Pronóstico con «Guardar pronóstico de la semana» (`inteligencia.gestionar`),
Simulación («¿Y si…?», estimación, no escribe) y Recomendaciones. Sus secciones «Producción» (entregas por día) y «Tiempo
de ciclo» pasan a Producción del periodo; «Retrabajo» pasa a Calidad.

**RB-12 · Producción › Producción del periodo** (antes «Producción»): cifras del periodo, entregas por día, tiempo de ciclo
y el embudo de trabajos («Por dónde van los trabajos»). «Carga por estación» y la cifra de utilización se retiran: la carga
vive en Flujo y pronóstico (leían el mismo `model.capacity`).

**RB-13 · Calidad › Calidad**: cifras de calidad, tendencia semanal, no conformidades por línea y por gravedad, y la
sección «Retrabajo en proceso ahora» (antes en Operacional). Se conserva el enlace a Producción › No conformidades.

**RB-14 · Calidad › Por estación y persona** (antes «Productividad y calidad»): sus filtros, sus cifras de actividad
(pasos completados, participaciones, personas activas, consumo de material), las tablas por estación y por persona, el
retrabajo por línea y las advertencias en texto llano. La sección «Fuentes autorizadas» se retira (vive en Confianza de
los datos).

**RB-15 · Ventas y clientes › Rentabilidad**: sus cifras, los avisos de órdenes canceladas, el ingreso por línea y el
botón «Ver margen por orden en Finanzas» (D-B4). El desglose «por sede» está apagado (`SEDES_ACTIVAS`, ver
`DECISIONES-DISCREPANCIAS-SPEC.md`, 2026-12-03): el laboratorio trabaja en un solo local (INV-26), así que no se muestra.

**RB-16 · Ventas y clientes › Clientes**: cifras de clientes y los principales clientes por ingreso o por órdenes.

**RB-17 · Metas y estrategias** (antes «Estrategias»): sin cambios de comportamiento.

**RB-18 · Áreas** (D-B4): cuatro tarjetas —Finanzas, Inventario, Logística y Equipos— con las cifras de
`/inteligencia/finanzas`, `/inteligencia/inventario` y `/inteligencia/logistica` (incluida su parte de Equipos), cada una
con «Ver detalle» y un botón «Ir a Finanzas / Inventarios / Logística / Equipos» que solo aparece si la sesión puede abrir
ese módulo. Sin permiso económico, la tarjeta de Finanzas muestra su estado «Restringido» como hoy. Las tablas de esas
pestañas (antigüedad de saldos, cargado vs. cobrado, cuentas por pagar, valor, reorden, compras abiertas, proveedores,
consumo, existencias, rutas, bultos, entregas (el desglose por sede está apagado), equipos por estado, alertas y bloqueos) se retiran.

**RB-19 · Confianza de los datos** (antes «Salud del dato»): fuentes, qué tan completo está cada dato, datos que no
cuadran y huecos de registro, en texto llano.

## 4. Reglas de texto y de estado

**RB-30 · Tarjeta de cifra.** Muestra nombre, valor, comparación y «Ver detalle». No muestra «Fórmula:», «Frescura:»,
«Cobertura:» ni «Fuente:» (D-B5). Los estados «Configuración pendiente», «Restringido» y «Sin datos» se conservan con texto
llano.

**RB-31 · Detalle.** El cajón se titula «Detalle» con el nombre de la cifra; muestra valor, periodo, la nota si la hay y la
tabla de registros («Registros de <módulo>», «primeros 200»). No muestra «Fórmula / definición», cobertura ni el aviso de
«capa transversal».

**RB-32 · Textos.** «orden» por «OT», «trabajo» por «UP» o «Unidad de Producción», «no conformidad» por «NC», «orden de
compra» por «OC», «Días promedio de cobro» por «DSO» (D-F6). Sin nombres de ajustes o permisos entre paréntesis
(«(produccion.capacidad)», «(inteligencia.alertas)»); sin «permiso de economía/compras/gestión…» (se dice «Tu sesión no
puede ver importes» o «Tu sesión no puede editarlo»); sin «umbrales configurados», «según el ajuste de su estación» ni
«Muestra mínima no configurada» como texto técnico: se dice qué falta que defina el laboratorio.

## 5. Duplicados retirados (D-B4)

**RB-50.**

| Qué | Estaba en | Queda en |
|---|---|---|
| Cifras del día, «Necesita atención», hora de corte | Panel lateral y Hoy | Hoy |
| Carga por estación / utilización | Producción y Operacional | Producción › Flujo y pronóstico |
| Entregas por día y tiempo de ciclo | Producción y Operacional | Producción › Producción del periodo |
| Retrabajo | Calidad, Productividad y Operacional | Calidad › Calidad (y la tabla por línea en Por estación y persona) |
| Fuentes autorizadas | Productividad y Salud del dato | Confianza de los datos |
| Antigüedad de saldos, cargado vs. cobrado, cuentas por pagar | Inteligencia › Finanzas y Finanzas | Finanzas (en Áreas solo cifras) |
| Valor, reorden, compras abiertas, proveedores, consumo, existencias | Inteligencia › Inventario/Compras e Inventarios | Inventarios (en Áreas solo cifras) |
| Rutas, bultos, entregas (el desglose por sede está apagado) | Inteligencia › Logística/Activos y Logística | Logística (en Áreas solo cifras) |
| Equipos por estado, alertas, bloqueos | Inteligencia › Logística/Activos y Equipos | Equipos (en Áreas solo cifras) |
| Costo directo y margen por orden | Inteligencia › Rentabilidad y Finanzas › Rentabilidad | Finanzas › Rentabilidad |
| Insignias «Con/Sin economía», «Con/Sin costos» | Encabezado | Se retiran |

## 6. Afecta a otros módulos

- `pages/DashboardPage.jsx`: Inteligencia pasa a `sinPanel` y `tituloOculto`.
- `components/layout/ContextualSidebar.jsx` y `layout/summaries/InteligenciaSummary.jsx`: se retira el panel.
- `lib/navegacion.js`: claves nuevas y alias de RB-02.

## 7. Criterios de aceptación

- **CA-B01.** La barra muestra las cinco vistas y «Más» con Áreas y Confianza de los datos; la inicial es Hoy.
- **CA-B02.** Cada clave anterior de RB-02 abre su vista nueva.
- **CA-B03.** No hay panel lateral ni título en Inteligencia.
- **CA-B04.** Sin `inteligencia.gestionar` no hay botones de escritura (metas, estrategias, pronóstico).
- **CA-B05.** Sin permiso económico ninguna vista muestra importes de ventas; sin `inventario.costos`, ningún costo (INT-SC-001).
- **CA-B06.** Ninguna pantalla muestra los textos prohibidos de D-B5 y RB-32.
- **CA-B07.** Áreas muestra las cifras de cada área y su «Ir a …» solo si la sesión puede abrir ese módulo.

## 8. Discrepancias

Ninguna abierta. INT-FR-025, INT-FR-026 y INT-FR-029 de `specs/18-inteligencia/spec.md` se actualizan con esta SPEC
(fila en `docs/DECISIONES-DISCREPANCIAS-SPEC.md`).
