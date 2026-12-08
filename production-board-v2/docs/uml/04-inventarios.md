# 04 · Inventarios — diseño UML

Estado del código: origin/dev 65353c0 (2026-10-25)

## 1. Propósito

Existencias del laboratorio por almacén, artículo (SKU) y lote, con libro mayor inmutable, recepción, compras, reservas por orden, surtido a producción, consumo, mermas, conteos cíclicos, recall por lote y cuarentena.

Dos significados de «cuarentena», que no deben mezclarse:
- Cuarentena de material: lotes retenidos (`inventory_lot_holds`) y piezas en evaluación (`inventory_quarantine_items`, almacén de tipo `cuarentena`).
- Cuarentena de eventos: eventos del outbox (`business_events`) que fallaron 5 veces y esperan una resolución humana (`/api/v1/inventario/resoluciones`).

Sobre «custodia»: en el código es la custodia de producción del material surtido a un trabajo (`inventory_delivery_custody`, migración 040; rutas `material-entregado`). No es material de clientes: el laboratorio nunca custodia material de clientes y eso no se dibuja como función.

Reglas centrales:
- El saldo (`stock_balances`) solo cambia por el trigger `apply_stock_movement` al insertar en `stock_movements` (inmutable por `immutable_record`).
- Disponibilidad por clave (almacén, SKU): E = existencia de lotes elegibles (con `expires_at` no nulo y vigente a la fecha del laboratorio, sin retención, y fuera de almacenes de tipo cuarentena); C = comprometido (`quantity - fulfilled` de reservas `reservada`); L = max(0, E - C).
- Orden de bloqueo común: trabajos, devoluciones, custodias, coberturas, claves de inventario (`lockStockKeys`, que toma `stock_key_lock` por SKU y luego filas de saldo por sku, lote, almacén) y al final reservas.
- Cantidades como `numeric` de PostgreSQL (texto en JS); nunca flotante.

## 2. Casos de uso

```mermaid
flowchart LR
  AL(["Almacenista (inventario.recibir / surtir)"])
  CO(["Compras (inventario.comprar)"])
  AP(["Aprobador (inventario.aprobar_compras)"])
  AJ(["Ajustes (inventario.ajustar)"])
  PR(["Producción (produccion.operar)"])
  CA(["Calidad (calidad.gestionar)"])
  RE(["Resolutor (inventario.resolver)"])
  CF(["Configurador (inventario.configurar)"])
  LE(["Lector (inventario.leer / inventario.costos)"])
  U1("Recibir material y crear lotes")
  U2("Cargar inventario inicial")
  U3("Solicitar, cotizar y aprobar compras")
  U4("Emitir y recibir orden de compra")
  U5("Surtir material a un trabajo")
  U6("Registrar consumo, devolución y diferencias")
  U7("Resolver material entregado")
  U8("Evaluar cuarentena y dar de baja lo no apto")
  U9("Retener y liberar lotes; abrir recall")
  U10("Contar ciclicamente y decidir ajuste")
  U11("Registrar merma y corregir capturas")
  U12("Cancelar o proteger reservas")
  U13("Resolver eventos en cuarentena")
  U14("Configurar almacenes, artículos, reorden")
  U15("Consultar existencias, kardex, valor, reportes")
  AL --> U1
  AL --> U2
  AL --> U5
  CO --> U3
  CO --> U4
  AP --> U3
  PR --> U6
  AJ --> U7
  AJ --> U10
  AJ --> U11
  AJ --> U12
  AJ --> U9
  CA --> U8
  CA --> U9
  RE --> U13
  CF --> U14
  LE --> U15
```

## 3. Componentes

```mermaid
flowchart TB
  subgraph web["Frontend"]
    W1["«page» InventariosPage (21 pestañas: Resumen, Existencias, Movimientos, Recepción, Carga inicial, Surtido y consumo, Material entregado, Diferencias, Merma, Reservas, Recall, Unidades, Conteos, Reorden, Compras, Proveedores, Equipos, Almacén móvil, Reportes, Valor, Catálogo)"]
    W2["«page» SurtidoPanel (components/surtido)"]
    W3["«page» CuarentenaPage: Bandeja, DetalleEvento, PrepararResolucion"]
  end
  subgraph rutas["API · rutas"]
    A1["«route» modulos/inventarios/lecturas, maestros, operaciones, conteos, abastecimiento, correcciones, exportaciones, diferencias, custodia, recall, carga-inicial"]
    A2["«route» surtido.js y surtido-queries.js"]
    A3["«route» recepcion.js"]
    A4["«route» resolutions.js"]
  end
  subgraph dominio["API · dominio"]
    D1["«domain» inventory.js: demandSnapshot, lockStockKeys, inventoryReservationConsumer"]
    D2["«domain» stock-availability.js: keyAvailability, lotEligibilitySql"]
    D3["«domain» dominio/reservas.js: reservarAlAprobar, cancelarOrdenInventario, ordenesSinAvance, degradarReservas"]
    D4["«domain» dominio/custodia.js: BUCKETS, moverCustodia, criterioAplicable"]
    D5["«domain» dominio/caducidad.js, dominio/diferencias.js, dominio/inventarios.js"]
    D6["«domain» dominio/consistencia-inventario.js: auditarInventario"]
    D7["«domain» almacen.js, sku-catalog.js"]
    D8["«domain» dispatcher.js: createDispatcher (outbox)"]
  end
  subgraph db["Base de datos"]
    F1["«db function» apply_stock_movement"]
    F2["«db function» stock_key_lock"]
    F3["«db function» protect_reservation"]
    F4["«db function» retry_quarantined_event"]
    F5["«db function» immutable_record"]
  end
  W1 --> A1
  W2 --> A2
  W3 --> A4
  A1 --> D1
  A1 --> D4
  A2 --> D2
  A3 --> D2
  A3 --> D5
  A4 --> D8
  D8 --> D1
  D1 --> D3
  D1 --> D2
  D1 --> F2
  D3 --> F3
  A1 --> F1
  A2 --> F1
  A3 --> F1
  A4 --> F4
  A1 --> F5
```

### Rutas por archivo (prefijo `/api/v1/inventario`)

| Archivo | Rutas principales |
|---|---|
| `lecturas.js` (inventario.leer) | GET resumen, existencias, kardex, lotes, lotes/:id, articulos/:id, costos/procedencia, valor, reportes, catalogos |
| `maestros.js` | almacenes (alta, edición, estado, ubicaciones), existencias/ubicacion, artículos (alta, edición, costo-referencia, estado) |
| `operaciones.js` | transferencias; retenciones y retenciones/:id/liberacion; mermas; consumos; devoluciones; trabajos/:id/inutilizacion; consumo-up; lotes-elegibles; surtido-consumo; ordenes-surtido; reservas/:id/cancelacion, reservas/proteccion, reservas/revision; unidades-abiertas (atribucion, remanente, cierre) |
| `conteos.js` | GET conteos, conteos/:id; POST conteos, :id/lineas, :id/envio, :id/decision, :id/cancelacion; POST conteos/movil |
| `abastecimiento.js` | reorden, reorden/solicitudes, material-por-faltar, proveedores; compras/solicitudes (cotizaciones, seleccion, decision, cancelacion); compras/catalogos; compras/ordenes (alta, :id, precios, aprobacion, envio, cancelacion, cierre, recepcion) |
| `correcciones.js` | GET y POST movimientos/:id/correccion y consumos/:id/correccion |
| `exportaciones.js` | existencias.csv, kardex.csv, valor.csv, saldos, saldos.csv |
| `diferencias.js` | POST diferencias y diferencias/:id/revision; GET diferencias, diferencias/linea, diferencias.csv |
| `custodia.js` | GET material-entregado; POST material-entregado/:id/resolucion y /evaluacion; devoluciones/:id/recepcion y /cuantificacion; cuarentena/:id/evaluacion; evaluaciones/:id/baja |
| `recall.js` | GET recalls, recalls/lote/:id; POST recalls, recalls/:id/cierre |
| `carga-inicial.js` | POST carga-inicial; GET cargas-iniciales, cargas-iniciales/:id |
| `surtido.js` / `surtido-queries.js` | POST surtidos (`surtirMaterial`, `inventario.surtir`); POST surtidos/:operationId/cerrar; GET ordenes/:orderId/reservas, /lotes, /surtidos; GET surtidos/:operationId; GET comprobantes/:eventId |
| `recepcion.js` | POST recepciones (`recibirMaterial`, `inventario.recibir`); GET recepciones, recepciones/:receptionId, recepciones/intenciones/:operationId; POST recepciones/intenciones/:operationId/cerrar; GET recepcion/catalogo, recepcion/lotes; GET movimientos |
| `resolutions.js` | POST resoluciones; GET resoluciones/operaciones/:operationId; POST resoluciones/operaciones/:operationId/cerrar (`inventario.resolver`) |

Cada archivo usa `readRoute` o `commandRoute` (doble autorización, `Idempotency-Key`, revisión optimista, acuse). La evidencia adjunta usa las entidades merma, conteo, recall, orden_compra, articulo y recepción.

## 4. Modelo de datos

Se divide en cuatro diagramas.

### 4.1 Base: almacén, artículo, lote y libro mayor

```mermaid
classDiagram
  class warehouses {
    +uuid id
    +bool is_default
    +bool active
  }
  class inventory_warehouse_profiles {
    +text kind materiales|produccion|salida|cuarentena|otro
  }
  class inventory_locations {
    +uuid id
    +text code
  }
  class skus {
    +uuid id
    +text code
    +text display_name
    +text unit
    +bool active
  }
  class inventory_sku_profiles {
    +uuid sku_id
  }
  class stock_lots {
    +uuid id
    +text code
    +date expires_at (infinity = no caduca)
  }
  class stock_balances {
    +numeric on_hand
  }
  class stock_movements {
    <<appendOnly>>
    +uuid id
    +text movement_type recepcion|surtido|devolucion|consumo|merma|ajuste
    +numeric quantity
    +uuid operation_id
  }
  class stock_receptions {
    <<appendOnly>>
    +uuid id
    +text reference
    +uuid[] created_lot_ids
    +date lab_date
  }
  class inventory_capture_corrections {
    +text kind recepcion|recepcion_oc|carga_inicial|merma|traspaso|consumo
  }
  class inventory_reorder_points {
    +uuid sku_id
  }
  warehouses "1" --> "1" inventory_warehouse_profiles : perfil
  warehouses "1" --> "*" inventory_locations : ubicaciones
  skus "1" --> "*" stock_lots : lotes
  skus "1" --> "1" inventory_sku_profiles : perfil
  skus "1" --> "*" inventory_reorder_points : reorden
  stock_lots "1" --> "*" stock_balances : por almacén
  warehouses "1" --> "*" stock_balances : saldo
  stock_balances "1" --> "*" stock_movements : lo mantiene el trigger
  stock_receptions "1" --> "*" stock_movements : líneas
  stock_movements "1" --> "*" inventory_capture_corrections : se corrige
```

### 4.2 Compras y conteos

```mermaid
classDiagram
  class inventory_suppliers {
    +uuid id
    +text rating A|B|C
  }
  class inventory_purchase_requests {
    +text status abierta|en_aprobacion|aprobada|rechazada|cancelada|convertida
    +text origin manual|reorden
    +text approval_kind explicita|no_requerida
  }
  class inventory_purchase_quotes {
    +uuid id
  }
  class inventory_purchase_orders {
    +text status borrador|enviada|parcial|recibida|cerrada|cancelada
    +text approval_status pendiente|aprobada|no_requerida
    +text approval_basis orden|solicitudes
  }
  class inventory_purchase_order_lines {
    +uuid sku_id
    +numeric quantity
  }
  class inventory_purchase_receipts {
    +uuid id
  }
  class inventory_purchase_receipt_lines {
    +uuid lot_id
    +numeric quantity
  }
  class inventory_counts {
    +text scope almacen|articulo|lote|movil
    +text status abierto|en_revision|aprobado|rechazado|cancelado
  }
  class inventory_count_lines {
    +numeric counted
  }
  inventory_purchase_requests "1" --> "*" inventory_purchase_quotes : cotizaciones
  inventory_suppliers "1" --> "*" inventory_purchase_quotes : proveedor
  inventory_purchase_requests "*" --> "1" inventory_purchase_orders : convertida en
  inventory_suppliers "1" --> "*" inventory_purchase_orders : proveedor
  inventory_purchase_orders "1" --> "*" inventory_purchase_order_lines : líneas
  inventory_purchase_orders "1" --> "*" inventory_purchase_receipts : recepciones
  inventory_purchase_receipts "1" --> "*" inventory_purchase_receipt_lines : líneas
  inventory_counts "1" --> "*" inventory_count_lines : líneas
```

### 4.3 Demanda, reservas, surtido y custodia de producción

```mermaid
classDiagram
  class business_events {
    <<appendOnly>>
    +text type orden_enviada|material_surtido
    +timestamptz published_at
    +timestamptz quarantined_at
    +int attempt_count
    +int selected_resolution_version
  }
  class inventory_work_demand {
    +uuid work_id
    +uuid sku_id
    +numeric quantity
  }
  class stock_reservations {
    +uuid work_id
    +uuid sku_id
    +text status reservada|faltante|surtida|cancelada
    +numeric quantity
    +numeric fulfilled
  }
  class inventory_reservation_actions {
    <<appendOnly>>
    +text action cancelada|protegida|degradada
  }
  class inventory_delivery_custody {
    +numeric assigned
    +numeric pending
    +numeric in_return
    +numeric returned
    +numeric consumed
    +numeric lost
    +numeric rejected
    +numeric written_off
  }
  class inventory_custody_entries {
    <<appendOnly>>
    +text kind por_resolver|conservado|consumido|perdido|devolucion_registrada|devolucion_recibida|devolucion_faltante|no_apto|baja|consumo_corregido
    +text cause correccion|retiro|cancelacion
  }
  class inventory_delivery_returns {
    +text status registrada|sin_cuantificar|recibida
  }
  class inventory_work_material_coverage {
    +uuid work_id
  }
  class inventory_consumptions {
    +text kind consumo|devolucion
  }
  class inventory_demand_differences {
    +text cause menor_consumo|no_necesario|sustitucion
    +text status en_revision|aceptada|no_confirmada
  }
  class inventory_consumption_inutilizations {
    <<appendOnly>>
    +uuid work_id
  }
  business_events "1" --> "*" stock_reservations : reserva el consumidor
  inventory_work_demand "1" --> "*" stock_reservations : por trabajo y SKU
  stock_reservations "1" --> "*" inventory_reservation_actions : acciones
  stock_reservations "1" --> "*" inventory_delivery_custody : surtido
  inventory_delivery_custody "1" --> "*" inventory_custody_entries : bitácora
  inventory_delivery_custody "1" --> "*" inventory_delivery_returns : devoluciones
  inventory_delivery_custody "1" --> "*" inventory_consumptions : consumo
  inventory_work_demand "1" --> "*" inventory_demand_differences : diferencias
  inventory_delivery_custody "1" --> "*" inventory_work_material_coverage : cobertura
  inventory_consumptions "1" --> "*" inventory_consumption_inutilizations : inutilización
```

`stock_reservations` tiene `UNIQUE (work_id, sku_id)`. `delivered` en la custodia es la suma de los cubos.

### 4.4 Retenciones, cuarentena de material y cuarentena de eventos

```mermaid
classDiagram
  class inventory_lot_holds {
    +text kind cuarentena|bloqueo|danado
    +uuid warehouse_id (nulo = todos)
    +timestamptz released_at
  }
  class inventory_recalls {
    +text status abierto|cerrado
    +text resolution liberado|baja
  }
  class inventory_quarantine_items {
    +text origin devolucion|recepcion|ajuste
    +numeric quantity
    +numeric pending
    +numeric released
    +numeric rejected
    +numeric written_off
  }
  class inventory_material_evaluations {
    +text subject entrega|cuarentena
    +text result apto|no_apto
    +text measure_method conteo|pesaje|volumen
  }
  class inventory_material_disposals {
    +numeric quantity
  }
  class inventory_losses {
    +text kind merma|baja
  }
  class event_resolutions {
    <<appendOnly>>
    +int version
    +jsonb authorized_demand
  }
  class event_retries {
    +uuid event_id
  }
  class resume_audit {
    <<appendOnly>>
    +uuid event_id
  }
  class resolucion_intent_closures {
    +uuid operation_id
  }
  inventory_recalls "1" --> "*" inventory_lot_holds : retiene el lote
  inventory_quarantine_items "1" --> "*" inventory_material_evaluations : evaluaciones
  inventory_material_evaluations "1" --> "*" inventory_material_disposals : baja de lo no apto
  inventory_material_disposals "1" --> "1" inventory_losses : merma tipo baja
  event_resolutions "*" --> "1" resume_audit : reanuda
  event_retries "*" --> "1" event_resolutions : reintento
```

Invariante de cuarentena de material: `pending + released + rejected + written_off = quantity`. Un recall abierto por lote (índice único parcial). Un `inventory_lot_holds` se libera una sola vez, con motivo.

## 5. Estados

### 5.1 Lote en retención (`inventory_lot_holds`)

```mermaid
stateDiagram-v2
  [*] --> vigente : retención (cuarentena, bloqueo o danado)
  vigente --> liberada : retenciones/:id/liberacion con motivo
  liberada --> [*]
```

Mientras haya una retención sin liberar en el almacén (o en todos), el lote no es elegible. El trigger de retención rechaza salidas con `P0I01`, que se traduce a `LOTE_NO_ELEGIBLE`.

### 5.2 Recall

```mermaid
stateDiagram-v2
  [*] --> abierto
  abierto --> cerrado : recalls/:id/cierre (liberado o baja)
```

### 5.3 Reserva (`stock_reservations.status`, trigger `protect_reservation`)

```mermaid
stateDiagram-v2
  [*] --> reservada : cabe en L
  [*] --> faltante : no cabe
  faltante --> reservada : hay existencia libre (manual: protegerReservas; automática al entrar material: reintentarFaltantes; primero prioridad Alta y luego por fecha de aprobación, 2026-12-07 y 2026-12-08)
  reservada --> faltante : degradarReservas (D3)
  reservada --> surtida : surtido completo
  reservada --> cancelada : cancelación
  faltante --> cancelada : cancelación
  surtida --> [*]
  cancelada --> [*]
```

De `surtida` y `cancelada` no se sale. La transición faltante a reservada y la degradación están en `reservarAlAprobar` y `degradarReservas`; el detalle exacto de cuándo se promueve una faltante no se confirmó.

### 5.4 Conteo cíclico (`inventory_counts.status`)

```mermaid
stateDiagram-v2
  [*] --> abierto
  abierto --> en_revision : envio
  abierto --> aprobado : decision
  abierto --> cancelado : cancelacion
  en_revision --> aprobado : decision
  en_revision --> rechazado : decision
  aprobado --> [*]
  rechazado --> [*]
  cancelado --> [*]
```

### 5.5 Solicitud de compra

```mermaid
stateDiagram-v2
  [*] --> abierta
  abierta --> en_aprobacion : elegir cotización con aprobación requerida
  abierta --> aprobada : elegir cotización sin aprobación requerida
  en_aprobacion --> aprobada : decidir aprobar
  en_aprobacion --> rechazada : decidir rechazar
  en_aprobacion --> abierta : decidir devolver
  abierta --> cancelada : cancelación
  en_aprobacion --> cancelada : cancelación
  aprobada --> cancelada : cancelación
  aprobada --> convertida : orden de compra
  rechazada --> [*]
  cancelada --> [*]
```

`requiere_aprobacion` y `aprobador_distinto` vienen de la configuración `inventario.compras` (sin valor de fábrica). Con
aprobador distinto, no aprueba quien pidió ni quien eligió la cotización (409 `APROBADOR_DISTINTO`, AUD-33). Devolver
borra la cotización elegida. Fuente: `modulos/inventarios/abastecimiento.js`.

### 5.6 Orden de compra

```mermaid
stateDiagram-v2
  [*] --> borrador
  borrador --> enviada : envio (aprobada o no_requerida)
  enviada --> parcial : recepcion incompleta
  enviada --> recibida : recepcion completa
  parcial --> recibida : recepcion completa
  recibida --> parcial : corrección de recepción (051)
  recibida --> enviada : corrección de recepción (051)
  parcial --> enviada : corrección de recepción (051)
  parcial --> cerrada : cerrar con faltante
  borrador --> cancelada : cancelacion
  enviada --> cancelada : cancelacion
  cerrada --> [*]
  recibida --> [*]
  cancelada --> [*]
```

Enviar exige aprobación `aprobada` o `no_requerida` (CHECK de la migración 043). Solo se cancela en `borrador` o `enviada`: con recepciones se cierra, y con factura de proveedor vigente responde 409 `OC_CON_FACTURA` hasta que Finanzas la anule. Solo se cierra con faltante una OC `parcial`. Revisado en `abastecimiento.js` (2026-10-25).

### 5.7 Material en cuarentena y devolución

```mermaid
stateDiagram-v2
  [*] --> pendiente : origen devolucion, recepcion o ajuste
  pendiente --> liberado : evaluación apto
  pendiente --> rechazado : evaluación no_apto
  rechazado --> dado_de_baja : evaluaciones/:id/baja
  liberado --> [*]
  dado_de_baja --> [*]
```

Devolución (`inventory_delivery_returns.status`): `registrada`, `sin_cuantificar`, `recibida` (rutas devoluciones/:id/recepcion y /cuantificacion).

### 5.8 Evento del outbox

```mermaid
stateDiagram-v2
  [*] --> pendiente
  pendiente --> publicado : consumidor ok
  pendiente --> pendiente : falla, backoff 2^intento x 10 s
  pendiente --> en_cuarentena : 5 intentos agotados
  en_cuarentena --> pendiente : resolución o reintento (056)
  publicado --> [*]
```

Los errores transitorios no cuentan como intento. Al entrar en cuarentena se avisa `inventario.evento_cuarentena` (audiencia `inventario.resolver`). `material_surtido` es un tipo conocido sin consumidor (`deferredTypes`).

## 6. Secuencias

### 6.1 Recepción de compra, lote y retención

```mermaid
sequenceDiagram
  actor A as Almacenista
  participant UI as RecepcionPanel
  participant API as abastecimiento.js / recepcion.js
  participant DB as Base
  A->>UI: Captura líneas y lotes
  UI->>API: POST /api/v1/inventario/compras/ordenes/:id/recepcion
  API->>DB: INSERT stock_lots ON CONFLICT DO NOTHING (lote nuevo con vencimiento)
  API->>DB: stock_key_lock + FOR UPDATE de saldos (lockStockKeys)
  API->>DB: valida vencimiento vigente y capacidad numeric(14,4)
  API->>DB: INSERT stock_movements recepcion (trigger actualiza stock_balances)
  API->>DB: UPDATE orden: parcial o recibida
  API-->>UI: comprobante (códigos LOTE_NO_ELEGIBLE, LOTE_INCOMPATIBLE, CAPACIDAD_EXCEDIDA, CADUCIDAD_REQUERIDA)
  A->>API: POST /api/v1/inventario/retenciones (si el lote debe retenerse)
  API->>DB: INSERT inventory_lot_holds (cuarentena)
  A->>API: POST /api/v1/inventario/retenciones/:id/liberacion
  API->>DB: UPDATE released_at, motivo
```

La recepción general sin orden usa `POST /api/v1/inventario/recepciones` (`recibirMaterial`, `inventario.recibir`) con el mismo protocolo.

### 6.2 Demanda de la orden, reserva por outbox, surtido y consumo

```mermaid
sequenceDiagram
  participant TAB as Tablero / aprobación de orden
  participant DB as Base
  participant DSP as dispatcher.js
  participant CON as inventoryReservationConsumer
  actor A as Almacenista
  participant API as surtido.js
  TAB->>DB: evento orden_enviada (demanda congelada de la receta)
  DSP->>DB: FOR UPDATE SKIP LOCKED, un evento por transacción
  DSP->>CON: handle(orden_enviada)
  CON->>DB: valida snapshot y resolución seleccionada
  CON->>DB: si la orden no está aprobada o está cancelada, no reserva (D1)
  CON->>DB: lockStockKeys, calcula E, C, L por SKU
  CON->>DB: INSERT stock_reservations reservada o faltante
  A->>API: POST /api/v1/inventario/surtidos (surtirMaterial)
  API->>DB: valida reserva, lote elegible, existencia, cobertura
  API->>DB: INSERT stock_movements surtido (negativo)
  API->>DB: INSERT inventory_delivery_custody (assigned al trabajo)
  API->>DB: UPDATE reserva fulfilled (surtida al completar)
  API->>DB: evento material_surtido
  A->>API: POST consumos o surtido-consumo (permiso produccion.operar)
  API->>DB: movimiento consumo, custody consumed
```

Errores del surtido: `ORDEN_INEXISTENTE` 404, `NO_AUTORIZADO` 403, `SURTIDO_INCONSISTENTE` 422, `ORIGEN_INCONSISTENTE` 422, `RESERVA_NO_SURTIBLE` 409, `CANTIDAD_EXCEDE_PENDIENTE` 409, `EXISTENCIA_INSUFICIENTE` 409, `LOTE_NO_ELEGIBLE` 409, `COBERTURA_INSUFICIENTE`.

### 6.3 Conteo cíclico y corrección

```mermaid
sequenceDiagram
  actor A as Ajustes
  participant API as conteos.js
  participant DB as Base
  A->>API: POST /api/v1/inventario/conteos (scope almacen, articulo, lote o movil)
  API->>DB: INSERT inventory_counts (abierto)
  A->>API: POST /conteos/:id/lineas
  API->>DB: INSERT/UPDATE inventory_count_lines
  A->>API: POST /conteos/:id/envio
  API->>DB: status en_revision
  A->>API: POST /conteos/:id/decision
  API->>DB: aprobado: INSERT stock_movements ajuste por la diferencia
  API->>DB: rechazado: sin movimientos
  A->>API: POST /movimientos/:id/correccion (si la captura fue errónea)
  API->>DB: INSERT inventory_capture_corrections y movimiento inverso
```

El movimiento de ajuste y el movimiento inverso de corrección se infieren del tipo `ajuste` y de la tabla de correcciones; no se leyó el cuerpo de `decision`.

## 7. Decisiones y pendientes

- D1: la reserva nace al aprobar la orden (`reservarAlAprobar`). D2a: `cancelarOrdenInventario` libera reservas y deja lo entregado como `por_resolver`. D2b: `ordenesSinAvance`. D3: `degradarReservas` pasa a `faltante` las de fecha compromiso más lejana (migración 048).
- D18: en una categoría configurada como «no caduca» el lote nuevo puede llegar sin fecha y queda con `infinity`; sin dato (NULL) no se recibe.
- D20: diferencias de consumo con causa y revisión (`inventory_demand_differences`).
- Sin material de clientes: ninguna ruta ni tabla de este módulo custodia material de clientes; «material entregado» es material del laboratorio surtido a un trabajo.
- Pendiente / configuración, sin valor de fábrica: criterio de reutilización por el ajuste `inventario.reutilizacion` (alcance de `criterioAplicable`), método de costeo (`metodoCosteo`), zona horaria operativa (`laboratoryTimezone`, obligatoria al arrancar), reglas de reorden y calificaciones de proveedor.
- Pendiente de confirmar: la promoción de `faltante` a `reservada`; el detalle de `decision` del conteo; consumidores de `material_surtido` (hoy ninguno); el contenido de los componentes del frontend de cuarentena y surtido (solo se leyeron sus nombres).
- Nombres del encargo que no existen como archivo propio: no hay `modulos/surtido.js` ni `modulos/inventarios/reservas.js`; viven en `src/surtido.js` y en `dominio/reservas.js`.

## 8. Fuentes

- `production-board-v2/apps/api/src/modulos/inventarios.js` y `modulos/inventarios/` (`lecturas.js`, `maestros.js`, `operaciones.js`, `conteos.js`, `abastecimiento.js`, `correcciones.js`, `exportaciones.js`, `diferencias.js`, `custodia.js`, `recall.js`, `carga-inicial.js`)
- `production-board-v2/apps/api/src/` (`surtido.js`, `surtido-queries.js`, `recepcion.js`, `resolutions.js`, `almacen.js`, `inventory.js`, `stock-availability.js`, `sku-catalog.js`, `dispatcher.js`)
- `production-board-v2/apps/api/src/dominio/` (`inventarios.js`, `reservas.js`, `caducidad.js`, `custodia.js`, `diferencias.js`, `consistencia-inventario.js`)
- Migraciones: `006` (base de stock), `015`, `016`, `018`, `026` (Inventarios), `040`, `041` (custodia y cuarentena de material), `045`, `048`, `051`, `055`, `056`, `081`, `099`
- `production-board-v2/apps/web/src/components/inventarios/`, `components/surtido/SurtidoPanel.jsx`, `components/cuarentena/`, `pages/CuarentenaPage.jsx`
- `production-board-v2/docs/ERP-DISENO.md`, `ERP-INVENTARIOS-DECISIONES-ABIERTAS.md`
