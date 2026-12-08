# Guía para construir un módulo del ERP (perfil `erp`)

Esta guía resume las convenciones del backend y del frontend del perfil local `erp`. Todo lo que se escribe es
**sintético** (ensayo local). Antes de escribir código, lee `AGENTS.md` (raíz del repositorio padre),
`docs/ERP-DISENO.md` y los ejemplos que se citan aquí.

## 1. Reglas que no se negocian

- **Sin tope de memoria ni de CPU (David, 2026-11-18).** Se elimina cualquier tope de memoria o de CPU para la API, PostgreSQL, Keycloak y el portal. La prioridad es el rendimiento de la aplicación: usa la RAM y la CPU que necesite. Ninguna prueba, puerta, plan ni revisión reprueba o pide optimizar por memoria o CPU; se miden e informan solo para dimensionar el servidor. Las metas que deciden son los tiempos de respuesta que nota el usuario. Sustituye D-A3 (512 MiB y luego 1,25 GiB) y los 2 vCPU usados como meta en P6/P7; esas cifras de los informes son históricas. No son topes de este tipo el máximo de 70 MiB por archivo (R-145), los límites por IP (H-32) ni la cuota del Docker del Mac, que solo protege el equipo compartido: un resultado medido con esa cuota no define un límite del producto.
- Sin datos reales. Semillas con nombres/importes de EJEMPLO y la marca «(ejemplo)» o «EJEMPLO» cuando aplique.
- La autorización vive en el servidor. La interfaz solo oculta o deshabilita controles para presentar; cada lectura
  y cada comando vuelve a autorizar con permisos de alcance `laboratorio` (`labScope`).
- Toda escritura pasa por `commandRoute` (idempotencia con `Idempotency-Key` UUID, CSRF `X-CSRF-Token` + `Origin`,
  doble autorización y resultado terminal reproducible). Nunca escribas desde una ruta GET.
- Dinero y cantidades viajan como **texto** y se calculan en `numeric` de PostgreSQL, nunca en flotante.
- Las políticas de negocio (tarifas, plazos, umbrales, métodos, tolerancias) son **configuración versionada**
  (`settings_versions`); sin configuración vigente, el comando responde `409 CONFIGURACION_PENDIENTE`. No hay valores
  por defecto de negocio en el código. Los valores de la semilla son ejemplos y lo dicen.
- No conviertas datos ficticios o comportamientos defectuosos del prototipo en reglas definitivas. Si una regla de
  negocio no está documentada, hazla configurable o déjala explícitamente pendiente (y repórtala).
- Sin reglas fiscales ni identificadores productivos (CFDI, RFC validado, timbrado, bancos reales…).
- Claves compuestas `(laboratory_id, id)` y FKs compuestas en todas las tablas nuevas.
- Históricos append-only (`immutable_record()`), revisiones optimistas (`revision` + `expected_revision` → 409
  `REVISION_CAMBIO`), transiciones de estado declaradas en el módulo y repetidas por un disparador.
- El runtime (`innovatech_api`) recibe solo los privilegios mínimos (GRANT explícitos en la migración y declarados en
  el archivo de privilegios). Las tablas protegidas se escriben con funciones `SECURITY DEFINER` controladas (ver 020/021).
- No modifiques archivos de otros módulos. Si necesitas un cambio en un archivo compartido, descríbelo en tu informe
  (archivo, cambio y motivo) en lugar de hacerlo.
- No borres datos existentes. Nunca `docker compose down -v`. No toques los volúmenes `innovatech-*` existentes.

## 2. Piezas de un módulo de backend

| Pieza | Ubicación | Ejemplo |
|---|---|---|
| Migración | `apps/api/migrations/0NN_<modulo>.sql` | `023_calidad.sql`, `024_cxc.sql` |
| Privilegios del runtime | `apps/api/src/privilegios/0NN_<modulo>.js` (`MIGRACION` = nombre exacto del .sql, `PRIVILEGIOS` = transcripción de los GRANT) | `privilegios/023_calidad.js` |
| Ámbitos de configuración | `apps/api/src/ajustes/<modulo>.js` exporta `AMBITOS` (se cargan solos) | `ajustes/base.js` |
| Rutas HTTP | `apps/api/src/modulos/<modulo>.js` exporta `registrar({app,pool,config})` (se registran solos) | `modulos/calidad.js` |
| Dominio reutilizable | `apps/api/src/dominio/<modulo>.js` | `dominio/flujo.js` |
| Semilla sintética | `apps/api/src/semillas/0NN_<modulo>.js` exporta `sembrar(c, config)`; corre en la primera inicialización del perfil erp, en orden | `semillas/015_catalogo_flujo.js` |
| Pruebas | `apps/api/test-erp/<modulo>.test.js` con `test-erp/helpers.js` | `test-erp/flujo.test.js` |

Detalles:
- **Migración**: comentario inicial con propósito y reglas. `GRANT` mínimos al final. El migrador verifica que los
  privilegios reales coincidan con el archivo de privilegios (si no, falla con deriva declarativa). Comandos nuevos:
  agrégalos a la tabla `commands` (ver el final de `023_calidad.sql`), porque `operations.command` tiene FK a ella.
- **Lectura**: `read(path, permisos, async (c, req, auth) => …)`; transacción `REPEATABLE READ READ ONLY`. Valida
  parámetros con `parse(zodSchema, req.query)` de `contracts.js`. Orden de errores: 401 → 403 → 400 → 404.
- **Comando**: `command(path, {name, params, schema, permissions, authorize?, receipt, execute})`. `execute` recibe
  `{client: c, auth, key, params, body}` y devuelve `{status, result}`. `receipt` = `receiptFrom({...})` y define las
  claves del acuse. **No uses la clave `code` en un acuse exitoso**: `code` está reservada para rechazos.
  Errores de negocio con `fail(status, CODIGO, detalle)`; restricciones de BD conocidas con `guarded(map, fn)`.
- Registra `audit(...)` en cada comando y `notify(...)` cuando el evento merezca un aviso (audiencia = permiso), o a una
  sola persona con `audienceUserId` (065, AUD-23), sin montos. Un aviso va a un permiso o a una persona, nunca a los dos.
  Un aviso por permiso puede dejar fuera a una persona con `exceptUserId` (066, AUD-31; p. ej., quien originó el hecho):
  no lo ve, no lo cuenta ni lo marca, aunque la regla del aviso cambie el destinatario. Desde la 068 (AUD-48 y AUD-51)
  puede dejar fuera a dos con `exceptUserIds` (p. ej., quien pidió una solicitud de compra y quien eligió su cotización;
  `exceptUserId` sigue valiendo). Una persona repetida cuenta una vez, y una tercera es un error del código que llama.
  Cuando los avisos de un tipo sobre una entidad ya no piden nada, `marcarLeidoParaTodos` (`comun.js`, AUD-48) los deja
  leídos para sus destinatarios de hoy, con la marca de lectura de cada persona. Desde la 071 (AUD-96) también registra
  su resolución (`notification_resolutions`, solo de alta) y retira los «no leído» que había en ellos
  (`notification_unread_marks`). `GET /api/v1/avisos` muestra leído un aviso resuelto a cualquiera que lo vea, también a
  quien recibe el permiso después, salvo que esa persona lo haya dejado «no leído» (`POST /api/v1/avisos/lectura`). Un
  módulo que resuelve avisos llama a `marcarLeidoParaTodos` en la transacción de su comando; no inserta resoluciones por
  su cuenta. Un aviso que reemplaza a otros del mismo tipo sobre la misma entidad los deja leídos antes de registrarse
  (AUD-77: «OC-… por aprobar», en `avisarOcPorAprobar` de `abastecimiento.js`): el nuevo nace sin leer.
- **Todo tipo de aviso nuevo se declara en el catálogo** `apps/api/src/avisos-catalogo.js` (AUD-47), con su audiencia de
  fábrica igual a la que pasa `notify()`, o con su forma especial: `dirigido` (a una persona), `audiencias` (el código usa
  varios permisos; hoy ningún tipo la usa: AUD-61 separó `inventario.compra`) o `base` (lo escribe la base, no
  `notify()`). Del catálogo salen las reglas de fábrica que crean `npm run instalar` y la semilla `010_base_erp.js`; al
  actualizar, `migrate.js` crea las que falten (AUD-64). Ninguna otra semilla crea reglas. El tipo lleva además su
  etiqueta en `AVISOS` (`apps/web/src/components/configuracion/estructura.js`), y `AVISOS_DESTINATARIO_FIJO` si es
  dirigido o de la base, o `AVISOS_NOTA` si va a varios permisos. `tests/avisos-catalogo.test.mjs` (en `npm test`) falla
  si una llamada a `notify()` usa un tipo fuera del catálogo o con otra audiencia, y
  `tests/configuracion-formularios.test.mjs`, si falta la etiqueta, el destinatario fijo o la nota.
- Fechas del laboratorio con `labToday` y `config.laboratoryTimezone`; instantes con `isoText(col)`. Desde la 074
  (AUD-15), cada comando fija `innovatech.zona_laboratorio` en su transacción (`commands.js`), y los disparadores de la
  base que necesitan el día del laboratorio la leen de ahí (p. ej., el año de los folios de Calidad). Nunca uses la zona
  de la sesión de PostgreSQL.
- **Orden de bloqueo** (etapa 5). Un comando nuevo que toque estas filas las bloquea en el mismo orden, para no
  interbloquearse con los demás:
  - **Logística y órdenes:** envíos → orden (`order_admin`) → unidades. Primero `bloquearEnviosDe` (`dominio/flujo.js`)
    bloquea los envíos de las partidas; después la orden y las unidades; al final `partidasConBloqueo` lee partidas,
    envíos y bultos ya bloqueados, y bloquea y vuelve a leer si apareció un envío nuevo. Lo usan `cancelarOrden` (H-43) y
    el regreso de una unidad (AUD-05). El avance de una unidad la bloquea antes que la orden; por eso la marca de
    «Terminada» vive en `order_terminations` y no en `order_admin` (072);
  - **Dinero:** la cuenta del cliente (`customer_account_state`, `bloquearCuenta` de `dominio/finanzas.js`) antes que lo
    demás. En Caja, cuenta → efectivo: conciliar y reabrir una conciliación bloquean la cuenta y después la custodia
    (AUD-02).
- **Unidad que maneja Logística:** antes de decidir sobre una unidad (cancelarla, regresarla), llama a
  `rechazarSiLogistica(partidas, {enRuta, sellado})` (`dominio/flujo.js`) con las partidas de `partidasConBloqueo`. Rechaza
  con 409 `UNIDAD_EN_RUTA` si va en un envío que no está abierto y con 409 `BULTO_SELLADO` si está en un bulto que no está
  abierto. Los dos textos dicen qué hace Logística antes. Si procede, saca la unidad de su envío abierto con
  `retirarDeEnvios` (`dominio/flujo.js`), la única forma de sacar partidas de envíos desde Órdenes o Producción: deja el
  motivo en la partida, `unidad_retirada` en la custodia del bulto abierto y sube la revisión del envío. La usan la
  cancelación (D27) y el regreso de una unidad (AUD-104).
- **Orden cerrada:** lo que escribe en una orden (notas, archivos) llama antes a `ordenAbierta`
  (`modulos/tablero-ordenes.js`): lee `order_admin` `FOR SHARE` y responde 409 `ORDEN_CERRADA` si está entregada o
  cancelada (H-55, R-185). Leer sigue permitido. Una entidad de archivos lo hace en sus ganchos `existe` (subir) y
  `alCambiar` (retirar).
- **Folios internos** (CAR-, NCA-, NCR-, PAG-, FP-; CJ- en Caja; NC- y RT- en Calidad): salen de secuencias o contadores
  de la base y pueden tener huecos cuando una operación se rechaza o se reintenta. Se aceptan porque no son fiscales
  (AUD-15). Las notas de crédito de CxC usan «NCR-» desde la 073; «NC-» es de Calidad. Los de Calidad llevan el año del
  laboratorio y reinician cada año (`quality_folio_counters`, 074).
- **Tareas periódicas** (076, AUD-100): no se crea otro temporizador ni un cron. Un módulo que necesita una evaluación
  periódica registra su tarea en el planificador con `registrarTareaPlanificador(app, {id, etiqueta, comando, ejecutar})`
  (`src/planificador.js`), con la **misma** función que ejecuta su comando (ver `finanzas.vencidos` en
  `modulos/finanzas.js`). El planificador le da `{client, actor, key, bitacora}` y crea su operación en `operations`.
  Desde la 078 (AUD-121), `actor` es la cuenta «Sistema (planificador)» (`src/usuario-sistema.js`) y `bitacora` trae
  `origen: 'planificador'`, `encendido_por`, `encendido_por_id` y `revision_planificador`: la auditoría debe ser la del
  comando, con esos datos agregados. Un rechazo del comando (`fail`, p. ej. `CONFIGURACION_PENDIENTE`) deja la tarea
  «omitida»; un error inesperado revierte solo esa tarea. Cada tarea tiene su interruptor, apagado de fábrica
  (`scheduler_settings_versions.tasks`, AUD-122): una tarea nueva no corre hasta que el laboratorio la encienda. Si el
  comando también se puede pulsar a mano, toma `pg_advisory_xact_lock(hashtext('<id de la tarea>'))` antes de buscar los
  avisos del día, para no duplicarlos (ver `finanzas.vencidos`). El planificador viene apagado y la frecuencia la pone el
  laboratorio; las pruebas lo exponen sin arrancarlo con `{planificador: {iniciar: false}}` y llaman a
  `app.planificador.tick({ahora})` (`test-erp/planificador.test.js`).
- **Cuentas del sistema** (078, AUD-121): `users.system_kind` no nulo marca una cuenta que no es una persona. Una lista
  de personas (Usuarios, Personal) filtra `system_kind IS NULL`; los selectores que filtran por activos o por permiso ya
  la dejan fuera, porque nace inactiva y sin permisos.
- Listas largas: cursores opacos (`cursorFor`, `page`) como en `modulos/avisos.js`.
- Archivos adjuntos: registra tu entidad con `registrarEntidadArchivo('<entidad>', {...})` (ver `modulos/calidad.js`)
  y usa `/api/v1/archivos` (subida binaria, lectura reautorizada).
- Configuración: lectura/escritura genérica en `/api/v1/configuracion/ajustes/:scope` (validada con tu esquema zod).
  Un ámbito puede declarar `apagarExige` (`{permiso, etiqueta, reglas, sinValorDeFabrica}`, ver `nomina.politica` en
  `ajustes/destajo.js`): apagar una de esas reglas booleanas exige además ese permiso (403
  `APAGAR_REGLA_NO_AUTORIZADO`); encenderla o editar otro campo, no. Una regla ausente en la versión guardada cuenta como
  encendida, salvo las de `sinValorDeFabrica`, que cuentan como apagadas (065, AUD-23; AUD-32). La lectura del ámbito lo
  informa en `apagar_exige`, y Configuración pone el candado (`bloqueosDeApagado`, `Ambitos.jsx`).

Permisos disponibles (catálogo en `020_administracion_accesos.sql`): `configuracion.leer|gestionar|usuarios`,
`auditoria.leer`, `ordenes.leer|crear|revisar|gestionar|economia`, `produccion.leer|operar|supervisar|configurar`,
`calidad.leer|inspeccionar|gestionar|configurar`, `destajo.leer|registrar|configurar`, `nomina.leer|aprobar|pagar|politica`,
`inventario.leer|ajustar|comprar|configurar|costos` (+ permisos heredados de inventario), `equipos.leer|gestionar|configurar`,
`logistica.leer|operar|caja|configurar`, `finanzas.leer|facturar|cobranza|cxp|activos|reversar|configurar`,
`dentistas.leer|gestionar|notas`, `inteligencia.leer|gestionar`. `nomina.politica` lo agrega la 065 (AUD-23): apagar
una regla de cuatro ojos de la nómina. `ordenes.administrar` lo agrega la 072 («Regresar a revisión», T19, AUD-06) e
`inventario.politica_conteos`, la 074 (escribir la política de conteos, AUD-09). `finanzas.politica_pagos_manuales` lo
agrega la 075 (apagar la regla de autoconcesión de pagos manuales, AUD-107). Las migraciones no los dan a ningún rol;
en una instalación nueva los trae Administración, y en una existente se asignan a mano (`ERP-PRODUCCION.md` §4.21 y
§4.22). Si necesitas uno nuevo, insértalo en tu migración (`INSERT INTO permissions(code) VALUES …`) y asígnalo
a los roles de la semilla en tu propia semilla.

Usuarios sintéticos (Keycloak, contraseña `Sintetico-local-123!`): `admin-lab` (Administración), `coordinador`,
`tecnico`, `calidad`, `almacen`, `logistica`, `finanzas`, `direccion`, `recepcion`; además `dentista-a`, `dentista-b`
(clientes independientes), `capturista`, `sin-vinculo`. Roles y permisos: `semillas/010_base_erp.js`.

## 3. Datos que ya existen (no los dupliques)

- Clientes y dentistas: `customers`, `customer_profiles`, `customer_contacts`, `customer_portal_settings`,
  `dentists`, `dentist_profiles`, `customer_dentists`, `crm_notes` (021). Escritura por funciones `crm_*`.
- Órdenes: `orders`, `order_header_versions`, `works`, `work_versions`, `order_admin` (folio, prioridad, revisión,
  compromiso, importe congelado), `order_events` (bitácora), `order_price_lines`, `order_notes`, `order_deliveries` (022).
- Producción: `stations`, `production_lines`, `production_routes`, `route_versions`, `route_nodes`,
  `catalog_item_routing`, `production_units` (una UP por trabajo), `production_unit_events` (022).
  El cuerpo de `POST /api/v1/produccion/unidades/:id/avance` admite `participacion` (una persona `staff_id`,
  complejidad, evidencia, completitud, tiempo) y queda en `production_unit_events.data.participacion` del evento `salida`.
- Calidad: `quality_checklists`, `quality_inspections`, `nonconformities`, `reworks` (023).
- Cuentas por cobrar: `charges` (cargo al aprobar la orden), `charge_credits`, `payments` (efectivo/transferencia,
  contexto `payments.manual.record`), `payment_applications`, `customer_account_state` (024), `collection_decisions`
  (069: decisión de cobranza sobre una orden cancelada por decidir, AUD-69; solo alta, mediante
  `registrarDecisionCobranza`; la guarda exige un cargo por decidir, todo su saldo y, en «se acredita», su nota de crédito
  de la misma operación).
- Base: `sites`, `staff_members`, `user_profiles`, `user_preferences`, `tech_catalog_items`, `audit_entries`,
  `notifications`, `notification_rules`, `attachments`, `settings_versions/current` (019).
- Inventario heredado (001–018): `skus`, `lots`, existencias, recepción, cuarentena, surtido, `stock_reservations`.

Dominio reutilizable (solo importar, no modificar): `dominio/flujo.js` (`entregarUnidades`, `avanzarUnidad`…),
`dominio/ordenes.js` (`cotizar`, `crearCargoDeOrden`, `estadoCobro`…), `dominio/ingreso-neto.js` (`porDecidir`,
`fueraDelDso`, `decididoSeCobra`…), `dominio/rentabilidad.js` (`costoCanceladas`, `costoPosteriorCanceladas`).
`porDecidir` es la única definición de «por decidir»: la usan Finanzas, Inteligencia, Dentistas (`CARGOS_SQL.por_decidir`,
AUD-73) y la aprobación de órdenes (AUD-72). Órdenes y la marca por orden del portal la usan mediante `POR_DECIDIR_SQL`
(`dominio/ordenes.js`, AUD-87 y AUD-89), y `estadoCobro` da `economy.payment_status`: `sin-cargo`, `pagado`,
`por-decidir`, `vencido` o `pendiente`. Un vencido nuevo, en cualquier módulo, lo excluye con ella y lo informa aparte.
Lo que ve la clínica de una orden (captura, su detalle y el portal) se calcula con `estadoParaClinica(estado_general,
review_status)` (`dominio/crm.js`, AUD-106), nunca con `ESTADO_EXTERNO` solo: separa «devuelta» y «aceptada» de «en
revisión». El tablero no la usa.

## 4. Frontend

- Cliente HTTP: `@/lib/api` (`api(path)`, `command(path, body)`, `upload`, `download`, `describeError`).
  Las rutas son relativas a `/api/v1`. `command` genera la clave de idempotencia y envía el CSRF.
- Hooks: `@/lib/useApi` (`useApiQuery(path)` → `{data, loading, error, reload}`; `useCommand()` → `{run, busy}`).
- Sesión: `@/lib/session` (`useSession()` → `{session, can(...permisos)}`; `useCan(...)`).
- Reemplaza los «simuladores de estado (demo)» por estados reales: cargando, error (con `describeError`), vacío y
  sin permiso (403). Quita los datos mock del módulo (`@/data/*.js`) de tus componentes; no borres archivos de
  `@/data` que usen otros módulos.
- Conserva el diseño y los flujos del prototipo; cambia solo lo necesario y explica los ajustes en tu informe.
- Si una regla del servidor impide una acción a quien consulta, la lectura dice por qué (p. ej., `approval_blocked` en
  Compras, AUD-33; `cancelacion.autorizacion_bloqueada` en Nómina, AUD-30) y la interfaz no repite la regla. El control
  queda deshabilitado con la explicación a la vista, junto a él, no solo en `title`: en Firefox, un botón deshabilitado
  puede no mostrar su título. Si se puede, se liga con `aria-describedby`.
- La pantalla de inicio la decide `pantallaInicio(can)` (`@/lib/orderConfig`, AUD-53): el primer módulo visible, salvo
  quien entra a Inventarios solo por un permiso de Compras (costos, comprar o aprobar compras; AUD-76) y ve Nómina
  productiva, que abre en Finanzas › Nómina productiva.
- Pestañas y botones que navegan (AUD-65): las pestañas con permiso propio se declaran en `@/lib/orderConfig`
  (`BASE_PESTANAS` y `PERMISO_PESTANA`). Cada página filtra su barra con `pestanaVisible(módulo, pestaña, can)` y todo
  botón o enlace hacia otra pestaña o módulo se muestra solo si `puedeAbrir(módulo, pestaña, can)` lo permite: la regla
  no se copia en el botón. Si el destino es una pestaña concreta de Finanzas o Inventarios, el botón se condiciona con
  esa pestaña aunque abra el módulo sin indicarla: quien ve el módulo solo por otra pestaña caería en ella (p. ej.
  «Ir a Finanzas» de Dentistas exige `estados` y el de la cartera vencida de Inteligencia › Hoy lleva a `resumen`).
  `navegarA` (`DashboardPage`) tampoco abre un destino que la sesión no puede abrir. La prueba
  `tests/navegacion-pestanas.test.mjs` compara la barra de cada página con `puedeAbrir`, revisa que cada destino exista
  y que el «Ir a …» de las alertas de Hoy lleve a todos a la misma pantalla. Un módulo con pestañas fuera de su base
  (`salvo` de `BASE_PESTANAS`) lo ve también quien solo puede abrir una de ellas (AUD-76): los permisos de esas pestañas
  van además en `MODULES.read`, y `tests/navegacion-aud76.test.mjs` exige esa coherencia (quien abre una pestaña ve el
  módulo, y quien ve el módulo abre al menos una).
- Navegación de la barra principal (David, 2026-12-05, A4 y A5; **AUD-66 anulada**): ya no existe el botón «← Órdenes» /
  «← Inicio» (`modulo-volver`) ni `botonVolver` en `@/lib/orderConfig`. El logo del laboratorio es un botón
  (`aria-label="Ir al inicio"`, `data-testid="logo-inicio"`; `logo-inicio-panel` en el panel lateral) que lleva a la
  pantalla de inicio del perfil (`pantallaInicio`). La barra de módulos tiene orden fijo: el módulo abierto no se mueve; si
  está en «Más», ese botón toma su nombre e ícono con `aria-current="page"` y reserva su ancho real. El botón de tres rayas
  (pantalla angosta) abre la navegación completa (`MenuNavegacion`: logo y nombre del laboratorio, todos los módulos de la
  sesión, el activo marcado). Esto enmienda la maqueta del 2026-11-27, que ponía «← Órdenes» en el renglón de la barra.
  `volver(pestaña)` sigue en las páginas, pero solo anota la pestaña en la dirección (H-45) y no devuelve nada.
- Ventanas angostas (David, 2026-12-05, A3 de la auditoría de UX; se prueba a 1012, 1144 y 1444 px):
  - Las barras de pestañas de los módulos usan `BarraPestanas` (`@/components/ui/barra-pestanas`). Igual que la barra
    principal, mide el ancho: primero van las `PRINCIPALES` en su orden y luego las demás, y lo que no cabe pasa a «Más»
    por el final, sin desplazamiento horizontal ni reordenar. Si la pestaña activa queda en «Más», ese botón toma su
    nombre y lleva el único `aria-current="page"`; en el menú se marca con `data-activa`. Una barra nueva no usa
    `overflow-x-auto`: usa este componente.
  - Folios, fechas e insignias de estado en tablas llevan `whitespace-nowrap` (un folio como «OTM-0036» no se parte en
    el guion). Si la tabla no cabe, el contenedor se desplaza (`overflow-x-auto`) y el texto no se corta.
  - Un dibujo de ancho fijo (el odontograma de 660 px de Captura) se escala al ancho disponible con `useEscalaAncho`
    (`transform: scale`, nunca mayor que 1), en lugar de cortarse con una barra de desplazamiento.
- **El lugar en la dirección** (H-45): el módulo y la pestaña viven en `/?modulo=…&pestana=…` (`@/lib/navegacion`).
  Cambiar de módulo agrega una entrada al historial y cambiar de pestaña reemplaza la actual. La página no escribe la
  dirección: basta con que llame a `volver(pestaña)` al dibujarse (solo anota la pestaña; ya no dibuja botón). Una pestaña nueva se agrega a `TABS` de su
  página y a `PESTANAS` de `navegacion.js`; `tests/navegacion-etapa6.test.mjs` exige que coincidan. La dirección se
  valida con `canSeeModule`, `puedeAbrir` y esa lista; lo que no pasa cae en la pantalla de inicio. Para pruebas de
  navegador: desde H-45, `page.reload()` conserva el módulo y la pestaña; para volver al inicio se usa
  ``page.goto(`${BASE}/`)``.
  **Enmienda acotada de H-45** (David, 2026-12-05; H-45 es una regla de experiencia de uso, no de seguridad: la
  dirección sigue siendo una petición que se valida con los permisos, y el servidor autoriza cada lectura). La
  dirección lleva también el registro abierto (`registro`), la subvista (`vista`) y algunos filtros (`estado` y la búsqueda `q`; en
  Estado de cuenta, `cliente`, `desde` y `hasta`). Solo `lib/navegacion.js` la arma (`consultaCon`) y la escribe
  (`escribirDireccion` y `anotarPestana`). Los componentes usan `useRegistro`/`useDireccion` (`@/lib/useRegistro`) y
  nunca tocan `history`, `useSearchParams` ni `navigate({search})`. `tests/navegacion-direccion-escritura.test.mjs`
  lo vigila; la captura de órdenes (`/ordenes`) queda fuera. Reglas:
  - **Qué valor va.** El código visible si es único, inmutable y no se reutiliza: folio de la orden, UP, envío y
    artículo. Si no, el identificador interno: clínica, doctor, equipo y cliente. Nunca nombres de pacientes ni datos
    clínicos: cada valor pasa por `VALOR_DIRECCION` (sin espacios ni texto libre).
  - **Búsqueda (`q`)** (David, 2026-12-05, opción 2): viaja solo si es una palabra (`VALOR_BUSQUEDA`): un folio, un
    código o un apellido entero («no importa si van apellidos enteros»). Con un espacio, como un nombre completo, no
    viaja y se quita de la dirección; el cuadro conserva lo escrito.
  - **Historial.** Abrir una página completa agrega una entrada: «Atrás» regresa a la lista, y «← lista» también
    regresa con «Atrás» si la entrada la agregó el tablero. Abrir o cerrar un panel reemplaza la entrada: recargar lo
    conserva, «Atrás» no lo cierra, y se cierra con Esc o con la X.
  - **Al cambiar de módulo o de pestaña** se descartan el registro, la subvista y los filtros, salvo que el cambio
    los traiga.
  - **Registro que no existe** o que la sesión no puede leer: se quita de la dirección y se muestra la lista.
- **Barras que no caben** (H-44, AUD-101): una barra horizontal de pestañas o indicadores se envuelve en
  `BarraDesplazable` (`@/components/ui/barra-desplazable`), sin cambiar sus pestañas. Pone flechas con «+N» y degradado
  solo cuando hay más, convierte la rueda vertical (también la de Firefox, en líneas) y trae a la vista la pestaña activa
  (`aria-selected`, `aria-current` o `data-activa`). No depende de `::-webkit-scrollbar`.
- **Datos que da el laboratorio** (AUD-19): toda pantalla que en una instalación nueva aparezca vacía y pida datos que
  solo da el laboratorio lleva `AvisoDatosLaboratorio` (`@/components/shared/AvisoDatosLaboratorio`). En Configuración,
  la sección declara `datosLaboratorio: {texto, mientras}` en `estructura.js` y `ConfigSection` lo pinta.
  `tests/erp-instalacion-datos-laboratorio.e2e.mjs` (con `--instalar`) lo vigila.
- **Ajustes pendientes** (H-49): el aviso del tablero lo dibuja `AvisoConfiguracion` (`components/layout/`) con
  `configuracionPendiente()` (`@/lib/operacion`), con los nombres de Configuración y enlace solo para quien puede
  guardar. Un ajuste nuevo del tablero lleva en `escribir` los mismos permisos que su ámbito en `AMBITOS` del servidor;
  `tests/navegacion-etapa6.test.mjs` lo compara.
- **Falta configurar y Requiere acceso** (auditoría de UX, David, 2026-12-05, A1/B4): un indicador que depende de un
  ajuste que falta **no muestra el número calculado** (ni 0, ni negativos, ni porcentajes sobre un divisor de relleno, ni
  «—» suelto). Muestra `FaltaConfigurar` (`@/components/ui/falta-configurar`): qué falta, en una línea, con el nombre del
  ajuste como lo dice Configuración, y el botón «Configurar» que abre su categoría (solo si quien mira puede abrir
  Configuración; si no, «pídelo a la administración»). Si lo que falta es un **permiso**, va `SinAcceso`: «Requiere
  acceso a … · pídelo a la administración», sin botón. Las dos tienen variante `franja` (ancho de la sección) y
  `tarjeta` (`TarjetaFaltaConfigurar`, `TarjetaSinAcceso`) en lugar de la cifra. El cálculo no cambia: la guarda va en
  la pantalla.
- **Formularios** (H-50 y H-51): el nombre de cada campo se conecta con su control mediante `Campo` (Inventarios,
  Logística, Equipos) o `useControlAsociado` (`@/components/ui/campo`), con `required` y `error` bajo el campo. Un botón
  apagado dice qué falta con `<Faltan lista={…} />` junto a él. Un filtro sin etiqueta visible lleva `aria-label`.
- **Panel o página completa** (David, 2026-12-05): página completa donde la gente se queda a trabajar sobre un registro;
  panel lateral solo para consultar o actuar rápido sin perder de vista el tablero o la lista.
  - La página completa usa `FichaRegistro` (`@/components/ui/ficha-registro`): «← lista», encabezado con código,
    insignias, nombre y acciones, avisos opcionales, pestañas y cuerpo con margen interno.
  - Un panel lateral tiene solo dos anchos: `tamano="angosto"` (~480 px, consultas cortas) o `tamano="amplio"` (50 % de la
    ventana, de 720 a 900 px), en `<Cajon>` o `<SheetContent>`; debajo de 1024 px ocupa todo el ancho. No se escribe un
    ancho a mano (`sm:max-w-…`).
  - El pie de botones va en `PiePanel` (`@/components/ui/pie-panel`), que pasa los botones a otra fila si no caben.
  - «Detalle completo» es `BotonDetalleCompleto`, con el mismo texto, ícono y lugar (encabezado del panel) en todos lados.
  - Pestañas subrayadas = secciones de un registro; pastillas = solo filtros o subvistas.
  - Fase 6 (David, 2026-12-06): en Logística la tarjeta del Tablero abre un panel angosto cuyo pie lleva «Ver orden» (a la orden
    relacionada: `?modulo=ordenes&registro=<folio>&vista=detalle` (`VISTA_PAGINA`), con `escribirDireccion` y entrada nueva); su registro vive en
    la dirección (`registro=` el código del envío o, sin envío, el id de la tarjeta). En Inteligencia el detalle de un indicador es
    un panel amplio y el pie ofrece «Ver en [módulo]» solo si el módulo de origen ya muestra exactamente ese conjunto con parámetros
    de dirección que acepta (`lib/inteligenciaEnlaces.js`); sin filtro exacto no se pone un enlace aproximado. Con enlace:
    «Bloqueos vigentes» → Equipos › Bloqueos (abre en «Vigentes»). Sin enlace (todos los demás con detalle): los de periodo
    (órdenes ingresadas o entregadas, entregas, ciclo, NC, FPY, UP, costos, margen, cobrado, productividad, consumo) porque ningún
    destino acepta `desde`/`hasta` de ese periodo; «OT en producción» (incluye UP listas y no se parece a ningún `estado` de Órdenes);
    «Saldo por cobrar» y «Vencido» (el destino no filtra por vencimiento ni excluye lo por decidir); inventario (faltantes, caducados,
    críticos, OC abiertas), «Bultos en tránsito», acuses, equipos fuera de operación, fallas y mantenimientos vencidos, clientes y
    salud del dato (el destino no acepta un filtro de dirección que dé ese mismo conjunto). Un indicador entra a la lista cuando su
    destino acepte el filtro; agregarlo es una línea en `ENLACES_ORIGEN` más su aserción en `tests/erp-paneles-f6.e2e.mjs`.
  - Órdenes de trabajo (Fase 3): clic en una orden abre un panel angosto (`registro=<folio>`, reemplaza la entrada) y «Detalle completo» abre la página completa con `FichaRegistro` (`registro=<folio>&vista=detalle`, agrega entrada; el mismo valor que Producción, `VISTA_PAGINA` de `@/lib/useRegistro`); `OrdenDetalle` con `pagina` es esa página.
  - Dentistas (Fase 4, 2026-12-06): clínica y doctor abren un panel angosto con lo esencial (datos generales, contacto principal y
    saldo) en `registro=<id>`; «Detalle completo» pasa a `registro=<id>&vista=detalle` (`FichaClinica` y `FichaDoctor` con `pagina`),
    con «Resumen» primero y las demás secciones como pestañas. Las acciones del panel están también en el encabezado de la página.
    `tests/erp-dentistas-pagina.e2e.mjs`.
  - Producción (David, 2026-12-05, Fase 5): la tarjeta de la UP abre un panel amplio (`UnitTimelineSheet`) y «Detalle completo»
    abre la página de la UP (`PaginaUnidad`, con `FichaRegistro`); las secciones y las acciones son las mismas en los dos
    (`components/flow/DetalleUnidad.jsx`). La dirección lleva `registro=<código UP>` y, en la página, `vista=detalle`
    (`useRegistroPanelPagina`, `@/lib/useRegistro`): el panel reemplaza la entrada y la página agrega una.
- **Diálogos y paneles** (H-52, H-107 y H-116): un panel lateral propio usa `<Cajon>` (`@/components/ui/cajon`), no un
  `div` con `role="dialog"`. Dialog, Sheet, AlertDialog y Cajon devuelven el foco al botón que los abrió
  (`useRetornoFoco`, `@/components/ui/foco`). Una acción de un clic que no se deshace pide confirmación con
  `useConfirmar` (`@/components/ui/confirmar`).
- **Mensajes de error** (AUD-123): el texto que se muestra sale de `ApiError.message` (`@/lib/mensajesError`), que ya
  llega sin el código técnico. No se pinta `error.code` en un aviso: queda en `ApiError.code` para soporte (o en un
  `data-code`). Un campo nuevo que el servidor pueda nombrar en un 400 `DATOS_INVALIDOS` se agrega a `NOMBRES_CAMPO`.
- **Conflictos de revisión** (H-111): un formulario de edición que recibe 409 `REVISION_CAMBIO` usa `useVersionVigente`
  y `AvisoVersionVigente`: relee el registro, adopta su revisión, conserva lo escrito y dice qué cambió. No pide «Cierra
  y vuelve a abrir».
- **Contraste y tamaño** (H-109; el mínimo sube a 12 px con B2, abajo): el texto secundario usa `text-muted-foreground` sin opacidad, sin `text-[8px]` ni
  `text-[9px]` (mínimo 10 px) y sin los tonos 400–600 de bajo contraste; `tests/ux-resto-etapa6.test.mjs` lo impide.
- **Teléfono** (AUD-128, H-114): por debajo de 768 px la barra ejecutiva va compacta y fija (`usePantallaTelefono`,
  `components/layout/ExecutiveBar.jsx`); por debajo de 640 px, la barra plegable no se muestra fuera de Producción y
  Órdenes. Revisa tu módulo a 390×844.
- **Preferencias por persona** (AUD-125): lo que se recuerda en el navegador (columnas, barra) se lee y escribe con
  `try/catch` y la pantalla funciona sin almacenamiento (ver `components/ordenes/columnas.js`).
- **Sesión propia** (H-112): una pantalla que guarda su propia copia de la sesión (p. ej., Recepción y Surtido) manda la
  cabecera CSRF con `await csrfVigente(session.csrf_token)` (`@/lib/api`), nunca con la copia directa: tras volver a
  entrar en otra pestaña, la copia trae el valor de la sesión vencida.
- Props que `DashboardPage` entrega a cada módulo: `volver`, `quickNav`, `onNavigateModule`,
  `flowModel`, `orders` (según el módulo). En el modelo real:
  - `order.id` = UUID de la orden; `order.code` = folio; `order.doctorId` = UUID del dentista;
    `order.customerId` = UUID del cliente; `order.clinicaId` = UUID del cliente si es clínica, si no `null`.
  - `unit.id` = código visible de la UP (`UP-12`); `unit.uuid` = UUID para el API; `unit.orderId` = UUID de la orden.
  No modifiques `DashboardPage.jsx`, `lib/flow.js`, `data/flow.js`, `App.jsx` ni `components/layout/*`
  (los integra el responsable del núcleo). Si tu módulo necesita otra prop, repórtalo.

### Reglas base de interfaz (B1–B6)
Auditoría de UX, decisiones de David del 2026-12-05. Toda pantalla nueva o que se toque las cumple.

- **B1. Fechas.** Un solo formato, en 24 h y en la zona del laboratorio (la sesión trae `laboratory_timezone`):
  `fecha` «12 nov 2026», `fechaHora` «12 nov 2026, 18:33» y `hora` «18:33», de `@/lib/fechas`. En tablas, con
  `{ tabla: true }`, se omite el año si es el año en curso. Una fecha de calendario («2026-11-12») se muestra tal cual,
  sin pasar por la zona. «Hoy» es `hoyLaboratorio()`, nunca `toISOString().slice(0, 10)` (da el día UTC: a partir de
  las 18:00 de México ya es mañana). No se escribe otro formateador ni se llama a `toLocaleDateString` en un módulo. Lo que se arma
  fuera de `apps/web` (textos del servidor, `shared/`, la Captura) usa `shared/fechas-texto.js`, con el mismo formato.
  Se quedan como excepciones (David, 2026-12-05): el eje semanal y los meses de las gráficas, y las fechas con día de la
  semana («lunes 5 dic»). Un mes se escribe con `mes` («nov 2026»), no «2026-11». Los textos que llegan del servidor
  pasan por `conFechas` en los puntos de salida comunes (`describeError`, `Field` de cada módulo, los `mensajeError`), y
  `fechaDiaTexto` acepta el `Date` que entrega node-pg. `tests/fechas-b1.test.mjs` y `tests/fechas-servidor-b1.test.mjs`
  revisan el código; `tests/erp-fechas-visibles.e2e.mjs` (en el humo del CI) abre cada pestaña de cada módulo y falla si
  ve una fecha «2026-12-01» o un mes «2026-11» en pantalla (David, 2026-12-05).
- **B2. Letra.** Texto normal de 14 px y secundario de 12 px como mínimo; nada por debajo de 12 px. Se aplica en una fase
  aparte, módulo por módulo y con capturas (Producción y Órdenes primero).
  Ya pasaron todos los módulos (Producción y Órdenes primero, el resto la misma noche; David, 2026-12-06), incluida la
  Captura y su odontograma. `tests/letra-b2.test.mjs` revisa todo `apps/web/src` y falla con cualquier letra de menos de
  12 px. Fuera queda solo lo impreso en papel (etiquetas de unidad y de bulto, en mm, y la hoja impresa del odontograma).
- **B3. Colores de estado y alarmas** (`TONO_ESTADO` y `tonoDeSeveridad`, `@/components/ui/tono-estado`):
  - **Rojo (`bloqueo`)**: solo lo que impide producir o entregar hoy: bloqueo de equipo, cuarentena, retiro de lote,
    incidencia de entrega y entrega atrasada de Logística («ponla en rojo», David, 2026-12-05). También el reorden crítico cuando lo disponible es 0 y la no conformidad que bloquea la unidad
    (todo rechazo en inspección la bloquea, así que su aviso siempre es crítico).
  - **Naranja (`riesgo`)**: atención próxima: el reorden crítico con existencia, la no conformidad que no bloquea, la
    alerta alta de mantenimiento o de uso de un equipo y la falla de equipo, aunque sea de severidad alta (su bloqueo sí
    es rojo). También los vencidos (cobranza, cuentas por pagar, mantenimiento, lotes), los atrasos y el riesgo de
    entrega en Producción, la capacidad excedida, las diferencias, las mermas, el crédito excedido y la prioridad «Alta».
  - **Gris (`neutro`)**: informativo. **Verde (`bien`)**: terminado o en regla.
  - La severidad de un aviso la pone el servidor (`critica`, `advertencia`, `info`) y la pantalla solo la traduce. La
    campana va en rojo solo si hay un aviso crítico sin leer; si no, en naranja.
  - Un mismo conteo dice lo mismo en todos lados: la campana cuenta los no leídos y el pie de Notificaciones dice
    «27 avisos · 25 sin leer».
- **B4. Falta configurar.** Un solo componente para todo el ERP: `FaltaConfigurar` (y `SinAcceso` si falta un permiso),
  descrito arriba en «Falta configurar y Requiere acceso».
- **B5. Sin notas con fórmulas** («NINGUNA nota con fórmulas», David, 2026-12-05; antes D-P7, 2026-11-28). Es ley para
  todo el ERP, sin excepciones: ninguna pantalla explica con notas cómo se calcula un importe, una cifra, una fecha o un
  estado, ni abierta, ni plegada, ni en un `title`, ni como «¿Cómo se calcula?» o «¿Cómo funciona?». Arriba de una
  pantalla va, como máximo, una línea de uso en lenguaje llano. El desglose de lo que se cobra (líneas, subtotal,
  urgencia y total) es un dato, no una nota. Lo que una regla del servidor impide se dice junto al control (arriba, «Si
  una regla del servidor…»). Al confirmar una acción se puede decir en una línea qué pasa (por ejemplo, en Nómina
  productiva «queda en pausa», «sus ajustes no se pagan», «sale de la pausa»: David, 2026-12-05, «sí, déjalas»). Cada
  SPEC lo lleva como decisión. Comprobación: la prueba `tests/tono-estado-b3.test.mjs` solo detecta símbolos y
  «¿Cómo se calcula?»; las fórmulas escritas con palabras se revisan pantalla por pantalla, con capturas, en la fase
  B2 de cada módulo (David, 2026-12-05).
- **B6. Tres niveles de navegación como máximo.** Barra principal (módulos) → pestañas subrayadas (secciones del módulo
  o del registro) → pastillas (solo filtros o subvistas). El «Más» va en la barra de pestañas, nunca dentro de las
  pastillas, y no hay un cuarto nivel.
- **B7. Un solo estilo en Captura y Recepción** (David, 2026-12-05, «Barra del ERP solo al lab»). En la Captura de orden
  (`/ordenes`), el personal del laboratorio ve la barra común del ERP (`TopBar`, con Órdenes activo); el dentista conserva
  su cabecera sencilla («Mancilla InovvaTech · Órdenes», Mi cuenta, Cerrar sesión). Para elegir un registro de un catálogo
  largo (por ejemplo el material en Recepción) se usa el buscador con sugerencias `SelectorBusqueda`, no una lista de
  botones «Elegir».
- **B8. Detalles de consistencia** (David, 2026-12-05):
  - Una columna o filtro de algo que no se usa no se muestra: sin categorías, no hay columna ni filtro de «Categoría».
  - El contador describe lo que se ve: «19 cargos de 4 clientes», no «Mostrando 19 cargo(s)» sobre 4 filas de clientes.
  - La paginación va abajo de la lista, en todas las pantallas.
  - Si una pantalla tiene dos cajas vacías seguidas, se muestra un solo mensaje.
  - Un botón va solo en la pestaña donde actúa: «Nuevo plan» solo en Planes.

### Sedes apagadas
Regla (INV-26, el laboratorio trabaja en un solo local): las sedes no se muestran en ningún módulo; se conservan el
código, las tablas, los datos y las validaciones.

Aplicación: el interruptor `SEDES_ACTIVAS` existe por duplicado, en la web (`apps/web/src/lib/sedes.js`) y en la API
(`apps/api/src/dominio/sedes.js`), y los dos deben valer lo mismo. La web oculta los campos y filtros «Sede», la sección
«Sedes» de Configuración y los desgloses por sede. La API solo deja de publicar la cobertura de sede, la brecha de sede y
la columna de equipos de Inteligencia; `por_sede` y la `sede` de Logística se siguen calculando y la interfaz no los
muestra. Los campos ocultos conservan su valor al editar (la edición reenvía la sede vigente). Un módulo nuevo que
muestre una sede debe protegerlo con `SEDES_ACTIVAS` y agregarse a la lista de `tests/sedes-apagadas.test.mjs`. Para
volver a mostrarlas si un día abren otra sede: poner `true` en los dos interruptores.

## 5. Entorno de trabajo aislado

Cada módulo trabaja en su **copia** del proyecto, con su base y sus puertos:
- Pila de desarrollo compartida (ya en ejecución): PostgreSQL `127.0.0.1:55442` (proyecto `inovatech-erp-dev`),
  Keycloak `127.0.0.1:58092`. No la detengas ni la recrees.
- Base propia: `innovatech_erp_local_test_<modulo>` (créala/migra/siembra con el script indicado en tu encargo).
- Variables: `APP_ENV=desarrollo ERP_DB_NAME=<tu base> ERP_DB_PORT=55442 ERP_OIDC_PORT=58092
  ERP_API_PORT=<tu api> ERP_WEB_PORT=<tu web> ERP_COMPOSE_PROJECT=inovatech-erp-dev`.
- Node 22: `PATH="$HOME/.nvm/versions/node/v22.23.3/bin:$PATH"`.
- API: `node apps/api/src/server.js` con esas variables. Web: `npm run dev --prefix apps/web` con
  `ERP_WEB_PORT/ERP_API_PORT` (Vite hace de proxy de `/api` y `/auth`). Mejor aún: el arnés `dev/erp/entorno-prueba.mjs`
  crea la base de prueba y arranca API y web con esos puertos (`docs/ERP-LOCAL-MAC.md` §5).
- Login en el navegador: `http://127.0.0.1:<web>/` → «Iniciar sesión» → Keycloak → usuario sintético.
- Pruebas API: `node --test --test-concurrency=1 apps/api/test-erp/<modulo>.test.js` con las variables de arriba
  (la base debe estar migrada y sembrada; las pruebas crean sus propios datos y no dependen del orden).
- Pruebas de navegador: Playwright (`playwright` ya instalado en la raíz, Chromium disponible). Verifica el recorrido
  completo: interfaz → API → base (consulta la base después de la acción) → recarga → el dato persiste.
- Build sin dejar artefactos: `npx vite build --outDir <directorio temporal fuera del proyecto> --emptyOutDir`.

## 6. Definición de terminado

Una función está terminada solo si: (1) su comando/lectura tiene prueba de API (éxito, 403 sin permiso, 400/409/422
según el caso); (2) se ejercitó desde la interfaz contra la base real y el dato persiste tras recargar; (3) los roles
sin permiso no ven o no pueden ejecutar la acción y el servidor responde 403 si se intenta; (4) la migración aplica
sobre una base nueva y el migrador no reporta deriva de privilegios. Lo que no se pudo verificar se reporta como
pendiente, nunca como hecho.
