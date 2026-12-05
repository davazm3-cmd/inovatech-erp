---
status: migrated
fecha: 2026-11-27
estado_lectura: "Completada 2026-11-27: lectura completa y contraste con 11-27"
fuente: commit b52b470 (rama dev), ingeniería inversa de production-board-v2
modulo: 12-logistica (Logística: recolecciones, envíos, bultos, almacén de salida, rutas de reparto, entrega con acuse, material del dentista, cadena de custodia y caja de efectivo)
---

# Spec migrada: Logística

Completada 2026-11-27: lectura completa y contraste con 11-27.

Describe lo que el código hace hoy; no agrega reglas. Cada requisito cita su evidencia. Rutas relativas a `production-board-v2/`: `API` = `apps/api/src`, `WEB` = `apps/web/src/components`, `MIG` = `apps/api/migrations`, `SHARED` = `apps/web/src/shared`. Las citas `ruta:línea` se verificaron contra `origin/dev` (b52b470) con un script que lee cada línea citada. Las citas con la marca «fuente aún no en dev» apuntan a ramas sin fusionar y se escriben `origin/<rama>:<ruta>:<línea>`. Lo que el código no resuelve queda en «Dudas» y en «Preguntas propuestas». Prefijo de requisitos: LOG-FR-NNN. Los ids LOG-xx de `docs/PREGUNTAS-LABORATORIO.md` §6 son ids de cuestionario, distintos de los LOG-01 a LOG-17 de `ERP-DECISIONES-PENDIENTES.md`.

## 1. Resumen

Logística lleva el trabajo terminado del laboratorio hasta el consultorio con ruta propia y mensajeros propios (HR-3), y registra la cadena de custodia y el efectivo que el mensajero cobra. Flujo: recolección (casos que el mensajero recoge) → unidades de producción en estado `lista` → envío de un solo cliente → bultos con receta y sello → celda del almacén de salida → ruta de reparto con mensajero → carga → entrega con acuse (o devolución) → conciliación del efectivo con Finanzas. Si la orden trae material del dentista (`order_sent_items`), Logística registra por pieza «se regresa» o «va en el trabajo» antes de cargar y de entregar (HR-1). El laboratorio no custodia material de clientes salvo lo registrado en `order_sent_items`.

Tamaño: el servidor son 5 archivos en `API/modulos/logistica/` más el ensamblador `API/modulos/logistica.js` (37 líneas), 18 lecturas y 39 comandos; la web vive en `WEB/logistica/` (11 pestañas, `LogisticaPage.jsx:24-36`) más `WEB/inteligencia/LogisticaActivos.jsx` y `WEB/layout/summaries/LogisticaSummary.jsx`.

Fuera de este módulo: `API/modulos/rutas.js` y `API/dominio/rutas.js` son las rutas de PRODUCCIÓN (pasos del trabajo), no las de reparto; la ruta automática PRO-57 (`API/dominio/ruta-automatica.js:1`) elige la ruta de producción por metal y prueba. `WEB/captura/AcuseEnvioCaptura.jsx` no es el acuse de entrega de Logística: muestra el resultado del envío de un pedido de Captura a portales de clínica; el acuse real está en `WEB/logistica/Recepcion.jsx` («Salida · acuse final»).

## 2. Actores

- Operador de logística: permiso `logistica.operar` (`API/modulos/logistica/base.js:13`).
- Configuración de celdas y ajustes: `logistica.configurar` (`base.js:15`; ajustes en `API/ajustes/logistica.js`).
- Caja: `logistica.caja` registra y entrega el efectivo (`base.js:14`); `finanzas.cobranza` confirma recepción, concilia y reabre (`base.js:19`). La lectura de Caja admite `logistica.caja` o `finanzas.leer` (`base.js:17`).
- Mensajero: persona de personal con `'mensajero'` en `staff_members.operational_roles` (`base.js:35`). El código le da una vista propia (`API/modulos/logistica/lecturas.js:431`, permiso `logistica.leer`); sus acciones en la web (cargar, entregar, devolver, incidencia) exigen `logistica.operar` y sin él solo queda «Navegar» (`WEB/logistica/Mensajero.jsx:188-189`). El cobro en la parada solo aparece con permiso de caja (`Mensajero.jsx:313-322`). No hay rol de mensajero en `API/roles-propuestos.js` (ver Dudas).
- Lector: `logistica.leer` (`base.js:12`). Lo reciben Coordinación de producción (`API/roles-propuestos.js:12-14`), Finanzas (`:26-28`) y Atención a clientes (`:38`). Logística tiene los cuatro propios (`:25`). Administración (`:11`) y Dirección (`:37`) usan `permisos: null`.
- Planificador: tarea `logistica.alertas` registrada en `API/modulos/logistica.js:35` bajo la cuenta del sistema; la lista de tareas previas a la 078 la nombra en `API/planificador.js:53`.

## 3. Escenarios

- E1. El mensajero recoge casos del consultorio: se programa la recolección, sale, se marca recolectada con casos, se recibe con diferencia explicada y se vincula a órdenes existentes (nunca crea órdenes). Prueba: `test-erp/logistica.test.js` («recolecciones»).
- E2. Una orden con tres UP listas se consolida en un envío, se empaca en dos bultos, se sellan, se ubican en celdas, se asignan a una ruta, se publica la ruta, se carga, se entrega con evidencia y el acuse cierra balanceado. Pruebas: «salida completa» (`production-board-v2/apps/api/test-erp/logistica.test.js`, con una UP y un bulto) y «despacho…» (envío de dos bultos, `:337-398`); no hay prueba con tres UP en dos bultos.
- E3. Entrega con material del dentista: sin registrar «regresa»/«va en el trabajo» de cada pieza, cargar y entregar responden 409 `MATERIAL_REGRESO_PENDIENTE`; la entrega directa desde el tablero responde 409 `MATERIAL_DEL_DENTISTA_REQUIERE_ENVIO`. Pruebas: `logistica-material-regreso.test.js`, `logistica-material-correccion.test.js`.
- E4. El mensajero no puede entregar: registra incidencia, devuelve el envío; los bultos regresan a `sellado` y el envío queda en `resguardo` sin ruta (causa, intentos y desde cuándo; DV-1201-07). Prueba: «incidencia y devolución desde ruta».
- E5. El mensajero cobra en efectivo al entregar: el cobro queda en custodia, se entrega a Finanzas, Finanzas confirma el conteo (otra persona), explica diferencias y concilia contra un pago en efectivo. Prueba: «caja».
- E6. Se evalúa la alerta de bulto sin ubicar, sin acuse, efectivo sin entregar, entrega atrasada y recolección sin vincular; un aviso por día y entidad. Se dispara con «Evaluar y avisar» o con la tarea del planificador. Prueba: «alertas» (`logistica.test.js:552-574`, solo el caso de bulto sin ubicar; el aviso `logistica.bulto_sin_custodio` se emite una vez por día y entidad).

## 4. Requisitos

### 4.1 Recolecciones
- LOG-FR-001. Se programa una recolección con cliente activo y fecha no pasada (`API/modulos/logistica/comandos-entrada.js:15-25`).
- LOG-FR-002. Solo una recolección `programada` se edita: otra responde 409 `RECOLECCION_NO_EDITABLE` (`comandos-entrada.js:46`).
- LOG-FR-003. Estados permitidos: programada → en_ruta, recibida o cancelada; en_ruta → recolectada o cancelada; recolectada → recibida (`comandos-entrada.js:69`); «recibida» también desde programada cuando la clínica la entrega en mostrador (`comandos-entrada.js:60-61`). Otra transición responde 409 `TRANSICION_INVALIDA`. Iniciar exige mensajero asignado; recolectar y recibir exigen número de casos; recibir con diferencia contra lo esperado y cancelar exigen motivo (`comandos-entrada.js:72-87`).
- LOG-FR-004. Al recibir o cancelar se escribe un evento en cada orden vinculada (`comandos-entrada.js:91-94`).
- LOG-FR-005. Vincular o desvincular órdenes: la orden no puede estar ya vinculada (409 `YA_VINCULADA`, `comandos-entrada.js:120`) y desvincular una no vinculada responde 404 (`comandos-entrada.js:126`); una recolección cancelada no admite vínculos (409 `RECOLECCION_CANCELADA`, `comandos-entrada.js:110`). La web ofrece solo las candidatas del mismo cliente (`WEB/logistica/Recepcion.jsx:59,87-89`) y exige motivo al desvincular. La exclusión de borradores y órdenes canceladas la cubre `captura-logistica-filtros.test.js:45` (CA-002); el filtro por cliente lo aplican `API/modulos/logistica/lecturas.js:523-536` y `comandos-entrada.js:119` (`CLIENTE_DISTINTO`). La API también impone el filtro: otro cliente da `CLIENTE_DISTINTO`, desvincular sin motivo da 400, y vincular un borrador o una orden cancelada da 422 `DATOS_INVALIDOS` sin revelar el id (`production-board-v2/apps/api/test-erp/captura-logistica-filtros.test.js:72-79` para borrador y cancelada; `CLIENTE_DISTINTO` en `logistica.test.js:450` y el 400 sin motivo en `:455`).

### 4.2 Envíos y bultos
- LOG-FR-010. Un envío agrupa UP en `lista` de un solo cliente; si `logistica.despacho.consolidar_por_ruta` es falso, solo de una orden (`API/ajustes/logistica.js:24-30`; creación en `API/modulos/logistica/comandos-salida.js:76`; la web copia la dirección del perfil del cliente, `WEB/logistica/Consolidador.jsx:338`). El Centro muestra la readiness de la UP como derivada, no marcada a mano, con 4 requisitos: liberación técnica, empaque sellado, ubicación en almacén de salida y ventana de entrega confirmada (`WEB/logistica/Centro.jsx:203-209`).
- LOG-FR-011. Agregar o quitar UP, editar datos y cancelar solo se permite con el envío en `abierta` o en `resguardo` (el que regresó sin entregar); otro estado responde 409 `ENVIO_NO_EDITABLE` o `ENVIO_NO_CANCELABLE`, y cancelar con bultos entregados también (`comandos-salida.js:114,141,184,186`). No existe comando para corregir un envío ya en ruta. Cancelar pide motivo en la web (`Consolidador.jsx:430`).
- LOG-FR-012. Un envío tiene bultos; cada bulto copia la receta de `logistica.empaque` al crearse y se identifica con código (receta en `comandos-salida.js:55-59`, comando de creación en `:211-225`; trigger `logistics_package_code`). Relación UP–bulto N:M mediante `logistics_shipment_units` con `removed_at` al retirar (`comandos-salida.js:18,51,246-258`; se mueven con `moverUnidadesBulto`).
- LOG-FR-013. Contenido y peso solo cambian con el bulto abierto (`comandos-salida.js:262-270`). Un bulto con partidas no se descarta (`comandos-salida.js:278-288`). La web limita el contenido a 300 caracteres y exige peso mayor que cero (`WEB/logistica/datosBulto.js:8,9,15-21`). Prueba de navegador: peso con máximo 99999.999 y 3 decimales, contenido de 300 caracteres sí y 301 no, y vaciar un campo lo guarda como `null` (`production-board-v2/tests/logistica-cierre-browser.mjs:212-238`). La API (no solo la web) rechaza con 400 un contenido de más de 300 caracteres o solo espacios y un peso en cero, con más de 3 decimales, más de 5 enteros o en formatos como `00.5`, `.5`, `0,5` o `1e3`; con el bulto sellado responde 409 `BULTO_SELLADO` y la base repite la regla con un trigger (`logistica.test.js:798-839`).
- LOG-FR-014. Sellar exige receta completa en pasos obligatorios, número de sello si la configuración lo exige, al menos una partida y todas las UP en `lista` (`comandos-salida.js:316-335`).
- LOG-FR-015. Reabrir un bulto sellado exige motivo y solo aplica si el envío no salió (`comandos-salida.js:343-351`).
- LOG-FR-016. Las UP de un envío vigente no se entregan desde el tablero: 409 `UNIDAD_EN_ENVIO_LOGISTICO` (`API/modulos/tablero-ordenes.js:1090`).
- LOG-FR-017. La web imprime una etiqueta del bulto de 100 x 60 mm con código de bulto, destino, envío, ruta, folio y fecha y ventana de entrega, con una banda del color del día de entrega y otra del color de la zona; sin color usa «Sin día de entrega» y «Sin zona». No lleva QR ni código de barras (`WEB/logistica/etiquetaBulto.js:23-49`). Los colores salen de una paleta de 9, lunes a viernes con color propio, sábado y domingo sin color, y 13 zonas de fábrica editables en Configuración › Zonas de entrega (`production-board-v2/shared/reparto-colores.mjs:6-46`).

### 4.3 Almacén de salida
- LOG-FR-020. Celdas con código y capacidad (1 a 50); bloquear exige motivo y que no tenga bultos (`comandos-salida.js:362-392`; permiso `logistica.configurar`). El código de celda se normaliza a mayúsculas (`production-board-v2/tests/logistica-acciones-browser.mjs:228-234`).
- LOG-FR-021. Ubicar un bulto sellado en una celda activa, no bloqueada y con espacio; el movimiento no afecta existencias de Inventarios (`comandos-salida.js:394-418`). Al cargar a ruta la celda se libera sola: la custodia registra `retirado_celda` antes de `cargado` (`production-board-v2/apps/api/test-erp/logistica.test.js:271`; aviso en `WEB/logistica/AlmacenSalida.jsx:35`).

### 4.4 Rutas de reparto
- LOG-FR-030. Una ruta de reparto tiene fecha no pasada, mensajero válido (`staff_members` activo con rol operativo mensajero), zona y sede opcionales, capacidad en bultos y ventana horaria completa (`comandos-salida.js:422-445`).
- LOG-FR-031. Asignar un envío exige: sin incidencias abiertas, UP liberadas, ninguna entregada por otro canal, todos los bultos sellados, ubicación previa si la configuración lo exige, ventana confirmada, misma fecha que la ruta y capacidad (bloquear o advertir según `exceder_capacidad`) (`comandos-salida.js:486-530`). La web resume lo que falta como «No listo: falta …» (`WEB/logistica/Despacho.jsx:158`). Orden de comprobación en `comandos-salida.js:486-530`: `ENVIO_NO_EDITABLE`, `SIN_CAMBIOS`, `RUTA_NO_EDITABLE` (ruta anterior), 422 `DATOS_INVALIDOS` por ruta inexistente, `RUTA_NO_EDITABLE` (ruta nueva), `ENVIO_CON_INCIDENCIA`, `UNIDAD_NO_LISTA`, `UNIDAD_YA_ENTREGADA`, `EMPAQUE_PENDIENTE`, `UBICACION_PENDIENTE` (si `exigir_ubicacion_antes_de_ruta`), `VENTANA_PENDIENTE`, 422 `FECHA_DISTINTA` y `CAPACIDAD_EXCEDIDA` (con `exceder_capacidad: bloquear`, si no solo advierte).
- LOG-FR-032. Ordenar paradas exige exactamente las paradas de la ruta (`comandos-salida.js:531-547`). La web ofrece flechas para el orden de las paradas (`production-board-v2/tests/logistica-cierre-browser.mjs:142-150`).
- LOG-FR-033. Publicar exige al menos una parada abierta; una ruta en curso no se cancela; cerrar exige que no queden paradas pendientes (`comandos-salida.js:549-600`). Antes de publicar la web pide la confirmación H-116 (`production-board-v2/tests/logistica-browser.mjs:123-130`).
- LOG-FR-034. Solo existe ruta propia: no hay comandos de paquetería ni de recogida por la clínica, y su ruta responde 404 (HR-3; prueba `logistica-manifiesto.test.js`). El manifiesto del día en JSON y CSV, filtrable por fecha y clínica, sigue vigente (`lecturas.js:335`; enlace `WEB/logistica/Despacho.jsx:129`). El CSV del manifiesto trae la columna «Método» con «Ruta propia» y ninguna de «Guía» ni «Paquetería» (`production-board-v2/tests/logistica-manifiesto-browser.mjs:160-166`).

### 4.5 Material del dentista (HR-1)
- LOG-FR-040. Para cada pieza vigente de `order_sent_items` de las órdenes del envío, con el envío abierto, se registra «regresa» o «va en el trabajo»; duplicar responde 409 `MATERIAL_YA_REGISTRADO` (`comandos-salida.js:603-636`; tabla `logistics_sent_item_outcomes`, migración 202, inmutable).
- LOG-FR-041. La corrección exige motivo de hasta 500 caracteres, envío abierto, pieza ya registrada en este envío y resultado distinto; queda como corrección numerada con quién, cuándo y por qué (`comandos-salida.js:638-675`; tabla de la migración 208; pantalla `Despacho.jsx:372-380`).
- LOG-FR-042. Con piezas sin resultado, cargar y entregar responden 409 `MATERIAL_REGRESO_PENDIENTE` (`base.js:201-204`; `comandos-salida.js:693,743`). La lectura marca `material_pendiente` (`base.js:213`) y la web bloquea cargar (`Mensajero.jsx:191-199`).
- LOG-FR-043. Sin piezas del dentista, el envío carga y entrega como siempre (prueba `logistica-material-regreso.test.js`, primer caso).
- LOG-FR-044. La entrega directa del tablero con piezas del dentista responde 409 `MATERIAL_DEL_DENTISTA_REQUIERE_ENVIO` (`tablero-ordenes.js:1095`).

### 4.6 Carga, entrega, devolución y acuse
- LOG-FR-050. Cargar exige envío abierto con ruta publicada, sin incidencias, UP liberadas, empaque sellado, ubicación si se exige y material registrado; crea la salida (`dispatch`) (`comandos-salida.js:677-720`).
- LOG-FR-051. Entregar exige envío en ruta, salida en curso, nombre de quien recibe, evidencia posterior a la carga y a la última marca del envío si `exigir_evidencia` (una foto no sirve para dos marcas, David, 2026-12-02, DV-1202-01; 409 `EVIDENCIA_REQUERIDA`, `comandos-salida.js:756-757`), entrega parcial solo si `permitir_entrega_parcial` (409 `ENTREGA_PARCIAL_NO_PERMITIDA`) y UP en `lista` (las ya `entregada` por otro canal se omiten y se informan en `skipped_units`, `comandos-salida.js:758-765`, `logistica.test.js:663`); entrega las UP con el dominio de Órdenes, cierra incidencias abiertas de la salida y deja el envío `entregada`, o `en_ruta` con la salida `parcial` si quedan bultos (`logistica.test.js:390-398,897-898`; `comandos-salida.js:721-811`; `API/dominio/flujo.js:302`). Con pruebas abiertas en los trabajos, el servidor pide un motivo (`AVISO_SIN_MOTIVO`) y la web lo captura de hasta 500 caracteres (`Mensajero.jsx:100,324-328`). La entrega parcial deja el acuse en `parcial` (`production-board-v2/tests/logistica-cierre-browser.mjs:352-378,399-420`); la semilla 065 la enciende con `permitir_entrega_parcial: true` en `logistica.entrega` (`API/semillas/065_logistica.js:30`).
- LOG-FR-052. Entregar puede registrar el cobro en efectivo; solo con `logistica.caja` (`authorize` en `comandos-salida.js:725-728`; cobro en `:795-801`).
- LOG-FR-053. Devolver («no entregado») exige envío en ruta y salida en curso, motivo y evidencia (la foto de la parada, subida después de la carga y de la última marca del envío, sea entrega parcial o devolución: una foto no sirve para dos marcas, David, 2026-12-02, DV-1202-01; sin ella 409 `EVIDENCIA_REQUERIDA`, en la API y en la pantalla; David, 2026-12-01, DV-1201-08); los bultos vuelven a `sellado`, el envío a `resguardo` sin ruta (suma un intento y guarda la causa y la fecha de entrada; migración 241) y cada bulto abre su pendiente de revisión en Calidad (LOG-04, `logistics_return_reviews`; `comandos-salida.js`). La pantalla dice que no hay stock falso ni movimiento de Inventarios (`Mensajero.jsx:359`). La devolución libera la celda del bulto (`production-board-v2/tests/logistica-acciones-browser.mjs:93`).
- LOG-FR-054. Cerrar acuse exige bultos = recibidos + devueltos (`comandos-salida.js:851-870`).
- LOG-FR-055. Incidencias de recolección, consolidación o entrega; resolver exige estado abierta (`comandos-salida.js:871-948`). Resolver una incidencia de entrega devuelve el despacho a `en_ruta` (`production-board-v2/tests/logistica-browser.mjs:241-267`).
- LOG-FR-056. La evidencia de entrega es un archivo del envío con categoría `evidencia_entrega`, subido después de la carga y después de la última marca del envío: cada marca consume su foto (David, 2026-12-02, DV-1202-01; `evidenciasSinUsar` en `API/modulos/logistica/base.js`, sin columna nueva: compara `uploaded_at` con `loaded_at` y con `delivered_at`/`returned_at` de las salidas; la lectura del mensajero y la de acuses exponen `evidencias_sin_usar`, que usan «Entregar» y «Registrar devolución» en `Mensajero.jsx` y `Recepcion.jsx:450,458`). La web solo acepta imagen PNG, JPG o WEBP, y apaga «Entregar» (y «Registrar devolución») si la configuración exige evidencia y no hay una foto sin usar (`Mensajero.jsx:72,308-311,345,372,381`). La «firma» es una imagen subida, no un trazo.
- LOG-FR-057. La vista del mensajero está en línea, sin modo offline, sin mapas, navegación GPS ni rastreo (`Mensajero.jsx:123-126,269`; `WEB/logistica/FlujoLogistico.jsx:53-62`).

### 4.7 Cadena de custodia
- LOG-FR-060. Cada paso del bulto agrega un evento append-only de uno de 13 tipos (`creado`, `unidad_agregada`, `unidad_retirada`, `sellado`, `reabierto`, `ubicado`, `reubicado`, `retirado_celda`, `cargado`, `entregado`, `devuelto`, `incidencia`, `cancelado`) y custodio laboratorio, almacén, mensajero, cliente o ninguno (`MIG/028_logistica.sql:431-433`; trigger `immutable_logistics_custody_event`; lectura `lecturas.js:541,605`). La pantalla es solo lectura y recorre 7 pasos (liberación, consolidación, empaque, almacén, despacho, mensajero, acuse) (`WEB/logistica/Custodia.jsx:25-33`).

### 4.8 Caja de efectivo
- LOG-FR-070. Registrar efectivo en custodia con cliente existente; la orden o el envío asociados deben ser del mismo cliente y la orden operativa (`comandos-caja.js:21-50`).
- LOG-FR-071. Estados: en_custodia → entregado → recibido o diferencia → conciliado; reabrir solo desde conciliado (`comandos-caja.js:52-160`). La reapertura exige motivo de hasta 500 caracteres (`WEB/logistica/Caja.jsx:257-259`).
- LOG-FR-072. Quien entregó el efectivo no puede confirmar su recepción: 409 `SEGREGACION_FUNCIONES` (`comandos-caja.js:77`); una diferencia exige motivo. La web apaga el botón («Tú entregaste este efectivo», `Caja.jsx:168-169`).
- LOG-FR-073. Conciliar vincula un pago en efectivo vigente, del mismo cliente, por el mismo importe contado (`counted_amount`: un pago de 1450 concilia contra 1500 registrados y 1500 da `IMPORTE_DISTINTO`, `logistica.test.js:517`) y posterior al cobro; un pago no se vincula a dos registros (`comandos-caja.js:105-116`). Conciliar no aplica el pago (`payment_applications` queda en 0, `production-board-v2/apps/api/test-erp/logistica.test.js:525-526`).
- LOG-FR-095. Al registrar un cobro con orden se guarda en el propio cobro el saldo esperado de la orden en ese momento (`expected_balance`, migración 244; saldos de Finanzas). `GET /logistica/caja` y la pantalla de Caja muestran ese saldo y su diferencia con el monto, solo a quien tiene `logistica.caja` o `finanzas.leer` (`permisos.ver_saldo`); no cambia al recibir ni conciliar; cobros anteriores a la migración o sin orden dicen «Sin saldo» (DV-1201-06, DV-1201-11, DV-1201-12).
- LOG-FR-074. La pestaña Caja solo se muestra a quien custodia o recibe efectivo (`LogisticaPage.jsx:55-56`) y los importes de cobro en Acuses y en el resumen solo se ven con permiso de caja (`Recepcion.jsx:427`; `WEB/layout/summaries/LogisticaSummary.jsx`).
- LOG-FR-075. Caja incrusta los anticipos por validar del 10 % por pago anticipado (`/finanzas/anticipos`): visibles con `logistica.caja` o `finanzas.cobranza`; validar o rechazar con motivo obligatorio de hasta 500 caracteres; al rechazar el pago se reversa y se avisa a Dirección (`WEB/logistica/AnticiposCaja.jsx:9-11,13,33,46-47`).

### 4.9 Alertas, lecturas y ajustes
- LOG-FR-080. Un cálculo de alertas (`API/modulos/logistica/lecturas.js:103`) entrega 11 tipos: entrega atrasada, partida no liberada, incidencia, bulto sin ubicar (`bulto_sin_custodio`), bulto en ruta sin acuse, efectivo sin entregar, recolección sin vincular, umbrales sin configurar, diferencia de caja, celda bloqueada y envío sin ruta (`lecturas.js:115-189`). Solo 5 son notificables: entrega atrasada, bulto sin ubicar, bulto sin acuse, efectivo sin entregar y recolección sin vincular. La evaluación crea un aviso por día y entidad, con bloqueo consultivo para no repetirlo si el botón y el planificador corren a la vez (`comandos-caja.js:165-197`). El catálogo de avisos tiene 12 tipos con su audiencia por permiso (`API/avisos-catalogo.js:84-96`).
- LOG-FR-081. Cinco ajustes versionados `logistica.empaque|despacho|entrega|alertas|transito`, con permisos de leer `configuracion.leer`/`logistica.leer` y escribir `configuracion.gestionar`/`logistica.configurar` (`API/ajustes/logistica.js:13-46`). Umbrales de `.alertas`: horas sin ubicar, en ruta sin acuse y efectivo en custodia de 0.5 a 720, riesgo de entrega de 0 a 240 horas, días de recolección sin vincular de 1 a 60 (`API/ajustes/logistica.js:40-44`). `horas_riesgo_entrega` no alimenta un aviso: se usa como umbral de impacto en `/flujo` (`lecturas.js:300,304`).
- LOG-FR-082. 18 lecturas bajo `/api/v1/logistica/` (opciones, resumen, centro, flujo, envíos, manifiesto, envío, almacén, rutas, mensajero, acuses, recolecciones, órdenes candidatas, custodia, eventos de bulto, caja, pagos candidatos, alertas) (`lecturas.js:198-665`). 16 exigen `logistica.leer`; caja exige `logistica.caja` o `finanzas.leer` y pagos candidatos exige `finanzas.cobranza`. `FINANZAS` es `['finanzas.cobranza']` y `CAJA_LEER` es `['logistica.caja','finanzas.leer']` (`API/modulos/logistica/base.js:17,19`).
- LOG-FR-083. Valores de fábrica de ejemplo: la web rotula «(ejemplo)» los valores por defecto de capacidad y franjas solo en desarrollo (`WEB/logistica/Despacho.jsx:46-53`; `Consolidador.jsx:48`; `FlujoLogistico.jsx:53-62`).

### 4.10 Pantallas y comportamiento web
- LOG-FR-090. Diez vistas filtradas por permiso con `pestanaVisible` (`TABS` de `LogisticaPage.jsx`): Tablero (la inicial), Envíos, Rutas y Entregas en la barra; Recolecciones, Acuses, Almacén de salida, Caja, Cadena de custodia y Alertas en «Más» (`BarraLogistica.jsx`). Las claves anteriores (centro, flujo, consolidador, empaque, despacho, mensajero, recepcion) llevan a su vista nueva (`CLAVES_ANTERIORES` de `lib/navegacion.js`). Sin panel lateral: su resumen se abre con «Resumen» (`ResumenLogistica.jsx`). Rediseño en `docs/specs/SPEC-LOGISTICA.md` (2026-12-03). Quien solo tiene `logistica.mensajero` ve «Mi ruta» (la vista Entregas).
- LOG-FR-091. El Tablero es un kanban de 7 columnas (`WEB/logistica/constantes.js`, `ETAPAS`); cada tarjeta lleva a la vista donde se hace su paso.
- LOG-FR-092. «Revisar ahora» (antes «Evaluar y avisar», POST `/logistica/alertas/evaluacion`) se apaga sin `operar` o sin umbrales configurados; el código de la pantalla trae el comentario «no hay planificador automático en este entorno» (`WEB/logistica/Alertas.jsx:33-35,95-97`; no se comprobó que se muestre al usuario). Contradice el registro de la tarea (diferencia D-5).
- LOG-FR-093. Ante un 409 `REVISION_CAMBIO` la web recarga y avisa; el evento `logistica:cambio` refresca el resto de pestañas (`WEB/logistica/shared.jsx:242-264`). Los importes mal escritos se rechazan antes de enviarlos (`shared.jsx:194-201`).
- LOG-FR-094. BI de Inteligencia: rutas del periodo, bultos en tránsito y entregas a tiempo por sede, junto con los activos de Equipos (`WEB/inteligencia/LogisticaActivos.jsx:35-149`). El Resumen de Logística (botón «Resumen») se recarga al cambiar algo y cada 60 s (`LogisticaPage.jsx`, `ResumenLogistica.jsx`).

### Pendientes de construir (respuestas del laboratorio sin implementar)

- **PEND-12-001.** **Construido (respuesta del laboratorio LOG-07, `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261123.md:54`; «Resguardo» decidido por David el 2026-12-01, DV-1201-07, DV-1201-09 y DV-1201-10):** avisa cuando un envío lleva más de 48 horas hábiles en «Resguardo». Las horas hábiles se cuentan solo dentro del horario de trabajo del calendario del laboratorio (el de Captura: `horario_inicio` y `horario_fin`, además de días laborables, no laborables y abiertos extraordinarios; el laboratorio trabaja de lunes a viernes, de 8:00 a 18:30, dato de carga de la instalación), en días laborables y no feriados, en la zona del laboratorio (`apps/api/src/modulos/logistica/horas-habiles.js`; alertas `logistica.resguardo_48h` y `logistica.resguardo_48h_produccion` de `lecturas.js`, emitidas una vez por día y envío por la evaluación de alertas y el planificador). Sin calendario vigente o sin su horario no se manda el aviso y Logística ve el recuadro «El aviso de Resguardo está apagado: falta capturar el calendario del laboratorio en Configuración»; un calendario sin horario sigue valiendo para Captura. El umbral es el ajuste versionado `logistica.resguardo` (`umbral_horas`, entero positivo, de fábrica 48), editable en Configuración › Logística › Aviso de Resguardo. Destinatarios: quien tiene `logistica.operar` (Logística) y quien tiene `produccion.supervisar` (la jefa de producción, por permiso y no por nombre; hoy también lo tienen Administración y Dirección).
- **PEND-12-002.** **Pendiente de construir (respuesta del laboratorio Doble registro del efectivo del mensajero (N4/N5), `docs/PREGUNTAS-LABORATORIO.md:289`; `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:95`, `:259`, `:327-328`):** El efectivo del mensajero lo registran dos personas: el mensajero, con cuenta propia, y la asistente de dirección; la Caja ya existe y falta el doble registro (ver §9 D-1). Código parcial: `apps/api/src/modulos/logistica/comandos-caja.js:22,53,71,99` y `apps/api/src/modulos/logistica/base.js:34-38` (Caja con un solo registro por cobro).

## 5. Entidades

15 tablas `logistics_*`: 13 en la migración 028 (recolecciones, vínculos recolección-orden, envíos, partidas, bultos, celdas, rutas, salidas, entregas de salida, incidencias, eventos de custodia, custodia de efectivo y sus eventos), más `logistics_sent_item_outcomes` (202) y `logistics_sent_item_outcome_corrections` (208). Claves compuestas `(laboratory_id, id)`. Detalle en `plan.md`. Las columnas de la migración 201 (paquetería, recogida) siguen en la base sin uso (HR-3).

## 6. Permisos

| Permiso | Alcance |
|---|---|
| `logistica.leer` | 16 de las 18 lecturas; avisos de incidencia, devolución, entrega atrasada, bulto y recolección |
| `logistica.operar` | 32 de los 39 comandos: 4 de recolección, 27 de salida (envío, bulto, ruta, material, carga, entrega, incidencia) y la evaluación de alertas |
| `logistica.caja` | registrar y entregar efectivo (2 comandos); cobro al entregar; lectura de Caja; anticipos |
| `logistica.configurar` | celdas (2 comandos); escribir ajustes `logistica.*` |
| `finanzas.cobranza` | recibir, conciliar y reabrir efectivo (3 comandos); pagos candidatos; validar anticipos |

## 7. Criterios de éxito

- CE-1. Ningún envío con material del dentista sin resultado carga ni entrega, ni se entrega por el tablero.
- CE-2. Un bulto no se sella sin receta obligatoria completa ni con UP no `lista`.
- CE-3. Una ruta no supera su capacidad si la configuración es «bloquear».
- CE-4. Quien entrega el efectivo no lo confirma.
- CE-5. El acuse cierra solo si bultos = recibidos + devueltos.
- CE-6. Todo comando es idempotente por `Idempotency-Key` y rechaza revisión vieja (`REVISION_CAMBIO`).

## 8. Límite con otros módulos

- Órdenes y Captura: Logística lee `order_sent_items` y entrega UP por `API/dominio/flujo.js:302`; no crea órdenes.
- Producción: las rutas de producción y PRO-57 no son de este módulo.
- Finanzas: Logística registra el cobro y el pago en efectivo lo crea Finanzas; la conciliación los vincula. Los anticipos del 10 % se validan desde Caja.
- Inventarios: ubicar un bulto no mueve existencias (texto de detalle del evento de custodia en `comandos-salida.js:410`; texto de pantalla en `AlmacenSalida.jsx:80-81`).

## 8.1 Datos de ejemplo (semilla del perfil erp)

La semilla `API/semillas/065_logistica.js` (142 líneas, la única que escribe tablas `logistics_*` o ajustes `logistica.*`) carga valores de EJEMPLO SINTÉTICOS, no del laboratorio (`API/ajustes/logistica.js:3-5`):
- Receta de empaque: caja-rígida, bolsa-sellada, etiqueta y sello-seguridad obligatorios; foto-contenido opcional (`065_logistica.js:23-26`).
- Despacho: capacidad 6 con «bloquear» y ventanas 09-11, 13-15 y 16-18. Alertas: 4, 8, 24 y 6 horas y 1 día. Tránsito: norte 95, centro 40, sur 120 y defecto 60. `ventana_preferida: 'am'` es solo una sugerencia (`am|pm|flex`), no el id de una ventana.
- 6 tipos de incidencia (`:38-42`) y 16 celdas A/B-01..08 de capacidad 1, con A-06 y B-04 bloqueadas (`:44-52`).
- Envío CONS-00001 con el bulto `SEL-0001-EJ` en A-02 (`:62-92`); recolecciones rc1..rc5 (`:95-101`); custodias cj1 (en custodia) y cj2 (entregado) (`:122-140`).
- Mensajeros MEN-01 (ligado al usuario de logística) y MEN-02 (sin usuario) vienen de `API/semillas/010_base_erp.js:62-63`.
- Las suites `logistica-browser.mjs` y `logistica-acciones-browser.mjs` dependen de esta semilla en base recién sembrada; la segunda parte del estado que deja la primera (CONS-00001 en ruta).

## 8.2 Comportamiento fijado por las pruebas de API

Las 34 pruebas de `production-board-v2/apps/api/test-erp/` (`logistica` 14, `-material-regreso` 9, `-material-correccion` 6, `-manifiesto` 4, `captura-logistica-filtros` 1) fijan además estos códigos y estados, sin que cambien los requisitos de §4:
- Orden de comprobación: 401, 403, 400, luego 404, 409 o 422. Misma `Idempotency-Key` con otro cuerpo da `OPERACION_REUTILIZADA` (`logistica.test.js:167`).
- Consolidar: UP inexistente o no lista 422; `unit_ids` vacío 400; UP ya consolidada `UNIDAD_YA_CONSOLIDADA` 409; códigos `CONS-NNNNN`, `BULT-NNNNN` e `INC-NNNNN`; cancelar un envío libera celdas y deja las UP otra vez candidatas.
- Sellar sin receta completa: 422 `RECETA_INCOMPLETA`, antes de revisar el número de sello (`logistica.test.js:178`); marcar el último paso no sella solo.
- Celdas: `CODIGO_DUPLICADO`, `CELDA_OCUPADA`, `CELDA_BLOQUEADA`, `CELDA_LLENA`; bloquear sin motivo 400; desbloquear no pide motivo.
- Rutas: `MENSAJERO_INVALIDO` (id inexistente o personal sin rol mensajero, `:205,207`), `VENTANA_PENDIENTE`, `CAPACIDAD_EXCEDIDA`, `ENVIO_CON_INCIDENCIA`, `UNIDAD_YA_ENTREGADA`, `RUTA_NO_PUBLICADA`, `RUTA_NO_EDITABLE`, publicar de nuevo `TRANSICION_INVALIDA`; cancelar ruta exige motivo y deja los envíos en `rutear`; la secuencia de paradas faltante o ajena da 422 y duplicada 400.
- Material del dentista: `PIEZA_NO_VIGENTE` y `ORDEN_FUERA_DEL_ENVIO` 422; motivo vacío o de más de 500 en la corrección da 422 (no 400); `RESULTADO_SIN_CAMBIO`, `MATERIAL_SIN_REGISTRO`, `MATERIAL_DE_OTRO_ENVIO`; se puede volver a corregir al valor original (`correction_no` 2).
- Devolución e incidencias: devolver sin motivo 400, resuelve las incidencias abiertas y deja `cell_id` en null; acuse `en_ruta`, `incidencia`, `entregado` o `parcial`; `ACUSE_DESBALANCEADO` y `ACUSE_CERRADO`; `INCIDENCIA_RESUELTA`; una incidencia de entrega emite el aviso `logistica.incidencia` (crítica) y pone la parada en `incidencia`.
- Entrega: subir evidencia exige `logistica.operar`; `package_ids` vacío o duplicado 400, bulto ajeno o ya entregado 422; `AVISO_SIN_MOTIVO` es 422 y el campo se llama `motivo_pruebas` (`entrega-por-logistica.js:66`).
- Caja: importe mayor que 0 con 2 decimales; recibir con diferencia sin motivo `MOTIVO_REQUERIDO`; eventos `registrado, entregado_finanzas, diferencia, conciliado`; el aviso `logistica.efectivo_por_recibir` va a `finanzas.cobranza`.
- Configuración (las pruebas siempre mandan `reason` y `expected_revision`; no prueban su ausencia): `.transito` calcula el ETA como `loaded_at` más `minutos_por_zona[zona]` o `minutos_por_defecto`; receta vacía o ventana con inicio mayor que el fin dan 422.
- Resumen: `efectivo_en_custodia` suma solo `en_custodia`; `caja` cuenta `en_custodia` y `diferencia`; sin permiso de caja ambos van en null.
- Ausente de las pruebas leídas: «cliente activo» (LOG-FR-001), fecha pasada en rutas (LOG-FR-030) y «misma fecha que la ruta» (LOG-FR-031).

## 9. Diferencias con decisiones

| # | Decisión | Qué dice el código | Cita |
|---|---|---|---|
| D-1 | COB (2026-11-09): el efectivo lo registran dos personas, mensajero con folio de recibo y asistente de dirección con lo entregado; si no coinciden el aviso va a los dos directores; ninguno corrige al otro. Estado «Por construir». | Un solo registro por `logistica.caja` y la confirmación de otra persona con `finanzas.cobranza`; sin folio de recibo del mensajero obligatorio (el recibo es opcional en la web), y el aviso de diferencia va a la audiencia `logistica.caja`. | `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:157`; `API/avisos-catalogo.js:90-91`; `comandos-caja.js:77`; `WEB/logistica/Caja.jsx:200,202` |
| D-2 | LOG-07 (2026-11-19): avisar tras 48 horas sin contar sábados ni domingos. «Construido» sobre «Resguardo» (DV-1201-07), con el calendario del laboratorio, su horario y un umbral configurable (DV-1201-09 y DV-1201-10). | Los umbrales de `logistica.alertas` siguen en horas corridas (0.5 a 720; riesgo de entrega 0 a 240) y la recolección en días corridos (1 a 60); el aviso de resguardo es aparte y sí cuenta días hábiles. | `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261123.md:54`; `docs/PREGUNTAS-LABORATORIO.md:293`; `API/ajustes/logistica.js:40-44` |
| D-3 | LOG-03 + LOG-04: «Resguardo» y caso de Calidad al devolver. Pasó a «Decide David». | La devolución deja el envío en `resguardo` y abre un pendiente de revisión de Calidad por bulto devuelto (`logistics_return_reviews`). | `docs/PREGUNTAS-LABORATORIO.md:295` (Decide David), `:409`; **decidido por David el 2026-11-30 (DV-1130-07): todo paquete devuelto va siempre a Calidad; construido (migración 238)**; efecto de la revisión decidido el 2026-12-01 (DV-1201-01): bloquea hasta liberar o retener; «Resguardo» decidido por David el 2026-12-01 (DV-1201-07) y construido (migración 241): la devolución deja el envío en `resguardo` con causa, intentos y fecha de entrada; `comandos-salida.js` (`devolverEnvio`) |
| D-4 | HR-3: las columnas de la 201 «se quedan sin uso». | La lectura todavía proyecta `delivery_method`. Consistente con la decisión; se anota. | `docs/DECISIONES-HOJA-RUTA-20261021.md:43`; `base.js:131`; `lecturas.js:349` |
| D-5 | Spec y registro del planificador: la tarea `logistica.alertas` corre sola. | El comentario de `Alertas.jsx` dice «no hay planificador automático en este entorno». Es una discrepancia de texto, no de comportamiento; se anota. | `API/modulos/logistica.js:35`; `WEB/logistica/Alertas.jsx:33-35` |

HR-1, HR-2 y el candado de entrega no presentan diferencia: `DECISIONES-HOJA-RUTA-20261021.md:41-42` coincide con `base.js:204`, `comandos-salida.js:693,743` y `tablero-ordenes.js:1095`.

### 9.1 Contraste con 11-27 (fuente aún no en dev)

Se leyeron las respuestas del laboratorio del 2026-11-27 en dev (PR #253) y en una rama sin fusionar (PR #255). Ninguna trae una regla nueva de Logística:
- Sin respuesta nueva sobre LOG-01, LOG-03, LOG-04, LOG-07 ni sobre el doble registro del efectivo: sus filas siguen como en dev, solo cambia el número de línea (LOG-03/04 en `origin/dev:docs/PREGUNTAS-LABORATORIO.md:286,409` y `origin/docs/entregas-laboratorio-1127:docs/PREGUNTAS-LABORATORIO.md:289,412`; LOG-01 en `:290,393` y `:293,396`; LOG-07 en `:293` y `:296`; doble registro en `:289` y `:292`). D-1 a D-3 siguen vigentes. **Decidido por David el 2026-11-30, DV-1130-07 (docs/DECISIONES-DISCREPANCIAS-SPEC.md): todo paquete devuelto va siempre a Calidad para su revisión; construido.** **Decidido por David el 2026-12-01, DV-1201-01 (docs/DECISIONES-DISCREPANCIAS-SPEC.md): el envío devuelto queda bloqueado (no se asigna a ruta ni se carga; 409 `DEVOLUCION_EN_REVISION`) hasta que Calidad lo revise con resultado `liberar` (vuelve a salir) o `retener` (sigue bloqueado, 409 `DEVOLUCION_RETENIDA`, visible como retenido; la no conformidad se abre aparte, a mano). Construido.** Propuesta de la sesión del 2026-12-01, comunicada a David y pendiente de su confirmación: un retenido solo lo libera Calidad (`POST /calidad/devoluciones/:id/liberacion`, `calidad.gestionar`, una vez y con nota; Logística recibe 403); mientras esté pendiente o retenido tampoco se cancela el envío ni se reabre, mueve, retira o descarta el bulto (409 con el mismo código). **Decidido por David el 2026-11-30, DV-1130-06 (docs/DECISIONES-DISCREPANCIAS-SPEC.md): cada mensajero tiene cuenta propia con un rol «Mensajero» limitado a sus rutas, por construir.** «Resguardo» (causa, intentos, tiempo) sigue pendiente de David, y el rol Mensajero espera P-3 (permisos: ruta, cobro, evidencia) de `specs/12-logistica/spec.md`; no se construyen hasta que conteste.
- ACC-01 (laboratorio, 2026-11-24): hoy los compañeros de producción no entran al sistema; la persona de logística tiene acceso a las ubicaciones de cada trabajo (`origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:80`). C-7 pide accesos por puesto: coordinación interna, logística, recepción, administrativa jr y gerencia; la columna de choque (`:128`) cita al mensajero solo como rol de 11-09 (N5 y ACC-05), que el código aún no tiene. Para esta spec: ACC-01 y C-7 no listan al mensajero entre los puestos; la Duda 2 sigue abierta.
- `origin/docs/entregas-laboratorio-1127:production-board-v2/docs/ERP-CARGA-LABORATORIO.md:28` (fila 3, usuarios y accesos por puesto) remite a `roles-propuestos.js` y no trae fila de Logística.
- COM-03 (`origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:66`) menciona «recibos para mensajeros» como compra no dental; no toca el módulo.

## 10. Dudas

1. Corregir un envío en ruta (LOG-01): no existe comando; está en «Decide David» (`docs/PREGUNTAS-LABORATORIO.md:290`).
2. Si el mensajero tiene cuenta propia (N4 respondió «tendrá cuenta», `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:327`), no hay rol de mensajero en `API/roles-propuestos.js` (decidido por David el 2026-11-30, DV-1130-06: cada mensajero tiene cuenta propia con un rol «Mensajero» limitado a sus rutas; por construir); la lectura `/mensajero` usa `logistica.leer` (`lecturas.js:431`) pero la web pide `logistica.operar` para sus acciones.
3. Valores de fábrica de `logistica.*` (LOG-09 a LOG-14 de `ERP-DECISIONES-PENDIENTES.md:1375-1380`) son de ejemplo; en la instalación real no tienen valor de fábrica confirmado.
4. Quién vincula recolecciones y en qué plazo (LOG-14, `ERP-DECISIONES-PENDIENTES.md:1380`).
5. Faltante de caja: quién lo absorbe (LOG-05 del repo, `ERP-DECISIONES-PENDIENTES.md:1386`).
6. Si la «firma» de entrega debe ser un trazo y no una imagen subida: el código acepta solo imagen.

## 11. Preguntas propuestas

No escritas en `docs/PREGUNTAS-LABORATORIO.md`; requieren que David decida si abre fila.
- P-1. ¿El folio del recibo del mensajero será obligatorio al cobrar, y los avisos de diferencia de efectivo irán solo a los dos directores?
- P-2. ¿El plazo de 48 horas hábiles (LOG-07) reemplaza los umbrales en horas de «bulto sin ubicar»?
- P-3. ¿Qué permisos tiene el usuario del mensajero (solo su ruta, cobro, evidencia)? Resuelta por David (2026-12-01, DV-1201-03): solo su ruta, la evidencia de entrega (foto o firma) y el registro del cobro, que queda pendiente hasta que Caja lo recibe con el flujo de custodia y conciliación que ya existe. Construido en LOG-03: permiso `logistica.mensajero` y rol «Mensajero». «No entregado» exige la foto de la parada (DV-1201-08), y cada marca la suya (DV-1202-01).
- P-4. Con ACC-01 y C-7 (accesos por puesto sin mensajero): ¿el mensajero entra al sistema con cuenta propia o lo registra la persona de logística? Decidida por David (2026-11-30, DV-1130-06): cuenta propia, con un rol «Mensajero» limitado a sus rutas; por construir; se suma a ACC-01 y C-7, donde el laboratorio no listó al mensajero.

## 12. Límites de lectura

Lo que no existe en dev y por eso no se leyó: nada de Logística quedó sin leer. Fuera de dev solo hay las dos ramas de 11-27, leídas completas en lo que toca al módulo (§9.1). No se ejecutó ninguna prueba ni suite.
