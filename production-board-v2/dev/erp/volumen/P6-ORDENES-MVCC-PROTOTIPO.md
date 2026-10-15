# Prototipo aislado de consistencia para cortes de Órdenes

2026-10-13. Rama `feat/p6-orders-projection-20261013` basada en
`a99dd4b89d43dc5bbc116865cd8fbbf826631926`: `dev` aún no contiene las
migraciones 096–101 de la rama candidata. Esta rama sólo contiene la sonda
`p6-orders-mvcc-prototype.mjs`; no hay migración ni lector de producto.

Se ejecutó con Node 22 en el arnés `entorno-prueba.mjs --caso p6_orders_mvcc
--sin-servidores`, que clonó `innovatech_erp_local_test_p5_anual_compacto`.
El script creó hechos y marcas privadas en la copia, añadió triggers de ensayo
a `order_admin` y `sites`, y el arnés eliminó la base al terminar (exit 0).

El mecanismo usa una fila actual por orden y una marca transaccional por
orden cuando cambia `order_admin`. El lector, en su instantánea RR, superpone
la fuente puntual de las órdenes marcadas, con límite de 20; por encima de ese
límite usa el lector canónico. Una marca de sede produce respaldo canónico.
Una reconciliación posterior reemplaza fila y elimina marca en la misma
transacción. La página y los conteos se calculan en SQL sobre el conjunto
proyectado más las filas puntuales; la página devuelve sólo 50 raws a Node.
Los bloques durables existentes conservan después el corte histórico.

Resultado sobre la ventana predeterminada: 4 105 filas iniciales. Hubo
paridad profunda de las filas y paridad del resumen por estado y top 50 SQL
sin filtros distintos de los predeterminados
antes de escrituras, tras confirmar B antes que A, tras confirmar A y tras
reconciliar. Una transacción RR iniciada antes de ambos commits conservó la
lectura anterior. Otra RR iniciada antes de reconciliar conservó su vista de
hechos y marcas después de ella. El rollback de una escritura no dejó marca.
La actualización de sede produjo el respaldo canónico. Las cuatro consultas
de página SQL tardaron 3,37, 3,25, 3,22 y 3,14 ms, respectivamente; son
tiempos locales secuenciales, sin HTTP ni contención.

**Límites para integrar:** el trigger sólo cubre `order_admin`; el cambio de
sede sólo demuestra respaldo y no hay certificación de triggers, DDL, privilegios
ni reinicio. El ensayo no usa captura/corrección/cancelación de API, aunque la
sonda previa `p6-orders-write-cycle.mjs` sí verificó sus filas puntuales tras
commit. Los hechos persistidos contienen datos que pueden depender del reloj;
una implementación tendría que separar los hechos estables de los campos
derivados al leer y probar el cruce de día/ventana. El SQL del ensayo aún recorre
las filas proyectadas para resumen y top 50; sólo limita la transferencia a
Node. Faltan paridad de todos los filtros (en especial búsqueda Unicode),
economía/permisos, marcas de todas las tablas fuente, manejo de cambios
compartidos, escrituras concurrentes del mismo pedido, costo de WAL, HTTP p95
y RSS. Estos resultados no cierran P6 ni justifican encender la ruta rápida.

## Mapa de dependencias para certificar un lector rápido

El SQL de `tablero-ordenes.js` construye cada fila desde órdenes,
`order_admin`, cabecera versionada, trabajos/versiones, catálogo, ruta/línea,
UP/estaciones, demanda/reservas/custodia, eventos de negocio y terminación.
La parte económica de `COBRO_LATERAL` y `POR_DECIDIR_SQL` lee además cargos,
aplicaciones de pago, créditos, decisiones de cobranza y sus reversiones.
Por eso una fila puede cambiar sin escritura en `order_admin`.

| Fuente | Campo o filtro que puede cambiar | Ámbito de invalidación |
| --- | --- | --- |
| `orders`, `order_admin`, `order_header_versions` | Orden, prioridad, revisión, fechas, paciente, ventana, posición | Orden; 101 marca orden incluso sin UP. |
| `works`, `work_versions`, `production_units` | Trabajos, estado general, conteos, estaciones | `work_id`/`unit_id` → orden; 101 los marca, pero un `work` de orden sin UP debe resolverse por `works.order_id`. |
| `stock_reservations`, `inventory_delivery_custody`, `health_material_facts` | `materials_status` por `corte_materiales` | Trabajo → orden. 101 marca trabajo; el certificado D20 debe quedar válido. |
| Vista `inventory_pending_demand` | Estado `demanda-pendiente` | Depende de `business_events`, `works`, `order_admin` y `production_units`, marcadas por 101; certificar la definición de la vista y resolver el ámbito de cada marca. |
| `business_events`, `order_terminations` | `por-reservar`, fecha `terminated_at` | Orden. 101 cubre eventos; terminaciones requiere cobertura propia o escritura acompañante demostrada. |
| `catalog_items`, `catalog_item_versions`, `catalog_item_routing`, `production_lines` | Trabajo, categoría, nombre, código de línea | Compartido/global. 101 cubre catálogo y líneas, **no routing**. |
| `dentists`, `customers`, `sites`, `stations` | Nombres, sede y códigos de estación | Compartido/global; 101 los cubre. `UNIDADES_LATERAL` agrega las estaciones de las UP existentes. |
| `charges`, `payment_applications`, `charge_credits` | Cargo, saldo, vencimiento, `payment_status`, filtro `cobranza` | Cargo → orden, o global; ninguno figura en 101. |
| `collection_decisions`, `collection_decision_reversals` | `POR_DECIDIR_SQL`, estado y filtro `cobranza=por-decidir` | Cargo → orden, o global; ninguno figura en 101. |
| Definiciones SQL, zona, reloj y autorización | Ventana de historial, vencido, importe visible | Global/lectura; recomputar contra reloj y permisos de la transacción. |

El diseño mínimo conservaría marcas transaccionales específicas por orden para
escrituras de orden/trabajo, y una marca global para dimensiones compartidas o
economía no resuelta. La lectura RR superpondría un número limitado de
órdenes puntuales; al superar el límite o detectar global, DDL/certificado
inválido o reinicio no certificado, usaría el lector canónico. El
reconciliador sustituiría hechos y borraría marcas en la misma transacción.
Una marca global confirmada no debe dejar servir hechos anteriores aunque
`unit_change_valid()` sea verdadero: 101 certifica solo su lista de 36
fuentes. El gate del prototipo debe quedar apagado por defecto. Para no
convertir el control de frescura en otro barrido, el lector usaría índices
por laboratorio/orden y una sola validación del certificado, no un scan
global por cada fuente en cada consulta. Falta demostrar el mapa de cada vía de pago/corrección/cancelación,
todos los filtros y la respuesta HTTP antes de migrar o activar.

## Continuación: referencias y economía transaccional

La sonda aislada `p6-orders-history-prototype.mjs` amplía el mecanismo anterior
sin instalarlo en producto. En el clon anual creó por API una orden aprobada
sin UP, parcialmente pagada y cancelada; sólo para simular antigüedad, movió
su cancelación a 90 días atrás con SQL de dueño y disparadores suspendidos en
ese clon. La fuente canónica `por-decidir` incluyó esa orden y la ventana
normal no. La selección SQL coincidió en 15 filtros, resumen y todas las
82 páginas. Guardar refs tomó 5,74 ms y GET de 50 RAW 7,72 ms en la última
corrida; la fuente canónica completa 545,19 ms. Las versiones antiguas
siguieron paginables tras actualizar la fila actual.

Cinco triggers económicos diferidos de ensayo (`charges`,
`payment_applications`, `charge_credits`, `collection_decisions`,
`collection_decision_reversals`) refrescaron puntualmente dentro del commit.
Se ejercitaron las cinco fuentes mediante comandos reales de API: aprobación,
pago, cancelación con nota, decisión `se_cobra` y reverso. Tras cada commit,
la fila actual coincidió con el lector puntual canónico; la RR iniciada antes
de la decisión o el reverso conservó su vista. La fuente puntual p95 local de
12 muestras fue 4,46 ms; el helper de decisión tomó 63,08 ms, el POST de
reverso 16,27 ms y se observaron 50.592 bytes de WAL durante la decisión
(incluye comando y trigger; una corrida, no A/B).

El certificado experimental de esas cinco fuentes exige triggers `ALWAYS`
diferidos, fingerprint de definiciones y revisiones de catálogo, ACL privadas
y sello del proceso PostgreSQL. Cayó al deshabilitar trigger, alterar función
o simular reinicio; tras reactivar una guarda con escrituras durante su
ausencia siguió inválido hasta reconstrucción/recertificación. Dos conexiones
con commits B→A preservaron paridad, una RR vieja y rollback sin marca. Las
actualizaciones directas de cargo de esta última prueba requirieron
suspender la guarda de inmutabilidad sólo en el clon, y el certificado cayó
como debía. `transaction_id` agrupa marcas, nunca determina orden de commit.

Todavía falta unir 101 y fuentes no económicas/routing/terminaciones en un
certificado cerrado, resolver la economía restringida después de auth
efectiva, respuesta HTTP/cursor/TTL, pérdida de cobertura y p95/RSS de cinco
minutos. La sonda contiene RAW económico sólo en tablas privadas del clon;
ninguna ruta de producto lo usa. Gate apagado, sin migración.
