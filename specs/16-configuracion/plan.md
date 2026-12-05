---
status: migrated
fecha: 2026-11-27
fuente: commit b52b470 (rama dev)
modulo: 16-configuracion
---

# Plan migrado: Configuración

Completada 2026-11-27: lectura completa y contraste con 11-27. Rutas relativas a `production-board-v2/`, salvo `docs/`.

## 1. Arquitectura

- API Fastify. Lecturas y comandos de Configuración en `apps/api/src/modulos/configuracion.js` (usuarios, invitaciones, roles, personal, sedes, catálogos, avisos, auditoría, listas, precios, pago manual) y `apps/api/src/modulos/ajustes.js` (ámbitos versionados); cuenta propia en `apps/api/src/modulos/cuenta.js`; portal de dentistas en `apps/api/src/modulos/captura-usuarios-portal.js`.
- Registro de ámbitos en `apps/api/src/ajustes/index.js`; esquemas por módulo en `apps/api/src/ajustes/*.js` (61 ámbitos).
- Sesión OIDC con PKCE en `apps/api/src/oidc.js`; autorización por petición en `apps/api/src/security.js`.
- Usuarios y roles por funciones SQL controladas (`apps/api/migrations/020_administracion_accesos.sql`, `apps/api/migrations/057_alta_por_invitacion.sql`, `apps/api/migrations/173_captura_usuarios_portal.sql`, `apps/api/migrations/175_captura_recepcion_global_admin.sql`, `apps/api/migrations/215_recepcion_por_rol.sql`).
- Instalación real: `apps/api/src/instalar.js` con `apps/api/src/ajustes-fabrica.js`, `apps/api/src/roles-propuestos.js`, catálogos de fábrica y 76 tipos de aviso (`apps/api/src/avisos-catalogo.js`).
- Web: `apps/web/src/components/ConfiguracionPage.jsx` con `configuracion/estructura.js` (categorías) y formularios por ámbito.

## 2. Endpoints

### Lecturas

| Ruta | Permiso | Cita |
|---|---|---|
| `GET /api/v1/configuracion/ajustes` | según ámbito | `apps/api/src/modulos/ajustes.js` |
| `GET /api/v1/configuracion/ajustes/:scope` | según ámbito | `apps/api/src/modulos/ajustes.js` |
| `GET /api/v1/configuracion/ambitos/:scope/versiones/:revision` | según ámbito | `apps/api/src/modulos/configuracion.js` |
| `GET /api/v1/configuracion/usuarios` | `configuracion.leer` o `configuracion.usuarios` | `apps/api/src/modulos/configuracion.js` |
| `GET /api/v1/configuracion/invitaciones` | idem | `apps/api/src/modulos/configuracion.js` |
| `GET /api/v1/configuracion/roles` | idem | `apps/api/src/modulos/configuracion.js` |
| `GET /api/v1/configuracion/personal`, `/sedes` | `configuracion.leer` | `apps/api/src/modulos/configuracion.js` |
| `GET /api/v1/configuracion/catalogos`, `/catalogos/:clave` | por catálogo | `apps/api/src/modulos/configuracion.js` |
| `GET /api/v1/configuracion/avisos/reglas` | `configuracion.leer` | `apps/api/src/modulos/configuracion.js` |
| `GET /api/v1/configuracion/auditoria` | `auditoria.leer` | `apps/api/src/modulos/configuracion.js` |
| `GET /api/v1/configuracion/listas-precios`, `/precios` | comercial / economía | `apps/api/src/modulos/configuracion.js` |
| `GET /api/v1/configuracion/facultades/pago-manual` | lectura o gestión | `apps/api/src/modulos/configuracion.js` |
| `GET /api/v1/cuenta` | sesión | `apps/api/src/modulos/cuenta.js` |
| `GET /api/v1/captura/usuarios-portal/opciones`, `/dentistas`, ``, `/solicitudes` | `configuracion.usuarios` (la última, sesión) | `apps/api/src/modulos/captura-usuarios-portal.js` |

### Comandos

| Ruta | Permiso | Cita |
|---|---|---|
| `POST /api/v1/configuracion/ajustes/:scope` | según ámbito | `apps/api/src/modulos/ajustes.js` |
| `POST /api/v1/configuracion/usuarios/:id/estado` | `configuracion.usuarios` | `apps/api/src/modulos/configuracion.js` |
| `POST /api/v1/configuracion/usuarios/:id/roles` | `configuracion.usuarios` | `apps/api/src/modulos/configuracion.js` |
| `POST /api/v1/configuracion/invitaciones` | `configuracion.usuarios` | `apps/api/src/modulos/configuracion.js` |
| `POST /api/v1/configuracion/invitaciones/:id/cancelacion` | `configuracion.usuarios` | `apps/api/src/modulos/configuracion.js` |
| `POST /api/v1/configuracion/roles`, `/roles/:id` | `configuracion.usuarios` | `apps/api/src/modulos/configuracion.js` |
| `POST /api/v1/configuracion/personal`, `/personal/:id` | `configuracion.gestionar` | `apps/api/src/modulos/configuracion.js` |
| `POST /api/v1/configuracion/sedes`, `/sedes/:id` | `configuracion.gestionar` | `apps/api/src/modulos/configuracion.js` |
| `POST /api/v1/configuracion/catalogos/:clave`, `/:id` | por catálogo | `apps/api/src/modulos/configuracion.js` |
| `POST /api/v1/configuracion/avisos/reglas/:kind` | `configuracion.gestionar` | `apps/api/src/modulos/configuracion.js` |
| `POST /api/v1/configuracion/listas-precios`, `/:id`, `/precios`, `/precios/retiro` | economía / comercial | `apps/api/src/modulos/configuracion.js` |
| `POST /api/v1/configuracion/facultades/pago-manual` | gestión | `apps/api/src/modulos/configuracion.js` |
| `POST /api/v1/cuenta/perfil`, `/preferencias`, `/sesiones/cierre` | sesión | `apps/api/src/modulos/cuenta.js` |
| `POST /api/v1/captura/usuarios-portal/:id/estado`, `/solicitudes` | `configuracion.usuarios` / sesión | `apps/api/src/modulos/captura-usuarios-portal.js` |

## 3. Modelo de datos

- `settings_versions` (`apps/api/migrations/019_base_modulos.sql`), `settings_current` (`apps/api/migrations/019_base_modulos.sql`); el runtime tiene INSERT directo (`apps/api/migrations/019_base_modulos.sql`); CHECK de `reason` en `apps/api/migrations/161_captura_exocad_configuracion_motivos_puntos_codigo.sql`.
- `user_invitations` (`apps/api/migrations/020_administracion_accesos.sql`, `apps/api/migrations/057_alta_por_invitacion.sql`); funciones de invitación `apps/api/migrations/057_alta_por_invitacion.sql`.
- Funciones controladas: `admin_set_role_membership` (`apps/api/migrations/020_administracion_accesos.sql`), `admin_define_role` (`apps/api/migrations/020_administracion_accesos.sql`), `admin_set_user_active` (`apps/api/migrations/020_administracion_accesos.sql`), `self_set_display_name` (`apps/api/migrations/064_nombre_visible_normalizado.sql`).
- Protección de cuentas: `apps/api/migrations/001_capture.sql` con el disparador `deny_runtime_update`; `apps/api/migrations/078_usuario_sistema_tareas_excedente_cxp.sql` y `apps/api/migrations/173_captura_usuarios_portal.sql`.
- Portal: `apps/api/migrations/173_captura_usuarios_portal.sql`, `apps/api/migrations/188_invitacion_recepcion_global.sql`; `scheduler_*` en `apps/api/migrations/076_planificador.sql`.
- Segmentos y descuento del dentista retirados en `apps/api/migrations/231_retiro_segmentos_descuento_dentista.sql`; `232*` está vacío; no existe `230*`.

## 4. Dependencias

- Todos los módulos leen sus ajustes con `requireSettings` (`apps/api/src/comun.js`), que responde 409 `CONFIGURACION_PENDIENTE` si falta; la revisión esperada se valida en `comun.js`.
- Captura usa su propia variante de guardado (`apps/api/src/dominio/captura-configuracion.js`).
- Avisos: el catálogo de tipos y sus audiencias por defecto (`apps/api/src/avisos-catalogo.js`).

## 5. Configuración

- Ajustes de fábrica solo los de CAP-04 y `accesos.politica`, con motivo fijo y revisión 1 (`apps/api/src/instalar.js`; `apps/api/src/ajustes-fabrica.js`); `validarAjustesDeFabrica` valida pero guarda el payload crudo (`apps/api/src/ajustes-fabrica.js`).
- Catálogos de fábrica: terminaciones, zonas y avisos (`apps/api/src/terminaciones-fabrica.js`, `apps/api/src/zonas-fabrica.js`).
- Carga de valores del laboratorio: idempotente, los conceptos entran apagados y el actor es «Sistema (planificador)» (`apps/api/src/cargar-valores.js`).
- Roles propuestos: nueve más Administración (`apps/api/src/roles-propuestos.js`).

## 6. Web

- Armazón: `apps/web/src/components/ConfiguracionPage.jsx` (vistas; pago manual).
- Categorías y secciones: `apps/web/src/components/configuracion/estructura.js` (mi cuenta, laboratorio, identidad, usuarios, catálogos, precios, estaciones, nómina, calidad, inventarios, equipos, logística, finanzas, inteligencia, notificaciones, seguridad).
- Ámbitos: `configuracion/Ambitos.jsx` (lectura, guardado, `puede_editar`, aviso de datos).
- Usuarios: `configuracion/Usuarios.jsx` (invitar, menú de fila, motivos); no ofrece conceder permisos directos.
- Portal: `configuracion/PortalUsuarios.jsx`; mi cuenta: `configuracion/MiCuenta.jsx`; auditoría: `configuracion/Auditoria.jsx`.

## 7. Pruebas existentes

- API: `apps/api/test-aislado/instalar.test.js`, `apps/api/test-erp/alta-invitacion.test.js`, `apps/api/test-erp/configuracion.test.js`, `apps/api/test-erp/pagos-costos.test.js`, `apps/api/test-erp/captura-usuarios-portal.test.js`, `apps/api/test-erp/captura-segmento-precio.test.js`.
- Navegador: `tests/configuracion-browser/f1-admin-2.mjs`, `f1-admin-3.mjs`, `f1-roles.mjs`, `f2-roles.mjs`, `f3-visibilidad.mjs`; `tests/erp-invitacion.e2e.mjs`; `tests/erp-instalacion-datos-laboratorio.e2e.mjs`; `tests/erp-concesiones-pago.e2e.mjs`; `tests/captura-usuarios-portal.e2e.mjs`; `tests/configuracion-formularios.test.mjs`; `tests/cambios-sin-guardar-regla.e2e.mjs`.
- No se ejecutaron (sección 12 de `spec.md`).

## 8. Contraste con las respuestas del 2026-11-27

Cinco puntos en `spec.md` §9.2 (C-7/ACC-01, ACC-02, ACC-04, ARR-09, C-8), con fuente `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md`. Hasta que David elija salida no se cambian los roles en código. Lo que ya está en dev: D7 (`docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md`). `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127.md` no toca Configuración.
