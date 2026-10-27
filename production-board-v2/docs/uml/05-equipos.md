# 05 · Equipos — diseño UML

Estado del código: origin/dev 65353c0 (2026-10-25)

## 1. Propósito

Catálogo de equipos del laboratorio (fresadoras, hornos, escáneres, etc.) con ficha técnica, planes de mantenimiento preventivo, órdenes de mantenimiento (preventivas y correctivas), registro de uso, bloqueos productivos, historial inmutable, alertas y vida útil. Los importes (costo de adquisición, costos de mantenimiento) solo se ven y se escriben con permiso económico.

Relación con producción: un equipo puede apuntar a una estación (`equipment.station_id`). Un bloqueo productivo cuenta las unidades de producción `en_flujo` o `lista` que están en esa estación, pero no las mueve ni las detiene (solo las cuenta y las informa).

El estado operativo del equipo no se guarda: lo deriva el servidor con la función SQL `ESTADO` de `equipos.js`.

## 2. Casos de uso

```mermaid
flowchart LR
  L(["Lector (equipos.leer)"])
  G(["Gestor (equipos.gestionar)"])
  F(["Finanzas (finanzas.leer / finanzas.activos)"])
  UC1("Consultar catálogo, ficha, historial, alertas")
  UC2("Alta, edición, baja y reactivación de equipo")
  UC3("Crear y reprogramar plan preventivo")
  UC4("Abrir orden de mantenimiento")
  UC5("Registrar falla")
  UC6("Iniciar, cancelar y cerrar orden")
  UC7("Registrar uso real")
  UC8("Bloquear y liberar equipo")
  UC9("Evaluar vida útil")
  UC10("Enviar avisos de alertas")
  UC11("Registrar y anular costos de mantenimiento")
  UC12("Ver economía y financiero")
  L --> UC1
  G --> UC1
  G --> UC2
  G --> UC3
  G --> UC4
  G --> UC5
  G --> UC6
  G --> UC7
  G --> UC8
  G --> UC9
  G --> UC10
  G --> UC11
  F --> UC11
  F --> UC12
```

## 3. Componentes

```mermaid
flowchart TB
  subgraph web["Frontend (components/equipos)"]
    P1["«page» EquiposPage: pestañas Catálogo, Ficha técnica, Mantenimiento, Uso real, Alertas, Historial, Bloqueos, Vida útil, Financiero"]
    P2["«page» inventarios/EquiposMantenimiento (pestaña «Equipos y mantenimiento» de Inventarios)"]
    P3["SolicitarRepuestoDialog"]
  end
  subgraph api["API (modulos/equipos.js)"]
    R1["«route» GET /api/v1/equipos, /resumen, /catalogos, /planes, /ordenes, /historial, /uso, /uso/registros, /alertas, /bloqueos, /vida-util, /financiero, /:id"]
    R2["«route» comandos POST /api/v1/equipos…"]
    D1["«domain» ESTADO / VIGENTE / SIGUIENTE (SQL)"]
    D2["«domain» calcularAlertas"]
    D3["«domain» evento() y audit()"]
  end
  subgraph db["Base de datos (027)"]
    T1["«db function» guard_equipment_work_order"]
    T2["«db function» guard_equipment_block"]
    T3["«db function» guard_equipment_work_order_line"]
    T4["«db function» immutable_record"]
  end
  P1 --> R1
  P1 --> R2
  P2 --> R1
  P3 --> R2
  R1 --> D1
  R1 --> D2
  R2 --> D3
  R2 --> T1
  R2 --> T2
  R2 --> T3
  D3 --> T4
```

Comandos (todos con `equipos.gestionar`; los de costos aceptan además `finanzas.activos`):

| Método y ruta | Comando |
|---|---|
| POST `/api/v1/equipos` | `crearEquipo` |
| POST `/api/v1/equipos/:id` | `actualizarEquipo` |
| POST `/api/v1/equipos/:id/baja` | `retirarEquipo` |
| POST `/api/v1/equipos/:id/reactivacion` | `reactivarEquipo` |
| POST `/api/v1/equipos/:id/vida-util` | `evaluarVidaUtilEquipo` |
| POST `/api/v1/equipos/:id/planes` | `crearPlanMantenimiento` |
| POST `/api/v1/equipos/planes/:id` | `actualizarPlanMantenimiento` |
| POST `/api/v1/equipos/planes/:id/reprogramacion` | `reprogramarMantenimiento` |
| POST `/api/v1/equipos/:id/ordenes` | `abrirOrdenMantenimiento` |
| POST `/api/v1/equipos/:id/fallas` | `registrarFallaEquipo` |
| POST `/api/v1/equipos/ordenes/:id/inicio` | `iniciarOrdenMantenimiento` |
| POST `/api/v1/equipos/ordenes/:id/cancelacion` | `cancelarOrdenMantenimiento` |
| POST `/api/v1/equipos/ordenes/:id/cierre` | `cerrarOrdenMantenimiento` |
| POST `/api/v1/equipos/ordenes/:id/costos` | `registrarCostoMantenimiento` |
| POST `/api/v1/equipos/ordenes/:id/costos/:lineId/anulacion` | `anularCostoMantenimiento` |
| POST `/api/v1/equipos/:id/uso` | `registrarUsoEquipo` |
| POST `/api/v1/equipos/:id/bloqueos` | `registrarBloqueoEquipo` |
| POST `/api/v1/equipos/bloqueos/:id/liberacion` | `liberarBloqueoEquipo` |
| POST `/api/v1/equipos/alertas/avisos` | `notificarAlertasEquipos` |

Lecturas: `equipos.leer`; `GET /api/v1/equipos/financiero` exige `finanzas.leer` o `finanzas.activos`. Las lecturas de producción (unidades afectadas por un bloqueo) piden además `produccion.leer` u `ordenes.leer`.

## 4. Modelo de datos

```mermaid
classDiagram
  class equipment {
    +uuid id
    +text code UNIQUE
    +text name
    +text type_code (catálogo tipos_equipo)
    +uuid site_id
    +uuid station_id
    +uuid responsible_staff_id
    +numeric acquisition_cost
    +int useful_life_years
    +text wear_level bajo|moderado|alto
    +date replacement_target_date
    +timestamptz retired_at
    +text retirement_reason
    +bigint revision
  }
  class equipment_maintenance_plans {
    +uuid id
    +text name
    +text frequency_unit dias|semanas|meses
    +int frequency_value
    +int cycles_threshold
    +numeric hours_threshold
    +jsonb checklist
    +date last_done_on
    +date next_due_on
    +bool active
  }
  class equipment_work_orders {
    +uuid id
    +text code OTM-0001
    +text kind preventivo|correctivo
    +text origin plan|falla|incidencia|manual
    +text severity alta|media|baja
    +text status abierta|en_proceso|cerrada|cancelada
    +date scheduled_for
    +jsonb checklist_results
    +text resolution
    +bigint revision
  }
  class equipment_work_order_lines {
    +uuid id
    +text concept refaccion|mano_obra|servicio_externo|otro
    +numeric quantity
    +numeric amount
    +uuid reverses_line_id
    +text reason
  }
  class equipment_usage_records {
    +uuid id
    +text kind registro|ajuste
    +date used_on
    +numeric hours
    +int cycles
  }
  class equipment_blocks {
    +uuid id
    +text code BLQ-001
    +uuid station_id
    +uuid work_order_id
    +text reason
    +timestamptz starts_at
    +timestamptz ends_at
    +timestamptz released_at
    +text release_note
  }
  class equipment_events {
    <<appendOnly>>
    +uuid id
    +text type (17 tipos)
    +text title
    +jsonb data
  }
  class equipment_alert_notices {
    <<appendOnly>>
    +text alert_key
    +uuid notification_id
  }
  class stations {
    +uuid id
    +text code
  }
  equipment "1" --> "*" equipment_maintenance_plans : tiene
  equipment "1" --> "*" equipment_work_orders : tiene
  equipment_maintenance_plans "1" --> "*" equipment_work_orders : plan_id
  equipment_work_orders "1" --> "*" equipment_work_order_lines : costos
  equipment "1" --> "*" equipment_usage_records : uso
  equipment "1" --> "*" equipment_blocks : bloqueos
  equipment_work_orders "1" --> "*" equipment_blocks : work_order_id
  equipment "1" --> "*" equipment_events : historial
  equipment "1" --> "*" equipment_alert_notices : avisos
  stations "1" --> "*" equipment : station_id
  stations "1" --> "*" equipment_blocks : station_id
```

Notas del modelo:
- `equipment_work_order_lines`, `equipment_usage_records`, `equipment_events` y `equipment_alert_notices` son inmutables (trigger `immutable_record`). Una línea de costo se corrige con otra línea de anulación (`reverses_line_id`, importe negativo, mismo concepto y cantidad; una sola anulación por línea).
- `equipment_blocks` solo admite UPDATE para liberarse una vez (trigger `guard_equipment_block`).
- Restricciones de la orden: `kind=preventivo` solo con `origin` plan o manual; `kind=correctivo` solo con falla, incidencia o manual; `falla` e `incidencia` exigen `severity`; un índice único parcial permite una sola orden abierta o en proceso por plan.
- Otras referencias: `site_id` a `sites`, `responsible_staff_id` a `staff_members`, tipo a `tech_catalog_items` (catálogo `tipos_equipo`).

## 5. Estados

El estado operativo del equipo es derivado (no hay columna). Precedencia en `ESTADO`: retirado, bloqueado, fallando, mantenimiento, disponible.

```mermaid
stateDiagram-v2
  [*] --> disponible
  disponible --> mantenimiento : orden en_proceso
  disponible --> fallando : orden correctiva de falla abierta o en proceso
  disponible --> bloqueado : bloqueo vigente
  mantenimiento --> disponible : orden cerrada o cancelada
  fallando --> disponible : orden cerrada o cancelada
  bloqueado --> disponible : bloqueo liberado o vencido
  disponible --> retirado : baja
  retirado --> disponible : reactivación
```

Orden de mantenimiento (`equipment_work_orders.status`, CHECK y trigger `guard_equipment_work_order`):

```mermaid
stateDiagram-v2
  [*] --> abierta
  abierta --> en_proceso : inicio
  abierta --> cerrada : cierre
  abierta --> cancelada : cancelación
  en_proceso --> cerrada : cierre
  en_proceso --> cancelada : cancelación
  cerrada --> [*]
  cancelada --> [*]
```

Bloqueo (`equipment_blocks`): se crea con `starts_at` y, opcionalmente, `ends_at`. Está vigente si `released_at` es nulo, ya empezó y no ha vencido. Se libera una sola vez (`released_at`, `released_by`, `release_note`) por `liberarBloqueoEquipo` o al cerrar la orden con `liberar_bloqueos=true`. La lectura de bloqueos devuelve `estado` con los valores `activo` y `programado` (otros valores no confirmados).

Plan (`equipment_maintenance_plans.active`): activo o inactivo; con el plan inactivo se rechaza abrir orden (`PLAN_INACTIVO`).

## 6. Secuencias

### 6.1 Preventivo: plan, orden y cierre

```mermaid
sequenceDiagram
  actor G as Gestor
  participant UI as EquiposPage
  participant API as equipos.js
  participant DB as Base
  G->>UI: Crear plan
  UI->>API: POST /api/v1/equipos/:id/planes
  API->>DB: INSERT equipment_maintenance_plans (next_due_on)
  API->>DB: INSERT equipment_events (plan)
  G->>UI: Abrir orden del plan
  UI->>API: POST /api/v1/equipos/:id/ordenes
  API->>DB: INSERT equipment_work_orders (abierta, origin plan)
  G->>UI: Iniciar
  UI->>API: POST /api/v1/equipos/ordenes/:id/inicio
  API->>DB: UPDATE status en_proceso
  G->>UI: Cerrar con resolución, checklist y costos
  UI->>API: POST /api/v1/equipos/ordenes/:id/cierre
  API->>DB: exige evidencia si la configuración equipos.mantenimiento lo pide
  API->>DB: INSERT líneas de costo, UPDATE status cerrada
  API->>DB: UPDATE plan: last_done_on, next_due_on
  API->>DB: INSERT equipment_events (mantenimiento)
  API-->>UI: next_due_on, blocks_released
```

### 6.2 Falla con bloqueo productivo

```mermaid
sequenceDiagram
  actor G as Gestor
  participant API as equipos.js
  participant DB as Base
  G->>API: POST /api/v1/equipos/:id/fallas
  API->>DB: INSERT equipment_work_orders (correctivo, origin falla, severity)
  API->>DB: INSERT equipment_events (falla)
  G->>API: POST /api/v1/equipos/:id/bloqueos
  API->>DB: INSERT equipment_blocks (station_id del equipo)
  API->>DB: cuenta production_units en_flujo o lista en esa estación
  API->>DB: INSERT equipment_events (bloqueo, unidades_afectadas)
  G->>API: POST /api/v1/equipos/ordenes/:id/cierre (liberar_bloqueos=true)
  API->>DB: UPDATE equipment_blocks (released_at) y evento liberacion
```

## 7. Decisiones y pendientes

- Cierre con evidencia: obligatorio solo si la configuración `equipos.mantenimiento` tiene `exigir_evidencia_cierre`; si no hay configuración, es pendiente / configuración (la lectura devuelve `configuracion_pendiente`). Evidencia en `attachments` con `entity='equipo_ot'`.
- Alertas: derivadas por `calcularAlertas` (claves `cal:` por calendario vencido o próximo, `uso:` por umbral de ciclos u horas, y fallas abiertas). Los avisos se deduplican por `alert_key` en `equipment_alert_notices`. Días de recordatorio y umbrales: configuración, sin valor de fábrica.
- Códigos de error: `NO_AUTORIZADO` 403, `NO_ENCONTRADO` 404, `REVISION_CAMBIO` 409, `TRANSICION_INVALIDA` 409, `EQUIPO_RETIRADO` 409, `EQUIPO_EN_SERVICIO` 409, `EQUIPO_CON_PENDIENTES` 409, `PLAN_INACTIVO` 409, `ORDEN_CANCELADA` 409, `BLOQUEO_VIGENTE` 409, `BLOQUEO_LIBERADO` 409, `LINEA_ANULADA` 409, `LINEA_DE_ANULACION` 409, `DATOS_INVALIDOS` 422, `EVIDENCIA_REQUERIDA` 422, `SIN_CAMBIOS` 422.
- Pendiente de confirmar: el vínculo entre `SolicitarRepuestoDialog` y las solicitudes de compra de Inventarios (no se leyó el detalle) y los valores completos de `estado` de un bloqueo.
- No existe automatización que detenga o reasigne unidades de producción por un bloqueo: solo se cuentan.

## 8. Fuentes

- `production-board-v2/apps/api/src/modulos/equipos.js`
- `production-board-v2/apps/api/migrations/027_equipos.sql`
- `production-board-v2/apps/web/src/components/equipos/` (`EquiposPage.jsx`, `meta.js`, `Mantenimiento.jsx`, `Bloqueos.jsx`, `Alertas.jsx`, `Financiero.jsx`, `VidaUtil.jsx`, `UsoReal.jsx`, `Historial.jsx`, `FichaTecnica.jsx`, `Catalogo.jsx`, `SolicitarRepuestoDialog.jsx`)
- `production-board-v2/apps/web/src/components/inventarios/EquiposMantenimiento.jsx`
- `production-board-v2/apps/web/src/pages/DashboardPage.jsx` (montaje del módulo)
