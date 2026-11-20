# 01 · Captura de orden — diseño UML

Estado del código: origin/dev 65353c0 (2026-10-25)

## 1. Propósito y alcance

Captura de orden registra el pedido de trabajo de un dentista o de un usuario del laboratorio: cabecera (paciente, dentista, fecha pedida), trabajos con odontograma, archivos, cotización, revisión del laboratorio e incorporación a producción. Cubre también presupuestos, solicitudes de cambio y cancelación, aprobación clínica, mensajes, pruebas, casos agrupados, repeticiones y exportación a Exocad.

Fuera de alcance: producción y calidad, logística, finanzas (solo se documenta el punto donde nace el cargo) e inventarios (solo la demanda que se emite al aceptar).

Reglas transversales verificadas en el código:
- Comandos: `commandRoute` (siempre POST, con `Idempotency-Key`). Lecturas: `readRoute` (GET).
- Revisión optimista: error 409 `REVISION_CAMBIO`.
- La autoridad sobre la orden se comprueba antes que cualquier 409 de estado (CA-012, decisión 36).
- Las órdenes nuevas llevan `orders.capture_schema = 'captura-v1'`; el resto es legado.
- No hay una columna de estado único: el estado de la orden y del trabajo se deriva en `shared/captura-estados.mjs` y `dominio/captura-estados.js`.

## 2. Casos de uso

```mermaid
flowchart LR
  D([Dentista del portal])
  A([Administrador de clínica])
  L([Personal del laboratorio])
  F([Finanzas])
  T([Técnico])

  subgraph Alta
    U1(Crear y editar borrador)
    U2(Enviar pedido)
    U3(Subir archivos y enlaces de escaneo)
    U4(Cotizar y aceptar costo)
  end
  subgraph Clínica
    U5(Solicitar aprobación clínica)
    U6(Resolver aprobación clínica)
  end
  subgraph Laboratorio
    U7(Aceptar o devolver pedido)
    U8(Incorporar a producción)
    U9(Aceptar y pasar a producción)
    U10(Publicar y convertir presupuesto)
    U11(Resolver solicitud de cambio)
    U12(Cancelar orden antes de producción)
    U13(Exportar a Exocad)
  end
  subgraph Seguimiento
    U14(Solicitar cambio o cancelación)
    U15(Mensajes y pruebas)
    U16(Agrupar en caso y repetir)
  end

  D --> U1
  D --> U2
  D --> U3
  D --> U4
  D --> U14
  D --> U15
  A --> U6
  A --> U14
  L --> U1
  L --> U7
  L --> U8
  L --> U9
  L --> U10
  L --> U11
  L --> U12
  L --> U13
  L --> U15
  L --> U16
  F --> U10
  T --> U13
  U2 -.-> U5
```

Permisos de rol vistos: `ordenes.crear`, `ordenes.revisar` (aceptar, devolver, incorporar), `ordenes.economia` o `finanzas.leer` (publicar presupuesto), `ordenes.cancelar` y `ordenes.administrar` (cancelación y sus compensaciones), `ordenes.exportar` (Exocad), `catalogo.gestionar` (equivalencias Exocad). Permisos de contexto del portal: `orders.create`, `orders.read`, `orders.economy.read`. El reparto de permisos por rol no se confirmó (ver §7).

## 3. Componentes

```mermaid
flowchart TB
  subgraph Portal["Páginas"]
    P1["page CapturaOrdenPage"]
  end
  subgraph Alta["Alta y edición"]
    R1["route captura-ordenes.js"]
    R2["route captura-edicion"]
    D1["domain captura-ciclo.js"]
  end
  subgraph Trabajos["Trabajos y odontograma"]
    R3["route captura-trabajos"]
    D2["domain captura-trabajos"]
  end
  subgraph Comercial["Comercial y precios"]
    R4["route captura-comercial / precios"]
    D3["domain captura-precios"]
  end
  subgraph Cot["Cotización y presupuesto"]
    R5["route captura-cotizaciones.js"]
    R6["route captura-presupuestos.js"]
    D4["domain captura-presupuesto-ciclo.js"]
  end
  subgraph Rev["Revisión y aprobación"]
    R7["route captura-revision.js"]
    R8["route captura-incorporacion.js"]
    D5["domain captura-revision.js"]
    D6["domain captura-incorporacion.js"]
  end
  subgraph Cam["Cambios y cancelación"]
    R10["route captura-solicitudes-cambio.js"]
    R11["route captura-cancelacion.js"]
    D7["domain captura-solicitudes-cambio.js"]
    D8["domain captura-cancelacion.js"]
  end
  subgraph Arch["Archivos, Exocad e impresión"]
    R12["route captura-archivos"]
    R13["route captura-exocad"]
    R14["route hoja de producción y salidas"]
  end
  subgraph Msj["Mensajes y avisos"]
    R15["route captura-mensajes"]
    R16["route captura-pruebas"]
  end
  subgraph Ext["Otros módulos"]
    X1["domain ordenes.js crearCargoDeOrden"]
    X2["db function captura_compromiso_aceptado"]
    X3["domain captura-estados.js"]
  end

  P1 --> R1
  R1 --> D1
  R1 --> R3
  R5 --> D3
  R6 --> D4
  R7 --> D5
  R8 --> D6
  D6 --> X1
  D5 --> X2
  R10 --> D7
  D7 --> D8
  R11 --> D8
  R1 --> X3
  R12 --> R13
```

Inventario: 45 archivos `modulos/captura-*.js` en el árbol actual, más los `dominio/captura-*.js` y `shared/captura-*.mjs`. Los nombres de los subpaquetes sin extensión son agrupaciones funcionales; no confirmé el nombre exacto de cada archivo.

## 4. Modelo de datos

### 4.1 Orden y trabajos

```mermaid
classDiagram
  class orders {
    +id
    +customer_id
    +revision
    +header_revision
    +capture_schema
    +duplicate_source_id
    +captured_by
    +submitted_by
    +submitted_context_id
  }
  class order_header_versions {
    +header_revision
    +patient_reference
    +requesting_dentist_id
    +customer_branch_id
    +origin_channel
    +requested_due_date
    +dentition
    +instructions
  }
  class works {
    +id
    +position
    +work_revision
    +retired_at
    +retire_reason
  }
  class work_versions {
    +work_revision
    +catalog_item_id
    +catalog_item_version
    +quantity
    +unit
    +details
    +requested_due_date
    +urgent
  }
  class order_admin {
    +folio
    +priority
    +site_id
    +committed_due_date
    +review_status
    +incorporation_status
    +approved_at
    +published_at
    +quote_valid_until
    +discarded_at
    +cancelled_at
    +cancel_reason
  }
  class order_contexts {
    +id
    +kind
  }
  class order_state_changes {
    +kind
    +from_state
    +to_state
    +side
    +change_request_id
  }
  class order_events {
    +type
  }
  orders "1" --> "1" order_admin : estado administrativo
  orders "1" --> "*" order_header_versions : cabecera versionada
  orders "1" --> "*" works : trabajos
  works "1" --> "*" work_versions : versiones
  orders "*" --> "1" order_contexts : enviada desde
  orders "1" --> "*" order_state_changes : historial
  orders "1" --> "*" order_events : eventos
```

`order_admin.review_status` solo admite `borrador | en_revision | requiere_correccion | revisada_conforme`; `incorporation_status` solo `pendiente | parcial | incorporada`; `priority` solo `normal | alta`. `order_contexts.kind`: lab_staff, lab_admin, technician, independent_dentist, clinic_admin, clinic_staff, clinic_dentist.

### 4.2 Cotización, presupuesto y revisión

```mermaid
classDiagram
  class order_admin {
    +current_quote_revision
    +frozen_quote_revision
    +frozen_at
    +published_at
    +quote_valid_until
    +price_list_id
    +discount_pct
    +amount
  }
  class order_quotes {
    +quote_revision
    +kind
    +base_order_revision
    +total
    +missing_count
    +accepted_by
    +accepted_at
    +reason
  }
  class order_quote_works {
    +work_revision
    +subtotal
    +urgency_pct
    +urgency_amount
    +total
  }
  class order_price_lines {
    +line_no
    +display_name
    +price_key
    +price_status
  }
  class order_reviews {
    +outcome
  }
  class order_review_works {
    +flagged_in_return
    +return_note
  }
  class charges {
    +kind
    +due_date
  }
  class capture_commercial_state {
    +estado comercial
  }
  class capture_urgency_changes {
    +cambios de urgencia
  }
  order_admin "1" --> "*" order_quotes : cotizaciones
  order_quotes "1" --> "*" order_quote_works : por trabajo
  order_quote_works "1" --> "*" order_price_lines : líneas
  order_admin "1" --> "*" order_reviews : revisiones
  order_reviews "1" --> "*" order_review_works : trabajos
  order_admin "1" --> "0..1" charges : cargo kind orden
  order_admin "1" --> "1" capture_commercial_state : comercial
  capture_commercial_state "1" --> "*" capture_urgency_changes : urgencia
```

`order_quotes.kind`: `guardada | recotizacion | aceptada_portal | legado`. `order_review.outcome` conocidos: `conforme` y `requiere_correccion`. `order_price_lines.price_status` incluye `sin_precio`. Las vistas previas del portal viven en `capture_new_order_quote_previews/acceptances`, `capture_edit_order_quote_previews/acceptances` y `capture_quote_previews`.

### 4.3 Solicitudes de cambio y aprobación clínica

```mermaid
classDiagram
  class order_change_requests {
    +id
    +request_kind
    +base_order_revision
    +requested_changes
    +reason
    +attachment_ids
    +status
    +decision_reason
    +applied_order_revision
    +requested_by
    +decided_by
    +revision
  }
  class order_change_request_events {
    +revision
  }
  class order_clinic_approval_requests {
    +id
    +order_revision
    +header_revision
    +policy_revision
    +requested_by
  }
  class order_clinic_approval_request_works {
    +work_id
  }
  class order_clinic_approvals {
    +result
    +reason
  }
  class orders {
    +revision
  }
  orders "1" --> "*" order_change_requests : solicitudes
  order_change_requests "1" --> "*" order_change_request_events : historia
  orders "1" --> "*" order_clinic_approval_requests : peticiones
  order_clinic_approval_requests "1" --> "*" order_clinic_approval_request_works : trabajos
  order_clinic_approval_requests "1" --> "0..1" order_clinic_approvals : resolución
```

`order_change_request_events` es `<<appendOnly>>` (PK `request_id + revision`). Las tres tablas `order_clinic_*` son inmutables (`immutable_record`). `order_clinic_approvals.result` es `aprobada | rechazada`; `rechazada` exige `reason` de 1 a 500; `request_id` es único. Una orden espera aprobación clínica cuando existe una petición sin fila en `order_clinic_approvals` (estado derivado).

### 4.4 Archivos, escaneos y exportación

```mermaid
classDiagram
  class attachments {
    +id
    +visibility
    +uploader_side
    +context_id
  }
  class attachment_visibility_changes {
    +seq
    +previous_visibility
    +visibility
    +reason
  }
  class attachment_withdrawals {
    +seq
    +kind
    +reason
  }
  class order_scan_links {
    +url
    +replaces_link_id
    +withdrawn_at
  }
  class capture_preparations {
    +id
  }
  class capture_prepared_files {
    +id
  }
  class capture_prepared_links {
    +id
  }
  class order_exports {
    +order_revision
    +header_revision
    +sha256
    +config_revision
    +pending_verification
  }
  class order_export_works {
    +work_id
    +work_revision
  }
  class catalog_exocad_versions {
    +item_id
    +item_version
    +revision
    +payload
  }
  attachments "1" --> "*" attachment_visibility_changes : cambios
  attachments "1" --> "*" attachment_withdrawals : retiros
  capture_preparations "1" --> "*" capture_prepared_files : archivos
  capture_preparations "1" --> "*" capture_prepared_links : enlaces
  order_exports "1" --> "1" attachments : archivo generado
  order_exports "1" --> "*" order_export_works : trabajos
  order_export_works "*" --> "1" catalog_exocad_versions : equivalencia
```

`attachments.visibility`: `comercial | interna | compartida` (`operacional` se fusionó en `interna` en la migración 229; el historial de reclasificación la conserva como clase anterior); `uploader_side`: `clinica | laboratorio`. `attachment_withdrawals.kind`: `retiro | restauracion`. El historial de visibilidad y retiro lleva `seq` y motivo de 1 a 500. `order_exports` y `catalog_exocad_versions` son inmutables. La relación de `order_export_works` con la equivalencia es conceptual (por catálogo); no hay clave foránea directa.

### 4.5 Casos, repetición, mensajes y pruebas

```mermaid
classDiagram
  class order_groups {
    +group_number
    +customer_id
    +patient_match_key
  }
  class order_group_members {
    +seq
    +action
    +removed_reason
  }
  class order_repetitions {
    +original_order_id
    +reason_code
    +charge_treatment
    +discount_pct
    +nonconformity_id
    +rework_id
  }
  class order_repetition_works {
    +work_id
  }
  class order_archive_events {
    +seq
    +action
  }
  class order_messages {
    +seq
    +side
    +work_id
    +body
  }
  class order_message_reads {
    +lectura
  }
  class order_proofs {
    +kind
    +work_id
    +plan_order
  }
  class order_proof_events {
    +kind
    +attempt
    +channel_kind
  }
  class orders {
    +id
  }
  order_groups "1" --> "*" order_group_members : miembros
  orders "1" --> "*" order_group_members : pertenece
  orders "1" --> "*" order_repetitions : repetición
  order_repetitions "1" --> "*" order_repetition_works : trabajos
  orders "1" --> "*" order_archive_events : archivo por usuario
  orders "1" --> "*" order_messages : mensajes
  order_messages "1" --> "*" order_message_reads : lecturas
  orders "1" --> "*" order_proofs : pruebas
  order_proofs "1" --> "*" order_proof_events : eventos
```

`<<appendOnly>>`: `order_group_members` (`action`: `agregar | quitar`; `quitar` exige motivo), `order_archive_events` (`archivar | restaurar`), `order_proof_events` (`kind`: `enviada | de_regreso | aprobada | requiere_ajuste | cancelada | cerrada_por_cancelacion`). `order_repetitions.charge_treatment`: `cobro_completo | sin_cargo | descuento`. `order_messages.side`: `clinica | laboratorio`.

## 5. Estados

Los estados no se guardan: se derivan de columnas (`shared/captura-estados.mjs`).

### 5.1 Orden en captura (derivado)

```mermaid
stateDiagram-v2
  [*] --> borrador
  borrador --> presupuesto : publicar con vigencia
  borrador --> en_revision : enviar
  presupuesto --> en_revision : convertir
  presupuesto --> borrador : vigencia vencida (TRANSICION_INVALIDA al convertir)
  borrador --> descartado : descartar
  descartado --> borrador : restaurar
  en_revision --> aceptada : aceptación
  en_revision --> devuelta : devolución
  devuelta --> en_revision : corrección y nuevo envío
  aceptada --> en_produccion : incorporación
  en_revision --> en_produccion : aceptar y pasar a producción
  en_produccion --> terminada : todas las unidades listas o entregadas
  terminada --> entregada : entrega
  presupuesto --> cancelada : cancelación
  devuelta --> cancelada : cancelación
  en_revision --> cancelada : cancelación
  aceptada --> cancelada : cancelación
  en_produccion --> cancelada : cancelación
  state previo <<choice>>
  cancelada --> previo : descancelación
  previo --> presupuesto : si era presupuesto
  previo --> devuelta : si estaba devuelta
  previo --> en_revision : si estaba en revisión
  previo --> aceptada : si estaba aceptada
  terminada --> [*]
  entregada --> [*]
```

Notas:
- Condiciones: `cancelada` = `order_admin.cancelled_at`; `presupuesto` = borrador con `published_at`; `devuelta` = `review_status='requiere_correccion'`; `aceptada` = `approved_at` sin unidades; `terminada` = todas las unidades en lista o entregada.
- Los arcos «descartado» salen de las acciones `descartar`/`restaurar`. La descancelación devuelve la orden al `from_state` de su última `order_state_changes` de tipo `cancelacion` (sin esa historia: 409 `HISTORIA_CANCELACION_REQUERIDA`), restituye el importe de la cotización vigente y no revierte pagos, cargo ni nota de crédito (D28; `dominio/captura-cancelacion.js`). La interfaz la ofrece solo si la orden no está en producción ni tiene cargo (`ADAPTADOR_CANCELACION_PENDIENTE`, `modulos/captura-estado-ui.js`); por eso el diagrama no la devuelve a `en_produccion`.
- Un borrador sin publicar no se cancela: se descarta (`TRANSICION_INVALIDA`). Desde el portal, el dentista solo cancela lo que está en revisión o devuelto; presupuesto, aceptada y en producción los cancela el laboratorio (`shared/captura-cancelacion.mjs`).
- Una orden terminada no se cancela (D28; SPEC: «Una orden terminada NO se cancela»; `order_terminations`). Por eso no hay flecha desde `terminada`.
- Mientras exista una petición de aprobación clínica sin resolver, el trabajo no tiene estado derivado (`null`).

### 5.2 Trabajo (derivado)

```mermaid
stateDiagram-v2
  [*] --> por_aceptar
  por_aceptar --> aceptado : aceptación
  por_aceptar --> requiere_correccion : devolución
  requiere_correccion --> por_aceptar : corrección
  aceptado --> en_produccion : incorporación
  en_produccion --> terminado
  terminado --> entregado
  por_aceptar --> retirado : retiro
  retirado --> por_aceptar : restauración
  por_aceptar --> cancelado
  aceptado --> cancelado
  entregado --> [*]
```

### 5.3 Presupuesto y cotización

```mermaid
stateDiagram-v2
  [*] --> guardada
  guardada --> recotizada : recotización
  guardada --> aceptada_portal : el dentista acepta el costo
  recotizada --> aceptada_portal : el dentista acepta el costo
  guardada --> publicada : publicar presupuesto
  recotizada --> publicada : publicar presupuesto
  publicada --> convertida : convertir con confirmación
  publicada --> vencida : pasa quote_valid_until
  guardada --> congelada : incorporación
  aceptada_portal --> congelada : incorporación
  convertida --> congelada : incorporación
  congelada --> [*]
```

Notas: los cuatro primeros nombres corresponden a `order_quotes.kind` (`guardada`, `recotizacion`, `aceptada_portal`, `legado`); `publicada`, `vencida`, `convertida` y `congelada` se derivan de `published_at`, `quote_valid_until` y `frozen_at`. La conversión pide canal `telefono` o `presencial` y «quién confirmó» (hasta 500) si la hace el laboratorio (`CONFIRMACION_REQUERIDA` 422). `COTIZACION_DESACTUALIZADA` (R-113, V-252) bloquea incorporar con una cotización vieja. La vigencia del presupuesto es configuración: sin valor de fábrica (pendiente).

### 5.4 Solicitud de cambio

```mermaid
stateDiagram-v2
  [*] --> abierta : solicitar (cambio o cancelacion)
  abierta --> aplicada : resolver aplicada
  abierta --> rechazada : resolver rechazada
  abierta --> retirada : retirar
  aplicada --> [*]
  rechazada --> [*]
  retirada --> [*]
```

Una solicitud abierta bloquea la aceptación (R-171) y la incorporación (`exigirSinSolicitudesCambioCaptura`). Una cancelación aplicada bloquea los envíos pendientes.

### 5.5 Cancelación

```mermaid
stateDiagram-v2
  [*] --> vigente
  vigente --> cancelada : cancelacion
  cancelada --> vigente : descancelacion
  vigente --> vigente : reabrir-revision
  vigente --> vigente : anular-devolucion
  vigente --> terminada_sin_cancelar : orden terminada
  terminada_sin_cancelar --> [*]
```

Si la orden ya tiene cargo `kind='orden'`, cancelar lo compensa con `charge_credits` y `payment_applications` (D28) y notifica a finanzas si hay unidades.

## 6. Secuencias

### 6.1 Alta desde el portal hasta la aceptación

```mermaid
sequenceDiagram
  actor D as Dentista
  participant API as captura-ordenes.js
  participant Cot as cotización
  participant Rev as captura-revision.js
  participant BD as PostgreSQL
  actor L as Laboratorio

  D->>API: POST /api/v1/captura/ordenes
  API->>BD: orders, order_header_versions, works, work_versions
  API-->>D: 201 borrador
  D->>Cot: POST /api/v1/captura/ordenes/cotizacion-previa
  Cot-->>D: precio
  D->>API: POST /api/v1/captura/ordenes/:id/enviar
  API->>BD: duplicados, order_state_changes, captura_enviar
  Note over API,BD: con aprobación clínica pendiente se omite la comparación de duplicados
  API-->>D: pedido enviado
  L->>Rev: POST /api/v1/captura/ordenes/:id/aceptacion
  Rev->>BD: order_reviews conforme
  Rev->>BD: captura_compromiso_aceptado
  Rev->>BD: order_admin revisada_conforme
  Rev->>BD: business_events orden_enviada
  Rev-->>L: pedido_aceptado
```

Errores principales de la aceptación: `NO_AUTORIZADO` 403, `TRANSICION_INVALIDA`, `REVISION_CAMBIO`, `ACEPTACION_INCOMPLETA`, `ORDEN_CERRADA`, `YA_APROBADA`, `SEDE_INVALIDA`.

### 6.2 Revisión, aprobación y nacimiento del cargo

```mermaid
sequenceDiagram
  actor L as Laboratorio
  participant Inc as captura-incorporacion.js
  participant Dom as dominio incorporación
  participant Ord as ordenes.js
  participant BD as PostgreSQL

  L->>Inc: POST /api/v1/captura/ordenes/:id/incorporacion
  Inc->>Dom: incorporarOrdenCaptura
  Dom->>BD: verifica solicitudes de cambio abiertas
  Dom->>BD: verifica ruta asignada (RUTA_NO_ASIGNADA)
  alt sin frozen_at
    Dom->>BD: congelarCotizacionCaptura
    Dom->>BD: rechaza si ya hay cargo (CARGO_PREVIO_INCOMPATIBLE)
  end
  opt total de la cotización mayor que cero
    Dom->>Ord: crearCargoDeOrden
    Ord->>BD: INSERT charges kind orden
    Ord->>BD: anticipos en payment_applications
  end
  Dom->>BD: incorporarTrabajos crea production_units
  Dom->>BD: orders.revision + 1, incorporation_status
  Dom-->>L: orden_en_produccion
```

El cargo nace en la incorporación con la cotización congelada. «Aceptar y pasar a producción» (T11) compone aceptación e incorporación en una sola transacción y exige `work_ids` explícito (decisión 5). La devolución (`POST .../devolucion`) escribe `order_reviews` con `requiere_correccion` y marca los trabajos con `flagged_in_return`.

### 6.3 Solicitud de cambio o cancelación

```mermaid
sequenceDiagram
  actor D as Dentista o clínica
  participant S as captura-solicitudes-cambio.js
  participant BD as PostgreSQL
  actor L as Laboratorio
  participant C as captura-cancelacion

  D->>S: POST /api/v1/captura/ordenes/:id/solicitudes-cambio
  S->>BD: order_change_requests abierta
  S-->>D: solicitud registrada
  L->>S: POST .../solicitudes-cambio/:request/resolver
  alt aplicada de tipo cambio
    S->>BD: aplicarSolicitudCambioCaptura
  else aplicada de tipo cancelacion
    S->>C: aplicarSolicitudCancelacionCaptura
    C->>BD: cancelar y compensar cargo
    S->>BD: bloquearEnviosDe
  else rechazada
    S->>BD: estado rechazada con decision_reason
  end
  S-->>L: resultado
```

El solicitante también puede retirarla con `POST .../solicitudes-cambio/:request/retirar`.

## 7. Decisiones y pendientes

Decididas (en el código o en la SPEC):
- Estado derivado, no persistido (`shared/captura-estados.mjs`).
- Presupuesto = borrador publicado con vigencia.
- El cargo nace en la incorporación; el comentario «al aprobar» en `dominio/ordenes.js` es histórico (DEC-CAP-36).
- Una orden terminada no se cancela (D28).
- Autoridad antes que 409 de estado (CA-012, decisión 36); sin dentista, 400 `CAMPO_OBLIGATORIO` (CA-031).
- Comparación de duplicados en cada guardado de copia explícita (decisión 47b, V-224).
- «Aceptar y pasar a producción» exige `work_ids` (decisión 5).

Pendiente / configuración (sin valor de fábrica):
- Vigencia del presupuesto, modo de incorporación (`incorporation_config_versions.mode`), plazos de aviso, política de aprobación de la clínica (`policy.clinic_approves_orders`; **retirada por CAP-12, David 2026-11-09**), folio (`capture_folio_configuration`, error `CONFIGURACION_PENDIENTE`).
- Equivalencias Exocad: sin datos precargados; las exportaciones quedan `pending_verification`.

No confirmado en el código: ver el reporte de entrega.

## 8. Fuentes

- Rutas: `apps/api/src/modulos/captura-ordenes.js`, `captura-revision.js`, `captura-incorporacion.js`, `captura-presupuestos.js`, `captura-cotizaciones.js`, `captura-solicitudes-cambio.js`, `captura-cancelacion.js`, `captura-aprobacion-clinica.js`.
- Dominio: `apps/api/src/dominio/captura-ciclo.js`, `captura-presupuesto-ciclo.js`, `captura-revision.js`, `captura-incorporacion.js`, `captura-solicitudes-cambio.js`, `captura-cancelacion.js`, `captura-estados.js`, `ordenes.js`.
- Compartido: `shared/captura-estados.mjs`.
- Migraciones: 001, 002, 022, 039, 048, 104, 106, 107, 109, 110, 112, 113, 114, 116, 117, 118, 120, 121, 123, 124, 127, 130, 131, 146, 162, 174, 191, 199.
- SPEC y plan: `docs/specs/` (identificadores R-xxx, CA-xxx citados arriba tal como aparecen en los comentarios del código).
