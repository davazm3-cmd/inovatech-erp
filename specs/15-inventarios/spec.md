---
status: migrated
fecha: 2026-11-27
estado_lectura: "Completada 2026-11-27: lectura completa y contraste con 11-27 (PR #253/#255)"
fuente: commit 341697f (rama dev), ingeniería inversa de production-board-v2
modulo: 15-inventarios (Inventarios: almacenes, artículos, lotes, libro mayor de movimientos, surtido y consumo, reservas, mermas, conteos, custodia de producción, recall, carga inicial y abastecimiento hasta la recepción contra orden de compra)
---

# Spec migrada: Inventarios

Completada 2026-11-27: lectura completa y contraste con 11-27 (PR #253/#255).

Describe lo que el código hace hoy; no agrega reglas. Cada requisito cita su evidencia (`API` = `production-board-v2/apps/api/src`, `WEB` = `production-board-v2/apps/web/src`, `MIG` = `production-board-v2/apps/api/migrations`). Lo que el código no resuelve queda en «Dudas» y en «Preguntas propuestas». Prefijo de requisitos: INV-FR-NNN. Los ids INV-xx de `docs/PREGUNTAS-LABORATORIO.md` son ids de cuestionario; los D1 a D28 son decisiones de `production-board-v2/docs/ERP-INVENTARIOS-DECISIONES-ABIERTAS.md`.

## 1. Resumen

Inventarios es el libro mayor de existencias del laboratorio: toda existencia cambia por un movimiento (`stock_movements`) y el saldo (`stock_balances`) sale de ellos. El módulo cubre el catálogo de artículos y almacenes, los lotes con caducidad, el surtido y consumo por unidad de producción (UP), las reservas por trabajo, las mermas, los conteos cíclicos, el material entregado a producción (custodia) y su evaluación por Calidad, el recall de lote, la carga inicial y el abastecimiento (reorden, proveedores, solicitud, cotización, orden de compra y recepción). El pago y la factura del proveedor son de Finanzas CxP (§8).

Los comandos siguen un orden fijo: lectura sin bloqueo, bloqueo de claves (artículo, almacén) en orden global, fecha del laboratorio, validaciones definitivas y movimientos (API `modulos/inventarios/operaciones.js`, comentario de cabecera). Todo comando lleva clave de operación (idempotencia) y deja bitácora.

Cifras del código: 11 submódulos en `API/modulos/inventarios/` 111 rutas (61 comandos y 50 lecturas, todas bajo `/api/v1/inventario/`), 48 tablas `inventory_*`, `stock_*`, `skus` y `warehouses`, 6 ámbitos de configuración, 43 archivos de pantalla en `WEB/components/inventarios/` y 21 archivos de prueba (158 llamadas a `test()`), cifras verificadas el 2026-11-27 (111 rutas = 61 `command(` + 50 `read(`).

## 2. Actores

- Almacén: surte, recibe, compra sin precio, mide, ajusta y cuenta (`API/roles-propuestos.js`).
- Coordinación de producción: surte y devuelve (`inventario.surtir`, `API/roles-propuestos.js`).
- Técnico de producción: consume (`produccion.operar`) y lee (`API/roles-propuestos.js`).
- Calidad: evalúa material entregado o en cuarentena, inutiliza consumo, gestiona recall (`calidad.gestionar`, `calidad.liberar_material`).
- Quien ve costos («Pagos y costos», `inventario.costos`): captura cotizaciones y precios de compra.
- Quien aprueba compras (`inventario.aprobar_compras`, de fábrica Administración): ve precios y aprueba solicitudes y órdenes de compra.
- Administración: política de conteos (`inventario.politica_conteos`) y de compras (`inventario.politica_compras`).
- Finanzas CxP: recibe avisos de correcciones de recepciones (§8).

## 3. Escenarios

- E1. Recepción contra orden de compra: Almacén recibe una OC enviada o parcial, línea por línea, con lote nuevo o existente; el costo unitario de la línea de la OC queda en el movimiento (`API/modulos/inventarios/abastecimiento.js`).
- E2. Surtido y consumo: una UP consume desde la custodia de su trabajo, o directo de un almacén contra la reserva del trabajo; el exceso sobre lo estimado pide un motivo del catálogo (`API/modulos/inventarios/operaciones.js, 339`).
- E3. Conteo cíclico: Almacén abre un conteo, cuenta líneas, envía; sin diferencias queda conciliado, con diferencias se aplica o pasa a revisión según la política; el aprobador es otra persona (`API/modulos/inventarios/conteos.js, 132-261`).
- E4. Merma o baja: se registra con motivo del catálogo, estación, responsable y unidad opcionales (`API/modulos/inventarios/operaciones.js`).
- E5. Material entregado de más o de menos: lo no consumido sigue en custodia hasta que Almacén lo resuelve (consumido, perdido o devuelto) y Calidad lo evalúa si se reutiliza (`API/modulos/inventarios/custodia.js`).
- E6. Recall: se abre el caso, se retiene el lote en todos los almacenes y se cierra con liberación o baja (`API/modulos/inventarios/recall.js`).
- E7. Carga inicial: el laboratorio importa por CSV lo que ya tiene en sus almacenes, con lote, caducidad y costo (`API/modulos/inventarios/carga-inicial.js`).
- E8. Compra: Almacén genera una solicitud (a mano o desde el reorden), se cotiza, se elige, se aprueba, se convierte en OC, se envía y se recibe (`API/modulos/inventarios/abastecimiento.js`).

## 4. Requisitos

### 4.1 Almacenes, ubicaciones y artículos

- INV-FR-001. Bodega única (David, 2026-12-14 y 2026-12-15; PEND-15-020): el laboratorio tiene un solo almacén, «Bodega» (`ALMACEN-PRINCIPAL`, lo crea `npm run instalar`). No hay alta ni edición de almacenes, y crear otro responde 409 `ALMACEN_UNICO`. Por dentro las tablas conservan `warehouse_id`, siempre el almacén predeterminado. No se crean perfiles de tipo `cuarentena` (`API/modulos/inventarios/maestros.js`; `MIG/026_inventarios.sql`, `MIG/270_cuarentena_por_lote.sql`).
- INV-FR-002. Ubicaciones por almacén y existencia por ubicación; un lote tiene una ubicación por almacén (`API/modulos/inventarios/maestros.js`; `API/modulos/inventarios/operaciones.js`).
- INV-FR-003. Catálogo de artículos con alta, edición, costo de referencia y estado; un artículo inactivo se rechaza en operaciones con 409 `ARTICULO_INACTIVO` (`API/modulos/inventarios/maestros.js`; `API/modulos/inventarios/abastecimiento.js`).
- INV-FR-004. Una categoría puede configurarse «no caduca»; sus lotes pueden recibirse sin fecha y quedan con caducidad `infinity`, distinta de «sin dato», que nunca es elegible (D18; `API/dominio/caducidad.js`; `API/ajustes/inventarios.js`).

### 4.2 Libro mayor, existencias y lotes

- INV-FR-010. Cada cambio de existencia es un movimiento del libro mayor; los comandos bloquean las claves (artículo, almacén) en orden global antes de escribir (`API/modulos/inventarios/operaciones.js`; `API/dominio/inventarios.js`, `bloquearClaves`).
- INV-FR-011. Lecturas de existencias, kardex, lotes, detalle de lote y artículo, saldos a una fecha, valor del inventario y reportes (`API/modulos/inventarios/lecturas.js`; `API/modulos/inventarios/exportaciones.js`).
- INV-FR-012. Valor, procedencia de costos y valor de mermas solo con `inventario.costos`; sin método de costeo configurado, el valor queda pendiente (`API/modulos/inventarios/lecturas.js`; `API/modulos/inventarios/operaciones.js`; `API/ajustes/inventarios.js`).
- INV-FR-013. Exportaciones CSV de existencias, kardex, valor y saldos (`API/modulos/inventarios/exportaciones.js`).
- INV-FR-014. Sin traspaso entre almacenes (David, 2026-12-14: «No hay traspaso entre almacenes, solo existe un único Almacén General»). Se retira `POST /inventario/transferencias`; `GET /inventario/transferencias` queda solo para consultar los traspasos ya registrados, que también siguen en el historial de movimientos. Abrir una unidad abierta no mueve material: se abre en la Bodega (`API/modulos/inventarios/operaciones.js`).
- INV-FR-015. Retención de lote (`cuarentena`, `bloqueo`, `danado`) en la Bodega; un lote «en revisión» (INV-FR-051) lleva siempre su retención `cuarentena`; se libera con motivo; una retención ligada a un recall abierto no se libera sin cerrar el recall. Al retener, las reservas con la fecha compromiso más lejana pasan a faltante (D3; `API/modulos/inventarios/operaciones.js`).
- INV-FR-016. Lecturas de «por caducar» con ventana y umbral crítico configurables (`API/modulos/inventarios/lecturas.js`; `API/ajustes/inventarios.js`).
- INV-FR-017. Corrección de errores de captura: recepción general, recepción contra OC, carga inicial y merma se deshacen (el traspaso ya no existe; los traspasos históricos no se corrigen) con un registro de corrección y un contramovimiento al costo del original; nada se borra (D15; `API/modulos/inventarios/correcciones.js`).

### 4.3 Surtido, consumo y reservas

- INV-FR-020. Consumo desde la custodia de la UP (sin almacén) o directo de un almacén (con almacén); una UP entregada o cancelada no consume (409 `UP_ENTREGADA`, `UNIDAD_CANCELADA`) (`API/modulos/inventarios/operaciones.js`).
- INV-FR-021. El consumo directo se aplica primero a la reserva abierta del trabajo y el resto queda como consumo adicional; el exceso sobre lo estimado exige un motivo del catálogo (D20) y la constancia de quien consume si cubre una diferencia aceptada (`API/modulos/inventarios/operaciones.js, 339-350`).
- INV-FR-022. Validaciones de consumo: 409 `COBERTURA_INSUFICIENTE`, `ARTICULO_INACTIVO`, `MATERIAL_EN_EVALUACION`, `LOTE_RETENIDO`, `LOTE_NO_ELEGIBLE`, `EXISTENCIA_INSUFICIENTE`, `CUSTODIA_INSUFICIENTE` y 422 `DATOS_INVALIDOS` (`API/modulos/inventarios/operaciones.js`).
- INV-FR-023. Devolución por UP: lo asignado al trabajo y no consumido vuelve al almacén, entrega por entrega y al costo de cada una; con motivo `excedente` genera una diferencia aceptada «no fue necesario» y con `sustitucion` repone la necesidad del trabajo. Solo `inventario.surtir`. Es una devolución de producción al almacén, no una devolución al proveedor (`API/modulos/inventarios/operaciones.js`).
- INV-FR-024. Inutilización de consumo por retrabajo: el consumo conserva historia y costo, deja de cubrir la demanda y lo necesario se reserva de nuevo; lo registra Calidad o la supervisión de Producción (`API/modulos/inventarios/operaciones.js`).
- INV-FR-025. Consumo por unidad de producción con lista y consultas de lectura (`API/modulos/inventarios/operaciones.js`) y lotes elegibles (FEFO solo como sugerencia, D23) (`API/modulos/inventarios/operaciones.js`).
- INV-FR-026. Orden de surtido y surtido-consumo desde el trabajo (`API/modulos/inventarios/operaciones.js`).
- INV-FR-027. Reservas: lectura, cancelación, protección y revisión; las reservas solo se cancelan (D4) y nada se libera solo; la evaluación avisa de órdenes aprobadas con material reservado sin avance tras `dias_sin_avance` días hábiles del calendario del laboratorio, o naturales sin calendario (D2 b; INV-12 d, 2026-12-03) (`API/modulos/inventarios/operaciones.js`; `API/dominio/reservas.js`; `API/ajustes/inventarios.js`).
- INV-FR-028. Unidades abiertas: apertura, atribución a trabajos, remanente y cierre; el remanente al cerrar una unidad genera merma si 1 − (consumos + pérdidas) > 0 (`API/modulos/inventarios/operaciones.js`; `API/modulos/inventarios/operaciones.js`).
- INV-FR-029. Diferencias de consumo: se registran contra la demanda del trabajo, se aceptan o quedan en revisión obligatoria cuando la aceptación se contradice (D25), con lectura, línea y CSV (`API/modulos/inventarios/diferencias.js`).

### 4.4 Mermas

- INV-FR-030. Una pérdida es `merma` o `baja` de un lote en un almacén, con motivo del catálogo `motivos_merma`, estación, responsable, unidad y nota; crea su movimiento y avisa reorden y material por faltar (`API/modulos/inventarios/operaciones.js`).
- INV-FR-031. Lectura de mermas con filtros (motivo, estación, responsable, tipo, rango de días), totales por motivo, estación y responsable, y valor si hay método de costeo y permiso (`API/modulos/inventarios/operaciones.js`).
- INV-FR-032. El catálogo de fábrica de motivos trae manipulación, caducidad, contaminación, error de mezclado, falla de equipo y rechazo de calidad, más «remanente de unidad abierta» en la semilla de ejemplo (`API/semillas/010_base_erp.js`; `API/semillas/055_inventarios.js`). Los motivos son datos de Configuración, no código.

### 4.5 Conteos cíclicos

- INV-FR-040. Un conteo se abre con alcance (almacén, categoría o lote), opción ciega y líneas desde los saldos; 422 `SIN_POSICIONES` si no hay existencias y 409 `CONTEO_EN_CURSO` si una posición ya está en otro conteo abierto (`API/modulos/inventarios/conteos.js`).
- INV-FR-041. La cantidad del sistema sale del saldo al contar; la diferencia es conteo menos saldo al contar (`API/modulos/inventarios/conteos.js`).
- INV-FR-042. Al enviar: sin diferencias, aprobado; con diferencias, si la política exige aprobación y alguna supera la tolerancia queda en revisión, si no se aplican ajustes por línea. Un ajuste negativo mayor al saldo actual da 409 `AJUSTE_SIN_EXISTENCIA` y el conteo se repite (`API/modulos/inventarios/conteos.js, 201-216`).
- INV-FR-043. La aprobación exige una persona distinta de quien contó o envió (409 `APROBADOR_DISTINTO`); la regla viene encendida y solo la apaga quien tiene `inventario.politica_conteos`, y la excepción queda en la auditoría (AUD-09; `API/modulos/inventarios/conteos.js`; `API/ajustes/inventarios.js`).
- INV-FR-044. Cancelación de un conteo abierto y captura móvil de una posición (`API/modulos/inventarios/conteos.js`).
- INV-FR-045. Toda mutación de conteo usa revisión esperada (409 `REVISION_CAMBIO`) (`API/modulos/inventarios/conteos.js, 208, 224, 252`).

### 4.6 Material entregado, custodia y evaluación

- INV-FR-050. Material entregado a producción queda en custodia por entrega (`inventory_delivery_custody`); Almacén lo resuelve como consumido, perdido con motivo o devuelto (`inventario.surtir`) (`API/modulos/inventarios/custodia.js, 191`).
- INV-FR-051. Calidad evalúa con resultado, justificación y medición; sobre lo entregado, apto sigue asignado al trabajo y no apto queda pendiente de baja; sobre lo que está en revisión, apto vuelve al lote original del proveedor en la Bodega (par de ajustes; se puede aprobar una parte y dejar el resto en revisión) y no apto queda pendiente de baja desde el lote en revisión (David, 2026-12-15). Cuarentena por lote (INV-01; David, 2026-12-15): lo dañado o lo que pide evaluación (recepción de OC con «llegó dañado» D21, devolución de material entregado, regreso al anular una devolución al proveedor D16) entra a la Bodega como un lote propio «en revisión», con el mismo código del proveedor y la marca, retenido hasta que Calidad dictamine; lo bueno del mismo lote se usa de inmediato. El software no decide la aptitud (`API/modulos/inventarios/custodia.js, 466, 530`).
- INV-FR-052. Devoluciones de material desde Logística o producción: Almacén confirma la cantidad y la recepción física; si el método de medición no está soportado queda «sin cuantificar», sin existencia (`API/modulos/inventarios/custodia.js`).
- INV-FR-053. La reutilización se rige por criterios del laboratorio por categoría o artículo (ámbito `inventario.reutilizacion`); sin criterio, evaluación manual y lo devuelto entra a la Bodega como lote «en revisión» (INV-FR-051; `API/ajustes/inventarios.js`).
- INV-FR-054. El laboratorio no custodia material de clientes: todo material que consume un trabajo es propio; «material entregado» significa entregado a producción (decisión del 2026-10-04, `production-board-v2/docs/ERP-INVENTARIOS-DECISIONES-ABIERTAS.md`, sección «Material de clientes»). El material que un dentista manda o recibe lo registra Logística (`order_sent_items`, `specs/12-logistica`).

### 4.7 Recall

- INV-FR-060. Abrir un recall retiene el lote en todos los almacenes con un bloqueo ligado al caso; los afectados (órdenes, pacientes, clientes) se derivan del libro mayor (`API/modulos/inventarios/recall.js, 108`). El paciente y el número de pacientes afectados solo los ve quien lee órdenes (`ordenes.leer`); a los demás no se les muestran (2026-12-10).
- INV-FR-061. Cerrar el recall exige resolución: liberar el lote o darlo de baja con una merma `baja` de toda su existencia; permiso `inventario.ajustar` o `calidad.gestionar` (`API/modulos/inventarios/recall.js, 67`).

### 4.8 Carga inicial

- INV-FR-070. Validación sin efectos y carga por CSV con la misma regla línea por línea; la carga revalida bajo bloqueo y aplica todo o nada (`API/modulos/inventarios/carga-inicial.js, 189-241`).
- INV-FR-071. Una posición (artículo, almacén) con movimientos previos no admite carga inicial (`API/modulos/inventarios/carga-inicial.js`).
- INV-FR-072. Cada línea lleva lote, caducidad y costo; el costo puede ser de referencia o desconocido, nunca cero; Almacén carga cantidades, lotes y caducidades y el costo lo captura quien tiene el permiso de costos o sale del costo de referencia (AUD-22; `API/modulos/inventarios/carga-inicial.js`).
- INV-FR-073. Una caducidad vacía solo se admite en una categoría «no caduca»; un lote vencido se acepta con aviso y queda no elegible hasta su baja (`API/modulos/inventarios/carga-inicial.js`).

### 4.9 Reorden y abastecimiento

- INV-FR-080. Punto de reorden por artículo y almacén con mínimo y máximo (el máximo debe ser mayor o igual al mínimo); estado `critico`, `reorden`, `ok` o `inactivo`; crítico si la cobertura es menor o igual al mínimo por `critico_pct_minimo` / 100 (`API/modulos/inventarios/abastecimiento.js`; `API/modulos/inventarios/abastecimiento-sql.js`; `API/ajustes/inventarios.js`).
- INV-FR-081. Solicitud de compra desde el reorden con la cantidad sugerida; 409 `SOLICITUD_EXISTENTE` si ya hay una en proceso y 409 `SIN_SUGERENCIA` si la posición cubre el máximo (`API/modulos/inventarios/abastecimiento.js`).
- INV-FR-082. «Material por faltar» deriva del consumo y las reservas (`API/modulos/inventarios/abastecimiento.js`; `API/modulos/inventarios/abastecimiento-sql.js`).
- INV-FR-083. Proveedores: alta con código único (409 `CODIGO_DUPLICADO`), edición y estado (`API/modulos/inventarios/abastecimiento.js`).
- INV-FR-084. Solicitud de compra: estados `abierta`, `en_aprobacion`, `aprobada`, `rechazada`, `cancelada`, `convertida`; cotizaciones por proveedor (409 `COTIZACION_EXISTENTE`), selección, decisión y cancelación (`MIG/026_inventarios.sql`; `API/modulos/inventarios/abastecimiento.js`).
- INV-FR-085. Con «aprobador distinto», quien pidió la solicitud ni quien eligió la cotización la aprueba (409 `APROBADOR_DISTINTO`; AUD-33) (`API/modulos/inventarios/abastecimiento.js, 408-415`).
- INV-FR-086. Orden de compra: estados `borrador`, `enviada`, `parcial`, `recibida`, `cerrada`, `cancelada`; se crea desde solicitudes aprobadas (mismo proveedor y almacén, 422 `PROVEEDORES_DISTINTOS` y `ALMACENES_DISTINTOS`) o directa; solo se edita en borrador (`MIG/026_inventarios.sql`; `API/modulos/inventarios/abastecimiento.js`).
- INV-FR-087. Precios: Almacén no ve costos; el precio de una OC lo captura quien tiene `inventario.costos`; quien aprueba compras ve precio y total de lo que aprueba (AUD-03, AUD-21). Una OC con precios pendientes no se aprueba ni se envía (409 `PRECIOS_INCOMPLETOS`); cambiar de proveedor deja pendientes todos sus precios (`API/modulos/inventarios/abastecimiento.js, 672-713`).
- INV-FR-088. Aprobación de la OC con huella: si la OC cambia después de aprobarse, 409 `APROBACION_VENCIDA`; sin aprobación vigente y con política que la exige, 409 `APROBACION_REQUERIDA` al enviar (`API/modulos/inventarios/abastecimiento.js`).
- INV-FR-089. Cancelar una OC solo en borrador o enviada; con una factura de proveedor vigente, 409 `OC_CON_FACTURA`; una OC parcial se cierra con faltante (`API/modulos/inventarios/abastecimiento.js`).
- INV-FR-090. Recepción contra OC: línea por línea, lote nuevo (caducidad obligatoria salvo «no caduca», 422 `CADUCIDAD_REQUERIDA`) o existente (409 `LOTE_INCOMPATIBLE`, `LOTE_NO_ELEGIBLE`); la recepción no excede la cantidad pedida más la tolerancia `tolerancia_recepcion_pct` (409 `RECEPCION_EXCEDE_OC`) ni la capacidad del saldo (409 `CAPACIDAD_EXCEDIDA`) (`API/modulos/inventarios/abastecimiento.js`).

### 4.10 Operaciones: inutilización, consumo por UP, surtido, reservas y unidades abiertas (lectura completa de `operaciones.js`)

Los comandos de esta subsección son POST con `Idempotency-Key` (`API/comun.js`). Donde una ruta declara varios permisos (`permissions:[a,b]`), basta con tener uno (O): `commandRoute` los evalúa con `requireAny`, antes de validar y otra vez bajo bloqueo (`API/comun.js, 63-68, 84`), y `read` hace lo mismo (`API/comun.js`); la web usa `can(a,b)` con `some` (`WEB/lib/session.jsx`). Ejemplo: el técnico, que tiene `produccion.operar` y no `inventario.surtir`, consume porque `CONSUMIR` es `['inventario.surtir','produccion.operar']` (`API/modulos/inventarios/operaciones.js`; `API/roles-propuestos.js`). Resuelto en §10, D-8.

- INV-FR-091. Inutilización de consumo: `POST /inventario/trabajos/:id/inutilizacion`, permisos `calidad.gestionar` y `produccion.supervisar`; 409 `TRABAJO_RETIRADO` e `INUTILIZACION_EXCEDE`; folio `INU`; bitácora `consumo_inutilizado` (`API/modulos/inventarios/operaciones.js`).
- INV-FR-092. Lectura «consumo por UP»: filtros `estado` (activas o todas), `q` y `dias_entregadas` (0 a 3650, de fábrica 30); trabaja en bloques de 50 con un calentador de arranque; usa lectura `repeatable-read` y devuelve `calculado_en` con antigüedad de hasta 30 s (LIS-30); el detalle por UP está (`operaciones.js`).
- INV-FR-093. Lotes elegibles por artículo y almacén en orden FEFO (`expires_at NULLS LAST`); un lote es elegible solo con caducidad no nula, no vencido y sin retención; los motivos de no elegibilidad son sin fecha, vencido, en evaluación y retenido (`operaciones.js`; `API/dominio/caducidad.js`, `NO_CADUCA='infinity'`).
- INV-FR-094. `surtido-consumo` (movimientos de surtido, consumo y devolución con filtro por tipo y estación, paginado) y `ordenes-surtido` (tope de 300 órdenes; el nombre del paciente solo con `ordenes.leer`) (`operaciones.js`).
- INV-FR-095. Cancelar una reserva: 409 `TRANSICION_INVALIDA` si no está en `reservada` o `faltante`; el comando no comprueba el estado de la orden (`operaciones.js`). La protección de faltantes y la revisión de reservas (`degradarReservas`, D3) tienen sus rutas propias: `reservas/proteccion` y `reservas/revision` (`operaciones.js`; `API/dominio/reservas.js`, aviso `inventario.reserva_faltante`).
- INV-FR-096. Las reservas nacen al aprobar la orden (`reservarAlAprobar`), se liberan al cancelarla (`cancelarOrdenInventario`) y se avisa de las órdenes aprobadas sin avance (`ordenesSinAvance`) (`API/dominio/reservas.js`).
- INV-FR-097. Unidades abiertas: lista; abrir (409 `SIN_RENDIMIENTO` si el artículo no tiene `yield_per_unit`; si el almacén de origen difiere del destino llama a `transferir`); atribuir a un trabajo (409 `FRACCION_EXCEDE` y `UNIDAD_CERRADA`; DEF-INV-06); remanente estimado (D8); cerrar con `reason_code` que cumple `^[a-z0-9][a-z0-9_.-]{0,39}$` (`operaciones.js`).
- INV-FR-098. Cerrar una unidad con restante mayor que cero exige `inventario.ajustar`, un motivo del catálogo `motivos_merma` existente y activo, y genera una merma; con restante cero el motivo solo lo pide el esquema (`operaciones.js`; `API/modulos/inventarios.js` `codigoCatalogo`: código inexistente 422 `DATOS_INVALIDOS`, inactivo 409 `REFERENCIA_INACTIVA`; `MIG/026_inventarios.sql`, `reason_code` NOT NULL).
- INV-FR-099. Transferir son dos movimientos de tipo `ajuste` con folio `TR`; el comando no valida cantidad positiva por su cuenta (lo hace la base) (`operaciones.js`).
- INV-FR-100. Registrar pérdida usa el catálogo `motivos_merma`, folio `MER`; la baja exige que el estado del lote sea caducado, dañado o bloqueado, o responde 409 `BAJA_NO_APLICA`; no valida almacén activo ni el estado del lote en la merma (`operaciones.js`).
- INV-FR-101. Errores del libro mayor traducidos por `insertarMovimiento`: P0I01 a 409 `LOTE_RETENIDO`, P0I02 a 409 `MATERIAL_EN_EVALUACION`, 23514 a 409 `EXISTENCIA_INSUFICIENTE`, 22003 a 409 `CAPACIDAD_EXCEDIDA` (`API/dominio/inventarios.js`).
- INV-FR-102. La caducidad por simple paso del tiempo no genera evento ni movimiento: el lote vencido deja de ser elegible al leerse (`API/dominio/caducidad.js`).

### 4.11 Lecturas, maestros y exportaciones (lectura completa)

- INV-FR-103. Registro del módulo y evidencias: 6 entidades de archivo (merma, conteo, recall, orden de compra, artículo, recepción) con permisos de leer, subir y retirar; quien solo aprueba compras ve las evidencias de la OC (AUD-86) (`API/modulos/inventarios.js`).
- INV-FR-104. Lecturas de consulta: `resumen` (`dias` 1 a 365), `existencias` (limit 1 a 500), `kardex` (limit 1 a 200, de fábrica 50; rango invertido 400 `DATOS_INVALIDOS`), `lotes`, `lotes/:id` (404; 409 `CONTEO_CIEGO_EN_CURSO`), `articulos/:id` con `yield_mismatches`, `por-caducar`, `catalogos` (`API/modulos/inventarios/lecturas.js, 477-497`).
- INV-FR-105. `costos/procedencia` y `valor` (409 `CONFIGURACION_PENDIENTE` sin método de costeo) y `reportes` con `merma_por_motivo`, `diferencias.por_causa`, `consumo_superior`, `cobertura_duplicada` (máx. 200 filas) y `valor` con `alcance:'existencia_actual'` (`lecturas.js`).
- INV-FR-106. Sin pantalla de Almacenes en Configuración (David, 2026-12-15: se quita). La Bodega queda como la crea la instalación; la API solo la lee y rechaza crear otro almacén con 409 `ALMACEN_UNICO` (`API/modulos/inventarios/maestros.js`). Las ubicaciones de la Bodega tienen su propia sección, «Ubicaciones de la Bodega» (alta, nombre y activa; `WEB/components/configuracion/Ubicaciones.jsx`).
- INV-FR-107. Ubicaciones: lista y alta por almacén (409 `CODIGO_DUPLICADO`), edición y asignación de ubicación a una existencia, que no mueve cantidad (bitácora `ubicacion_asignada`) (`maestros.js`).
- INV-FR-108. Artículos: lista con `estado` activos, inactivos o todos (con conteo ciego deja `stock_hidden:true`), perfil, alta, edición y estado; desactivar un artículo con una solicitud de compra viva responde 409 `ARTICULO_EN_COMPRA` con el folio `SOL-n` (DEF-INV-12) (`maestros.js`).
- INV-FR-109. El costo de referencia lo fija solo quien tiene `inventario.costos` (AUD-36) y queda en bitácora `costo_referencia_fijado` (`maestros.js`).
- INV-FR-110. Exportaciones CSV con BOM, coma, CRLF, neutralización de fórmulas, tope de 50 000 filas (422 `EXPORTACION_EXCEDIDA`), «No caduca» para `infinity` (D18) y fecha `YYYY-MM-DD HH:MM` (`API/modulos/inventarios/exportaciones.js`); existencias, kardex, valor y saldos.
- INV-FR-111. Saldo a una fecha: la fecha es obligatoria y no posterior a hoy; el saldo histórico se da solo en cantidades, no en valor (`exportaciones.js`; `WEB/components/inventarios/SaldosFecha.jsx`, nota «valor a una fecha pendiente de decisión D11/D12»).

### 4.12 Diferencias de consumo y D25 (lectura completa de `diferencias.js`)

- INV-FR-112. Aceptar una diferencia (`POST /inventario/diferencias`, permiso `produccion.aceptar_diferencias`) valida en este orden: 404 `NO_ENCONTRADO`, 409 `TRABAJO_RETIRADO`, 409 `VERSION_DISTINTA`, 422 `DATOS_INVALIDOS`, 409 `DEMANDA_PENDIENTE`, 422 `SIN_DEMANDA`, 409 `LINEA_UNIDAD_ABIERTA`, 409 `SIN_DIFERENCIA`, 409 `PENDIENTE_CAMBIO`, 409 `DIFERENCIA_EN_REVISION`, 409 `CUSTODIA_POR_RESOLVER`, 422 `CAUSA_NO_APLICA`; sustitución con 409 `CANTIDAD_EXCEDE_PENDIENTE` (`API/modulos/inventarios/diferencias.js`).
- INV-FR-113. Va a revisión técnica cuando la causa es `consumo_cero`, `sustitucion`, `requisito_tecnico` o no medible; bitácora `diferencia_aceptada` o `diferencia_en_revision` y aviso `inventario.diferencia_revision` (`diferencias.js`).
- INV-FR-114. Revisar (`calidad.revisar_diferencias`): confirmada o no confirmada; 409 `TRANSICION_INVALIDA`, 422 `REQUISITOS_SIN_CONFIRMAR`, 409 `REQUISITO_TECNICO` con `below_requirement_reason` (AUD-119, `MIG/077`). No avisa a quien registró (`diferencias.js, 290`).
- INV-FR-115. Cantidades de la línea: aceptado vigente = mín(a, máx(0, e−r)); cobertura duplicada = a − aceptado vigente; pendiente = máx(0, e−r−a); exceso = máx(0, r−e); una unidad abierta cuenta cero (`MIG/045`, vigente en `MIG/080`).
- INV-FR-116. Lecturas: `diferencias` (cursor por folio, posición y SKU), `diferencias/linea` y `diferencias.csv` (28 columnas, `dia_desde`/`dia_hasta`, tope de 50 000) (`diferencias.js`).
- INV-FR-117. D25 (decisión de David, 2026-10-30: revisión obligatoria): NO está construida. El código está en la opción 1: un consumo que cubre lo ya aceptado responde 409 `CUBRE_DIFERENCIA_ACEPTADA` sin constancia y la cobertura duplicada solo se muestra como aviso. No hay tabla ni comando para ratificar o revocar; la última migración es la 232. La web aún dice «D25 sin decidir» (`WEB/components/inventarios/DiferenciasConsumo.jsx, 78, 175, 349`; `ConsumoSheet.jsx, 237`; `Reportes.jsx`). Ver Diferencia 11.

### 4.13 Conteos: detalle (lectura completa de `conteos.js`)

- INV-FR-118. Estados: abierto, en_revision, aprobado, rechazado, cancelado. Diferencia = contado − saldo en el instante de contar; tolerancia `|dif| ≤ book × pct/100` (`API/modulos/inventarios/conteos.js`).
- INV-FR-119. Rutas: lista, detalle, abrir (`inventario.ajustar`; 422 `SIN_POSICIONES`), líneas (409 `REVISION_CAMBIO`, 409 `CONTEO_CERRADO`), envío (422 `LINEAS_SIN_CONTEO`; 409 `AJUSTE_SIN_EXISTENCIA`), decisión (409 `APROBADOR_DISTINTO`; la política cuenta como encendida salvo que `aprobador_distinto` sea exactamente `false`), cancelación y `conteos/movil` (409 `CONTEO_EN_CURSO`) (`conteos.js`).
- INV-FR-120. El conteo ciego (`ocultosPorConteo`, `API/dominio/inventarios.js`) se aplica por artículo a quien abrió el conteo o capturó una línea: omite el artículo en existencias, kardex, lotes, saldos, por-caducar (filas), valor (`by_article`), reorden y material por faltar, lo marca `stock_hidden` en el catálogo de artículos y en recepción, y responde 409 `CONTEO_CIEGO_EN_CURSO` en el detalle de lote y de artículo; los CSV de existencias y kardex también lo aplican (`API/modulos/inventarios/lecturas.js`; `maestros.js`; `abastecimiento.js, 189`; `exportaciones.js`; `API/recepcion.js`; prueba `inventarios.test.js`). Los agregados (`resumen`, `reportes`, totales de `valor` y conteos de `reorden`) también dejan fuera el artículo para quien cuenta, con aviso de total parcial (INV-FR-120a, D-9). En el código actual no hay lectura «por caducar» con KPI propio. `catalogos` no devuelve existencias y no necesita ocultar.
- INV-FR-120a. Totales con conteo ciego (D-9, David, 2026-12-16): mientras una persona tenga artículos por contar a ciegas, los totales de Inventarios que ella ve dejan fuera esos artículos. Esto cubre `resumen` (posiciones, lotes, valor por estado, reorden, merma, movimientos del periodo y contadores de alertas por artículo), `valor` (por estado, por almacén, total y custodia), `reportes` (movimientos por tipo, material cargado, costo por orden y su marca de costo incompleto, merma por motivo, diferencias por causa, consumo superior, cobertura duplicada y valor), los conteos y `skus_sin_punto` de `reorden`, `mermas` (filas y totales), `costos/procedencia`, los conteos de posiciones, artículos y reservas de `almacenes` y sus ubicaciones, la valuación de Finanzas (`/finanzas/inventario/valuacion`) y las cifras de Inventarios que calcula Inteligencia (lotes, caducados, reservas, faltantes en la alerta de Hoy y su detalle, existencias por almacén y el detalle de lotes, artículos, faltantes y órdenes con consumo pendiente). Cada respuesta trae `partial_total`, y la pantalla avisa «Total parcial: no incluye los artículos que estás contando», sin decir cuántos ni cuáles faltan, ni su valor (`AvisoTotalParcial`, `WEB/components/inventarios/ui.jsx`). Solo aplica a quien cuenta: los demás ven el total completo, y al enviar el conteo ella también. Los archivos exportados (existencias, kardex, saldos y valor) ya omitían el artículo por fila. También filtran los conteos por estado de `reservas`, los recalls y solicitudes del resumen y el archivo `diferencias.csv`. Queda abierto: los totales de la lista `diferencias` (`counts`, `excess_lines`, `duplicated_lines`, `excluded_lines`) siguen sumando el artículo, porque esa lista se sirve de una caché compartida por laboratorio y filtrarla exige llevar la lista de ocultos en su clave (siguiente paso de D-9). Pendiente de David (fallos que ya estaban desde D6): las filas de `reservas`, `diferencias`, `material-entregado`, `unidades-abiertas` y `consumo-up` siguen mostrando el artículo; los avisos de reorden y de material por faltar guardan cifras de existencia libre del artículo en su texto y le llegan también a quien lo cuenta (el más grave: anula el conteo ciego aunque los totales se filtren); y el aviso de conteo ciego («N artículos no muestran su existencia») dice cuántos artículos se ocultan. Prueba: `API/test-erp/conteo-ciego-totales.test.js`.

### 4.14 Abastecimiento: detalle (lectura completa de `abastecimiento.js` y `abastecimiento-sql.js`)

- INV-FR-121. Permisos: comprar `inventario.comprar`; aprobar `inventario.aprobar_compras`; ver precios de compra quien tiene `inventario.costos` o `aprobar_compras`; recibir `inventario.recibir`. Folios `SOL-` y `OC-`. Avisos `inventario.compra`, `oc_aprobada`, `compra_precios`, `solicitud_por_cotizar` (`API/modulos/inventarios/abastecimiento.js`).
- INV-FR-122. Políticas: `inventario.compras` (`requiere_aprobacion`, `aprobador_distinto`, `tolerancia_recepcion_pct`) e `inventario.reorden` (`dias_historial_consumo` 1 a 365, `critico_pct_minimo` 0 a 100) (`API/ajustes/inventarios.js`).
- INV-FR-123. Reorden: estados critico, reorden, ok, inactivo; posición = libre + en pedido − faltantes; sugerencia = máx(0, máximo − posición) redondeada al factor de compra; cobertura en días y bandera `coverage_below_lead_time`; guardar el punto exige máximo ≥ mínimo (422) y deja bitácora `punto_reorden_guardado`; `reorden/solicitudes` crea una solicitud de origen `reorden` (409 `SOLICITUD_EXISTENTE`).
- INV-FR-124. «Material por faltar»: demanda D, `need`, `missing` y `lineas_sin_dato` (`abastecimiento.js`).
- INV-FR-125. Proveedores: lista y alta (permisos comprar o configurar), categoría del catálogo `categorias_inventario`, 409 `CODIGO_DUPLICADO`, bitácora `proveedor_creado`. El registro guarda tiempo de entrega; no guarda condición de pago ni días de crédito (`abastecimiento.js`; ver Diferencia 9).
- INV-FR-126. Solicitud: crear a mano; cotización (solo `inventario.costos`; 409 `TRANSICION_INVALIDA`); selección (costos o aprobar_compras) que pasa a `en_aprobacion` o `aprobada`; decisión aprobar, rechazar o devolver (409 `APROBADOR_DISTINTO`); cancelación.
- INV-FR-127. Orden de compra: se crea de dos formas (desde solicitudes aprobadas con 409 `SOLICITUD_NO_APROBADA`, o manual); hereda la aprobación solo si todas las solicitudes la tienen `explicita`; editar recalcula la huella md5 (vigente la de `MIG/061`, que incluye 'pendiente'); `precios` solo con costos; `aprobacion` (409 `PRECIOS_INCOMPLETOS`, `YA_APROBADA`, `APROBADOR_DISTINTO`); `envio` (409 `APROBACION_VENCIDA`) es solo un registro interno y no manda correo; `cancelacion` (409 `OC_CON_FACTURA`); `cierre` solo con recepción parcial.
- INV-FR-128. Recepción contra OC (`inventario.recibir`): 409 `LOTE_NO_ELEGIBLE`, tolerancia configurada, `CAPACIDAD_EXCEDIDA` con máximo `9999999999.9999`; crea los lotes en orden (SKU, código) para evitar bloqueos cruzados.
- INV-FR-129. No existen en el código: devolución al proveedor, segmento o tipo de compra del proveedor, compra de emergencia, máximos y mínimos derivados del 33 %, recepción sin OC en abastecimiento, correo real al proveedor, Excel, pago de OC y DELETE (verificado por búsqueda en `API/modulos/inventarios/`).

### 4.15 Custodia, recall, carga inicial y correcciones: detalle

- INV-FR-130. Custodia: `material-entregado` (estado abiertos, en_custodia o todos); `resolucion` (`inventario.surtir`; 409 `CANTIDAD_EXCEDE_ASIGNADO` y `CANTIDAD_EXCEDE_PENDIENTE`; bitácora `material_resuelto`); `evaluacion` (`calidad.liberar_material`; 409 `SIN_DEMANDA_PARA_CONSERVAR`; bitácora `material_evaluado`) (`API/modulos/inventarios/custodia.js`).
- INV-FR-131. Devoluciones: `entrarDevolucion` (lo que pide evaluación entra como lote «en revisión»; 409 `CANTIDAD_EXCEDE_REGISTRADA`), recepción (`inventario.recibir`; 409 `DEVOLUCION_RECIBIDA`), cuantificación (409 `DEVOLUCION_NO_PENDIENTE`), evaluación de cuarentena y baja del no apto (`inventario.ajustar`; 409 `EVALUACION_APTA` y `BAJA_EXCEDE`; bitácora `no_apto_dado_de_baja`) (`custodia.js`).
- INV-FR-132. Recall: permiso `inventario.ajustar` o `calidad.gestionar`; `GET recalls` tope 300; abrir (folio `RC`; 409 `RECALL_ABIERTO`; retención `bloqueo` con folio `RET`; `degradarReservas`; aviso `inventario.recall`); cerrar con liberación o baja; `recalls/lote/:id`. Las lecturas de recall no tienen permiso propio (`API/modulos/inventarios/recall.js`).
- INV-FR-133. Carga inicial por CSV con columnas `articulo, almacen, lote, caducidad, cantidad, costo_unitario, documento`; máximo 2000 líneas y 250 000 caracteres; la validación no escribe; folio `CI`; origen del costo capturado, referencia o sin_costo; 403 `NO_AUTORIZADO` si trae `costo_unitario` sin permiso de costos; un lote vencido se acepta con aviso; bitácora `carga_inicial`; `cargas-iniciales` tope 200 (`API/modulos/inventarios/carga-inicial.js`).
- INV-FR-134. Correcciones (`inventario.ajustar`): 409 `CAPTURA_NO_CORREGIBLE`; máximo corregible por captura; `corregirOrdenCompra` avisa a Finanzas (`finanzas.recepcion_corregida`); `corregirConsumo` (409 `CORRECCION_EXCEDE`, 422 por corrección total no válida; avisos `consumo_corregido` y `material_por_resolver`) (`API/modulos/inventarios/correcciones.js`).

### 4.16 Pantallas web (los 43 archivos leídos)

- INV-FR-135. `InventariosPage.jsx` monta 23 pestañas; la visibilidad sale de `pestanaVisible` (AUD-65, `WEB/lib/orderConfig.js`); sin `inventario.leer` solo se ve Compras (AUD-21, AUD-76); el enlace «Cuarentena de eventos» exige `permisos.resolver` (`WEB/components/inventarios/InventariosPage.jsx`).
- INV-FR-136. Convenciones de las pantallas: `useInvQuery` y `useInvCommand` (POST idempotente con clave conservada hasta respuesta definitiva, DEF-INV-02) y `usePermisos` (`WEB/components/inventarios/useInventario.js`); el navegador no calcula negocio (`meta.js`).
- INV-FR-137. `AvisoDatosLaboratorio` aparece solo en Carga inicial, Catálogo, Costo de referencia y Proveedores (`WEB/components/shared/AvisoDatosLaboratorio.jsx`).
- INV-FR-138. `EquiposMantenimiento.jsx` es de Equipos: usa `EquiposProvider` y las rutas `/equipos/*`, no llama a `/inventario/*`, se importa solo en `InventariosPage.jsx` y se monta bajo la pestaña `equipos`; su único cruce es el permiso `inventario.comprar` del botón «Solicitar repuesto» (`WEB/components/inventarios/EquiposMantenimiento.jsx`).
- INV-FR-139. `CorregirCaptura.jsx` corrige `recepcion`, `carga_inicial` y `merma` (sin traspaso, Bodega única); `CorregirConsumo.jsx` corrige consumos.
- INV-FR-140. Zona horaria: el navegador usa la del laboratorio de la sesión y, mientras no llegue, `America/Mexico_City` fijada en `meta.js` y `RecepcionPanel.jsx, 452`.

### 4.17 Base de datos posterior a 026 (migraciones leídas)

- INV-FR-141. 34 migraciones posteriores a 026 tocan Inventarios: 034, 035, 040, 041, 042, 043, 045, 046, 047, 048, 051, 053, 054, 055, 059, 061, 067, 071, 074, 075, 077, 078, 080, 081, 083, 085, 088, 090, 091, 095, 099, 101, 226 y 228. De ellas, 034 y 075 son de Finanzas CxP (facturas de proveedor sobre las compras; 075 añade el permiso `finanzas.politica_pagos_manuales`), 035 es de Captura (revisión de orden y reservas vigentes: índice único `stock_reservations_work_sku_vigente`, `MIG/035`) y 071 es de avisos (`notification_resolutions`); se leyeron completas como frontera. Suman 48 tablas del módulo: 6 (006), 1 (016), 21 (026) y 20 (040, 041, 042, 045, 046, 081, 099).
- INV-FR-142. Vistas netas de correcciones: `inventory_consumptions_net`, `inventory_purchase_receipt_lines_net`, `inventory_initial_load_lines_net` e `inventory_pending_demand` (`MIG/045`, `MIG/051`, `MIG/080`).
- INV-FR-143. Sin RLS: la protección es `laboratory_id`, triggers y GRANT por columnas; la migración 088 exige `NOT relrowsecurity` (`MIG/088`). **Decidido por David el 2026-11-30, DV-1130-04 (docs/DECISIONES-DISCREPANCIAS-SPEC.md): se adopta seguridad por filas (RLS) en PostgreSQL; la regla de la 088 (sin RLS, `NOT relrowsecurity`) queda superada y se corregirá con una migración nueva al construirla, por planear y construir.**
- INV-FR-144. `docs/uml/04-inventarios.md` («dev 65353c0, 2026-10-25») está desactualizado en `inventory_consumptions.kind` (`MIG/040`) y en `UNIQUE(work_id, sku_id)` (UML, cambiado en `MIG/040`), y no cubre 042, 043, 046, 047, 061, 067, 074, 077, 088, 090, 101 ni 226.

### 4.18 Catálogo de motivos de merma (INV-19)

- INV-FR-145. De fábrica (`API/semillas/010_base_erp.js`) el catálogo trae 6 motivos sin `remanente` (manipulacion, caducidad, contaminacion, mezclado, equipo, rechazo_calidad); la semilla de ejemplo (`API/semillas/055_inventarios.js`) añade `remanente` y son 7; en la instalación real el catálogo nace vacío (se crea en `API/modulos/configuracion.js`). Con el catálogo vacío, cerrar una unidad con restante, merma o baja responde 422 `DATOS_INVALIDOS`. La pantalla fija `remanente` por defecto (`WEB/components/inventarios/UnidadesRendimiento.jsx, 338`) y las pruebas lo usan (`production-board-v2/apps/api/test-erp/inventarios.test.js, 423, 433`; `manipulacion`).

### 4.19 Pruebas del módulo (cuenta exacta)

- INV-FR-146. 21 archivos en `production-board-v2/apps/api/test-erp/`, 158 llamadas a `test()` (159 casos con el archivo que corre dos): avisos-compras 10, compras-aprobacion 10, compras-costos 11, compras-eleccion 5, compras-evidencias 2, configuracion-conteos-dos-lados 4, consistencia-inventario 6, conteos-politica 4, custodia-excedente-revision 11, custodia-excedente 3, custodia-produccion 11, exportaciones-inventario 4, inventarios-rendimiento 2, inventarios 31, produccion-conteos-elegibles 1 (2 casos), reservas-aprobacion 8, salud-reserva-atendida 2, carga-inicial 6, diferencias-consumo 16, correccion-capturas 5 y correccion-oc-consumos 6. Ninguno usa `skip`, `todo` ni `only`.
- INV-FR-147. Sin prueba localizada para: tolerancia de recepción, retención de lote directa, ajuste manual directo, reorden más allá de «Sugerir compra», conteo cíclico fuera de `inventarios.test.js`, validación del catálogo de motivos de merma y la ratificación de D25. La cobertura duplicada se prueba en `diferencias-consumo.test.js`. Una aserción de `custodia-excedente.test.js` queda dentro de `if (consumo)`.

### 4.20 Decisiones por construir verificadas contra el código

- INV-FR-148. D14 (flete e importación), D12 (cierre mensual) y D13 (merma de disco repartida): sin código (D5, pieza entera, se construyó el 2026-12-10, migración 266: ver PEND-15-007); D12 solo aparece como comentario (búsqueda en `API/` y `MIG/`). Ver Diferencia 8.
- INV-FR-149. Diferencias al recibir (D21, construida el 2026-12-10, migración 267; `abastecimiento.js`, comando `recibirOrdenCompra`; `OrdenesCompra.jsx`; prueba `apps/api/test-erp/recepcion-diferencias.test.js`). Cada línea de la recepción puede traer, además de lo bueno: «llegó dañado, se acepta» (entra a la Bodega como lote propio «en revisión» retenido, abre su evaluación de Calidad y cuenta como recibido en la OC; PEND-15-020), «rechazado» y «no llegó» (no entran y siguen pendientes hasta recibirse o cerrar la OC con motivo). Cada diferencia lleva su motivo obligatorio y una nota opcional; queda inmutable con quién y cuándo, y se muestra en el detalle de la OC. Una línea puede traer solo diferencias; si nada entra, la OC conserva su estado. La pieza entera (D5) y la tolerancia de sobre-recepción (bueno + dañado aceptado) se respetan. Una línea no admite más que lo pendiente (bueno + dañado aceptado con la tolerancia de sobre-recepción; rechazado y faltante sin tolerancia): 409 `DIFERENCIA_EXCEDE_PENDIENTE` o `RECEPCION_EXCEDE_OC` antes de escribir. Avisos con las audiencias existentes: Calidad (`inventario.en_evaluacion`) por lo dañado y Compras (`inventario.recepcion_diferencia`) solo si hay rechazado o faltante. Una OC «enviada» que ya tiene una recepción (aunque solo traiga diferencias) se cierra con motivo y ya no se cancela (David, 2026-12-10); la migración 267 agrega esa transición al disparador de la OC. Recorrido de navegador: `tests/erp-recepcion-diferencias.e2e.mjs`.
- INV-FR-150. Devolución de material al proveedor (D16, construida el 2026-12-10, migración 268; `inventarios/devolucion-proveedor.js`, `dominio/finanzas-cxp.js`; `DevolucionesOC.jsx`; prueba `apps/api/test-erp/devolucion-proveedor.test.js`). Quien recibe (`inventario.recibir`) registra, sobre una OC con recepción, qué lote y cuánto regresa, el almacén de donde sale y un motivo obligatorio. La cantidad sale del inventario (movimiento de ajuste negativo) y el sistema genera una nota de crédito interna (cantidad × precio de la OC, folio NC-) ligada a esa devolución; no hay nota por monto sin material. La nota baja el saldo por pagar de la factura vigente de esa OC; si no alcanza el saldo, o aún no hay factura, queda «por aplicar» y se aplica sola al registrar la factura. Es un registro interno de cuentas por pagar: no es CFDI ni reembolso. Lo devuelto no puede exceder lo recibido del lote ni lo que hay en el almacén (409 `DEVOLUCION_EXCEDE`); una OC enviada siempre tiene precio (el envío lo exige y no se cambia después), por lo que toda devolución genera nota; las piezas enteras (D5) no admiten fracciones. Un lote «en revisión» pendiente puede devolverse (la partida pasa a «devuelta»). Registros inmutables; aviso `finanzas.devolucion_proveedor` a cuentas por pagar. Los importes solo se ven con permiso de costos, aprobar compras o `finanzas.cxp`. Recorrido de navegador: `tests/erp-devolucion-proveedor.e2e.mjs`. Anulación y saldo a favor (David, 2026-12-11; persona distinta en el reembolso, saldo liberado y «solo con algo pagado», 2026-12-12): una persona con `finanzas.cxp` distinta de quien registró la devolución puede anularla completa con motivo obligatorio (registro inmutable `inventory_supplier_return_voids`: quién, cuándo, motivo); el material regresa al lote y almacén de origen con un movimiento inverso y se avisa a Almacén (`inventario.devolucion_anulada`); la nota se cancela quitando sus aplicaciones y el saldo de las facturas sube (si la factura ya estaba pagada, el saldo queda correcto y nunca negativo). Si la devolución salió de un lote «en revisión», el regreso reabre por el disparador de cuarentena una partida NUEVA «en evaluación» en ese lote; la partida original queda «devuelta» como historia. Con la factura ya pagada la nota queda como saldo a favor con el proveedor, visible en CxP (pestaña «Notas de crédito») y se aplica sola a la siguiente factura de esa OC; `finanzas.cxp` puede marcarla «reembolsada» (fecha, referencia, nota; registro inmutable `supplier_credit_note_refunds`), solo por el total pendiente en ese momento (sin reembolso parcial) y por una persona distinta de quien registró la devolución (409 `REEMBOLSA_OTRA_PERSONA`, también en el disparador). El estado de la nota se deriva de importes (aplicado y reembolsado): lo que se libera después de un reembolso (factura anulada) vuelve a ser saldo a favor, que se aplica sola a la siguiente factura de la OC o se reembolsa otra vez; solo se reembolsa lo que ya se pagó a ese proveedor por esa OC (409 `NOTA_SIN_PAGO`: sin factura o con factura sin pagos la nota espera a la factura); una nota anulada ya no se aplica, y con cualquier reembolso la devolución no se anula (409 `NOTA_REEMBOLSADA`). El reverso de un pago sube el saldo de la factura y las notas pendientes se le aplican. El material de una devolución anulada que regresó a revisión puede devolverse de nuevo.

### 4.21 Pendientes de construir (respuestas del laboratorio sin implementar)

Anotados el 2026-11-28 contra `dev`. Solo documentan lo contestado y no construido; ninguno se construye sin autorización de David.

- PEND-15-001. **Decidido (David, 2026-12-10; INV-11 letra B, docs/DECISIONES-RESPUESTAS-LABORATORIO-20261123.md; docs/DECISIONES-DISCREPANCIAS-SPEC.md):** la letra B («precio de cada compra») es el método existente `identificado_por_lote` (`production-board-v2/apps/api/src/ajustes/inventarios.js`): cada lote vale lo que se pagó en su recepción contra OC; varias recepciones del mismo lote se promedian. Sin código: la instalación real no trae el ajuste (`metodoCosteo` devuelve `null` sin él) y se carga con el plan de carga (`ERP-CARGA-LABORATORIO.md`, fila 20).

- PEND-15-002. **Pendiente de construir (respuesta del laboratorio REC-03, docs/DECISIONES-RESPUESTAS-LABORATORIO-20261123.md):** El cromo-cobalto es la aleación de todo lo de metal cerámico y metal porcelana; el NPG y el NPG+2 son solo para coronas o incrustaciones metálicas, según la indicación del doctor. Código parcial: `production-board-v2/apps/api/src/dominio/ruta-automatica.js` y `production-board-v2/apps/web/src/components/captura/capturaSimple.mjs` (la orden indica «Metal cerámico · corona/incrustación» y «NPG»; no hay campo de aleación ni regla de cromo-cobalto).

- PEND-15-003. **Pendiente de construir (respuesta del laboratorio REC-07 inciso b, docs/DECISIONES-RESPUESTAS-LABORATORIO-20261123.md):** Los rebases de prótesis son de acrílico inyectado; la técnica debe quedar en el concepto o su receta. Código parcial: `production-board-v2/apps/api/src/semillas/015_catalogo_flujo.js` (receta «Rebase de prótesis» con `SKU-RESINA`, sin técnica).

- PEND-15-004. **Pendiente de construir (respuesta del laboratorio REC-07 inciso c, docs/DECISIONES-RESPUESTAS-LABORATORIO-20261123.md):** El esquelético no se duplica en yeso: se escanea el modelo, se diseña y se imprime directo a metal; la ruta del concepto debe reflejarlo. Código parcial: `production-board-v2/apps/api/src/semillas/015_catalogo_flujo.js` (receta «Esquelético» con `SKU-COCR`, sin pasos de escaneo ni impresión).

- PEND-15-005. **Pendiente de construir (respuesta del laboratorio REC-13 (a veces el laboratorio compra los componentes de implante), docs/DECISIONES-RESPUESTAS-LABORATORIO-20261123.md):** La orden o el trabajo debe poder marcar que los componentes de implante los compra el laboratorio (no la clínica). Código parcial: ninguno hallado (la SPEC de Captura solo trata el caso de la clínica, R-134). Espera respuesta: cuándo aplica y cómo se cobra; la respuesta dice «a veces» sin regla.

- PEND-15-006. **Pendiente de construir (respuesta del laboratorio REC-13 inciso b, docs/DECISIONES-RESPUESTAS-LABORATORIO-20261123.md):** La orden debe anotar cuántos implantes lleva el trabajo (hoy no lo pide). Código parcial: ninguno hallado (sin columna ni campo de cantidad de implantes en API, migraciones ni web).

- PEND-15-007. **Construida el 2026-12-10 (decisión de David D5, opción B, docs/DECISIONES-RESPUESTAS-LABORATORIO-20261030.md):** marca «pieza entera» por artículo (`inventory_sku_profiles.whole_units`, migración 266, sin valor de fábrica). Sin unidad abierta, consumo directo, traspaso, merma manual, devolución, surtido, recepción y líneas de OC, solicitud de compra, carga inicial y correcciones de recepción, conteos (cantidad contada, conteo móvil y ajuste), devolución de material en custodia (resolución y recepción) y evaluación de cuarentena, apta o no apta, rechazan fracciones con 409 `PIEZA_ENTERA`; la fracción solo sale de una unidad abierta. **Regla de David (2026-12-13):** «En un artículo de pieza entera se acepta una fracción en un lote solo hasta lo que queda de su unidad abierta en ese almacén: el conteo puede registrar 0,75, el recall y la merma pueden dar de baja ese resto. Sin unidad abierta, nada fraccionario.» El resto vale solo en el conteo (captura, conteo móvil y ajuste), la merma, la baja de lo no apto y el cierre de recall (David, 2026-12-14); el traspaso, el consumo directo, la custodia (devolución y evaluación de cuarentena, apta o no apta), las correcciones y los demás comandos siguen sin aceptar ninguna fracción fuera de una unidad abierta. Una baja tampoco pasa de la parte fraccionaria de la existencia del lote en su almacén: el mismo resto no se da de baja dos veces (David, 2026-12-14). Dar de baja todo el saldo ya no exime. Cerrar una unidad abierta acota el remanente al saldo vigente del lote en su almacén. Ver INV-FR-148.

- PEND-15-008. **Pendiente de construir (decisión de David D10 (opción A), docs/DECISIONES-RESPUESTAS-LABORATORIO-20261030.md):** Corrección de costo hacia adelante, con permiso propio y respaldo de lo corregido; no reescribe el costo ya registrado. Código parcial: ninguno hallado (sin comando ni migración de corrección de costo).

- PEND-15-009. **Pendiente de construir (decisión de David D12 (opción B), docs/DECISIONES-RESPUESTAS-LABORATORIO-20261030.md; docs/PREGUNTAS-LABORATORIO.md):** Cierre mensual de inventario que congela los reportes del mes. Código parcial: `production-board-v2/apps/api/src/modulos/inventarios/exportaciones.js` (solo un comentario que la da por abierta). Espera respuesta: quién cierra y qué día.

- PEND-15-010. **Pendiente de construir (decisión de David D13 (opción B), docs/DECISIONES-RESPUESTAS-LABORATORIO-20261030.md):** La merma del disco se reparte entre los trabajos que lo usaron. Código parcial: ninguno hallado.

- PEND-15-011. **Pendiente de construir (decisión de David D14 (opción B), docs/DECISIONES-RESPUESTAS-LABORATORIO-20261030.md; docs/PREGUNTAS-LABORATORIO.md):** Fletes e importación se suman al costo del artículo si son relevantes y hay documento. Código parcial: ninguno hallado (sin flete ni importación en el costeo). Espera respuesta: si el laboratorio paga fletes relevantes.

- PEND-15-012. **Construida el 2026-12-10 (decisión de David D16, docs/DECISIONES-RESPUESTAS-LABORATORIO-20261030.md y su resolución del 2026-11-10 en :104):** devolución al proveedor con nota de crédito sobre la factura de la OC; ver PEND-15-014 e INV-FR-150.

- PEND-15-013. **Construida el 2026-12-10 (decisión de David D21, opción B, docs/DECISIONES-RESPUESTAS-LABORATORIO-20261030.md):** diferencias al recibir con efectos, migración 267 (`inventory_receipt_differences`). Ver INV-FR-149. La reposición o la nota de crédito del rechazado dependen de D16 y no se construyeron aquí.
- PEND-15-014. **Construida el 2026-12-10 (decisión de David D16, docs/DECISIONES-RESPUESTAS-LABORATORIO-20261030.md §4 y forma del 2026-12-10):** devolución de material al proveedor con nota de crédito aplicada a la factura de la OC, migración 268. Ver INV-FR-150.

- PEND-15-020. **Pendiente de construir (decisión de David D22 (opción B), docs/DECISIONES-RESPUESTAS-LABORATORIO-20261030.md; docs/PREGUNTAS-LABORATORIO.md):** Mínimo calculado = consumo diario × tiempo de entrega + días de seguridad; Almacén lo acepta o lo ajusta. Código parcial: `production-board-v2/apps/api/src/modulos/inventarios/abastecimiento-sql.js` (solo cobertura en días y `lead_time_days`; no calcula el mínimo). El porcentaje de urgencia ya está decidido (INV-52, David, 2026-12-10: urgente al 10 % del mínimo, `critico_pct_minimo = 10`, sin código).

- PEND-15-015. **Pendiente de construir (decisión de David D25 (opción B), docs/DECISIONES-RESPUESTAS-LABORATORIO-20261030.md; docs/PREGUNTAS-LABORATORIO.md):** Una aceptación de diferencia contradicha exige revisión obligatoria: ratificar o revocar con motivo. Código parcial: `production-board-v2/apps/api/src/dominio/diferencias.js` (409 `CUBRE_DIFERENCIA_ACEPTADA` sin constancia; falta el registro de ratificar o revocar, su comando y su aviso).

- PEND-15-016. **Pendiente de construir (respuesta del laboratorio §9.3, docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md):** Alarma por retraso de la orden de compra. Código parcial: `production-board-v2/apps/api/src/avisos-catalogo.js` (solo `inventario.oc_aprobada`); `production-board-v2/apps/api/src/modulos/inteligencia.js` (campo calculado `vencida`, no es aviso). Espera respuesta: a qué segmento y cuántos días de retraso disparan la alarma (COM-01).

- PEND-15-017. **Pendiente de construir (respuesta del laboratorio §9.3, docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md):** El precio del proveedor lleva fecha de inicio. Código parcial: `production-board-v2/apps/api/src/modulos/inventarios/abastecimiento.js` (la cotización solo tiene `valid_until`). Espera respuesta: cómo se relaciona con el método de costeo (D11).

- PEND-15-018. **Pendiente de construir (decisión de David N7, docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md y :330):** Las compras de mobiliario u operativas (que no son de producción) entran a una ubicación propia dentro del almacén. Código parcial: `production-board-v2/apps/api/src/modulos/inventarios/abastecimiento.js` (la OC exige artículo y almacén; sin ubicación para compras operativas).

- PEND-15-019. **Pendiente de construir (decisión de David 3.3-01 (2026-11-19), docs/DECISIONES-RESPUESTAS-LABORATORIO-20261206-REGISTRO.md §2):** En la plantilla de carga, «si caduca» es una columna; la temperatura y la humedad no configuran nada. Código parcial: `production-board-v2/apps/api/src/dominio/caducidad.js` y `production-board-v2/apps/api/src/modulos/inventarios/carga-inicial.js` (hay caducidad por lote; no se halló la columna «si caduca» en la plantilla).
- PEND-15-020. **En construcción (rama `feat/inv-bodega-unica`, migración 270; decisiones de David del 2026-12-14 y 2026-12-15, `docs/DECISIONES-DISCREPANCIAS-SPEC.md`):** bodega única y cuarentena por lote. Se quitan el traspaso y su corrección, los selectores de almacén en las pantallas y la pantalla Almacenes de Configuración. Lo dañado o lo que pide evaluación entra como lote propio «en revisión» retenido; apto vuelve al lote original y no apto se da de baja. Los almacenes que no son la Bodega (producción, salida o cuarentena de bases anteriores) se desactivan en la migración 270 (`inventory_retire_legacy_warehouses`), aunque conserven existencia, reservas o compras abiertas: eso se desecha con el almacén, sin conversión ni traspaso a la Bodega: el almacén queda inactivo (no se reactiva, no recibe ni se cuenta) y su existencia y sus reservas quedan como están, para darse de baja o cancelarse por la vía normal si hiciera falta (David, 2026-12-15: «no te detengas por si alguno tiene existencia porque son datos desechables»); el registro de la migración nombra los almacenes desactivados y los que se desecharon con contenido. Solo se detiene si el laboratorio no tiene Bodega activa. Ni el portal ni Railway tenían ninguno al construirla (2026-12-15). Un registro en evaluación fuera de un lote en revisión ya no tiene lote al que volver: solo se declara no apto (409 `CUARENTENA_HEREDADA`). Las ubicaciones de la Bodega se administran en Configuración → Inventarios → «Ubicaciones de la Bodega» (INV-FR-107; David, 2026-12-15: «Se queda»). Los selectores de almacén que quedan con una sola opción (Almacén destino en compras y recepción, Almacén que recibe en devoluciones) se quitan en un paso aparte, al terminar lo pendiente de Inventarios (David, 2026-12-15). Corrige el 409 `ALMACEN_CUARENTENA_PENDIENTE` de la instalación real (solo «Bodega»). Afecta INV-FR-001, 014, 015, 017, 051, 053, 106, 107, 131, 139, 149 y 150. Plan por etapas: `production-board-v2/docs/ERP-BODEGA-UNICA-PLAN.md`.

## 5. Entidades

Tablas principales (48 en total, `MIG/026_inventarios.sql` y posteriores):

- Maestros: `skus`, `warehouses`, `inventory_locations`, `inventory_sku_profiles`, `inventory_warehouse_profiles`, `inventory_suppliers`, `inventory_reorder_points`.
- Libro mayor y lotes: `stock_movements`, `stock_balances`, `stock_lots`, `stock_receptions`, `inventory_lot_locations`, `inventory_movement_cost_snapshots`, `inventory_cost_running`, `inventory_transfers`, `inventory_lot_holds`, `inventory_losses`.
- Reservas y demanda: `stock_reservations`, `inventory_reservation_actions`, `inventory_work_demand_current`, `inventory_work_demand_current_lines`, `inventory_work_material_coverage`, `inventory_demand_differences`, `inventory_demand_original_*`, `inventory_difference_consumptions`.
- Consumo y custodia: `inventory_consumptions`, `inventory_consumption_inutilizations`, `inventory_open_units`, `inventory_delivery_custody`, `inventory_custody_entries`, `inventory_delivery_returns`, `inventory_quarantine_items`, `inventory_material_evaluations`, `inventory_material_disposals`.
- Conteos, recall y carga: `inventory_counts`, `inventory_count_lines`, `inventory_recalls`, `inventory_initial_loads`, `inventory_initial_load_lines`, `inventory_capture_corrections`.
- Compras: `inventory_purchase_requests`, `inventory_purchase_quotes`, `inventory_purchase_orders`, `inventory_purchase_order_lines`, `inventory_purchase_receipts`, `inventory_purchase_receipt_lines`.

Cada tabla lleva `laboratory_id` y claves compuestas `(laboratory_id, id)`.

## 6. Permisos

| Permiso | Para qué | Cita |
|---|---|---|
| `inventario.leer` | Todas las lecturas | `API/dominio/inventarios.js` (`LEER`) |
| `inventario.surtir` | Surtido, devolución por UP, resolver material | `API/modulos/inventarios/operaciones.js, 394`; `API/modulos/inventarios/custodia.js` |
| `inventario.ajustar` | Ajustes, retenciones, mermas, carga inicial, correcciones, conteos | `API/modulos/inventarios/operaciones.js` |
| `inventario.recibir` | Recepciones y devoluciones recibidas | `API/modulos/inventarios/custodia.js` |
| `inventario.comprar` | Solicitudes y OC sin precio | `API/modulos/inventarios/abastecimiento.js` |
| `inventario.costos` | Valor, precios de compra, cotizaciones, costo de referencia | `API/modulos/inventarios/abastecimiento.js` |
| `inventario.aprobar_compras` | Aprobar solicitudes y OC; ver precios de lo que aprueba | `API/modulos/inventarios/abastecimiento.js, 43` |
| `inventario.configurar` | Ajustes del módulo | `API/ajustes/inventarios.js` |
| `inventario.politica_conteos`, `inventario.politica_compras` | Políticas con permiso propio | `API/ajustes/inventarios.js, 62-65` |
| `produccion.operar` | Consumir | `API/modulos/inventarios/operaciones.js` |
| `calidad.gestionar`, `calidad.liberar_material` | Inutilizar, recall, evaluar | `API/modulos/inventarios/operaciones.js`; `API/modulos/inventarios/custodia.js` |

## 7. Criterios de éxito

- CE-1. Ninguna existencia cambia sin un movimiento del libro mayor, y el saldo coincide con la suma de movimientos (prueba `consistencia-inventario`).
- CE-2. Dos operaciones simultáneas sobre la misma posición no la dejan negativa ni duplicada (bloqueo en orden global).
- CE-3. Un consumo nunca usa un lote retenido, vencido, sin fecha o en evaluación.
- CE-4. Una recepción contra OC nunca supera la tolerancia configurada.
- CE-5. Quien no tiene `inventario.costos` no recibe costos en ninguna lectura de Inventarios.
- CE-6. Una OC no sale con precios pendientes ni sin la aprobación que la política exige.
- CE-7. Un conteo con diferencias fuera de tolerancia no ajusta sin aprobación de otra persona, salvo que la política esté apagada.

## 8. Límite con otros módulos

- Finanzas CxP: Inventarios registra la OC y la recepción con el costo por línea; la factura, el pago y la conciliación son de CxP (`API/dominio/finanzas-cxp.js`). Frontera: la factura exige una OC (`production-board-v2/docs` y decisión de 2026-11-09, fila «Compras que no son de producción»); cancelar una OC con factura vigente la bloquea Inventarios (`API/modulos/inventarios/abastecimiento.js`); corregir una recepción con factura vigente recalcula excedentes y avisa a `finanzas.cxp` sin tocar la factura (`API/modulos/inventarios/correcciones.js, 133-142`).
- Producción: consume y devuelve por UP, abre unidades y pide material; las entregas y cancelaciones de órdenes afectan las reservas.
- Captura de orden: la demanda de material nace de los trabajos de la orden; «Una orden terminada NO se cancela» (decisión de David, 2026-10-05).
- Logística: el material que el dentista manda o recibe es de Logística (`order_sent_items`); Inventarios solo registra lo que vuelve a almacén o a cuarentena (`API/modulos/inventarios/custodia.js`).
- Equipos: `WEB/components/inventarios/EquiposMantenimiento.jsx` es de Equipos (usa `/equipos/*`, se monta en la pestaña `equipos`); solo comparte con Inventarios el permiso `inventario.comprar` del botón «Solicitar repuesto» (INV-FR-138).
- Calidad: evalúa material (§4.6) y gestiona recall (§4.7).
- Configuración: ámbitos `inventario.*` y catálogos de motivos (`API/ajustes/inventarios.js`).

### Equipos y mantenimiento: pendiente del rediseño de Equipos (David 2026-12-03; `docs/specs/SPEC-EQUIPOS.md`, D-E9)

- **Pendiente de construir:** al rediseñar Inventarios, la pestaña «Equipos y mantenimiento» se reduce a las refacciones,
  «Solicitar repuesto» (permiso `inventario.comprar`, INV-FR-138) y un enlace a la ficha del equipo en Equipos. Lo demás
  (falla, orden, bloqueo, planes) se atiende en el módulo Equipos.
- Hasta entonces la pestaña sigue como está (`EquiposMantenimiento.jsx`, EQU-FR-047). Esta nota no cambia código ni
  permisos de Inventarios.

## 9. Diferencias con decisiones

Se listan, sin resolver. Las que cita un archivo de decisiones ya lo dicen ahí.

| # | Decisión | Qué dice el código | Cita |
|---|---|---|---|
| 1 | INV-12 (d), manda el levantamiento (`docs/DECISIONES-DISCREPANCIAS-SPEC.md`): aviso de orden aprobada sin avance tras 1 día hábil, contando solo días hábiles | Resuelta el 2026-12-03: cuenta días hábiles con el calendario del laboratorio (sin calendario, naturales); el 1 se carga con el plan de carga | `API/dominio/reservas.js` (`diasSinAvance`); `API/ajustes/inventarios.js` |
| 2 | INV-12 (a): «el material no caduca», no quieren aviso de caducidad | Existen la lectura «por caducar», sus alertas y el umbral crítico; solo las categorías configuradas «no caduca» quedan fuera | `API/modulos/inventarios/lecturas.js`; `API/modulos/inventarios/lecturas.js`; `API/ajustes/inventarios.js` **Decidida 2026-11-28: CX-01, manda la respuesta (docs/DECISIONES-DISCREPANCIAS-SPEC.md).** |
| 3 | D6 (David, 2026-10-30): Coordinación devuelve pero no traspasa; traspaso solo Almacén | El traspaso admite `inventario.surtir` y Coordinación lo tiene | `API/modulos/inventarios/operaciones.js, 185`; `API/roles-propuestos.js`; respuesta docs/DECISIONES-RESPUESTAS-LABORATORIO-20261030.md (D6, también :569/:894 de la trazabilidad); sin resolver; se presenta a David con las tres salidas de AGENTS.md (prevalece la SPEC; prevalece el código y se actualiza la SPEC; manda el levantamiento). Sin entrada en `docs/DECISIONES-DISCREPANCIAS-SPEC.md`. **Decidida 2026-11-28: CX-02, manda la respuesta (docs/DECISIONES-DISCREPANCIAS-SPEC.md).** |
| 4 | INV-28 (b) y D-3 de `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261123.md` §3: «el sistema no tiene máximos ni mínimos» (espera INV-54) | El punto de reorden se captura con mínimo y máximo | `API/modulos/inventarios/abastecimiento.js` |
| 5 | D22 y INV-12 (c): mínimo = consumo diario × entrega + seguridad; el 33 % quedó en urgente al 10 % del mínimo (INV-52, David, 2026-12-10) | El código no calcula el mínimo: lo captura la persona; el 33 % no está configurado; solo existe `critico_pct_minimo` | `API/modulos/inventarios/abastecimiento.js`; `API/ajustes/inventarios.js` |
| 6 | D16 (resuelta 2026-11-10, opción A): existen devoluciones al proveedor con descuento sobre factura. Forma (David, 2026-12-10): devolución de material de una OC (lote y cantidad), que sale del inventario y genera la nota de crédito (cantidad × precio de la OC) contra la factura de esa OC | No existe ninguna devolución al proveedor en Inventarios; `/devoluciones` es de producción al almacén. La búsqueda de `nota_credito` solo da CxC | `API/modulos/inventarios/operaciones.js`; `API/modulos/finanzas.js` |
| 7 | N7 (`docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md`): compras de mobiliario con ubicación propia; compras esporádicas fuera del almacén | La OC exige artículo y almacén y la factura exige OC | `API/modulos/inventarios/abastecimiento.js`; `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md` |
| 8 | D5, D12, D13 (decisiones de 2026-10-30, «por construir»): marca de pieza entera (D5 construida el 2026-12-10), cierre mensual, merma del disco repartida entre trabajos | D5 ya existe (migración 266); D12 y D13: la búsqueda de código no encontró ninguno | `API/modulos/inventarios/` (sin coincidencias de pieza entera, cierre mensual ni periodo) |
| 9 | COM-01 a COM-03 (`docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md` §5): segmento y días del proveedor; tipo de compra ordinaria o extraordinaria; compra de emergencia | La OC no guarda segmento ni tipo de compra; los días de pago son de CxP (`dias_por_proveedor`) | `API/modulos/inventarios/abastecimiento.js`; `API/ajustes/finanzas.js` |
| 10 | INV-19 (`docs/DECISIONES-RESPUESTAS-LABORATORIO-20261123.md`, resuelta «los 7 se quedan», David 2026-11-26, ya en dev) y paso 16 de la lista de arranque: dar de alta en Configuración manipulación, rechazo en control de calidad y fallas de equipo (`production-board-v2/docs/ERP-LISTA-ARRANQUE.md`, ya en dev) | El código ya no discrepa en el número: de fábrica 6, de ejemplo 7, instalación real vacía; sin motivos, merma y baja responden 422. Los 7 motivos son una carga de Configuración, no de código | `API/semillas/010_base_erp.js`; `API/semillas/055_inventarios.js`; `API/modulos/configuracion.js` |
| 11 | D25 (David, 2026-10-30): revisión obligatoria | Construida la opción 1: 409 `CUBRE_DIFERENCIA_ACEPTADA` y aviso de cobertura duplicada; falta migración, comando de ratificar o revocar, estado «por revisar», aviso a quien aceptó, textos y pruebas; la web dice «D25 sin decidir» | `API/modulos/inventarios/diferencias.js`; `WEB/components/inventarios/DiferenciasConsumo.jsx, 78, 175, 349` |
| 12 | COM-01 (`docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md`;): 10 proveedores, todos entregan en más de un día; crédito de 30 días para 6, pago antes del envío para 2, contra entrega para 2 | `inventory_suppliers` solo guarda tiempo de entrega; sin condición de pago | `API/modulos/inventarios/abastecimiento.js`; `production-board-v2/docs/ERP-CARGA-LABORATORIO.md` fila 8 |
| 13 | COM-02 (`docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md`;): lingotes, tablillas, cepillos Robinson y acetatos se compran «en cualquier depósito, no hay uno en específico» | La OC exige proveedor (`supplier_id NOT NULL`); decide David entre un proveedor «Depósito» o compras sin proveedor (fila 9 de `ERP-CARGA-LABORATORIO.md`) | `API/modulos/inventarios/abastecimiento.js` **Decidido por David el 2026-11-30, DV-1130-09 (docs/DECISIONES-DISCREPANCIAS-SPEC.md): se da de alta un proveedor genérico «Depósito» y en la nota de cada compra se escribe dónde se compró, sin construcción ni migración.** |
| 14 | COM-03 (`docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md, 134-136`;): compra directa del director 1 y de depósito de la asistente de dirección; el criterio pasa de monto a tipo de compra | Ningún permiso distingue compra directa de compra en depósito (fila 15b de `ERP-CARGA-LABORATORIO.md`) | `API/modulos/inventarios/abastecimiento.js` (permisos `inventario.comprar` y `aprobar_compras`) |
| 15 | ARR-05 (`docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md`;): existencias contadas el día del arranque; costos anunciados y no recibidos (ARR-05b); regla de carga de David (`docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md`): lo que el laboratorio manda se carga | La carga inicial recibe CSV, no Excel, y existe; el importador de artículos no existe (INV-03 sin respuesta) | `API/modulos/inventarios/carga-inicial.js`; `API/modulos/inventarios/maestros.js` |
| 16 | SUP-03 (`docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md`;): consumos por trabajo | Los consumos por UP existen; la regla de SUP-03 no se contrastó fila por fila porque su respuesta aún no pasa al archivo de decisiones (SUP-23 sigue abierta) | `API/modulos/inventarios/operaciones.js` |
| 17 | INV-51 sigue abierta e INV-52 la contestó David (2026-12-10: urgente al 10 % del mínimo) en `docs/PREGUNTAS-LABORATORIO.md` e INV-54 se contestó A (sí quieren mínimos, 2026-12-04, `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261206-REGISTRO.md` §1.2) (ya en dev); INV-11 decidida (2026-12-10: `identificado_por_lote`, se carga) e INV-12(d) construida (PR #351); INV-28 hecho; INV-49 propuesta A | Coincide con lo descrito en las Diferencias 1, 4 y 5 | ver Diferencias 1, 4 y 5 |


## 10. Dudas

- D-1. Cerrada: INV-19 está resuelta («los 7 se quedan»); queda cargarlos en Configuración (paso 16 de la lista de arranque). Pendiente de saber si la fábrica debe traer los 7 o solo los 3 del paso 16: lo decide el laboratorio, no esta spec.
- D-2. Si Coordinación puede traspasar mientras no se construya D6.
- D-3. Qué día se cierra el mes y quién lo cierra (D12, por construir).
- D-4. Cerrada: `EquiposMantenimiento.jsx` es de Equipos (INV-FR-138).
- D-5. Qué hace «Resumen» con el aviso de caducidad cuando el laboratorio dice que no caduca (Diferencia 2).
- D-6. G-INV-01 y G-INV-02 de `docs/PREGUNTAS-LABORATORIO.md`: quién convierte «faltante» en «reservado» al llegar material.
- D-7. INV-49: qué pasa con el material surtido de un trabajo ya entregado (P1 abierta).
- D-8. Resuelta con código: el marco `command` y `read` exigen alguno de los permisos declarados (O), no todos; la web también (`API/comun.js, 46, 84`; `WEB/lib/session.jsx`). Ver §4.10.
- D-9. Resuelta por David el 2026-12-16 (docs/DECISIONES-DISCREPANCIAS-SPEC.md) y construida ese día: ver INV-FR-120a.
- D-10. Si el remanente estimado reduce la merma al cerrar una unidad; por qué la cuenta de reservas ignora el filtro `estado`; si `protegerReservas` debe considerar `fulfilled`.
- D-11. D25: si «por revisar» debe bloquear algo y si una nueva contradicción reabre la revisión.
- D-12. Dos comandos con el mismo `name` (`crearSolicitudCompra` en `abastecimiento.js`; `guardarProveedor`; `evaluarMaterial` en `custodia.js`); no se verificó si es un error de nombre o solo de registro.
- D-13. Solo `corregirOrdenCompra` avisa a Finanzas; `bloquearEntrega` usa `ref` y `k` sin definir en `custodia.js`; la carga inicial depende del rollback para ser todo o nada.
- D-14. `purchase_unit_cost` se proyecta con `verCostos` aunque no haya método; la procedencia por artículo es `min(cost_source)` alfabético; en bitácora el costo de referencia compara texto del cliente con `numeric::text` y puede dar cambios falsos.
- D-15. Textos de la web que se contradicen: Reservas dice que nacen «al enviar» y «al aprobar» (`Reservas.jsx, 89, 100`); SurtidoConsumo dice que surtir «sale del almacén» y Reservas «a la custodia de producción»; el recuadro de Proveedores menciona «días de crédito» y el formulario no tiene ese campo.
- D-16. D14 (flete e importación) no tiene código ni diferencia asociada; no se sabe si es parte del costo del lote.

## 11. Preguntas propuestas

No se escriben en `docs/PREGUNTAS-LABORATORIO.md`; solo son candidatas para una fila nueva.

- P-1. Resuelta (2026-12-03): 1 día hábil (INV-12 d), contado con el calendario del laboratorio; el aviso lo reciben quienes cancelan (CAP-05).
- P-2. ¿Qué día cierran el mes de inventario y quién lo hace? (D12).
- P-3. ¿La condición de pago del proveedor (30 días, antes del envío, contra entrega, COM-01) se captura en Inventarios o en Finanzas CxP?
- P-4. ¿Cómo registran una compra de mobiliario o de depósito (COM-02, N7)? Decide David: proveedor «Depósito» o compra sin proveedor. **Decidido por David el 2026-11-30, DV-1130-09 (docs/DECISIONES-DISCREPANCIAS-SPEC.md): se da de alta un proveedor genérico «Depósito» y en la nota de cada compra se escribe dónde se compró, sin construcción ni migración.**
- P-5. ¿Qué debe pasar con una devolución al proveedor: nota de crédito o descuento en la siguiente factura? (D16 dice «descuento sobre factura»).
- P-6. ¿Qué puesto hace una compra directa y cuál una de depósito, y debe haber un permiso para cada una? (COM-03).
- P-7. ¿La fábrica debe traer los 7 motivos de merma o solo los 3 del paso 16?
- P-8. D25: ¿«por revisar» bloquea nuevas aceptaciones o consumos?

## 12. Límites de lectura

Ninguno. Lo que no existe en el código (devolución al proveedor, importador de artículos, recepción sin OC, ratificación de D25, D5, D12, D13, D14) se documenta como ausencia en INV-FR-117, 129 y 148. Las migraciones 034, 035, 071 y 075 son de frontera (CxP, Captura, avisos) y se documentan en INV-FR-141. Las respuestas del 11-27 (PR #253 y PR #255) están en dev; sus filas se leyeron en `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md`.
