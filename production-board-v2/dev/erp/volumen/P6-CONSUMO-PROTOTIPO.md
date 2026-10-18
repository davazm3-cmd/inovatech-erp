# Fuentes y hechos de Consumo por UP

2026-10-13. Rama aislada `feat/p6-orders-projection-20261013` desde
`a99dd4b89d43dc5bbc116865cd8fbbf826631926`. Ningún archivo de producto,
migración ni recurso externo cambió. Las sondas corrieron con Node 22 y el
arnés aislado, clonando `innovatech_erp_local_test_p5_anual_compacto`; sus
bases descartables fueron eliminadas con exit 0.

`p6-consumption-point-prototype.mjs` extrajo el SQL vigente y comparó una UP
y un trabajo con las fuentes completas en una instantánea RR. Hubo 9 061 UP,
9 061 trabajos y 9 937 filas de material en la ventana predeterminada.
La UP puntual tardó 8,92 ms frente a 1 124,92 ms de la fuente completa;
el trabajo puntual 7,79 ms frente a 374,42 ms de la fuente material completa.
Las filas UP, materiales y costo por trabajo fueron idénticos. `EXPLAIN
(ANALYZE, BUFFERS)` de las consultas puntuales calientes dio 0,102 y
0,179 ms. Los tiempos de `pg` incluyen transferencia/parseo y son de una
corrida local secuencial; no son p95 HTTP.

`p6-consumption-summary-prototype.mjs` creó tres tablas privadas en otro clon:
UP, trabajo y pares `(work_id,lot_id)`. Calculó el costo del trabajo sin
redondear y lo sumó una vez por cada UP asociada, como hace el JOIN canónico.
Las estaciones sumaron solo UP activas. Los lotes se contaron globalmente
con DISTINCT, de modo que un lote compartido entre trabajos no se duplicó.
La consulta de lotes usó el mismo `count(DISTINCT lot_id)` del productor; el
script quedó preparado para extraer su plantilla directamente.

| Evidencia estática | Resultado |
| --- | ---: |
| UP / trabajos / materiales | 9 061 / 9 061 / 9 937 |
| Lotes distintos | 89 |
| Hechos privados con índices | 13 893 632 B |
| Construcción de UP / trabajo | 153,46 / 106,44 ms |
| Contribución de costos por trabajo | 59,45 ms |
| Primera página SQL | 2,40 ms, 50 raws |
| Resumen SQL | 7,00 ms |

En el mismo RR, la primera página de **filas fuente enriquecidas** coincidió
campo por campo. También coincidieron los KPI (UP, activas, retrabajos, UP con
material y tres importes), la lista de costos por estación y el número de
lotes del SQL canónico. No se comparó aún la respuesta HTTP completa, los
permisos de costos ni los filtros distintos del predeterminado.

## Cobertura necesaria antes de activar lectura rápida

El productor depende de `production_units`, `order_admin`, `works`,
`work_versions`, catálogo/variantes, `stations`, `reworks`, reservas, hechos
D20 y custodia para la fila; para materiales y costo lee movimientos,
consumos netos, correcciones, entradas de custodia, entregas, SKU, lotes y
funciones de costo. La migración 101 marca varias de esas tablas por UP o
trabajo, pero **no cubre directamente** `stock_movements`,
`inventory_custody_entries`, `stock_lots`, `skus` ni las definiciones de
`inventory_consumptions_net` e `inventory_material_charges`. Una corrección
del costo promedio merece analizarse por la instantánea congelada de cada
movimiento; no basta inferir el alcance por la tabla que recibe la escritura.
Cambios de método de costeo,
definición de función, tabla, trigger o restauración deben llevar a respaldo
canónico hasta recertificación.

| Fuente | Referencia puntual posible | Estado en 101 |
| --- | --- | --- |
| `production_units`, `reworks` | `unit_id` | Marca de unidad. |
| Trabajos, versiones, reservas, custodia entregada y consumos | `work_id` | Marca de trabajo. |
| `order_admin` | `order_id` → UP | Marca de orden, relevante si existe UP. |
| `inventory_custody_entries` | `delivery_movement_id` → `inventory_delivery_custody.work_id` | Sin marca directa. |
| `inventory_capture_corrections` de consumo | `consumption_id` → `inventory_consumptions.work_id` | Marca global, sin alcance puntual. |
| `stock_movements`, instantáneas de costo | `movement_id` o `work_id`; depende del movimiento | Sin marca directa. |
| SKU, lote, estación, variante | Posible fanout amplio | Estación/variante global; SKU/lote sin marca directa. |
| Método de costeo y definiciones SQL | Todo el laboratorio | Requiere invalidez/certificación propia. |

Las instantáneas `inventory_movement_cost_snapshots` son inmutables y se
crean al confirmar un movimiento. Esto sugiere que un nuevo movimiento no
reescribe el costo de cargos anteriores. Antes de limitar una marca por
trabajo hay que comprobar en los caminos reales cuándo se inserta cada
instantánea y cómo se enlaza al cargo, incluido consumo de custodia y su
corrección. Si el vínculo no puede demostrarse, el cambio se trata como
global y vuelve al lector canónico.

Una implementación mantendría hechos por UP/trabajo de **todo** el alcance,
no solo la ventana del ensayo, con filtro de ventana calculado al leer usando
el reloj de la transacción. Marcas específicas de unidad/trabajo alimentarían
un overlay puntual y una reconciliación transaccional; cambios compartidos o
fanout de costo desconocido dispararían respaldo canónico. Una lectura RR
anterior al commit debe conservar las versiones antiguas de hecho y marca;
la posterior debe ver ambos. El corte confirmado continúa paginable durante
cinco minutos por sus bloques ya persistidos. El costo se almacenaría con
aislamiento de permisos: `verCostos(auth)` debe aplicarse antes de publicar
resumen o página, incluidos cambios de autorización entre corte y GET.

`p6-consumption-mvcc-prototype.mjs` probó aparte dos UP de un clon anual con
trigger de marca en `production_units` y respaldo global al cambiar una
estación. Una actualización válida para la base cambió `quality_status` con
`revision+1`; confirmar la segunda transacción antes que la primera produjo
filas puntuales correctas en el lector intermedio. Una RR anterior conservó
filas viejas; otra RR anterior a reconciliar conservó hechos y marcas viejos
después de reconciliar. El rollback no dejó marca. El cambio de estación
activó respaldo canónico. Exit 0 y base eliminada. Este ensayo sólo cubre
dos UP y no toca cargos/materiales ni la ruta HTTP.

El ensayo no demuestra cobertura transaccional completa, reinicio, pérdida
de triggers, costos sin autorización,
`estado=todas`, búsqueda textual, ni p95/RSS HTTP. Su volumen de 13,9 MB
cubre solo 9 061 UP; proyectar las 126 814 UP anuales requeriría medición
separada de almacenamiento, WAL y tiempo de reconstrucción. No está listo
para integrarse a la ruta pública ni para declarar P6 cumplido.

## Escrituras reales y brecha de catálogo

`p6-consumption-real-charge.mjs` confirmó mediante POST real de consumo de
custodia que la fuente de materiales cambia, se añade un consumo y aparece
una marca 101 de trabajo. `p6-consumption-real-loss.mjs` confirmó una pérdida
real desde custodia asignada: cambió materiales, añadió una entrada de
`inventory_custody_entries`, no añadió consumo ni reserva, y apareció una
marca 101 de trabajo. No es una brecha de 101 en esta ruta: `moverCustodia`
actualiza `inventory_delivery_custody` con `revision+1` en la misma
transacción. La sonda posterior consultó `pg_trigger` y confirmó que esa
tabla tiene `unit_record_change` en modo `ALWAYS`, argumento
`work,work_id`; el fingerprint 101 resultó válido. Un trigger privado de
ensayo también resolvió el mismo `work_id` desde `delivery_movement_id`.

`p6-consumption-sku-coverage.mjs` probó una brecha concreta, por la API real
`guardarArticulo`: cambió `skus.display_name`, que el SQL de Consumo expone
como `sku_name`. El SKU elegido aparece en **43 030 trabajos históricos**.
La edición confirmó 200, cambió el nombre y produjo **cero** marcas nuevas
en `unit_changes`; `unit_change_valid()` permaneció verdadero. `pg_trigger`
confirmó que 101 no vigila `skus`. Esta cifra es fanout histórico del SKU;
no equivale a 43 030 filas de la ventana predeterminada. El filtro `q` de
Consumo se aplica a código de UP, folio y nombre de trabajo, por lo que el
cambio de SKU afecta los materiales de la respuesta, no la pertenencia al
resultado. La copia anual se eliminó con exit 0.

Una proyección futura requiere una marca **global y transaccional** para
`skus` y otras dimensiones compartidas que efectivamente alimenten el
contrato. La lectura iniciada tras ese commit debe usar la fuente canónica
hasta reconstruir/certificar la proyección; una lectura RR anterior mantiene
su instantánea. Los cortes ya persistidos conservan sus bloques y permisos
vigentes al servir página. La marca 101 válida no certifica cobertura de
Consumo: el certificado propio debe incluir sus triggers, dependencias SQL,
funciones de costos y la versión de esquema; perder cobertura o reiniciar
sin certificado obliga a respaldo canónico. No se debe recertificar un
trigger restaurado sin reconstruir primero el contenido que pudo quedar
obsoleto.

### Alcance de dependencias comprobado hasta ahora

| Cambio | Alcance para Consumo | Evidencia / obligación |
| --- | --- | --- |
| UP, retrabajo, orden y trabajo | Unidad, trabajo u orden | 101 tiene marca específica; el lector debe expandir orden/trabajo a todas sus UP visibles en su RR. |
| Reserva, custodia entregada, consumo, hechos D20 | Trabajo | 101 tiene marca de trabajo; captura y pérdida reales la produjeron. |
| Entrada de custodia | Trabajo por entrega | La pérdida real actualiza `inventory_delivery_custody` en la misma transacción; las otras vías aún requieren traza propia o trigger directo. |
| SKU, lote y perfil de SKU | Compartido, potencialmente masivo | SKU probado: 43 030 trabajos históricos, sin 101. Nombre/código de lote están en materiales; perfil participa en el costeo de movimientos nuevos. Invalidez global hasta probar alcance menor. |
| Estación y variante | Compartido | 101 marca global; la proyección debe caer al lector canónico. |
| Movimientos e instantáneas de costo | Trabajo si se puede demostrar relación; global si no | `inventory_material_charges` usa consumos/entradas y `inventory_movement_costs`; el snapshot de costo nace con el movimiento. Falta certificar cada vía que altere cargos sin tocar una fuente cubierta. |
| Definiciones de `inventory_consumptions_net`, `inventory_material_charges` y método de costeo | Global | DDL, funciones y configuración requieren certificado propio o respaldo canónico. |

Esta tabla es un mapa de diseño, no una certificación completa. No se ha
activado un lector rápido ni una migración 102.
