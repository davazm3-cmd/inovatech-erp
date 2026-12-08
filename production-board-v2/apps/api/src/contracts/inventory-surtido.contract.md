# Contrato: módulo Inventario · reserva y surtido

**Estado (2026-10-09, H-106):** al día con el código de `dev` en §1 (emisores del evento), §3 (reserva al aprobar, índice de la migración 040 y resultado de la entrega) y en el estado de cada pieza. Lo que no se comprobó línea a línea: §2 (resoluciones), §4 y §5 (surtido y sus consultas) y el anexo §6; se conservan como estaban.

Estado: reserva **implementada** (`inventory_reservation_consumer` en `src/inventory.js` y `reservarAlAprobar` en `src/dominio/reservas.js`); surtido **implementado** (comando `surtirMaterial`, `src/surtido.js`). Este documento fija qué recibe cada pieza del dispatcher y qué produce. Los datos de desarrollo son de ejemplo (`src/semillas`).

## 1. Evento consumido: `orden_enviada` (schema 2)

Lo emiten tres comandos, siempre en su misma transacción y con `schema_version` `'2'`:

- **`enviarOrden`** (`src/orders.js`): al capturar la orden, con la demanda de todos sus trabajos.
- **Corrección de la orden** (`src/modulos/correccion-ordenes.js`): un evento nuevo con la demanda corregida de los trabajos que cambian de producto o de cantidad y la de los agregados. Si la orden tiene un `orden_enviada` sin procesar para esos trabajos, responde `409 DEMANDA_PENDIENTE`. Puede traer `demand[i].material_coverage` (material entregado por resolver; informativo, el consumidor no lo reserva).
- **Material adicional** (`reservarAdicional`, `src/dominio/custodia.js`, llamado desde `src/modulos/inventarios/custodia.js`): un evento de un solo trabajo con `content.origin = 'material_adicional'` y `demand[0].material_adicional`. Antes cancela la reserva pendiente de ese artículo y la suma a lo adicional. También responde `409 DEMANDA_PENDIENTE` si hay un evento sin procesar del trabajo.

El almacén de `content.warehouse_id` sale de `almacenPredeterminado` al emitir el evento. Fila de `business_events`:

| Campo | Tipo | Significado |
|---|---|---|
| `id`, `laboratory_id`, `order_id`, `actor_id`, `operation_id` | uuid | Identidad y trazabilidad al comando |
| `type` | `'orden_enviada'` | Único tipo consumido hoy |
| `schema_version` | `'2'` | Cualquier otro valor hace fallar el evento |
| `sequence` | bigint | Orden de procesamiento |
| `content.warehouse_id` | uuid | Almacén fijado al crear la orden. Inmutable; el consumidor **no** lee configuración |
| `content.work_ids` | lista de uuid | Trabajos del evento; mismo conjunto que `demand` |
| `content.demand[]` | lista | Instantánea de demanda por trabajo, ver abajo |

`content.demand[i]`:

| Campo | Tipo | Notas |
|---|---|---|
| `work_id`, `client_work_key` | uuid | Trabajo de la orden |
| `category` | text | `fija`, `removible`, `implante` exigen materiales |
| `catalog_item_id`, `catalog_item_version` | uuid, text | Versión exacta de la variante |
| `work_quantity` | text numérico | Cantidad del trabajo |
| `recipe_version` | text o null | null = sin receta al capturar |
| `lines[]` | `{sku_id, sku_code, quantity, unit, per_unit, route_node}` | `quantity = per_unit × work_quantity`, calculado en `numeric` |
| `warnings[]` | text | `empty_recipe_detected` cuando la categoría exige materiales y no hay líneas |

## 2. Datos que usa el consumidor (orden de precedencia cerrado)

1. **Snapshot** `content.demand`, validado (`validateSnapshot`): ids, categorías, sin trabajos ni SKUs repetidos, `work_ids` y `demand` con el mismo conjunto, trabajos pertenecientes a la orden.
2. **Resolución seleccionada**: solo `business_events.selected_resolution_version`, leída de `event_resolutions (laboratory_id, event_id, version)`. Nunca `MAX(version)` ni "la última". Forma: `[{work_id, lines:[{sku_id, quantity, unit}]}]`, parcial por trabajo; sustituye por completo las líneas de los trabajos incluidos.
3. **Demanda efectiva** (`effectiveDemand`): todos los trabajos del snapshot; los incluidos toman las líneas de la resolución; los demás conservan las suyas. Nada se añade ni se elimina. Un trabajo crítico (`fija`, `removible`, `implante`) sin líneas es `DEMANDA_CRITICA_VACIA` y el evento falla.

Prohibido en el consumidor: consultar `recipes` o `recipe_lines`, invocar `demandSnapshot`, buscar recetas vigentes o usar una versión distinta de la seleccionada. Las recetas solo sirven fuera del consumidor para preparar una propuesta administrativa.

### Autorización y reanudación: comando `autorizarYReanudar`

`POST /api/v1/inventario/resoluciones` con `Idempotency-Key`. **Contrato vigente: 2** (incremento III-A, migración 017).
- **Cuerpo.** `{contract_version:'2', event_id, expected_state_token, authorized_demand, reason}`, estricto. Actor y laboratorio salen de la sesión. Permiso `inventario.resolver` con alcance `laboratorio`.
- **Persistencia.** La hace `authorize_and_resume_v2`, única ruta SQL accesible al runtime. En una transacción comprueba:
  1. autoridad y operación reservada;
  2. `FOR UPDATE` del evento;
  3. `EVENTO_INEXISTENTE`, `EVENTO_PUBLICADO`, `EVENTO_NO_ADMITIDO`, `ESTADO_CAMBIADO` (token de `event_state_token`), `EVENTO_NO_EN_CUARENTENA` y `ERROR_NO_RESOLUBLE` (solo `DEMANDA_CRITICA_VACIA`), en ese orden.

  Después delega en `authorize_and_resume` (014) la validación de snapshot y demanda, la versión, la auditoría, la vinculación y la reanudación.
- **Función 014.** Ya no es ejecutable por el runtime ni por `PUBLIC`. El owner no queda restringido.
- **Contrato 1 retirado** (decisión de David, 2026-10-06). El cuerpo solo admite `contract_version: '2'`: uno con `'1'` responde `400 DATOS_INVALIDOS` sin dejar filas, y ya no se reproducen operaciones del contrato 1.
- **Respuestas.** Toda respuesta (directa, replay y `GET /api/v1/inventario/resoluciones/operaciones/:operationId`) se proyecta con `projectResolutionReceipt`: mensajes de catálogo, sin `previous.last_error` ni `result.message` crudos. Los resultados almacenados no se reescriben.
- **Aceptación.** No publica ni procesa el evento.
- **Intención desconocida (incremento IV).** Una intención sin resultado se cierra con `POST /api/v1/inventario/resoluciones/operaciones/:operationId/cerrar` (ver `inventory-cuarentena.contract.md` §9).
- **Cierre de surtido (`POST /inventario/surtidos/:operationId/cerrar`).** Si la clave ya está cerrada como intención de resolución, responde `409 OPERACION_REUTILIZADA`. El resto de su contrato no cambia.

## 3. Efectos, garantías y fallos

- Bloqueo: **siempre** por `lockStockKeys(client, config, warehouse_id, sku_ids)`, único punto de entrada. Ordena SKUs alfabéticamente, toma `stock_key_lock` por cada uno y luego bloquea filas de `stock_balances` por `(sku_id, lot_id, warehouse_id)`. Los triggers repiten el advisory lock como última defensa y no ordenan.
- **Cuándo se reserva (D1, migración 048).** En el perfil ERP la reserva nace al aprobar la orden:
  - El consumidor toma `order_admin` con `FOR SHARE`. Si la orden no está aprobada, o está cancelada, valida y publica el evento sin reservar (`pendiente_aprobacion` u `orden_cancelada`). La demanda queda congelada.
  - Al aprobar (`src/modulos/tablero-ordenes.js`), `reservarAlAprobar` reserva la demanda vigente de cada trabajo no retirado (`inventory_work_demand`, migración 055): la del último `orden_enviada` completo, con su resolución seleccionada. El evento de material adicional no cuenta como demanda vigente. Desde la 081, esa demanda se lee ya desplegada de `inventory_work_demand_current` y sus líneas, que los disparadores de la demanda escriben en la transacción del evento o de la resolución. El resultado es el mismo.
  - **D20:** a cada línea se le resta lo aceptado (`inventory_demand_differences` con `status = 'aceptada'`) en la versión vigente del trabajo. Una línea que ya tiene reserva no cancelada no se repite. Lo que queda en cero no se reserva.
  - Si el evento aún no se procesó al aprobar, lo reserva el consumidor al procesarlo. La aprobación toma el candado exclusivo: reserva el último en llegar.
  - Rechazo de la aprobación: solo `409 DEMANDA_INVALIDA` (evento fuera de contrato). El material nunca la rechaza (David, 2026-12-07; migración 259): un almacén o un artículo inactivo, o una existencia que no alcanza, dejan la reserva en `faltante`, y `409 ALMACEN_INACTIVO` y `409 ARTICULO_INACTIVO` ya no existen en la aprobación.
  - **Falta de material (David, 2026-12-07).** Las unidades de producción de una orden con reservas `faltante` quedan en la espera de la UP (194) con el motivo exacto «Falta de material», a nombre de la cuenta «Sistema (planificador)» y con su propia operación (`retenerPorMaterial`): al incorporar la orden (`incorporarTrabajos` desde Captura y desde el tablero) y cuando el consumidor reserva con faltantes de una orden que ya tiene unidades (`src/dominio/espera-material.js`).
  - `config.reservarAlCapturar` es solo una costura de prueba que recrea la reserva al capturar.
- **Trabajos cerrados (H-13).** Un trabajo entregado, cancelado o retirado no reserva; queda en `omitted_works` (`trabajosCerrados`, `src/inventory.js`).
- Escritura: una fila en `stock_reservations` por `(work_id, sku_id)` con `status` `reservada` si disponible ≥ cantidad, si no `faltante`. Disponible = Σ `on_hand` del SKU en el almacén − Σ `(quantity − fulfilled)` de reservas abiertas, en SQL. Sin `ON CONFLICT`: un duplicado inesperado revierte. Nunca se rechaza la orden.
- Postcondición exacta antes de la entrega: las reservas del evento coinciden fila a fila con la demanda efectiva por `(laboratory_id, source_event_id, order_id, work_id, sku_id, warehouse_id, unit, quantity numérica)`; sin faltantes ni extras (`POSTCONDICION_RESERVAS`).
- Idempotencia: `event_deliveries (event_id, consumer)` y el índice único parcial `stock_reservations_work_sku_pendiente` sobre `(laboratory_id, work_id, sku_id)` con `status IN ('reservada','faltante')` (migración 040). Hay a lo sumo una reserva pendiente por trabajo y artículo; las `surtida` y `cancelada` quedan como historia. (Reemplazó al índice `status <> 'cancelada'` de la 035, que a su vez reemplazó la restricción `UNIQUE` original de la 006.)
- Entrega registrada (`outcome`): `{status, warehouse_id, lines, reserved, shortages, resolution_version|null, resolution|null}`, con `lines`, `reserved` y `shortages` como conteos. `status`:
  - `reserved`: reservó; además trae `lab_date` y, si hubo, `omitted_works`.
  - `pendiente_aprobacion` u `orden_cancelada`: no reservó (D1, D2).
  - `trabajos_cerrados`: todos los trabajos estaban cerrados; trae `omitted_works`.
- Fallo (lanza error, el dispatcher cuenta intento, backoff 2^n × 10 s desde `clock_timestamp()`, cuarentena al 5.º): schema distinto de 2, snapshot inconsistente, `warehouse_id` ausente o inexistente, trabajo crítico sin demanda efectiva, resolución seleccionada inexistente o inválida, discrepancia de postcondición, cualquier error de PostgreSQL. Límite: si la conexión cae antes del `COMMIT`, el intento no queda registrado; el evento vuelve a quedar libre e intacto.

## 4. Comando `surtirMaterial` (almacenista) · Fase 3.1

`POST /api/v1/inventario/surtidos` con `Idempotency-Key` (UUID) por `runCommand`, `command='surtirMaterial'`, permiso v1 `inventario.surtir` evaluado con las concesiones existentes contra el dentista solicitante de la orden (alcance `laboratorio`, `dentista` o `solicitante_vinculado`). Actor y laboratorio salen de la sesión. Cuerpo estricto, campos desconocidos rechazados; hasta 200 líneas por petición como límite técnico (`bodyLimit` 256 KiB), no regla de negocio.

```json
{"contract_version":"1","order_id":"<uuid>","warehouse_id":"<uuid>","lines":[{"reservation_id":"<uuid>","lot_id":"<uuid>","quantity":"1.2500"}]}
```

Del cliente solo se aceptan identificadores y cantidades. SKU, unidad, trabajo, pendiente, saldo y estado salen de las reservas y saldos persistidos.

**Origen.** Bajo bloqueo, cada reserva se contrasta con su `source_event_id`: el evento existe en el laboratorio, es `orden_enviada` schema 2, pertenece a la misma orden, su snapshot congeló un `warehouse_id` válido igual al de la reserva, y el almacén solicitado es el de la reserva. Cualquier discrepancia es `ORIGEN_INCONSISTENTE` (422), antes de escribir. El evento se lee sin bloqueo porque su contenido es inmutable por trigger, y bloquearlo invertiría el orden que usa el dispatcher.

**Validación.** Cantidades como texto positivo, hasta 10 enteros y 4 decimales, sin exponente ni redondeo (`validateQuantity`). Sin líneas repetidas por `(reservation_id, lot_id)`. Toda reserva pertenece a la orden, al laboratorio y al almacén indicado. Cada lote pertenece al laboratorio y al SKU de su reserva. Una reserva puede repartirse entre lotes; las cantidades se agrupan por reserva y por posición `(sku, lote)` antes de comparar, en `numeric` dentro de PostgreSQL.

**Protocolo transaccional.** Lectura sin bloqueo para conocer los SKUs → `lockStockKeys` una sola vez (advisory por SKU y filas de saldo, orden global) → reservas `FOR UPDATE` por id ascendente → relectura y validación bajo bloqueo → movimientos → reservas → evento → confirmación por `runCommand`. Una línea inválida revierte todo; no hay éxito parcial dentro de una petición.

**Invariantes.** Por reserva: `Σ solicitado ≤ quantity − fulfilled` (`CANTIDAD_EXCEDE_PENDIENTE`). Por posición: `Σ solicitado ≤ on_hand` (`EXISTENCIA_INSUFICIENTE`); `CHECK(on_hand ≥ 0)` es la última defensa. Por línea: un `stock_movements` tipo `surtido` con cantidad negativa, `order_id`, `work_id`, `lot_id`, `warehouse_id`, `actor_id`, `operation_id`; el saldo cambia solo por el trigger del libro mayor. Por reserva: `fulfilled` avanza por la suma surtida y pasa a `surtida` al igualar `quantity`.

**Códigos.** `ORDEN_INEXISTENTE` 404, `NO_AUTORIZADO` 403, `SURTIDO_INCONSISTENTE` 422, `ORIGEN_INCONSISTENTE` 422, `RESERVA_NO_SURTIBLE` 409, `CANTIDAD_EXCEDE_PENDIENTE` 409, `EXISTENCIA_INSUFICIENTE` 409. Todos son rechazos terminales persistidos por `runCommand`; el replay devuelve el mismo rechazo.

**Evento `material_surtido` (schema 1)**, en la misma transacción: `{order_id, warehouse_id, reservations:[{reservation_id, work_id, sku_id, unit, issued, fulfilled, quantity, status}], lines:[{movement_id, reservation_id, work_id, sku_id, lot_id, quantity (positiva), unit}]}`, con `actor_id` y `operation_id` en las columnas de trazabilidad. Tratamiento por el dispatcher: `material_surtido` está declarado en `dispatcher.deferredTypes` como tipo **conocido sin consumidor activo**. Queda en el outbox sin publicar, sin intentos, backoff ni cuarentena, hasta que un dispatcher registre un consumidor para ese tipo; entonces se procesa con su contenido original. Los tipos que no están ni en `deferredTypes` ni en `consumers` siguen fallando con `TIPO_SIN_CONSUMIDOR` hasta la cuarentena. No hay consumidores vacíos ni entregas simuladas.

**Respuesta (201)** y acuse de replay, proyección cerrada: `{operation_id, order_id, warehouse_id, event_id, reservations[], movements[{movement_id, reservation_id, lot_id, quantity}]}`.

### Reglas de dominio autorizadas (H1) · definición compartida en `stock-availability.js`

Para cada clave K = (laboratory_id, warehouse_id, sku_id) y fecha del laboratorio D:

- **E** = Σ `on_hand` de lotes elegibles: `expires_at` no nulo y ≥ D. Un lote vencido o sin fecha no se surte, no respalda reservas y no cuenta en E. El saldo físico no se ajusta por vencimiento.
- **C** = Σ `quantity − fulfilled` de reservas `reservada`. Una `reservada` protege su pendiente frente a otras órdenes, sin asignar lote. `faltante`, `surtida` y `cancelada` no cuentan.
- **L** = max(0, E − C), existencia utilizable libre.

**Creación de reservas** (consumidor y `reservarAlAprobar`, mismo criterio): `reservada` si la cantidad completa ≤ L, si no `faltante`; sin protección parcial; los compromisos creados antes en la misma transacción cuentan en C; orden de procesamiento existente, sin prioridades.

**Precisión de agregados**: cada cantidad individual y cada columna es `numeric(14,4)`; los agregados R y F entre reservas se conservan como `numeric` sin precisión restringida, de modo que una suma como 12000000000.0000 se compara exacta sin desbordar.

**Surtido**, por K y petición, con R = solicitado a `reservada` y F = solicitado a `faltante`, tras bloqueos y relectura: (a) por reserva `Σ ≤ quantity − fulfilled`; (b) por posición `Σ ≤ on_hand` del lote, elegible y del SKU y almacén; (c) `F ≤ max(0, E − C)`; (d) `E − R − F ≥ C − R`. E < C rechaza por déficit sin reasignar. Códigos: `LOTE_NO_ELEGIBLE` 409 (vencido o sin fecha), `COBERTURA_INSUFICIENTE` 409 (c o d), además de los existentes. Ejemplos: E=10, C=10, F=1 rechaza; E=14, C=10, R=5, F=4 acepta y deja E=5, C=5; R=5, F=5 rechaza.

**Estados tras el surtido**: `fulfilled < quantity` conserva `reservada` o `faltante`; `fulfilled = quantity` pasa a `surtida`; `surtida` y `cancelada` rechazan nuevas entregas. Desde el 2026-12-07 una reserva `faltante` vuelve sola a `reservada` cuando entra material (migración 259): cada movimiento positivo del libro mayor (`insertarMovimiento`, la recepción directa de `src/recepcion.js`) reintenta, dentro de su misma transacción y con la clave ya bloqueada, las `faltante` de esa clave en este orden: primero las órdenes con prioridad Alta y después las demás (David, 2026-12-08: «Prioridad alta, cuando llega el material tienen prioridad sobre las demas»); dentro de cada grupo, por fecha de aprobación de la orden y luego la creación: pasa a `reservada` si su cantidad pendiente completa cabe en L (sin protección parcial) y deja la acción `protegida`; en la primera que no cabe se detiene (FIFO estricto: una orden grande no se queda sin material por las chicas que llegaron después). Si la orden ya no tiene ninguna `faltante`, sus unidades en espera con el motivo «Falta de material» se liberan (`liberarPorMaterial`, comando del sistema); las esperas con otro motivo no se tocan. Si una persona libera a mano una unidad retenida por material, el sistema no la retiene de nuevo mientras siga el mismo faltante; si después aparece un faltante nuevo de su trabajo (una reserva creada o degradada a `faltante` después de esa liberación), la vuelve a retener (David, 2026-12-08: «SI vuelve a faltar material el sistema lo vuelve a detener»). El surtido no recalcula.

**Fecha del laboratorio**: un único instante capturado tras adquirir los bloqueos de inventario (`clock_timestamp()`), convertido a fecha en `config.laboratoryTimezone` (IANA). Todas las comprobaciones de elegibilidad de la operación usan esa fecha. El instante solo puede sustituirse por una costura en proceso para pruebas, nunca por HTTP. Zona operativa: `America/Mexico_City`, **confirmada explícitamente por el usuario** y registrada como configuración del servidor (`config.laboratoryTimezone`). No se toma del navegador, del sistema operativo ni de la sesión de PostgreSQL. Sin zona IANA válida el servidor no arranca (`ZONA_HORARIA_NO_CONFIGURADA`, `ZONA_HORARIA_INVALIDA`); no hay fallback. El instante se evalúa una sola vez por operación mediante una CTE `MATERIALIZED`; `at` y `lab_date` derivan del mismo valor. `expires_at` solo lo modifica el owner: el runtime tiene `UPDATE` nominal sobre `stock_lots` negado por trigger (006), así que no hay ruta runtime concurrente que lo cambie.

Fuera de alcance: consumo real y merma del técnico, devoluciones, transferencias, valorización, prioridades, cancelaciones y regularización histórica.

## 5. Consultas del flujo de surtido · Fase 3.2

Acotadas a una orden. Solo lectura: cada respuesta sale de una transacción `REPEATABLE READ READ ONLY` (vista consistente, sin bloqueos de escritura). Laboratorio y actor salen de la sesión; permiso `inventario.surtir` con el alcance existente contra el dentista solicitante de la orden; sin ese permiso la respuesta es 403 aunque la orden no exista. Cantidades como texto. E, C y L salen de la definición compartida (`stock-availability.js`); el frontend no las calcula. Una consulta no garantiza disponibilidad futura: `surtirMaterial` decide bajo bloqueo.

| Consulta | Ruta | Respuesta |
|---|---|---|
| Q1 reservas | `GET /api/v1/inventario/ordenes/:orderId/reservas` | `{order_id, evaluated_at, lab_date, timezone, reservations:[{reservation_id, work_id, work_position, sku_id, sku_code, sku_name, unit, warehouse_id, warehouse_code, warehouse_name, quantity, fulfilled, pending, status}]}` |
| Q2 lotes | `GET /api/v1/inventario/ordenes/:orderId/lotes?sku_id=&warehouse_id=` | `{order_id, evaluated_at, lab_date, timezone, key:{warehouse_id, sku_id, sku_code, sku_name, unit, usable (E), committed (C), free (L)}, lots:[{lot_id, code, expires_at, on_hand, eligible, ineligible_reason}]}`. `key` aparece una sola vez; los lotes no llevan disponibilidad propia. SKU y almacén deben corresponder a una reserva de la orden (`SURTIDO_INCONSISTENTE` 422) |
| Q3 listado | `GET /api/v1/inventario/ordenes/:orderId/surtidos?limit=&cursor=` | `{order_id, items:[{event_id, operation_id, issued_at, actor_name, lines}], next_cursor}`; del más reciente al más antiguo por secuencia del evento; `limit` 1 a 50 |
| Recuperación propia | `GET /api/v1/inventario/surtidos/:operationId` | `200 {status:'confirmed', receipt}` · `200 {status:'rejected', operation_id, code, message}` · `200 {status:'closed', operation_id, order_id, closed_at}` · `202 {status:'unknown', operation_id, code:'DESCONOCIDA_O_EN_CURSO'}` |
| Cierre explícito propio | `POST /api/v1/inventario/surtidos/:operationId/cerrar` | Cuerpo estricto `{contract_version:'1', order_id, reason}`; devuelve `closed`, resultado `rejected` ya persistido o referencia `confirmed` con `event_id`. Sesión, CSRF y permiso `inventario.surtir` sobre la orden. |
| Comprobante compartido | `GET /api/v1/inventario/comprobantes/:eventId` | `200 {receipt}` · `404 COMPROBANTE_INEXISTENTE` · `403 NO_AUTORIZADO` |

**Identidad.** `runCommand` identifica una operación por `(laboratory_id, actor_id, operation_id)`; dos actores pueden usar la misma clave. La **recuperación** usa esa identidad completa: laboratorio del servidor, actor de la sesión y clave solicitada, acotada a `surtirMaterial`; nunca devuelve la operación de otro actor. `unknown` significa que ese actor no tiene resultado registrado con esa clave; no demuestra que su petición haya terminado ni que no vaya a confirmar después. El **comprobante compartido** se identifica por `event_id` (con `laboratory_id` y `type='material_surtido'`) y se autoriza contra la orden del evento; el listado entrega `event_id` y la pantalla lo usa para abrirlo.

**Fases en el cliente.** (A) Envío sin resultado definitivo: se conserva la misma clave y, mientras exista en memoria, el mismo cuerpo exacto; tras una recarga solo queda la referencia y se puede consultar, no reenviar. Una intención incierta no se libera por tiempo ni se sustituye: bloquea nuevas intenciones para esa orden hasta tener un resultado definitivo. (B) Surtido confirmado, por la respuesta del POST o por la recuperación. (C) Comprobante disponible o temporalmente no disponible: un fallo al leerlo (403, 404, 5xx o red) no es un rechazo del comando, no borra la referencia confirmada y no provoca reenvío; se reintenta la lectura. Las referencias se guardan por orden: `{operation_id, order_id, created_at}` y, tras confirmar, `{confirmed:true, event_id}`.

`receipt`: `{operation_id, event_id, order_id, issued_at, lab_date, actor:{user_id, display_name}, warehouse:{warehouse_id, code, display_name}, reservations:[{reservation_id, work_id, sku_id, sku_code, sku_name, unit, issued, fulfilled_after, quantity, status_after}], lines:[{movement_id, reservation_id, work_id, work_position, sku_id, sku_code, sku_name, lot_id, lot_code, lot_expires_at, quantity, unit}], dispatch:{event_type, published}}`. Las cantidades surtidas salen de `stock_movements`; el acumulado y el estado de cada reserva en ese momento salen del contenido congelado del evento, nunca del estado actual de la reserva. No depende de `published_at`. 

La recuperación de surtido agrega `closed` al vocabulario anterior. Una intención `unknown` sin payload puede resolverse mediante **cierre explícito en servidor**. No se reconstruye la solicitud original. El usuario confirma la acción: si la operación ya está registrada se recupera su resultado; si no, se registra una clausura append-only en `surtido_intent_closures` con laboratorio, actor, clave, orden, motivo y fecha. La clausura no cancela ni modifica movimientos o reservas.

La migración 015 introduce el bloqueo de identidad antes de insertar tanto `operations` como clausuras. El POST de cierre toma ese mismo bloqueo antes de consultar: si el surtido tiene la clave, espera su COMMIT/ROLLBACK; si el cierre gana, todo INSERT posterior en `operations` con esa identidad se rechaza físicamente con `P0C01`, expuesto como HTTP 409 `OPERACION_CERRADA`. El protocolo de aplicación usa transacciones READ COMMITTED. No se infiere terminación por tiempo, no se expiran clausuras ni se permite reabrir claves. Repetir un cierre devuelve el estado persistido. Una respuesta perdida del cierre conserva la referencia y se recupera por GET o repitiendo el cierre.

El bloqueo de operación precede a los bloqueos autoritativos de permisos y de inventario. Las clausuras no contienen cantidades ni payload. Solo puede cerrarse la clave del actor autenticado; otro actor puede usar el mismo UUID de operación. La pantalla solo vuelve a permitir captura tras un resultado definitivo (`closed`, `rejected` o comprobante confirmado).

## 6. Anexo 040 (perfil `erp`) · el surtido entrega a la custodia de producción

Decisión de David del 2026-10-04 (DEC-INV-1): «El surtido entrega material a custodia de producción y lo asigna al trabajo; no
lo declara consumido. Conserva el valor del material transferido. El consumo descuenta de esa custodia y registra su costo una
sola vez».

**No cambia el contrato de `surtirMaterial`:**
- la solicitud, el acuse, las reglas H1, los rechazos, la recuperación y el cierre son los mismos;
- el movimiento `surtido` sigue siendo una salida del almacén por lote y la reserva avanza igual.

**En el perfil `erp`, además:**
- **Custodia:** en la misma transacción, cada movimiento de surtido crea su custodia en `inventory_delivery_custody`, con
  entregado = asignado y la cantidad del movimiento. La base lo exige: la custodia refleja su movimiento y nace asignada.
  - Los trabajos se bloquean antes que las claves de inventario. Es el orden común con la corrección, la resolución, la
    devolución y el consumo: trabajo → custodias → claves → reservas.
- **Qué es y qué no es lo entregado:**
  - no está disponible para otros trabajos (ya salió del almacén);
  - sigue siendo inventario en proceso, valorado al costo de su salida (`inventory_custody_value`);
  - **no** es costo de la orden.
- **Costo de la orden:** proviene del consumo desde la custodia o directo (`inventory_material_charges`), de la pérdida o de la
  baja de lo entregado.
- **Qué satisface la demanda:** el consumo registrado de la versión vigente del trabajo (`inventory_satisfied_quantity`).
  Que la reserva quede `surtida` ya no implica material completo: el estado de materiales «surtido» se presenta como
  «Material entregado».
- **Devolución:** solo vuelve al almacén lo asignado de la custodia (devolución por UP, o devolución registrada y recibida),
  con un movimiento `devolucion` por entrega que toma el costo de esa entrega. Lo consumido no se devuelve.
- **Un solo significado:** todo surtido del perfil `erp` es una entrega a la custodia; no hay surtidos con otro significado
  (el modelo se consolidó el 2026-10-04 y las bases se instalan desde cero).
