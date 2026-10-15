# Sonda aislada de overlay acotado de Órdenes

2026-10-13. `p6-orders-overlay-prototype.mjs` corrió con el arnés aislado y
clon anual sintético; exit 0, base eliminada. No modifica rutas ni migraciones
del ERP. El gate de producto continúa apagado.

Instaló en el clon marcas transaccionales propias sobre `order_admin`,
`works`, `production_units`, `order_terminations` y
`catalog_item_routing`. Para las primeras cuatro resuelve `order_id`, incluso
cuando el trabajo no tiene UP; routing es global. El trigger sólo inserta
marca pendiente y no refresca hechos dentro de la escritura, evitando que
dos transacciones de negocio adquieran candados de órdenes opuestas en un
orden que sus triggers diferidos no pueden controlar. La lectura RR recupera
hasta 20 órdenes puntuales, combina sus RAW en SQL con el conjunto proyectado
y devuelve sólo la primera página y conteos. Marca global, más de 20 marcas o
certificado inválido → lector canónico. Reconciliar fila y quitar marca ocurre
en una sola transacción; no hay corte por watermark de XID.

Los triggers propios coexistieron con `unit_change_valid()=true`. La huella
de `inventory_pending_demand` basada en definición, revisión de regla y
opciones de vista detectó un `ALTER VIEW` experimental y volvió al valor
original tras rollback. Una RR abierta antes de un cambio de `order_admin`
conservó la página y resumen anteriores. Tras el commit, el overlay de una
marca coincidió con el lector completo. Otra RR abierta antes de reconciliar
conservó fila vieja y marca visible tras la reconciliación; una nueva RR vio
fila nueva sin marca. Se probó además marca de trabajo sin UP con nueva
`work_versions`, marca de UP mediante avance de revisión, fallback global por
routing y fallback al acumular 21 órdenes pendientes.

Sobre 4.089 filas iniciales, 20 lectores simultáneos de una orden pendiente
dieron p95 de 376,54 ms para certificado + VIEW + fuente puntual + página y
conteos SQL, sin HTTP ni autenticación. RSS adicional del proceso Node:
15.745.024 bytes. El cambio controlado de `order_admin` produjo 36.072
bytes de WAL, incluyendo 101, la marca propia y la escritura de negocio.
La cifra `overlay_order_ms=154,83` del JSON incluye un oráculo completo y
**no** mide sólo el overlay. No hay A/B/A de escritura, paridad de todos los
filtros ni estrés de cinco minutos.

El ensayo cubre cinco fuentes representativas, no las 36 de 101 ni todas las
dimensiones de Órdenes. La economía de la sonda separada refresca en commit;
una implementación final de marcas pendientes debe unificar ambas vías y
certificar también Cobro, routing, terminaciones, vista, autorizaciones y
retención de refs de cinco minutos. Si una fuente no está cubierta, el gate
debe permanecer apagado; `unit_change_valid()` por sí solo no acredita
Órdenes. La consulta de marcas pendientes usa clave `(laboratory_id,order_id)`
y `LIMIT 21`, evitando un barrido de historial por lectura.

## Ampliación experimental a 43 tablas

Se amplió **sólo el script de sonda** a las 36 tablas de la migración 101 y
las siete fuentes adicionales de Órdenes: terminaciones, routing y cinco
tablas económicas. El script verificó las 43 clases en `pg_class` antes de
crear 86 triggers propios (fila y TRUNCATE por tabla). La instalación de esos
triggers tardó 57,66–73,32 ms en tres clones; no mide tiempo de migración
completa, bloqueo de DDL ni mantenimiento operativo. `unit_change_valid()`
continuó verdadero, y el certificado propio detectó deshabilitar un trigger;
la huella de la vista detectó DDL. Se conservaron paridad de overlay con una
marca, RR vieja, reconciliación atómica, trabajo sin UP y respaldos por global
y exceso. **No** se ha demostrado que todos los cambios de las 43 tablas
resuelvan la orden correcta ni el costo de captura/corrección/cancelación.

Una corrida con 20 lectores dio p95 de **614,24 ms sólo en el overlay**, sin
HTTP; una repetición instrumentada dio 477,23 ms. Fases p95 de esa segunda
corrida: certificado 101 171,8 ms, certificado propio 92,58, vista 4,46,
marcas 3,54, fuente puntual 194,88, página 86,7 y conteos 95,1. Son p95
por fase bajo contención, no duraciones exclusivas sumables. La variación
entre clones impide declarar verde con una sola réplica.

Al comparar tres olas de 20 lectores en un clon, con 101 / sin 101 / con 101
resultó 642,91 / 320,03 / 255,69 ms. En otro clon, sin 101 / con 101 /
sin 101 resultó 423,53 / 303,73 / 210,88 ms. El calentamiento domina la
comparación: quitar 101 en Órdenes puede ser semánticamente válido cuando
el certificado propio cubre todas las fuentes, pero esas olas **no** aíslan
su beneficio causal ni acreditan p95 HTTP. El certificado propio se amplió
para incluir columnas de las 43 tablas; todavía falta certificar las
funciones materiales y demostrar pérdida/restauración/reinicio para el
conjunto completo.

En A/B/A local de 20 `UPDATE order_admin` por fase, con el trigger propio
desactivado / activo / desactivado, el p95 de transacción fue aproximadamente
1,04 / 1,32 / 1,08 ms en una corrida, y el WAL total 23,6 / 48,7 / 27,0 KB.
La sobrecarga observada ronda 1 KB por UPDATE; no representa una captura
completa. En otra corrida los p95 fluctuaron y no sustentan una diferencia
estable de latencia. La marca económica, el fanout global y el costo de
certificación/retroceso todavía impiden una migración de producto.

## Ciclo de negocio y consulta combinada

Una sonda posterior ejecutó mediante los helpers HTTP reales del ERP captura,
procesamiento de eventos, devolución para corrección, corrección de cabecera
y cancelación en tres órdenes sintéticas distintas. Alternó los 43 triggers
propios apagados / encendidos / apagados, conservando los de 101. Con los
triggers encendidos, captura, corrección y cancelación dejaron exactamente
una marca de orden y ninguna marca global en la cola al observar cada etapa;
las peticiones terminaron correctamente. Los tiempos de helper en ms fueron:
captura 120,62 / 86,24 / 36,72; corrección 39,93 / 46,96 / 28,25;
cancelación 39,39 / 27,38 / 26,03. El calentamiento y tres órdenes distintas
impiden atribuir esas diferencias al trigger. El WAL también osciló entre
modos por estado de páginas; no se usa como estimación estable. No se midió
todavía la cola bajo captura de 20 actores ni el costo en producción real.

En el mismo clon, una consulta que materializa las 4 079 filas una vez para
obtener página y conteos juntos conservó paridad profunda, pero fue peor que
dos SELECT separados: olas alternadas de 20 lectores sin 101 dieron p95
375,26 / **415,89** / 175,65 / **309,15** ms (separado / combinado /
separado / combinado). Las dos olas combinadas tardaron más aun después de
calentar la base; se descarta ese SQL para el candidato. Todos esos tiempos
son internos, sin HTTP GET ni autorización, y no aprueban el SLA de 600 ms.
