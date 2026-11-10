# 08 · Dentistas y clientes — diseño UML

Estado del código: origin/dev 65353c0 (2026-10-25)

## 1. Propósito y alcance

El módulo gestiona clientes (clínicas), dentistas y su vínculo; el estado comercial del cliente con transiciones
configurables; condiciones comerciales (sin segmentos desde C1, David 2026-11-09); contactos, notas y alertas; los
usuarios del portal con sus invitaciones; y la importación de clientes y de dentistas desde Excel (ARR-06, 2026-11-09:
el independiente importado nace con su cuenta propia en estado «activo»). Un cliente creado aquí es siempre una
clínica; el dentista
independiente nace con una cuenta propia.

Fuera de alcance: el alta de órdenes (01), el cobro y estados de cuenta en detalle (07) y la administración general de
usuarios internos (09).

## 2. Casos de uso

```mermaid
flowchart LR
  GES([Gestor de dentistas])
  CFG([Administrador de configuración])
  USR([Administrador de usuarios])
  CAD([Administrador de clínica])
  GES --> C1(Alta y edición de cliente)
  GES --> C2(Cambiar estado comercial)
  GES --> C3(Alta y edición de dentista)
  GES --> C4(Vincular dentista a cliente)
  GES --> C5(Contactos y portal del cliente)
  GES --> C6(Importar clientes desde Excel)
  GES --> C7(Sucursales)
  GES --> C8(Notas y alertas)
  CFG --> C9(Políticas de captura y urgencia)
  CFG --> C10(Definir transiciones de estado)
  USR --> C11(Invitar y cambiar estado de usuario del portal)
  CAD --> C12(Solicitar alta de usuario del portal)
  CAD --> C13(Mostrar precios a dentistas)
```

Permisos: `dentistas.leer`, `dentistas.gestionar`, `dentistas.notas`, `configuracion.gestionar`,
`configuracion.usuarios`; los importes exigen `ordenes.economia` o `finanzas.leer`.

## 3. Componentes

```mermaid
flowchart LR
  subgraph Paginas["Portal"]
    P1["«page» DentistasPage"]
    P2["«page» FichaClinica y FichaDoctor"]
    P3["«page» AltaClinica y PortalClinica"]
  end
  subgraph Rutas["API"]
    R1["«route» modulos/dentistas.js"]
    R2["«route» captura-clientes.js"]
    R3["«route» clientes-importacion.js"]
    R3b["«route» dentistas-importacion.js"]
    R4["«route» captura-precios-dentistas.js"]
    R5["«route» captura-usuarios-portal.js"]
    R6["«route» configuracion.js invitaciones"]
  end
  subgraph Dominio["Dominio"]
    D1["«domain» dominio/crm.js"]
    D2["«domain» customer-access.js"]
    D3["«domain» xlsx-seguro.js"]
  end
  subgraph Base["PostgreSQL"]
    F1["«db function» crm_upsert_customer"]
    F2["«db function» crm_upsert_dentist"]
    F3["«db function» crm_set_dentist_link"]
    F4["«db function» guard_customer_status"]
    F5["«db function» capture_*"]
  end
  P1 --> R1
  P2 --> R1
  P3 --> R1
  P3 --> R2
  R1 --> D1
  R3 --> D1
  R3 --> D3
  R1 --> F1
  R1 --> F2
  R1 --> F3
  R3 --> F1
  R3b --> D1
  R3b --> D3
  R3b --> F1
  R3b --> F2
  R3b --> F3
  R1 --> F4
  R2 --> F5
  R4 --> F5
  R5 --> F5
  R6 --> F5
  R4 --> D2
```

## 4. Modelo de datos

```mermaid
classDiagram
  class customers
  class customer_profiles {
    +code
    +legal_name
    +status
    +credit_days
    +credit_limit
    +zone_code
    +revision
  }
  %% C1 (David, 2026-11-09): customer_segments queda sin uso, solo con datos históricos; ya no se asigna ni cotiza.
  class customer_segments {
    +code
    +discount_pct
    +active
  }
  class customer_contacts
  class customer_portal_settings
  class customer_branches
  class dentists
  class dentist_profiles {
    +code
    +specialty
    +classification
    +preferences
  }
  class customer_dentists {
    +active
    +customer_branch_id
  }
  class price_lists
  class crm_notes {
    +entity
    +kind
    +severity
  }
  class customer_urgency_versions {
    <<appendOnly>>
  }
  class customer_price_visibility_versions {
    <<appendOnly>>
  }
  class capture_portal_lifecycle {
    +status
    +revision
  }
  class user_invitations
  customers "1" --> "1" customer_profiles : perfil
  %% C1 (David, 2026-11-09): se retira la asignación de segmento a clientes (segment_id sin uso).
  customer_profiles "*" --> "0..1" price_lists : lista
  customers "1" --> "*" customer_contacts : contactos
  customers "1" --> "1" customer_portal_settings : portal
  customers "1" --> "*" customer_branches : sucursales
  customers "1" --> "*" customer_dentists : vínculos
  dentists "1" --> "*" customer_dentists : vínculos
  dentists "1" --> "1" dentist_profiles : perfil
  customers "1" --> "*" crm_notes : notas
  customers "1" --> "*" customer_urgency_versions : urgencia
  customers "1" --> "*" customer_price_visibility_versions : precios visibles
  user_invitations "1" --> "0..1" capture_portal_lifecycle : usuario del portal
```

Un dentista solo puede tener un cliente activo (`capture_dentist_one_active_customer`). Las notas (`crm_notes`) son de
alta salvo la resolución de la alerta. Sin fila de visibilidad de precios equivale a apagado.

## 5. Estados

Estado comercial del cliente (`customer_profiles.status`: `prospecto`, `activo`, `suspendido`, `inactivo`). Las
transiciones válidas no son fijas: salen de la configuración `clientes.transiciones` (`estados_iniciales` y
`transiciones[estado]`, máximo 3 destinos, sin transición a sí mismo). El diagrama muestra los estados y el comando;
las flechas concretas dependen de la configuración.

```mermaid
stateDiagram-v2
  [*] --> prospecto : guardarCliente si es estado inicial
  [*] --> activo : guardarCliente si es estado inicial
  prospecto --> activo : cambiarEstadoClienteCrm si la configuración lo permite
  activo --> suspendido : cambiarEstadoClienteCrm si la configuración lo permite
  suspendido --> activo : cambiarEstadoClienteCrm si la configuración lo permite
  activo --> inactivo : cambiarEstadoClienteCrm si la configuración lo permite
  suspendido --> inactivo : cambiarEstadoClienteCrm si la configuración lo permite
```

Las flechas son ejemplos de la semilla `075_crm.js`; no son valores de fábrica. Sin configuración, 409
`CONFIGURACION_PENDIENTE`.

Usuario del portal (`capture_portal_lifecycle.status`):

```mermaid
stateDiagram-v2
  [*] --> activo : invitación vinculada (disparador capture_activate_portal_invitation)
  activo --> suspendido : cambiarEstadoUsuarioPortal
  suspendido --> activo : cambiarEstadoUsuarioPortal
  activo --> baja : cambiarEstadoUsuarioPortal
  suspendido --> baja : cambiarEstadoUsuarioPortal
  baja --> [*]
```

La fila de `capture_portal_lifecycle` nace en `activo` cuando la invitación pasa a `vinculada` (migración 173); la solicitud previa (`pendiente`) vive en `capture_portal_user_requests`, no en este ciclo. `capture_change_portal_user` admite cualquier cambio entre `activo`, `suspendido` y `baja` con motivo obligatorio, salvo repetir el estado o salir de `baja` (`TRANSICION_INVALIDA`), y apaga el contexto de órdenes si el estado no es `activo`.

## 6. Secuencias

Cambio de estado comercial:

```mermaid
sequenceDiagram
  participant W as Portal
  participant A as dentistas.js
  participant B as PostgreSQL
  W->>A: POST /dentistas/clientes/:id/estado
  A->>B: lee perfil y clientes.transiciones
  A-->>W: 409 PERFIL_INEXISTENTE
  A-->>W: 409 SIN_CAMBIO
  A-->>W: 409 TRANSICION_INVALIDA
  A->>B: UPDATE status con guard_customer_status
  B-->>A: 409 CONFIGURACION_PENDIENTE si falta configuración
  A-->>W: 200 estado cambiado
```

Importación de clientes:

```mermaid
sequenceDiagram
  participant W as Portal
  participant A as clientes-importacion
  participant X as xlsx-seguro
  participant B as PostgreSQL
  W->>A: POST /dentistas/clientes/importacion/validacion
  A->>X: leerLibroSeguro
  X-->>A: 422 ARCHIVO_RECHAZADO si hay macros, xls o fórmulas
  A-->>W: filas válidas e inválidas
  W->>A: POST /dentistas/clientes/importacion
  A->>B: advisory lock y crm_upsert_customer por fila
  A-->>W: 422 CARGA_INVALIDA si alguna fila falla
  A-->>W: 201 clientes creados
```

## 7. Decisiones y pendientes

- Los precios (C1, David 2026-11-09): una sola lista; la cotización resuelve precio conservado > lista propia del cliente
  > lista predeterminada. Los segmentos (Premium, pronto pago, etc.) dejaron de existir como herramienta comercial; el 10 %
  de pago anticipado es la única promoción. Antes (2026-10-19): cliente, luego segmento, luego lista predeterminada.
  La clasificación del doctor (`dentist_profiles.classification`) no cambia.
- La regla de transiciones vive en configuración sin valor de fábrica y la base la repite (030).
- Un cliente repetido se detecta por código y nombre sin acentos, igual en alta, edición e importación.
- Importación: todo o nada, máximo `LIMITES.filas - 1` clientes, hoja «Clientes», estado inicial según
  `estados_iniciales`, zona del catálogo `zonas`.
- Dentista independiente solo si `clientes.independientes.permitir_independientes` está activa (422
  `OPCION_NO_DISPONIBLE`).
- Invitaciones: `POST /api/v1/configuracion/invitaciones` exige la política de acceso (`INVITACIONES_DESHABILITADAS`) y
  no admite roles internos junto con una cuenta de portal.
- Sin confirmar: migraciones 188 y 215 (recepción global y por rol); el detalle de `capture_save_policy`,
  `capture_set_dentists_see_prices`, `capture_change_portal_user` y `capture_request_portal_user`; la configuración
  `clientes.estados`; el alta y edición de segmentos (retirada por C1, David 2026-11-09); el frontend más allá de los
  nombres de componentes; la transición `pendiente` a `activo` del usuario del portal se deduce de la invitación.

## 8. Fuentes

`apps/api/src/modulos/dentistas.js`, `captura-clientes.js`, `clientes-importacion.js`, `dentistas-importacion.js`, `captura-precios-dentistas.js`,
`captura-usuarios-portal.js`, `configuracion.js`, `ajustes/dentistas.js`, `dominio/crm.js`, `dominio/xlsx-seguro.js`,
`customer-access.js`, `semillas/075_crm.js`; migraciones 001, 002, 021, 030, 104, 108, 173, 190, 212, 213;
`apps/web/src/components/dentistas/`.
