---
status: migrated
fecha: 2026-11-27
fuente: commit b52b470 (rama dev), ingeniería inversa de production-board-v2
modulo: 19-plataforma (núcleo transversal: laboratorio único, sesión, OIDC, CSRF, comandos idempotentes, lecturas por corte, carga de módulos, bitácora, identidad de base y privilegios, migrador, instalador, planificador, despachador, límites, versión y salud, despliegue, herramientas de desarrollo, cascarón web)
estado_lectura: "Completada 2026-11-27: lectura completa y contraste con 11-27"
---

# Spec migrada: Plataforma

Completada 2026-11-27: lectura completa y contraste con 11-27.

Todas las rutas son relativas a `production-board-v2/` salvo las que empiezan por `../docs/` (documentos del repositorio) y las citas `origin/<rama>:<ruta>:<línea>`. Las citas `ruta:línea` se comprobaron contra el commit `b52b470` de `origin/dev`: que el archivo y la línea existan y que digan lo afirmado. Las fuentes que aún no están en `dev` se citan como `origin/<rama>:<ruta>:<línea>` con la nota «fuente aún no en dev», y solo cuando la fila no está ya en `../docs/PREGUNTAS-LABORATORIO.md` de `dev`. Esta spec describe lo que el código hace hoy; no fija reglas nuevas. Lo que el código no aclara va como duda (§9), no como requisito. No se copian valores de entorno ni credenciales de ejemplo. Prefijos: PLA-FR (requisitos), PLA-SC (criterios), PLA-D (dudas). `apps/api/src/` se abrevia en los textos como «la API» solo cuando la cita sigue al lado.

## 1. Resumen

- Núcleo en Fastify, `pg` y zod. 5976 líneas en los `*.js` de primer nivel de `apps/api/src/`; 72 archivos en `apps/api/src/modulos/`; 222 migraciones en `apps/api/migrations/` (numeradas de la 001 a la 232, con huecos); 154 archivos de contrato de privilegios en `apps/api/src/privilegios/` (de la 019 a la 232).
- Una instalación es un laboratorio. El id sale de la tabla `laboratory_context` (exactamente una fila), nunca del navegador (`apps/api/src/laboratorio.js:4-9`).
- La API es un BFF: el navegador nunca ve tokens del proveedor de identidad; la sesión es una cookie opaca y el CSRF va por `Origin` más `X-CSRF-Token`.
- Toda escritura pasa por `commandRoute`: idempotencia por `Idempotency-Key`, doble autorización, resultado terminal reproducible y marca de cambio. Las lecturas corren en REPEATABLE READ de solo lectura, con cortes de frescura.
- La API corre con un rol sin dominio sobre la base (`innovatech_api`). El migrador y el instalador corren como dueño (`innovatech_owner`) y comprueban que los privilegios del runtime coincidan con un contrato escrito a mano por migración.
- Hoy no hay seguridad por filas (RLS) en ninguna migración: el aislamiento por laboratorio depende de claves compuestas y filtros. **Sustituido por David (2026-11-30, DV-1130-04):** se adopta RLS en PostgreSQL; está por planear y construir (ver §9, PLA-D-08).

## 2. Actores

- Persona con sesión: usuario del laboratorio, autorizado por permisos y alcance (`laboratorio`, `dentista`, `solicitante_vinculado`).
- Administrador de la instalación: primer usuario, creado por el instalador con el permiso protegido `configuracion.usuarios` (`apps/api/src/instalar.js:72`).
- Cuenta «Sistema (planificador)»: actor de las tareas periódicas; inactiva, sin roles y sin inicio de sesión (`apps/api/src/usuario-sistema.js:10-24`).
- Operador de infraestructura: corre migrador, instalador, vinculación de identidad, respaldo, restauración y sincronización (herramientas, no pantallas).
- Proveedor de identidad (Keycloak): autentica; no concede permisos.

## 3. Escenarios

- E1 Arranque limpio: migrar, instalar, arrancar; `GET /api/v1/version` responde la huella y la última migración.
- E2 Reintento del navegador: el mismo comando con la misma clave tras un corte devuelve el resultado guardado.
- E3 Nueva migración con permisos: se agrega `apps/api/src/privilegios/<nnn>_<tema>.js` en el mismo cambio; sin él, el migrador rechaza.
- E4 Persona dada de baja: su sesión deja de valer en la siguiente petición porque `u.active` forma parte de la condición (`apps/api/src/security.js:12-17`).
- E5 Planificador encendido por dos instancias: una sola ejecuta la ventana.
- E6 Inicio de sesión con invitación: la persona abre `/auth/invitacion#código`, el código se consume una sola vez y se vincula su cuenta al proveedor (`apps/api/src/oidc.js:243-278`).
- E7 Proveedor de identidad caído: las sesiones abiertas siguen valiendo; el inicio de sesión responde 503 `PROVEEDOR_IDENTIDAD_NO_DISPONIBLE` (`apps/api/src/oidc.js:75-118`).
- E8 Cambio de proveedor de la cuenta: el dueño reemplaza la identidad con `vincular-identidad.js`, que revoca las sesiones y deja auditoría (`apps/api/src/vincular-identidad.js:19-55`).

## 4. Requisitos

### 4.1 Laboratorio único y entorno
- PLA-FR-001: `APP_ENV` es obligatorio y solo admite `desarrollo` o `produccion`; sin valor por omisión. Node debe ser 22 exacto y las variables retiradas `APP_MODE`, `APP_PROFILE` y `APP_H021_DATABASE` hacen fallar el arranque (`apps/api/src/config.js:126-131`).
- PLA-FR-002: en `desarrollo` todo se liga a 127.0.0.1 y la base se restringe a una base local de desarrollo (`apps/api/src/config.js:56`, `:66`); en `produccion` son obligatorios `DB_HOST`, `DB_NAME`, `DB_PASSWORD` y las variables `OIDC_*`, el origen y el emisor OIDC exigen https, `DB_SSL` vale `require` por omisión y admite `disable`, y solo `DB_SSL_CA` exige `require`; `API_HOST` y `API_PORT` sí tienen valor por omisión (`apps/api/src/config.js:72-90`).
- PLA-FR-003: al arrancar se resuelve el laboratorio: debe existir exactamente una fila en `laboratory_context`, coincidir con el id configurado (si lo hay) y tener el mismo `environment`; si no, la API no arranca (`apps/api/src/laboratorio.js:4-9`; `apps/api/src/config.js:61` deja `labId: null` por omisión).
- PLA-FR-004: todas las tablas llevan clave compuesta `(laboratory_id, id)` (`production-board-v2/docs/ERP-GUIA-MODULOS.md:22`); la autorización y las lecturas filtran por el `labId` del servidor.
- PLA-FR-005: no hay autoservicio de laboratorios ni selector: no se encontró ninguna ruta que cree o elija laboratorio (búsqueda en la lista de rutas de `apps/api/src/app.js` y de `apps/api/src/modulos/`; ver `tasks.md`).
- PLA-FR-006: la zona horaria por omisión es `America/Mexico_City` y la API no arranca si la zona configurada no es válida (`apps/api/src/config.js:16`; `apps/api/src/app.js:135`).
- PLA-FR-007: pool de 20 conexiones, tiempo de conexión y sentencia acotados, JIT apagado (`apps/api/src/config.js:66-67`, `:88-89`). No hay tope de memoria ni de CPU (`../AGENTS.md`, «Rendimiento»).
- PLA-FR-008: `ERP_ALTA_CLASICA` solo admite el valor `pruebas`; cualquier otro valor se rechaza (`apps/api/src/config.js:118-122`).

### 4.2 Sesión, cookie y CSRF
- PLA-FR-010: la sesión es la cookie `innovatech_session`, `HttpOnly`, `SameSite=Lax`, `Secure` salvo en desarrollo y sin `maxAge` (de navegador); el token se guarda como huella sha256 (`apps/api/src/oidc.js:224-230`; la huella es `digest` en `apps/api/src/security.js:2`).
- PLA-FR-011: las sesiones nuevas guardan `expires_at='infinity'`: no vencen por tiempo ni por inactividad, ni se limpian (`apps/api/src/oidc.js:225-227`; `apps/api/src/security.js:12-17`). Una sesión es vigente si su huella coincide, es del laboratorio, no está revocada, el usuario está activo y `expires_at > now()`.
- PLA-FR-012: cada petición a `/api/` con cookie refresca `last_seen_at` en una sola sentencia; con cookie vencida o revocada cualquier ruta de `/api/`, también las públicas, responde 401 (`apps/api/src/app.js:143`).
- PLA-FR-013: autorización por permisos (`user_grants`, `role_permissions`) y vínculos con dentistas; alcances `laboratorio`, `dentista` y `solicitante_vinculado`.
- PLA-FR-014: toda escritura exige `Origin` igual al configurado y `X-CSRF-Token` igual al de la sesión, en tiempo constante; si no, 403 `CSRF_INVALIDO` (`apps/api/src/security.js:47-49`). El orden de rechazo es 401, 403, CSRF (`apps/api/src/comun.js:64-70`) y un gancho `preValidation` aplica el CSRF antes de validar el cuerpo (`apps/api/src/app.js:147-150`).
- PLA-FR-015: `GET /api/v1/session` devuelve usuario, permisos, `csrf_token` y capacidades; `GET /api/v1/entorno` informa el entorno sin sesión (`apps/api/src/app.js:182`, `:229`).
- PLA-FR-016: los rechazos 401 y 403 dejan evento de seguridad en el registro por petición (`apps/api/src/app.js:155-171`).
- PLA-FR-017: Mi cuenta puede cerrar las demás sesiones del ERP del propio usuario; no cierra la del proveedor de identidad (pendiente declarado en el código) (`apps/api/src/modulos/cuenta.js:113-123`).

### 4.3 OIDC y proveedor de identidad
- PLA-FR-020: el inicio de sesión usa el flujo de código con `scope 'openid profile'`, `state`, `nonce` y PKCE S256; el intento se guarda 5 minutos en `oidc_attempts`, se consume una sola vez y viaja en la cookie `innovatech_oidc` de 300 segundos (`apps/api/src/oidc.js:155-160`, `:182`).
- PLA-FR-021: un fallo del retorno fuera de navegación responde 400 `OIDC_INVALIDO` y en navegación responde la página de recuperación con 400 (`apps/api/src/oidc.js:145-148`); la identidad se busca por `(issuer, sub)` y, si no está vinculada, 403 `IDENTIDAD_NO_VINCULADA`; los rechazos de invitación usan otros códigos: `INVITACION_INVALIDA` 400, `INVITACION_VENCIDA` 410 e `IDENTIDAD_YA_VINCULADA` 409 (`apps/api/src/oidc.js:139-144`, `:177-210`).
- PLA-FR-022: si la sesión nueva se abre, se revoca la sesión que el navegador presenta en la cookie `innovatech_session` (las demás sesiones del usuario quedan abiertas); en un portal gestionado con contextos suspendidos no se reabre sesión (`apps/api/src/oidc.js:220-222`).
- PLA-FR-023: el descubrimiento del proveedor es diferido; si falla, 503 `PROVEEDOR_IDENTIDAD_NO_DISPONIBLE` y las sesiones abiertas siguen valiendo; `/api/v1/salud` informa el estado del proveedor sin decidir con él su propio estado (`apps/api/src/oidc.js:75-118`; `apps/api/src/app.js:175-181`).
- PLA-FR-024: la invitación entra por `/auth/invitacion#código` (43 caracteres base64url, un solo uso, formulario de hasta 2048 bytes, `Origin` exigido); vence a las 72 horas según `code_expires_at` y una cuenta ya vinculada responde 409 `IDENTIDAD_YA_VINCULADA` (`apps/api/src/oidc.js:243-278`; texto en `:48-50`).
- PLA-FR-025: `POST /auth/logout` exige sesión y CSRF y responde 204; `GET /auth/salir` revoca la sesión con GET, sin CSRF, y redirige al proveedor (`apps/api/src/oidc.js:280-294`). **Decidido por David el 2026-11-30, DV-1130-02 (docs/DECISIONES-DISCREPANCIAS-SPEC.md): salir pasa a ser POST con CSRF, por construir.**
- PLA-FR-026: `vincular-identidad.js` es una herramienta del dueño que reemplaza la identidad de una cuenta, revoca sus sesiones, sube `auth_revision` y deja la auditoría `identidad_reemplazada`; no concede permisos (`apps/api/src/vincular-identidad.js:19-55`).
- PLA-FR-027: el tiempo de espera hacia el proveedor se lee de `config.oidcTimeoutPeticionSegundos`, clave que la configuración no define (solo `oidcTimeoutSegundos`), así que el valor efectivo es siempre el de respaldo (`apps/api/src/oidc.js:90`; ver §8, fila 9).
- PLA-FR-028: Keycloak (26.7.4, `deploy/railway/keycloak/Dockerfile:1`) viaja con el despliegue de Railway: el `realm.json` permite registro, aplica protección contra fuerza bruta y PKCE S256, y se importa solo al crear el realm; corre en una réplica (`deploy/railway/keycloak/realm.json`; `deploy/railway/keycloak/README.md:4-5`, `:11`).

### 4.4 Comandos idempotentes
- PLA-FR-030: `commandRoute` exige `Idempotency-Key` con formato UUID y valida el cuerpo con zod (`apps/api/src/comun.js:72-92`; el formato UUID, `:80`).
- PLA-FR-031: la operación se reserva en `operations(laboratory_id, actor_id, operation_id)` con el hash sha256 del comando y su cuerpo canónico; misma clave con otro contenido responde 409 `OPERACION_REUTILIZADA` (`apps/api/src/commands.js:60-62`, `:76-97`).
- PLA-FR-032: secuencia: autorizar sin bloqueo, reservar, volver a autorizar con bloqueo, ejecutar bajo SAVEPOINT; un rechazo de negocio se guarda como resultado terminal y se reproduce igual (`apps/api/src/commands.js:46-104`).
- PLA-FR-033: ante interbloqueo (40P01) o fallo de serialización (40001) se repite la transacción hasta 3 intentos; la clave cerrada sin ejecutarse responde `OPERACION_CERRADA`; `lock_timeout` de 5 s (`apps/api/src/commands.js:11-12`, `:38-42`, `:51`).
- PLA-FR-034: los comandos escriben marca en `health_changes` y anuncian el cambio antes del COMMIT y lo confirman después; seis comandos de consulta están exentos (`apps/api/src/commands.js:18`; `apps/api/migrations/096_marcas_lecturas_temporales.sql`). El autor de un cambio hecho por el planificador se registra como en LIS-30a (`apps/api/src/commands.js:104`).
- PLA-FR-035: las políticas de negocio son configuración versionada; sin versión vigente el comando responde 409 `CONFIGURACION_PENDIENTE` (`apps/api/src/comun.js:175-184`). Dinero y cantidades viajan como texto.
- PLA-FR-036: los comandos pueden dejar bitácora (`audit_entries`) y avisos con `audit(...)` y `notify(...)` (`apps/api/src/comun.js:189`, `:202`).
- PLA-FR-037: un error no clasificado de una petición HTTP sale como 503 `SERVICIO_NO_DISPONIBLE`, con una línea de error en stderr con el `request_id` (`apps/api/src/app.js:156`, `:169`); `ERROR_NO_CLASIFICADO` es el código del despachador de avisos para sus errores no clasificados (`apps/api/src/error-projection.js:17`, `:23-29`). No hay un catálogo cerrado de errores HTTP.

### 4.5 Lecturas por corte
- PLA-FR-040: las lecturas usan `readOnly` (REPEATABLE READ READ ONLY) y listas con cursores opacos ligados a ruta y filtros; un cursor con otros filtros responde 400 `CURSOR_INCOMPATIBLE` (`apps/api/src/comun.js:14-19`).
- PLA-FR-041: frescura por omisión: panel 60 s, reportes 900 s, listas 30 s, configurables con `ERP_FRESCURA_*_S` (`apps/api/src/config.js:111-112`).
- PLA-FR-042: cada cambio confirmado se anuncia por un emisor en memoria por pool para refrescar las lecturas registradas en `app.lecturasRefrescables` (`apps/api/src/cambios.js:1-34`; `apps/api/src/app.js:76-80`). Los refrescadores corren en REPEATABLE READ READ ONLY con conexiones propias y coalescen avisos (`apps/api/src/refrescador-lecturas.js`; `apps/api/src/refrescador-tablero.js`).
- PLA-FR-043: una consulta con corte conserva su versión 5 minutos, máximo 3 por actor y recurso; guarda el hash de autorización y, si el corte venció, responde `CONSULTA_VENCIDA`; una limpieza corre cada 60 s (`apps/api/src/consultas-lectura.js:6-94`; `apps/api/migrations/102_versiones_lectura.sql`; `apps/api/migrations/103_versiones_lectura_cola.sql`).
- PLA-FR-044: una cola serializa las consultas de una misma conexión, porque node-postgres no debe recibir otra consulta mientras ejecuta la anterior (`apps/api/src/cola-consultas.js:1-3`); no acota la concurrencia entre lecturas pesadas.
- PLA-FR-045: `health_changes` guarda solo altas; `health_record_change` y `health_record_truncate` se instalan por un bloque DO sobre las tablas con `laboratory_id`, salvo 5 excluidas (`apps/api/migrations/086_salud_revisiones.sql:6-67`). La migración 088 añade la huella de custodia.

### 4.6 Carga de módulos y rutas fijas
- PLA-FR-050: los módulos se descubren con `readdir` de `apps/api/src/modulos/`, solo nombres `^[a-z0-9_-]+\.js$`, en orden alfabético; cada uno exporta `registrar({app, pool, config, options})` o la carga falla con «Módulo sin registrar()» (`apps/api/src/app.js:34-42`).
- PLA-FR-051: además se registran de forma fija OIDC, órdenes, pagos manuales, resoluciones, surtido, recepción y consultas de eventos (`apps/api/src/app.js`, bloque de registros).
- PLA-FR-052: un módulo registra sus tareas periódicas con `registrarTareaPlanificador` (`apps/api/src/planificador.js:40-62`).

### 4.7 Bitácora y auditoría
- PLA-FR-060: la bitácora funcional es `audit_entries` (actor, operación, módulo, entidad, acción, datos) (`apps/api/src/comun.js:189`).
- PLA-FR-061: las tablas de seguimiento llevan disparadores `health_record_*` habilitados siempre (`ENABLE ALWAYS`); una tabla nueva con `laboratory_id` los recibe en su migración (`apps/api/migrations/086_salud_revisiones.sql:28` define `health_record_change`, `:63` y `:65` el `ENABLE ALWAYS`; `apps/api/migrations/088_salud_custodia.sql:160-163`).
- PLA-FR-062: si el registro está activo (`options.registro`), cada petición deja una línea JSON con `request_id`, sin cuerpo, cookies ni consulta (`apps/api/src/app.js:151-154`, gancho `onResponse`).
- PLA-FR-063: los históricos son de solo agregar (`immutable_record()`) y las revisiones optimistas responden 409 `REVISION_CAMBIO` (`production-board-v2/docs/ERP-GUIA-MODULOS.md:23-24`).
- PLA-FR-064: el manejador de errores deja en el registro un evento de seguridad por cada rechazo de sesión, permiso o CSRF (`csrf_rechazado`, `sesion_rechazada`, `permiso_rechazado`) (`apps/api/src/app.js:155-171`); el análisis con Semgrep y su cobertura incompleta se describen en `docs/ERP-AMENAZAS-STRIDE.md:29` (§3) y `:48`.

### 4.8 Identidad de base y frontera de privilegios
- PLA-FR-070: el migrador y el instalador trabajan solo sobre un destino autorizado; en desarrollo, 127.0.0.1, puerto distinto de 5432 y base `innovatech_erp_local*`; en producción esas bases se rechazan (`apps/api/src/database-identity.js:8-21`).
- PLA-FR-071: la base lleva marca de pertenencia y el historial `schema_migrations` con huella sha256 por migración; solo se acepta un prefijo íntegro. Errores: `DESTINO_NO_AUTORIZADO`, `PERTENENCIA_AUSENTE`, `PERTENENCIA_INCOMPATIBLE`, `HISTORIAL_INCOMPATIBLE` (`apps/api/src/database-identity.js:23-31`, `:59-131`).
- PLA-FR-072: al arrancar, la API compara el esquema con las migraciones del código mediante `schema_migrations_applied()` (migración 058): `ESQUEMA_PENDIENTE`, `ESQUEMA_INCOMPATIBLE` y `ESQUEMA_MAS_NUEVO` impiden el arranque (`apps/api/src/database-identity.js:36-57`).
- PLA-FR-073: `PERMISOS_INCOMPATIBLES` exige que `innovatech_api` no sea superusuario ni cree roles o bases, no tenga ACL por defecto ni pertenencia a otros roles, no sea dueño de la base, no tenga CREATE en `public` ni TEMPORARY, y que sus privilegios efectivos y disparadores coincidan con lo esperado (`apps/api/src/database-identity.js:138-251`).
- PLA-FR-074: lo esperado se transcribe a mano en un contrato por migración 019 en adelante, `apps/api/src/privilegios/<migración>.js`, con claves admitidas `table`, `columns`, `lockedUpdate`, `guardedBy` y `retira`; una clave desconocida lanza error y `retira` descuenta lo que una migración borra (`apps/api/src/runtime-privileges.js:20-38`, `:107-133`). Los contratos de las migraciones 001 a 018 viven dentro de `runtime-privileges.js`, en el objeto `LEGACY_RUNTIME_PRIVILEGES` (cubre 001, 002, 004, 006, 009 a 013, 015, 016 y 018) (`apps/api/src/runtime-privileges.js:52-98`).
- PLA-FR-075: la migración 001 crea `innovatech_api` sin contraseña y `deny_runtime_mutation`; la migración 020 protege la administración de accesos (`configuracion.usuarios` no se concede por rol y nadie se modifica a sí mismo) (`apps/api/migrations/001_*.sql:167-186`; `apps/api/migrations/020_*.sql:6-62`).
- PLA-FR-076: ninguna migración activa seguridad por filas; el código solo vigila que ninguna tabla la tenga encendida (`apps/api/src/dominio/salud-cache.js:52`; `apps/api/migrations/088_salud_custodia.sql:101`). **Decidido por David el 2026-11-30, DV-1130-04 (docs/DECISIONES-DISCREPANCIAS-SPEC.md): se adopta seguridad por filas (RLS) en PostgreSQL; la regla de la 088 (sin RLS, `NOT relrowsecurity`) queda superada y se corregirá con una migración nueva al construirla, por planear y construir.** El guardián `apps/api/src/dominio/salud-cache.js:52` exige hoy `NOT relrowsecurity` y no se edita en este PR.

### 4.9 Migrador
- PLA-FR-080: `migrate.js` corre como dueño, aplica en orden las migraciones pendientes, registra nombre y huella y toma un bloqueo consultivo (`7130301`) con `statement_timeout` de 120 s; verifica la frontera de privilegios antes y después (`apps/api/src/migrate.js:114-159`; bloqueo `:126`, tiempo `:121`).
- PLA-FR-081: fija la contraseña de `innovatech_api` con un verificador SCRAM-SHA-256 calculado en Node, en cada ejecución; la contraseña no viaja en texto ni vive en una migración; reintenta hasta 5 veces si otro migrador del clúster choca (`apps/api/src/migrate.js:13-28`, `:149-150`, `:163-174`).
- PLA-FR-082: tras migrar, en una base con laboratorio, completa lo de fábrica que falte: reglas de aviso (AUD-64), cuenta del sistema (AUD-121), terminaciones cervicales (219) y zonas de reparto (ESC-C4), con entrada en la bitácora; sin laboratorio no crea nada (`apps/api/src/migrate.js:39-109`, `:139-146`). No completa los ajustes de CAP-04: esos los fija solo `instalar` (ver §8, fila 8).
- PLA-FR-083: una migración ya aplicada no se edita; se corrige con una nueva (`../AGENTS.md`, «Migraciones»; huella en el historial, PLA-FR-071).

### 4.10 Instalador y semillas
- PLA-FR-090: `instalar.js` se niega si ya existe laboratorio; crea una sola vez, sin datos de ejemplo, el laboratorio, «Administración del laboratorio» y 9 roles propuestos, el primer administrador con su identidad OIDC, `configuracion.usuarios` directo, el contexto de pagos manuales, el ajuste `accesos.politica`, los ajustes CAP-04, el almacén «Bodega», el modo `orden_completa`, la cuenta del sistema, las reglas de aviso, las terminaciones, las zonas y la entrada `laboratorio_instalado` (`apps/api/src/instalar.js:25-33` lista lo que crea; `:44-122`; negativa en `:50`).
- PLA-FR-091: los roles propuestos son diez entradas en `ROLES`: Administración y nueve más (Coordinación, Técnico, Calidad, Almacén, Logística, Finanzas, Dirección, Atención a clientes, Pagos y costos); el laboratorio los ajusta (`apps/api/src/roles-propuestos.js:10-55`).
- PLA-FR-092: «Pagos y costos» agrupa cinco permisos; Dirección es Administración más «Pagos y costos» menos `finanzas.politica_pagos_manuales`, y trae la política de nómina; el Técnico no lee destajo (`apps/api/src/roles-propuestos.js:10-55`).
- PLA-FR-093: los valores de fábrica de CAP-04, las terminaciones y las zonas salen de `ajustes-fabrica.js`, `terminaciones-fabrica.js` y `zonas-fabrica.js` (`apps/api/src/ajustes-fabrica.js:7-25`; `apps/api/src/terminaciones-fabrica.js:8-17`; `apps/api/src/zonas-fabrica.js:10-17`).
- PLA-FR-094: `seed.js` carga datos de ejemplo solo en desarrollo (`apps/api/src/seed.js:24-82`).
- PLA-FR-095: el resto del personal entra por invitación desde Configuración; ninguna herramienta del dueño crea usuarios, salvo el primer administrador (`apps/api/src/instalar.js:34-35`).

### 4.11 Acceso del portal de clínica
- PLA-FR-100: el contexto de captura de una persona se lee de la base; si tiene varios vínculos, `VINCULO_MULTIPLE`; si falta la sucursal, `SUCURSAL_PENDIENTE`; el portal de independientes está apagado (`OPCION_NO_DISPONIBLE`); `orders.economy.read` es un permiso virtual (`apps/api/src/customer-access.js:14-134`).
- PLA-FR-101: la conexión inactiva del pool, la conexión en uso que se corta y el calentamiento de conexiones tienen registros de error propios (`pg-pool`, `pg-cliente-en-uso`, `pg-calentar`) (`apps/api/src/conexiones.js:6-47`).

### 4.12 Planificador y despachador
- PLA-FR-110: temporizador dentro de la API, apagado de fábrica; sin ajuste vigente, frecuencia ni tareas encendidas no corre. Estados: `apagado`, `sin_frecuencia`, `sin_tareas`, `sin_usuario_sistema`, `encendido`; frecuencia de 5 a 10080 minutos sin valor de fábrica (`apps/api/src/planificador.js:12-203`).
- PLA-FR-111: cada tarea tiene interruptor propio, apagado de fábrica; una revisión anterior a la migración 078 sigue corriendo tres tareas (`apps/api/src/planificador.js:40-62`; `apps/api/migrations/078_usuario_sistema_tareas_excedente_cxp.sql`).
- PLA-FR-112: corre a nombre de la cuenta del sistema; una ejecución por ventana, protegida por bloqueo consultivo sin espera (`pg_try_advisory_xact_lock`) y clave única en `scheduler_runs`; cada ejecución registra ok, omitida o error por tarea (`apps/api/src/planificador.js`).
- PLA-FR-113: las rutas del planificador exigen `configuracion.leer` o `configuracion.gestionar` y 409 `REVISION_CAMBIO` ante una revisión vieja; no rechazan `encendido=true` sin frecuencia (`apps/api/src/planificador.js:154-203`; ver §8, fila 7).
- PLA-FR-114: el despachador consume eventos `orden_enviada` y `material_surtido` (diferido) con `SKIP LOCKED`, 5 intentos, retroceso `2^n × 10 s` y cuarentena con aviso crítico; un cancelado por tiempo (57014) cuenta como intento (`apps/api/src/dispatcher.js:6-102`).

### 4.13 Límites, versión y salud
- PLA-FR-120: cuerpo máximo 256 KiB; archivos de hasta 70 MiB, con 413 `ARCHIVO_DEMASIADO_GRANDE` en el analizador (`apps/api/src/app.js:74`, `:157-160`). Los topes de la base están en 70 MiB (`apps/api/migrations/214_archivos_70mib.sql:1-12`).
- PLA-FR-121: el proxy del portal limita por IP: 2 subidas por minuto, 10 inicios de sesión por minuto (solo `GET`), 5 invitaciones por minuto y responde 429; cuerpo de 256 KB y 76 MB en la ruta exacta de archivos; CSP con hash y HSTS (`deploy/railway/web/default.conf.template:3-98`).
- PLA-FR-122: `GET /api/v1/salud` hace `SELECT 1` con tope de 2 s y responde 503 `BASE_NO_DISPONIBLE`; `GET /api/v1/version` devuelve `{huella, migracion}`; la huella son 12 caracteres del árbol de Git, con `+cambios` o `desconocida` (`apps/api/src/app.js:175-181`; `apps/api/src/huella.js:11-25`).
- PLA-FR-123: cabeceras de seguridad en toda respuesta: no-store, nosniff, CSP, X-Frame-Options, Referrer-Policy y CORP; HSTS solo en producción (`apps/api/src/app.js:138-140`).
- PLA-FR-124: `server.js` arranca despachador, planificador, refrescadores, registro y calentamiento de conexiones; si falla deja una línea `arranque_fallido` y sale con código 1 (`apps/api/src/server.js`).

### 4.14 Herramientas de desarrollo y CI
- PLA-FR-130: `npm run erp:sincronizar` deja ramas locales al día, el portal local en `dev` y Railway en `main`; `--revisar` solo informa, `--sin-railway` omite el despliegue; no fusiona ni migra Railway (`dev/erp/sincronizar.mjs:20-156`).
- PLA-FR-131: el arnés aislado nombra los casos `[a-z0-9_]{1,40}` y usa los puertos 3021-3029 y 3121-3129 y un Keycloak de pruebas en el 58092 (`dev/erp/entorno-prueba.mjs:56-169`).
- PLA-FR-132: la verificación aislada corre migrar, sembrar, privilegios, instalar y el migrador, con una sola prueba a la vez (`dev/erp/pruebas-aisladas.mjs`).
- PLA-FR-133: el respaldo y la restauración son herramientas a mano (`dev/erp/respaldo.mjs:18-48`; `dev/erp/restaurar.mjs:26-131`); no hay tarea programada (ver §8, fila 6).
- PLA-FR-134: el único flujo de CI es `.github/workflows/ci.yml` con los trabajos `api`, `aislado`, `migraciones`, `navegador`, `navegador-modulo-plan`, `navegador-modulo` y `volumen`; las suites del módulo las elige `dev/erp/suites-por-cambio.mjs`; `dev/erp/verificar-pr.mjs` y el gancho `.githooks/pre-push` corren la verificación local (`../.github/workflows/ci.yml`; `dev/erp/suites-por-cambio.mjs`).

### 4.15 Cascarón web
- PLA-FR-140: la web consulta `/api/v1/entorno` y `/api/v1/session`; los estados son `loading` (inicial), `anonymous`, `error` y `ready`; una sesión vencida abre el diálogo H-112 y el cierre usa POST seguido de la redirección a `/auth/salir` (`apps/web/src/lib/session.jsx:17-88`). **Decidido por David el 2026-11-30, DV-1130-02 (docs/DECISIONES-DISCREPANCIAS-SPEC.md): salir pasa a ser POST con CSRF, por construir.**
- PLA-FR-141: el cliente de la API marca la sesión por renovar con un 401, añade CSRF e `Idempotency-Key` a las escrituras y verifica con SHA-256 las descargas (`DESCARGA_INCOMPLETA`) (`apps/web/src/lib/api.js:24-168`).
- PLA-FR-142: los mensajes de error nunca muestran el código técnico (AUD-123) (`apps/web/src/lib/mensajesError.js:159-209`).
- PLA-FR-143: la entrada, la barra superior, el tablero inicial y la navegación son `apps/web/src/components/auth/LoginGate.jsx`, `apps/web/src/components/layout/TopBar.jsx`, `apps/web/src/pages/DashboardPage.jsx` y `apps/web/src/lib/navegacion.js`.

### 4.16 Pendientes de construir (respuestas del laboratorio sin implementar)
- PEND-19-001: **Pendiente de construir (decisión de David PLA-05, `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261030.md:31`; respuesta del laboratorio PLA-05, mismo archivo `:63`):** quitar de Mi cuenta las preferencias que no hacen nada (tema, idioma, zona horaria y atajos de teclado). Código parcial: `production-board-v2/apps/web/src/components/configuracion/MiCuenta.jsx:119-126` las sigue mostrando con un aviso ámbar «pendiente»; el esquema `atajos_teclado` y demás campos están en `production-board-v2/apps/api/src/modulos/cuenta.js:25`. La propia decisión la marca «solo documentada, sin construir». **Decidida 2026-11-28: CX-05, manda la respuesta (docs/DECISIONES-DISCREPANCIAS-SPEC.md); se construye en la rama fix/contradicciones-cx.**
- PEND-19-002: **Pendiente de construir (decisión de David PLA-06, `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261030.md:32`; respuesta del laboratorio PLA-06, mismo archivo `:64`):** «Cerrar otras sesiones» cierra también la sesión del proveedor de identidad, no solo las del ERP. Código parcial: `production-board-v2/apps/api/src/modulos/cuenta.js:113-126` solo ejecuta `UPDATE sessions SET revoked=true` y su comentario declara la sesión del proveedor «pendiente»; el cierre de la sesión actual sí llama al proveedor (`production-board-v2/apps/api/src/oidc.js:280-293`).
- PEND-19-003: **Pendiente de construir (decisión de David «Respaldos automáticos autorizados», `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261030.md:175`; D10-RESPALDOS, `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:111,357`; RESP-9.4, mismo archivo `:263`; ACC respaldo, `:199`):** respaldos automáticos de la base y de los archivos, con prueba de restauración, en el destino final (Railway y luego Amazon). Código parcial: solo los scripts manuales `production-board-v2/dev/erp/respaldo.mjs` y `restaurar.mjs` (`production-board-v2/package.json:32`, `erp:respaldo`) y el ensayo `production-board-v2/dev/erp/archivos/ensayar.mjs`; sin tarea programada ni simulacro registrado. Espera respuesta: dónde corre el respaldo programado y con qué servicio (tarea programada o servicio de pago, que exigen autorización explícita de David; PLA-D-09).
- PEND-19-004: **Pendiente de construir (respuesta del laboratorio ARR-05, corregida por N3 de David, `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:30`):** la carga inicial de existencias acepta Excel (artículo, almacén, cantidad, lote, caducidad y costo por artículo); no se construye una carga «solo con cantidades». Código parcial: `production-board-v2/apps/api/src/modulos/inventarios/carga-inicial.js:8-10,38` recibe solo CSV (`leerCsv`); precedente de Excel seguro en `production-board-v2/apps/api/src/dominio/xlsx-seguro.js` y `production-board-v2/apps/api/src/modulos/dentistas-importacion.js`. Espera respuesta: el archivo del laboratorio con lote, caducidad y costo. Pertenece también a Inventarios (`specs/15-inventarios`).
- PEND-19-005: **Pendiente de construir (respuesta del laboratorio ARR-04, `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:221`):** importar catálogo y precios desde Excel, después de C1. Código parcial: el botón «Importar Excel» de `production-board-v2/apps/web/src/components/configuracion/Precios.jsx:227-228` está deshabilitado («la importación de archivos Excel no está implementada»); la importación Excel existe solo para clientes y dentistas (`production-board-v2/apps/api/src/modulos/clientes-importacion.js`, `production-board-v2/apps/api/src/modulos/dentistas-importacion.js`, `production-board-v2/apps/web/src/components/configuracion/ImportarDentistas.jsx:18`). Espera respuesta: el archivo del laboratorio; no se inventa el formato.
- PEND-19-006: **Pendiente de construir (respuesta del laboratorio ARR-06 inciso c, `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:31`):** los selectores y filtros de doctor usan la lista completa de dentistas (hasta 2000) con búsqueda en el servidor. Código parcial: hecha en el módulo Dentistas (`production-board-v2/apps/api/src/modulos/dentistas.js:192` y `production-board-v2/apps/web/src/components/dentistas/SelectorDentista.jsx`); los filtros de doctor de Órdenes y de Producción siguen cargando la lista completa de `opciones.dentists` (`production-board-v2/apps/web/src/components/ordenes/OrdenesPage.jsx:163`; `production-board-v2/apps/web/src/components/produccion/ProduccionPage.jsx:142`). La fuente (§9.2) dice «en parte hecho».
- PEND-19-007: **Pendiente de construir (decisión de David N5, `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:301,328`; ACC-05 inciso b, mismo archivo `:385`, fila «Sustituida por D7 (2026-11-27)», que solo cambia que el director 2 administra usuarios):** el puesto de asistente de dirección. N5 dice «Se crean los roles director, asistente de dirección y jefa de producción»; ACC-05 lo resuelve asignando Finanzas más Atención a clientes (por construir con N4/N5). Código parcial: existen los roles `direccion` y `coordinacion` («Coordinación de producción»), `finanzas` y `recepcion` («Atención a clientes») en `production-board-v2/apps/api/src/roles-propuestos.js:12,27,37,38`, y un usuario admite varios roles (`production-board-v2/apps/api/migrations/001_capture.sql:28`); no existe rol ni semilla de «asistente de dirección». Espera respuesta: cuál de las dos formas prevalece (rol propio o combinación de roles); no queda decidido y no se resuelve aquí.

Respuestas sin requisito de construcción (no hay nada que implementar; se anotan para que la trazabilidad las encuentre):
- ARR-03, cargar órdenes en proceso: cerrado, no existe esa carga y no se construye (`docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:233`).
- ACC caída de internet: cerrado; con un enlace activo se sigue trabajando porque el sistema está en la nube (`docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:195`).
- ACC lentitud del sistema actual: referencia; el ERP se prueba con el volumen real de 100 órdenes al día (`docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:197`).
- ACC analizador de red: servicio de TI externo, fuera del ERP; tarea de Inovatech (David) (`docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:198`).

## 5. Criterios de éxito

- PLA-SC-001: con `APP_ENV` ausente o inválido la API no arranca.
- PLA-SC-002: con cero o dos filas en `laboratory_context`, o con otro entorno, la API no arranca.
- PLA-SC-003: repetir un comando con la misma clave y contenido devuelve el mismo resultado sin ejecutar otra vez; con otro contenido, 409.
- PLA-SC-004: una escritura sin `Origin` o sin token CSRF válido no cambia datos (403).
- PLA-SC-005: una base con migraciones faltantes, de más o alteradas impide el arranque.
- PLA-SC-006: un privilegio concedido al runtime y no declarado en un contrato hace fallar migrar y sembrar.
- PLA-SC-007: dos migradores a la vez no dejan migraciones a medias.
- PLA-SC-008: la instalación no crea ningún dato que solo da el laboratorio.
- PLA-SC-009: un archivo de más de 70 MiB responde 413 sin entrar en la ruta.
- PLA-SC-010: un código de invitación se consume una sola vez y una cuenta ya vinculada no se vincula otra vez.

## 6. Entidades

`laboratory_context`, `sessions`, `oidc_attempts`, `user_invitations`, `operations`, `health_changes`, `audit_entries`, `schema_migrations`, `scheduler_runs`, `read_versions` de las migraciones 102 y 103, roles y permisos (`roles`, `role_permissions`, `user_roles`, `user_grants`), `notification_rules` y la cuenta del sistema (`apps/api/src/usuario-sistema.js`).

## 7. Permisos

`configuracion.leer` y `configuracion.gestionar` para el planificador (`apps/api/src/planificador.js:154-203`); `configuracion.usuarios` es protegido y se concede solo de forma directa (`apps/api/src/instalar.js:72`; `apps/api/src/roles-propuestos.js:48`). El resto de los permisos pertenece a cada módulo.

## 8. Diferencias con decisiones y con el código

Las decisiones del laboratorio y de David mandan sobre el código. No se resuelven aquí.

| Decisión | Código o documento | Diferencia |
|---|---|---|
| La sesión no vence por tiempo ni por inactividad (David, 2026-10-21; `apps/api/src/oidc.js:225-227`) | Comentario del gancho en `apps/api/src/app.js:141` habla de «inactividad» | Comentario obsoleto sin efecto; el comportamiento coincide con la decisión. |
| PLA-12, la invitación vale 72 horas (`../docs/DECISIONES-RESPUESTAS-LABORATORIO-20261030.md:38`) | `apps/api/src/oidc.js:268` consulta `code_expires_at`; la sesión no vence (`oidc.js:227`) | Sin choque: las 72 h son de la invitación; la sesión es otra cosa. |
| PLA-05, quitar las preferencias de Mi cuenta que no hacen nada (David, `../docs/DECISIONES-RESPUESTAS-LABORATORIO-20261030.md:31`; laboratorio `:63`) | `apps/web/src/components/configuracion/MiCuenta.jsx:119-126` (tema, idioma, zona horaria y atajos, con aviso «pendiente») | Diferencia, sin resolver; la decisión misma la marca «solo documentada, sin construir» (PEND-19-001). Se presenta a David con las tres salidas de AGENTS.md. **Decidida 2026-11-28: CX-05, manda la respuesta (docs/DECISIONES-DISCREPANCIAS-SPEC.md); se construye en la rama fix/contradicciones-cx.** |
| PLA-06, «Cerrar otras sesiones» cierra también la del proveedor (`../docs/DECISIONES-RESPUESTAS-LABORATORIO-20261030.md:32`) | `apps/api/src/modulos/cuenta.js:113-114` | Sigue pendiente; el código lo dice (PEND-19-002). Fila «por construir» en `../docs/PREGUNTAS-LABORATORIO.md:334`. |
| PLA-09, sin segundo factor (`../docs/DECISIONES-RESPUESTAS-LABORATORIO-20261030.md:35`) | `production-board-v2/docs/ERP-DECISIONES-PENDIENTES.md:544` | Esa línea aún dice que el segundo factor es para Administración y quien vea dinero. Fila «por decidir» en `../docs/PREGUNTAS-LABORATORIO.md:337`; la fila «Segundo factor» del registro (`../docs/PREGUNTAS-LABORATORIO.md:390`, «Decide David») no trae respuesta. El código coincide con PLA-09 (`apps/api/src/oidc.js:224`, «nadie entra con segundo factor»); la línea obsoleta es documental. Sin resolver; se presenta a David con las tres salidas de AGENTS.md. |
| Respaldos automáticos autorizados (David, 2026-11-10; `../docs/PREGUNTAS-LABORATORIO.md:315`) | `dev/erp/respaldo.mjs:18-48`, sin tarea programada; `production-board-v2/docs/ERP-PRODUCCION.md:295-300` los exige | Hoy el respaldo es manual; falta construir el automático (PEND-19-003). |
| PLA-04, solo en pantalla (`../docs/DECISIONES-RESPUESTAS-LABORATORIO-20261030.md:30`) | Sin emisor de correo en la plataforma | Coincide; el detalle de la casilla es de Avisos (`specs/17-avisos-archivos/`). |
| Límites por IP vigentes (`../AGENTS.md`, «Rendimiento») | Solo en el proxy (`deploy/railway/web/default.conf.template:3-98`); la API no los repite | En local sin proxy no hay límite; y la subida de Captura (`/api/v1/captura/preparaciones/:id/archivos`) no tiene límite por IP en el proxy, solo el tope de cuerpo de 256k del proxy, menor que los 70 MiB que admite la API en esa ruta; no se ejecutó nada, así que no se sabe si el proxy corta esas subidas (ver tasks.md, dudas). **Decidido por David (2026-11-30, DV-1130-03):** probar una subida grande en Railway; si el tope de 256k la corta, esa ruta sube a 76 MB y recibe un límite por IP como las otras subidas. No hay límite general para todo `/api`. |
| Tope de 70 MiB por archivo (PLA-01, `../docs/DECISIONES-RESPUESTAS-LABORATORIO-20261030.md:27`) | Proxy 76 MB (`default.conf.template:3-98`) | Margen de 6 MiB para el sobre del cuerpo; el tope efectivo es el de la API. |
| La instalación fija los ajustes CAP-04 (David, 2026-11-27; `apps/api/src/instalar.js:44-122`) | `apps/api/src/migrate.js:39-109` no los completa | Una instalación existente no recibe los ajustes CAP-04 al migrar; solo la nueva. **Decidido por David (2026-11-30, DV-1130-01):** queda como está; en Railway se cargan a mano desde Configuración. |
| ACC-01, accesos por puesto; producción no entra al sistema hoy (`origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:80`; fuente aún no en dev). C-7 espera decisión de David (`origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:128`; fuente aún no en dev) | Rol `tecnico` propuesto con `produccion.operar` (`apps/api/src/roles-propuestos.js:10-55`) | Los roles propuestos no son los puestos del laboratorio: faltan coordinación interna, logística, recepción, administrativa jr y gerencia como están descritos. No se cambia nada hasta C-7. |
| ACC-05, roles por puesto (`../docs/PREGUNTAS-LABORATORIO.md:86`) y D7, el director 2 también da de alta usuarios (`../docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:451`) | `apps/api/src/instalar.js:72` concede `configuracion.usuarios` a un solo administrador; `apps/api/src/roles-propuestos.js:48` excluye ese permiso de los roles | El permiso es protegido y directo; el director 2 lo recibe por concesión directa, no por el rol Dirección. |
| ACC-02, el laboratorio no sube nada a la nube (`origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:81`; fuente aún no en dev) | Almacenamiento externo opcional por `ERP_ARCHIVOS_PROVEEDOR` (`deploy/railway/README.md:9-10`) | Sin choque; el detalle es de `specs/17-avisos-archivos/`. |
| ARR-09, faltan razón social, domicilio y contacto (`../docs/PREGUNTAS-LABORATORIO.md:88`) | Sin campo de domicilio ni contacto en la instalación | Pendiente del laboratorio; el instalador no crea ese dato. |
| Regla de carga de David (2026-11-27): lo que manda el laboratorio se carga (`origin/docs/entregas-laboratorio-1127:production-board-v2/docs/ERP-CARGA-LABORATORIO.md:5`; fuente aún no en dev) | El instalador no carga nada del laboratorio (PLA-SC-008) | Sin choque: la carga va por Configuración e importación, no por el instalador. |
| PRO-04, línea «Barras» de fábrica (`origin/dev:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261030.md:138`) | `apps/api/src/instalar.js:116-117` y `apps/api/src/migrate.js:112-124` de `dev` sí la crean (PR #253) | Hecho: `completarLineaBarras` en el migrador y la línea de fábrica en `lineas-fabrica.js:9-14` (`origin/dev:production-board-v2/apps/api/src/`). El migrador también crea datos. |

Hallazgos de código que no contradicen una decisión pero conviene conocer (se describen sin resolver):

1. `GET /auth/salir` cambia estado (revoca la sesión) sin CSRF (`apps/api/src/oidc.js:280-294`). **Decidido por David (2026-11-30, DV-1130-02):** salir pasa a ser POST con CSRF; por construir.
2. `oidc.js:90` lee una clave de configuración inexistente (PLA-FR-027).
3. La sesión nunca se limpia de la base; una sesión cerrada por el navegador queda marcada como revocada, no borrada (`apps/api/src/security.js:12-17`).
4. `login_per_ip` limita solo `GET` de `= /auth/login`; `invite_per_ip` limita solo `POST` de `= /auth/invitacion` y la API sí tiene `POST /auth/invitacion` (`apps/api/src/oidc.js:262`), así que ese límite se aplica; la página `GET /auth/invitacion` (`oidc.js:243`) no tiene límite por IP (`deploy/railway/web/default.conf.template:3-98`).
5. Con cookie vencida, también las rutas públicas responden 401 (`apps/api/src/app.js:143`).
6. Los errores no clasificados de una petición salen como 503 `SERVICIO_NO_DISPONIBLE`; `ERROR_NO_CLASIFICADO` es del despachador (PLA-FR-037).
7. El planificador no rechaza `encendido=true` sin frecuencia (PLA-FR-113).
8. `migrate.js` no completa los ajustes CAP-04 (fila 9 de la tabla).
9. Comentarios obsoletos: `apps/api/src/laboratorio.js:1-2` dice que la configuración trae el id (es `null`); `apps/api/src/config.js:6-7` deja un comentario huérfano sobre el laboratorio de la semilla; `apps/api/src/app.js:141`.
10. La migración 078 mezcla tres temas (cuenta del sistema, tareas y excedente de cuentas por pagar), contra la regla «una migración por tema» (`apps/api/migrations/078_usuario_sistema_tareas_excedente_cxp.sql`).
11. `dev/erp/entorno-prueba.mjs:150` marca `creada = true` antes de comprobar la preparación.
12. `GET /api/v1/session` no es atómico (varias consultas sin corte común) (`apps/api/src/app.js:182`).

## 9. Dudas

- PLA-D-01: sin límite por IP en la API; sin el proxy no hay límite. El modelo de amenazas lo da por cubierto en el borde.
- PLA-D-02: retención del registro JSON por petición: STRIDE la deja a David (`production-board-v2/docs/ERP-AMENAZAS-STRIDE.md`, fila R).
- PLA-D-03: la cobertura de Semgrep quedó incompleta el 2026-11-26 en 9 archivos (STRIDE §3).
- PLA-D-04: `idle_in_transaction_session_timeout` y `transaction_timeout` no están configurados; hay una propuesta en curso sin decisión de David.
- PLA-D-05: el contrato de privilegios se transcribe a mano; no hay control automático de que cada migración con GRANT tenga su archivo, más allá del rechazo del migrador.
- PLA-D-06: la sesión sin vencimiento es decisión de David, pero la cuenta dada de baja deja la sesión en la base; no está decidido si se limpian las sesiones viejas.
- PLA-D-07: segundo factor: PLA-09 dice «sin segundo factor» y STRIDE o `production-board-v2/docs/ERP-DECISIONES-PENDIENTES.md:544` lo piden para Administración; el código no lo implementa.
- PLA-D-08: sin RLS; el aislamiento depende de filtros. **Sustituida por David (2026-11-30, DV-1130-04):** se adopta RLS en PostgreSQL; por planear y construir. Queda sin efecto lo que decían la migración 088 (`NOT relrowsecurity`) y STRIDE (diferido).
- PLA-D-09: el respaldo automático está autorizado y exigido, pero no hay herramienta programada ni decisión de dónde corre en el piloto.
- PLA-D-10: ACC-01 y C-7: qué roles son los del laboratorio si producción no entra al sistema.
- PLA-D-11: el piloto sin proxy (por ejemplo local) no tiene límites de subida.

## 10. Preguntas propuestas

No se escriben en `docs/PREGUNTAS-LABORATORIO.md`. Son para David salvo donde se indica.

- P-1: ¿se quiere un límite por IP también dentro de la API (inicio de sesión, invitaciones, subidas) o solo en el proxy? **Decidido por David el 2026-11-30, DV-1130-03 (docs/DECISIONES-DISCREPANCIAS-SPEC.md): no hay límite general para todo `/api`; solo la ruta de subidas de Captura recibe límite por IP si la prueba en Railway lo exige, por probar y, si hace falta, construir.**
- P-2: ¿cuánto tiempo se conserva el registro JSON por petición en Railway (STRIDE, fila R)?
- P-3: ¿se adoptan `idle_in_transaction_session_timeout` y `transaction_timeout` y con qué valores?
- P-4: ¿`GET /auth/salir` debe pasar a POST o exigir CSRF? Decidida por David (2026-11-30, DV-1130-02): POST con CSRF.
- P-5: ¿se limpian las sesiones revocadas o muy viejas de la base, o se conservan todas?
- P-6: ¿el respaldo automático corre en Railway, en AWS o en un equipo del laboratorio, y con qué frecuencia?
- P-7: ¿se corrige la línea 544 de `ERP-DECISIONES-PENDIENTES.md` para que no pida segundo factor (PLA-09)?
- P-8: ¿el migrador debe completar los ajustes CAP-04 en una instalación existente?
- P-9 (laboratorio, si C-7 lo requiere): ¿qué puestos usan hoy el sistema y cuáles deben tener cuenta?

## 11. Límites de lectura

Todo lo que existe en `origin/dev` (b52b470) sobre la plataforma se leyó completo: los `*.js` de primer nivel de `apps/api/src/`, `apps/api/src/privilegios/` (154 contratos), las migraciones citadas, el despliegue (`deploy/railway/`), las herramientas de `dev/erp/`, el flujo de CI, el cascarón web y las pruebas del núcleo. Se leyeron además las fuentes del 2026-11-27 aún sin fusionar en `origin/docs/entregas-laboratorio-1127` (el PR #253 ya está en dev). Queda sin leer completo:

- `apps/api/test-erp/salud-hallazgos.test.js` líneas 150-293, solo en títulos.
- Algunas líneas muy largas de contratos de `apps/api/src/privilegios/` (por ejemplo la 116) se leyeron cortadas.
- No existe en dev prueba que cubra el vencimiento de sesión, la rotación del token CSRF ni el 403 `CSRF_INVALIDO`, ni el flujo de `/auth/login`, `/auth/logout` y `/auth/salir`, ni `session.jsx`, `api.js`, `LoginGate`, `TopBar` o `DashboardPage`; puede haber cobertura en los `tests/erp-*.e2e.mjs`, que no se abrieron.
- No existe en dev: un documento de módulo de la plataforma con los códigos de error, ni una tarea programada de respaldo.
- No se abrió `_privado/` ni `ops/incidents/dumps`. No se ejecutó nada.
