# Contrato de la proyección de Órdenes antes de migrar

> **Nota (2026-11-26):** las cifras de memoria de este documento (512 MiB, 1,25 GiB, `VmHWM` como puerta) son
> históricas. Desde el 2026-11-18 no hay tope de memoria ni de CPU: la memoria se mide e informa, no reprueba (David;
> D-A3 en [ERP-DECISIONES-PENDIENTES.md](../../../docs/ERP-DECISIONES-PENDIENTES.md)).

Estado 2026-10-13: diseño y sondas en clon; **gate apagado**. No crear 103
hasta que la migración común de refs (potencial 102) exista en `dev` y se
confirme el siguiente número libre. No modificar la 101 publicada.

La separación pública/económica ya tiene una pieza de runtime en
`apps/api/src/dominio/ordenes-hechos.js`: whitelist de columnas de la fuente,
rechazo de una columna sin clasificar y proyección condicionada al permiso.
La ruta actual usa esa pieza. Pasaron 1 prueba unitaria y 14 pruebas HTTP
focales en arnés aislado; la base fue eliminada. Esto aún no crea hechos
durables ni habilita el fast path.

El borrador sin número `p6-orders-43-source-draft.sql` se instaló en una base
sembrada descartable: 43 fuentes y 86 triggers `ALWAYS`. Un UPDATE real de
`order_admin` dejó una sola marca de su orden; rollback la eliminó. El
desmontaje quitó los 86 triggers y `unit_change_valid()` siguió verdadero.
La prueba acabó exit 0 y el arnés eliminó la base. No mide todavía el bloqueo
de instalación sobre el clon anual ni acredita certificado/lector rápido.

## Fuente y marca por tabla

La lectura canónica que debe reproducirse es `tablero-ordenes.js`: CTE de
órdenes, trabajos, unidades y materiales, `COBRO_LATERAL`, filtro excepcional
`POR_DECIDIR_SQL` sin ventana y `inventory_pending_demand` (VIEW). La 101
marca 36 tablas para Unidades; Órdenes necesita marcas **propias** porque
`unit_changes` crece indefinidamente y el anti-join directo de 100 mil marcas
dio p95 789,84 ms con 20 lectores, antes de HTTP. No se añade trigger a
`unit_changes`: su fingerprint de 101 exige exactamente uno.

| Tablas | Marca propia y resolución |
| --- | --- |
| `orders`, `order_admin`, `order_header_versions`, `business_events`, `order_terminations` | `order_id` de OLD y NEW, incluso sin UP. Si no es resoluble, global. |
| `order_price_lines`, `works`, `work_versions`, `stock_reservations`, `inventory_delivery_custody`, `inventory_work_demand_current`, `inventory_work_demand_current_lines`, `inventory_consumptions`, `inventory_consumption_inutilizations`, `inventory_demand_differences`, `health_material_facts`, `health_material_keys` | `work_id` (en `works` y `health_material_keys`, su `id`) → `works.order_id`; registrar OLD y NEW. Si se borró el trabajo o cambia su relación y no se puede resolver, global. |
| `production_units`, `production_unit_events`, `quality_inspections`, `reworks`, `nonconformities`, `attachments` | `unit_id` (en `production_units`, su `id`; en `attachments`, `entity_id` sólo si `entity='unidad'`) → `production_units.order_id`, o usar `order_id` de la propia UP. Referencia ausente/otra entidad → global. |
| `customers`, `dentists`, `sites`, `users`, `staff_members`, `catalog_items`, `catalog_item_versions`, `production_lines`, `production_routes`, `route_nodes`, `stations`, `health_material_state`, `inventory_capture_corrections`, `event_resolutions`, `catalog_item_routing` | Dimensión compartida o fanout no probado → marca global y lector canónico hasta reconstrucción. |
| `charges`, `payment_applications`, `charge_credits`, `collection_decisions`, `collection_decision_reversals` | Cargo → `charges.order_id`; reverso → decisión → cargo. Resolver OLD y NEW; cargo/decisión ausente → global. Las cinco fuentes se ensayaron con comandos reales por separado. |

En las cinco fuentes económicas, un cargo conocido con `kind<>'orden'` no
afecta `COBRO_LATERAL` y se omite. Un cambio de tipo procesa OLD y NEW: el
lado que sea `orden` sí marca la orden. Referencia ausente queda global.

Son 43 tablas y 86 triggers experimentales (fila y TRUNCATE). Un TRUNCATE
siempre marca global por laboratorio. El trigger `SECURITY DEFINER` usa
`search_path=pg_catalog,pg_temp`, nombres calificados, sin SQL dinámico ni
payload económico en la marca. El borrador final identifica cada marca por
`(laboratory_id,instance_started,transaction_id,order_id)`. XID sirve como
identidad de igualdad, nunca como orden de commit ni watermark.
Un UPDATE registra ambos lados, por lo que también cubre cambio de relación.
El costo de DDL observado 58–152 ms en clon no representa locks de migración
en instalación viva ni mantenimiento de 86 triggers; revisar en despliegue.

## Certificado y fallback

La lectura abre RR, comprueba laboratorio y autorización del servidor, luego
validación durable de: los 86 triggers `ALWAYS`, definición/revisión de función
de marca, columnas/relfilenode de las 43 tablas, ACL de cola/hechos/versiones,
fingerprint de VIEW `inventory_pending_demand`, sello de reinicio y el
certificado D20 (`health_material_valid`). La app y el SQL de lectura deben
compartir una versión de contrato; despliegue mixto falla cerrado. Si
disparador o función se deshabilita y se restaura, el fingerprint anterior
**no** vuelve a ser válido: reconstrucción completa en RR + `ANALYZE` cuando
aplique, recertificación sólo tras comprobar cobertura. Las marcas globales,
más de 20 órdenes pendientes, una referencia no resoluble, DDL, reinicio,
falta de privilegio o error fuerzan lector canónico **antes** de responder.
El corte ya confirmado conserva sus refs/versiones cinco minutos.

La sonda de 86 triggers sólo verificó `unit_change_valid()` intacto,
deshabilitar un trigger, VIEW ALTER con rollback, RR vieja y reconciliación;
falta probar pérdida/restauración y reinicio para el certificado propio
completo. El certificado de 101 no es requisito lógico para Órdenes cuando
el propio cubre las 43 fuentes, pero la sonda aún debe demostrar cada DDL y
función material. No usar TTL de certificado ni la marca `health_changes`
global como sustituto de cobertura.

## Hechos, corte y permisos

`current` tiene una fila por orden y `version_id`; una tabla de versiones
públicas guarda RAW sin `order_amount`, `charge_id`, `charge_folio`,
`charge_amount`, `balance`, `due_date` ni `por_decidir`, y otra tabla privada
guarda sólo esos hechos económicos bajo el mismo `version_id`; `pending`
contiene las marcas de órdenes aún no reconciliadas. Un reconciliador reemplaza
`current`, inserta versión y elimina **sólo las marcas visibles que leyó** en
una transacción. Una marca nueva de otra transacción permanece; RR abierta
antes ve fila y marca anteriores, RR nueva ve ambas posteriores. En POST,
para hasta 20 dirty, leer puntualmente la fuente canónica, aplicar overlay,
filtrar y ordenar **claves** en SQL, guardar refs `(order_id,version_id,position)`
y resumen exacto; una versión puntual nueva se persiste en la misma RR del
corte. El GET obtiene sólo 50 RAW de las versiones referenciadas y los
proyecta para el actor autorizado, usando `today` congelado del corte. El
resolver consulta economía sólo si el actor conserva permiso después de la
validación del hash; otros perfiles nunca leen esa tabla para su página.

`paginaConsultaConResolver` común debe validar laboratorio, actor, hash de
permisos, TTL, recurso y cursor **antes** de invocar el resolver de 50 refs;
mantiene las respuestas 404/409 y summary/total. La tabla de refs no contiene
importes. La ACL impide acceso desde roles ajenos al servidor, pero
`innovatech_api` sirve perfiles con y sin economía: la autorización efectiva
del actor se aplica al resolver después del hash. La presencia de permiso SQL
de `innovatech_api` no sustituye esa comprobación.
El escritor común `guardarConsultaConReferencias` sigue pendiente de la 102:
debe insertar metadatos, hash, expiración y refs en una sola RR; `guardarConsulta`
actual exige bloques JSON y no puede guardar refs sin duplicar el contrato.
Retener versiones mientras cualquier ref vigente las use, y ejecutar GC con
FK/orden transaccional para no vaciar una página de cinco minutos.

Contrato propuesto tras confirmar la 102: `order_versions_public` tiene PK
`(laboratory_id,version_id bigint)`, `order_id`, clave de ordenación y RAW
público; `order_versions_economic` tiene la misma PK con FK `ON DELETE
CASCADE` hacia la pública y sólo hechos económicos. `order_current` apunta a
una versión por `(laboratory_id,order_id)`. El helper común guarda
`read_query_refs(...,version_id)`; Órdenes añade
`order_query_pins(laboratory_id,query_id,version_id)` con FK al corte común
`ON DELETE CASCADE` y FK a la versión pública `RESTRICT`. Los pins se insertan
en la misma transacción que las refs. El GET une refs→pins→versión pública,
y sólo con permiso económico efectivo une la privada. El GC elimina versiones
que no sean current ni tengan pin; las FK impiden que una carrera con un POST
quite una versión referenciada. Si el POST pierde una carrera de pin contra GC,
revierte su intento a SAVEPOINT y usa el lector canónico en la RR vigente.
`order_query_pins` necesita índice `(laboratory_id,version_id)` para el GC;
`order_current` uno equivalente para comprobar versiones vigentes.
No se guarda `order_id` ni importes en el registro genérico de refs.

El corte SQL filtra y ordena claves `(submitted_at,order_id,version_id)`; no
transfiere todos los RAW a Node. El resumen `counts` se calcula sobre el
conjunto operativo completo antes de filtros, como el lector actual;
`total` sobre los filtrados. `today` se calcula una vez con zona del
laboratorio en la RR y queda en el summary del corte, para que una página
posterior conserve el estado de cobranza de esa fecha. `hay_ordenes` prueba
también órdenes fuera de la ventana. `por-decidir` conserva la excepción
sin ventana. El overlay de hasta 20 marcas hace lectura puntual antes de
formar las claves; global, exceso o una fuente no certificada activan
fallback antes de guardar metadatos.

Instalación inicial: adquirir locks de escritura sobre las 43 fuentes en
orden fijo, instalar triggers, construir current/versiones y sello en la
misma transacción antes de liberar escrituras. Medir ese bloqueo en un clon
y programarlo como operación controlada; la DDL experimental de 58–152 ms
no incluye la reconstrucción. Recertificar después de una pérdida exige
reconstrucción completa bajo la misma barrera, nunca sólo volver a poner
`ENABLE ALWAYS`. Para el certificado, guardar huella de las 43 tablas,
86 triggers (incluidos argumentos, tipo y `xmin`), función de marca,
funciones materiales y VIEW, estructura/ACL de tablas propias, contrato de
app y `pg_postmaster_start_time()`. Comparar en cada nueva RR. Cualquier
diferencia falla cerrado y deja intactos los cortes históricos.

## Puertas pendientes

1. Instalación/reversión limpia y certificación de las 43 tablas, funciones,
   VIEW, D20, ACL, reinicio y pérdida/restauración, con base nueva e instalación
   sin semilla, después de la migración común.
2. Paridad HTTP de todos los filtros, resumen, todas las páginas, reloj,
   `por-decidir` fuera de ventana, dos perfiles económicos, revocación entre
   POST/GET, captura/corrección/cancelación y old RR. Gate apagado por defecto.
3. A/B/A de cinco minutos con primer productor y 20 actores, p95 HTTP ≤600 ms,
   RSS ≤512 MiB del proceso y latencia de escrituras sin regresión material.
   Lecturas locales de 20 actores sin HTTP fluctuaron entre ~176 y ~643 ms;
   ninguna aprueba esta puerta.
