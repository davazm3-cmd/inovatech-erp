---
status: migrated
fecha: 2026-11-27
fuente: commit b52b470 (rama dev, incluye el PR #257)
modulo: 16-configuracion
---

# Tareas migradas: Configuración

Completada 2026-11-27: lectura completa y contraste con 11-27. `[x]` = existe en el código de `dev`; `[ ]` = no existe. Rutas relativas a `production-board-v2/`.

## API

- [x] Ajustes versionados con `expected_revision`, motivo y bitácora (`apps/api/src/modulos/ajustes.js:67-92`)
- [x] 61 ámbitos registrados (`apps/api/src/ajustes/index.js`; `apps/api/src/ajustes/base.js:13-110`)
- [x] Apagar una regla exige su permiso, 403 `APAGAR_REGLA_NO_AUTORIZADO` (`apps/api/src/modulos/ajustes.js:82`)
- [x] Usuarios: estado y roles por funciones controladas (`apps/api/src/modulos/configuracion.js:245`, `:255`)
- [x] Invitaciones de un solo uso, 72 h, solo huella (`apps/api/src/modulos/configuracion.js:316`, `:361`)
- [x] Roles propios: definir y editar, sin permisos protegidos (`apps/api/src/modulos/configuracion.js:412`, `:425`)
- [x] Personal, sedes y catálogos (`apps/api/src/modulos/configuracion.js:473`, `:522`, `:580`)
- [x] Listas de precios, precios y retiro (`apps/api/src/modulos/configuracion.js:716`, `:780`, `:869`)
- [x] Reglas de avisos y auditoría (`apps/api/src/modulos/configuracion.js:638`, `:665`)
- [x] Facultad de pago manual sin autoconcesión (`apps/api/src/manual-payment-grants.js:93-95`)
- [x] Mi cuenta (`apps/api/src/modulos/cuenta.js:66`, `:94`, `:115`)
- [x] Portal de dentistas: gestión y petición de alta (`apps/api/src/modulos/captura-usuarios-portal.js:50`, `:61`)
- [x] Sin autoconcesión de permisos directos: no hay ruta de escritura sobre `user_grants` (`apps/api/src/modulos/configuracion.js:387-389`)
- [ ] Pantalla o ruta para conceder permisos directos (hoy solo el propietario de la base; `apps/api/src/instalar.js:72`)
- [ ] Tope de privilegios del actor al definir roles (no existe; spec §6)

## Base de datos

- [x] `settings_versions`, `settings_current` (`apps/api/migrations/019_base_modulos.sql:59-82`)
- [x] `user_invitations` y columnas de OIDC (`apps/api/migrations/020_administracion_accesos.sql:188-203`, `apps/api/migrations/057_alta_por_invitacion.sql:36-37`)
- [x] Funciones controladas de usuarios y roles (`apps/api/migrations/020_administracion_accesos.sql:65-163`)
- [x] Retiro de segmentos y descuento del dentista (`apps/api/migrations/231_retiro_segmentos_descuento_dentista.sql`)

## Configuración e instalación

- [x] Ajustes de fábrica de CAP-04 y accesos (`apps/api/src/instalar.js:86-98`)
- [x] Catálogos de fábrica y 76 tipos de aviso (`apps/api/src/avisos-catalogo.js:20-115`)
- [x] Dirección con «Política de nómina» (`apps/api/src/roles-propuestos.js:33-37`)
- [ ] Importación de precios desde Excel: botón apagado (`apps/web/src/components/configuracion/Precios.jsx:227-229`)
- [ ] Checklist de arranque (no existe; `Checklist.jsx` es de Calidad)

## Web

- [x] Categorías, ámbitos, usuarios, portal, mi cuenta, auditoría (`apps/web/src/components/configuracion/estructura.js:128`; `apps/web/src/components/configuracion/Ambitos.jsx:779`, `:838`)
- [x] Recuadros «nada viene precargado» (`apps/web/src/components/configuracion/Ambitos.jsx:898-903`)
- [x] Importar clientes y dentistas desde Excel (`apps/web/src/components/configuracion/ImportarClientes.jsx:10`)
- [ ] Opciones sin efecto: precios con IVA incluido (`apps/web/src/components/configuracion/estructura.js:298`), tiempo como trabajo (`:460`)

## Pruebas existentes

- [x] Instalación (`apps/api/test-aislado/instalar.test.js:38`), invitación (`apps/api/test-erp/alta-invitacion.test.js:85`), configuración (`apps/api/test-erp/configuracion.test.js:97-132`)
- [x] Navegador: `tests/configuracion-browser/f1-admin-2.mjs:13-35`, `tests/erp-instalacion-datos-laboratorio.e2e.mjs:33-49`
- [ ] Contenido de permisos de los nueve roles propuestos
- [ ] Idempotencia de `instalar`
- [ ] INSERT directo en `user_grants` hacia uno mismo
- [ ] 403 del servidor al actuar sobre la propia cuenta en navegador

## Contraste con las respuestas del 2026-11-27

- [x] Leídas y contrastadas en `origin/docs/entregas-laboratorio-1127` y `origin/feat/barras-conceptos` (fuente aún no en dev); detalle en `spec.md` §9.2
- [x] D7 ya en dev (`docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:451`)
- [ ] C-7/ACC-01: producción no entra al sistema; existe el rol `tecnico` (`origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:80`, `:128`)
- [ ] ACC-04: número de equipos en la red (`origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:82`, `:108`)
- [ ] ARR-09: datos del aviso de privacidad (`origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:36`, `:103`)

## Huecos

| # | Hueco | Referencia |
|---|---|---|
| H-1 | Sin pantalla para permisos directos | `apps/web/src/components/configuracion/Usuarios.jsx:31` |
| H-2 | Sin tope de privilegios del actor | `apps/api/migrations/020_administracion_accesos.sql:94-131` |
| H-3 | Importar Excel de precios apagado | `apps/web/src/components/configuracion/Precios.jsx:227-229` |
| H-4 | Opciones sin efecto | `apps/web/src/components/configuracion/estructura.js:298`, `:460` |
| H-5 | `destajo.cuarentena` y objetos vacíos en el mapa de etiquetas | `apps/web/src/components/configuracion/estructura.js:1138`, `:1143` |
| H-6 | Inactividad y preferencias sin efecto | `apps/api/src/modulos/cuenta.js:54-56`; `apps/api/src/app.js:141` |
| H-7 | Sin prueba de INSERT directo en `user_grants` | spec §6 |
| H-8 | Choques C-7, ACC-04 y ARR-09 sin salida elegida | `spec.md` §9.2 |

## Pendientes de construir (trazabilidad 2026-11-28)
- [ ] PEND-16-001: Cargar la lista real de 10 grupos como catálogo de la instalación, fuera de Git (PRO-01 g1 a g10; requiere autorización de David; no se construye sin ella)
- [ ] PEND-16-002: Sustituir las áreas cargadas por las 8 del laboratorio (SUP-10; espera respuesta del laboratorio: SUP-23; requiere autorización de David; no se construye sin ella)
