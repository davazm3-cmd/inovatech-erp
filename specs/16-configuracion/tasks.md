---
status: migrated
fecha: 2026-11-27
fuente: commit b52b470 (rama dev)
modulo: 16-configuracion
---

# Tareas migradas: Configuración

Completada 2026-11-27: lectura completa y contraste con 11-27. `[x]` = existe en el código de `dev`; `[ ]` = no existe. Rutas relativas a `production-board-v2/`.

## API

- [x] Ajustes versionados con `expected_revision`, motivo y bitácora (`apps/api/src/modulos/ajustes.js`)
- [x] 61 ámbitos registrados (`apps/api/src/ajustes/index.js`; `apps/api/src/ajustes/base.js`)
- [x] Apagar una regla exige su permiso, 403 `APAGAR_REGLA_NO_AUTORIZADO` (`apps/api/src/modulos/ajustes.js`)
- [x] Usuarios: estado y roles por funciones controladas (`apps/api/src/modulos/configuracion.js`)
- [x] Invitaciones de un solo uso, 72 h, solo huella (`apps/api/src/modulos/configuracion.js`)
- [x] Roles propios: definir y editar, sin permisos protegidos (`apps/api/src/modulos/configuracion.js`)
- [x] Personal, sedes y catálogos (`apps/api/src/modulos/configuracion.js`)
- [x] Listas de precios, precios y retiro (`apps/api/src/modulos/configuracion.js`)
- [x] Reglas de avisos y auditoría (`apps/api/src/modulos/configuracion.js`)
- [x] Facultad de pago manual sin autoconcesión (`apps/api/src/manual-payment-grants.js`)
- [x] Mi cuenta (`apps/api/src/modulos/cuenta.js`)
- [x] Portal de dentistas: gestión y petición de alta (`apps/api/src/modulos/captura-usuarios-portal.js`)
- [x] Sin autoconcesión de permisos directos: no hay ruta de escritura sobre `user_grants` (`apps/api/src/modulos/configuracion.js`)
- [ ] Pantalla o ruta para conceder permisos directos (hoy solo el propietario de la base; `apps/api/src/instalar.js`)
- [ ] Tope de privilegios del actor al definir roles (no existe; spec §6)

## Base de datos

- [x] `settings_versions`, `settings_current` (`apps/api/migrations/019_base_modulos.sql`)
- [x] `user_invitations` y columnas de OIDC (`apps/api/migrations/020_administracion_accesos.sql`, `apps/api/migrations/057_alta_por_invitacion.sql`)
- [x] Funciones controladas de usuarios y roles (`apps/api/migrations/020_administracion_accesos.sql`)
- [x] Retiro de segmentos y descuento del dentista (`apps/api/migrations/231_retiro_segmentos_descuento_dentista.sql`)

## Configuración e instalación

- [x] Ajustes de fábrica de CAP-04 y accesos (`apps/api/src/instalar.js`)
- [x] Catálogos de fábrica y 76 tipos de aviso (`apps/api/src/avisos-catalogo.js`)
- [x] Dirección con «Política de nómina» (`apps/api/src/roles-propuestos.js`)
- [x] Importación de precios desde Excel: no se construye; el laboratorio captura sus precios desde cero y el botón sigue apagado (David, 2026-12-10) (`apps/web/src/components/configuracion/Precios.jsx`)
- [ ] Checklist de arranque (no existe; `Checklist.jsx` es de Calidad)

## Web

- [x] Categorías, ámbitos, usuarios, portal, mi cuenta, auditoría (`apps/web/src/components/configuracion/estructura.js`; `apps/web/src/components/configuracion/Ambitos.jsx`)
- [x] Recuadros «nada viene precargado» (`apps/web/src/components/configuracion/Ambitos.jsx`)
- [x] Importar clientes y dentistas desde Excel (`apps/web/src/components/configuracion/ImportarClientes.jsx`)
- [ ] Opciones sin efecto: precios con IVA incluido (`apps/web/src/components/configuracion/estructura.js`), tiempo como trabajo

## Pruebas existentes

- [x] Instalación (`apps/api/test-aislado/instalar.test.js`), invitación (`apps/api/test-erp/alta-invitacion.test.js`), configuración (`apps/api/test-erp/configuracion.test.js`)
- [x] Navegador: `tests/configuracion-browser/f1-admin-2.mjs`, `tests/erp-instalacion-datos-laboratorio.e2e.mjs`
- [ ] Contenido de permisos de los nueve roles propuestos
- [ ] Idempotencia de `instalar`
- [ ] INSERT directo en `user_grants` hacia uno mismo
- [ ] 403 del servidor al actuar sobre la propia cuenta en navegador

## Contraste con las respuestas del 2026-11-27

- [x] Leídas y contrastadas en `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md` y `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127.md`; detalle en `spec.md` §9.2
- [x] D7 ya en dev (`docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md`)
- [ ] C-7/ACC-01: producción no entra al sistema; existe el rol `tecnico` (`docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md`)
- [ ] ACC-04: número de equipos en la red (`docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md`)
- [ ] ARR-09: datos del aviso de privacidad (`docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md`)

## Huecos

| # | Hueco | Referencia |
|---|---|---|
| H-1 | Sin pantalla para permisos directos | `apps/web/src/components/configuracion/Usuarios.jsx` |
| H-2 | Sin tope de privilegios del actor | `apps/api/migrations/020_administracion_accesos.sql` |
| H-3 | Importar Excel de precios apagado (se queda así: no se construye, David 2026-12-10) | `apps/web/src/components/configuracion/Precios.jsx` |
| H-4 | Opciones sin efecto | `apps/web/src/components/configuracion/estructura.js` |
| H-5 | `destajo.cuarentena` y objetos vacíos en el mapa de etiquetas | `apps/web/src/components/configuracion/estructura.js` |
| H-6 | Inactividad y preferencias sin efecto | `apps/api/src/modulos/cuenta.js`; `apps/api/src/app.js` |
| H-7 | Sin prueba de INSERT directo en `user_grants` | spec §6 |
| H-8 | Choques C-7, ACC-04 y ARR-09 sin salida elegida | `spec.md` §9.2 |

## Pendientes de construir (trazabilidad 2026-11-28)
- [ ] PEND-16-001: Cargar la lista real de 10 grupos como catálogo de la instalación, fuera de Git (PRO-01 g1 a g10; requiere autorización de David; no se construye sin ella)
- [ ] PEND-16-002: Sustituir las áreas cargadas por las 8 del laboratorio (SUP-10; espera respuesta del laboratorio: SUP-23; requiere autorización de David; no se construye sin ella)
