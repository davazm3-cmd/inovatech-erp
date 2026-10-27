# 02 · Órdenes — diseño UML

Estado del código: origin/dev 65353c0 (2026-10-25)

## 1. Propósito y alcance

El módulo Órdenes lleva la orden desde que llega de Captura hasta que se entrega o se cancela. Cubre la revisión
(devolver, corregir, aprobar), la cotización y el cargo al aprobar, la incorporación a producción, los cambios de
cabecera, las notas, la cancelación, la entrega y el estado general derivado.

Fuera de alcance: el alta de la orden y sus contextos (ver [01-captura.md](01-captura.md)), el avance en estaciones
y la calidad (03), las reservas de material (04), el envío y la ruta (06) y el cobro del cargo (07).

## 2. Casos de uso

```mermaid
flowchart LR
  DEN([Dentista o clínica])
  REV([Revisor de órdenes])
  ADM([Administrador de órdenes])
  OPE([Operador de logística])
  TEC([Personal de producción])
  DEN --> C1(Enviar orden)
  DEN --> C2(Corregir orden devuelta)
  DEN --> C3(Consultar sus órdenes)
  REV --> C4(Devolver para corrección)
  REV --> C5(Aprobar y cotizar)
  REV --> C6(Incorporar a producción)
  REV --> C7(Cambiar cabecera y datos)
  ADM --> C8(Regresar a revisión)
  ADM --> C9(Cancelar orden)
  OPE --> C10(Entregar orden)
  REV --> C10
  REV --> C11(Registrar notas)
  TEC --> C12(Consultar actividad y sin avance)
  REV --> C13(Consultar y exportar tablero)
```

Permisos: `ordenes.leer`, `ordenes.revisar`, `ordenes.gestionar`, `ordenes.administrar`, `ordenes.cancelar`,
`logistica.operar` (entrega) y `ordenes.economia` para importes.

## 3. Componentes

```mermaid
flowchart LR
  subgraph Paginas["Portal"]
    P1["«page» OrdenesPage"]
    P2["«page» OrdenesCapturaPage"]
    P3["«page» BandejaPorAceptarPage"]
    P4["«page» CorreccionOrden y AccionesOrden"]
  end
  subgraph Rutas["API"]
    R1["«route» orders.js"]
    R2["«route» tablero-ordenes.js"]
    R3["«route» correccion-ordenes.js"]
    A1["«domain» order-access.js"]
    A2["«domain» order-projections.js"]
  end
  subgraph Dominio["Dominio"]
    D1["«domain» dominio/ordenes.js"]
    D2["«domain» ordenes-hechos.js y corte-ordenes.js"]
    D3["«domain» filtros-ordenes.js"]
    D4["«domain» effective-demand.js y demanda-*.js"]
  end
  subgraph Base["PostgreSQL"]
    F1["«db function» guard_order_admin"]
    F2["«db function» guard_order_terminated_cancel"]
  end
  P1 --> R2
  P2 --> R1
  P3 --> R1
  P4 --> R3
  R1 --> A1
  R1 --> A2
  R2 --> D1
  R2 --> D3
  R2 --> D4
  R3 --> D4
  R2 --> D2
  R2 --> F1
  R2 --> F2
```

Relaciones con otros módulos: Captura crea la orden (`POST /api/v1/orders`); al aprobar se cotiza, se crea el cargo
(Finanzas), se emite la demanda y se reserva material (Inventarios); al incorporar se crean unidades y rutas
(Producción); la entrega con material del dentista pasa por Logística.

## 4. Modelo de datos

```mermaid
classDiagram
  class orders {
    +id
    +review_status
    +incorporation_status
    +priority
    +amount_source
    +approved_at
    +cancelled_at
    +delivered_at
    +revision
  }
  class order_admin
  class order_header_versions {
    <<appendOnly>>
  }
  class works {
    +id
    +order_id
  }
  class work_versions {
    <<appendOnly>>
  }
  class order_reviews {
    <<appendOnly>>
  }
  class order_price_lines
  class order_events {
    <<appendOnly>>
  }
  class order_notes {
    +status
  }
  class order_sent_items
  class order_change_requests
  class order_terminations {
    <<appendOnly>>
  }
  class production_units {
    +status
    +quality_status
  }
  class charges {
    +kind
  }
  orders "1" --> "1" order_admin : administra
  orders "1" --> "*" order_header_versions : versiona
  orders "1" --> "*" works : contiene
  works "1" --> "*" work_versions : versiona
  orders "1" --> "*" order_reviews : revisa
  orders "1" --> "*" order_price_lines : cotiza
  orders "1" --> "*" order_events : registra
  orders "1" --> "*" order_notes : anota
  orders "1" --> "*" order_sent_items : material enviado
  orders "1" --> "*" order_change_requests : cambios
  orders "1" --> "0..1" order_terminations : terminada
  orders "1" --> "*" production_units : produce
  orders "1" --> "0..1" charges : cobra
```

Valores: `review_status` es `borrador`, `en_revision`, `requiere_correccion` o `revisada_conforme`;
`incorporation_status` es `pendiente`, `parcial` o `incorporada`; `priority` es `normal`, `alta` o `urgente`;
`amount_source` es `lista` o `manual`; `production_units.status` es `en_flujo`, `lista`, `entregada` o `cancelada`.
Restricciones: `(review_status='revisada_conforme') = (approved_at IS NOT NULL)`; una orden aprobada no retrocede ni
cambia su importe (`guard_order_admin`); `order_admin_cancelacion_sin_entrega`.

## 5. Estados

Revisión (`review_status`):

```mermaid
stateDiagram-v2
  [*] --> borrador : captura guarda borrador
  borrador --> en_revision : enviarOrden
  [*] --> en_revision : enviarOrden
  en_revision --> requiere_correccion : revisarOrden
  requiere_correccion --> en_revision : corregirOrden o regresarRevisionOrden
  en_revision --> revisada_conforme : aprobarOrden
  revisada_conforme --> [*]
```

Estado general derivado (`ESTADO_GENERAL_SQL`, se evalúa en este orden):

```mermaid
stateDiagram-v2
  [*] --> en_revision : review_status distinto de revisada_conforme
  en_revision --> aprobada : aprobarOrden
  aprobada --> en_proceso : incorporarOrden
  en_proceso --> terminada : unidades listas o entregadas y orden incorporada
  terminada --> entregada : entregarOrden
  en_proceso --> entregada : entregarOrden
  en_revision --> cancelada : cancelarOrden
  aprobada --> cancelada : cancelarOrden
  en_proceso --> cancelada : cancelarOrden
  entregada --> [*]
  cancelada --> [*]
```

Quién cambia cada estado: `enviarOrden` (Captura, contexto del dentista o clínica); `revisarOrden`, `aprobarOrden` e
`incorporarOrden` (`ordenes.revisar`); `regresarRevisionOrden` (`ordenes.administrar`); `cancelarOrden`
(`ordenes.cancelar`); `entregarOrden` (`ordenes.gestionar` o `logistica.operar`); `corregirOrden` (quien capturó, solo
si está devuelta). `terminada` no es un comando: la produce el avance de las unidades en Producción. Desde `terminada`
solo se llega a `entregada`: una orden terminada no se cancela (`ORDEN_TERMINADA`, función `llegoATerminada` y
disparador `guard_order_terminated_cancel`).

Notas:
- `aprobada` significa aprobada sin unidades de producción; `entregarOrden` entrega unidades, así que solo aplica desde
  `en_proceso` o `terminada` (exige `revisada_conforme`, si no 409 `REVISION_PENDIENTE`).
- `entregarOrden` rechaza la entrega directa si una unidad está en un envío abierto o en ruta (409
  `UNIDAD_EN_ENVIO_LOGISTICO`) o si la orden trae material del dentista en `order_sent_items` (409
  `MATERIAL_DEL_DENTISTA_REQUIERE_ENVIO`): esa orden se entrega solo por Logística (ver [06-logistica.md](06-logistica.md)).

## 6. Secuencias

Aprobación:

```mermaid
sequenceDiagram
  participant W as Portal
  participant A as tablero-ordenes
  participant D as dominio ordenes
  participant B as PostgreSQL
  W->>A: POST /tablero/ordenes/:id/aprobacion
  A->>B: lee orden y cliente
  A-->>W: 409 CLIENTE_BLOQUEADO, CLIENTE_CON_VENCIDO, PRECIOS_PENDIENTES
  A->>D: cotizar
  D-->>A: líneas de precio
  A->>B: order_price_lines, cargo, anticipos
  A->>B: emitirDemandaAlAprobar y reservarAlAprobar
  A->>B: evento orden_aprobada
  A-->>W: 200 aprobada
```

Entrega con material del dentista:

```mermaid
sequenceDiagram
  participant W as Portal
  participant A as tablero-ordenes
  participant B as PostgreSQL
  W->>A: POST /tablero/ordenes/:id/entrega
  A->>B: lee orden, unidades y order_sent_items
  A-->>W: 409 REVISION_PENDIENTE
  A-->>W: 409 UNIDAD_EN_ENVIO_LOGISTICO
  A-->>W: 409 MATERIAL_DEL_DENTISTA_REQUIERE_ENVIO
  A->>B: delivered_at y unidades entregadas
  A-->>W: 200 entregada
```

Cancelación: `POST /:id/cancelacion` responde 409 `TRANSICION_INVALIDA` si está entregada y 409 `ORDEN_TERMINADA` si
llegó a terminada; si procede, cancela las unidades, libera reservas y genera nota de crédito si no hay unidades ni
pagos.

## 7. Decisiones y pendientes

- Una orden terminada no se cancela (decisión de David; D28 sobre DP7/D27).
- Con `order_sent_items` la entrega solo sale por Logística (decisión de David, 2026-10-22; HR-1).
- `enviarOrden` ya no emite `orden_enviada`; la demanda se emite al aprobar (decisión 35).
- Corrección: `PATCH /api/v1/orders/:id` solo con `requiere_correccion`; si no, 409 `ORDEN_NO_DEVUELTA`. Emite
  `orden_corregida`, libera y recalcula demanda; 409 `DEMANDA_PENDIENTE`, `TRABAJO_YA_INCORPORADO`.
- Importe manual: solo con permiso, si no 409 `IMPORTE_MANUAL_NO_PERMITIDO`.
- Pendiente / configuración: reglas de bloqueo por cliente (`CONFIGURACION_PENDIENTE`) sin valor de fábrica.
- Sin confirmar: valor del permiso `SIN_AVANCE`; detalle de la maquetación de `components/ordenes` (solo nombres).

## 8. Fuentes

`apps/api/src/orders.js`, `order-access.js`, `order-projections.js`, `modulos/tablero-ordenes.js`,
`modulos/correccion-ordenes.js`, `dominio/ordenes.js`, `ordenes-hechos.js`, `filtros-ordenes.js`,
`corte-ordenes.js`, `effective-demand.js`, `demanda-original.js`, `demanda-reemplazo.js`; migraciones 052, 107, 115,
127; `apps/web/src/components/ordenes/`, `OrdenesCapturaPage.jsx`, `BandejaPorAceptarPage.jsx`.
