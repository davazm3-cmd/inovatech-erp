# 03 · Producción y calidad — diseño UML

Estado del código: origin/dev 65353c0 (2026-10-25)

Documento hecho leyendo el código (migraciones 022, 023, 025, 052, 187, 192, 194, 200 y los módulos de `apps/api/src`). Lo que el código no fija va en la sección 7 como pendiente o configuración. Los diagramas usan Mermaid conservador para que GitHub los dibuje.

## 1. Propósito y alcance

Producción convierte cada trabajo de una orden aprobada en una **unidad de producción (UP)** que recorre los nodos de una **ruta publicada y versionada** (estaciones del laboratorio). Calidad inspecciona la UP antes de Entrega; un rechazo abre una **no conformidad** y un regreso con causa; el **retrabajo** rehace el tramo. Cada salida de estación puede llevar una **participación de destajo**, que alimenta la **nómina por periodos**.

Dentro de este documento:

- Rutas, versiones de ruta, estaciones, líneas y tiempos por paso.
- UP, eventos de la UP (históricos), espera, regreso, adelanto, entrega.
- Tablero y estación (escaneo con gafete y dispositivo registrado).
- Checklists, inspecciones, no conformidades, retrabajos.
- Recetas de material por concepto y su relación con Inventarios.
- Destajo (participaciones) y nómina productiva (periodos, corridas, pagos). La nómina vive en `modulos/destajo.js`.

Fuera: alta de la orden y del trabajo (Órdenes y Captura), existencias y reservas (Inventarios), envíos (Logística). Aquí solo se muestran las fronteras.

Principios que aplican a todo el módulo:

- Un laboratorio por instalación; todo se filtra por `laboratory_id` en servidor, con claves compuestas.
- Comandos con `Idempotency-Key` y `expected_revision`; revisión distinta responde 409 `REVISION_CAMBIO`.
- Los históricos (eventos, inspecciones, versiones de participación) no se modifican.

## 2. Casos de uso

```mermaid
flowchart LR
  tec([Técnico de estación])
  sup([Supervisor de producción])
  cal([Inspector de calidad])
  gcal([Gestor de calidad])
  nom([Preparador de nómina])
  apr([Aprobador de nómina])
  pag([Pagador de nómina])
  adm([Administrador])
  alm([Almacén])

  uc1("Escanear gafete y UP en estación")
  uc2("Iniciar y avanzar una UP")
  uc3("Registrar participación de destajo")
  uc4("Ver tablero y trazabilidad")
  uc5("Poner en espera o liberar")
  uc6("Adelantar una UP")
  uc7("Regresar una UP con causa")
  uc8("Entregar unidades listas")
  uc9("Inspeccionar una UP")
  uc10("Registrar no conformidad")
  uc11("Cambiar estado de NC y reabrir")
  uc12("Crear y seguir retrabajo")
  uc13("Configurar checklists")
  uc14("Configurar rutas y estaciones")
  uc15("Capturar tiempos por paso")
  uc16("Publicar receta de material")
  uc17("Registrar dispositivo y PIN de gafete")
  uc18("Abrir, calcular y enviar periodo")
  uc19("Registrar ajuste de nómina")
  uc20("Aprobar periodo")
  uc21("Registrar pago o reverso")
  uc22("Cancelar periodo con autorización")

  tec --> uc1
  tec --> uc2
  tec --> uc3
  tec --> uc4
  tec --> uc12
  sup --> uc5
  sup --> uc6
  sup --> uc7
  sup --> uc8
  sup --> uc14
  sup --> uc15
  cal --> uc9
  cal --> uc10
  gcal --> uc11
  gcal --> uc12
  gcal --> uc13
  adm --> uc17
  adm --> uc14
  alm --> uc16
  nom --> uc18
  nom --> uc19
  nom --> uc22
  apr --> uc20
  apr --> uc22
  pag --> uc21
```

Notas de permiso (tomadas de las rutas): lectura `produccion.leer` u `ordenes.leer`; operar `produccion.operar`; adelantar, regreso excepcional, y regresar una UP ya lista exigen `produccion.supervisar`; configurar rutas, estaciones y tiempos `produccion.configurar`; inspeccionar `calidad.inspeccionar`; gestionar NC y retrabajos `calidad.gestionar`; checklists `calidad.configurar`; participaciones `destajo.registrar`; PIN de gafete `configuracion.gestionar`. Los roles que reciben cada permiso no se fijan aquí (ver sección 7). La asignación de «Almacén» a recetas es una simplificación del diagrama: la ruta de recetas pide el permiso EDITAR de su módulo.

## 3. Componentes

```mermaid
flowchart TB
  subgraph web["Frontend"]
    p1["page EstacionPage"]
    p2["page ProduccionPage"]
    p3["page DashboardPage"]
    c1["components produccion: Inspeccion, NoConformidades, Retrabajos, RutasProduccion, Trazabilidad"]
    c2["components destajo: ParticipacionDialog, NominaDialogs, HistorialDialog"]
    c3["components kanban: FilterBar"]
  end

  subgraph api["API modulos"]
    r1["route produccion.js"]
    r2["route escaneo.js"]
    r3["route tablero-produccion.js"]
    r4["route calidad.js"]
    r5["route recetas.js"]
    r6["route tiempos.js"]
    r7["route destajo.js incluye nomina"]
  end

  subgraph dom["API dominio"]
    d1["domain flujo.js"]
    d2["domain tablero-produccion.js"]
    d3["domain corte-produccion.js"]
    d4["domain unidades-elegibles.js"]
    d5["domain consumo-unidades.js"]
    d6["domain tiempos.js"]
    d7["domain destajo.js"]
    d8["domain inventarios.js estadoMaterialesSql"]
  end

  subgraph raiz["API raiz"]
    x1["refrescador-tablero.js"]
    x2["planificador.js"]
  end

  subgraph bd["Base de datos"]
    f1["db function publish_recipe_version"]
    f2["db function destajo_materializar trigger"]
    f3["db function guard_production_unit y guard_piecework_version"]
    f4["db function origen_sin_destajo"]
  end

  p1 --> r2
  p2 --> r1
  p2 --> r3
  p2 --> r4
  p2 --> r6
  p3 --> r3
  c1 --> r4
  c2 --> r7
  c3 --> r3
  p2 --> r7

  r1 --> d1
  r2 --> d1
  r4 --> d1
  r3 --> d2
  d2 --> d3
  d2 --> d4
  d2 --> d5
  r6 --> d6
  r7 --> d7
  r1 --> d8
  d5 --> d8
  r5 --> f1
  d1 --> f3
  d7 --> f4
  f2 --> d7
  d2 --> x1
  x1 --> d2
  x2 -. "tareas programadas" .-> r3
```

Aclaraciones:

- Desde el 2026-12-07 (migración 259) `dominio/espera-material.js` también pone en espera y libera UP con el motivo «Falta de material», a nombre del usuario «Sistema (planificador)»: retiene al incorporar o al llegar la reserva con faltantes y libera al entrar material (por `flujo.js`: `ponerEnEspera`, `liberarEspera`).
- `d1 flujo.js` es el único lugar que mueve una UP. Lo llaman `produccion.js` (avance, adelanto, regreso, inicio, espera), `escaneo.js` (inicio y avance por escaneo) y `calidad.js` (avance automático al liberar y retrabajo).
- `refrescador-tablero.js` reconstruye la preparación compartida del tablero después de un COMMIT con marca; si falla, los lectores producen como siempre.
- `planificador.js` es el planificador general de tareas; no se pudo confirmar qué tarea concreta toca Producción (ver sección 7).

## 4. Modelo de datos

Sin `laboratory_id` ni columnas de auditoría; las claves son compuestas `(laboratory_id, id)` en todas las tablas.

### 4.1 Rutas y estaciones

```mermaid
classDiagram
  class stations {
    +text code
    +text label
    +text kind operativa calidad entrega
    +boolean active
  }
  class production_lines {
    +text code
    +text label
  }
  class production_routes {
    +text code
    +boolean active
  }
  class route_versions {
    +int version
    +text status borrador publicada archivada
  }
  class route_nodes {
    +int ordinal
    +text node_code
    +text node_type
    +numeric estimated_minutes
  }
  class catalog_item_routing {
    +uuid catalog_item_id
  }
  class production_time_sets {
    +uuid catalog_item_id opcional
    +bigint revision
  }
  class production_step_times {
    +text node_code
    +numeric min_value
    +text min_unit
    +numeric max_value
    +text max_unit
    +boolean depends
    +text note
  }
  production_lines "1" --> "*" production_routes : agrupa
  production_routes "1" --> "*" route_versions : versiona
  route_versions "1" --> "*" route_nodes : contiene
  stations "1" --> "*" route_nodes : ubica
  production_routes "1" --> "*" catalog_item_routing : asigna a concepto
  production_routes "1" --> "*" production_time_sets : tiempos
  production_time_sets "1" --> "*" production_step_times : por paso
```

Reglas del esquema: una sola versión publicada por ruta; los nodos no cambian al salir de borrador; solo una estación de calidad activa y una de entrega activa; node_type puede ser obligatorio, opcional, condicional, paralelo o decision. Toda versión publicada tiene Calidad antes de Entrega (se valida al publicar).

### 4.2 Unidad de producción y sus históricos

```mermaid
classDiagram
  class production_units {
    +text code UP-n
    +int route_version
    +int node_ordinal
    +text status en_flujo lista entregada cancelada
    +text quality_status pendiente aprobada rechazada
    +timestamptz started_at
    +timestamptz entered_at
    +timestamptz on_hold_at
    +text hold_reason
    +timestamptz delivered_at
    +timestamptz cancelled_at
    +bigint revision
  }
  class production_unit_events {
    <<appendOnly>>
    +int seq
    +text type
    +int from_node
    +int to_node
    +text return_type
    +text cause
    +jsonb data
  }
  class order_deliveries {
    +timestamptz delivered_at
    +text received_by
    +text source tablero logistica
  }
  class order_delivery_units {
    +uuid unit_id
  }
  class station_devices {
    +text token_hash
    +timestamptz revoked_at
    +text revoke_reason
  }
  class staff_badge_pins {
    +text pin_hash scrypt
  }
  class production_scans {
    <<appendOnly>>
    +text source lector manual camara
    +text result inicio salida gafete rechazo duplicada
  }
  class stations {
    +text kind
  }
  production_units "1" --> "*" production_unit_events : historia
  production_units "*" --> "1" stations : esta en
  order_deliveries "1" --> "*" order_delivery_units : incluye
  production_units "1" --> "*" order_delivery_units : se entrega en
  stations "1" --> "*" station_devices : tablets
  production_units "1" --> "*" production_scans : escaneos
  station_devices "1" --> "*" production_scans : origen
  staff_badge_pins "1" --> "*" production_scans : gafete
```

Tipos de evento de la UP: creada, entrada, inicio, salida, regreso, calidad_aprobada, calidad_rechazada, retrabajo_iniciado, retrabajo_completado, lista, entregada, excepcion, cancelada, contenido_cambiado, espera_iniciada, espera_liberada. Tipos de regreso: retorno-operativo, retrabajo, correccion-ubicacion, movimiento-excepcional. Un regreso exige causa. La tabla `production_scans` es bitácora: no se confirmó en el código leído un trigger que la declare inmutable (sección 7), por eso el estereotipo es una inferencia.

### 4.3 Calidad

```mermaid
classDiagram
  class quality_checklists {
    +text name
    +int current_version
    +boolean active
  }
  class quality_checklist_versions {
    <<appendOnly>>
    +int version
    +jsonb items
  }
  class quality_inspections {
    <<appendOnly>>
    +int attempt
    +jsonb results
    +jsonb extra_items
    +text outcome aprobada rechazada
    +boolean materials_complete
    +text materials_justification
  }
  class nonconformities {
    +text code NC-AAAA-nnn
    +text status abierta en_revision cerrada
    +text severity menor mayor critica
    +text category_code
    +text resolution
    +timestamptz closed_at
    +timestamptz reopened_at
    +text reopen_reason
    +bigint revision
  }
  class reworks {
    +text code RT-AAAA-nnn
    +text origin
    +text status pendiente en_proceso completado
    +text reason
    +bigint revision
  }
  class production_units {
    +text quality_status
  }
  quality_checklists "1" --> "*" quality_checklist_versions : versiona
  quality_checklist_versions "1" --> "*" quality_inspections : usada en
  production_units "1" --> "*" quality_inspections : intentos
  quality_inspections "1" --> "0..1" nonconformities : rechazo abre
  production_units "1" --> "*" nonconformities : afecta
  nonconformities "1" --> "*" reworks : origina
  production_units "1" --> "*" reworks : rehace
```

Valores de `reworks.origin`: no-conformidad, inspeccion, solicitud-clinica, regreso-tablero. La cadena de reapertura de NC (`reopened_at`, `reopened_by`, `reopen_reason`) la usa `reabrirNoConformidad`; se vio en el UPDATE de calidad.js, no se leyó la migración 074 que la crea.

### 4.4 Recetas de material (frontera con Inventarios)

```mermaid
classDiagram
  class recipes {
    +bigint current_recipe_version
  }
  class recipe_versions {
    <<appendOnly>>
    +bigint recipe_version
    +text reason
  }
  class recipe_lines {
    +int line
    +numeric quantity
    +text unit
    +text route_node
    +numeric yield_pieces
  }
  class skus {
    +text code
    +text unit
  }
  class stock_reservations {
    +text status reservada faltante cancelada
  }
  class inventory_delivery_custody {
    +numeric assigned
  }
  recipes "1" --> "*" recipe_versions : versiones
  recipe_versions "1" --> "*" recipe_lines : lineas
  skus "1" --> "*" recipe_lines : material
  recipe_lines "*" ..> "*" stock_reservations : demanda genera
  stock_reservations "*" ..> "*" inventory_delivery_custody : surtido a custodia
```

La receta es por variante de concepto (`catalog_item_id` y su versión). `route_node` es informativo: el comentario de la migración 006 lo describe «hasta que exista ruta operativa»; no se confirmó si hoy algo lo usa para descontar por paso.

### 4.5 Destajo y nómina

```mermaid
classDiagram
  class piecework_participations {
    +text code PAR-nnnnn
    +int visit_number
    +timestamptz work_at
    +text origin tablero registro
    +bigint revision
  }
  class piecework_participation_versions {
    <<appendOnly>>
    +jsonb collaborators
    +text complexity simple media alta
    +text completeness completa parcial
    +numeric units
    +boolean voided
    +text source
    +text reason
  }
  class piecework_quarantine {
    +text reason
  }
  class payroll_periods {
    +text code NOM-nnnn
    +date starts_on
    +date ends_on
    +text status abierto en_revision aprobado pagado
  }
  class payroll_runs {
    <<appendOnly>>
    +int run
    +jsonb settings
    +int payable
    +int excluded
    +int incidents
    +numeric total
  }
  class payroll_run_items {
    +text outcome pagable excluida incidencia
    +numeric rate
    +numeric multiplier
  }
  class payroll_lines {
    +text role
    +numeric share_pct
    +numeric gross
    +numeric amount
    +text rounding
  }
  class payroll_adjustments {
    +numeric amount
    +text reason
  }
  class payroll_payments {
    +text code PN-nnnnn
    +text method transferencia efectivo
  }
  class payroll_settlements {
    +uuid participation_id
  }
  production_unit_events "1" --> "0..1" piecework_participations : salida con participacion
  piecework_participations "1" --> "*" piecework_participation_versions : versiones
  piecework_participations "1" --> "*" piecework_quarantine : en cuarentena
  payroll_periods "1" --> "*" payroll_runs : corridas
  payroll_runs "1" --> "*" payroll_run_items : evalua participaciones
  payroll_runs "1" --> "*" payroll_lines : pagable por persona
  payroll_periods "1" --> "*" payroll_adjustments : ajustes
  payroll_periods "1" --> "*" payroll_payments : pagos
  payroll_periods "1" --> "*" payroll_settlements : liquida
  piecework_participations "1" --> "0..1" payroll_settlements : se liquida una vez
```

Notas: el trigger `destajo_materializar` crea la participación al insertar un evento con `data->'participacion'`. Una participación en un periodo aprobado o pagado ya no admite versión nueva (error `PARTICIPACION_LIQUIDADA`). El pago es único por periodo y persona. No se vio la definición exacta de `payroll_settlements` y `piecework_quarantine`: las columnas son las del uso en código (sección 7).

## 5. Estados

### 5.1 Unidad de producción

El estado de la UP es `status` más `quality_status` y la bandera de espera; se modelan separados.

```mermaid
stateDiagram-v2
  state "en flujo" as en_flujo
  state "lista" as lista
  state "entregada" as entregada
  state "cancelada" as cancelada
  [*] --> en_flujo : incorporarTrabajos
  en_flujo --> en_flujo : avanzarUnidad, moverUnidad, regresarUnidad
  en_flujo --> lista : avanzarUnidad con calidad aprobada hacia Entrega
  lista --> en_flujo : regresarUnidad
  lista --> entregada : entregarOrden
  en_flujo --> cancelada : cancelarUnidadesDeOrden
  lista --> cancelada : cancelarUnidadesDeOrden
  entregada --> [*]
  cancelada --> [*]
```

### 5.2 Espera de la UP

```mermaid
stateDiagram-v2
  state "en marcha" as en_marcha
  state "en espera" as en_espera
  [*] --> en_marcha
  en_marcha --> en_espera : ponerUnidadEnEspera
  en_espera --> en_marcha : liberarEsperaUnidad
```

La espera no mueve la UP ni cambia su inspección; una UP en espera no avanza, no se escanea ni se entrega.

### 5.3 Estado de calidad de la UP

```mermaid
stateDiagram-v2
  state "pendiente" as pendiente
  state "aprobada" as aprobada
  state "rechazada" as rechazada
  [*] --> pendiente : entra a Calidad
  pendiente --> aprobada : inspeccionarUnidad aprobada
  pendiente --> rechazada : inspeccionarUnidad rechazada
  aprobada --> pendiente : regresarUnidad
  rechazada --> pendiente : regresarUnidad
```

Entrar a Calidad o regresar a un nodo anterior reinicia la inspección (`colocar` fija `pendiente`). Salir de Calidad exige `aprobada`.

### 5.4 No conformidad

```mermaid
stateDiagram-v2
  state "abierta" as abierta
  state "en revisión" as en_revision
  state "cerrada" as cerrada
  [*] --> abierta : registrarNoConformidad o inspeccionarUnidad rechazada
  abierta --> en_revision : cambiarEstadoNoConformidad
  en_revision --> abierta : cambiarEstadoNoConformidad
  abierta --> cerrada : cambiarEstadoNoConformidad con resolucion
  en_revision --> cerrada : cambiarEstadoNoConformidad con resolucion
  cerrada --> abierta : reabrirNoConformidad
```

El trigger de la migración 023 trata `cerrada` como terminal; `reabrirNoConformidad` la vuelve a `abierta` con una columna de reapertura. Cómo la base permite esa transición no se confirmó (la migración 074 no se leyó).

### 5.5 Retrabajo

```mermaid
stateDiagram-v2
  state "pendiente" as pendiente
  state "en proceso" as en_proceso
  state "completado" as completado
  [*] --> pendiente : crearRetrabajo
  [*] --> en_proceso : regresarUnidad tipo retrabajo
  pendiente --> en_proceso : cambiarEstadoRetrabajo
  pendiente --> completado : cambiarEstadoRetrabajo
  en_proceso --> completado : cambiarEstadoRetrabajo o salida del nodo
  completado --> [*]
```

Un retrabajo en proceso en la estación actual se completa solo cuando la UP sale de ese nodo (`completarRetrabajosAbiertos`).

### 5.6 Versión de ruta

```mermaid
stateDiagram-v2
  state "borrador" as borrador
  state "publicada" as publicada
  state "archivada" as archivada
  [*] --> borrador : guardarVersionRuta
  borrador --> publicada : publicarVersionRuta
  publicada --> archivada : publicarVersionRuta de otra version
```

La transición a archivada se infiere de «una sola publicada por ruta»; el comando exacto que archiva no se verificó.

### 5.7 Periodo de nómina

```mermaid
stateDiagram-v2
  state "abierto" as abierto
  state "en revisión" as en_revision
  state "aprobado" as aprobado
  state "pagado" as pagado
  [*] --> abierto : abrirPeriodoNomina
  abierto --> abierto : calcularPeriodoNomina, registrarAjusteNomina
  abierto --> en_revision : enviarPeriodoRevision
  en_revision --> abierto : reabrirPeriodoNomina
  en_revision --> aprobado : aprobarPeriodoNomina
  aprobado --> pagado : registrarPagoNomina
  abierto --> [*] : cancelarPeriodoNomina autorizado por otra persona
```

La cancelación deja el periodo en pausa hasta que otra persona la autorice, la rechace o se retire (`autorizarCancelacionNomina`, `rechazarCancelacionNomina`, `retirarCancelacionNomina`). `reversarPagoNomina` reversa un pago; su efecto sobre el estado del periodo no se confirmó.

## 6. Secuencias

### 6.1 Avance de una unidad por escaneo en estación

```mermaid
sequenceDiagram
  actor T as Tecnico
  participant P as EstacionPage
  participant E as escaneo.js
  participant F as flujo.js
  participant B as Base de datos

  T->>P: escanea gafete
  P->>E: POST /produccion/escaneo con cookie de dispositivo
  E->>B: busca dispositivo por hash del token
  alt dispositivo no registrado
    E-->>P: 409 DISPOSITIVO_NO_REGISTRADO
  end
  E->>B: busca staff por employee_code y registra scan gafete
  E-->>P: resultado gafete
  T->>P: escanea UP-n
  P->>E: POST /produccion/escaneo
  E->>B: carga la unidad y valida estacion, espera, materiales y calidad
  alt condicion de rechazo
    E->>B: registra scan con result rechazo
    E-->>P: 200 con result rechazo y motivo
  else UP sin started_at
    E->>F: iniciarUnidad
    F->>B: UPDATE started_at y evento inicio
    E-->>P: result inicio
  else UP ya iniciada
    E->>F: avanzarUnidad con savepoint escaneo_movimiento
    F->>B: completa retrabajos, evento salida, colocar en el siguiente nodo
    F->>B: evento entrada y evento de orden up_avanzo
    E-->>P: result salida
  end
```

Rechazos que el código convierte en resultado y no en error HTTP: sin gafete previo, doble lectura en menos de 1000 ms (duplicada), UNIDAD_ENTREGADA, UNIDAD_CANCELADA, UNIDAD_EN_ESPERA, estación distinta, materiales incompletos, calidad rechazada, FIN_DE_RUTA y CALIDAD_PENDIENTE. Con origen manual el gafete exige PIN. Este camino del escaneo no lleva participación de destajo; la participación va en el avance por `POST /produccion/unidades/:id/avance` con el cuerpo `participacion` (exige además `destajo.registrar`). No se confirmó si el escaneo la registra por otra vía.

### 6.2 Liberación o rechazo en calidad

```mermaid
sequenceDiagram
  actor I as Inspector
  participant W as Inspeccion.jsx
  participant C as calidad.js
  participant F as flujo.js
  participant B as Base de datos
  participant N as Notificaciones

  I->>W: llena checklist y decide
  W->>C: POST /calidad/unidades/:id/inspeccion
  C->>B: bloquea la UP y valida revision
  C->>B: valida que este en Calidad y quality_status pendiente
  C->>B: lee checklist vigente y criterios obligatorios
  C->>B: calcula materiales completos con demanda pendiente
  alt aprobada con materiales incompletos
    C-->>W: 409 MATERIALES_INCOMPLETOS si la politica es bloquear
    C-->>W: 422 JUSTIFICACION_REQUERIDA si no hay justificacion
  end
  C->>B: INSERT quality_inspections con attempt siguiente
  alt rechazada
    C->>B: INSERT nonconformities y quality_status rechazada
    C->>B: evento calidad_rechazada
    C->>N: notifica rechazo a calidad.leer
  else aprobada
    C->>B: quality_status aprobada y evento calidad_aprobada
    opt avance_automatico_al_liberar activo
      C->>F: avanzarUnidad hacia Entrega
      F->>B: evento salida, la UP queda lista
    end
  end
  C-->>W: operation_id, attempt, outcome, nc_code, station, status
```

Después de un rechazo, la UP vuelve atrás con `regresarUnidad` (tipo `retrabajo` abre el retrabajo `en_proceso` y vuelve a exigir inspección). Un `AVISO_SIN_MOTIVO` durante el avance automático no deshace la aprobación: el pase a Entrega lo confirma una persona desde Producción.

### 6.3 Cálculo y cierre de destajo

```mermaid
sequenceDiagram
  actor N as Preparador
  actor A as Aprobador
  actor G as Pagador
  participant R as destajo.js rutas
  participant D as dominio destajo.js
  participant B as Base de datos

  N->>R: POST /nomina/periodos
  R->>B: INSERT payroll_periods abierto, sin traslape
  N->>R: POST /nomina/periodos/:id/calculo
  R->>D: calcularPeriodo
  D->>B: lee configuracion de tarifas, reglas, ajustes y estacion
  alt falta un ambito de configuracion
    D-->>R: 409 CONFIGURACION_PENDIENTE
  end
  D->>B: elegibles hasta ends_on y no liquidadas
  D->>D: evaluar cada participacion segun la configuracion vigente a su fecha
  D->>B: INSERT payroll_runs, payroll_run_items, payroll_lines
  N->>R: POST /nomina/periodos/:id/ajustes
  R->>B: INSERT payroll_adjustments
  N->>R: POST /nomina/periodos/:id/revision
  R->>B: periodo en_revision y notifica a nomina.aprobar
  A->>R: POST /nomina/periodos/:id/aprobacion
  R->>B: periodo aprobado y payroll_settlements por participacion
  G->>R: POST /nomina/periodos/:id/pagos
  R->>B: INSERT payroll_payments y periodo pagado
```

Una participación sin configuración vigente o sin tarifa es **incidencia**, no se calcula con cero. Cada corrida (`run`) guarda las cifras con las que se calculó. Las reglas de cuatro ojos (quien calcula no aprueba; ajustes, aprobación, pago y reverso por personas distintas) se aplican según la política de nómina del laboratorio; con una regla apagada, la operación deja la excepción en la auditoría. En el diagrama se omiten por claridad.

## 7. Decisiones y pendientes

Decisiones visibles en el código (con su origen en comentarios y migraciones):

- D27 / R-192: al cancelar una orden en producción, sus UP en flujo o listas pasan a `cancelada` (migración 052). Una orden terminada no se cancela. El destajo de los pasos ya hechos no cambia.
- Todo regreso exige tipo y causa y vuelve a exigir inspección; nunca se sale de Calidad sin un intento aprobado; adelantar exige supervisión y no omite Calidad.
- Completar el nodo de Entrega no entrega: la entrega es un registro explícito (`entregarUnidades`) que además cancela lo pendiente de las reservas del trabajo y deja el sobrante de custodia a la vista de Almacén.
- AUD-08: las visitas que nacen de un adelanto o de una corrección de ubicación no generan destajo. R19: la corrección de ubicación repite sin trabajo cada nodo del tramo.
- Las cifras de destajo (tarifas, multiplicadores, porcentajes, redondeo) salen de configuración versionada, vigente a la fecha del trabajo; el código no trae constantes.
- AUD-16: el importe a pagar va en centavos.
- Material del dentista: una UP con material de envío no se entrega desde el tablero (ver Logística).

Pendiente o configuración (sin valor de fábrica; no inventado aquí):

- Valores de tarifas, complejidades, multiplicadores, redondeo y reglas por especialidad o estación: los define el laboratorio (ámbitos `destajo.tarifas`, `destajo.reglas_especialidad`, `destajo.ajustes`, `destajo.reglas_estacion`).
- Política de calidad `calidad.no_conformidades`: `materiales_incompletos` (bloquear o justificar) y `exigir_causa`; categorías de NC.
- Configuración del tablero `produccion.tablero`: `avance_automatico_al_liberar` y `permitir_devolucion`.
- Catálogo de checklists, rutas, nodos y tiempos por paso: los carga el laboratorio.
- DEC-3 (abierta, según comentario en flujo.js): si una repetición provocada por un retorno operativo o un retrabajo se paga. Hoy se paga.
- Asignación de permisos a roles (qué rol recibe `produccion.supervisar`, `calidad.gestionar`, etc.): vive en el catálogo de roles, no se cubre aquí.

## 8. Fuentes

Migraciones (`production-board-v2/apps/api/migrations`): 006_recipes_inventory, 022_flujo, 023_calidad, 025_destajo, 052 (cancelación de UP), 187_tiempos_produccion, 192_escaneo_estaciones, 194 (espera), 200 (entregada exige calidad aprobada).

API `apps/api/src/modulos`: produccion.js, escaneo.js, tablero-produccion.js, calidad.js, recetas.js, tiempos.js, destajo.js.

API `apps/api/src/dominio`: flujo.js, tablero-produccion.js, corte-produccion.js, unidades-elegibles.js, consumo-unidades.js, tiempos.js, destajo.js, inventarios.js (solo `estadoMaterialesSql`).

API raíz: refrescador-tablero.js, planificador.js.

Frontend `apps/web/src`: pages/EstacionPage.jsx, components/produccion (Inspeccion, NoConformidades, Retrabajos, RutasProduccion, Trazabilidad, ProduccionPage), components/destajo, components/kanban/FilterBar.jsx.

**No confirmado** (no leído o no concluyente): ver el cierre del informe de entrega. Las migraciones 026, 047, 051, 062, 065, 066, 074, 084, 087, 090, 100, 101, 162 y 163 no se leyeron completas; las afirmaciones que dependen de ellas están marcadas arriba como inferencia.
