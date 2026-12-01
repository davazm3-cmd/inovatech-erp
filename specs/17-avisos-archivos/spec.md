---
status: migrated
fecha: 2026-11-27
fuente: commit b52b470 (rama dev), ingeniería inversa de production-board-v2
modulo: 17-avisos-archivos (Avisos: catálogo, reglas, bandeja, destinatarios, planificador; Archivos: subida, descarga, almacenamiento externo, clases, retiro)
estado_lectura: "Completada 2026-11-27: lectura completa y contraste con 11-27"
---

# Spec migrada: Avisos y Archivos

Completada 2026-11-27: lectura completa y contraste con 11-27.

Todas las rutas son relativas a `production-board-v2/` salvo `DOC`. Las citas `ruta:línea` se comprobaron contra el commit `b52b470` de `origin/dev`: que el archivo y la línea existan y que digan lo afirmado. Las fuentes que aún no están en `dev` se citan como `origin/<rama>:<ruta>:<línea>` con la nota «fuente aún no en dev». Esta spec describe lo que el código hace hoy; no fija reglas nuevas. Lo que el código no aclara va como duda (§10), no como requisito. Prefijos: AVI-FR-NNN (Avisos) y ARC-FR-NNN (Archivos).

## 1. Resumen

Avisos es el único canal de notificación del ERP: cada módulo llama a `notify()` con un tipo, y una regla por tipo (`notification_rules`) decide si va al panel y a qué permiso se dirige. Hay un catálogo único de 76 tipos (`apps/api/src/avisos-catalogo.js:21-112`): 9 dirigidos a una persona, 66 por permiso y 1 emitido por la base de datos (`destajo.cuarentena`); 67 traen `audiencia` y la forma `audiencias` no la usa ninguno. Una prueba exige que todo `notify()` use un tipo del catálogo (`tests/avisos-catalogo.test.mjs`). Las reglas de fábrica nacen con panel encendido y correo apagado y nunca pisan una regla existente (`apps/api/src/avisos-catalogo.js:115-138`). La bandeja se lee con `GET /api/v1/avisos` y se marca con `POST /api/v1/avisos/lectura`. Un planificador interno, apagado de fábrica, corre 5 tareas periódicas; cuatro generan avisos (vencidos, alertas de equipos, alertas de logística, órdenes sin avance) y la quinta, el pronóstico, no crea avisos: guarda `bi_forecast_snapshots` (`apps/api/src/modulos/inteligencia.js:615-639`).

Archivos guarda adjuntos de 18 entidades registradas (§4.6) más los adjuntos de Captura ligados a `configuracion`. Los metadatos van a `attachments`; el contenido va a `attachment_contents` (bytea) o a un almacenamiento externo (S3 o carpeta del servidor) con localizador en `attachment_objects`, según `ERP_ARCHIVOS_PROVEEDOR`. La descarga se vuelve a autorizar en cada petición, no entrega URL del almacenamiento y verifica el sha256. Tope técnico de 70 MiB por archivo (73 400 320 bytes). Un archivo nunca se borra: se retira con motivo; en una orden el retiro es reversible.

Cifras del código: 76 tipos de aviso; 5 tareas del planificador; 18 entidades de archivo; 3 clases de visibilidad (comercial, interna, compartida); 7 extensiones con firma de contenido (png, jpg y jpeg, webp, pdf, stl, ply, dcm; 8 si se cuentan jpg y jpeg por separado). Cuerpos de pruebas leídos; no se ejecutó nada.

## 2. Actores

- Cualquier persona con sesión y algún permiso del laboratorio (o acceso a avisos de chat): lee su bandeja y marca leídos (`apps/api/src/modulos/avisos.js:39-91`). Quien solo tiene permisos de clínica ve 6 tipos de clínica (`apps/api/src/modulos/avisos.js:39-58`).
- Quien tiene `configuracion.leer` o `configuracion.gestionar`: ve y cambia reglas de avisos, canales y el planificador (`apps/api/src/modulos/configuracion.js:630-660`; `apps/api/src/planificador.js:30-31`).
- Cuenta «Sistema (planificador)»: usuario interno bajo el que corren las tareas (`apps/api/migrations/078_usuario_sistema_tareas_excedente_cxp.sql`; `apps/api/src/planificador.js:83,172`).
- Quien sube, lee o retira un archivo: lo define cada entidad registrada con sus permisos `leer`, `subir`, `retirar` (`apps/api/src/dominio/archivos.js:6-18`).
- Quien ve importes (`ordenes.economia` o `finanzas.leer`): condiciona qué archivos de una orden ve (`apps/api/src/modulos/archivos.js:33-34`).
- Dentista o portal de clínica: sube y ve archivos de su orden por el contexto de Captura (`apps/api/src/modulos/archivos.js:99-101`).

## 3. Escenarios

- E1. Un módulo emite un aviso: `notify()` consulta la regla del tipo; si el panel está encendido en el ajuste y en la regla, inserta una fila dirigida a un permiso o a una persona (`apps/api/src/comun.js:202-213`).
- E2. La persona abre la campana: ve los avisos de los permisos que tiene (o los dirigidos a ella), con cursor, filtro por módulo y «solo no leídos»; el sondeo es cada 60 s y los filtros de la campana viven en el navegador (`apps/web/src/components/layout/NotificationsPanel.jsx`; `apps/web/src/components/layout/TopBar.jsx:123-124`).
- E3. Un aviso por permiso se resuelve cuando alguien atiende la causa: se marca leído para todos (`apps/api/src/comun.js:224-239`; `apps/api/migrations/071_avisos_resueltos.sql`).
- E4. Quien administra apaga el panel de un tipo o cambia su permiso destinatario; la regla queda versionada por revisión (`apps/api/src/modulos/configuracion.js:638-660`).
- E5. Quien administra enciende el planificador, fija frecuencia (5 a 10 080 minutos) y enciende tareas una por una; cada ventana corre una sola vez y deja bitácora (`apps/api/src/planificador.js:80-150,177-204`).
- E6. Alguien sube un archivo a una orden o a otra entidad: metadatos en la consulta, binario en el cuerpo; se valida entidad, permiso, nombre, extensión, firma y límite; se guarda con sha256 (`apps/api/src/modulos/archivos.js:76-183`). Desde Captura, la cola de subida valida antes y calcula el sha256 de las fotos (`apps/web/src/components/captura/CapturaArchivosPanel.jsx`).
- E7. Alguien descarga o ve un archivo: se autoriza de nuevo, se verifica la integridad y se entrega; solo PNG, JPEG, WebP y PDF se muestran en línea (`apps/api/src/modulos/archivos.js:226-299`).
- E8. Alguien retira un archivo con motivo: queda marcado como retirado, no se borra; en una orden el retiro queda en su historia y puede deshacerse (`apps/api/src/modulos/archivos.js:305-328`).
- E9. En producción la API no arranca sin declarar `ERP_ARCHIVOS_PROVEEDOR` (`apps/api/src/dominio/almacenamiento-archivos.js:16-20`).

## 4. Requisitos

### 4.1 Avisos: catálogo y reglas

- AVI-FR-001. Catálogo único de 76 tipos con su audiencia: por permiso (66), dirigido a una persona (`dirigido:true`, 9) o emitido por la base (`base`, 1: `destajo.cuarentena`) (`apps/api/src/avisos-catalogo.js:21-112`).
- AVI-FR-002. Una prueba exige que cada `notify()` del código use un tipo del catálogo (`tests/avisos-catalogo.test.mjs:89,127,143`).
- AVI-FR-003. Cada tipo tiene una regla de fábrica con panel encendido y correo apagado; `crearReglasDeFabrica` inserta con `ON CONFLICT DO NOTHING` y nunca modifica las existentes (AUD-64). La casilla de correo solo se enciende en semillas de desarrollo: 5 tipos con email=true (`apps/api/src/avisos-catalogo.js:115-138`; `apps/api/src/semillas/010_base_erp.js:104`).
- AVI-FR-004. Quien instala o migra crea las reglas que falten: `instalar` y `migrate` llaman a `crearReglasDeFabrica`; `migrate` deja auditoría `reglas_aviso_creadas` (`apps/api/src/instalar.js:109`; `apps/api/src/migrate.js:36-48`).
- AVI-FR-005. `GET /api/v1/configuracion/avisos/reglas` exige `configuracion.leer`; `POST .../reglas/:kind` exige `configuracion.gestionar` y responde 404 si el tipo no existe, 409 `REVISION_CAMBIO` con revisión vieja, 422 `DATOS_INVALIDOS` si la audiencia es `configuracion.usuarios` y 422 `PERMISO_INEXISTENTE` si el permiso no existe; sin cambios no escribe; con cambios audita `regla_aviso_actualizada` (`apps/api/src/modulos/configuracion.js:630-660`).
- AVI-FR-006. Un aviso por permiso tiene alcance laboratorio: lo ve quien tiene ese permiso con alcance laboratorio (`apps/api/src/modulos/avisos.js:39-58`).

### 4.2 Avisos: emisión y destinatarios

- AVI-FR-010. `notify()` acepta una persona destinataria (`apps/api/migrations/065_cuatro_ojos_nomina.sql`: columna `audience_user_id` y CHECK `notifications_audiencia`) y hasta dos personas excluidas; con más de dos lanza Error (`apps/api/src/comun.js:202-204`; `apps/api/migrations/066_rechazo_y_aviso_cancelacion_nomina.sql`, `apps/api/migrations/068_avisos_dos_personas_fuera.sql`).
- AVI-FR-011. Si el ajuste `notificaciones.canales` tiene `panel` en falso, `notify()` no registra nada; si la regla del tipo tiene panel en falso, devuelve null (`apps/api/src/comun.js:206-209`).
- AVI-FR-012. Un aviso dirigido solo lo ve su destinatario; los demás ven los de sus permisos (`apps/api/src/modulos/avisos.js:39-58`).
- AVI-FR-013. Quien no tiene permisos del laboratorio ni acceso a avisos de chat recibe 403 `NO_AUTORIZADO` (`apps/api/src/modulos/avisos.js:42,65`).
- AVI-FR-014. Los avisos de Captura traen contexto de clínica y guardas de cambio, cancelación y solicitudes; los emiten los comandos de cambio, la cancelación y las solicitudes (`apps/api/src/dominio/captura-avisos-cambio.js`; `apps/api/src/dominio/captura-cancelacion-avisos.js`; `apps/api/src/dominio/captura-solicitudes-avisos.js`; `apps/api/migrations/138_captura_solicitudes_avisos.sql`, `143`, `148`, `166`, `168`, `184`).
- AVI-FR-015. Un disparador de base crea el aviso `destajo.cuarentena` al materializar un destajo (`apps/api/migrations/025_destajo.sql`, `apps/api/migrations/180_captura_destajo_urgencia_trabajo.sql`, `apps/api/migrations/227_prioridad_normal_alta.sql`).

### 4.3 Avisos: bandeja y lectura

- AVI-FR-020. `GET /api/v1/avisos` lista con cursor por (fecha, id): `limit` de 1 a 100 (30 por omisión), filtro `tipo` que es el módulo (enum de 11 valores), filtro «solo no leídos» y totales `counts {total, no_leidos, criticos}`; cada fila trae `read` y `dirigido` (`apps/api/src/modulos/avisos.js:32,39-58`).
- AVI-FR-021. `POST /api/v1/avisos/lectura` acepta hasta 200 ids o `todos`, y `leido` verdadero o falso; `changed` cuenta avisos distintos (`apps/api/src/modulos/avisos.js:60-91`).
- AVI-FR-022. La lectura es por usuario (`notification_reads`); un aviso resuelto se marca leído para todos con `marcarLeidoParaTodos` y la marca de «no leído» se guarda aparte (`apps/api/migrations/019_base_modulos.sql`; `apps/api/migrations/071_avisos_resueltos.sql`; `apps/api/src/comun.js:224-239`; `apps/api/src/modulos/avisos.js:26-29`).
- AVI-FR-023. La bandeja excluye los tipos retirados `captura.pedido_por_aprobar` y `captura.pedido_rechazado_clinica` con una condición SQL propia (`apps/api/src/modulos/avisos.js:21`).
- AVI-FR-024. La campana muestra los filtros y la pestaña «Para ti» en el navegador, una insignia con tope 99+ y un sondeo cada 60 s (`apps/web/src/components/layout/NotificationsPanel.jsx`; `apps/web/src/components/layout/TopBar.jsx:123-124`).

### 4.4 Avisos: canales

- AVI-FR-030. El ajuste `notificaciones.canales` guarda tres casillas (panel, correo, push); no existe emisor de correo ni de push. El valor de fábrica de la instalación no existe: el `{panel:true, correo:false, push:false}` viene de la semilla de desarrollo (`apps/api/src/ajustes/base.js:107-109`; `apps/api/src/semillas/010_base_erp.js:153`; decisión PLA-04, `../docs/DECISIONES-RESPUESTAS-LABORATORIO-20261030.md:30`).
- AVI-FR-031. Las pantallas de Configuración muestran los canales, las reglas y el planificador (`apps/web/src/components/configuracion/estructura.js:939-958,1035,1122`).

### 4.5 Planificador de tareas

- AVI-FR-040. El planificador corre solo si el proceso lo pide (`server.js` pasa `planificador: true`); está apagado de fábrica, sin frecuencia de fábrica y con un interruptor por tarea (`apps/api/src/app.js:93-98,129`; `apps/api/src/server.js:12`).
- AVI-FR-041. Estados derivados: `apagado`, `sin_frecuencia`, `sin_tareas`, `sin_usuario_sistema`, `encendido`; solo `encendido` corre y un estado que no es encendido no registra nada (`apps/api/src/planificador.js:85`).
- AVI-FR-042. El ciclo se evalúa cada 60 000 ms; cada ventana corre una sola vez (`ya_corrio`), con bloqueo consultivo (`ocupado`), un savepoint por tarea y estados de corrida `completa`, `con_omisiones` o `con_errores` en `scheduler_runs` (`apps/api/src/planificador.js:80,92,96-116,128,134-150`; `apps/api/migrations/076_planificador.sql`).
- AVI-FR-043. El ajuste es versionado (`scheduler_settings_versions`); guardar exige `tareas`, responde 409 `REVISION_CAMBIO` con revisión vieja y 422 si una tarea no existe; audita `planificador_guardado` (`apps/api/src/planificador.js:177-204`).
- AVI-FR-044. Las tareas corren bajo la cuenta «Sistema (planificador)» (`apps/api/migrations/078_usuario_sistema_tareas_excedente_cxp.sql`).
- AVI-FR-045. Hay 5 tareas: `inteligencia.pronostico` (`apps/api/src/modulos/inteligencia.js:615-639`, no crea avisos), `logistica.alertas` (`apps/api/src/modulos/logistica.js:35-36`; `apps/api/src/modulos/logistica/comandos-caja.js:178-197`), `ordenes.sin_avance` (`apps/api/src/modulos/tablero-ordenes.js:887-905`), `equipos.alertas` (`apps/api/src/modulos/equipos.js:1024-1033`) y `finanzas.vencidos` (`apps/api/src/modulos/finanzas.js:552-573`). Cada una usa la misma función que su comando manual.
- AVI-FR-046. Una revisión guardada antes de la 078 no tiene interruptores: solo corren `equipos.alertas`, `finanzas.vencidos` y `logistica.alertas` (`apps/api/src/planificador.js:83,172`).
- AVI-FR-047. Leer el planificador exige `configuracion.leer`; guardarlo, `configuracion.gestionar` con alcance laboratorio: `requireAny` exige `labScope` y la lectura calcula `puede_gestionar` solo con alcance laboratorio (`apps/api/src/planificador.js:30-31,174,177-179`; `apps/api/src/comun.js:30`).

### 4.6 Archivos: entidades y permisos

- ARC-FR-001. Cada módulo registra las entidades con `leer`, `subir`, `retirar` y una función `existe`; una definición incompleta o una entidad duplicada de otro módulo detiene el arranque (`apps/api/src/dominio/archivos.js:6-14`).
- ARC-FR-002. Entidades registradas (18): `cliente` y `dentista` (`apps/api/src/modulos/dentistas.js:79,81`); `unidad` (`apps/api/src/modulos/calidad.js:93`); `envio` y `recoleccion` (`apps/api/src/modulos/logistica.js:18,26`); `participacion_destajo` (`apps/api/src/modulos/destajo.js:175`); `orden` (`apps/api/src/modulos/tablero-ordenes.js:253`); `equipo` y `equipo_ot` (`apps/api/src/modulos/equipos.js:114,117`); `pago` (`apps/api/src/modulos/finanzas.js:157`); `merma`, `conteo`, `recall`, `orden_compra`, `articulo` y `recepcion` (`apps/api/src/modulos/inventarios.js:20-37`); `factura_proveedor` y `pago_proveedor` (`apps/api/src/modulos/finanzas-cxp.js:166-169`).
- ARC-FR-003. Además, los adjuntos del exportador de Captura se guardan con `entity='configuracion'` (`apps/api/src/dominio/captura-exocad.js:24-25`).
- ARC-FR-004. Listar archivos de una entidad que no es `orden` exige alguno de sus permisos `leer`; la orden se autoriza con el contexto de Captura (`apps/api/src/modulos/archivos.js:185-219`; `apps/api/src/dominio/captura-archivos.js:12-71`).
- ARC-FR-005. Subir exige orden no cerrada ni descartada (409 `ORDEN_CERRADA`, `BORRADOR_DESCARTADO`); tras aceptar el pedido, el portal solo sube con solicitud de cambio abierta (409 `PEDIDO_ACEPTADO`) (`apps/api/src/dominio/captura-archivos.js:31-45`). Retirar o restaurar en una orden cerrada da 409, y la clínica no puede retirar tras la aceptación (`apps/api/src/dominio/captura-adjuntos.js:16-21`; `shared/captura-adjuntos.mjs:21,25`).
- ARC-FR-006. La pantalla de la orden ofrece solo las clases interna y comercial; la comercial se oculta sin economía (`apps/web/src/components/produccion/orden/Archivos.jsx:28,71`). La clase compartida la reclasifica el laboratorio (`apps/api/src/modulos/archivos.js:87`; `apps/api/src/dominio/captura-adjuntos.js:28`).

### 4.7 Archivos: subida y validación

- ARC-FR-010. `POST /api/v1/archivos` recibe los metadatos en la consulta y el binario en el cuerpo como `application/octet-stream`, con `bodyLimit` y verificación previa en `onRequest` (`apps/api/src/modulos/archivos.js:22-31,76-84`).
- ARC-FR-011. El nombre no puede tener `/` ni `\` ni empezar con punto y tiene tope de longitud (`apps/api/src/modulos/archivos.js:24-26`).
- ARC-FR-012. Un cuerpo vacío responde 400 (`apps/api/src/modulos/archivos.js:91`).
- ARC-FR-013. Extensiones aceptadas con firma de contenido: png, jpg, jpeg, webp, pdf, stl, ply, dcm; extensión desconocida responde 415 y firma que no coincide 422 (`apps/api/src/dominio/archivos.js:22-31`; `apps/api/src/modulos/archivos.js:115-120`).
- ARC-FR-014. Tope técnico de 70 MiB: lo comparten el cuerpo de la subida, el esquema de `archivos.politica`, las restricciones de base y los proveedores externos; superar el límite en MiB de la extensión (techo 70 MiB) responde 413; alcanzar el máximo de archivos por entidad, 409 `LIMITE_ARCHIVOS`; sin límite configurado para la extensión, 409 `CONFIGURACION_PENDIENTE` (`apps/api/src/modulos/archivos.js:21,115-128`; `apps/api/src/dominio/almacenamiento-archivos.js:9`; `apps/api/migrations/214_archivos_70mib.sql`).
- ARC-FR-015. `archivos.politica` fija límites por extensión (1 a 70 MiB) y máximo de archivos por entidad (1 a 200) (`apps/api/src/ajustes/base.js:102-106`).
- ARC-FR-016. Las fotos de Captura de una orden se procesan antes de guardarse; el sha256 guardado es el del contenido ya preparado (`apps/api/src/modulos/archivos.js:14,104-111,123`; `apps/api/src/dominio/procesarFotoCaptura.js`).
- ARC-FR-017. Cada subida guarda sha256 y tamaño y devuelve un recibo (`operation_id`, `attachment_id`, `file_name`, `byte_size`, `sha256`) (`apps/api/src/modulos/archivos.js:33`).
- ARC-FR-018. Al subir a una orden, el «trabajo» se liga en `order_attachment_works` y la «solicitud de cambio» en `order_change_request_attachments`, en la misma transacción; un trabajo ajeno da 422 `TRABAJO_AJENO` y ambos parámetros en entidades que no son orden dan 400 (`apps/api/src/modulos/archivos.js:83,87-88,174-176`; `apps/api/src/dominio/captura-archivos.js:35-39`).
- ARC-FR-019. El alta directa de Captura abre una preparación que vence a las 24 horas y guarda en ella los archivos preparados hasta que la orden se crea; el contenido vencido se limpia (`apps/api/src/modulos/captura-alta-directa.js:110-113`; `apps/api/migrations/174_captura_alta_directa.sql:6,21,32`). La migración 217 solo liga adjuntos y enviados a trabajos.

### 4.8 Archivos: clases de visibilidad

- ARC-FR-020. La visibilidad es `comercial`, `interna` o `compartida`; `compartida` solo vale para órdenes (`apps/api/src/modulos/archivos.js:27,87`; `apps/api/migrations/229_archivos_sin_clase_operacional.sql`).
- ARC-FR-021. La clase `operacional` desapareció: la migración 229 pasó sus filas a `interna`; el historial de cambios conserva el valor previo (`apps/api/migrations/229_archivos_sin_clase_operacional.sql:1-7`).
- ARC-FR-022. Quien no ve importes no ve los archivos comerciales de una orden (`apps/api/src/modulos/archivos.js:33-34`; `apps/api/src/order-access.js`).
- ARC-FR-023. Los cambios de visibilidad de un adjunto de Captura quedan en `attachment_visibility_changes` (solo agregar) (`apps/api/migrations/113_captura_adjuntos.sql`).
- ARC-FR-024. En una orden, retirar, restaurar y reclasificar agregan filas versionadas (`attachment_withdrawals`, `attachment_visibility_changes`) y un evento de la orden; el retiro es historial de `retiro` y `restauracion`, por eso es reversible. Solo el laboratorio reclasifica (`apps/api/src/dominio/captura-adjuntos.js:16,24-38`).

### 4.9 Archivos: almacenamiento

- ARC-FR-030. `ERP_ARCHIVOS_PROVEEDOR` admite `bytea`, `s3` o `disco`; en producción es obligatoria y no hay valor por omisión (`apps/api/src/dominio/almacenamiento-archivos.js:16-20`).
- ARC-FR-031. Con `s3` se exigen destino, bucket, región y cifrado; con `disco`, carpeta absoluta sin `..` y destino lógico; no se configuran los dos a la vez (`apps/api/src/dominio/almacenamiento-archivos.js:21-42`).
- ARC-FR-032. El contenido externo se localiza en `attachment_objects` (inmutable); el contenido en base va en `attachment_contents` (`apps/api/migrations/098_archivos_objetos.sql`; `apps/api/migrations/019_base_modulos.sql`; `apps/api/src/modulos/archivos.js:132-182`).
- ARC-FR-033. Cambiar de proveedor afecta solo las subidas nuevas; lo ya guardado se lee de donde está: la descarga decide por el registro de `attachment_objects` (`../docs/ERP-ARCHIVOS-ALMACENAMIENTO.md:27,47`; `apps/api/src/modulos/archivos.js:252-262`).

### 4.10 Archivos: descarga y retiro

- ARC-FR-040. `GET /api/v1/archivos/:id/contenido` y `POST /api/v1/archivos/:id/descarga` (con CSRF) vuelven a autorizar y no entregan URL del almacenamiento. Si el archivo no existe o no se puede ver, responde 404 para no revelar su existencia (`apps/api/src/modulos/archivos.js:230,232,235,238-239`); sin el permiso general responde 403 (`:227-228`).
- ARC-FR-041. La bitácora `order_output_log` se escribe al descargar un archivo de orden (POST de descarga, o GET sin `ver=1`, o con `ver=1` y tipo no visible); solo el GET con `ver=1` de PNG, JPEG, WebP o PDF no la escribe (`apps/api/src/modulos/archivos.js:221-222,277-289`).
- ARC-FR-042. Si el contenido no coincide con el sha256 guardado, la descarga responde 503; un archivo retirado responde 410 (`apps/api/src/modulos/archivos.js:226-299`).
- ARC-FR-043. La respuesta lleva `X-Content-SHA256`, `Content-Disposition` con `filename*` y CSP `default-src 'none'; sandbox; frame-ancestors 'none'`; solo PNG, JPEG, WebP y PDF se muestran en línea y lo demás sale como `application/octet-stream` (`apps/api/src/modulos/archivos.js:37,277,291-294`).
- ARC-FR-044. `POST /api/v1/archivos/:id/retiro` marca el archivo retirado con motivo; no hay borrado y los listados lo excluyen salvo `incluir_retirados=1`. Fuera de las órdenes el retiro es simple; en una orden es un evento reversible (`apps/api/src/modulos/archivos.js:185-219,305-328`).
- ARC-FR-045. La subida registra el evento `archivo_subido` en la orden vía `alCambiar` (`apps/api/src/modulos/archivos.js:179`; `apps/api/src/modulos/tablero-ordenes.js:260-264`); el retiro registra su evento en `apps/api/src/dominio/captura-adjuntos.js:34-37`, en la misma transacción. Una orden cerrada da 409 (`apps/api/src/dominio/captura-archivos.js:33`) y la transacción se revierte.

## 5. Entidades

- `notification_rules`: regla por tipo (panel, correo, audience_permission, revisión) (`apps/api/migrations/019_base_modulos.sql:147`).
- `notifications`: aviso con tipo, severidad, módulo, título, cuerpo, entidad, permiso destinatario o persona (`apps/api/migrations/019_base_modulos.sql:163`; `apps/api/migrations/065_cuatro_ojos_nomina.sql`, `066`, `068`).
- `notification_reads`: lectura por usuario (`apps/api/migrations/019_base_modulos.sql:176`).
- `notification_resolutions` y `notification_unread_marks`: resolución para todos y marcas de no leído (`apps/api/migrations/071_avisos_resueltos.sql`).
- `scheduler_settings_versions` y `scheduler_runs`: ajuste versionado y bitácora (`apps/api/migrations/076_planificador.sql`).
- `attachments`: metadatos, visibilidad, retiro (`apps/api/migrations/019_base_modulos.sql:188`).
- `attachment_contents`: contenido bytea (`apps/api/migrations/019_base_modulos.sql:216`).
- `attachment_objects`: localizador externo, inmutable (`apps/api/migrations/098_archivos_objetos.sql`).
- `attachment_visibility_changes`: cambios de visibilidad (`apps/api/migrations/113_captura_adjuntos.sql`).
- Solicitud de cambio de adjunto y archivos preparados del alta directa (`apps/api/migrations/178_captura_archivos_solicitud_cambio.sql`, `apps/api/migrations/174_captura_alta_directa.sql:21,32`).
- `order_output_log`: bitácora de salidas de una orden (`apps/api/migrations/128_captura_impresiones.sql:3`; `apps/api/src/modulos/archivos.js:277-289`).

## 6. Permisos

- Avisos: sin permiso propio para leer; basta tener permisos del laboratorio o acceso a avisos de chat (`apps/api/src/modulos/avisos.js:42,65`).
- Reglas de avisos y canales: `configuracion.leer` y `configuracion.gestionar` (`apps/api/src/modulos/configuracion.js:630-660`).
- Planificador: `configuracion.leer` y `configuracion.gestionar`; privilegios en `apps/api/src/privilegios/076_planificador.js` y `071_avisos_resueltos.js`.
- Archivos: el permiso lo define cada entidad (ARC-FR-002); la ruta usa `permissions: null` y autoriza dentro del comando (`apps/api/src/modulos/archivos.js:305-328`).
- Privacidad: `seguridad.privacidad` se escribe con `configuracion.usuarios` (`apps/api/src/ajustes/base.js:110-111`).

## 7. Criterios de éxito

- CE-1. Todo `notify()` usa un tipo del catálogo y cada tipo tiene regla de fábrica.
- CE-2. Una regla existente nunca se modifica al reinstalar o arrancar.
- CE-3. Con el planificador apagado, ninguna tarea corre; con una ventana ya ejecutada, no corre otra.
- CE-4. Un aviso dirigido solo lo ve su destinatario.
- CE-5. Ningún archivo supera 70 MiB ni se acepta con firma que no coincida con su extensión.
- CE-6. La descarga no entrega URL del almacenamiento y falla con 503 si el sha256 no coincide.
- CE-7. Un archivo retirado sigue existiendo y solo aparece con `incluir_retirados=1`.
- CE-8. En producción, sin `ERP_ARCHIVOS_PROVEEDOR` la API no arranca.

## 8. Límite con otros módulos

- Cada módulo emite sus avisos y registra sus entidades de archivo; este módulo no decide cuándo se avisa, solo cómo se entrega y se guarda.
- Captura de orden: los permisos de archivos de una orden salen de `apps/api/src/dominio/captura-archivos.js` y `captura-adjuntos.js`; el detalle vive en la spec de Captura.
- Configuración: las reglas, los canales, la política de archivos y el planificador se editan ahí; ver `specs/16-configuracion/` (otra sesión la escribe; no se tocó).
- Logística y Destajo: sus entidades usan el mismo registro; la regla de material con el dentista (HR-1) vive en Logística.
- Pantallas con archivos propios: Inventarios (evidencias), Pagos, Compras y CxP (`factura_proveedor`), Equipos, Dentistas (listado propio `/dentistas/archivos`) e Inspección. Las pantallas de Logística («Alertas») y de órdenes sin avance dicen todavía «no hay planificador automático», texto que ya no coincide con el código.

## 9. Diferencias con decisiones

Las decisiones del laboratorio y de David mandan sobre el código.

| Decisión | Código o documento | Diferencia |
|---|---|---|
| PLA-04, solo en pantalla (`../docs/DECISIONES-RESPUESTAS-LABORATORIO-20261030.md:30,62`) | `apps/api/src/ajustes/base.js:107-109` | PLA-04 figura «Hecha» (`:30,62`); la casilla sigue activable con aviso y solo guarda preferencia. Si debe ocultarse, es la duda D-1, no un incumplimiento. |
| PLA-08, conservar todo (`../docs/DECISIONES-RESPUESTAS-LABORATORIO-20261030.md:34`) | `apps/api/src/ajustes/base.js:110-111` | `seguridad.privacidad` guarda `retencion_anios` y `anonimizar_pacientes`; ninguna función los aplica. Sigue «por construir» en `../docs/PREGUNTAS-LABORATORIO.md:336`. |
| Sin clase operacional (David, 2026-11-19; `apps/api/migrations/229_archivos_sin_clase_operacional.sql:1`) | `docs/ERP-DECISIONES-PENDIENTES.md:406,607` | Ese documento sigue diciendo «operacional, comercial e interna». |
| STRIDE: descarga en línea solo de cuatro tipos (David, 2026-11-26) | `docs/ERP-AMENAZAS-STRIDE.md:44-45` | El documento cita las líneas 246 y 295 de `archivos.js`; hoy el comportamiento está en `apps/api/src/modulos/archivos.js:37,277,291-294`. |
| PLA-01, 70 MiB (`../docs/DECISIONES-RESPUESTAS-LABORATORIO-20261030.md:27,59`) | `../docs/specs/PLAN-CONSTRUCCION-CAPTURA-ORDEN.md:145` | La SPEC de captura conserva «60 MiB» como historia; el código está en 70 MiB. PLA-01 figura «hecho» en `../docs/PREGUNTAS-LABORATORIO.md:329`. |
| ACC-02, el laboratorio no sube nada a la nube; comprobantes por WhatsApp (`origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:81`; fuente aún no en dev) | Entidades `pago_proveedor` y `factura_proveedor` aceptan PDF e imagen (`apps/api/src/modulos/finanzas-cxp.js:166-169`) | Hoy no hay flujo que los use: el comprobante llega por WhatsApp. No hay carga histórica que diseñar; D-5 queda respondida en esa decisión. |
| ARR-09, aviso de privacidad sin dónde publicarse y faltan domicilio y contacto (`origin/docs/entregas-laboratorio-1127:production-board-v2/docs/ERP-CARGA-LABORATORIO.md:49`; fuente aún no en dev) | `apps/api/src/ajustes/base.js:110-111` | No hay campo para domicilio ni contacto del aviso; solo existe el ajuste de retención. |
| ACC-01: producción no entra al sistema hoy (`origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:80`; fuente aún no en dev); C-7 espera decisión de David (`origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:128`) | Avisos de producción por permiso (`apps/api/src/avisos-catalogo.js:21-112`) | Los avisos de producción y de sin avance se dirigen a puestos que hoy no usan el sistema. Espera la decisión C-7. |
| INV-12(d): aviso tras 1 día hábil, solo días hábiles (`../docs/PREGUNTAS-LABORATORIO.md:235`) | `apps/api/src/avisos-catalogo.js:21-112` | Por construir; la misma fila dice que no quieren aviso de caducidad (INV-12(a)). |
| INV-37, el aviso de recall a las clínicas es manual (`../docs/PREGUNTAS-LABORATORIO.md:227`) | `apps/api/src/modulos/inventarios.js:20-37` | Coincide: el recall solo registra evidencias; no hay aviso a la clínica. |
| PRO-40, sin plazo de aviso para trabajos detenidos (`../docs/PREGUNTAS-LABORATORIO.md:145`) | `apps/api/src/modulos/tablero-ordenes.js:887-905` | Pregunta abierta; solo existe `ordenes.sin_avance`. |
| BAR-11, botón de dudas con texto libre del dentista; la decisión no dice si es aviso (`origin/dev:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127.md:17-36`; fuente aún no en dev) | `apps/api/src/avisos-catalogo.js:21-112` | Por construir; el catálogo no tiene tipo de aviso para ello. |
| ESC-G1, el escáner se prueba al final (`../docs/PREGUNTAS-LABORATORIO.md:312`) | Entidades de archivo (`apps/api/src/modulos/archivos.js`) | Sin efecto sobre archivos; solo ordena la prueba. |

Respecto de dev, la única respuesta del 27 de noviembre que cambia algo en este módulo es BAR-11; las demás citadas aquí solo confirman lo pendiente. Los archivos que el laboratorio adjuntó (PDF, Excel de ASPEL, fotos) no se versionan (`origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:16-19`; fuente aún no en dev).

## 10. Dudas

- D-1. Correo y push: hay casilla y regla de correo por tipo, pero ningún emisor. No está claro si la casilla debe ocultarse o quedarse como configuración futura (PLA-04 dice «solo en pantalla»).
- D-2. Antivirus: no hay análisis de contenido más allá de la firma por extensión; ninguna decisión lo pide.
- D-3. Retención: `retencion_anios` existe y no se aplica; PLA-08 dice conservar todo. No está claro si el ajuste debe desaparecer.
- D-4. «Railway más S3 por ahora» no tiene cita en `docs/DECISIONES-*` del repositorio; el código admite bytea, S3 y disco y no dice cuál usa el piloto.
- D-5. Carga de archivos históricos: ACC-02 responde que no suben nada a la nube y no hay carga histórica que diseñar. Falta confirmar si algún archivo del laboratorio (por ejemplo los de ASPEL) debe ligarse a clientes.
- D-6. La numeración de migraciones salta de 229 a 231 en `origin/dev` (no hay 230); no es de archivos ni de avisos.
- D-7. ACC-01 y C-7: si producción no entra al sistema, no está claro a quién se dirigen los avisos de producción (`ordenes.sin_avance`, alertas de estación).
- D-8. Las pantallas de Logística y de órdenes sin avance dicen que no hay planificador automático; el código lo tiene (apagado de fábrica). Falta decidir el texto.

## 11. Preguntas propuestas

No se escribieron en `docs/PREGUNTAS-LABORATORIO.md`; las decide quien coordina.

1. Correo y push (PLA-04): ¿se oculta la casilla mientras no exista emisor, o se deja con el aviso actual?
2. Retención (PLA-08): ¿se elimina `retencion_anios` del ajuste o se deja como dato sin efecto? ¿Dónde se publica el aviso de privacidad y con qué domicilio y contacto (ARR-09)?
3. Archivos: ¿el laboratorio exige revisar virus en lo que sube el dentista o basta la firma de contenido?
4. Piloto: ¿el almacenamiento del piloto es S3, disco del servidor o la base?
5. Avisos de producción (ACC-01): ¿a qué puesto llegan, si producción no entra al sistema?
6. Planificador: ¿se enciende en el piloto, con qué frecuencia y con qué tareas?

## 12. Límites de lectura

Todo lo que existe en `origin/dev` (b52b470) sobre avisos, archivos, planificador, almacenamiento, migraciones, semillas, pantallas web y pruebas se leyó completo; las fuentes del 2026-11-27 aún sin fusionar se leyeron en `origin/docs/entregas-laboratorio-1127` (el PR #253 ya está en dev). No existe en dev: un documento de módulo con los 76 tipos de aviso, un documento uml propio de avisos o archivos (solo `production-board-v2/docs/uml/00-plataforma.md` los nombra), un emisor de correo o de push, una función que aplique `retencion_anios` o `anonimizar_pacientes`, un antivirus, un campo de domicilio o contacto del aviso de privacidad y la migración 230. No se ejecutó nada: la prueba que exige el catálogo no se corrió.
