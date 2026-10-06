# Contrato: módulo Inventario · recepción de materiales (Fase 3.3)

Entrada general al libro mayor: no se asigna a una orden ni cambia reservas. Una reserva `faltante` sigue siendo demanda sin protección; la existencia nueva entra en E y, por la definición compartida (`stock-availability.js`), en L.

## Decisiones confirmadas por el usuario (2026-09-27)

| Decisión | Regla |
|---|---|
| A. Vencimiento | Solo se reciben lotes con vencimiento conocido y ≥ fecha del laboratorio (America/Mexico_City). Vencidos o sin fecha: `LOTE_NO_ELEGIBLE`. |
| B. Referencia | Obligatoria (1 a 200 caracteres) e informativa. No es única: dos recepciones pueden compartirla. |
| C. Permisos | `inventario.recibir` con alcance `laboratorio` registra; `inventario.leer` con alcance `laboratorio` consulta recepciones, comprobantes compartidos e historial. Declarados en la migración 016; no se conceden automáticamente. |
| D. Alta de lote | Se admite `{code, expires_at}`. Si el código ya existe para el SKU se reutiliza su identidad y su vencimiento; un vencimiento distinto es `LOTE_INCOMPATIBLE`. Nunca se sobrescribe un lote. |

## Comando `recibirMaterial`

`POST /api/v1/inventario/recepciones`, `Idempotency-Key` UUID obligatoria, por `runCommand`. Actor y laboratorio salen de la sesión; unidad y demás datos maestros, del SKU persistido.

```json
{"contract_version":"1","warehouse_id":"<uuid>","reference":"REMISIÓN 123",
 "lines":[{"sku_id":"<uuid>","lot_id":"<uuid>","quantity":"12.5"},
          {"sku_id":"<uuid>","new_lot":{"code":"L-2026-01","expires_at":"2027-01-31"},"quantity":"3"}]}
```

Cuerpo estricto: campos desconocidos, `actor_id`, `laboratory_id`, `unit`, `order_id` o saldos → 400. De 1 a 100 líneas (límite técnico, `bodyLimit` 256 KiB). Código de lote: letras, números, `.`, `_`, `-`, `/`, sin espacios, hasta 60. Cantidades como texto positivo, hasta 10 enteros y 4 decimales, sin exponente ni redondeo (422 `RECEPCION_INCONSISTENTE`, antes de escribir). Sin líneas repetidas por SKU y lote.

**Atomicidad.** Todas las líneas o ninguna, incluidos los lotes creados. Una línea inválida revierte toda la recepción.

**Protocolo de bloqueo (orden único).** (1) Lotes nuevos en orden `(sku_id, código)` con `INSERT … ON CONFLICT DO NOTHING`: el índice único `(laboratory_id, sku_id, code)` serializa a quien crea el mismo código, también desde almacenes distintos; luego relectura y comparación de vencimiento. (2) `lockStockKeys` una sola vez para el almacén. (3) Instante de evaluación tras los bloqueos. (4) Validación de vencimiento y capacidad. (5) Cabecera y movimientos. Nadie toma inventario antes que identidad de lotes.

**Invariantes.** Cada línea produce un `stock_movements` tipo `recepcion` con cantidad positiva, sin orden; el saldo cambia solo por el trigger del libro mayor. Capacidad: si el saldo resultante de una posición supera 9999999999.9999, `CAPACIDAD_EXCEDIDA` (409) y nada se escribe; un desbordamiento nunca queda sin clasificar.

**Respuesta 201** (y acuse de replay): `{operation_id, reception_id, received_at, lab_date, warehouse_id, reference, lines:[{movement_id, sku_id, lot_id, lot_code, lot_expires_at, lot_created, quantity, unit}]}`.

**Códigos.** `NO_AUTORIZADO` 403, `RECEPCION_INCONSISTENTE` 422, `LOTE_NO_ELEGIBLE` 409, `LOTE_INCOMPATIBLE` 409, `CAPACIDAD_EXCEDIDA` 409, `OPERACION_REUTILIZADA` 409, `OPERACION_CERRADA` 409. Los rechazos dentro de `runCommand` son terminales y el replay los devuelve iguales.

**Evento.** No se emite: `business_events` exige `order_id` y una recepción no pertenece a una orden. El comprobante sale de `stock_receptions` y de sus movimientos.

## Recuperación y cierre

| Ruta | Permiso | Respuesta |
|---|---|---|
| `GET /api/v1/inventario/recepciones/intenciones/:operationId` | recibir | `confirmed` con comprobante · `rejected` · `closed` · `202 unknown` |
| `POST /api/v1/inventario/recepciones/intenciones/:operationId/cerrar` `{contract_version:'1', reason}` | recibir | `closed` · o el resultado existente (`confirmed`, `rejected`) |

Identidad completa `(laboratory_id, actor_id de la sesión, operation_id)`. El cierre se registra en `recepcion_intent_closures` (inmutable) bajo el mismo bloqueo de identidad que la inserción en `operations`; la función `guard_intent_exclusion` considera ambas tablas de cierre, así que una petición tardía con esa clave recibe `OPERACION_CERRADA`. Un cierre nunca cancela una recepción confirmada. `unknown` no demuestra que la petición haya terminado.

En el navegador solo se guarda `{operation_id, created_at}` y, al confirmar, `{confirmed, reception_id}` por actor; nunca el payload, cookies ni tokens. Una intención incierta no se libera por tiempo: se consulta, se reintenta con la misma clave y el mismo cuerpo si sigue en memoria, o se cierra en el servidor.

## Consultas

Todas en una transacción `REPEATABLE READ READ ONLY`, sin bloqueos de inventario, con cantidades como texto.

| Consulta | Ruta | Permiso |
|---|---|---|
| Q1 catálogo | `GET /api/v1/inventario/recepcion/catalogo?q=&limit=&cursor=` | recibir o leer |
| Q2 lotes | `GET /api/v1/inventario/recepcion/lotes?sku_id=&warehouse_id=` | recibir o leer |
| Q3 recepciones | `GET /api/v1/inventario/recepciones?limit=&cursor=` | leer |
| Q4 comprobante compartido | `GET /api/v1/inventario/recepciones/:receptionId` | leer |
| Q5 movimientos | `GET /api/v1/inventario/movimientos?sku_id=&lot_id=&warehouse_id=&desde=&hasta=&limit=&cursor=` | leer |

Q2 marca cada lote con `receivable` y `not_receivable_reason` a la fecha del laboratorio, sin ocultar vencidos ni sin fecha. Q2 pagina: `limit` 1 a 100 (por defecto 50) y `cursor`, en orden estable (vencimiento ascendente con los sin fecha al final, código, id); la respuesta trae `next_cursor`. Q3 y Q5 ordenan del más reciente al más antiguo con cursor opaco sobre (instante, id); Q5 exige al menos SKU, lote o almacén, identifica `entrada` o `salida`, no suma entre SKU ni unidades y devuelve `filters` con los filtros aplicados.

**Cursores ligados a su consulta.** Cada cursor incluye una huella de la ruta y de sus filtros (Q2: SKU y almacén; Q5: SKU, lote, almacén y rango). Reutilizarlo con otros filtros responde 400 `CURSOR_INCOMPATIBLE`; hay que volver a la primera página. La interfaz además invalida resultados y cursores al cambiar filtros y descarta respuestas de consultas anteriores mediante un contador de generación. En cada paginador (lotes e historial, independientes) hay a lo sumo una página siguiente en vuelo por consulta: la exclusión se toma de forma síncrona antes de la petición, la respuesta se incorpora solo si la consulta, la generación y el cursor pendiente siguen siendo los de origen, y cada petición libera únicamente su propia exclusión. Un fallo de transporte conserva filas y cursor para reintentar.

**Rango temporal de Q5.** `desde` y `hasta` son instantes ISO con zona e **inclusivos** (sin cambios). `dia_desde` y `dia_hasta` (AAAA-MM-DD) son días del laboratorio: el intervalo es [inicio de `dia_desde`, inicio del día siguiente a `dia_hasta`), calculado en PostgreSQL con la zona IANA configurada (America/Mexico_City); incluye todas las fracciones del último día. No se combinan instantes y días (400); un rango de días invertido es 400. La interfaz usa los días.

**Permisos en la interfaz.** Con `inventario.leer` se busca material, se elige almacén y fechas y se consulta el historial; los controles de registro solo aparecen con `inventario.recibir`. El servidor sigue comprobando cada permiso por separado. El comprobante (Q4 y recuperación) toma las cantidades de los movimientos, nunca del saldo actual: `{reception_id, operation_id, received_at, lab_date, reference, actor, warehouse, lines:[{movement_id, sku_id, sku_code, sku_name, unit, lot_id, lot_code, lot_expires_at, quantity, lot_created}]}`.

Fuera de alcance: compras, costos, proveedores, cuentas por pagar, devoluciones, ajustes, merma y nómina.


## Compatibilidad con cierres de resolución (incremento IV, migración 018)

Si la clave propia ya está cerrada como intención de resolución, `POST /inventario/recepciones/intenciones/:operationId/cerrar` responde `409 OPERACION_REUTILIZADA` en lugar de crear un cierre contradictorio. Un cierre de recepción sigue impidiendo para siempre la operación tardía con esa clave (`409 OPERACION_CERRADA`). El resto del contrato no cambia.

## Cursor del catálogo (`GET /inventario/recepcion/catalogo`), corrección D1

- **Antes.** `next_cursor` era el código completo del último SKU, y el parámetro se validaba con `max(60)`. Como `skus.code` es `text` sin máximo, un código de más de 60 caracteres en la frontera de página producía un cursor que el mismo endpoint rechazaba con `400 DATOS_INVALIDOS`.
- **Ahora.** Se usa el mismo formato opaco que el resto de cursores de este módulo: `base64url(JSON [sku_id del último elemento, huella de la consulta])`.
  - La huella liga el cursor a `q`: si se usa con otro filtro, responde `400 CURSOR_INCOMPATIBLE`.
  - El código de continuación se resuelve en servidor, en la misma transacción, filtrando por el laboratorio configurado.
  - El orden no cambia: `code` ascendente, único por laboratorio.
- **Longitud.** Es fija, porque no depende del código: 87 caracteres ASCII, todos del alfabeto base64url. Se valida con el límite defensivo común del módulo, 400 caracteres de ese alfabeto.
- **Errores controlados, `400 DATOS_INVALIDOS`:** cursor malformado, truncado, de otra forma, de un SKU inexistente en el laboratorio o del formato anterior (el código en claro). Los cursores anteriores **no** siguen siendo válidos: la consulta se reinicia desde la primera página. Nunca se interpretan con otro significado.
- **Contenido.** El cursor no lleva datos sensibles: solo el identificador del SKU, que ya aparece en la misma respuesta, y una huella de la consulta.
- **Interfaz.** La búsqueda de materiales de recepción ofrece «Cargar más materiales», con exclusión síncrona, token propio y aplicación única. Antes mostraba solo las primeras 20 coincidencias.
