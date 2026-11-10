# 09 · Configuración — diseño UML

Estado del código: origin/dev 65353c0 (2026-10-25)

## 1. Propósito y alcance

Configuración reúne lo que el laboratorio decide sobre su propio sistema:

- Configuración versionada por ámbito (`modulos/ajustes.js`, `src/ajustes/*.js`).
- Roles, usuarios, invitaciones y concesiones (`modulos/configuracion.js`, `roles-propuestos.js`).
- Catálogos técnicos, sedes y personal (`modulos/configuracion.js`, `modulos/catalogos.js`).
- Avisos y sus reglas (`modulos/avisos.js`, `avisos-catalogo.js`).
- Archivos adjuntos (`modulos/archivos.js`, `dominio/archivos.js`, `dominio/almacenamiento-archivos.js`).
- Cuenta personal (`modulos/cuenta.js`).
- Frontend: `apps/web/src/components/configuracion/`.

Toda política sin valor confirmado por el laboratorio queda como «pendiente / configuración»: no hay valores de fábrica. Los precios y las facultades de pago manual (los segmentos se retiraron por C1, David 2026-11-09) cuelgan de las mismas rutas pero pertenecen a Finanzas.

## 2. Casos de uso

```mermaid
flowchart LR
  AD([Administración])
  GE([Gestor de configuración])
  AU([Auditor])
  US([Usuario interno])
  PO([Dentista del portal])
  AD --> C1(Invitar usuario)
  AD --> C2(Renovar o cancelar invitación)
  AD --> C3(Asignar rol)
  AD --> C4(Activar o desactivar usuario)
  AD --> C5(Definir rol)
  GE --> C6(Guardar configuración por ámbito)
  GE --> C7(Editar catálogos técnicos)
  GE --> C8(Editar sedes y personal)
  GE --> C9(Editar reglas de aviso)
  AU --> C10(Consultar auditoría)
  US --> C11(Leer y marcar avisos)
  US --> C12(Subir descargar y retirar archivos)
  US --> C13(Editar perfil y preferencias)
  US --> C14(Cerrar otras sesiones)
  PO --> C15(Aceptar invitación)
```

## 3. Componentes

```mermaid
flowchart TB
  subgraph Web["apps/web components/configuracion"]
    W1["«page» ConfiguracionPage"]
    W2["«page» Usuarios y PortalUsuarios"]
    W3["«page» Ambitos y Catalogos"]
    W4["«page» Avisos y Auditoria"]
    W5["«page» MiCuenta"]
  end
  subgraph API["apps/api/src"]
    R1["«route» modulos/configuracion.js"]
    R2["«route» modulos/ajustes.js"]
    R3["«route» modulos/catalogos.js"]
    R4["«route» modulos/avisos.js"]
    R5["«route» modulos/archivos.js"]
    R6["«route» modulos/cuenta.js"]
    D1["«domain» ajustes/index.js AMBITOS"]
    D2["«domain» roles-propuestos.js"]
    D3["«domain» avisos-catalogo.js"]
    D4["«domain» dominio/archivos.js"]
    D5["«domain» dominio/almacenamiento-archivos.js"]
  end
  subgraph DB["PostgreSQL"]
    F1["«db function» admin_set_user_active"]
    F2["«db function» admin_set_role_membership"]
    F3["«db function» admin_issue_invitation_code"]
    F4["«db function» accept_user_invitation"]
    F5["«db function» self_set_display_name"]
    F6["«db function» capture_ensure_role_reception"]
  end
  W1 --> R1
  W2 --> R1
  W3 --> R2
  W3 --> R3
  W4 --> R4
  W5 --> R6
  R2 --> D1
  R1 --> D2
  R4 --> D3
  R5 --> D4
  R5 --> D5
  R1 --> F1
  R1 --> F2
  R1 --> F3
  R6 --> F5
```

La aceptación de invitación (`accept_user_invitation`) la invoca `oidc.js` (ver `00-plataforma.md`). `capture_ensure_role_reception` (migración 215) la usa Captura al consultar `GET /order-contexts`.

### 3.1 Rutas principales

| Ruta | Permiso o comando |
|---|---|
| `GET /api/v1/configuracion/ajustes` y `/ajustes/:scope` | lectura según el ámbito |
| `POST /api/v1/configuracion/ajustes/:scope` | `guardarConfiguracion` |
| `GET /api/v1/configuracion/ambitos/:scope/versiones/:revision` | lectura de una versión |
| `GET /api/v1/configuracion/usuarios` | `configuracion.usuarios` (lectura) |
| `POST .../usuarios/:id/estado` | `cambiarEstadoUsuario` |
| `POST .../usuarios/:id/roles` | `asignarRol` |
| `GET` y `POST .../invitaciones` | `invitarUsuario` |
| `POST .../invitaciones/:id/codigo` | `renovarCodigoInvitacion` |
| `POST .../invitaciones/:id/cancelacion` | `cancelarInvitacion` |
| `GET` y `POST .../roles`, `POST .../roles/:id` | `definirRol` |
| `POST .../personal`, `.../personal/:id` | `guardarPersonal` |
| `POST .../sedes`, `.../sedes/:id` | `guardarSede` |
| `GET` y `POST .../catalogos/:clave` y `/:id` | `guardarElementoCatalogo` |
| `GET .../avisos/reglas`, `POST .../avisos/reglas/:kind` | `guardarReglaAviso` |
| `GET .../auditoria` | `auditoria.leer` |
| `GET /api/v1/catalogos-tecnicos/:clave`, `GET /api/v1/usuarios-activos` | usuario interno con permiso de laboratorio |
| `GET /api/v1/avisos`, `POST /api/v1/avisos/lectura` | `marcarAvisosLeidos` |
| `POST /api/v1/archivos`, `GET /api/v1/archivos`, `GET /api/v1/archivos/:id/contenido`, `POST /api/v1/archivos/:id/descarga`, `POST /api/v1/archivos/:id/retiro` | `subirArchivo`, `retirarArchivo` |
| `GET /api/v1/cuenta` | sesión válida |
| `POST /api/v1/cuenta/perfil`, `/cuenta/preferencias`, `/cuenta/sesiones/cierre` | `guardarPerfilPropio`, `guardarPreferenciasPersonales`, `cerrarOtrasSesiones` |

Los comandos de la misma familia en `.../listas-precios`, `.../precios`, `.../precios/retiro` y `.../facultades/pago-manual` pertenecen a Finanzas.

## 4. Modelo de datos

### 4.1 Configuración, catálogos, sedes y personal

```mermaid
classDiagram
  class settings_versions {
    +text scope
    +bigint revision
    +jsonb payload
    +uuid actor_id
    +uuid operation_id
    +text reason
  }
  class settings_current {
    +text scope
    +bigint revision
  }
  class tech_catalog_items {
    +text catalog_key
    +text code
    +text label
    +int ordinal
    +jsonb attributes
    +boolean active
    +bigint revision
  }
  class sites {
    +uuid id
    +text name
    +bigint revision
  }
  class staff_members {
    +uuid id
    +uuid user_id
    +text name
    +bigint revision
  }
  class user_profiles {
    +uuid user_id
    +text position
    +text phone
    +text contact_email
    +bigint revision
  }
  class user_preferences {
    +uuid user_id
    +jsonb payload
    +bigint revision
  }
  class audit_entries {
    +text module
    +text entity
    +uuid entity_id
    +text action
    +jsonb data
  }
  <<appendOnly>> settings_versions
  <<appendOnly>> audit_entries
  settings_current "1" --> "*" settings_versions : apunta a la última
  staff_members "*" --> "0..1" users : vínculo opcional
  users "1" --> "0..1" user_profiles : contacto
  users "1" --> "0..1" user_preferences : preferencias
```

`staff_members.user_id` es opcional y no concede permisos. `guard_master_revision` exige revisión +1 exacta (409 `REVISION_CAMBIO`).

### 4.2 Usuarios, roles e invitaciones

```mermaid
classDiagram
  class users {
    +uuid id
    +text display_name
    +boolean active
    +bigint auth_revision
  }
  class roles {
    +uuid id
    +text label
  }
  class role_permissions {
    +uuid role_id
    +text permission
    +text scope
    +uuid dentist_id
  }
  class user_roles {
    +uuid user_id
    +uuid role_id
  }
  class user_grants {
    +uuid user_id
    +text permission
    +text scope
  }
  class user_invitations {
    +uuid id
    +text email
    +text display_name
    +uuid_lista proposed_role_ids
    +boolean proposed_global_reception
    +text status
    +text code_hash
    +timestamptz code_expires_at
    +timestamptz linked_at
    +uuid linked_user_id
  }
  roles "1" --> "*" role_permissions : concede
  users "1" --> "*" user_roles : tiene
  roles "1" --> "*" user_roles : se asigna
  users "1" --> "*" user_grants : concesión directa
  user_invitations "*" --> "0..1" users : vinculada a
```

### 4.3 Avisos y archivos

```mermaid
classDiagram
  class notification_rules {
    +text kind
    +boolean panel
    +boolean email
    +text audience_permission
    +bigint revision
  }
  class notifications {
    +uuid id
    +text kind
    +text severity
    +text module
    +text title
    +text body
    +uuid audience_user_id
    +text audience_permission
  }
  class notification_reads {
    +uuid notification_id
    +uuid user_id
  }
  class notification_resolutions {
    +uuid notification_id
  }
  class notification_unread_marks {
    +uuid notification_id
    +uuid user_id
  }
  class attachments {
    +uuid id
    +text entity
    +uuid entity_id
    +text file_name
    +text media_type
    +bigint byte_size
    +text sha256
    +text visibility
    +text category
    +timestamptz withdrawn_at
    +text withdraw_reason
  }
  class attachment_contents {
    +uuid attachment_id
    +bytea content
  }
  class attachment_objects {
    +uuid attachment_id
    +text storage_target
    +text object_key
    +text version_id
    +bigint byte_size
    +text sha256
    +timestamptz verified_at
  }
  <<appendOnly>> notifications
  <<appendOnly>> attachment_objects
  notifications "1" --> "*" notification_reads : leída por
  notifications "1" --> "0..1" notification_resolutions : resuelta
  notifications "1" --> "*" notification_unread_marks : vuelta a no leída
  notification_rules "1" ..> "*" notifications : origen por kind
  attachments "1" --> "0..1" attachment_contents : en base
  attachments "1" --> "0..1" attachment_objects : en disco o S3
```

`attachments` es inmutable salvo un único retiro. El destino externo (`attachment_objects.storage_target`) es `disco` o `s3`; la clave empieza por `<laboratory_id>/`. Tope técnico por archivo: 73400320 bytes (70 MiB, migración 214; antes 60 MiB en la 049). El límite por extensión sale del ámbito `archivos.politica` y, si falta, el servidor responde 409 `CONFIGURACION_PENDIENTE`.

## 5. Estados

### 5.1 Invitación

```mermaid
stateDiagram-v2
  [*] --> pendiente : invitarUsuario
  pendiente --> pendiente : renovarCodigoInvitacion
  pendiente --> cancelada : cancelarInvitacion
  pendiente --> vinculada : aceptar invitación en el inicio de sesión
  cancelada --> [*]
  vinculada --> [*]
```

El código dura 72 h, se muestra una sola vez y solo se guarda su huella sha256. Un correo pendiente es único (409 `INVITACION_DUPLICADA`).

### 5.2 Versión de configuración por ámbito

```mermaid
stateDiagram-v2
  [*] --> sin_configurar
  sin_configurar --> revision_1 : guardarConfiguracion con expected_revision 0
  revision_1 --> revision_n : guardarConfiguracion con expected_revision vigente
  revision_n --> revision_n : guardarConfiguracion
```

Un ámbito `sin_configurar` hace que los módulos que lo exigen respondan 409 `CONFIGURACION_PENDIENTE`.

### 5.3 Archivo adjunto

```mermaid
stateDiagram-v2
  [*] --> vigente : subirArchivo
  vigente --> retirado : retirarArchivo con motivo
  retirado --> [*]
```

### 5.4 Aviso por usuario

```mermaid
stateDiagram-v2
  [*] --> no_leido : notify en el comando del módulo
  no_leido --> leido : marcarAvisosLeidos leido true
  leido --> no_leido : marcarAvisosLeidos leido false
  no_leido --> resuelto : el módulo lo resuelve
  resuelto --> no_leido : marca propia de no leído
```

## 6. Secuencias

### 6.1 Guardar configuración de un ámbito

```mermaid
sequenceDiagram
  participant N as Navegador
  participant A as ajustes.js
  participant DB as PostgreSQL
  N->>A: POST /api/v1/configuracion/ajustes/:scope con expected_revision, payload y reason
  A->>A: sesión y CSRF (401 o 403)
  A->>A: esquema del ámbito (422 DATOS_INVALIDOS)
  A->>A: permiso de escritura del ámbito (403 NO_AUTORIZADO)
  A->>DB: leer settings_current FOR UPDATE
  alt expected_revision distinta
    A-->>N: 409 REVISION_CAMBIO
  else regla apagarExige sin permiso
    A-->>N: 403 APAGAR_REGLA_NO_AUTORIZADO
  else bien
    A->>DB: insertar settings_versions y avanzar settings_current
    A->>DB: audit_entries configuracion_guardada
    A-->>N: 200 con operation_id y revision
  end
```

### 6.2 Invitar a un usuario y aceptar la invitación

```mermaid
sequenceDiagram
  participant AD as Administración
  participant C as configuracion.js
  participant DB as PostgreSQL
  participant O as oidc.js
  AD->>C: POST /api/v1/configuracion/invitaciones
  C->>DB: leer accesos.politica
  alt invitar_usuarios no es true
    C-->>AD: 409 INVITACIONES_DESHABILITADAS
  else rol inexistente
    C-->>AD: 422 ROL_INEXISTENTE
  else rol con permisos protegidos
    C-->>AD: 403 PERMISO_PROTEGIDO
  else correo ya pendiente
    C-->>AD: 409 INVITACION_DUPLICADA
  else bien
    C->>DB: admin_issue_invitation_code
    C-->>AD: código de un solo uso
  end
  AD->>O: entrega el código a la persona
  O->>DB: POST /auth/invitacion y accept_user_invitation
  alt código inválido
    O-->>AD: 400 INVITACION_INVALIDA
  else código vencido
    O-->>AD: 410 INVITACION_VENCIDA
  else identidad ya vinculada
    O-->>AD: 409 IDENTIDAD_YA_VINCULADA
  else bien
    O->>DB: user_identities, user_roles y estado vinculada
  end
```

### 6.3 Subir y descargar un archivo

```mermaid
sequenceDiagram
  participant N as Navegador
  participant AR as archivos.js
  participant ST as almacenamiento
  participant DB as PostgreSQL
  N->>AR: POST /api/v1/archivos con Idempotency-Key
  AR->>AR: permiso de subida de la entidad (403)
  AR->>AR: tipo y firma (415 TIPO_NO_ADMITIDO o 422 CONTENIDO_NO_COINCIDE)
  AR->>AR: límite del ámbito archivos.politica
  alt falta el límite
    AR-->>N: 409 CONFIGURACION_PENDIENTE
  else supera el límite
    AR-->>N: 413 ARCHIVO_DEMASIADO_GRANDE
  else destino externo caído
    AR-->>N: 503 ALMACENAMIENTO_NO_DISPONIBLE
  else bien
    AR->>ST: guardar objeto en disco o S3
    AR->>DB: attachments y attachment_objects
    AR-->>N: 201 con attachment_id y sha256
  end
  N->>AR: GET /api/v1/archivos/:id/contenido
  AR->>AR: autorizar de nuevo por la entidad dueña
  alt archivo retirado
    AR-->>N: 410 ARCHIVO_RETIRADO
  else huella distinta
    AR-->>N: 503 INTEGRIDAD_ARCHIVO
  else bien
    AR-->>N: contenido
  end
```

## 7. Decisiones y pendientes

- El permiso `configuracion.usuarios` solo se concede directo por el dueño de la base (`instalar`); ningún rol lo incluye.
- `instalar.js` deja `accesos.politica = {invitar_usuarios: true, verificacion_automatica: false}`.
- Roles propuestos (`roles-propuestos.js`): administracion, coordinacion, tecnico, calidad, almacen, logistica, finanzas, direccion (sin `nomina.politica` ni `finanzas.politica_pagos_manuales`), recepcion y pagos_costos, entre otros. La lista completa no se transcribió aquí.
- Una persona con `ordenes.crear` en alcance laboratorio recibe su contexto de recepción global al consultar `GET /order-contexts` (migración 215).
- Los avisos no envían correo en este entorno: `email` es solo preferencia. Los avisos pueden dirigirse a una persona o excluir a una o dos (migraciones 065, 066 y 068).
- Preferencias personales (tema, idioma, zona horaria, atajos): se guardan pero la interfaz aún no las aplica (pendiente según el código).
- `cerrarOtrasSesiones` revoca solo las sesiones del ERP; la sesión de Keycloak no se cierra desde aquí (pendiente).
- Destino de archivos: `ERP_ARCHIVOS_PROVEEDOR` admite `bytea`, `s3` o `disco`; solo uno de los externos a la vez.
- No confirmado en el código leído: la lista exacta de claves de `src/ajustes/*.js` por módulo más allá de los títulos, y el comportamiento interno de los componentes del frontend.

## 8. Fuentes

- `production-board-v2/apps/api/src/modulos/`: `configuracion.js`, `ajustes.js`, `catalogos.js`, `cuenta.js`, `avisos.js`, `archivos.js`.
- `production-board-v2/apps/api/src/`: `ajustes/` (`index.js`, `base.js`, `dentistas.js`, `destajo.js`, `equipos.js`, `finanzas.js`, `inteligencia.js`, `inventarios.js`, `logistica.js`), `roles-propuestos.js`, `dominio/almacenamiento-archivos.js`, `instalar.js`, `comun.js`.
- `production-board-v2/apps/web/src/components/configuracion/` (solo nombres de archivos).
- Migraciones: 019, 020, 049, 057, 065, 066, 068, 071, 098, 188, 214, 215.
