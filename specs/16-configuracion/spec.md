---
status: migrated
fecha: 2026-11-27
fuente: commit b52b470 (rama dev, incluye los PR #256 y #257), ingeniería inversa de production-board-v2; contraste con las respuestas del laboratorio del 2026-11-27 aún no fusionadas
modulo: 16-configuracion (Configuración: ajustes versionados, catálogos, usuarios, invitaciones, roles, instalación y recuadros «nada viene precargado»)
---

# Especificación migrada: Configuración

Completada 2026-11-27: lectura completa y contraste con 11-27.

Todas las rutas son relativas a `production-board-v2/`, salvo `docs/` (raíz del repositorio) y las citas `origin/<rama>:<ruta>:<línea>`, que son fuentes aún no en dev. Las rutas de la API cuelgan de `apps/api/src/`. Describe lo que el código hace hoy; no agrega reglas.

## 1. Resumen

**Qué es «Configuración».** Es el lugar donde el laboratorio ajusta, sin tocar código, lo que cada módulo necesita: ajustes versionados por ámbito, catálogos técnicos, personal y sedes, listas y precios, avisos, usuarios, invitaciones y roles, la facultad de pago manual, la auditoría y la cuenta propia. También cubre la instalación real (`apps/api/src/instalar.js`), que deja la base lista sin datos de ejemplo.

Rasgos de diseño:

- **Ajustes versionados.** Cada ámbito vive en `settings_versions` (inmutable) con un puntero en `settings_current` (`apps/api/migrations/019_base_modulos.sql`: tablas en `:59-69` y `:70-82`). Guardar exige `expected_revision` y un motivo de 1 a 500 caracteres; hay 61 ámbitos registrados (`apps/api/src/ajustes/index.js`): 21 en `ajustes/base.js`, 10 en `ajustes/captura.js` y 22 en el resto de módulos. Los módulos que dependen de un ajuste sin valor de fábrica avisan «nada viene precargado» (sección 4, Recuadros).
- **Orden del guardado** (`apps/api/src/modulos/ajustes.js:67-92`): valida (422 `DATOS_INVALIDOS`), bloquea la fila con `SELECT FOR UPDATE` (`:79`), compara revisión (409 `REVISION_CAMBIO`, `:81`), aplica `apagarExige` (403 `APAGAR_REGLA_NO_AUTORIZADO`, `:82`), inserta versión y puntero (`:83-87`) y escribe la bitácora `configuracion_guardada` (`:88-89`).
- **Usuarios, roles e invitaciones por funciones controladas.** El runtime no escribe `users`, `roles`, `user_roles`, `role_permissions`, `user_grants` ni `user_identities`: lo hace con funciones SQL `SECURITY DEFINER` (`apps/api/migrations/020_administracion_accesos.sql`) que repiten las reglas en la base.
- **Permiso protegido.** `configuracion.usuarios` no se concede por rol, solo directo a personas y por el propietario de la base (`apps/api/src/modulos/configuracion.js:53`; `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:451`).
- **Sesión.** OIDC con PKCE y nonce (`apps/api/src/oidc.js:153-162`); los permisos se recalculan en cada petición (`apps/api/src/security.js:18-31`); `auth_revision` es solo presentación.
- Todo comando lleva `Idempotency-Key`, acuse y, en ajustes, `expected_revision`. Un laboratorio por instalación; claves compuestas con `laboratory_id`.

**Autoconcesión (respuesta pedida por David).** Nadie con `configuracion.usuarios` puede concederse permisos directos a sí mismo, ni por la API ni por la base: desde Configuración no existe ninguna ruta de escritura sobre `user_grants` (solo se lee, `apps/api/src/modulos/configuracion.js:387-389`); las únicas escrituras en el código son del propietario (`apps/api/src/seed.js:53-54`, `apps/api/src/instalar.js:72`, `apps/api/src/semillas/010_base_erp.js:38`). Detalle y matiz en la sección 6.

## 2. Actores

- Quien lee Configuración: `configuracion.leer`; quien escribe ajustes, catálogos, personal y sedes: `configuracion.gestionar` o el permiso propio del módulo dueño (`apps/api/src/modulos/configuracion.js:42-47`, `:59`).
- Quien administra usuarios, invitaciones y roles: `configuracion.usuarios` (protegido). De fábrica solo la cuenta Administración lo tiene en la semilla (`apps/api/src/semillas/010_base_erp.js:38`). **D7 (David, 2026-11-27, ya en dev):** el director 2 también administra usuarios, concedido directo a la persona; no cambia ningún rol ni `instalar.js` (`docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:113`, `:451`).
- Quien apaga una regla de cuatro ojos: `nomina.politica` o `finanzas.politica_pagos_manuales` (`apps/api/src/modulos/ajustes.js:12-30`). Administración y Dirección traen `nomina.politica` de fábrica (PR #257; `apps/api/src/roles-propuestos.js:33-37`).
- Quien ve la auditoría: `auditoria.leer` (`apps/api/src/modulos/configuracion.js:665`).
- Cualquier persona con sesión: su propia cuenta (nombre, puesto, teléfono, correo de contacto, preferencias, cierre de sesiones) (`apps/api/src/modulos/cuenta.js:45`, `:66`, `:94`, `:115`).
- Persona invitada: acepta con un código de un solo uso (`apps/api/src/oidc.js:243-278`).
- Usuario del portal de dentistas: se pide el alta sin permiso global (`apps/api/src/modulos/captura-usuarios-portal.js:61-75`); su gestión exige `configuracion.usuarios` (`:22`, `:28`, `:38`, `:50`).
- Personal por puesto (no por nombre): director 1, director 2, asistente de dirección, jefa de producción (`docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:385`). La asignación a puestos de los roles propuestos sigue siendo una decisión del laboratorio (ACC-05).

## 3. Escenarios de usuario

Cada uno cita la prueba de la que se derivó; las pruebas se leyeron, no se ejecutaron (sección 12).

- **E1. Instalación real.** Migraciones y `npm run instalar` dejan la base sin datos de ejemplo: roles propuestos, 76 tipos de aviso, catálogos de fábrica y los ajustes de CAP-04 con revisión 1 (`apps/api/test-aislado/instalar.test.js:38`, `:46-52`, `:66-84`; fábrica en `apps/api/src/instalar.js:86-98`).
- **E2. Recuadros «nada viene precargado».** La instalación muestra al menos 70 avisos `aviso-datos-<id>` y no inventa valores (`tests/erp-instalacion-datos-laboratorio.e2e.mjs:33-49`, `:86-136`; AUD-100 en `:138-177`).
- **E3. Guardar un ámbito.** Un ajuste válido crea versión nueva; revisión vieja da 409; datos inválidos 422 (`apps/api/test-erp/configuracion.test.js:97-132`).
- **E4. Apagar una regla sin permiso.** 403 `APAGAR_REGLA_NO_AUTORIZADO` y sin escritura; con permiso, 200 y bitácora (`apps/api/test-erp/nomina-cuatro-ojos.test.js:216`, `:287`; `apps/api/test-erp/finanzas-facultad-autoconcesion.test.js:161`; `apps/api/test-erp/cxp-excedente-recalculo.test.js:233`).
- **E5. Invitar.** El código aparece una sola vez, vale 72 h y solo se guarda su huella; con la invitación apagada, 409 `INVITACIONES_DESHABILITADAS` (`apps/api/test-erp/alta-invitacion.test.js:85`, `:90-99`, `:136-139`; `apps/api/src/modulos/configuracion.js:326`). En navegador: `tests/configuracion-browser/f1-admin-2.mjs:13-35` y `tests/erp-invitacion.e2e.mjs:80-117` (solo con `--instalar`).
- **E6. Aceptar la invitación.** Un código usado, vencido o cancelado no sirve; la identidad queda vinculada (`apps/api/test-erp/alta-invitacion.test.js:158`, `:204-224`).
- **E7. Roles protegidos.** Un rol con `configuracion.usuarios` no se define ni se concede: 403 `PERMISO_PROTEGIDO` (`apps/api/test-erp/configuracion.test.js:161-165`, `:235`).
- **E8. Automodificación.** Editar un rol propio, cambiar el estado propio o la propia membresía da 403 `AUTOMODIFICACION_NO_PERMITIDA` (`apps/api/test-erp/configuracion.test.js:201`, `:219`, `:246`, `:256-257`).
- **E9. Portal de dentistas.** Pedir, aprobar y suspender cuentas del portal; el portal no recibe roles internos (`apps/api/test-erp/captura-usuarios-portal.test.js:46`, `:187`, `:213`; `tests/captura-usuarios-portal.e2e.mjs:51-97`).
- **E10. Facultad de pago manual.** Conceder, retirar y la regla de no autoconcederse (`tests/erp-concesiones-pago.e2e.mjs:108-325`; `apps/api/src/manual-payment-grants.js:93-95`).
- **E11. Formularios.** Validaciones de la pantalla de Configuración (AUD-23/32/46/93) y cambios sin guardar (`tests/configuracion-formularios.test.mjs:156-184`, `:361-477`; `tests/cambios-sin-guardar-regla.e2e.mjs:144-250`).
- **E12. Visibilidad por rol.** Cada rol ve las categorías que le tocan (`tests/configuracion-browser/f3-visibilidad.mjs:28-148`; `f1-roles.mjs`, `f2-roles.mjs`).

## 4. Requisitos funcionales

### Ajustes versionados

- **CFG-FR-001.** El sistema registra 61 ámbitos de ajustes con su esquema, permiso de lectura y de escritura (`apps/api/src/ajustes/index.js`; base `apps/api/src/ajustes/base.js:13-110`; Captura `apps/api/src/ajustes/captura.js:15-25`).
- **CFG-FR-002.** Guardar un ámbito exige `expected_revision` y motivo de 1 a 500 caracteres (`apps/api/src/modulos/ajustes.js:69`; CHECK de `reason` en `apps/api/migrations/161_captura_exocad_configuracion_motivos_puntos_codigo.sql`).
- **CFG-FR-003.** El detalle de un ámbito devuelve las últimas 20 versiones (`apps/api/src/modulos/ajustes.js:56`); una versión puntual se consulta en `GET /api/v1/configuracion/ambitos/:scope/versiones/:revision` (`apps/api/src/modulos/configuracion.js:197`).
- **CFG-FR-004.** Un ámbito inexistente responde 403 `NO_AUTORIZADO` (`apps/api/src/modulos/ajustes.js:53`, `:73`).
- **CFG-FR-005.** Una regla de cuatro ojos o de política declara `apagarExige` y solo se apaga con el permiso correspondiente (`apps/api/src/ajustes/destajo.js:109`; `apps/api/src/ajustes/finanzas.js:39`).
- **CFG-FR-006.** Si un ámbito se escribe con permisos de otro módulo, la escritura la gobierna el permiso declarado por el ámbito (por ejemplo `accesos.politica` escribe con `configuracion.usuarios`, `apps/api/src/ajustes/base.js:28`).
- **CFG-FR-007.** Los ajustes sin valor de fábrica quedan vacíos y el módulo que los consume responde `CONFIGURACION_PENDIENTE` (409) hasta que el laboratorio los fije (`apps/api/src/ajustes/destajo.js:110`).
- **CFG-FR-008.** La instalación real fija solo los ajustes de fábrica ya decididos: `accesos.politica`, `clientes.matriz`, `clientes.independientes` y `clientes.estados`, con revisión 1 y bajo un advisory lock (`apps/api/src/instalar.js:86-98`; `apps/api/src/ajustes-fabrica.js:9-26`, `:29-35`).

### Catálogos, personal, sedes, listas y precios

- **CFG-FR-009.** Catálogos técnicos administrables con su propio permiso de lectura y de escritura (`apps/api/src/modulos/configuracion.js:59`; rutas `:561-599`). Los de fábrica son terminaciones y zonas (`apps/api/src/terminaciones-fabrica.js:8-17`, `apps/api/src/zonas-fabrica.js:10-17`).
- **CFG-FR-010.** Personal y sedes se leen con `configuracion.leer` y se editan con comandos propios (`apps/api/src/modulos/configuracion.js:455-489`, `:514-534`).
- **CFG-FR-011.** Listas de precios y precios con lectura para economía; el retiro de un precio es un comando con motivo (`apps/api/src/modulos/configuracion.js:698-730`, `:760`, `:780`, `:869`). El PR #257 descarta el precio viejo de segmento; la migración 231 retira segmentos y el descuento del dentista (`apps/api/migrations/231_retiro_segmentos_descuento_dentista.sql`).
- **CFG-FR-012.** La importación de precios desde Excel está apagada: el botón «Importar Excel» está siempre deshabilitado (`apps/web/src/components/configuracion/Precios.jsx:227-229`; prueba `tests/configuracion-browser/f1-admin-3.mjs:59-60`).
- **CFG-FR-013.** Importación de clientes y de dentistas desde Excel: solo `.xlsx`, máximo 5 MB, todo o nada (`apps/web/src/components/configuracion/ImportarClientes.jsx:10`; `ImportarDentistas.jsx`).
- **CFG-FR-014.** Reglas de avisos: se listan y se cambia a quién va cada aviso; la audiencia de un aviso no puede ser `configuracion.usuarios` (`apps/api/src/modulos/configuracion.js:630-647`).
- **CFG-FR-015.** La auditoría se lista con 50 por página (`apps/api/src/modulos/configuracion.js:665`; `apps/web/src/components/configuracion/Auditoria.jsx`).

### Usuarios, invitaciones y roles

- **CFG-FR-016.** Listar usuarios con sus roles, permisos directos y si se pueden gestionar (`apps/api/src/modulos/configuracion.js:214`, `:393-399`). La presentación marca `administrable`, `motivo_no_administrable` (`PERMISO_PROTEGIDO`, `ALCANCE_NO_LABORATORIO` o `MIEMBRO_PROPIO`, `:395`), `asignable`, `directos` y `puede_gestionar`.
- **CFG-FR-017.** Activar o suspender un usuario revoca sus sesiones; no se puede suspender uno mismo ni al último administrador de accesos (`apps/api/src/modulos/configuracion.js:245`; `apps/api/migrations/020_administracion_accesos.sql:133-163`).
- **CFG-FR-018.** Asignar o quitar un rol a un usuario; no a uno mismo y no roles con permiso protegido (`apps/api/src/modulos/configuracion.js:255`; `apps/api/migrations/020_administracion_accesos.sql:65-92`).
- **CFG-FR-019.** Definir y editar roles propios del laboratorio; no un rol que uno mismo tiene, no permisos protegidos, no roles no administrables; la edición compara la firma del rol (409 `REVISION_CAMBIO`) (`apps/api/src/modulos/configuracion.js:412`, `:425`, `:434`; `apps/api/migrations/020_administracion_accesos.sql:94-131`).
- **CFG-FR-020.** Invitar: el código tiene 43 caracteres, vigencia de 72 h, se entrega una sola vez y solo se guarda su huella; un rol propuesto que incluya un permiso protegido se rechaza y el portal no recibe roles internos (`apps/api/src/modulos/configuracion.js:316-351`; `apps/api/migrations/020_administracion_accesos.sql:188-203`, `apps/api/migrations/057_alta_por_invitacion.sql:14-20`, `apps/api/migrations/057_alta_por_invitacion.sql:44-66`).
- **CFG-FR-021.** Cancelar una invitación (`apps/api/src/modulos/configuracion.js:361`). La política `accesos.politica.invitar_usuarios` puede apagar las invitaciones (`apps/api/src/modulos/configuracion.js:326`).
- **CFG-FR-022.** Aceptar una invitación vincula la identidad OIDC con la cuenta (`apps/api/src/oidc.js:196-209`; `apps/api/migrations/057_alta_por_invitacion.sql:74-109`). Sin vínculo, 403 `IDENTIDAD_NO_VINCULADA` (`apps/api/src/oidc.js:210`).
- **CFG-FR-023.** Los permisos directos de `user_grants` no se editan desde Configuración; la herramienta del propietario de la base vincula identidades y no concede permisos (`apps/api/src/vincular-identidad.js:19-55`).
- **CFG-FR-024.** Facultad de pago manual: conceder y retirar con motivo, sin autoconcesión (`apps/api/src/modulos/configuracion.js:833-842`; `apps/api/src/manual-payment-grants.js:14-18`, `:93-95`, `:109-111`; disparador `apps/api/migrations/073_dinero_conciliacion_folios_facultades.sql:106-116`).

### Mi cuenta

- **CFG-FR-025.** Cualquier persona cambia su nombre visible, puesto, teléfono y correo de contacto; el correo de acceso no se cambia aquí (`apps/api/src/modulos/cuenta.js:66`; función `apps/api/migrations/064_nombre_visible_normalizado.sql:73-105`).
- **CFG-FR-026.** Preferencias y cierre de todas las sesiones propias (`apps/api/src/modulos/cuenta.js:94`, `:115`).

### Recuadros «nada viene precargado»

- **CFG-FR-027.** Todo ámbito que pide un dato que solo da el laboratorio muestra un recuadro de aviso que nada viene precargado (`apps/web/src/components/configuracion/Ambitos.jsx:898-903`; componente `AvisoDatosLaboratorio`; `apps/web/src/components/layout/AvisoConfiguracion.jsx:9-37`).

### Pendientes de construir (respuestas del laboratorio sin implementar)
Trazabilidad 2026-11-28. Ninguno se construye sin autorización de David.

- **PEND-16-001.** **Pendiente de construir (respuesta del laboratorio PRO-01, `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261030.md:136`, `:148-163`):** El laboratorio pegó su lista de precios real en 10 grupos: 1 Barras (6 conceptos), 2 Zirconio (4), 3 Disilicato (3), 4 Metal Porcelana (3), 5 Removibles (5), 6 Placas (6), 7 Flexible (2), 8 Otros, 9 Impresiones 3D (5) y 10 Provisionales (3). La lista no está en ningún documento versionado y el script que la cargó al portal local vive fuera de Git y omite lo que el laboratorio negó después (MXP, carillas oclusales, estampados, carillas MP/resta, guardas); sobre MXP, `docs/specs/PLAN-CAPTURA-SIMPLIFICADA.md:102` dice «El MXP se quitó». Código parcial: ninguno hallado; ninguna semilla ni migración carga el catálogo real, y no se versionan datos reales. El procedimiento para cargarlo en la instalación real no está decidido.
- **PEND-16-002.** **Pendiente de construir (respuesta del laboratorio SUP-10, `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261123.md:48`, `docs/PREGUNTAS-LABORATORIO.md:242`):** Las áreas son 8: Escaneo, Diseño, Anidado/Fresado/impresión, Ajuste, Montaje/terminado, Prostodoncia/removibles, Control de calidad y Logística; sustituyen a las 10 cargadas en el portal desde sus flujos (David, 2026-11-26). Las áreas son datos de Configuración, no código. Código parcial: la semilla de ejemplo trae 7 estaciones distintas, Escaneo, Recepción, Diseño, Producción, Acabado, Calidad y Entrega (`production-board-v2/apps/api/src/semillas/015_catalogo_flujo.js:6-9`). Espera respuesta: SUP-23 (en qué área va cada uno de los seis pasos que se preguntaban).

## 5. Entidades de datos

- `settings_versions`: versiones inmutables por ámbito (`apps/api/migrations/019_base_modulos.sql:59-69`). `settings_current`: puntero a la versión vigente (`apps/api/migrations/019_base_modulos.sql:70-82`).
- `user_invitations` (`apps/api/migrations/020_administracion_accesos.sql:188-203`), con columnas añadidas en `apps/api/migrations/057_alta_por_invitacion.sql:14-20`; `oidc_attempts.invitation_code_hash` y `sessions.second_factor` (`apps/api/migrations/057_alta_por_invitacion.sql:36-37`).
- `users`, `roles`, `user_roles`, `role_permissions`, `user_grants`, `user_identities`: solo las escriben las funciones controladas o el propietario.
- `permissions`: catálogo de 44 permisos en `apps/api/migrations/020_administracion_accesos.sql:17-30` más los que agregan otras migraciones; la 189 concede `catalogo.gestionar` directo.
- Portal: `proposed_global_reception` (`apps/api/migrations/188_invitacion_recepcion_global.sql:5`) y tablas de portal (`apps/api/migrations/173_captura_usuarios_portal.sql:2-33`).
- Planificador: `scheduler_*` (`apps/api/migrations/076_planificador.sql:18-62`) y el usuario del sistema inactivo (`apps/api/src/usuario-sistema.js`).
- Auditoría: bitácora con la acción `configuracion_guardada` y las de usuarios, roles e invitaciones.

## 6. Permisos

| Permiso | Qué permite | Cita |
|---|---|---|
| `configuracion.leer` | Leer Configuración, personal, sedes, avisos | `apps/api/src/modulos/configuracion.js:42` |
| `configuracion.gestionar` | Escribir ajustes, catálogos, personal, sedes | `apps/api/src/modulos/configuracion.js:43` |
| `configuracion.usuarios` | Usuarios, invitaciones, roles; protegido | `apps/api/src/modulos/configuracion.js:45-46`, `:53` |
| `auditoria.leer` | Ver la auditoría | `apps/api/src/modulos/configuracion.js:46` |
| `nomina.politica`, `finanzas.politica_pagos_manuales` | Apagar reglas de cuatro ojos | `apps/api/src/modulos/ajustes.js:12-30` |

**Respuesta sobre autoconcesión, leída en el código.** Ningún camino permite que alguien con `configuracion.usuarios` se conceda permisos a sí mismo:

1. No hay ruta de escritura sobre `user_grants` en la API; solo se lee (`apps/api/src/modulos/configuracion.js:387-389`). Las escrituras del código son del propietario (`apps/api/src/seed.js:53-54`, `apps/api/src/instalar.js:72`, `apps/api/src/semillas/010_base_erp.js:38`).
2. `admin_set_role_membership` rechaza `target = actor` y los roles con permiso protegido (`apps/api/migrations/020_administracion_accesos.sql:72`, `:77-78`).
3. `admin_define_role` rechaza editar un rol propio, permisos protegidos y roles no administrables (`apps/api/migrations/020_administracion_accesos.sql:106`, `:111-114`).
4. `admin_set_user_active` rechaza `target = actor` y suspender a un administrador de accesos (`apps/api/migrations/020_administracion_accesos.sql:140`, `:143-146`).
5. `MIEMBRO_PROPIO` (`apps/api/src/modulos/configuracion.js:395`) solo presenta; la base impone `AUTOMODIFICACION_NO_PERMITIDA`.

Matiz: quien administra usuarios puede definir un rol no protegido y asignarlo a otras personas; no hay un «techo» de privilegios del actor (delegación normal). **Decidido por David (2026-11-30, DV-1130-05):** sin techo; la delegación queda libre y quien administra usuarios puede crear y asignar roles con cualquier permiso no protegido (sección 11, pregunta 2). Pruebas: de API cubren rol propio, estado propio y membresía propia (`apps/api/test-erp/configuracion.test.js:201`, `:219`, `:246`); no hay prueba de un INSERT directo en `user_grants` hacia uno mismo y la prueba de navegador solo verifica el menú deshabilitado, no el 403 del servidor (`tests/configuracion-browser/f1-admin-2.mjs:51-53`).

## 7. Criterios de éxito (de aserciones de prueba)

- Una instalación real termina sin datos de ejemplo y con al menos 70 recuadros de datos del laboratorio (`tests/erp-instalacion-datos-laboratorio.e2e.mjs:86-136`).
- Guardar con revisión vieja da 409 y no escribe (`apps/api/test-erp/configuracion.test.js:97-132`).
- Apagar una regla sin su permiso da 403 y no escribe (`apps/api/test-erp/nomina-cuatro-ojos.test.js:216`, `:287`).
- `configuracion.usuarios` no se marca al crear un rol (`tests/configuracion-browser/f1-admin-2.mjs:81`).
- Un código de invitación solo sirve una vez (`apps/api/test-erp/alta-invitacion.test.js:158`).

## 8. Límite con otros módulos

- **Captura**: sus 10 ámbitos viven en Configuración (`apps/api/src/ajustes/captura.js:15-25`) y su variante de guardado en `apps/api/src/dominio/captura-configuracion.js:5-10`.
- **Nómina, Equipos, Finanzas, Inventarios, Logística, Inteligencia**: sus ámbitos viven en `apps/api/src/ajustes/` y comparten el guardado; ver las specs 10, 09 y los demás módulos.
- **Dentistas**: `clientes.transiciones` (`apps/api/src/ajustes/dentistas.js:10`) y la importación de dentistas.
- **Avisos**: las reglas se editan aquí; el envío es de Avisos.

## 9. Diferencias con decisiones

### 9.1 Contra el 2026-11-09 (fuentes ya en dev)

| # | Qué dice la decisión | Qué hace el código | Cita |
|---|---|---|---|
| D-1 | D7: `configuracion.usuarios` se concede directo a personas; el director 2 también administra usuarios | Coincide: el código solo la concede el propietario (`apps/api/src/semillas/010_base_erp.js:38`); no hay pantalla que la conceda | `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:451` |
| D-2 | ACC-05: puestos y sus roles (director 2 con Dirección, asistente con Finanzas más Atención a clientes) | Los roles son «propuestos»; la asignación a personas es del laboratorio | `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:385` |
| D-3 | AUD-18: ajustes de `instalar.js` para accesos | `accesos.politica` queda de fábrica en la instalación | `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:260` |
| D-4 | La semilla debe reflejar a Dirección con «Pagos y costos» | Los comentarios de la semilla lo omiten (`apps/api/src/semillas/010_base_erp.js:10-13`); el rol sí lo trae (`apps/api/src/roles-propuestos.js:33-37`) | `docs/PREGUNTAS-LABORATORIO.md:115` |

### 9.2 Contra las respuestas del 2026-11-27 (fuente aún no en dev)

Viven en `origin/docs/entregas-laboratorio-1127`, todavía sin fusionar. La otra respuesta del 2026-11-27 (`origin/dev:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127.md`) trata de barras (BAR-11) y no toca Configuración. Las tres salidas de cada choque las elige David; aquí no se elige.

| # | Qué dice la respuesta (fuente aún no en dev) | Qué hace el código | Cita |
|---|---|---|---|
| C-7 (ACC-01) | Hoy producción no entra al sistema; accesos por puesto | Existe el rol `tecnico` en la semilla y en los roles propuestos | `origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:80`, `:128` |
| ACC-02 | No suben nada a la nube; usan WhatsApp | Configuración ofrece `archivos.politica` (1 a 70 MiB, `apps/api/src/ajustes/base.js:102`); no depende de la respuesta | `origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:81` |
| ACC-04 | Dos enlaces de 800 Mb; falta cuántos equipos se conectan | No hay ajuste de red; el dato faltante queda abierto | `origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:82`, `:108` |
| ARR-09 | Siguen faltando razón social, domicilio y contacto del aviso de privacidad | Los datos del laboratorio los captura `laboratorio.general` (`apps/api/src/ajustes/base.js:13`); sin valor de fábrica | `origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:36`, `:103` |
| C-8 | Precios «con IVA» frente a C3 (lista sin IVA) | `comercial.precios` existe; la opción «Mostrar precios con IVA incluido» no tiene efecto (`apps/web/src/components/configuracion/estructura.js:298`) | `origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:129` |

Los pendientes ARR-04 y ARR-05 (`origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:32`, `:33`) no cambian Configuración: ARR-05 va a Inventarios. Ningún cambio de la respuesta del 2026-11-27 modifica los roles en código; la decisión de qué hacer con `tecnico` espera a David.

## 10. Dudas

1. `apps/api/src/ajustes/base.js` y el comentario de la migración 019 apuntan a `configuracion-registro.js`, que ya no existe: el registro vive en `apps/api/src/ajustes/index.js`.
2. `inteligencia.metas` escribe con `configuracion.*` y no con un permiso de Inteligencia (`apps/api/src/ajustes/inteligencia.js:72`).
3. Faltan validaciones cruzadas en `produccion.restricciones` (`apps/api/src/ajustes/base.js:66`) y en `inteligencia.tablero` (`apps/api/src/ajustes/inteligencia.js:27`).
4. `inventario.compras` no declara `.default(true)` en `aprobador_distinto` y `separar_aprobacion_y_pago` no tiene default (`apps/api/src/ajustes/inventarios.js:62`).
5. `apps/api/src/modulos/cuenta.js:54-56` y `apps/api/src/app.js:141` hablan de inactividad que no existe, y las preferencias no las aplica la interfaz.
6. `apps/api/src/vincular-identidad.js:20` valida el uuid con una expresión laxa.
7. Opciones que no hacen nada: «Mostrar precios con IVA incluido» (`apps/web/src/components/configuracion/estructura.js:298`), `tiempo_como_trabajo` fijo en false (`:460`), objetos vacíos (`:1138`, `:1143`), el correo de avisos solo guarda la preferencia (`apps/web/src/components/configuracion/Avisos.jsx:39`).
8. Secciones marcadas `pendiente` en la pantalla: `apps/web/src/components/configuracion/estructura.js:863`, `:865`, `:982`; Exocad con «apertura DentalDB pendiente» (`:267`); `ordenes.repeticion` pendiente (`apps/web/src/components/configuracion/capturaSecciones.js:27`).
9. `SEDES` es código muerto (`apps/web/src/lib/orderConfig.js:230-234`).
10. No existe checklist de arranque: `Checklist.jsx` es de Calidad.

## 11. Preguntas propuestas al laboratorio

Solo propuestas; no se escribieron en `docs/PREGUNTAS-LABORATORIO.md`.

1. ACC-01 / C-7: ¿alguien de producción entrará al sistema (técnico, inspector) o solo la coordinación interna?
2. ¿Quien administra usuarios debe tener un tope: no poder crear un rol con más permisos de los que él tiene? Decidida por David (2026-11-30, DV-1130-05): sin techo.
3. ¿Los permisos directos que hoy solo concede el propietario de la base deben poder concederse desde una pantalla, y por quién?
4. ACC-04: ¿cuántos equipos se conectan a la red?
5. ARR-09: razón social, domicilio y contacto del aviso de privacidad.
6. ¿Se enciende «Importar Excel» de precios (D-5 de nómina y ARR-04)?
7. ¿Se quitan las opciones que hoy no hacen nada (precios con IVA incluido, tiempo como trabajo) o se construyen?

## 12. Límites de lectura

Solo lo que no existe en dev:

- Las respuestas del 2026-11-27 viven en una rama sin fusionar (`origin/docs/entregas-laboratorio-1127`, PR #255); se leyeron ahí. La de barras (PR #253) ya está en dev.
- No existe una prueba de API de un INSERT directo en `user_grants` hacia uno mismo, ni una de navegador que verifique el 403 del servidor al actuar sobre la propia cuenta.
- No existe una prueba del contenido de permisos de los nueve roles propuestos, de la idempotencia de `instalar` ni de `accesos.politica.verificacion_automatica`.
- Solo `tests/erp-instalacion-datos-laboratorio.e2e.mjs:28` admite Firefox; el resto corre en Chromium.
- Las pruebas citadas se leyeron pero no se ejecutaron.
