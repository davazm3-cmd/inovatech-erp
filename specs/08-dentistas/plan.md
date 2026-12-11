---
status: migrated
fecha: 2026-11-24
actualizada: 2026-11-27
fuente: commit b52b470 (dev)
---

**Completada 2026-11-27: lectura completa y contraste con 11-27 (entregas del laboratorio, ERP-CARGA-LABORATORIO, BAR-11).**

# Plan técnico migrado: Clientes, clínicas y dentistas

Rutas relativas a `production-board-v2/`. `dentistas.js` sin carpeta es `apps/api/src/modulos/dentistas.js`; `clientes-importacion.js`, `dentistas-importacion.js` y `captura-*.js` son de `apps/api/src/modulos/`; `crm.js` es `apps/api/src/dominio/crm.js`; `comun.js` es `apps/api/src/comun.js`.

## 1. Contexto técnico

- Servidor: módulos ESM en `apps/api/src/modulos/`. Las rutas usan `readRoute` y `commandRoute` de `comun.js` (importados en `dentistas.js`); el orden de rechazo es 401, 403, 400, 404 y los comandos exigen `Idempotency-Key`. Los cuerpos se validan con `zod` (`z.strictObject`, `dentistas.js`).
- `attemptCommand` (`apps/api/src/commands.js`): un rechazo de negocio queda guardado como operación `rejected` y se repite igual con la misma clave; la misma clave con otro hash da 409 `OPERACION_REUTILIZADA`; un error que no es `ApiError` hace ROLLBACK y responde 503.
- CSRF: 403 `CSRF_INVALIDO` (`apps/api/src/security.js`).
- Base: PostgreSQL. Las altas y ediciones pasan por funciones `crm_*` SECURITY DEFINER; el candado de transición y el vínculo único se repiten en disparadores y restricciones. La traducción de errores de base está en `crm.js`.
- Un laboratorio por instalación: todas las consultas filtran por `laboratory_id` y las claves son `(laboratory_id, id)`.
- Web: React; carga con `lazy` en `apps/web/src/pages/DashboardPage.jsx` y se muestra; entrada de menú en `apps/web/src/lib/orderConfig.js`.
- Versiones exactas de Fastify, Node, React y Vite: no las verifiqué (ver Dudas de la spec).

## 2. Estructura de archivos

API:
- `dentistas.js`: 14 lecturas y 13 comandos. Ayudantes `idParam`, `busqueda`, `registrarEntidadArchivo`, `validarReferencias`, `crearCuentaIndependiente`, `rechazarRepetido` con candado advisory.
- `clientes-importacion.js`: plantilla, validación, POST; `leerArchivo`; `auditarRechazo`.
- `dentistas-importacion.js`: plantilla, validación, POST; `leerArchivo`; `auditarRechazo`.
- `crm.js`: catálogos, validadores, SQL de órdenes y cargos, reglas de estado y de transición, traducción de errores.
- `apps/api/src/dominio/xlsx-seguro.js` (358 líneas): `leerLibroSeguro`, `construirPlantilla`, `RechazoArchivo`.
- `apps/api/src/ajustes/dentistas.js` (`clientes.transiciones`) y `apps/api/src/ajustes/base.js` (`clientes.matriz`, `clientes.independientes`, `clientes.estados`, `finanzas.credito`; su esquema en 50).
- `apps/api/src/ajustes-fabrica.js` e `apps/api/src/instalar.js`: `npm run instalar` carga `clientes.estados`, `clientes.transiciones` y `finanzas.credito` en su revisión 1 (D3).
- `apps/api/src/privilegios/021_clientes.js`, `030_crm.js`, `231_retiro_segmentos_descuento_dentista.js`.
- `apps/api/src/customer-access.js` lee `clientes.independientes`.
- Semilla de ejemplo: `apps/api/src/semillas/010_base_erp.js`.

Web (`apps/web/src/components/dentistas/`, 19 archivos, 4343 líneas): `DentistasPage` (9 pestañas), `Resumen`, `DirectorioClinicas`, `DirectorioDoctores`, `Preferencias`, `Historial`, `Estadisticas`, `EstadoCuenta`, `Notas`, `Archivos`, `FichaClinica`, `FichaDoctor`, `PortalClinica`, `AltaClinica`, `Dialogos`, `Secciones`, `SelectorDentista`, `catalogos`, `shared`. La importación vive en `apps/web/src/components/configuracion/ImportarClientes.jsx` y `ImportarDentistas.jsx` (Configuración, no Dentistas).

Frontera (fuera de este módulo, solo descrita en la spec §8): `captura-usuarios-portal.js`, `captura-clientes.js`, `captura-precios-dentistas.js`, `captura-ordenes.js`, `configuracion.js` (invitaciones).

## 3. Tablas y migraciones

| Migración | Aporta |
|---|---|
| `002_order_customers.sql` | `customers`, `customer_dentists`; `immutable_order_customer`; `immutable_customer_kind` y `protect_customer_kind`. |
| `021_clientes.sql` | `price_lists`, `price_list_items`, `customer_segments` (borrada por la 231), `customer_profiles` (único `customer_profiles_code`), `customer_contacts`, `customer_portal_settings`, `dentist_profiles` (con su único), `crm_notes`; `guard_crm_note` (con su disparador); `crm_upsert_customer`, `crm_upsert_dentist`, `crm_set_dentist_link`. |
| `030_crm.sql` | `guard_customer_status` (con su disparador); comandos `cambiarEstadoClienteCrm` y `guardarPreferenciasDentista`. |
| `064_nombre_visible_normalizado.sql` | Trata de `users.display_name` (nombre sin acentos), no de clientes. |
| `104_captura_actores.sql` | `branch_required`, columnas del portal, `customer_branches`, `customer_branch_id` en `customer_dentists`, `order_context_dentist_scope` y `order_context_branch_scope`, `customer_portal_policy_versions`, `capture_unique_dentist_link` (restricción `capture_dentist_one_active_customer`). |
| `108_captura_precios.sql` | `price_key`, `zero_declared` y `zero_reason` en `price_list_items`. |
| `173` | Tablas del ciclo de usuarios de portal; frontera con Captura. |
| `212` | `customer_price_visibility_versions`. |
| `213_clientes_importacion.sql` | Comando `importarClientes` en las funciones controladas. |
| `221_dentistas_importacion.sql` | Comando `importarDentistas`. |
| `222` | Neutraliza la aprobación clínica de la 124. |
| `223_retiro_descuento_dentista.sql` | Superada por la 231. |
| `224_cliente_tecnico.sql` | Creó `customer_profiles.is_technician`; superada por la 232. |
| `231_retiro_segmentos_descuento_dentista.sql` | D1: borra `customer_segments`, `customer_segment_scopes`, `customer_profiles.segment_id`, `dentist_profiles.discount_pct` y las columnas de segmento y descuento de `order_quotes` y `order_quote_works`; recrea `capture_check_quote_total`. El contrato `privilegios/231_...js` retira los privilegios de `021_clientes.js` y `108_captura_precios.js`. |
| `232_retiro_cliente_tecnico.sql` | D2: borra `customer_profiles.is_technician`. |

169 (`cancelarTrabajoCaptura`) y 174 (alta directa, tablas `capture_preparations` y `capture_prepared_*`) se leyeron completas: son de Captura y no cambian tablas de Dentistas.

Valores: `customers.kind` es `independent_dentist`, `clinic` o laboratorio (migración 237, CX-09). Estado comercial: `prospecto`, `activo`, `suspendido`, `inactivo` (la pantalla muestra `inactivo` como «Baja», D4; las flechas las fija la configuración, con valores iniciales de `instalar`, D3).

## 4. Endpoints

Todos bajo `/api/v1/dentistas`. «Lectura» = `readRoute`, «Comando» = `commandRoute` (con `Idempotency-Key` y acuse). Privilegios: L = `dentistas.leer`, G = `dentistas.gestionar`, N = `dentistas.notas`, E = además `ordenes.economia` o `finanzas.leer`.

| Método y ruta | Tipo | Privilegio | Archivo |
|---|---|---|---|
| GET `/buscar` | Lectura | L | `dentistas.js` |
| GET `/opciones` | Lectura | L | `dentistas.js` |
| GET `/resumen` | Lectura | L | `dentistas.js` |
| GET `/clientes` | Lectura | L | `dentistas.js` |
| GET `/clientes/:id` | Lectura | L (condiciones con E) | `dentistas.js` |
| GET `/clientes/:id/portal` | Lectura | L | `dentistas.js` |
| GET `/doctores` | Lectura | L | `dentistas.js` |
| GET `/doctores/:id` | Lectura | L | `dentistas.js` |
| GET `/historial` | Lectura | L | `dentistas.js` |
| GET `/estadisticas` | Lectura | L | `dentistas.js` |
| GET `/estado-cuenta` | Lectura | L y E | `dentistas.js` |
| GET `/estado-cuenta/clientes/:id` | Lectura | L y E | `dentistas.js` |
| GET `/notas` | Lectura | L | `dentistas.js` |
| GET `/archivos` | Lectura | L | `dentistas.js` |
| POST `/notas` (`registrarNotaCrm`) | Comando | N | `dentistas.js` |
| POST `/notas/:id/resolucion` (`resolverAlertaCrm`) | Comando | N | `dentistas.js` |
| POST `/clientes` (`guardarCliente`) | Comando | G (condiciones con E) | `dentistas.js` |
| POST `/clientes/:id` (`guardarCliente`) | Comando | G (condiciones con E) | `dentistas.js` |
| POST `/clientes/:id/estado` (`cambiarEstadoClienteCrm`) | Comando | G | `dentistas.js` |
| POST `/clientes/:id/contactos` (`guardarContactoCliente`) | Comando | G | `dentistas.js` |
| POST `/clientes/:id/contactos/:contactId` (`guardarContactoCliente`) | Comando | G | `dentistas.js` |
| POST `/clientes/:id/portal/configuracion` (`guardarPortalCliente`) | Comando | G | `dentistas.js` |
| POST `/vinculos` (`vincularDentista`) | Comando | G | `dentistas.js` |
| POST `/doctores` (`guardarDentista`) | Comando | G | `dentistas.js` |
| POST `/doctores/:id` (`guardarDentista`) | Comando | G | `dentistas.js` |
| POST `/doctores/:id/preferencias` (`guardarPreferenciasDentista`) | Comando | G | `dentistas.js` |
| POST `/doctores/:id/cuenta-independiente` (`guardarDentista`) | Comando | G | `dentistas.js` |
| GET `/clientes/importacion/plantilla` | Lectura | G | `clientes-importacion.js` |
| POST `/clientes/importacion/validacion` | Validación sin efectos | G | `clientes-importacion.js` |
| POST `/clientes/importacion` (`importarClientes`) | Comando | G | `clientes-importacion.js` |
| GET `/doctores/importacion/plantilla` | Lectura | G | `dentistas-importacion.js` |
| POST `/doctores/importacion/validacion` | Validación sin efectos | G | `dentistas-importacion.js` |
| POST `/doctores/importacion` (`importarDentistas`) | Comando | G | `dentistas-importacion.js` |

Total: 33 rutas (14 lecturas y 13 comandos del módulo, más 6 de importación). El método HTTP de las rutas de edición lo tomé del patrón `command(...)`; no leí el verbo en cada una (ver Dudas).

Enviar `tecnico` a `/doctores/:id/cuenta-independiente` da 400 por el `strictObject` (`dentistas.js`), sin código propio (D2).

### 4.1 Parámetros y límites por ruta

| Ruta | Límites |
|---|---|
| `/buscar` | texto hasta 100 (`dentistas.js`); ids hasta 50; límite 50, por defecto 20. |
| `/clientes` | límite 100, por defecto 60; cursor ligado al filtro (`comun.js`). |
| `/historial` | límite 100, por defecto 50. |
| `/resumen` | listas de 5 y 20 renglones. |
| `/clientes/:id/portal` | hasta 500 renglones por lista; alerta de vencimiento a 7 días. |
| `/estadisticas` | periodos `30d`, `90d`, `anio`, `12m`, `todo`. |
| `/archivos` | categoría `^[a-z0-9][a-z0-9_.-]{0,39}$`; `incluir_retirados` 0 o 1; sin economía oculta `visibility<>'comercial'`. |
| Altas | clínica 1-200; contacto 1-160; nota 4000; motivo de estado 500; contactos 20 al crear y 50 activos; dentistas por clínica 200; canales 4; visibilidad 5; clínicas por dentista 50; técnicas 20 de 200. |

### 4.2 Códigos de error

Propios: `NO_ENCONTRADO` (404), `NO_ES_CLINICA`, `PERFIL_INEXISTENTE`, `SIN_CAMBIO`, `TRANSICION_INVALIDA`, `CODIGO_DUPLICADO`, `NOMBRE_DUPLICADO`, `ESTADO_INICIAL_NO_PERMITIDO`, `DENTISTA_INEXISTENTE` (422 en alta de clínica), `DENTISTA_INACTIVO`, `LIMITE_CONTACTOS`, `CONTACTO_RESPONSABLE`, `CUENTA_INDEPENDIENTE_OCUPADA`, `OPCION_NO_DISPONIBLE`, `CUENTA_EXISTENTE`, `NO_ES_ALERTA`, `ALERTA_RESUELTA`, `REVISION_CAMBIO`, `DATOS_INVALIDOS`, `CURSOR_INCOMPATIBLE`, `DENTISTA_CON_CLIENTE_ACTIVO`, `TIPO_INMUTABLE`, `CONFIGURACION_PENDIENTE` (`comun.js`), `OPERACION_REUTILIZADA`, `CSRF_INVALIDO`.

De importación: `CARGA_INVALIDA` (422), `ARCHIVO_RECHAZADO` (422), `SOLICITUD_DEMASIADO_GRANDE` (413).

Traducción de la base (`crm.js`): `NO_AUTORIZADO` 403, `DATOS_INVALIDOS` 422, `TIPO_INMUTABLE` 409, `CLIENTE_INEXISTENTE` 404, `DENTISTA_INEXISTENTE` 404, `TRANSICION_INVALIDA` 409, `CONFIGURACION_PENDIENTE` 409; índices `customer_profiles_code` y `dentist_profiles_code` dan 409 `CODIGO_DUPLICADO`; `capture_dentist_one_active_customer` da 409 `DENTISTA_CON_CLIENTE_ACTIVO`.

### 4.3 Notificaciones y auditoría

- Notificaciones: `dentistas.alerta` cuando la nota es alerta con severidad distinta de info (`dentistas.js`); `cliente.estado` con severidad advertencia si el estado pasa a suspendido o inactivo (`dentistas.js`); los envía `notify` (`comun.js`).
- Auditoría: `cliente_creado`, `cliente_editado`, `estado_cambiado`, `contacto_agregado`, `contacto_editado`, `contacto_desactivado`, `portal_configurado`, `vinculo_activado`, `vinculo_desactivado`, `dentista_creado`, `dentista_editado`, `preferencias_guardadas`, `cuenta_independiente_creada`, `alerta_registrada`, `nota_registrada`, `alerta_resuelta`, y de importación `importacion_clientes`, `importacion_dentistas`, `importacion_rechazada`. El audit del vínculo solo se escribe si cambió (`dentistas.js`).

### 4.4 Condiciones comerciales y contacto de facturación

- Alta de clínica: condiciones. Edición: `CASE WHEN $12::boolean`; sin `condiciones` no cambian lista de precios ni crédito.
- Sin perfil, la revisión es '0' y editar inserta el perfil.
- El primer contacto con `es_facturacion` queda de facturación y `responsable` lo sobrescribe.

### 4.5 Importaciones

Comunes: candado advisory `importarClientes:<lab>` o `importarDentistas:<lab>`; todo o nada (422 `CARGA_INVALIDA`); auditoría final; cuerpo con `file_name` 1-255, `contenido_base64` hasta 7 200 000 con regex y `reference` hasta 200; `bodyLimit` 7 500 000 frente a 256 KiB por defecto (`apps/api/src/app.js`); cada archivo rechazado da 422 `ARCHIVO_RECHAZADO` y se audita `importacion_rechazada` con `{motivo, bytes, archivo}` (en la validación, en transacción aparte).

| Aspecto | Clientes | Dentistas |
|---|---|---|
| Columnas | 13, claves en minúscula | 7, texto visible |
| Encabezado | renglón 1 | renglón 1 o 2 (`dentistas-importacion.js`) |
| Ejemplos | ninguno | se ignora nombre plegado que empieza por «ejemplo» |
| Máximo de filas | 2000 (`clientes-importacion.js`; `LIMITES.filas` = 2001 en `apps/api/src/dominio/xlsx-seguro.js`) | 2000 |
| Estado inicial | `clientes.transiciones.estados_iniciales` | independiente fijo en `'activo'` |
| Reglas propias | zona en `tech_catalog_items`; contacto sin nombre es error | una clínica por renglón por nombre; sin clínica, independiente |
| Lock | 180 | 213 |

Filtro seguro (`xlsx-seguro.js`): 5 MiB, 200 entradas, 50 MiB descomprimido, razón 100, 2001 filas, 30 columnas y 10 000 caracteres por celda; motivos `MACROS`, `FORMATO_NO_ADMITIDO`, `RUTA_PELIGROSA`, `ZIP_*`, `XML_INVALIDO`, `XXE`, `NO_ES_LIBRO`, `FORMULA`, `FORMULA_EN_TEXTO`, `TIPO_CELDA`, `HOJA_GRANDE`, `CELDA_GRANDE`, otros.

## 5. Dependencias con otros módulos

- **Órdenes y Captura**: `ORDENES_SQL` y `CARGOS_SQL` (`crm.js`) leen órdenes y cargos; el vínculo único lo exige Captura (migración 104). Las cotizaciones ya no leen segmentos ni descuento del dentista (D1; `apps/api/src/dominio/captura-cotizacion-registro.js`) y una cotización con precio de origen `segmento` o `segmento_excepcion` lo descarta con `PRECIO_SEGMENTO_RETIRADO` (D5; `apps/api/src/dominio/captura-cotizacion.js`); el bloqueo por estado y adeudo lo aplica Captura en `apps/api/src/dominio/captura-revision.js`.
- **Finanzas**: el estado de cuenta usa las cuentas por cobrar y distingue lo «por decidir» (`dentistas.js`; pruebas `vencidos-*`). `credit_days` fija el vencimiento del cargo (`apps/api/src/dominio/ordenes.js`) y `credit_limit` se compara con el saldo (`apps/api/src/modulos/finanzas.js`).
- **Archivos**: `registrarEntidadArchivo('cliente'|'dentista')` (`dentistas.js`).
- **Configuración**: `clientes.transiciones`, `clientes.independientes`, `clientes.matriz`, `clientes.estados`, `finanzas.credito`; catálogos de zonas y sedes; la UI de importación está en Configuración; invitaciones de usuarios del portal.
- **Notificaciones y auditoría**: `notify` y `audit` de `comun.js`.
- **Portal del dentista**: la vista previa (`/clientes/:id/portal`) refleja lo que el portal muestra; las cuentas de usuario del portal se gestionan en `captura-usuarios-portal.js` con `configuracion.usuarios` (D7: el director 2 también las administra).
- **Roles**: D6 (CAP-07) cambia la política de nómina de Dirección (`roles-propuestos.js`); no toca este módulo.

## 6. Configuración y ámbitos

| Ámbito | Contenido | Quién lee y escribe |
|---|---|---|
| `clientes.transiciones` | `estados_iniciales` y `transiciones` (máximo 3 destinos, sin transición a sí mismo). El código no trae valor por defecto; `instalar` carga `estados_iniciales ['prospecto','activo']` y sus transiciones (D3), editables. | Lee `configuracion.leer` o `dentistas.leer`; escribe `configuracion.gestionar` (`ajustes/dentistas.js`). |
| `clientes.independientes` | `permitir_independientes`, `portal_independientes`. | `ajustes/base.js`; `customer-access.js`; semilla `010_base_erp.js`. |
| `clientes.matriz` | Reglas de matriz y sucursales. | `ajustes/base.js`. |
| `clientes.estados` | Catálogo de estados; de fábrica `suspendido` e `inactivo` con `bloquea_aprobacion: true` (D3). | `ajustes/base.js`; lo lee Captura en `captura-revision.js`. |
| `finanzas.credito` | `dias_credito_default` 30, `avisar_tope_credito` true, `bloquear_con_vencido` false (D3: el adeudo solo avisa). | `ajustes/base.js` ; `ajustes-fabrica.js`. |

`dentistas.js` no declara ámbitos ni tareas periódicas propias.

## 7. Contraste con 11-27

Resumen técnico; el detalle está en la spec §9.3. Ninguna de estas fuentes se ha resuelto con una decisión de David, así que el plan no cambia por ellas.

- Migración «día a día» (ARR-06, C-2): `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md`; el código ya tiene ambas rutas (alta uno por uno e importación).
- Datos fiscales (ARR-08): `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md`; propuesta `customer_fiscal_profiles` en `production-board-v2/docs/ERP-CARGA-LABORATORIO.md`; no existe en dev. Se capturan en el alta del dentista independiente o de la clínica, por construir y sin reglas fiscales (David, 2026-12-10).
- Crédito de 8 clientes (COB-02, COB-06, C-6): `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md`; independientes del grupo «Pago semanal» (David, 2026-12-10, C-6); `credit_days` admite 0 a 365 (`dentistas.js`).
- Odontólogo o laboratorio (COB-03, C-5): `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md`; `production-board-v2/docs/ERP-CARGA-LABORATORIO.md` nombra `is_technician` y `customer_segments`, ya retirados por 231 y 232 (fila obsoleta frente a dev).
- Accesos por puesto (ACC-01, C-7): `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md`; fuera de este módulo.
- BAR-11: `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127.md`; fuera de este módulo.
