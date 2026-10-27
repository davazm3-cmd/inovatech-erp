# 06 · Logística y rutas — diseño UML

Estado del código: origin/dev 65353c0 (2026-10-25)

Rutas relativas a `production-board-v2/apps/api/src/` salvo que se indique otra. Lenguaje de notación y orden de
secciones: [README.md](README.md).

## 1. Propósito y alcance

Logística lleva lo que ya está listo en producción hasta la clínica: recolecciones de entrada, consolidación de
unidades de producción (UP) en **envíos**, **bultos** (empaque con receta y sello), almacén de salida por celdas,
**rutas de reparto** con mensajero, carga, entrega con acuse, devolución, incidencias, cadena de custodia y custodia de
efectivo cobrado en la entrega. Además registra, por pieza, qué pasa con el **material que dejó el dentista**
(`order_sent_items` de Captura): «regresa» o «va_en_trabajo»; sin ese registro el envío no se carga ni se entrega.

Fuera de alcance (el código lo declara en `modulos/logistica.js`): rastreo GPS, mapas y mensajería externa. No hay
inventario ni custodia de material de clientes (decisión del 2026-10-04): el material es solo constancia.

Aviso de nombres: `modulos/rutas.js` y `dominio/rutas.js` **no** son las rutas de reparto. Son las **rutas de
producción** (estaciones, líneas, versiones y nodos; prefijo `/api/v1/produccion/`). Se documentan aquí en la sección 3
y 5 solo porque el encargo las nombra; su dueño funcional es Producción ([03-produccion.md](03-produccion.md)). Las rutas
de reparto viven en `modulos/logistica/comandos-salida.js` (tabla `logistics_routes`).

Decisión HR-3 (David, 2026-10-22, `docs/DECISIONES-HOJA-RUTA-20261021.md`): solo ruta propia con mensajeros del
laboratorio; se quitaron paquetería y «recoge la clínica». Las columnas de la migración 201 siguen en la base sin uso
(ver sección 7).

## 2. Casos de uso

```mermaid
flowchart LR
  OP([Operador de Logística<br/>logistica.operar])
  MS([Mensajero<br/>staff_members con rol mensajero])
  CJ([Caja<br/>logistica.caja])
  FI([Finanzas<br/>finanzas.cobranza])
  CF([Configurador<br/>logistica.configurar])
  LE([Lector<br/>logistica.leer])
  CU1(Programar y recibir recolección)
  CU2(Consolidar UP en envío)
  CU3(Armar, sellar y ubicar bultos)
  CU4(Planear ruta de reparto y publicarla)
  CU5(Registrar material del dentista)
  CU6(Cargar envío al mensajero)
  CU7(Confirmar entrega o devolver)
  CU8(Registrar y resolver incidencia)
  CU9(Registrar cobro en efectivo)
  CU10(Confirmar efectivo y conciliar con pago)
  CU11(Crear y bloquear celdas)
  CU12(Consultar centro, flujo, custodia y alertas)
  OP --> CU1 & CU2 & CU3 & CU4 & CU5 & CU6 & CU7 & CU8
  MS --> CU7
  CJ --> CU9
  FI --> CU10
  CF --> CU11
  LE --> CU12
  CU5 -.requisito.-> CU6
  CU5 -.requisito.-> CU7
  CU7 -.cobro opcional exige.-> CU9
```

Un mensajero opera con el permiso `logistica.operar`; «mensajero» es un rol operativo de `staff_members`, no un permiso.
El cobro en la parada exige además `logistica.caja` (`authorize` de `entregarEnvio`).

## 3. Componentes

```mermaid
flowchart TB
  subgraph Portal["Portal (apps/web/src/components/logistica)"]
    P0["«page» LogisticaPage<br/>pestañas: Centro, Flujo, Consolidador, Empaque,<br/>Almacén, Despacho, Mensajero, Recepción,<br/>Custodia, Caja, Alertas"]
  end
  subgraph Rutas["modulos/"]
    R0["«route» logistica.js<br/>registra archivos, lecturas, comandos, tarea planificador"]
    R1["«route» logistica/lecturas.js<br/>GET /api/v1/logistica/*"]
    R2["«route» logistica/comandos-entrada.js<br/>recolecciones"]
    R3["«route» logistica/comandos-salida.js<br/>envíos, bultos, celdas, rutas, material, carga, entrega, incidencias"]
    R4["«route» logistica/comandos-caja.js<br/>efectivo y alertas"]
    R5["«route» logistica/base.js<br/>permisos, bloqueos, materialPorOrden, exigirMaterialRegistrado"]
    R6["«route» rutas.js<br/>rutas de PRODUCCIÓN (otro concepto)"]
  end
  subgraph Dom["dominio/"]
    D1["«domain» flujo.js<br/>entregarUnidades(origen logistica)"]
    D2["«domain» ordenes.js<br/>eventoOrden"]
    D3["«domain» finanzas.js<br/>bloquearCuenta"]
    D4["«domain» archivos.js<br/>entidades envio y recoleccion"]
    D5["«domain» rutas.js<br/>reglas de versión de ruta de producción"]
  end
  subgraph Otros["Otros módulos"]
    O1["«route» tablero-ordenes.js<br/>entrega directa"]
    O2["Captura<br/>order_sent_items"]
    O3["Producción<br/>production_units estado lista"]
  end
  DB[("«database» PostgreSQL<br/>logistics_*, guard_logistics_*")]
  P0 --> R1 & R2 & R3 & R4
  R0 --> R1 & R2 & R3 & R4
  R1 & R2 & R3 & R4 --> R5
  R3 --> D1 & D2
  R4 --> D3
  R0 --> D4
  R6 --> D5
  D1 --> O3
  O1 -.bloquea si hay material.-> O2
  R5 --> O2
  R5 --> DB
```

Lecturas (`modulos/logistica/lecturas.js`, todas `GET`, permiso `logistica.leer` salvo indicación):
`/opciones`, `/resumen`, `/centro`, `/flujo`, `/envios`, `/manifiesto`, `/envios/:id`, `/almacen`, `/rutas`,
`/mensajero`, `/acuses`, `/recolecciones`, `/recolecciones/:id/ordenes-candidatas`, `/custodia`,
`/custodia/bultos/:id/eventos`, `/caja` (`logistica.caja` o `finanzas.leer`), `/caja/:id/pagos-candidatos`
(`finanzas.cobranza`), `/alertas`. Todas con prefijo `/api/v1/logistica`.

Comandos (todos `POST` con `Idempotency-Key`, prefijo `/api/v1/logistica`):

| Grupo | Comando y ruta | Permiso |
|---|---|---|
| Recolección | `crearRecoleccion` `/recolecciones`; `actualizarRecoleccion` `/recolecciones/:id/datos`; `cambiarEstadoRecoleccion` `/recolecciones/:id/estado`*; `vincularRecoleccion` `/recolecciones/:id/…`* | operar |
| Envío | `crearEnvio` `/envios`; `actualizarEnvio` `/envios/:id/datos`; `modificarUnidadesEnvio` `/envios/:id/unidades`; `cancelarEnvio` `/envios/:id/cancelacion` | operar |
| Bulto | `crearBulto` `/envios/:id/bultos`; `moverUnidadesBulto` `/bultos/:id/unidades`; `actualizarBulto` `/bultos/:id/datos`; `descartarBulto` `/bultos/:id/descarte`; `marcarRecetaBulto` `/bultos/:id/receta`; `sellarBulto` `/bultos/:id/sello`; `reabrirBulto` `/bultos/:id/reapertura`; `ubicarBulto` `/bultos/:id/ubicacion` | operar |
| Celda | `crearCelda` `/celdas`; `bloquearCelda` `/celdas/:id/bloqueo` | configurar |
| Ruta de reparto | `crearRutaReparto` `/rutas`; `actualizarRutaReparto` `/rutas/:id/datos`; `asignarEnvioRuta` `/envios/:id/ruta`; `ordenarParadas` `/rutas/:id/secuencia`; `publicarRutaReparto` `/rutas/:id/publicacion`; `cancelarRutaReparto` `/rutas/:id/cancelacion`; `cerrarRutaReparto` `/rutas/:id/cierre` | operar |
| Material | `registrarMaterialRegreso` `/envios/:id/material-regreso`; `corregirMaterialRegreso` `/envios/:id/material-regreso/correccion` | operar |
| Salida y entrega | `cargarEnvio` `/envios/:id/carga`; `entregarEnvio` `/envios/:id/entrega`; `devolverEnvio` `/envios/:id/devolucion`; `cerrarAcuse` `/acuses/:id/cierre` | operar (+ caja si hay `cobro`) |
| Incidencia | `registrarIncidencia` `/incidencias`; `resolverIncidencia` `/incidencias/:id/resolucion` | operar |
| Efectivo | `registrarEfectivo` `/caja`; `entregarEfectivo` `/caja/:id/entrega` | caja |
| Efectivo (Finanzas) | `recibirEfectivo`, `conciliarEfectivo`, `reabrirConciliacionEfectivo` bajo `/caja/:id/…`* | finanzas.cobranza |
| Alertas | `evaluarAlertasLogistica` (también tarea del planificador `logistica.alertas`) | operar |

\* La ruta exacta de estos comandos no se transcribió completa; el nombre del comando y su permiso sí constan en
`comandos-entrada.js` y `comandos-caja.js`.

Configuración versionada (ámbitos de `ajustes/logistica.js`): `logistica.despacho` (`consolidar_por_ruta`,
`exceder_capacidad`, `exigir_ubicacion_antes_de_ruta`), `logistica.entrega` (`exigir_evidencia`,
`permitir_entrega_parcial`), `logistica.empaque` (`exigir_numero_sello`), `logistica.alertas`, `logistica.transito`.

Rutas de producción (`modulos/rutas.js`, prefijo `/api/v1/produccion`, lectura `produccion.leer` o `configuracion.leer`,
escritura `produccion.configurar`): `GET /rutas`, `/rutas/:id`, `/rutas/:id/versiones/:version/validacion`,
`/estaciones`, `/lineas`, `/ruteo`, `/rutas/partidas`; `POST /estaciones`, `/estaciones/orden`, `/estaciones/:id`,
`/lineas`, `/lineas/:id`, `/rutas`, `/rutas/:id`, `/rutas/:id/versiones`, `/rutas/:id/versiones/:version`
(`/publicacion`, `/archivo`, `/descarte`), `/ruteo/:id`, `/ruteo/:id/alternas`, `/ruteo/alternas/:id/retiro`.

## 4. Modelo de datos

Orden de bloqueo común a todos los comandos (comentario de `logistica/base.js`): rutas, envíos, bultos, celdas,
`order_admin`, `production_units`, efectivo; conciliar efectivo bloquea antes la cuenta del cliente.

```mermaid
classDiagram
  class logistics_routes {
    +id uuid
    +code text
    +route_date date
    +courier_staff_id uuid
    +capacity_bultos int
    +status borrador_publicada_en_ruta_cerrada_cancelada
    +revision bigint
  }
  class logistics_shipments {
    +id uuid
    +code text
    +customer_id uuid
    +destination_name text
    +status abierta_en_ruta_entregada_cancelada
    +route_id uuid
    +stop_sequence int
    +collect_on_delivery bool
    +delivery_method ruta_paqueteria_recoge_cliente
    +revision bigint
  }
  class logistics_shipment_units {
    +shipment_id uuid
    +unit_id uuid
    +package_id uuid
    +removed_at timestamptz
  }
  class logistics_packages {
    +id uuid
    +code text
    +status abierto_sellado_en_ruta_entregado_cancelado
    +recipe_revision bigint
    +checklist jsonb
    +seal_number text
    +cell_id uuid
  }
  class logistics_cells {
    +id uuid
    +code text
    +capacity int
    +block_reason text
  }
  class logistics_custody_events {
    <<appendOnly>>
    +package_id uuid
    +seq int
    +type text
    +custodian_kind laboratorio_almacen_mensajero_cliente_ninguno
  }
  class logistics_dispatches {
    +id uuid
    +shipment_id uuid
    +route_id uuid
    +packages_count int
    +delivered_count int
    +returned_count int
    +status en_ruta_entregado_parcial_incidencia_devuelto
    +closed_at timestamptz
  }
  class logistics_dispatch_deliveries {
    +dispatch_id uuid
    +delivery_id uuid
  }
  class logistics_incidents {
    +id uuid
    +stage recoleccion_consolidacion_entrega
    +type_code text
    +status abierta_resuelta
  }
  class logistics_pickups {
    +id uuid
    +code text
    +customer_id uuid
    +status programada_en_ruta_recolectada_recibida_cancelada
    +expected_cases int
    +received_cases int
  }
  class logistics_pickup_orders {
    +pickup_id uuid
    +order_id uuid
    +unlinked_at timestamptz
  }
  class logistics_cash_custody {
    +id uuid
    +folio text
    +amount numeric_14_2
    +status en_custodia_entregado_recibido_diferencia_conciliado
    +payment_id uuid
  }
  class logistics_sent_item_outcomes {
    <<appendOnly>>
    +order_id uuid
    +header_revision bigint
    +item_no smallint
    +outcome regresa_va_en_trabajo
    +shipment_id uuid
  }
  class logistics_sent_item_outcome_corrections {
    <<appendOnly>>
    +correction_no smallint
    +previous_outcome text
    +new_outcome text
    +reason text
  }
  class order_sent_items {
    <<append-only, Captura>>
    +order_id uuid
    +header_revision bigint
    +item_no smallint
    +label text
  }
  logistics_routes "1" --> "*" logistics_shipments : paradas
  logistics_shipments "1" --> "*" logistics_packages : bultos
  logistics_shipments "1" --> "*" logistics_shipment_units : partidas
  logistics_packages "1" --> "*" logistics_shipment_units : contiene
  logistics_cells "0..1" --> "*" logistics_packages : ubica
  logistics_packages "1" --> "*" logistics_custody_events : historia
  logistics_shipments "1" --> "*" logistics_dispatches : salidas
  logistics_dispatches "1" --> "*" logistics_dispatch_deliveries : entregas de Órdenes
  logistics_shipments "1" --> "*" logistics_incidents : incidencias
  logistics_pickups "1" --> "*" logistics_pickup_orders : órdenes vinculadas
  logistics_dispatches "0..1" --> "*" logistics_cash_custody : cobro
  order_sent_items "1" --> "0..1" logistics_sent_item_outcomes : resultado por pieza
  logistics_sent_item_outcomes "1" --> "*" logistics_sent_item_outcome_corrections : correcciones
  logistics_shipments "1" --> "*" logistics_sent_item_outcomes : envío donde se registró
```

Relación con Órdenes (sin FK a `orders` en el envío; se enlaza por la UP): `logistics_shipment_units.unit_id` →
`production_units` (que lleva `order_id`). `logistics_dispatch_deliveries.delivery_id` apunta a `order_deliveries`
(creada por `entregarUnidades`). Una UP solo entra a un envío vigente a la vez (restricción
`logistics_shipment_units_active`) y debe estar en estado `lista`.

Tablas adicionales sin dibujar: `logistics_cash_events` (historia del efectivo, tipos `registrado`,
`entregado_finanzas`, `recibido`, `diferencia`, `conciliado`). Tablas de rutas de producción: `stations`,
`production_lines`, `production_routes`, `route_versions`, `route_nodes`, `catalog_item_routing`,
`catalog_item_route_alternates`, `work_route_adjustments` (migraciones 022, 050).

## 5. Estados

Cada transición está repetida en un disparador de la base (`guard_logistics_*`, migraciones 028 y 201), que rechaza
las no declaradas.

### 5.1 Envío (`logistics_shipments.status`)

```mermaid
stateDiagram-v2
  [*] --> abierta : crearEnvio
  abierta --> en_ruta : cargarEnvio
  abierta --> cancelada : cancelarEnvio
  en_ruta --> entregada : entregarEnvio, queda sin bultos pendientes
  en_ruta --> abierta : devolverEnvio
  entregada --> [*]
  cancelada --> [*]
```

`entregarEnvio` con entrega parcial deja el envío `en_ruta` (quedan bultos). La guarda de la 201 añade
`abierta → entregada` solo si `delivery_method<>'ruta'` (no se usa; ver sección 7).

### 5.2 Ruta de reparto (`logistics_routes.status`)

```mermaid
stateDiagram-v2
  [*] --> borrador : crearRutaReparto
  borrador --> publicada : publicarRutaReparto
  borrador --> cancelada : cancelarRutaReparto
  publicada --> en_ruta : cargarEnvio, primer envío cargado
  publicada --> cancelada : cancelarRutaReparto
  en_ruta --> cerrada : cerrarRutaReparto
  cerrada --> [*]
  cancelada --> [*]
```

Rechazos: `RUTA_SIN_PARADAS` al publicar sin envíos; `RUTA_NO_CANCELABLE` si ya está en curso;
`PARADAS_PENDIENTES` al cerrar con envíos sin entregar, devolver o retirar.

### 5.3 Bulto (`logistics_packages.status`)

```mermaid
stateDiagram-v2
  [*] --> abierto : crearEnvio o crearBulto
  abierto --> sellado : sellarBulto
  abierto --> cancelado : descartarBulto
  sellado --> abierto : reabrirBulto
  sellado --> cancelado : cancelarEnvio
  sellado --> en_ruta : cargarEnvio
  en_ruta --> entregado : entregarEnvio
  en_ruta --> sellado : devolverEnvio
  entregado --> [*]
  cancelado --> [*]
```

`sellarBulto` rechaza con `BULTO_NO_ABIERTO`, `RECETA_INCOMPLETA`, `NUMERO_SELLO_REQUERIDO` (si la configuración lo
exige), `BULTO_VACIO` y `UNIDAD_NO_LISTA`.

### 5.4 Acuse (`logistics_dispatches.status`)

```mermaid
stateDiagram-v2
  [*] --> en_ruta : cargarEnvio
  en_ruta --> incidencia : registrarIncidencia etapa entrega, sin entregas
  incidencia --> en_ruta : resolverIncidencia
  en_ruta --> entregado : entregarEnvio todos los bultos
  en_ruta --> parcial : entregarEnvio parcial
  en_ruta --> devuelto : devolverEnvio sin entregas
  incidencia --> entregado : entregarEnvio
  parcial --> entregado : entregarEnvio resto
  parcial --> parcial : devolverEnvio con entregas previas
```

El acuse se cierra con `cerrarAcuse` (`closed_at`); exige entregados más devueltos igual a cargados
(`ACUSE_DESBALANCEADO`). Las transiciones de `incidencia` hacia `entregado` y `devuelto` salen de los `UPDATE` de
`entregarEnvio` y `devolverEnvio`, que no condicionan al estado previo; no hay disparador de acuse que las limite en lo
leído.

### 5.5 Recolección (`logistics_pickups.status`)

```mermaid
stateDiagram-v2
  [*] --> programada : crearRecoleccion
  programada --> en_ruta : cambiarEstadoRecoleccion, exige mensajero
  programada --> recibida : cambiarEstadoRecoleccion
  programada --> cancelada : cambiarEstadoRecoleccion, exige motivo
  en_ruta --> recolectada : cambiarEstadoRecoleccion, exige casos
  en_ruta --> cancelada : cambiarEstadoRecoleccion
  recolectada --> recibida : cambiarEstadoRecoleccion, exige casos y motivo si difiere
  recibida --> [*]
  cancelada --> [*]
```

Registrar una recolección nunca crea una orden: se vincula a órdenes existentes del mismo cliente
(`logistics_pickup_orders`) o queda pendiente.

### 5.6 Efectivo (`logistics_cash_custody.status`)

```mermaid
stateDiagram-v2
  [*] --> en_custodia : registrarEfectivo o cobro en entregarEnvio
  en_custodia --> entregado : entregarEfectivo
  entregado --> recibido : recibirEfectivo, contado igual al importe
  entregado --> diferencia : recibirEfectivo, contado distinto, motivo
  recibido --> conciliado : conciliarEfectivo con payment_id
  diferencia --> conciliado : conciliarEfectivo con payment_id
  conciliado --> [*]
```

`reabrirConciliacionEfectivo` existe como comando de Finanzas, pero el disparador de la 028 declara `conciliado` como
terminal; la 073 (conciliación y folios) puede haber cambiado esa regla y no se releyó (ver sección 7).

### 5.7 Material del dentista (por pieza de `order_sent_items`)

```mermaid
stateDiagram-v2
  [*] --> sin_registro : Captura guarda la pieza en la revisión de cabecera
  sin_registro --> regresa : registrarMaterialRegreso
  sin_registro --> va_en_trabajo : registrarMaterialRegreso
  regresa --> va_en_trabajo : corregirMaterialRegreso, motivo, envío abierto
  va_en_trabajo --> regresa : corregirMaterialRegreso, motivo, envío abierto
```

El resultado vigente es el `new_outcome` de la corrección de mayor `correction_no`, o el original si no hay.

### 5.8 Versión de ruta de producción (`route_versions.status`)

```mermaid
stateDiagram-v2
  [*] --> borrador : crearBorradorRuta
  borrador --> publicada : publicarVersionRuta
  borrador --> [*] : descartarBorradorRuta
  publicada --> archivada : archivarVersionRuta o publicar otra
  archivada --> [*]
```

Declarado en `TRANSICIONES_VERSION` de `dominio/rutas.js` y repetido por `guard_route_version` (022). A lo más un
borrador (`BORRADOR_EXISTENTE`) y una publicada (`PUBLICADA_EXISTENTE`) por ruta. Para publicar, la versión termina en
la estación de Entrega y tiene al menos un nodo de Calidad antes (`VALIDACION_FALLIDA`).

## 6. Secuencias

### 6.1 Del material del dentista a la carga del envío

```mermaid
sequenceDiagram
  actor Op as Operador logistica.operar
  participant UI as Portal Consolidador y Despacho
  participant API as comandos-salida.js
  participant DB as PostgreSQL
  Op->>UI: Elige UP listas del mismo cliente
  UI->>API: POST /logistica/envios
  API->>DB: UP en estado lista y no consolidadas
  alt UP no liberada
    API-->>UI: 409 UNIDAD_NO_LISTA
  else UP ya en otro envío
    API-->>UI: 409 UNIDAD_YA_CONSOLIDADA
  else clientes distintos
    API-->>UI: 422 DESTINOS_DISTINTOS
  end
  API->>DB: INSERT envío, bulto y partidas, evento logistica_consolidada
  Op->>UI: Marca por pieza regresa o va en trabajo
  UI->>API: POST /logistica/envios/:id/material-regreso
  API->>DB: orders y order_sent_items vigentes, INSERT outcomes
  API-->>UI: 200 o 409 MATERIAL_YA_REGISTRADO, 422 PIEZA_NO_VIGENTE
  Op->>UI: Asigna ruta, publica y carga
  UI->>API: POST /logistica/envios/:id/carga
  API->>DB: materialPendienteDelEnvio
  alt faltan piezas
    API-->>UI: 409 MATERIAL_REGRESO_PENDIENTE
  else bultos sin sellar, ruta sin publicar, incidencia abierta
    API-->>UI: 409 EMPAQUE_PENDIENTE, RUTA_NO_PUBLICADA, ENVIO_CON_INCIDENCIA
  else todo en regla
    API->>DB: INSERT acuse, bultos en_ruta, envío en_ruta, ruta en_ruta
    API-->>UI: 200 dispatch_code
  end
```

### 6.2 Entrega y relación con Órdenes

```mermaid
sequenceDiagram
  actor Op as Mensajero u operador
  participant UI as Portal Mensajero
  participant API as entregarEnvio
  participant FLU as dominio/flujo.js
  participant DB as PostgreSQL
  Op->>UI: Quién recibe, evidencia y cobro opcional
  UI->>API: POST /logistica/envios/:id/entrega
  alt cobro sin logistica.caja
    API-->>UI: 403 NO_AUTORIZADO
  end
  API->>DB: Bloquea ruta, envío, bultos, order_admin y UP
  alt envío no en_ruta
    API-->>UI: 409 ENVIO_NO_EN_RUTA
  else material sin registrar
    API-->>UI: 409 MATERIAL_REGRESO_PENDIENTE
  else exige evidencia y no hay
    API-->>UI: 409 EVIDENCIA_REQUERIDA
  else parcial no permitida
    API-->>UI: 409 ENTREGA_PARCIAL_NO_PERMITIDA
  end
  loop por cada orden del envío
    API->>FLU: entregarUnidades origen logistica
    FLU->>DB: order_deliveries y estado de UP
    API->>DB: INSERT logistics_dispatch_deliveries
  end
  API->>DB: bultos entregado, acuse, envío y ruta
  opt hay cobro
    API->>DB: INSERT logistics_cash_custody en_custodia y evento registrado
  end
  API-->>UI: 200 estado del envío y del acuse
```

La entrega directa del tablero de Órdenes (`modulos/tablero-ordenes.js`) rechaza con `UNIDAD_EN_ENVIO_LOGISTICO` si
la UP está en un envío abierto o en ruta, y con `MATERIAL_DEL_DENTISTA_REQUIERE_ENVIO` (409) si la revisión vigente de
la orden tiene piezas en `order_sent_items` (decisión de David, 2026-10-22). Sin piezas, la entrega directa sigue.

### 6.3 Efectivo cobrado: de la parada a la conciliación

```mermaid
sequenceDiagram
  actor Cj as Caja logistica.caja
  actor Fi as Finanzas finanzas.cobranza
  participant API as comandos-caja.js
  participant DB as PostgreSQL
  Cj->>API: POST /logistica/caja o cobro en entregarEnvio
  API->>DB: INSERT custodia en_custodia y evento
  Cj->>API: POST entregarEfectivo
  API->>DB: estado entregado
  Fi->>API: POST recibirEfectivo con monto contado
  API->>DB: recibido o diferencia, quien recibe distinto de quien entrega
  Fi->>API: POST conciliarEfectivo con payment_id
  API->>DB: bloquearCuenta del cliente, luego efectivo
  alt pago ya vinculado
    API-->>Fi: 409 PAGO_YA_VINCULADO
  else pago inexistente
    API-->>Fi: 422 DATOS_INVALIDOS
  else
    API->>DB: conciliado, sin crear ni aplicar pagos
  end
```

La caja no crea pagos ni mueve saldos: los pagos los registra Finanzas ([07-finanzas.md](07-finanzas.md)).

## 7. Decisiones y pendientes

Reglas reflejadas:

- HR-1 (David, 2026-10-22; migraciones 202 y 208): por pieza «regresa» o «va_en_trabajo»; sin registro no se carga ni se
  entrega (`MATERIAL_REGRESO_PENDIENTE`). Se registra una vez por orden aunque salga en varios envíos. Corrección por
  cualquiera con `logistica.operar`, solo con el envío abierto, motivo de 1 a 500 caracteres, filas append-only. Sin
  inventario, custodia ni valor.
- HR-3 (2026-10-22): solo ruta propia. Los comandos `definirMetodoEnvio`, `salidaPaqueteria` y `entregarEnvioExterno`
  están en la tabla `commands` (migración 201) pero **no existe código de API** que los implemente; la lectura solo
  nombra `METODO = {ruta: 'Ruta propia'}`.
- Entrega con material solo por Logística (David, 2026-10-22; `tablero-ordenes.js`).
- Un laboratorio por instalación: todo filtra por `laboratory_id` configurado en servidor.
- Configuración sin valor de fábrica: ámbitos `logistica.*` y catálogo de zonas, tipos de incidencia y sedes; el
  portal los pide al laboratorio.
- Alertas: tarea del planificador `logistica.alertas` a nombre de la cuenta del sistema (AUD-121).

Pendientes y dudas:

- Corregir el material cuando el envío ya está en ruta: la regla vigente es que queda fijo; no hay decisión de otra vía.
- Columnas `delivery_method`, `carrier_code`, `tracking_number`, `handed_over_*`, `received_by` de la 201 sin uso.
- Comportamiento de `reabrirConciliacionEfectivo` frente al disparador de la 028: no confirmado.
- Rutas exactas de `cambiarEstadoRecoleccion`, `vincularRecoleccion`, `recibirEfectivo`, `conciliarEfectivo` y
  `reabrirConciliacionEfectivo`: no transcritas.
- Disparadores de `logistics_dispatches` (estados válidos entre sí): no releídos; el diagrama 5.4 sale de los comandos.

## 8. Fuentes

- `modulos/logistica.js`, `modulos/logistica/base.js`, `lecturas.js`, `comandos-entrada.js`, `comandos-salida.js`,
  `comandos-caja.js`; `modulos/tablero-ordenes.js` (líneas 1092–1103); `modulos/rutas.js`; `dominio/rutas.js`.
- Migraciones: `028_logistica.sql`, `201_logistica_envio_externo.sql`, `202_logistica_material_regreso.sql`,
  `208_logistica_material_correccion.sql`, `115_captura_elementos.sql`, `022_flujo.sql`, `050_rutas_alternas.sql`
  (nombres de tablas).
- `apps/web/src/components/logistica/LogisticaPage.jsx` (pestañas).
- `docs/DECISIONES-HOJA-RUTA-20261021.md` (HR-1 a HR-3).
