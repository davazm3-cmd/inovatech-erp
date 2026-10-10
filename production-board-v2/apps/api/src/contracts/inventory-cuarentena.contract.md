# Contrato · consultas administrativas de cuarentena (incremento I)

**Estado (2026-10-09, H-106):** al día con el código de `dev` en el estado, el 403 (§1), el cuerpo y los rechazos del reintento (§10) y las menciones a interfaz y comando «futuros». Lo que no se comprobó línea a línea: las cotas de bytes (§5), los cursores (§6), la continuidad del token (§7) y los campos de cada ruta (§8, §9); se conservan como estaban.

Estado: implementado, con interfaz.
- **Lecturas** (este documento, §1 a §8): `src/event-queries.js`, `src/error-projection.js` y `src/sku-catalog.js`.
- **Escrituras:** la autorización y reanudación (`POST /api/v1/inventario/resoluciones`, `src/resolutions.js`; ver `inventory-surtido.contract.md` §2), la consulta y el cierre de intenciones de autorización (§9) y el reintento (§10).
- **Interfaz:** `apps/web/src/components/cuarentena/` (bandeja con reintento, detalle del evento y preparación de la resolución, con consulta y cierre de la intención).

## 1. Reglas comunes

- **Permiso.** `inventario.resolver` con alcance `laboratorio` (decisión F1), por concesión directa o por rol, con la misma comprobación que el comando (`requireLabPermission`, `src/resolutions.js`). No se concede a nadie por sí solo: el rol propuesto «Almacén» lo incluye (`src/roles-propuestos.js`) y un usuario lo tiene solo si se le asigna ese rol o la concesión.
- **El 403.** `requireLabPermission` lanza `403 NO_AUTORIZADO` sin mensaje propio. El manejador de errores de `src/app.js` responde `{code:'NO_AUTORIZADO', message:'NO_AUTORIZADO', request_id}` y registra la línea de seguridad `permiso_rechazado`. El cuerpo es igual exista o no el evento; solo cambia `request_id`, que es de cada petición (prueba en `test-erp/nucleo-eventos.test.js`).
- **Orden de comprobaciones:**
  1. sesión válida, o `401 SESION_REQUERIDA`;
  2. permiso, o `403 NO_AUTORIZADO`, con el mismo cuerpo exista o no el evento;
  3. parámetros, o `400 DATOS_INVALIDOS` (se rechazan parámetros desconocidos);
  4. cursor, o `400 CURSOR_INVALIDO` o `400 CURSOR_INCOMPATIBLE`;
  5. evento del laboratorio del servidor, o `404 EVENTO_INEXISTENTE`.
- **Transacción.** Cada respuesta sale de una única transacción `REPEATABLE READ READ ONLY`. No hay escrituras de negocio. La renovación de `sessions.last_seen_at` del hook global de `app.js` es de sesión, no de negocio.
- **Laboratorio.** Siempre `config.labId` del servidor. Ningún parámetro lo admite.
- **Instantes.** Texto UTC con microsegundos `YYYY-MM-DDTHH:MI:SS.ffffffZ`, generado en PostgreSQL. `evaluated_at` es un único `clock_timestamp()` materializado por respuesta.
- **Cantidades.** Texto exacto, sin conversión numérica.
- **Texto.** Se devuelve como dato. La interfaz debe renderizarlo como texto, nunca como HTML.
- **Tamaño.** Cada respuesta se mide antes de enviarse como JSON en bytes UTF-8. Si excediera 262 144 bytes, responde `500 RESPUESTA_EXCEDE_LIMITE` en lugar de truncar. Por construcción (§4) no debe ocurrir, y las pruebas lo verifican con fixtures de tamaño máximo.

## 2. Estados del evento

Definidos con las columnas del evento y con `defaultConsumers` y `deferredTypes` importados de `dispatcher.js`. Si la aplicación se crea con un dispatcher configurado, se usa su misma configuración; las pruebas pueden pasar `eventStates` sin arrancar ningún dispatcher. Los tipos excluidos se calculan con la misma expresión que `dispatcher.js:27`.

| `state` | Condición, evaluada en este orden |
|---|---|
| `procesado` | `published_at IS NOT NULL` |
| `cuarentena` | `quarantined_at IS NOT NULL` |
| `diferido` | tipo diferido sin consumidor registrado en esta configuración |
| `backoff` | `next_attempt_at > evaluated_at` |
| `pendiente` | cualquier otro caso |

"En proceso" no se informa: una fila bloqueada por el dispatcher se lee como su último estado confirmado.

`processor: {registered, deferred}` indica si el tipo tiene consumidor y si está diferido. Un tipo desconocido aparece con `registered:false` y `deferred:false`, y el dispatcher lo seleccionará.

## 3. Candidatura a resolución

`resolution_admitted` es verdadero solo si se cumplen todas estas condiciones:
- `published_at IS NULL` y `state = 'cuarentena'`;
- `type = 'orden_enviada'` y `schema_version = '2'`;
- el error proyectado es `DEMANDA_CRITICA_VACIA` (decisión F2);
- `validateSnapshot` acepta el contenido (`snapshot.status = 'valido'`).

Es un indicador de lectura: **no autoriza ninguna escritura**. El comando de autorización (`authorize_and_resume_v2`, migración 017) revalida todo bajo el bloqueo del evento.

## 4. Proyección de errores

`error-projection.js` define el catálogo. El código se reconoce solo al inicio del texto almacenado, seguido de `:`, espacio o fin: `DEMANDA_CRITICA_VACIA`, `RESOLUCION_INCONSISTENTE`, `SNAPSHOT_INCONSISTENTE`, `ALMACEN_INEXISTENTE`, `TIPO_SIN_CONSUMIDOR`, `EVENTO_NO_ADMITIDO`, `NO_AUTORIZADO` y `POSTCONDICION_RESERVAS`. Cualquier otro texto es `ERROR_NO_CLASIFICADO`.

La respuesta es `{code, message}`, con `message` del catálogo. Nunca se copia el sufijo del texto almacenado ni se extrae contexto de él. Los errores almacenados no se reescriben.

**Desde III-A** la misma familia de proyección (`projectResolutionReceipt` y `projectRejection` en `error-projection.js`) se aplica a la respuesta del `POST /inventario/resoluciones`, a su replay y a `GET /inventario/resoluciones/operaciones/:operationId`.

## 5. Textos históricos: límites de contrato

Longitud máxima en unidades UTF-16:

| Campo | Máximo |
|---|---|
| `type` | 100 |
| `schema_version` | 20 |
| `sku_code`, `code`, `unit`, `route_node`, `consumer` | 100 |
| `display_name`, `name` | 200 |
| `reason` | 500 |
| cantidades | 60 (patrón decimal sin signo) |

Un valor fuera de contrato **no se trunca**: se devuelve `null` y su nombre aparece en `out_of_contract_fields`. Un valor de tipo o formato incorrecto dentro de un snapshot o una demanda se devuelve como `null` y aparece en `invalid_fields`. Nunca se devuelve el valor crudo.

**Cota de bytes.** El JSON de un carácter ocupa como máximo 6 bytes (escape `\u00XX`), y un texto de N unidades ocupa como máximo 6N+2 bytes. Cotas superiores por elemento y por página:

| Sección | `limit` máx. | Cota por elemento | Cota por página |
|---|---|---|---|
| Bandeja | 50 | 2 KiB | 100 KiB |
| Trabajos del snapshot | 50 | 1 KiB | 50 KiB |
| Líneas del snapshot | 50 | 3 KiB | 150 KiB |
| Versiones de resolución | 20 | 6 KiB | 120 KiB |
| Líneas de una versión | 50 | 1,5 KiB | 75 KiB |
| Auditoría | 20 | 6 KiB | 120 KiB |
| Reservas | 50 | 2,5 KiB | 125 KiB |
| SKU | 50 | 3 KiB | 150 KiB |

Cabecera: menos de 16 KiB con hasta 5 consumidores registrados para el tipo. La envoltura de cada respuesta ocupa menos de 2 KiB.

## 6. Cursores

- **Formato.** Opaco: `base64url(JSON {v:1, f, p})`, de hasta 600 caracteres.
- **Ligadura.** `f` es un SHA-256 de `[laboratorio, recurso, evento, trabajo o versión, filtros]`. Un cursor usado en otro recurso, evento, trabajo, versión o filtro responde `400 CURSOR_INCOMPATIBLE`.
- **Posición.** `p` es la posición de la última fila entregada, validada por tipo. Un cursor malformado responde `400 CURSOR_INVALIDO`.
- **Avance.** La navegación siempre avanza: `next_cursor` solo existe si hay al menos una fila más allá de la página entregada.

| Sección | Orden total | Posición |
|---|---|---|
| Bandeja | `sequence DESC` | `sequence` |
| Trabajos del snapshot | ordinal del array ASC | ordinal |
| Líneas del snapshot | ordinal ASC | ordinal |
| Versiones | `version DESC` | versión |
| Líneas de una versión | (ordinal del trabajo, ordinal de la línea, 0 si el trabajo no tiene líneas) ASC | ambos ordinales |
| Auditoría | (`created_at` DESC, `id` DESC) | instante con µs e id |
| Reservas | (`works.position`, `sku_id`, `id`) ASC | los tres |
| SKU | `code` ASC (código único por laboratorio) | `sku_id` de la última fila; su código se resuelve en la misma transacción, así un código largo no alarga el cursor |

**Colecciones que cambian durante la navegación.** Snapshot y demanda de una versión son inmutables por trigger; resoluciones, auditorías y reservas crecen, y el estado del evento cambia.
- Continuar con el cursor entrega las filas posteriores a la posición en el orden declarado. Nunca repite filas: la navegación es por clave.
- Las filas insertadas antes de la posición del cursor, como versiones nuevas o auditorías recientes, no aparecen al continuar. Para verlas hay que volver a la primera página.
- Toda respuesta de un evento incluye el `state_token` actual. Si difiere del de la primera página, el estado cambió durante la navegación y el cliente debe actualizar.
- La bandeja no tiene token global: un evento que entra en cuarentena con `sequence` mayor que la posición solo aparece al actualizar, y uno que sale deja de aparecer.

## 7. Token de estado

- **Definición.** Desde la migración 017, la única definición es la función SQL `public.event_state_token(laboratorio, evento, published_at, quarantined_at, next_attempt_at, attempt_count, selected_resolution_version, last_error)`. `stateTokenSql(alias)` en `event-queries.js` solo la invoca. La usa también `authorize_and_resume_v2` al escribir, recalculando el token bajo `FOR UPDATE` del evento.
- **Continuidad.** Antes de aplicar la 017 se verificó la igualdad con la expresión anterior sobre los 4 795 eventos de la base de regresión: 0 diferencias.
- **Forma.** `'v1.' || hex(sha256(concat de campos separados por '|'))`.
- **Campos:** `laboratory_id`, `id`, `published_at`, `quarantined_at`, `next_attempt_at`, `attempt_count`, `selected_resolution_version` y `sha256(last_error)`.
- **Representación.** Instantes con `to_char(x AT TIME ZONE 'UTC', …US…)`. `NULL` es el literal `null`. Es independiente de la zona de sesión.
- **Límites.** Describe una versión de estado. **No es un permiso, ni una firma, ni sustituye la autenticación.**

## 8. Rutas

Prefijo común `/api/v1/inventario`. Todas son `GET`. Los parámetros no listados se rechazan.

### 8.1 Bandeja · `/eventos/cuarentena?limit(1-50, 20)&cursor`
- **Filtro.** `published_at IS NULL AND quarantined_at IS NOT NULL`, todos los tipos.
- **Respuesta.** `{evaluated_at, items, next_cursor}`.
- **Elemento.** `{event_id, sequence, type, schema_version, order_id, created_at, quarantined_at, attempt_count, error, resolution_admitted, retry_admitted, state_token, selected_resolution_version, out_of_contract_fields}`.
- **`retry_admitted`** (etapa 2 de la auditoría, 2026-10-06): verdadero si el evento está en cuarentena por un error que una resolución de demanda no libera (todo error salvo `DEMANDA_CRITICA_VACIA`). Lo libera el reintento (§10).

### 8.2 Cabecera · `/eventos/:eventId`
Se consulta aunque el snapshot sea inválido. Respuesta:
- `evaluated_at`;
- `event: {event_id, sequence, type, schema_version, order_id, created_at}`;
- `state: {state, processor, attempt_count, next_attempt_at, quarantined_at, published_at, selected_resolution_version, state_token}`;
- `error` o `null`, y `resolution_admitted`;
- `snapshot: {status: 'valido'|'invalido'|'no_aplica', error, works_total, lines_total}`. Los totales solo se informan si la estructura permite calcularlos con seguridad; si no, `null`;
- `totals: {resolutions, audits, reservations, deliveries}`;
- `deliveries`: entregas de consumidores registrados para el tipo, cada una `{consumer, delivered_at, outcome: {status, resolution_version, reserved, shortages, lines}}`. Valores no enteros o fuera de patrón se devuelven como `null`;
- `out_of_contract_fields`.

### 8.3 Trabajos del snapshot · `/eventos/:eventId/trabajos?limit(1-50, 20)&cursor`
- **Respuesta.** `{event_id, evaluated_at, state_token, demand_status: 'lista'|'invalido'|'no_aplica', works_total, items, next_cursor}`. La validez completa del snapshot se informa en la cabecera; aquí solo la forma de `demand`.
- **Elemento.** `{ordinal, element_status: 'objeto'|'invalido', work_id, category, warnings, warnings_unrecognized, lines_status: 'lista'|'ausente'|'invalido', lines_total, invalid_fields}`.
- **Casos límite.** Si `demand` no es un array, o el tipo no es `orden_enviada` schema 2, responde `items: []`, `next_cursor: null` y `demand_status` `invalido` o `no_aplica`.
- **Elemento no objeto.** `element_status:'invalido'` e `invalid_fields:['elemento']`, sin valor crudo.

### 8.4 Líneas de un trabajo · `/eventos/:eventId/trabajos/:ordinal/lineas?limit(1-50, 50)&cursor`
- `ordinal` de 1 a 2 147 483 647. Si no existe en el array, `demand` no es un array o el evento no es `orden_enviada` schema 2, `404 TRABAJO_INEXISTENTE`.
- **Respuesta.** `{event_id, evaluated_at, state_token, work_ordinal, lines_status, lines_total, items, next_cursor}`.
- **Elemento.** `{ordinal, element_status, sku_id, sku_code, quantity, unit, per_unit, route_node, invalid_fields, out_of_contract_fields}`.
- Si `lines` no es un array: `items: []` y `lines_status` `ausente` o `invalido`.

### 8.5 Versiones de resolución · `/eventos/:eventId/resoluciones?limit(1-20, 10)&cursor`
- **Respuesta.** `{event_id, evaluated_at, state_token, selected_resolution_version, items, next_cursor}`.
- **Elemento.** `{version, selected, authorized_by: {user_id, display_name}, reason, authorized_at, works_total, lines_total, demand_status, rectifications_total, out_of_contract_fields}`.

### 8.6 Líneas de una versión · `/eventos/:eventId/resoluciones/:version/lineas?limit(1-50, 50)&cursor`
- Si la versión no existe, `404 RESOLUCION_INEXISTENTE`.
- **Respuesta.** `{event_id, version, evaluated_at, state_token, items, next_cursor}`.
- **Elemento.** `{work_ordinal, work_id, line_ordinal, kind: 'linea'|'trabajo_sin_lineas', element_status, sku_id, quantity, unit, invalid_fields, out_of_contract_fields}`.

### 8.7 Auditoría · `/eventos/:eventId/auditoria?limit(1-20, 20)&cursor`
- **Contenido.** Desde el incremento IV, una sola secuencia de autorizaciones (`resume_audit`) y cierres de intención de resolución (`resolucion_intent_closures`) del evento.
- **Respuesta.** `{event_id, evaluated_at, state_token, items, next_cursor}`.
- **Elemento de autorización.** `{kind:'autorizacion', entry_id, audit_id, created_at, actor: {user_id, display_name}, operation_id, reason, previous_selected_version, new_selected_version, previous_attempt_count, previous_quarantined_at, previous_next_attempt_at, previous_error, out_of_contract_fields}`. `previous_error` es la proyección de `previous_last_error`; el texto crudo nunca se devuelve.
- **Elemento de cierre.** `{kind:'cierre_intencion', entry_id (clave de la operación), created_at (instante del cierre), actor, operation_id, reason, out_of_contract_fields}`. **Sin campos de versión:** un cierre no crea ni selecciona resolución.
- **Elemento de reintento** (migración 056). `{kind:'reintento', entry_id, created_at, actor, operation_id, reason, previous_attempt_count, previous_quarantined_at, …}`: el evento volvió a la cola sin resolución de demanda.
- **Orden total.** (`created_at` DESC, `kind` DESC, `entry_id` DESC, `actor_id` DESC), con colación `"C"`. El cursor lleva los cuatro valores.
- **Cursores anteriores.** La ligadura cambió de `auditoria` a `auditoria-v2`: un cursor anterior al incremento IV responde `400 CURSOR_INCOMPATIBLE`.
- **Cabecera.** `totals` incluye `closures`.

### 8.8 Reservas · `/eventos/:eventId/reservas?limit(1-50, 20)&cursor`
- **Filtro.** `source_event_id = :eventId`.
- **Respuesta.** `{event_id, evaluated_at, state_token, items, next_cursor}`.
- **Elemento.** `{reservation_id, work_id, work_position, sku_id, sku_code, quantity, fulfilled, unit, status, warehouse_id, out_of_contract_fields}`.
- **Naturaleza.** Identidad y cantidad son históricas; `status` y `fulfilled` son actuales en `evaluated_at`.

### 8.9 Búsqueda de SKU · `/resoluciones/skus?q(0-100)&limit(1-50, 20)&cursor`
- **Permiso.** Solo `inventario.resolver`; no requiere `inventario.leer` ni `inventario.recibir` (decisión F4).
- **Consulta.** Reutiliza `searchActiveSkus` de `sku-catalog.js`, la misma consulta que `GET /inventario/recepcion/catalogo`, cuyo contrato no cambia.
- **Respuesta.** `{items, next_cursor}`.
- **Elemento.** `{sku_id, code, name, unit, out_of_contract_fields}`. Sin almacenes.
- **Cursor.** Ligado a `q`.

## 9. Intención de autorización: consulta y cierre (incremento IV, migración 018)

Identidad: laboratorio del servidor + actor de la sesión + clave de operación + comando `autorizarYReanudar` + evento. Permiso `inventario.resolver` con alcance laboratorio.

**Estados.** Una sola convención, la de recepción y surtido:

| Estado | Significado |
|---|---|
| `confirmed` | La operación terminó y se aplicó. |
| `rejected` | La operación terminó con un rechazo de negocio. |
| `unknown` (202) | Resultado todavía no determinado: la petición puede no haber llegado o seguir en curso. No es un rechazo ni caduca por tiempo. |
| `closed` | La intención quedó cerrada; esa clave no puede ejecutarse posteriormente. **No** significa que el evento esté resuelto ni que la orden esté cancelada. |

### 9.1 `GET /api/v1/inventario/resoluciones/operaciones/:operationId`
- **`confirmed`:** `{status, http_status, receipt}`, con el recibo proyectado.
- **`rejected`:** `{status, http_status, rejection}`, con el rechazo proyectado.
- **`closed`:** `{status, operation_id, event_id, closed_at, reason}`.
- **`unknown`:** `202 {status:'unknown', operation_id, code:'DESCONOCIDA_O_EN_CURSO'}`.
- **Conflicto.** `409 OPERACION_REUTILIZADA` si la clave propia es de otro comando o está cerrada como intención de surtido o recepción.
- **Otros actores.** Otro actor con la misma clave solo ve su propia intención.

### 9.2 `POST /api/v1/inventario/resoluciones/operaciones/:operationId/cerrar`
- **Cabeceras.** `Origin` y `X-CSRF-Token`.
- **Cuerpo estricto.** `{contract_version:'1', event_id, reason (1-500 tras recortar espacios)}`. Laboratorio y actor no se aceptan en el cuerpo.
- **Protocolo.** El de surtido y recepción:
  1. `BEGIN`, `lock_timeout 5s`;
  2. sesión, CSRF y permiso;
  3. `intent_key_lock(laboratorio, actor, clave)`;
  4. sesión, CSRF y permiso con `FOR SHARE`;
  5. relectura de la operación propia, del cierre propio y de cierres de otra clase;
  6. decisión;
  7. `COMMIT`.

  El cierre nunca bloquea el evento. Solo la clave foránea de la inserción lee la fila del evento.

**Respuestas.**

| Situación | Respuesta |
|---|---|
| Operación propia terminada y compatible | Su resultado, `confirmed` o `rejected`, proyectado. No inserta cierre ni altera la operación. |
| Operación confirmada para otro evento | `409 EVENTO_INCONSISTENTE` |
| Sin operación | Inserta el cierre y responde `closed`. No modifica evento, selección, intentos, backoff, reservas ni auditorías de autorización. No exige cuarentena: cerrar no autoriza nada. |
| Cierre propio existente | El cierre original, con el primer motivo y la primera fecha, sin otra fila. |
| Cierre propio existente para otro evento | `409 EVENTO_INCONSISTENTE` |
| Clave de otro comando o cerrada como surtido o recepción | `409 OPERACION_REUTILIZADA` |
| Evento inexistente en el laboratorio | `404 EVENTO_INEXISTENTE` |
| Errores de acceso y formato | `401 SESION_REQUERIDA`, `403 CSRF_INVALIDO`, `403 NO_AUTORIZADO`, `400 DATOS_INVALIDOS` |
| Bloqueo agotado o fallo de conexión | 503 y reversión total. **No** acredita un cierre. |

**Límite (resuelto por D2 para rechazos nuevos).** Un rechazo anterior a D2 no registra el evento: el cierre lo devuelve como `rejected` con `event_association: 'no_verificable'`. Los rechazos nuevos se contrastan (§9.4).

### 9.3 Protección en base de datos (018)
- **Tabla.** `resolucion_intent_closures`:
  - PK (laboratorio, actor, clave);
  - FK al actor y al evento del laboratorio;
  - `closed_at` con `clock_timestamp()`;
  - inmutable por trigger;
  - runtime con solo `SELECT` e `INSERT`, sin `PUBLIC`.
- **Guard ampliado.** `guard_intent_exclusion`, `SECURITY DEFINER` con `search_path` fijo y sin `EXECUTE` de `PUBLIC`:
  - una operación con clave cerrada se rechaza (`P0C01`, que `runCommand` traduce a `409 OPERACION_CERRADA`), también por SQL directo del runtime;
  - un cierre con operación existente se rechaza (`P0C02`);
  - un cierre de resolución y uno de surtido o recepción no pueden coexistir para la misma identidad (`P0C03`). Sus endpoints de cierre responden `409 OPERACION_REUTILIZADA`.
- **Sin cambios.** La relación entre cierres de surtido y recepción se mantiene.
- **Límite.** El owner sigue siendo una frontera privilegiada.

### 9.4 Asociación de rechazos con el evento solicitado (deuda D2)
- **Persistencia.** Un rechazo de negocio NUEVO del contrato 2 guarda en `operations.result.event_id` el `event_id` del **cuerpo validado** de la petición rechazada. Usa `rejectionContext` de `runCommand`, que es opcional; los comandos que no lo pasan no cambian. No hay migración: `result` ya es `jsonb`.
- **Significado.** Es el evento **solicitado**; no afirma que exista (por ejemplo, con `EVENTO_INEXISTENTE`) ni que el actor pudiera operar sobre él.
- **DTO de rechazo** en la respuesta directa, el replay, la consulta y el cierre: `{operation_id, code, message, requested_event_id, event_association}`, donde `event_association` es `'registrada'` o `'no_verificable'`.
- **Rechazos anteriores a D2.** No tienen `event_id`: se devuelven con `requested_event_id: null` y `event_association: 'no_verificable'`. Nunca se infiere el evento ni se toma del cierre. La operación no se reescribe y no se inserta un cierre para suplir el dato.
- **Cierre** (`POST …/operaciones/:operationId/cerrar`):
  - rechazo con evento registrado distinto del indicado: `409 EVENTO_INCONSISTENTE`, sin escrituras;
  - mismo evento: devuelve el rechazo original, sin insertar cierre;
  - rechazo histórico: se devuelve marcado como no verificable.
- **Sin cambios:** identidad, huella del payload, idempotencia, proyección de mensajes y estados `confirmed`, `unknown` y `closed`. Un fallo técnico sigue revirtiendo todo, sin rechazo persistido.

## 10. Reintento de un evento en cuarentena (etapa 2 de la auditoría, migración 056)

- **Ruta.** `POST /api/v1/inventario/eventos/:eventId/reintento`, comando idempotente (`reintentarEvento`, `src/resolutions.js`) con el
  permiso `inventario.resolver`.
- **Cuerpo estricto.** `{expected_state_token, reason}`: el token (`v1.` y 64 hexadecimales) es el que el cliente leyó en la bandeja o la
  cabecera; el motivo es obligatorio (1 a 500 caracteres tras recortar espacios).
- **Reglas.** La función `retry_quarantined_event` (056) tiene la misma frontera que la 017:
  - token comprobado bajo el bloqueo del evento, permiso y operación reservada;
  - con un token viejo, `409 ESTADO_CAMBIADO`, y hay que actualizar la bandeja;
  - si el error es `DEMANDA_CRITICA_VACIA`, `422 REQUIERE_RESOLUCION`: eso se libera con una resolución (§3).
- **Rechazos** (`RETRY_STATUS`): `403 NO_AUTORIZADO`, `404 EVENTO_INEXISTENTE`, `409 EVENTO_PUBLICADO`, `409 ESTADO_CAMBIADO`,
  `409 EVENTO_NO_EN_CUARENTENA`, `422 REQUIERE_RESOLUCION`, `422 TOKEN_INVALIDO`, `422 MOTIVO_REQUERIDO`.
- **Efecto.** El evento sale de cuarentena, su contador vuelve a cero y regresa a la cola del despachador. Queda una fila de
  solo alta en `event_retries`, que la auditoría del evento muestra como `reintento`. Si la causa sigue, el evento vuelve a
  cuarentena tras sus intentos.
- **Errores pasajeros.** Desde la etapa 2, el despachador no cuenta como intento un error pasajero de PostgreSQL:
  interbloqueo, serialización, `lock_timeout`, conexión, arranque o apagado. `statement_timeout` sí cuenta.
- **Aviso.** Al entrar en cuarentena, el aviso `inventario.evento_cuarentena` llega a quien puede resolverla.
