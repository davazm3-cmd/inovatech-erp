# Material por faltar — plan

Rama `feat/material-anticipado` (desde `dev` 727936f; S1–S3, PR #77, fusionado en `dev` 0216777) y `feat/material-captura-revision`
(desde `dev` 0216777; S4). Sin migración. Paso 5 de la hoja de ruta.

## Decisiones de David (2026-10-21)

- Las órdenes muestran «Material faltante» (filtro) y «Faltante» (chip) donde antes decían otra cosa (hecho).
- Una **proyección sin fechas**, por SKU y almacén:
  - **Necesidad** = demanda de las órdenes enviadas y aún sin aprobar + reservas en «faltante».
  - **Disponible** = libre (existencia utilizable menos lo comprometido, igual que en Reorden) + lo pendiente de recibir de
    las órdenes de compra en borrador, enviadas o parciales.
- Si lo disponible no cubre la necesidad:
  - aparece una alerta nueva de Inteligencia, `material_por_faltar`; su activación y severidad se configuran y, mientras no
    se configuren, queda apagada con «sin configurar»;
  - se avisa a Surtido (`inventario.surtir`) con los folios afectados.
- Sin migración.

## Antes de este cambio

- Reorden (`reordenSql`, Inventarios › Reorden) compara la **posición** (libre + en pedido − faltantes) con el
  mínimo de cada artículo. No cuenta la demanda de las órdenes que todavía no se aprueban: una orden enviada no reserva
  hasta su aprobación (D1, `inventoryReservationConsumer`).
- Al aprobar se reserva la demanda vigente; lo que no cabe queda como reserva «faltante» y se avisa
  `inventario.reserva_faltante`. Ese aviso llega **después** de aprobar. Antes de ese momento nadie ve que el material no
  alcanzará.
  - Desde el 2026-12-07 (David, migración 259) la falta de material ya no frena la orden pero sí detiene su trabajo: las UP
    quedan en espera «Falta de material» y se liberan solas cuando una entrada de Inventarios cubre lo que faltaba
    (`dominio/espera-material.js`). Al entrar material se restablecen primero las órdenes con prioridad Alta y luego las demás, por fecha de aprobación (David, 2026-12-08). Una liberación manual exime a la UP solo del faltante en curso: si vuelve a faltar material, el sistema la detiene otra vez. Sigue valiendo el aviso `inventario.reserva_faltante`.
- La demanda vigente de cada trabajo está en `inventory_work_demand_current(_lines)` (081). Solo existe cuando el trabajo
  tiene un evento `orden_enviada`; el almacén viene en el contenido de ese evento (`warehouse_id`).

## Diseño

- **Consulta (`materialPorFaltarSql`, en `abastecimiento-sql.js`).** Por (SKU, almacén), todo en `numeric` y devuelto como
  texto:
  - `D`: suma de `quantity` de las líneas `kind='linea'` de la demanda vigente de trabajos no retirados, de órdenes con
    `approved_at` y `cancelled_at` nulos. El almacén es `business_events.content->>'warehouse_id'` del evento vigente.
    Esas órdenes no tienen reservas (D1), así que no se cuentan dos veces con las reservas.
  - `F`: lo pendiente de las reservas «faltante».
  - `L = greatest(0, E − C)` y `P` (en pedido) con las mismas fórmulas de `reordenSql`.
  - **Por faltar** cuando `D + F > L + P`. Se entrega `falta = D + F − L − P` y los folios de las órdenes que suman
    a `D` o a `F`.
  - Línea sin SKU o sin cantidad (fuera de contrato): no se suma; se cuenta aparte como `lineas_sin_dato` para que no pase
    inadvertida.
- **Lectura `GET /api/v1/inventario/material-por-faltar`** (permiso de leer Inventarios, filtro de conteo ciego como Reorden;
  filtros `warehouse_id` y `q`). Devuelve solo las claves por faltar.
- **Regla de Inteligencia `material_por_faltar`** (fase 2, mismo patrón que `skus_reorden`): ajuste opcional
  `{activa, severidad}` en `inteligencia.reglas`; sin ajuste, «sin configurar»; la semilla de ejemplo la deja activa. El
  detalle lista artículos, almacén, necesidad, disponible, falta y folios.
- **Aviso `inventario.material_por_faltar`** (audiencia `inventario.surtir`, configurable en Configuración › Avisos como los
  demás). No se escribe en una lectura. Se evalúa después de los comandos que cambian la necesidad o lo disponible:
  - el envío de una orden (`POST /api/v1/orders`), que crea la demanda;
  - los mismos puntos que ya llaman a `avisarReorden` (consumos, mermas, transferencias y correcciones), que bajan lo
    disponible.
  Para no repetir: si ya hay un aviso abierto (no resuelto) del mismo artículo, no se crea otro; cuando la clave deja de
  estar por faltar en una evaluación, sus avisos se marcan resueltos (`marcarLeidoParaTodos`).
- **Pantalla:** Inventarios › Reorden gana la sección «Material por faltar» con la tabla de la consulta y el
  recuadro de qué cuenta. Inteligencia › Hoy muestra la alerta nueva cuando está activa.

### Pedidos de Captura en revisión (S4, pedido por David el 2026-10-21)

En Captura el evento `orden_enviada` nace al **aceptar** el pedido (y en ese mismo comando se aprueba y se reserva). Mientras
está en revisión, su trabajo tiene fila en la demanda vigente (081) con `event_id` nulo y sin líneas, así que no entra en `D`
por la demanda vigente. S4 lo cuenta al vuelo, sin escribir nada:

- **Qué cuenta:** trabajos no retirados de órdenes con `review_status='en_revision'`, sin aprobar ni cancelar y sin evento
  `orden_enviada` vigente. Por cada línea de la receta vigente (`recipes.current_recipe_version`) de la versión del trabajo:
  `round(CASE WHEN yield_pieces IS NULL THEN cantidad_receta × cantidad_trabajo ELSE cantidad_trabajo / yield_pieces END, 4)`,
  la misma fórmula del snapshot de demanda (`demandSnapshot`).
- **Almacén:** el predeterminado (`warehouses.is_default`), el mismo que usará la aceptación. Sin almacén predeterminado no
  se cuenta.
- **Se suma a `D`** con el folio del pedido y se entrega aparte como `review_demand` (la pantalla lo muestra en el detalle de
  la necesidad). No se resta `inventory_demand_differences`: antes del evento no hay diferencias aceptadas.
- **Aviso:** se evalúa con los artículos de la receta del pedido cuando entra a revisión (`enviar` en `captura-ciclo.js`, la
  aprobación clínica, retirada por CAP-12, ya no existe) y tras una edición sin aceptar (`captura-edicion-nativa.js`).
  Devolver o cancelar bajan la necesidad sin evaluar: el aviso se resuelve en la siguiente evaluación del artículo, como en
  S3.
- **Al aceptar** el pedido deja de estar sin aprobar: sale de `review_demand` y lo que no quepa vuelve como faltante por `F`.
  No se cuenta dos veces.

## Sprints

| Sprint | Meta | Verificación |
|---|---|---|
| S1 | Consulta y lectura HTTP | lint; test:api focal (caso `mat5_*`) con orden enviada, faltante, OC y libre |
| S2 | Regla de Inteligencia, ajustes, estructura de Configuración, semilla, Hoy | npm test; test:api de inteligencia-f2 y configuración |
| S3 | Aviso a Surtido con folios, sin repetición; pantalla en Inventarios › Reorden | npm test (catálogo de avisos); test:api focal; navegador Chromium y Firefox |
| S4 | Pedidos de Captura en revisión con receta calculada al vuelo (pedido por David, 2026-10-21) | build, lint, npm test; focal `material-por-faltar-captura.test.js` (grupo aislado `api_material_captura`); e2e Chromium y Firefox; test:api completo |

Cierre: build, lint, npm test, test:api completo con caso propio; resultados (aprobadas, fallidas, omitidas, no
ejecutadas) en RELEVO.

**Puerta de abandono:** si contar la demanda sin aprobar obliga a escribir en la demanda vigente (que solo escribe
`inventory_work_demand_refresh`), a reservar antes de aprobar, o a una migración, se detiene y se informa a David con
opciones.

## Estado (2026-10-21)

S1, S2 y S3 hechos y fusionados en `dev` (PR #77, 0216777). S4 hecho en `feat/material-captura-revision` (ver abajo). Ninguna condición de la puerta de abandono se
activó: no hubo migración, no se escribió en la demanda vigente y no se reserva antes de aprobar.

- **Pantalla:** sección «Material por faltar» en Inventarios › Reorden con artículo, almacén, necesidad, disponible, falta
  y folios. El recuadro dice qué se cuenta. Las líneas sin dato aparecen aparte. Usa los mismos filtros de texto y almacén
  de Reorden.
- **Verificación:**
  - build 0, lint 0, `npm test` 979/979;
  - focal API `material-por-faltar.test.js` 7/7 (caso `mat5_s3_aviso`);
  - e2e `tests/erp-material-por-faltar.e2e.mjs` 1/1 en Chromium y 1/1 en Firefox (casos `mat5_ui_c2` y `mat5_ui_f2`);
  - recorrido de Configuración `f3-inteligencia.mjs` correcto (caso `mat5_cfg_f3`);
  - `test:api` completo: ver «Estado S4».
- **Hallazgo del primer `test:api` completo:** los 117 grupos aislados pasaron, pero en el grupo `api`, después de la orden
  de 200 trabajos × 60 líneas de `nucleo-piloto-r3.test.js`, cada `POST /api/v1/orders` se vencía (57014, respuesta 503).
  La consulta leía el almacén del contenido del evento `orden_enviada` (megabytes) una vez por línea. Se corrigió leyéndolo
  una vez por evento (`TRABAJOS_SIN_APROBAR`). Además, el aviso filtra por artículo desde el principio y no cuenta las líneas
  sin dato. Con eso, R3 junto con la prueba focal pasó 21/21 (caso `mat5_r3`) y `npm test` 979/979.

## Estado S4 (2026-10-21)

- Consulta: CTE `cap` en `materialPorFaltarSql` y columna `review_demand`. De paso, `TRABAJOS_SIN_APROBAR` filtra
  `event_id IS NOT NULL` (las filas de 081 sin evento no tienen líneas; no cambia el resultado).
- Aviso: `avisarMaterialPorFaltarOrden` en `dominio/inventarios.js`, llamado en los tres puntos de entrada a revisión y en
  `POST /orders` (orders.js; antes avisaba con las líneas del evento, ahora con la receta de los trabajos de la orden).
- Pantalla: el recuadro de Inventarios › Reorden dice que los pedidos de Captura en revisión cuentan con su receta vigente
  en el almacén predeterminado; el detalle de la necesidad muestra su parte. La nota de Inteligencia lo menciona.
- Puerta de abandono: no se activó (sin migración, sin escribir en la demanda vigente, sin reservar antes de aprobar).
- Verificación: build 0, lint 0, `npm test` 979/979; focal S4 + paso 5 8/8 (caso `mat5_s4_focal`); e2e
  `tests/erp-material-por-faltar.e2e.mjs` Chromium 1/1 y Firefox 1/1 (casos `mat5_s4_ui_c` y `mat5_s4_ui_f`); `test:api`
  completo (antes del cambio en orders.js): exit 0, 119 grupos, 2274 pruebas: 2269 aprobadas, 0 fallidas, 0 canceladas,
  5 omitidas (las mismas preexistentes). Después del cambio en orders.js: lint 0, build 0, `npm test` 979/979 y focal
  material-por-faltar + S4 + nucleo-piloto-r3 22/22 (caso `mat5_s4_final`). No ejecutadas: test:db-isolation e instalación
  (sin migración).
