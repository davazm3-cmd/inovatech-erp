---
status: migrated
fecha: 2026-11-27
fuente: commit b52b470 (rama dev), ingeniería inversa de production-board-v2
modulo: 19-plataforma
estado_lectura: "Completada 2026-11-27: lectura completa y contraste con 11-27"
---

# Plan migrado: Plataforma

Completada 2026-11-27: lectura completa y contraste con 11-27.

Las rutas son relativas a `production-board-v2/` (por ejemplo `apps/api/src/app.js:60`); `../docs/` y `../.github/` son del repositorio. Describe la arquitectura que existe en `origin/dev` (b52b470); no propone cambios. Las fuentes que aún no están en dev se señalan como tales.

## 1. Arquitectura

- Procesos: `apps/api/src/server.js` crea la app con `createApp(config, opciones)` y arranca despachador, planificador, refrescadores, registro y calentamiento de conexiones; si falla deja `arranque_fallido` y sale con código 1. Delante, el portal nginx (`deploy/railway/web/default.conf.template`); detrás, Keycloak (26.7.4, `deploy/railway/keycloak/Dockerfile:1`; realm en `deploy/railway/keycloak/realm.json`) y PostgreSQL.
- Orden de arranque en `createApp` (`apps/api/src/app.js:60-80`): resolver laboratorio, verificar versión del esquema, crear Fastify (cuerpo 256 KiB, id de petición UUID).
- Decoradores: `cambios` (emisor), `lecturasRefrescables`, `calentadoresLectura`, `calentarConexion`; opcionales `dispatcher`, `planificador`, `refrescador`, `refrescadorLecturas`, `limpiezaConsultas`.
- Ganchos: `onRequest` (cabeceras y refresco de sesión), `preValidation` (CSRF antes del cuerpo), `onResponse` (registro JSON), manejador de errores (503 `SERVICIO_NO_DISPONIBLE` para lo no clasificado).
- Módulos: `readdir` de `apps/api/src/modulos/` (72 archivos) y registros fijos del núcleo de órdenes (`apps/api/src/app.js:244-253`); el descubrimiento está en `:34-42`.
- Comandos: `apps/api/src/comun.js` (`commandRoute`, `readRoute`, `readOnly`) sobre `apps/api/src/commands.js` y `apps/api/src/security.js`.
- Base: roles `innovatech_api` (runtime) e `innovatech_owner` (migrador e instalador); 222 migraciones; 154 contratos de privilegios en `apps/api/src/privilegios/`; los contratos de las migraciones 001 a 018 viven en `LEGACY_RUNTIME_PRIVILEGES`, dentro de `apps/api/src/runtime-privileges.js:52-98`; identidad y frontera en `apps/api/src/database-identity.js`.
- Herramientas del dueño: `apps/api/src/migrate.js`, `apps/api/src/instalar.js`, `apps/api/src/seed.js` (desarrollo), `apps/api/src/vincular-identidad.js`, `dev/erp/sincronizar.mjs`, `dev/erp/respaldo.mjs`, `dev/erp/restaurar.mjs`.
- Entornos: `desarrollo` (127.0.0.1) y `produccion` (Railway hoy; AWS después, según `../AGENTS.md` y decisión de David).
- En dev (PR #253) el migrador también crea la línea «Barras» de fábrica (`completarLineaBarras`, `origin/dev:production-board-v2/apps/api/src/migrate.js:112-124`) y `npm run instalar` la crea (`origin/dev:production-board-v2/apps/api/src/instalar.js:116-117`).

## 2. Endpoints del núcleo

| Ruta | Método | Sesión | Notas |
|---|---|---|---|
| `/api/v1/salud` | GET | no | `SELECT 1` con tope de 2 s; 503 `BASE_NO_DISPONIBLE`; informa el proveedor de identidad (`apps/api/src/app.js:175-181`) |
| `/api/v1/version` | GET | no | `{huella, migracion}` (`apps/api/src/app.js:181`; `apps/api/src/huella.js:11-25`) |
| `/api/v1/entorno` | GET | no | entorno de la instalación (`apps/api/src/app.js:229`) |
| `/api/v1/session` | GET | sí | usuario, permisos, `csrf_token`, capacidades; no es atómico (`apps/api/src/app.js:182`) |
| `/auth/login`, retorno, `/auth/invitacion` | GET/POST | no | flujo OIDC con PKCE y código de invitación de 43 caracteres (`apps/api/src/oidc.js:155-278`) |
| `/auth/logout` | POST | sí + CSRF | 204 (`apps/api/src/oidc.js:280-294`) |
| `/auth/salir` | GET | sí | revoca por GET sin CSRF y redirige al proveedor (`apps/api/src/oidc.js:280-294`) **Decidido por David el 2026-11-30, DV-1130-02 (docs/DECISIONES-DISCREPANCIAS-SPEC.md): salir pasa a ser POST con CSRF, por construir.** |
| `/api/v1/cuenta/sesiones/cierre` | POST | sí | revoca las demás sesiones del ERP, no las del proveedor (`apps/api/src/modulos/cuenta.js:113-123`) |
| Planificador (lectura y ajuste) | GET/POST | sí | `configuracion.leer` y `configuracion.gestionar` (`apps/api/src/planificador.js:154-203`) |
| Alta y contextos de orden | GET | según ruta | `/api/v1/alta/solicitantes`, `/api/v1/alta/catalogo`, `/api/v1/order-contexts`; su detalle es de Captura y Órdenes |

## 3. Tablas del núcleo

`laboratory_context`, `sessions`, `oidc_attempts`, `user_invitations`, `operations`, `health_changes`, `audit_entries`, `schema_migrations`, `scheduler_runs`, versiones de lectura (migraciones 102 y 103) y la cuenta del sistema. Sin seguridad por filas en ninguna migración. **Decidido por David el 2026-11-30, DV-1130-04 (docs/DECISIONES-DISCREPANCIAS-SPEC.md): se adopta seguridad por filas (RLS) en PostgreSQL; la regla de la 088 (sin RLS, `NOT relrowsecurity`) queda superada y se corregirá con una migración nueva al construirla, por planear y construir.**

## 4. Permisos

- Cada ruta declara permisos; comandos y lecturas vuelven a autorizar con alcance `laboratorio`, `dentista` o `solicitante_vinculado`.
- La cuenta «Sistema (planificador)» no tiene roles ni inicia sesión (`apps/api/src/usuario-sistema.js:10-24`).
- El instalador crea Administración y nueve roles propuestos (diez entradas en `ROLES`); el laboratorio los ajusta (`apps/api/src/roles-propuestos.js:10-55`). `configuracion.usuarios` se concede directo al administrador (`apps/api/src/instalar.js:72`).

## 5. Límites

- Cuerpo 256 KiB; archivos 70 MiB (la base los admite hasta 73400320 bytes, migración 214; el proxy 76 MB en la ruta exacta de archivos).
- Límites por IP solo en el proxy: subidas, inicio de sesión (solo GET) e invitaciones (`deploy/railway/web/default.conf.template:3-98`).
- Pool 20, JIT apagado, sin tope de memoria ni de CPU (`../AGENTS.md`).
- Transacción de comando: `lock_timeout` 5 s; hasta 3 intentos ante 40P01 y 40001 (`apps/api/src/commands.js:11-12`).
- Migrador: `statement_timeout` 120 s y bloqueo consultivo 7130301 (`apps/api/src/migrate.js:121-126`).
- Planificador: de 5 a 10080 minutos, sin valor de fábrica. Despachador: 5 intentos y retroceso `2^n × 10 s`.

## 6. Pruebas

- Del núcleo en dev: `apps/api/test-aislado/{instalar,migrador,privilegios}.test.js` y `apps/api/test-erp/{version,cuenta-sistema-planificador,planificador,cambios-comandos,corte-version}.test.js` y `salud-*`.
- Sin prueba hallada para el vencimiento de sesión, el 403 `CSRF_INVALIDO`, el flujo de `/auth/*`, `session.jsx` y `api.js` (ver `tasks.md`).

## 7. Verificación (no ejecutada)

Desde `production-board-v2`: `npm run build`, `npm run lint`, `npm test`, `npm run test:api` (arnés) y `npm run test:db-isolation`. Esta spec no ejecutó nada.
