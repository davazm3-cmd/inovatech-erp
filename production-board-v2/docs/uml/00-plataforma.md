# 00 · Plataforma — diseño UML

Estado del código: origin/dev 65353c0 (2026-10-25)

## 1. Propósito y alcance

La plataforma es el núcleo transversal que usan todos los módulos del ERP (un laboratorio por instalación):

- Registro de módulos y rutas base (`apps/api/src/app.js`).
- Sesión OIDC con Keycloak (`oidc.js`) y seguridad HTTP (`security.js`: cookie, CSRF por `Origin` y `x-csrf-token`).
- Comandos con idempotencia (`commands.js`, `commandRoute` en `comun.js`) y lecturas con corte consistente (`consultas-lectura.js`, `cola-consultas.js`).
- Privilegios mínimos de base de datos (`runtime-privileges.js`, `src/privilegios/NNN_*.js`).
- Outbox de eventos (`dispatcher.js`).
- Configuración del proceso (`config.js`), laboratorio único (`laboratorio.js`), cuenta del sistema (`usuario-sistema.js`).
- Migración e instalación (`migrate.js`, `instalar.js`) y conexiones (`conexiones.js`).

Fuera de alcance: reglas de cada módulo (ver `01` a `09`) y la configuración funcional (ver `09-configuracion.md`).

## 2. Casos de uso

```mermaid
flowchart LR
  U([Usuario interno])
  D([Dentista del portal])
  A([Administrador])
  O([Dueño de la base])
  S([Planificador del sistema])
  U --> C1(Iniciar sesión OIDC)
  D --> C1
  D --> C2(Aceptar invitación)
  U --> C3(Ejecutar un comando idempotente)
  U --> C4(Leer una lista con corte y cursor)
  U --> C5(Cerrar sesión)
  A --> C6(Reintentar un evento en cuarentena)
  O --> C7(Migrar la base)
  O --> C8(Instalar el laboratorio)
  S --> C9(Publicar eventos del outbox)
  C2 --> C1
```

## 3. Componentes

```mermaid
flowchart TB
  subgraph Navegador
    P["«page» SPA React"]
  end
  subgraph API["API Fastify"]
    APP["«route» app.js registro de módulos"]
    OIDC["«route» oidc.js /auth/*"]
    SEC["«domain» security.js cookie y CSRF"]
    CMD["«domain» commands.js runCommand"]
    CR["«domain» comun.js commandRoute y readRoute"]
    LEC["«domain» consultas-lectura.js"]
    COLA["«domain» cola-consultas.js"]
    RP["«domain» runtime-privileges.js"]
    DIS["«domain» dispatcher.js outbox"]
    CON["«domain» conexiones.js"]
    MOD["«route» modulos/*.js"]
  end
  subgraph Util["Procesos de operación"]
    MIG["«domain» migrate.js"]
    INS["«domain» instalar.js"]
  end
  subgraph DB["PostgreSQL"]
    F1["«db function» single_laboratory"]
    F2["«db function» retry_quarantined_event"]
    F3["«db function» schema_migrations_applied"]
    T["tablas: operations, sessions, business_events"]
  end
  KC["Keycloak"]
  P --> APP
  APP --> OIDC
  APP --> MOD
  MOD --> CR
  CR --> CMD
  CR --> LEC
  LEC --> COLA
  CMD --> SEC
  OIDC --> SEC
  OIDC --> KC
  CMD --> T
  LEC --> T
  DIS --> T
  DIS --> F2
  CON --> T
  MIG --> RP
  INS --> RP
  MIG --> F3
  INS --> F1
```

## 3.1 Despliegue

```mermaid
flowchart LR
  NAV["Navegador"]
  subgraph Servidor
    API["API Fastify + SPA"]
    ARCH["Almacén de archivos disco o S3"]
  end
  subgraph PG["PostgreSQL"]
    OWN["rol innovatech_owner migra instala audita"]
    RT["rol innovatech_api runtime mínimo"]
  end
  KC["Keycloak"]
  NAV -->|HTTPS cookie HttpOnly| API
  NAV -->|redirección OIDC| KC
  API -->|OIDC code y token| KC
  API -->|conexión innovatech_api| RT
  MIGR["migrate.js e instalar.js"] -->|conexión innovatech_owner| OWN
  API -->|subir y leer objetos| ARCH
```

## 4. Modelo de datos

### 4.1 Identidad, permisos y laboratorio

```mermaid
classDiagram
  class laboratory_context {
    +uuid laboratory_id
    +text environment
  }
  class users {
    +uuid id
    +text display_name
    +boolean active
    +bigint auth_revision
    +text system_kind
  }
  class user_identities {
    +text issuer
    +text subject
    +uuid user_id
  }
  class sessions {
    +text token_hash
    +text csrf_token
    +timestamptz expires_at
    +boolean revoked
    +text second_factor
  }
  class oidc_attempts {
    +text state
    +text nonce
    +text verifier
    +timestamptz expires_at
    +text invitation_code_hash
  }
  class permissions {
    +text code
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
    +uuid dentist_id
  }
  class dentists {
    +uuid id
  }
  class user_dentist_links {
    +uuid user_id
    +uuid dentist_id
  }
  laboratory_context "1" --> "*" users : contiene
  users "1" --> "*" user_identities : se vincula
  users "1" --> "*" sessions : abre
  users "1" --> "*" user_roles : tiene
  roles "1" --> "*" user_roles : asigna
  roles "1" --> "*" role_permissions : concede
  permissions "1" --> "*" role_permissions : define
  users "1" --> "*" user_grants : concesión directa
  users "1" --> "*" user_dentist_links : representa
  dentists "1" --> "*" user_dentist_links : es representado
```

`scope` toma `laboratorio`, `dentista` o `solicitante_vinculado`; la restricción exige `dentist_id` solo cuando `scope = 'dentista'`. El permiso `configuracion.usuarios` es protegido: solo se concede directo por el dueño de la base (`instalar`), nunca por rol.

### 4.2 Idempotencia, outbox, configuración y auditoría

```mermaid
classDiagram
  class commands {
    +text name
  }
  class operations {
    +uuid actor_id
    +uuid operation_id
    +text command
    +text request_hash
    +text status
    +int http_status
    +jsonb result
  }
  class business_events {
    +bigint sequence
    +text type
    +jsonb content
    +timestamptz published_at
    +int attempt_count
    +text last_error
    +timestamptz quarantined_at
    +timestamptz next_attempt_at
  }
  class event_deliveries {
    +uuid event_id
    +text consumer
    +text outcome
  }
  class event_retries {
    +uuid event_id
    +uuid operation_id
  }
  class event_resolutions {
    +uuid event_id
  }
  class settings_versions {
    +text scope
    +bigint revision
    +jsonb payload
    +uuid actor_id
    +text reason
  }
  class settings_current {
    +text scope
    +bigint revision
  }
  class audit_entries {
    +text module
    +text entity
    +uuid entity_id
    +text action
    +jsonb data
  }
  class schema_migrations {
    +text name
    +text sha256
  }
  commands "1" --> "*" operations : nombra
  operations "1" --> "*" audit_entries : deja rastro
  operations "1" --> "*" settings_versions : crea
  settings_current "1" --> "1" settings_versions : apunta
  business_events "1" --> "*" event_deliveries : entrega
  business_events "1" --> "*" event_retries : reintento
  business_events "1" --> "*" event_resolutions : resolución
  <<appendOnly>> settings_versions
  <<appendOnly>> audit_entries
  <<appendOnly>> event_deliveries
  <<appendOnly>> event_retries
```

Notas:

- PK de `operations`: `(laboratory_id, actor_id, operation_id)`. Con `status` nulo la operación está reservada; un trigger diferido (`terminal_operation`) exige resultado terminal (`confirmed` o `rejected`) al cerrar la transacción, y `protect_operation` impide editarlo después.
- `settings_current` solo avanza de uno en uno (`guard_settings_pointer`).
- `business_events` es append-only con excepciones controladas (publicación, intentos, cuarentena).

## 5. Estados

### 5.1 Operación idempotente

```mermaid
stateDiagram-v2
  [*] --> reservada : runCommand reserva operation_id
  reservada --> confirmed : execute termina bien
  reservada --> rejected : ApiError de negocio o autorización
  confirmed --> [*]
  rejected --> [*]
```

### 5.2 Evento del outbox

```mermaid
stateDiagram-v2
  [*] --> pendiente : comando inserta business_events
  pendiente --> publicado : consumidor responde bien
  pendiente --> reintento : fallo, attempt_count + 1 y next_attempt_at
  reintento --> publicado : consumidor responde bien
  reintento --> reintento : fallo antes de maxAttempts
  reintento --> cuarentena : attempt_count llega a maxAttempts
  pendiente --> cuarentena : attempt_count llega a maxAttempts
  cuarentena --> pendiente : reintentarEvento
  publicado --> [*]
```

Reglas leídas en `dispatcher.js`: toma eventos con `published_at IS NULL AND quarantined_at IS NULL` con `FOR UPDATE SKIP LOCKED`, de uno en uno por transacción; `maxAttempts` por defecto 5; espera `2^intento × 10 s`; los errores transitorios (`40001`, `40P01`, `55P03`, `57P01` a `57P03`, `53300`, `08xxx`) no cuentan como intento y `statement_timeout` (`57014`) sí; al entrar en cuarentena emite el aviso `inventario.evento_cuarentena`. El tipo `material_surtido` está diferido.

### 5.3 Sesión

```mermaid
stateDiagram-v2
  [*] --> intento_oidc : GET /auth/login guarda state y nonce
  intento_oidc --> activa : GET /auth/callback valida y crea sessions
  intento_oidc --> [*] : vence o es inválido
  activa --> revocada : POST /auth/logout o cerrarOtrasSesiones
  activa --> vencida : expires_at o inactividad
  revocada --> [*]
  vencida --> [*]
```

## 6. Secuencias

### 6.1 Comando completo

```mermaid
sequenceDiagram
  participant N as Navegador
  participant R as commandRoute
  participant C as runCommand
  participant DB as PostgreSQL
  N->>R: POST ruta con cookie, Origin, x-csrf-token e Idempotency-Key
  R->>R: preautorizar sesión (401 SESION_REQUERIDA)
  R->>R: CSRF y Origin (403 CSRF_INVALIDO)
  R->>R: validar params y cuerpo (400 o 422 DATOS_INVALIDOS)
  R->>C: runCommand
  C->>DB: BEGIN y reservar operations
  alt misma clave y mismo hash con resultado terminal
    DB-->>C: resultado guardado
    C-->>N: repite http_status y result
  else misma clave y otro hash
    C-->>N: 409 OPERACION_REUTILIZADA
  end
  C->>C: autorizar sin locks (403 NO_AUTORIZADO)
  C->>DB: SAVEPOINT business y execute
  C->>C: autorizar de nuevo con FOR SHARE
  alt la revision esperada no coincide
    C-->>N: 409 REVISION_CAMBIO
  else falta política
    C-->>N: 409 CONFIGURACION_PENDIENTE
  else éxito
    C->>DB: operations.status = confirmed y COMMIT
    C-->>N: http_status y result reproducible
  end
```

Reintento automático ante `40P01` y `40001`, hasta 3 veces.

### 6.2 Lectura con corte consistente

```mermaid
sequenceDiagram
  participant N as Navegador
  participant R as readRoute
  participant L as consultas-lectura
  participant DB as PostgreSQL
  N->>R: GET ruta con cookie y cursor opcional
  R->>R: sesión válida (401 SESION_REQUERIDA)
  R->>R: permiso (403 NO_AUTORIZADO)
  R->>R: validar query (400 DATOS_INVALIDOS)
  R->>DB: BEGIN REPEATABLE READ READ ONLY
  R->>L: construir o reanudar el corte
  alt cursor de un corte vencido
    L-->>N: 409 CONSULTA_VENCIDA
  else cambió la autorización
    L-->>N: 409 AUTORIZACION_CAMBIO
  else recurso inexistente
    L-->>N: 404 NO_ENCONTRADO
  else bien
    L->>DB: leer bloque (50) en read_queries y read_query_items
    L-->>N: página y cursor opaco
  end
```

El corte vive 5 minutos, con máximo 3 por actor y recurso; la limpieza de vencidos corre cada 30 s por proceso.

### 6.3 Inicio de sesión OIDC

```mermaid
sequenceDiagram
  participant N as Navegador
  participant A as oidc.js
  participant K as Keycloak
  participant DB as PostgreSQL
  N->>A: GET /auth/login
  A->>DB: insertar oidc_attempts (state, nonce, verifier)
  A-->>N: redirige a Keycloak
  N->>K: autenticación
  K-->>N: redirige a /auth/callback con code
  N->>A: GET /auth/callback
  A->>K: intercambia code y valida el id_token
  alt Keycloak no responde
    A-->>N: 503 PROVEEDOR_IDENTIDAD_NO_DISPONIBLE
  else issuer y subject sin usuario
    A-->>N: 403 IDENTIDAD_NO_VINCULADA
  else state o nonce inválidos
    A-->>N: 400 OIDC_INVALIDO
  else bien
    A->>DB: insertar sessions (token_hash, csrf_token)
    A-->>N: cookie HttpOnly innovatech_session
  end
```

Con invitación (`/auth/invitacion`): `400 INVITACION_INVALIDA`, `410 INVITACION_VENCIDA`, `409 IDENTIDAD_YA_VINCULADA`.

## 7. Decisiones y pendientes

- Un laboratorio por instalación: `laboratory_context` es único, lo valida el servidor y nunca se confía en un id del navegador.
- Roles de base: `innovatech_owner` migra, instala y audita; `innovatech_api` es el runtime mínimo (creado sin contraseña en la 001; `migrate.js` le fija el verificador SCRAM de `DB_PASSWORD`). El contrato de privilegios es explícito (`runtime-privileges.js` más un archivo por migración en `src/privilegios/`) y se comprueba antes y después de migrar e instalar.
- `migrate.js` toma el bloqueo consultivo `pg_advisory_xact_lock(7130301)`, registra `schema_migrations(name, sha256)` y, tras migrar, completa las reglas de aviso faltantes y la cuenta del sistema.
- `instalar.js` no carga datos de ejemplo: crea el laboratorio, los roles propuestos, el administrador y la política inicial `accesos.politica`.
- La cuenta «Sistema (planificador)» (`users.system_kind = 'planificador'`) no tiene sesión ni roles.
- Pendiente (no confirmado en el código leído): valor exacto del vencimiento de sesión en la tabla `sessions` fuera de `expires_at`, y el detalle completo de `second_factor`.
- El correo de avisos es solo preferencia: este entorno no envía correo.

## 8. Fuentes

- `production-board-v2/apps/api/src/`: `app.js`, `oidc.js`, `security.js`, `commands.js`, `comun.js`, `runtime-privileges.js`, `dispatcher.js`, `config.js`, `laboratorio.js`, `usuario-sistema.js`, `instalar.js`, `migrate.js`, `conexiones.js`, `consultas-lectura.js`, `cola-consultas.js`.
- `production-board-v2/apps/api/src/privilegios/` (cabecera de la 020).
- Migraciones: 001, 006, 009 a 011, 019, 020, 056, 057, 058, 078, 082, 098, 188, 214, 215.
- `production-board-v2/docs/ERP-DISENO.md` §3 y `docs/ERP-GUIA-MODULOS.md` §2.
