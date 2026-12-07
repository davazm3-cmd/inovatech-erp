# SPEC · Pantallas de Finanzas (Inovatech)

**Fecha:** 2026-12-03 · **Versión:** 1.0, **maquetas aprobadas por David el 2026-12-03** («Adelante, quita cualquier
cosa que esté duplicada») · **Base:** maquetas del rediseño de Finanzas (vista Administrador, lienzo «Rediseño · Finanzas»)
y código de `production-board-v2/apps/web/src/components/finanzas/`.

**Qué cubre.** Las pantallas del módulo Finanzas: qué vistas existen, qué muestra cada una, dónde vive cada acción y qué
se retiró. **No cambia reglas de negocio**: ni la API (`apps/api/src/modulos/finanzas*`, `nomina`), ni las migraciones,
ni los ajustes. El único cambio de visibilidad es el de D-F5 (la valuación del inventario se ve en Inventarios con el
mismo permiso de costos). Lo que esta SPEC no nombra sigue como está en el código.

**Precedencia.** Las respuestas del laboratorio (`docs/DECISIONES-RESPUESTAS-LABORATORIO-*.md`) y las decisiones anotadas
(`docs/DECISIONES-DISCREPANCIAS-SPEC.md`) mandan sobre esta SPEC, y esta SPEC manda sobre el código (AGENTS.md). Lo que
esta SPEC deduce va marcado **[I]**, con su fundamento. Solo lo que David decidió lleva fecha.

## 1. Decisiones de David

| Clave | Fecha | Decisión |
|---|---|---|
| D-F1 | 2026-12-03 | Opción A. La barra muestra cinco vistas: Cuentas por cobrar, Pagos, Estados de cuenta, Compras y pagos a proveedores, y Rentabilidad. En «Más» van Nómina, Activos y reposición, y Configuración. A la derecha, «Resumen» y «Actualizar». |
| D-F2 | 2026-12-03 | Se quita la pestaña «Resumen y tendencia» y el panel lateral de Finanzas: su contenido pasa al botón «Resumen», que abre una ventana (como en los demás módulos). La SPEC funcional se actualiza (FIN-FR-120 y FIN-FR-138) y «DSO» se llama «Días promedio de cobro». |
| D-F3 | 2026-12-03 | Se unen: Cuentas por cobrar = «Cuentas por cobrar» + «Antigüedad de saldos» + «Cobranza» («Por cliente \| Antigüedad \| Cobranza»); Pagos = «Pagos y aplicaciones» + «Notas de crédito y cargo» («Pagos \| Notas de crédito y cargo»); Rentabilidad = «Rentabilidad por orden» + «Rentabilidad por Unidad de Producción» («Por orden \| Por trabajo en proceso»). «Compras y CxP» se llama «Compras y pagos a proveedores» y conserva sus subvistas. |
| D-F4 | 2026-12-03 | «Quita cualquier cosa que esté duplicada»: cada cifra y cada acción vive en un solo lugar del módulo (RF-50). |
| D-F5 | 2026-12-03 | Por D-F4, «Inventario · valuación» sale de Finanzas: la valuación ya está en Inventarios › Valor y reportes › Valor del inventario. Quien la veía en Finanzas por el permiso de costos de inventario (`inventario.costos`, p. ej. «Pagos y costos», DEC-5) la sigue viendo, ahora en Inventarios. Los apartados «por categoría y almacén» y «movimientos valorados del periodo» (con su filtro desde/hasta), que Inventarios no tenía, pasan a Inventarios › Valor del inventario para no perderse. |
| D-F6 | 2026-12-03 | Nombres llanos: «pagos a proveedores» (no «CxP»), «orden de compra» (no «OC» suelto), «trabajo» (no «UP» ni «Unidad de Producción»), «Días promedio de cobro» (no «DSO»). Los folios (OC-, NCR-, CAR-, PAG-…) se conservan. |
| D-F7 | 2026-12-03 | Ninguna pantalla muestra fórmulas, definiciones ni reglas internas («Saldo = importe − pagos…», «Cuadra: saldo inicial + movimientos…», «FIFO», «ACC-04», «FIN-09», nombres de ajustes o permisos como `finanzas.aging` o «requiere finanzas.cxp»), ni la insignia de facultades («aplica · reversa · …», «Solo lectura»), ni el subtítulo «datos del servidor · fecha del laboratorio». Se conservan los recuadros de datos que solo da el laboratorio (configuración pendiente, depreciación, estimaciones del trabajo en proceso, tolerancia de la factura). Misma regla que D-I7. |
| D-F8 | 2026-12-03 | Filtros con nombre visible («Estado: Con saldo»), «Quitar filtros» cuando hay alguno puesto y «Mostrando N de M» en las listas. |
| D-F9 | 2026-12-05 | «NINGUNA nota con fórmulas» (David, 2026-12-05, regla B5 del ERP): es ley para todo el ERP, sin excepciones. Ninguna pantalla explica con notas cómo se calcula un importe, una cifra, una fecha o un estado: ni abierta, ni plegable, ni en un `title`, ni como «¿Cómo se calcula?» o «¿Cómo funciona?». Como máximo, una línea de uso en lenguaje llano. Prevalece sobre cualquier otra parte de esta SPEC. |

**No cambian:** DEC-5 (Nómina para quien tiene «Pagos y costos», también sin `finanzas.leer`), AUD-53 (su pantalla de
inicio es Finanzas › Nómina), las banderas `puede.*` del servidor, la decisión de cobranza y su reversión (AUD-69, AUD-81,
AUD-84), el aviso de efectivo por recibir con su enlace a Logística › Caja, la impresión del estado de cuenta, los
cuatro ojos de nómina y los importes restringidos («Restringido») de las cuentas por pagar (FIN-FR-125).

## 2. Estructura del módulo

**RF-01.** La barra muestra **Cuentas por cobrar**, **Pagos**, **Estados de cuenta**, **Compras y pagos a proveedores** y
**Rentabilidad**, con sus conteos. «Más» lleva **Nómina**, **Activos y reposición** y **Configuración** (D-F1). Si la
vista abierta está en «Más», se muestra también en la barra, marcada. Si la sesión no puede abrir ninguna vista
principal (quien solo tiene «Pagos y costos»), sus vistas de «Más» se muestran directamente en la barra y no hay «Más»
**[I]**: D-F1 no le deja una barra vacía.

**RF-02.** Claves internas: `cxc`, `pagos`, `estados`, `compras`, `rentabilidad`, `nomina`, `activos`, `configuracion`.
Las claves anteriores siguen funcionando (Inteligencia, Equipos, Dentistas, notificaciones y direcciones guardadas):
`resumen` → `cxc`; `aging` → `cxc` › Antigüedad; `cobranza` → `cxc` › Cobranza; `notas` → `pagos` › Notas de crédito y
cargo; `flow-economics` → `rentabilidad` › Por trabajo en proceso; `inventario` → Inventarios › Valor y reportes › Valor
del inventario (D-F5). Una dirección guardada con clave anterior abre la vista nueva; los botones sí abren la subvista.

**RF-03 · Un solo renglón.** (sin «← Órdenes»: AUD-66 anulada por David el 2026-12-05; el logo lleva al inicio) Finanzas no tiene renglón de título ni subtítulo. En el renglón de la barra: en el centro las vistas; a la derecha «Resumen» y «Actualizar». El aviso de efectivo
por recibir (`fin-aviso-caja`) se conserva debajo, solo cuando hay efectivo por recibir.

**RF-04 · Conteos de la barra** (de `GET /finanzas/contadores`, sin cambios en la API): Cuentas por cobrar: cuentas con
saldo; Pagos: pagos con remanente; Compras y pagos a proveedores: facturas de proveedor vencidas. Estados de cuenta y
Rentabilidad no llevan conteo.

**RF-05 · Permisos.** Toda vista exige `finanzas.leer`, salvo Nómina (`nomina.leer`, DEC-5). Activos exige además
`equipos.leer`. Dentro de las vistas unidas, cada subvista conserva la regla de la pestaña que era (hoy todas exigen solo
`finanzas.leer`). Las acciones siguen las banderas `puede.*` de hoy. Cambio único (D-F5): en `lib/orderConfig.js`,
Finanzas deja de tener la pestaña `inventario` y la vista Valor del inventario de Inventarios se abre con
`inventario.costos` aunque falte `inventario.leer` (como Compras, AUD-21), para que «Pagos y costos» no pierda la
valuación. Quien solo ve Nómina arranca en Nómina (AUD-53).

## 3. Resumen

**RF-10.** El botón «Resumen» abre una ventana con las cifras del panel lateral, de la pestaña Resumen y de las tarjetas
de «Compras y CxP» que se retiran, sin cambios en la API (`GET /finanzas/resumen`, `/finanzas/contadores`,
`/finanzas/cxp/resumen`, `/nomina/resumen` con `nomina.leer`, `/equipos/vida-util` con `equipos.leer`):
- **Por cobrar:** saldo por cobrar, vencido, por decidir, anticipos, pagos del mes, cuentas con saldo, cuentas vencidas y
  «Días promedio de cobro» (hoy sin cálculo: dice que aparecerá cuando el laboratorio defina cómo medirlo, sin fórmula).
- **Por pagar:** saldo por pagar, vencido, vence en 7 días, comprometido en órdenes de compra, recibido sin factura,
  anticipos a proveedores y por conciliar (con «Restringido» donde hoy lo dice, FIN-FR-125).
- **Seguimiento:** pagos por aplicar y casos de cobranza activos.
- **Nómina y activos:** nómina por pagar (con `nomina.leer`) y activos por reponer (con `equipos.leer`).
- **Cargos y pagos por mes:** la tendencia mensual que hoy está en la pestaña Resumen.
Cada cifra lleva a su vista o subvista y solo aparece si la sesión puede abrirla (AUD-65). La antigüedad por tramos y los
pagos recientes no van en el Resumen: viven en Cuentas por cobrar › Antigüedad y en Pagos (D-F4). Quien solo ve Nómina
(«Pagos y costos», DEC-5) abre el Resumen con la nómina por pagar, la cifra que le daba el panel lateral. Se recarga con «Actualizar».

## 4. Vistas de la barra

**RF-20 · Cuentas por cobrar** (D-F3). Selector «Por cliente | Antigüedad | Cobranza».
- **Por cliente** (lo que era Cuentas por cobrar): árbol cliente › dentista › cargo con saldo, vencido y estado; por
  cliente, «Estado de cuenta» y «Pagos». El cargo por decidir muestra su estado y «Ver en Antigüedad» (D-F4: «Decidir» y
  «Revertir» viven en Antigüedad). La nota de crédito se emite en Pagos › Notas (D-F4). «Avisar saldos vencidos» (antes
  «Evaluar y avisar vencidos», con `puede.cobranza`). Se quitan la leyenda «Cliente → Dentista → Cargo», el renglón con
  la regla del saldo y el pie con totales (D-F7, D-F8).
- **Antigüedad** (lo que era Antigüedad de saldos): tramos, «Por decidir» con «Decidir» y «Revertir decisión», «Se
  cobra» y clientes por tramo. Sin «DSO» (va en el Resumen).
- **Cobranza:** casos, responsables y gestiones, como hoy, con su aviso de que no envía mensajes (FIN-FR-121).

**RF-21 · Pagos** (D-F3). Selector «Pagos | Notas de crédito y cargo». Pagos: registrar, aplicar, reversar y
comprobantes, como hoy; el botón de propuesta deja de decir «FIFO» (D-F7). Notas: lista, «Nota de crédito» y «Nota de
cargo»; la nota de crédito admite elegir el cargo como hoy (FIN-FR-135).

**RF-22 · Estados de cuenta.** Cliente, periodo, saldos y movimientos, «Imprimir». La comprobación de que el estado cuadra
se conserva, sin la fórmula en pantalla (D-F7).

**RF-23 · Compras y pagos a proveedores** (D-F3). Subvistas: Órdenes de compra, Facturas de proveedor, Pagos a
proveedores y Antigüedad (antes «Compras (OC)» y «Antigüedad CxP»). Se quitan las seis tarjetas de arriba (D-F4: sus
cifras van en el Resumen, RF-10). «Solo lectura (requiere finanzas.cxp)» se quita: lo que no se puede hacer no se ofrece.

**RF-24 · Rentabilidad** (D-F3). Selector «Por orden | Por trabajo en proceso». Por orden es «Rentabilidad por orden»;
Por trabajo en proceso es «Rentabilidad por Unidad de Producción» con nombres llanos (D-F6) y su recuadro de
estimaciones del laboratorio.

## 5. Vistas de «Más»

**RF-30 · Nómina** (antes «Nómina productiva»): la misma función de hoy, sin encabezado propio.
**RF-31 · Activos y reposición:** como hoy, con la nota de depreciación (dato del laboratorio).
**RF-32 · Configuración:** los ámbitos editables como hoy; el bloque «Fuera del alcance» se queda sin claves internas
(ACC-04) ni «FIFO»: dice en palabras llanas qué no hace el sistema.

## 6. Reglas de texto y de estado

**RF-40 · Sin fórmulas (D-F7).** Ningún texto visible explica cómo se calcula algo ni nombra reglas, ajustes o permisos
técnicos. Los recuadros de configuración pendiente dicen qué falta en palabras llanas («la configuración de antigüedad»,
no `finanzas.aging`). Los comentarios del código sí pueden explicarlo.
**RF-41 · Filtros (D-F8).** Nombre visible, «Quitar filtros» solo con filtros puestos (antes «Limpiar») y «Mostrando N de
M» en las listas.
**RF-42 · Nombres llanos (D-F6)** en todo texto visible del módulo. Los nombres de campos del API y las claves internas
no cambian.

## 7. Duplicados retirados (D-F4)

**RF-50.**
| Qué estaba repetido | Dónde queda | Qué se quita |
|---|---|---|
| Saldo, vencido y antigüedad (panel, pestaña Resumen, Antigüedad) | Totales en el Resumen; tramos en Cuentas por cobrar › Antigüedad | Panel lateral y pestaña Resumen |
| Cifras de cuentas por pagar (panel y tarjetas de Compras y CxP) | Resumen › Por pagar | Las seis tarjetas de Compras y pagos a proveedores |
| «Decidir» y «Revertir» (Cuentas por cobrar y Antigüedad) | Cuentas por cobrar › Antigüedad | Los botones del árbol Por cliente |
| «Nota de crédito» (cargo en Cuentas por cobrar y vista Notas) | Pagos › Notas de crédito y cargo | El botón del cargo en Por cliente |
| «DSO» (panel y Antigüedad) | Resumen, como «Días promedio de cobro» | Los textos de Antigüedad |
| Valuación del inventario (Finanzas e Inventarios) | Inventarios › Valor y reportes › Valor del inventario | La pestaña de Finanzas (D-F5). Incluye ahora los apartados por categoría y almacén y los movimientos valorados del periodo, que venían de esa pestaña |
| Facultades de la sesión (insignia y botones) | Los botones que se ofrecen | La insignia |
| Contadores al pie de la lista | «Mostrando N de M» | El pie |

## 8. Afecta a otros módulos

| Módulo | Qué cambia |
|---|---|
| Navegación | `lib/navegacion.js` lista las vistas de RF-02 y traduce las claves anteriores (`CLAVES_ANTERIORES.finanzas`). `lib/orderConfig.js`: se quita la pestaña `inventario` de Finanzas y se aplica RF-05. |
| Layout | Se retira el panel lateral de Finanzas (`layout/summaries/FinanzasSummary.jsx`); `DashboardPage` deja Finanzas sin panel ni título. |
| Inventarios | Valor del inventario se abre también con solo `inventario.costos` (D-F5). |
| Inteligencia, Equipos, Dentistas | Sus botones siguen usando las claves de hoy (`rentabilidad`, `compras`, `activos`, `estados`); los que abren Finanzas sin clave abren Cuentas por cobrar. |

**SPECs y documentos.** `specs/11-finanzas/spec.md`: FIN-FR-120 (estructura), FIN-FR-134 («Decidir» en Antigüedad; nota de
crédito en Notas), FIN-FR-136 (sin la fórmula en pantalla) y FIN-FR-138 (Resumen en ventana, «Días promedio de cobro») se
actualizan en la misma rama. La decisión D-F5 se anota en `docs/DECISIONES-DISCREPANCIAS-SPEC.md` porque cambia dónde ve la
valuación quien tiene «Pagos y costos» (DEC-5).

## 9. Pruebas y criterios de aceptación

Se ajustan, sin perder aserciones de comportamiento, las pruebas que nombran pestañas anteriores: cada acción se prueba en
su nuevo lugar (la decisión de cobranza desde Antigüedad, la nota de crédito desde Notas, la valuación desde Inventarios).
Se conservan los `data-testid` existentes; las vistas usan `fin-tab-<clave>` y cada subvista que antes era pestaña lleva
`fin-tab-<clave anterior>` (`fin-tab-aging`, `fin-tab-cobranza`, `fin-tab-notas`, `fin-tab-flow-economics`). El que
desaparezca se anota en el PR.

- CA-F01: la barra muestra las cinco vistas de D-F1 y «Más» con Nómina, Activos y reposición y Configuración, según permisos.
- CA-F02: sin panel lateral ni renglón de título ni «← Órdenes»; «Resumen» y «Actualizar» en el renglón de la barra.
- CA-F03: el Resumen muestra las cifras de RF-10 y cada una abre su vista.
- CA-F04: las claves anteriores (RF-02) abren la vista y subvista nuevas; `inventario` abre Inventarios › Valor del inventario.
- CA-F05: quien solo tiene «Pagos y costos» ve Nómina en Finanzas y la valuación en Inventarios, como antes en Finanzas.
- CA-F06: «Decidir», «Revertir decisión» y la nota de crédito aparecen una sola vez en el módulo (RF-50).
- CA-F07: ningún texto visible contiene las frases prohibidas de D-F7 ni «CxP», «DSO», «UP» o «FIFO».

## 10. Discrepancias SPEC–código y con la maqueta

- **Nómina en la maqueta** muestra columnas de ejemplo (piezas, a destajo, ajustes); la vista conserva las columnas de hoy.
- **Botones de ejemplo de la maqueta que no existan** en el ERP no se agregan.
- **D-F5** cambia dónde se ve la valuación para «Pagos y costos» (de Finanzas a Inventarios); se anota en
  `docs/DECISIONES-DISCREPANCIAS-SPEC.md` con la frase de David.

**Fuera de alcance.** Reglas de negocio, API, migraciones y ajustes de Finanzas y Nómina; las vistas de Inteligencia y de
Dentistas (sus rediseños vienen después).
