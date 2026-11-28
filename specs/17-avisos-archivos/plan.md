---
status: migrated
fecha: 2026-11-27
fuente: commit b52b470 (rama dev), ingeniería inversa de production-board-v2
modulo: 17-avisos-archivos
estado_lectura: "Completada 2026-11-27: lectura completa y contraste con 11-27"
---

# Plan migrado: Avisos y Archivos

Completada 2026-11-27: lectura completa y contraste con 11-27. Citas comprobadas contra `b52b470`; las fuentes de 11-27 aún sin fusionar se citan en `spec.md` §9.

Describe cómo está construido hoy. `API` = `production-board-v2/apps/api/src`, `MIG` = `production-board-v2/apps/api/migrations`, `WEB` = `production-board-v2/apps/web/src`.

## Arquitectura

- Avisos: `notify()` en `apps/api/src/comun.js:202` inserta en `notifications` según la regla del tipo. El catálogo `apps/api/src/avisos-catalogo.js` (138 líneas, 76 tipos: 9 dirigidos, 66 por permiso, 1 de base) define audiencia y regla de fábrica; `crearReglasDeFabrica` (`:115-138`) solo agrega las que faltan y la llaman `apps/api/src/instalar.js:109`, `apps/api/src/migrate.js:36-48` y `apps/api/src/semillas/010_base_erp.js:104`. `apps/api/src/modulos/avisos.js` (92 líneas) sirve la bandeja; `apps/api/src/modulos/configuracion.js:630-660` sirve las reglas. Los emisores de Captura están en `apps/api/src/dominio/captura-avisos-cambio.js`, `captura-cancelacion-avisos.js` y `captura-solicitudes-avisos.js`.
- Planificador: `apps/api/src/planificador.js` (205 líneas). `createPlanificador` se monta en `apps/api/src/app.js:98` solo si el proceso lo pide; `registrarTareaPlanificador` (línea 40) guarda las tareas por app y `tareasPlanificador` (línea 46) las entrega ordenadas. Corre con la cuenta del sistema y bloqueo consultivo por ventana.
- Archivos: `apps/api/src/modulos/archivos.js` (329 líneas) expone cinco rutas; `apps/api/src/dominio/archivos.js` (36 líneas) guarda el registro de entidades (18) y las firmas por extensión; `apps/api/src/dominio/captura-archivos.js`, `captura-archivos-confirmacion.js` y `captura-adjuntos.js` autorizan y aplican las reglas de la orden; `apps/api/src/dominio/almacenamiento-archivos.js` (147 líneas) elige y valida el proveedor (bytea, s3, disco).
- Web: `apps/web/src/components/layout/NotificationsPanel.jsx` (campana), `apps/web/src/components/configuracion/estructura.js` (947 y 949, pantallas de canales y archivos) y `apps/web/src/components/captura/CapturaArchivosPanel.jsx` (archivos de la orden). Otros componentes llaman a `/api/v1/archivos`: `apps/web/src/components/produccion/orden/Archivos.jsx` y las pantallas de Inventarios (evidencias), Pagos, Compras y CxP, Equipos, Dentistas e Inspección.

## Endpoints

| Ruta | Archivo:línea | Permiso |
|---|---|---|
| `GET /api/v1/avisos` | `apps/api/src/modulos/avisos.js:39` | permisos del laboratorio o acceso a avisos de chat |
| `POST /api/v1/avisos/lectura` | `apps/api/src/modulos/avisos.js:60` | igual (autoriza en `authorize`) |
| `GET /api/v1/configuracion/avisos/reglas` | `apps/api/src/modulos/configuracion.js:630` | `configuracion.leer` |
| `POST /api/v1/configuracion/avisos/reglas/:kind` | `apps/api/src/modulos/configuracion.js:638` | `configuracion.gestionar` |
| `GET /api/v1/configuracion/planificador` | `apps/api/src/planificador.js:155` | `configuracion.leer` |
| `POST /api/v1/configuracion/planificador` | `apps/api/src/planificador.js:177` | `configuracion.gestionar`, alcance laboratorio |
| `POST /api/v1/archivos` | `apps/api/src/modulos/archivos.js:76` | por entidad (`subir`); orden por Captura |
| `GET /api/v1/archivos` | `apps/api/src/modulos/archivos.js:185` | por entidad (`leer`) |
| `GET /api/v1/archivos/:id/contenido` | `apps/api/src/modulos/archivos.js:298` | re-autoriza por entidad; 404 si no ve, 410 retirado, 503 si el sha256 no coincide |
| `POST /api/v1/archivos/:id/descarga` | `apps/api/src/modulos/archivos.js:299` | re-autoriza; exige CSRF |
| `POST /api/v1/archivos/:id/retiro` | `apps/api/src/modulos/archivos.js:301` | por entidad (`retirar`); `permissions: null` |

Los ajustes `notificaciones.canales`, `archivos.politica` y `seguridad.privacidad` se leen y escriben por el módulo de ajustes de Configuración (`apps/api/src/ajustes/base.js:102-111`).

## Tablas

- Avisos: `notification_rules`, `notifications`, `notification_reads` (`apps/api/migrations/019_base_modulos.sql:147-176`); columnas de destinatario y exclusión en 065, 066 y 068; `notification_resolutions` y `notification_unread_marks` en 071; contextos y guardas de Captura en 138, 148, 166, 168 y 184 (143 retirada); disparador de destajo en 025, 180 y 227; `scheduler_settings_versions`, `scheduler_runs` (076); cuenta del sistema (078).
- Archivos: `attachments` (`apps/api/migrations/019_base_modulos.sql:188`), `attachment_contents` (`apps/api/migrations/019_base_modulos.sql:216`), `attachment_objects` (098, inmutable), `attachment_visibility_changes` (113), solicitud de cambio (178), tope 70 MiB (214), archivos preparados del alta directa (217), clase operacional retirada (229). La 049 llevó el tope a 60 MiB y la 214 a 70.
- Las tablas de salida de órdenes (`order_output_log`) las usa la descarga de archivos de una orden.

## Permisos

- Reglas, canales, política de archivos y planificador: `configuracion.leer` y `configuracion.gestionar`. `seguridad.privacidad` se escribe con `configuracion.usuarios`.
- Permisos por entidad de archivo: ver `spec.md` ARC-FR-002; cada módulo los declara en su `registrarEntidadArchivo`.
- Privilegios de base: `apps/api/src/privilegios/071_avisos_resueltos.js` y `076_planificador.js`.

## Ajustes

- `notificaciones.canales`: panel, correo, push (sin emisor).
- `archivos.politica`: `limites_mib` por extensión (1 a 70) y `maximo_por_entidad` (1 a 200).
- `seguridad.privacidad`: `retencion_anios` (1 a 10), `anonimizar_pacientes`, `permitir_exportacion`.
- Planificador: ajuste versionado (encendido, frecuencia 5 a 10 080 minutos, interruptor por tarea).

## Configuración del servidor

`ERP_ARCHIVOS_PROVEEDOR` (`bytea`, `s3`, `disco`; obligatoria en producción), `ERP_ARCHIVOS_S3_DESTINO`, `_BUCKET`, `_REGION`, `_CIFRADO`, `ERP_ARCHIVOS_DISCO_DIR` y `ERP_ARCHIVOS_DISCO_DESTINO` (`apps/api/src/dominio/almacenamiento-archivos.js:16-33`). Detalle en `production-board-v2/docs/ERP-ARCHIVOS-ALMACENAMIENTO.md`.

## Pruebas

Por nombre en `production-board-v2/apps/api/test-erp/`: 12 archivos de avisos, planificador y cuenta del sistema (entre ellos `avisos-reglas`, `avisos-resueltos`, `avisos-vencidos`, `avisos-compras`, `avisos-conciliacion-reabierta`, `planificador`, `cuenta-sistema-planificador`) y 8 de archivos y adjuntos (`archivos-almacenamiento`, `archivos-disco`, `captura-adjuntos`, `captura-s31-archivos` y las `captura-s2a-*archivos*`). La prueba `production-board-v2/tests/avisos-catalogo.test.mjs` exige que cada `notify()` esté en el catálogo. Cuerpos leídos; ninguna prueba se ejecutó en esta tarea.

## Verificación (no ejecutada en esta tarea)

Solo con el arnés aislado, desde `production-board-v2`: `npm run test:api` con un caso propio. Esta migración fue solo documental: no se corrió nada.
