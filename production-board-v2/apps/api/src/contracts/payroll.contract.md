# Contrato: módulo Nómina por destajo

Estado: **no implementado**. Este documento fija qué datos recibirá el módulo del dispatcher y qué queda explícitamente fuera hasta tener información confirmada del laboratorio. Ninguna tarifa, porcentaje, regla fiscal ni de retención se define aquí (regla del repositorio: sin datos confirmados no se crean reglas).

## 1. Eventos que consumirá

Ninguno de estos eventos existe todavía. Los emitirán los comandos de producción cuando se construyan, siempre en la transacción del comando y con `schema_version` explícito.

### `estacion_completada` (propuesto, schema 1)

| Campo | Tipo | Significado |
|---|---|---|
| `order_id`, `work_id` | uuid | Trabajo y orden |
| `route_node` | text | Nodo de ruta cerrado (p. ej. `fresado`) |
| `technician_user_id` | uuid | Quien ejecutó; nunca el que captura |
| `units` | text numérico | Unidades terminadas en el nodo |
| `completed_at` | timestamptz | Hora de cierre confirmada por humano |
| `rework_of_event_id` | uuid o null | Si es repetición, evento original |
| `evidence` | jsonb | Referencias a evidencia; sin contenido clínico |

### `trabajo_rechazado` (propuesto, schema 1)

`{order_id, work_id, route_node, reason, decided_by, decided_at}`. Origen de penalizaciones y repeticiones.

## 2. Qué producirá el consumidor (`payroll_participation_consumer`, pendiente)

Libro mayor append-only, nunca saldos mutables:

- `work_participations`: una fila por evento consumido, con `source_event_id`, técnico, nodo, unidades, completitud, `rework_of`.
- `piecework_lines`: monto en `numeric(12,4)` con signo explícito (bono positivo, penalización negativa) aplicando una `piecework_rate_versions` vigente **a la fecha del evento**, nunca una constante en código. Penalización mayor que el monto genera saldo negativo explícito; no se recorta a cero.
- `payroll_cuts`: corte con estado y aprobación humana; solo agrupa líneas, no las modifica.

Idempotencia: `event_deliveries (event_id, consumer)` más `UNIQUE (source_event_id)` en participaciones. Fallo: cualquier evento sin tarifa vigente para su fecha y nodo **falla** (cuenta intento y va a cuarentena); nunca se calcula con tarifa cero.

## 3. Decisiones que requieren información confirmada antes de implementar

- Catálogo de nodos con destajo y sus tarifas por versión y fecha de vigencia.
- Regla de repeticiones: si la repetición paga, paga menos o descuenta.
- Regla de redondeo: por línea o por total del corte.
- Periodicidad y aprobador del corte.
- Cualquier retención o cálculo fiscal: fuera de este módulo hasta definición legal confirmada.
