---
status: migrated
fecha: 2026-11-24
actualizada: 2026-11-27
fuente: commit b52b470 (origin/dev, con los PR #256 y #257)
---

**Completada 2026-11-27: lectura completa y contraste con 11-27 (entregas del laboratorio, ERP-CARGA-LABORATORIO, BAR-11).**

# Plan técnico migrado: Clientes, clínicas y dentistas

Rutas relativas a `production-board-v2/`. `dentistas.js` sin carpeta es `apps/api/src/modulos/dentistas.js`; `clientes-importacion.js`, `dentistas-importacion.js` y `captura-*.js` son de `apps/api/src/modulos/`; `crm.js` es `apps/api/src/dominio/crm.js`; `comun.js` es `apps/api/src/comun.js`. Líneas verificadas contra `b52b470`. Las fuentes del 2026-11-27 llevan la marca «fuente aún no en dev» y se citan como `origin/<rama>:<ruta>:<línea>`.

## 1. Contexto técnico

- Servidor: módulos ESM en `apps/api/src/modulos/`. Las rutas usan `readRoute` y `commandRoute` de `comun.js:42-92` (importados en `dentistas.js:5`); el orden de rechazo es 401, 403, 400, 404 y los comandos exigen `Idempotency-Key`. Los cuerpos se validan con `zod` (`z.strictObject`, `dentistas.js:836`).
- `attemptCommand` (`apps/api/src/commands.js`): un rechazo de negocio queda guardado como operación `rejected` y se repite igual con la misma clave; la misma clave con otro hash da 409 `OPERACION_REUTILIZADA`; un error que no es `ApiError` hace ROLLBACK y responde 503.
- CSRF: 403 `CSRF_INVALIDO` (`apps/api/src/security.js:47`).
- Base: PostgreSQL. Las altas y ediciones pasan por funciones `crm_*` SECURITY DEFINER; el candado de transición y el vínculo único se repiten en disparadores y restricciones. La traducción de errores de base está en `crm.js:120-131`.
- Un laboratorio por instalación: todas las consultas filtran por `laboratory_id` y las claves son `(laboratory_id, id)`.
- Web: React; carga con `lazy` en `apps/web/src/pages/DashboardPage.jsx:41` y se muestra en `:456`; entrada de menú en `apps/web/src/lib/orderConfig.js:250`.
- Versiones exactas de Fastify, Node, React y Vite: no las verifiqué (ver Dudas de la spec).

## 2. Estructura de archivos

API:
- `dentistas.js` (1107 líneas): 14 lecturas y 13 comandos. Permisos en 24-28; ayudantes `idParam` 29, `busqueda` 30, `registrarEntidadArchivo` 79-82 (import en la línea 12), `validarReferencias` 108-114, `crearCuentaIndependiente` 124-137, `rechazarRepetido` con candado advisory 843-848.
- `clientes-importacion.js` (206 líneas): plantilla 137, validación 144, POST 173-205; `leerArchivo` 60-73; `auditarRechazo` 80-81.
- `dentistas-importacion.js` (244 líneas): plantilla 170, validación 177, POST 206-242; `leerArchivo` 58-71; `auditarRechazo` 77-78.
- `crm.js`: catálogos, validadores, SQL de órdenes y cargos, reglas de estado y de transición, traducción de errores.
- `apps/api/src/dominio/xlsx-seguro.js` (358 líneas): `leerLibroSeguro`, `construirPlantilla`, `RechazoArchivo`.
- `apps/api/src/ajustes/dentistas.js:10` (`clientes.transiciones`) y `apps/api/src/ajustes/base.js:30,33,35,49` (`clientes.matriz`, `clientes.independientes`, `clientes.estados`, `finanzas.credito`; su esquema en 50).
- `apps/api/src/ajustes-fabrica.js:11-27` e `apps/api/src/instalar.js:89-98`: `npm run instalar` carga `clientes.estados`, `clientes.transiciones` y `finanzas.credito` en su revisión 1 (D3).
- `apps/api/src/privilegios/021_clientes.js`, `030_crm.js`, `231_retiro_segmentos_descuento_dentista.js`.
- `apps/api/src/customer-access.js:133` lee `clientes.independientes`.
- Semilla de ejemplo: `apps/api/src/semillas/010_base_erp.js:115`.

Web (`apps/web/src/components/dentistas/`, 19 archivos, 4343 líneas): `DentistasPage` (9 pestañas), `Resumen`, `DirectorioClinicas`, `DirectorioDoctores`, `Preferencias`, `Historial`, `Estadisticas`, `EstadoCuenta`, `Notas`, `Archivos`, `FichaClinica`, `FichaDoctor`, `PortalClinica`, `AltaClinica`, `Dialogos`, `Secciones`, `SelectorDentista`, `catalogos`, `shared`. La importación vive en `apps/web/src/components/configuracion/ImportarClientes.jsx` y `ImportarDentistas.jsx` (Configuración, no Dentistas).

Frontera (fuera de este módulo, solo descrita en la spec §8): `captura-usuarios-portal.js`, `captura-clientes.js`, `captura-precios-dentistas.js`, `captura-ordenes.js:77`, `configuracion.js` (invitaciones).

## 3. Tablas y migraciones

| Migración | Aporta |
|---|---|
| `002_order_customers.sql` | `customers` (2-7), `customer_dentists` (8-13); `immutable_order_customer` (50-54); `immutable_customer_kind` y `protect_customer_kind` (55-58). |
| `021_clientes.sql` | `price_lists` (8-16), `price_list_items` (20-27), `customer_segments` (38; borrada por la 231), `customer_profiles` (53-74; único `customer_profiles_code` en 75), `customer_contacts` (89-99), `customer_portal_settings` (104-115), `dentist_profiles` (120-133; único en 134), `crm_notes` (143-156); `guard_crm_note` (158-166, disparador 167); `crm_upsert_customer` (182-199), `crm_upsert_dentist` (201-217), `crm_set_dentist_link` (219-240). |
| `030_crm.sql` | `guard_customer_status` (37-49, disparador 50); comandos `cambiarEstadoClienteCrm` y `guardarPreferenciasDentista` (58). |
| `064_nombre_visible_normalizado.sql` | Trata de `users.display_name` (nombre sin acentos), no de clientes. |
| `104_captura_actores.sql` | `branch_required` (14), columnas del portal (15-19), `customer_branches` (20-26), `customer_branch_id` en `customer_dentists` (27-28), `order_context_dentist_scope` y `order_context_branch_scope` (31-40), `customer_portal_policy_versions` (41-49), `capture_unique_dentist_link` (54-63; restricción `capture_dentist_one_active_customer`). |
| `108_captura_precios.sql` | `price_key`, `zero_declared` y `zero_reason` en `price_list_items`. |
| `173` | Tablas del ciclo de usuarios de portal (2-32); frontera con Captura. |
| `212` | `customer_price_visibility_versions` (5-13). |
| `213_clientes_importacion.sql` | Comando `importarClientes` en las funciones controladas (7-24). |
| `221_dentistas_importacion.sql` | Comando `importarDentistas` (8-66). |
| `222` | Neutraliza la aprobación clínica de la 124. |
| `223_retiro_descuento_dentista.sql` | Superada por la 231. |
| `224_cliente_tecnico.sql` | Creó `customer_profiles.is_technician`; superada por la 232. |
| `231_retiro_segmentos_descuento_dentista.sql` | D1: borra `customer_segments`, `customer_segment_scopes`, `customer_profiles.segment_id`, `dentist_profiles.discount_pct` y las columnas de segmento y descuento de `order_quotes` y `order_quote_works`; recrea `capture_check_quote_total`. El contrato `privilegios/231_...js` retira los privilegios de `021_clientes.js` y `108_captura_precios.js`. |
| `232_retiro_cliente_tecnico.sql` | D2: borra `customer_profiles.is_technician`. |

169 (`cancelarTrabajoCaptura`) y 174 (alta directa, tablas `capture_preparations` y `capture_prepared_*`) se leyeron completas: son de Captura y no cambian tablas de Dentistas.

Valores: `customers.kind` es `independent_dentist` o `clinic`. Estado comercial: `prospecto`, `activo`, `suspendido`, `inactivo` (la pantalla muestra `inactivo` como «Baja», D4; las flechas las fija la configuración, con valores iniciales de `instalar`, D3).

## 4. Endpoints

Todos bajo `/api/v1/dentistas`. «Lectura» = `readRoute`, «Comando» = `commandRoute` (con `Idempotency-Key` y acuse). Privilegios: L = `dentistas.leer`, G = `dentistas.gestionar`, N = `dentistas.notas`, E = además `ordenes.economia` o `finanzas.leer`.

| Método y ruta | Tipo | Privilegio | Archivo:línea |
|---|---|---|---|
| GET `/buscar` | Lectura | L | `dentistas.js:197` (esquema 193-196) |
| GET `/opciones` | Lectura | L | `dentistas.js:215` |
| GET `/resumen` | Lectura | L | `dentistas.js:234` |
| GET `/clientes` | Lectura | L | `dentistas.js:296` |
| GET `/clientes/:id` | Lectura | L (condiciones con E) | `dentistas.js:330` |
| GET `/clientes/:id/portal` | Lectura | L | `dentistas.js:376` |
| GET `/doctores` | Lectura | L | `dentistas.js:469` (esquema 466-468) |
| GET `/doctores/:id` | Lectura | L | `dentistas.js:513` |
| GET `/historial` | Lectura | L | `dentistas.js:570` |
| GET `/estadisticas` | Lectura | L | `dentistas.js:595` |
| GET `/estado-cuenta` | Lectura | L y E | `dentistas.js:683` |
| GET `/estado-cuenta/clientes/:id` | Lectura | L y E | `dentistas.js:718` |
| GET `/notas` | Lectura | L | `dentistas.js:747` |
| GET `/archivos` | Lectura | L | `dentistas.js:808` |
| POST `/notas` (`registrarNotaCrm`) | Comando | N | `dentistas.js:769` |
| POST `/notas/:id/resolucion` (`resolverAlertaCrm`) | Comando | N | `dentistas.js:790` |
| POST `/clientes` (`guardarCliente`) | Comando | G (condiciones con E) | `dentistas.js:850` |
| POST `/clientes/:id` (`guardarCliente`) | Comando | G (condiciones con E) | `dentistas.js:890` |
| POST `/clientes/:id/estado` (`cambiarEstadoClienteCrm`) | Comando | G | `dentistas.js:919` |
| POST `/clientes/:id/contactos` (`guardarContactoCliente`) | Comando | G | `dentistas.js:940` |
| POST `/clientes/:id/contactos/:contactId` (`guardarContactoCliente`) | Comando | G | `dentistas.js:953` |
| POST `/clientes/:id/portal/configuracion` (`guardarPortalCliente`) | Comando | G | `dentistas.js:976` |
| POST `/vinculos` (`vincularDentista`) | Comando | G | `dentistas.js:1001` |
| POST `/doctores` (`guardarDentista`) | Comando | G | `dentistas.js:1027` |
| POST `/doctores/:id` (`guardarDentista`) | Comando | G | `dentistas.js:1051` |
| POST `/doctores/:id/preferencias` (`guardarPreferenciasDentista`) | Comando | G | `dentistas.js:1071` |
| POST `/doctores/:id/cuenta-independiente` (`guardarDentista`) | Comando | G | `dentistas.js:1090` |
| GET `/clientes/importacion/plantilla` | Lectura | G | `clientes-importacion.js:137` |
| POST `/clientes/importacion/validacion` | Validación sin efectos | G | `clientes-importacion.js:144` |
| POST `/clientes/importacion` (`importarClientes`) | Comando | G | `clientes-importacion.js:173-205` |
| GET `/doctores/importacion/plantilla` | Lectura | G | `dentistas-importacion.js:170` |
| POST `/doctores/importacion/validacion` | Validación sin efectos | G | `dentistas-importacion.js:177` |
| POST `/doctores/importacion` (`importarDentistas`) | Comando | G | `dentistas-importacion.js:206-242` |

Total: 33 rutas (14 lecturas y 13 comandos del módulo, más 6 de importación). El método HTTP de las rutas de edición lo tomé del patrón `command(...)`; no leí el verbo en cada una (ver Dudas).

Enviar `tecnico` a `/doctores/:id/cuenta-independiente` da 400 por el `strictObject` (`dentistas.js:1025`), sin código propio (D2).

### 4.1 Parámetros y límites por ruta

| Ruta | Límites |
|---|---|
| `/buscar` | texto hasta 100 (`dentistas.js:30`); ids hasta 50; límite 50, por defecto 20. |
| `/clientes` | límite 100, por defecto 60; cursor ligado al filtro (`comun.js:152-165`). |
| `/historial` | límite 100, por defecto 50. |
| `/resumen` | listas de 5 y 20 renglones. |
| `/clientes/:id/portal` | hasta 500 renglones por lista; alerta de vencimiento a 7 días. |
| `/estadisticas` | periodos `30d`, `90d`, `anio`, `12m`, `todo`. |
| `/archivos` | categoría `^[a-z0-9][a-z0-9_.-]{0,39}$`; `incluir_retirados` 0 o 1; sin economía oculta `visibility<>'comercial'` (819). |
| Altas | clínica 1-200; contacto 1-160; nota 4000; motivo de estado 500; contactos 20 al crear y 50 activos; dentistas por clínica 200; canales 4; visibilidad 5; clínicas por dentista 50; técnicas 20 de 200. |

### 4.2 Códigos de error

Propios: `NO_ENCONTRADO` (404), `NO_ES_CLINICA` (384), `PERFIL_INEXISTENTE` (926), `SIN_CAMBIO` (927), `TRANSICION_INVALIDA`, `CODIGO_DUPLICADO`, `NOMBRE_DUPLICADO`, `ESTADO_INICIAL_NO_PERMITIDO` (861), `DENTISTA_INEXISTENTE` (866; 422 en alta de clínica), `DENTISTA_INACTIVO` (867, 1009, 1095), `LIMITE_CONTACTOS` (946), `CONTACTO_RESPONSABLE` (963-966), `CUENTA_INDEPENDIENTE_OCUPADA` (1011), `OPCION_NO_DISPONIBLE` (126, 1034-1035), `CUENTA_EXISTENTE` (1098), `NO_ES_ALERTA` (796), `ALERTA_RESUELTA` (797), `REVISION_CAMBIO`, `DATOS_INVALIDOS`, `CURSOR_INCOMPATIBLE`, `DENTISTA_CON_CLIENTE_ACTIVO`, `TIPO_INMUTABLE`, `CONFIGURACION_PENDIENTE` (`comun.js:180-182`), `OPERACION_REUTILIZADA`, `CSRF_INVALIDO`.

De importación: `CARGA_INVALIDA` (422), `ARCHIVO_RECHAZADO` (422), `SOLICITUD_DEMASIADO_GRANDE` (413).

Traducción de la base (`crm.js:120-131`): `NO_AUTORIZADO` 403, `DATOS_INVALIDOS` 422, `TIPO_INMUTABLE` 409, `CLIENTE_INEXISTENTE` 404, `DENTISTA_INEXISTENTE` 404, `TRANSICION_INVALIDA` 409, `CONFIGURACION_PENDIENTE` 409; índices `customer_profiles_code` y `dentist_profiles_code` dan 409 `CODIGO_DUPLICADO`; `capture_dentist_one_active_customer` da 409 `DENTISTA_CON_CLIENTE_ACTIVO`.

### 4.3 Notificaciones y auditoría

- Notificaciones: `dentistas.alerta` cuando la nota es alerta con severidad distinta de info (`dentistas.js:782-785`); `cliente.estado` con severidad advertencia si el estado pasa a suspendido o inactivo (`dentistas.js:934-935`); los envía `notify` (`comun.js:202-215`).
- Auditoría: `cliente_creado`, `cliente_editado`, `estado_cambiado`, `contacto_agregado`, `contacto_editado`, `contacto_desactivado`, `portal_configurado`, `vinculo_activado`, `vinculo_desactivado`, `dentista_creado`, `dentista_editado`, `preferencias_guardadas`, `cuenta_independiente_creada`, `alerta_registrada`, `nota_registrada`, `alerta_resuelta`, y de importación `importacion_clientes`, `importacion_dentistas`, `importacion_rechazada`. El audit del vínculo solo se escribe si cambió (`dentistas.js:1014-1016`).

### 4.4 Condiciones comerciales y contacto de facturación

- Alta de clínica: condiciones en 868-872. Edición: `CASE WHEN $12::boolean` en 904-908; sin `condiciones` no cambian lista de precios ni crédito (906-907).
- Sin perfil, la revisión es '0' y editar inserta el perfil (909-912).
- El primer contacto con `es_facturacion` queda de facturación y `responsable` lo sobrescribe (875-879).

### 4.5 Importaciones

Comunes: candado advisory `importarClientes:<lab>` o `importarDentistas:<lab>`; todo o nada (422 `CARGA_INVALIDA`); auditoría final; cuerpo con `file_name` 1-255, `contenido_base64` hasta 7 200 000 con regex y `reference` hasta 200; `bodyLimit` 7 500 000 frente a 256 KiB por defecto (`apps/api/src/app.js:74`); cada archivo rechazado da 422 `ARCHIVO_RECHAZADO` y se audita `importacion_rechazada` con `{motivo, bytes, archivo}` (en la validación, en transacción aparte).

| Aspecto | Clientes | Dentistas |
|---|---|---|
| Columnas | 13, claves en minúscula | 7, texto visible |
| Encabezado | renglón 1 | renglón 1 o 2 (`dentistas-importacion.js:85`) |
| Ejemplos | ninguno | se ignora nombre plegado que empieza por «ejemplo» (101, 119-121) |
| Máximo de filas | 2000 (`clientes-importacion.js:38`; `LIMITES.filas` = 2001 en `apps/api/src/dominio/xlsx-seguro.js:17`) | 2000 |
| Estado inicial | `clientes.transiciones.estados_iniciales` (119) | independiente fijo en `'activo'` (40) |
| Reglas propias | zona en `tech_catalog_items` (120); contacto sin nombre es error (111) | una clínica por renglón por nombre; sin clínica, independiente (226-235) |
| Lock | 180 | 213 |

Filtro seguro (`xlsx-seguro.js`): 5 MiB, 200 entradas, 50 MiB descomprimido, razón 100, 2001 filas, 30 columnas y 10 000 caracteres por celda; motivos `MACROS`, `FORMATO_NO_ADMITIDO`, `RUTA_PELIGROSA`, `ZIP_*`, `XML_INVALIDO`, `XXE`, `NO_ES_LIBRO`, `FORMULA`, `FORMULA_EN_TEXTO`, `TIPO_CELDA`, `HOJA_GRANDE`, `CELDA_GRANDE`, otros.

## 5. Dependencias con otros módulos

- **Órdenes y Captura**: `ORDENES_SQL` y `CARGOS_SQL` (`crm.js:56,78-84`) leen órdenes y cargos; el vínculo único lo exige Captura (migración 104). Las cotizaciones ya no leen segmentos ni descuento del dentista (D1; `apps/api/src/dominio/captura-cotizacion-registro.js:54,57`) y una cotización con precio de origen `segmento` o `segmento_excepcion` lo descarta con `PRECIO_SEGMENTO_RETIRADO` (D5; `apps/api/src/dominio/captura-cotizacion.js:112-117`); el bloqueo por estado y adeudo lo aplica Captura en `apps/api/src/dominio/captura-revision.js:141-146`.
- **Finanzas**: el estado de cuenta usa las cuentas por cobrar y distingue lo «por decidir» (`dentistas.js:718`; pruebas `vencidos-*`). `credit_days` fija el vencimiento del cargo (`apps/api/src/dominio/ordenes.js:139-141`) y `credit_limit` se compara con el saldo (`apps/api/src/modulos/finanzas.js:276,285`).
- **Archivos**: `registrarEntidadArchivo('cliente'|'dentista')` (`dentistas.js:79-82`).
- **Configuración**: `clientes.transiciones`, `clientes.independientes`, `clientes.matriz`, `clientes.estados`, `finanzas.credito`; catálogos de zonas y sedes; la UI de importación está en Configuración; invitaciones de usuarios del portal.
- **Notificaciones y auditoría**: `notify` y `audit` de `comun.js`.
- **Portal del dentista**: la vista previa (`/clientes/:id/portal`) refleja lo que el portal muestra; las cuentas de usuario del portal se gestionan en `captura-usuarios-portal.js` con `configuracion.usuarios` (D7: el director 2 también las administra).
- **Roles**: D6 (CAP-07) cambia la política de nómina de Dirección (`roles-propuestos.js`); no toca este módulo.

## 6. Configuración y ámbitos

| Ámbito | Contenido | Quién lee y escribe |
|---|---|---|
| `clientes.transiciones` | `estados_iniciales` y `transiciones` (máximo 3 destinos, sin transición a sí mismo). El código no trae valor por defecto; `instalar` carga `estados_iniciales ['prospecto','activo']` y sus transiciones (D3), editables. | Lee `configuracion.leer` o `dentistas.leer`; escribe `configuracion.gestionar` (`ajustes/dentistas.js:10`). |
| `clientes.independientes` | `permitir_independientes`, `portal_independientes`. | `ajustes/base.js:33`; `customer-access.js:133`; semilla `010_base_erp.js:115`. |
| `clientes.matriz` | Reglas de matriz y sucursales. | `ajustes/base.js:30`. |
| `clientes.estados` | Catálogo de estados; de fábrica `suspendido` e `inactivo` con `bloquea_aprobacion: true` (D3). | `ajustes/base.js:35`; lo lee Captura en `captura-revision.js:141`. |
| `finanzas.credito` | `dias_credito_default` 30, `avisar_tope_credito` true, `bloquear_con_vencido` false (D3: el adeudo solo avisa). | `ajustes/base.js:49` (esquema 50); `ajustes-fabrica.js:11-27`. |

`dentistas.js` no declara ámbitos ni tareas periódicas propias.

## 7. Contraste con 11-27 (fuente aún no en dev)

Resumen técnico; el detalle está en la spec §9.3. Ninguna de estas fuentes se ha resuelto con una decisión de David, así que el plan no cambia por ellas.

- Migración «día a día» (ARR-06, C-2): `origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:34,123`; el código ya tiene ambas rutas (alta uno por uno e importación).
- Datos fiscales (ARR-08): `origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:35`; propuesta `customer_fiscal_profiles` en `origin/docs/entregas-laboratorio-1127:production-board-v2/docs/ERP-CARGA-LABORATORIO.md:42`; no existe en dev.
- Crédito de 8 clientes (COB-02, COB-06, C-6): `origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:73,110,127`; `credit_days` admite 0 a 365 (`dentistas.js:836-841`).
- Odontólogo o laboratorio (COB-03, C-5): `origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:74,126`; `origin/docs/entregas-laboratorio-1127:production-board-v2/docs/ERP-CARGA-LABORATORIO.md:43` (fuente aún no en dev) nombra `is_technician` y `customer_segments`, ya retirados por 231 y 232 (fila obsoleta frente a dev).
- Accesos por puesto (ACC-01, C-7): `origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:80,128`; fuera de este módulo.
- BAR-11: `origin/dev:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127.md:26-27,36`; fuera de este módulo.
