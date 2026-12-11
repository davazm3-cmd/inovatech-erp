---
status: migrated
fecha: 2026-11-27
fuente: commit b52b470 (rama dev), ingeniería inversa de production-board-v2; contraste con las respuestas del laboratorio del 2026-11-27 aún no fusionadas
modulo: 16-configuracion (Configuración: ajustes versionados, catálogos, usuarios, invitaciones, roles, instalación y recuadros «nada viene precargado»)
---

# Especificación migrada: Configuración

Completada 2026-11-27: lectura completa y contraste con 11-27.

Todas las rutas son relativas a `production-board-v2/`, salvo `docs/` (raíz del repositorio). Las rutas de la API cuelgan de `apps/api/src/`. Describe lo que el código hace hoy; no agrega reglas.

## 1. Resumen

**Qué es «Configuración».** Es el lugar donde el laboratorio ajusta, sin tocar código, lo que cada módulo necesita: ajustes versionados por ámbito, catálogos técnicos, personal y sedes, listas y precios, avisos, usuarios, invitaciones y roles, la facultad de pago manual, la auditoría y la cuenta propia. También cubre la instalación real (`apps/api/src/instalar.js`), que deja la base lista sin datos de ejemplo.

Rasgos de diseño:

- **Ajustes versionados.** Cada ámbito vive en `settings_versions` (inmutable) con un puntero en `settings_current` (`apps/api/migrations/019_base_modulos.sql`: tablas). Guardar exige `expected_revision` y un motivo de 1 a 500 caracteres; hay 61 ámbitos registrados (`apps/api/src/ajustes/index.js`): 21 en `ajustes/base.js`, 10 en `ajustes/captura.js` y 22 en el resto de módulos. Los módulos que dependen de un ajuste sin valor de fábrica avisan «nada viene precargado» (sección 4, Recuadros).
- **Orden del guardado** (`apps/api/src/modulos/ajustes.js`): valida (422 `DATOS_INVALIDOS`), bloquea la fila con `SELECT FOR UPDATE`, compara revisión (409 `REVISION_CAMBIO`), aplica `apagarExige` (403 `APAGAR_REGLA_NO_AUTORIZADO`), inserta versión y puntero y escribe la bitácora `configuracion_guardada`.
- **Usuarios, roles e invitaciones por funciones controladas.** El runtime no escribe `users`, `roles`, `user_roles`, `role_permissions`, `user_grants` ni `user_identities`: lo hace con funciones SQL `SECURITY DEFINER` (`apps/api/migrations/020_administracion_accesos.sql`) que repiten las reglas en la base.
- **Permiso protegido.** `configuracion.usuarios` no se concede por rol, solo directo a personas y por el propietario de la base (`apps/api/src/modulos/configuracion.js`; `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md`).
- **Sesión.** OIDC con PKCE y nonce (`apps/api/src/oidc.js`); los permisos se recalculan en cada petición (`apps/api/src/security.js`); `auth_revision` es solo presentación.
- Todo comando lleva `Idempotency-Key`, acuse y, en ajustes, `expected_revision`. Un laboratorio por instalación; claves compuestas con `laboratory_id`.

**Autoconcesión (respuesta pedida por David).** Nadie con `configuracion.usuarios` puede concederse permisos directos a sí mismo, ni por la API ni por la base: desde Configuración no existe ninguna ruta de escritura sobre `user_grants` (solo se lee, `apps/api/src/modulos/configuracion.js`); las únicas escrituras en el código son del propietario (`apps/api/src/seed.js`, `apps/api/src/instalar.js`, `apps/api/src/semillas/010_base_erp.js`). Detalle y matiz en la sección 6.

## 2. Actores

- Quien lee Configuración: `configuracion.leer`; quien escribe ajustes, catálogos, personal y sedes: `configuracion.gestionar` o el permiso propio del módulo dueño (`apps/api/src/modulos/configuracion.js`).
- Quien administra usuarios, invitaciones y roles: `configuracion.usuarios` (protegido). De fábrica solo la cuenta Administración lo tiene en la semilla (`apps/api/src/semillas/010_base_erp.js`). **D7 (David, 2026-11-27, ya en dev):** el director 2 también administra usuarios, concedido directo a la persona; no cambia ningún rol ni `instalar.js` (`docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md`).
- Quien apaga una regla de cuatro ojos: `nomina.politica` o `finanzas.politica_pagos_manuales` (`apps/api/src/modulos/ajustes.js`). Administración y Dirección traen `nomina.politica` de fábrica (`apps/api/src/roles-propuestos.js`).
- Quien ve la auditoría: `auditoria.leer` (`apps/api/src/modulos/configuracion.js`).
- Cualquier persona con sesión: su propia cuenta (nombre, puesto, teléfono, correo de contacto, preferencias, cierre de sesiones) (`apps/api/src/modulos/cuenta.js`).
- Persona invitada: acepta con un código de un solo uso (`apps/api/src/oidc.js`).
- Usuario del portal de dentistas: se pide el alta sin permiso global (`apps/api/src/modulos/captura-usuarios-portal.js`); su gestión exige `configuracion.usuarios`.
- Personal por puesto (no por nombre): director 1, director 2, asistente de dirección, jefa de producción (`docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md`). La asignación a puestos de los roles propuestos sigue siendo una decisión del laboratorio (ACC-05).

## 3. Escenarios de usuario

Cada uno cita la prueba de la que se derivó; las pruebas se leyeron, no se ejecutaron (sección 12).

- **E1. Instalación real.** Migraciones y `npm run instalar` dejan la base sin datos de ejemplo: roles propuestos, 76 tipos de aviso, catálogos de fábrica y los ajustes de CAP-04 con revisión 1 (`apps/api/test-aislado/instalar.test.js`; fábrica en `apps/api/src/instalar.js`).
- **E2. Recuadros «nada viene precargado».** La instalación muestra al menos 70 avisos `aviso-datos-<id>` y no inventa valores (`tests/erp-instalacion-datos-laboratorio.e2e.mjs`; AUD-100).
- **E3. Guardar un ámbito.** Un ajuste válido crea versión nueva; revisión vieja da 409; datos inválidos 422 (`apps/api/test-erp/configuracion.test.js`).
- **E4. Apagar una regla sin permiso.** 403 `APAGAR_REGLA_NO_AUTORIZADO` y sin escritura; con permiso, 200 y bitácora (`apps/api/test-erp/nomina-cuatro-ojos.test.js`; `apps/api/test-erp/finanzas-facultad-autoconcesion.test.js`; `apps/api/test-erp/cxp-excedente-recalculo.test.js`).
- **E5. Invitar.** El código aparece una sola vez, vale 72 h y solo se guarda su huella; con la invitación apagada, 409 `INVITACIONES_DESHABILITADAS` (`apps/api/test-erp/alta-invitacion.test.js`; `apps/api/src/modulos/configuracion.js`). En navegador: `tests/configuracion-browser/f1-admin-2.mjs` y `tests/erp-invitacion.e2e.mjs` (solo con `--instalar`).
- **E6. Aceptar la invitación.** Un código usado, vencido o cancelado no sirve; la identidad queda vinculada (`apps/api/test-erp/alta-invitacion.test.js`).
- **E7. Roles protegidos.** Un rol con `configuracion.usuarios` no se define ni se concede: 403 `PERMISO_PROTEGIDO` (`apps/api/test-erp/configuracion.test.js`).
- **E8. Automodificación.** Editar un rol propio, cambiar el estado propio o la propia membresía da 403 `AUTOMODIFICACION_NO_PERMITIDA` (`apps/api/test-erp/configuracion.test.js`).
- **E9. Portal de dentistas.** Pedir, aprobar y suspender cuentas del portal; el portal no recibe roles internos (`apps/api/test-erp/captura-usuarios-portal.test.js`; `tests/captura-usuarios-portal.e2e.mjs`).
- **E10. Facultad de pago manual.** Conceder, retirar y la regla de no autoconcederse (`tests/erp-concesiones-pago.e2e.mjs`; `apps/api/src/manual-payment-grants.js`).
- **E11. Formularios.** Validaciones de la pantalla de Configuración (AUD-23/32/46/93) y cambios sin guardar (`tests/configuracion-formularios.test.mjs`; `tests/cambios-sin-guardar-regla.e2e.mjs`).
- **E12. Visibilidad por rol.** Cada rol ve las categorías que le tocan (`tests/configuracion-browser/f3-visibilidad.mjs`; `f1-roles.mjs`, `f2-roles.mjs`).

## 4. Requisitos funcionales

### Ajustes versionados

- **CFG-FR-001.** El sistema registra 61 ámbitos de ajustes con su esquema, permiso de lectura y de escritura (`apps/api/src/ajustes/index.js`; base `apps/api/src/ajustes/base.js`; Captura `apps/api/src/ajustes/captura.js`).
- **CFG-FR-002.** Guardar un ámbito exige `expected_revision` y motivo de 1 a 500 caracteres (`apps/api/src/modulos/ajustes.js`; CHECK de `reason` en `apps/api/migrations/161_captura_exocad_configuracion_motivos_puntos_codigo.sql`).
- **CFG-FR-003.** El detalle de un ámbito devuelve las últimas 20 versiones (`apps/api/src/modulos/ajustes.js`); una versión puntual se consulta en `GET /api/v1/configuracion/ambitos/:scope/versiones/:revision` (`apps/api/src/modulos/configuracion.js`).
- **CFG-FR-004.** Un ámbito inexistente responde 403 `NO_AUTORIZADO` (`apps/api/src/modulos/ajustes.js`).
- **CFG-FR-005.** Una regla de cuatro ojos o de política declara `apagarExige` y solo se apaga con el permiso correspondiente (`apps/api/src/ajustes/destajo.js`; `apps/api/src/ajustes/finanzas.js`).
- **CFG-FR-006.** Si un ámbito se escribe con permisos de otro módulo, la escritura la gobierna el permiso declarado por el ámbito (por ejemplo `accesos.politica` escribe con `configuracion.usuarios`, `apps/api/src/ajustes/base.js`).
- **CFG-FR-007.** Los ajustes sin valor de fábrica quedan vacíos y el módulo que los consume responde `CONFIGURACION_PENDIENTE` (409) hasta que el laboratorio los fije (`apps/api/src/ajustes/destajo.js`).
- **CFG-FR-008.** La instalación real fija solo los ajustes de fábrica ya decididos: `accesos.politica`, `clientes.matriz`, `clientes.independientes` y `clientes.estados`, con revisión 1 y bajo un advisory lock (`apps/api/src/instalar.js`; `apps/api/src/ajustes-fabrica.js`).

### Catálogos, personal, sedes, listas y precios

- **CFG-FR-009.** Catálogos técnicos administrables con su propio permiso de lectura y de escritura (`apps/api/src/modulos/configuracion.js`; rutas). Los de fábrica son terminaciones y zonas (`apps/api/src/terminaciones-fabrica.js`, `apps/api/src/zonas-fabrica.js`).
- **CFG-FR-010.** Personal y sedes se leen con `configuracion.leer` y se editan con comandos propios (`apps/api/src/modulos/configuracion.js`).
- **CFG-FR-011.** Listas de precios y precios con lectura para economía; el retiro de un precio es un comando con motivo (`apps/api/src/modulos/configuracion.js`). La migración 231 retira segmentos y el descuento del dentista (`apps/api/migrations/231_retiro_segmentos_descuento_dentista.sql`).
- **CFG-FR-012.** La importación de precios desde Excel está apagada: el botón «Importar Excel» está siempre deshabilitado y no se construye su importación: el laboratorio captura los precios desde cero (David, 2026-12-10, plan de carga) (`apps/web/src/components/configuracion/Precios.jsx`; prueba `tests/configuracion-browser/f1-admin-3.mjs`).
- **CFG-FR-013.** Importación de clientes y de dentistas desde Excel: solo `.xlsx`, máximo 5 MB, todo o nada (`apps/web/src/components/configuracion/ImportarClientes.jsx`; `ImportarDentistas.jsx`).
- **CFG-FR-014.** Reglas de avisos: se listan y se cambia a quién va cada aviso; la audiencia de un aviso no puede ser `configuracion.usuarios` (`apps/api/src/modulos/configuracion.js`).
- **CFG-FR-015.** La auditoría se lista con 50 por página (`apps/api/src/modulos/configuracion.js`; `apps/web/src/components/configuracion/Auditoria.jsx`).

### Usuarios, invitaciones y roles

- **CFG-FR-016.** Listar usuarios con sus roles, permisos directos y si se pueden gestionar (`apps/api/src/modulos/configuracion.js`). La presentación marca `administrable`, `motivo_no_administrable` (`PERMISO_PROTEGIDO`, `ALCANCE_NO_LABORATORIO` o `MIEMBRO_PROPIO`), `asignable`, `directos` y `puede_gestionar`.
- **CFG-FR-017.** Activar o suspender un usuario revoca sus sesiones; no se puede suspender uno mismo ni al último administrador de accesos (`apps/api/src/modulos/configuracion.js`; `apps/api/migrations/020_administracion_accesos.sql`).
- **CFG-FR-018.** Asignar o quitar un rol a un usuario; no a uno mismo y no roles con permiso protegido (`apps/api/src/modulos/configuracion.js`; `apps/api/migrations/020_administracion_accesos.sql`).
- **CFG-FR-019.** Definir y editar roles propios del laboratorio; no un rol que uno mismo tiene, no permisos protegidos, no roles no administrables; la edición compara la firma del rol (409 `REVISION_CAMBIO`) (`apps/api/src/modulos/configuracion.js`; `apps/api/migrations/020_administracion_accesos.sql`).
- **CFG-FR-020.** Invitar: el código tiene 43 caracteres, vigencia de 72 h, se entrega una sola vez y solo se guarda su huella; un rol propuesto que incluya un permiso protegido se rechaza y el portal no recibe roles internos (`apps/api/src/modulos/configuracion.js`; `apps/api/migrations/020_administracion_accesos.sql`, `apps/api/migrations/057_alta_por_invitacion.sql`, `apps/api/migrations/057_alta_por_invitacion.sql`).
- **CFG-FR-021.** Cancelar una invitación (`apps/api/src/modulos/configuracion.js`). La política `accesos.politica.invitar_usuarios` puede apagar las invitaciones (`apps/api/src/modulos/configuracion.js`).
- **CFG-FR-022.** Aceptar una invitación vincula la identidad OIDC con la cuenta (`apps/api/src/oidc.js`; `apps/api/migrations/057_alta_por_invitacion.sql`). Sin vínculo, 403 `IDENTIDAD_NO_VINCULADA` (`apps/api/src/oidc.js`).
- **CFG-FR-023.** Los permisos directos de `user_grants` no se editan desde Configuración; la herramienta del propietario de la base vincula identidades y no concede permisos (`apps/api/src/vincular-identidad.js`).
- **CFG-FR-024.** Facultad de pago manual: conceder y retirar con motivo, sin autoconcesión (`apps/api/src/modulos/configuracion.js`; `apps/api/src/manual-payment-grants.js`; disparador `apps/api/migrations/073_dinero_conciliacion_folios_facultades.sql`).

### Mi cuenta

- **CFG-FR-025.** Cualquier persona cambia su nombre visible, puesto, teléfono y correo de contacto; el correo de acceso no se cambia aquí (`apps/api/src/modulos/cuenta.js`; función `apps/api/migrations/064_nombre_visible_normalizado.sql`).
- **CFG-FR-026.** Preferencias y cierre de todas las sesiones propias (`apps/api/src/modulos/cuenta.js`).

### Recuadros «nada viene precargado»

- **CFG-FR-027.** Todo ámbito que pide un dato que solo da el laboratorio muestra un recuadro de aviso que nada viene precargado (`apps/web/src/components/configuracion/Ambitos.jsx`; componente `AvisoDatosLaboratorio`; `apps/web/src/components/layout/AvisoConfiguracion.jsx`).

### Pendientes de construir (respuestas del laboratorio sin implementar)
Trazabilidad 2026-11-28. Ninguno se construye sin autorización de David.

- **PEND-16-001.** **Pendiente de construir (respuesta del laboratorio PRO-01, `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261030.md`):** El laboratorio pegó su lista de precios real en 10 grupos: 1 Barras (6 conceptos), 2 Zirconio (4), 3 Disilicato (3), 4 Metal Porcelana (3), 5 Removibles (5), 6 Placas (6), 7 Flexible (2), 8 Otros, 9 Impresiones 3D (5) y 10 Provisionales (3). La lista no está en ningún documento versionado y el script que la cargó al portal local vive fuera de Git y omite lo que el laboratorio negó después (MXP, carillas oclusales, estampados, carillas MP/resta, guardas); sobre MXP, `docs/specs/PLAN-CAPTURA-SIMPLIFICADA.md` dice «El MXP se quitó». Código parcial: ninguno hallado; ninguna semilla ni migración carga el catálogo real, y no se versionan datos reales. El procedimiento para cargarlo en la instalación real no está decidido.
- **PEND-16-002.** **Pendiente de construir (respuesta del laboratorio SUP-10, `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261123.md`, `docs/PREGUNTAS-LABORATORIO.md`):** Las áreas son 8: Escaneo, Diseño, Anidado/Fresado/impresión, Ajuste, Montaje/terminado, Prostodoncia/removibles, Control de calidad y Logística; sustituyen a las 10 cargadas en el portal desde sus flujos (David, 2026-11-26). Las áreas son datos de Configuración, no código. Código parcial: la semilla de ejemplo trae 7 estaciones distintas, Escaneo, Recepción, Diseño, Producción, Acabado, Calidad y Entrega (`production-board-v2/apps/api/src/semillas/015_catalogo_flujo.js`). Espera respuesta: SUP-23 (en qué área va cada uno de los seis pasos que se preguntaban).

## 5. Entidades de datos

- `settings_versions`: versiones inmutables por ámbito (`apps/api/migrations/019_base_modulos.sql`). `settings_current`: puntero a la versión vigente (`apps/api/migrations/019_base_modulos.sql`).
- `user_invitations` (`apps/api/migrations/020_administracion_accesos.sql`), con columnas añadidas en `apps/api/migrations/057_alta_por_invitacion.sql`; `oidc_attempts.invitation_code_hash` y `sessions.second_factor` (`apps/api/migrations/057_alta_por_invitacion.sql`).
- `users`, `roles`, `user_roles`, `role_permissions`, `user_grants`, `user_identities`: solo las escriben las funciones controladas o el propietario.
- `permissions`: catálogo de 44 permisos en `apps/api/migrations/020_administracion_accesos.sql` más los que agregan otras migraciones; la 189 concede `catalogo.gestionar` directo.
- Portal: `proposed_global_reception` (`apps/api/migrations/188_invitacion_recepcion_global.sql`) y tablas de portal (`apps/api/migrations/173_captura_usuarios_portal.sql`).
- Planificador: `scheduler_*` (`apps/api/migrations/076_planificador.sql`) y el usuario del sistema inactivo (`apps/api/src/usuario-sistema.js`).
- Auditoría: bitácora con la acción `configuracion_guardada` y las de usuarios, roles e invitaciones.

## 6. Permisos

| Permiso | Qué permite | Cita |
|---|---|---|
| `configuracion.leer` | Leer Configuración, personal, sedes, avisos | `apps/api/src/modulos/configuracion.js` |
| `configuracion.gestionar` | Escribir ajustes, catálogos, personal, sedes | `apps/api/src/modulos/configuracion.js` |
| `configuracion.usuarios` | Usuarios, invitaciones, roles; protegido | `apps/api/src/modulos/configuracion.js` |
| `auditoria.leer` | Ver la auditoría | `apps/api/src/modulos/configuracion.js` |
| `nomina.politica`, `finanzas.politica_pagos_manuales` | Apagar reglas de cuatro ojos | `apps/api/src/modulos/ajustes.js` |

**Respuesta sobre autoconcesión, leída en el código.** Ningún camino permite que alguien con `configuracion.usuarios` se conceda permisos a sí mismo:

1. No hay ruta de escritura sobre `user_grants` en la API; solo se lee (`apps/api/src/modulos/configuracion.js`). Las escrituras del código son del propietario (`apps/api/src/seed.js`, `apps/api/src/instalar.js`, `apps/api/src/semillas/010_base_erp.js`).
2. `admin_set_role_membership` rechaza `target = actor` y los roles con permiso protegido (`apps/api/migrations/020_administracion_accesos.sql`).
3. `admin_define_role` rechaza editar un rol propio, permisos protegidos y roles no administrables (`apps/api/migrations/020_administracion_accesos.sql`).
4. `admin_set_user_active` rechaza `target = actor` y suspender a un administrador de accesos (`apps/api/migrations/020_administracion_accesos.sql`).
5. `MIEMBRO_PROPIO` (`apps/api/src/modulos/configuracion.js`) solo presenta; la base impone `AUTOMODIFICACION_NO_PERMITIDA`.

Matiz: quien administra usuarios puede definir un rol no protegido y asignarlo a otras personas; no hay un «techo» de privilegios del actor (delegación normal). **Decidido por David (2026-11-30, DV-1130-05):** sin techo; la delegación queda libre y quien administra usuarios puede crear y asignar roles con cualquier permiso no protegido (sección 11, pregunta 2). Pruebas: de API cubren rol propio, estado propio y membresía propia (`apps/api/test-erp/configuracion.test.js`); no hay prueba de un INSERT directo en `user_grants` hacia uno mismo y la prueba de navegador solo verifica el menú deshabilitado, no el 403 del servidor (`tests/configuracion-browser/f1-admin-2.mjs`).

## 7. Criterios de éxito (de aserciones de prueba)

- Una instalación real termina sin datos de ejemplo y con al menos 70 recuadros de datos del laboratorio (`tests/erp-instalacion-datos-laboratorio.e2e.mjs`).
- Guardar con revisión vieja da 409 y no escribe (`apps/api/test-erp/configuracion.test.js`).
- Apagar una regla sin su permiso da 403 y no escribe (`apps/api/test-erp/nomina-cuatro-ojos.test.js`).
- `configuracion.usuarios` no se marca al crear un rol (`tests/configuracion-browser/f1-admin-2.mjs`).
- Un código de invitación solo sirve una vez (`apps/api/test-erp/alta-invitacion.test.js`).

## 8. Límite con otros módulos

- **Captura**: sus 10 ámbitos viven en Configuración (`apps/api/src/ajustes/captura.js`) y su variante de guardado en `apps/api/src/dominio/captura-configuracion.js`.
- **Nómina, Equipos, Finanzas, Inventarios, Logística, Inteligencia**: sus ámbitos viven en `apps/api/src/ajustes/` y comparten el guardado; ver las specs 10, 09 y los demás módulos.
- **Dentistas**: `clientes.transiciones` (`apps/api/src/ajustes/dentistas.js`) y la importación de dentistas.
- **Avisos**: las reglas se editan aquí; el envío es de Avisos.

## 9. Diferencias con decisiones

### 9.1 Contra el 2026-11-09 (fuentes ya en dev)

| # | Qué dice la decisión | Qué hace el código | Cita |
|---|---|---|---|
| D-1 | D7: `configuracion.usuarios` se concede directo a personas; el director 2 también administra usuarios | Coincide: el código solo la concede el propietario (`apps/api/src/semillas/010_base_erp.js`); no hay pantalla que la conceda | `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md` |
| D-2 | ACC-05: puestos y sus roles (director 2 con Dirección, asistente con Finanzas más Atención a clientes) | Los roles son «propuestos»; la asignación a personas es del laboratorio | `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md` |
| D-3 | AUD-18: ajustes de `instalar.js` para accesos | `accesos.politica` queda de fábrica en la instalación | `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md` |
| D-4 | La semilla debe reflejar a Dirección con «Pagos y costos» | Los comentarios de la semilla lo omiten (`apps/api/src/semillas/010_base_erp.js`); el rol sí lo trae (`apps/api/src/roles-propuestos.js`) | `docs/PREGUNTAS-LABORATORIO.md` |

### 9.2 Contra las respuestas del 2026-11-27

Viven en `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md`. La otra respuesta del 2026-11-27 (`docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127.md`) trata de barras (BAR-11) y no toca Configuración. Las tres salidas de cada choque las elige David; aquí no se elige.

| # | Qué dice la respuesta | Qué hace el código | Cita |
|---|---|---|---|
| C-7 (ACC-01) | Hoy producción no entra al sistema; accesos por puesto | Existe el rol `tecnico` en la semilla y en los roles propuestos | `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md` |
| ACC-02 | No suben nada a la nube; usan WhatsApp | Configuración ofrece `archivos.politica` (1 a 70 MiB, `apps/api/src/ajustes/base.js`); no depende de la respuesta | `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md` |
| ACC-04 | Dos enlaces de 800 Mb; falta cuántos equipos se conectan | No hay ajuste de red; el dato faltante queda abierto | `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md` |
| ARR-09 | Siguen faltando razón social, domicilio y contacto del aviso de privacidad | Los datos del laboratorio los captura `laboratorio.general` (`apps/api/src/ajustes/base.js`); sin valor de fábrica | `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md` |
| C-8 | Precios «con IVA» frente a C3 (lista sin IVA) | `comercial.precios` existe; la opción «Mostrar precios con IVA incluido» no tiene efecto (`apps/web/src/components/configuracion/estructura.js`) | `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md` |

Los pendientes ARR-04 y ARR-05 (`docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md`) no cambian Configuración: ARR-05 va a Inventarios. Ningún cambio de la respuesta del 2026-11-27 modifica los roles en código; la decisión de qué hacer con `tecnico` espera a David.

## 10. Dudas

1. `apps/api/src/ajustes/base.js` y el comentario de la migración 019 apuntan a `configuracion-registro.js`, que ya no existe: el registro vive en `apps/api/src/ajustes/index.js`.
2. `inteligencia.metas` escribe con `configuracion.*` y no con un permiso de Inteligencia (`apps/api/src/ajustes/inteligencia.js`).
3. Faltan validaciones cruzadas en `produccion.restricciones` (`apps/api/src/ajustes/base.js`) y en `inteligencia.tablero` (`apps/api/src/ajustes/inteligencia.js`).
4. `inventario.compras` no declara `.default(true)` en `aprobador_distinto` y `separar_aprobacion_y_pago` no tiene default (`apps/api/src/ajustes/inventarios.js`).
5. `apps/api/src/modulos/cuenta.js` y `apps/api/src/app.js` hablan de inactividad que no existe, y las preferencias no las aplica la interfaz.
6. `apps/api/src/vincular-identidad.js` valida el uuid con una expresión laxa.
7. Opciones que no hacen nada: «Mostrar precios con IVA incluido» (`apps/web/src/components/configuracion/estructura.js`), `tiempo_como_trabajo` fijo en false, objetos vacíos, el correo de avisos solo guarda la preferencia (`apps/web/src/components/configuracion/Avisos.jsx`).
8. Secciones marcadas `pendiente` en la pantalla: `apps/web/src/components/configuracion/estructura.js`; Exocad con «apertura DentalDB pendiente»; `ordenes.repeticion` pendiente (`apps/web/src/components/configuracion/capturaSecciones.js`).
9. `SEDES` es código muerto (`apps/web/src/lib/orderConfig.js`).
10. No existe checklist de arranque: `Checklist.jsx` es de Calidad.

## 11. Preguntas propuestas al laboratorio

Solo propuestas; no se escribieron en `docs/PREGUNTAS-LABORATORIO.md`.

1. ACC-01 / C-7: ¿alguien de producción entrará al sistema (técnico, inspector) o solo la coordinación interna?
2. ¿Quien administra usuarios debe tener un tope: no poder crear un rol con más permisos de los que él tiene? Decidida por David (2026-11-30, DV-1130-05): sin techo.
3. ¿Los permisos directos que hoy solo concede el propietario de la base deben poder concederse desde una pantalla, y por quién?
4. ACC-04: ¿cuántos equipos se conectan a la red?
5. ARR-09: razón social, domicilio y contacto del aviso de privacidad.
6. Resuelta (David, 2026-12-10, plan de carga): no se construye la importación de precios; el laboratorio los captura desde cero en Configuración › Precios.
7. ¿Se quitan las opciones que hoy no hacen nada (precios con IVA incluido, tiempo como trabajo) o se construyen?

## 12. Límites de lectura

Solo lo que no existe en dev:

- Las respuestas del 2026-11-27 viven en `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md` (PR #255) y `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127.md` (PR #253), ambas en dev.
- No existe una prueba de API de un INSERT directo en `user_grants` hacia uno mismo, ni una de navegador que verifique el 403 del servidor al actuar sobre la propia cuenta.
- No existe una prueba del contenido de permisos de los nueve roles propuestos, de la idempotencia de `instalar` ni de `accesos.politica.verificacion_automatica`.
- Solo `tests/erp-instalacion-datos-laboratorio.e2e.mjs` admite Firefox; el resto corre en Chromium.
- Las pruebas citadas se leyeron pero no se ejecutaron.
