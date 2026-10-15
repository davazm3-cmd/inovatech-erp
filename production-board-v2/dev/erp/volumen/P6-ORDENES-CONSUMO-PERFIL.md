# Diagnóstico aislado de las fuentes de Órdenes y Consumo

2026-10-13. Sonda: `p6-ordenes-consumo-probe.mjs`. Se ejecutó con Node 22 y
`entorno-prueba.mjs --caso p6_oc_probe --sin-servidores` → `clonar-evidencia.mjs`
desde `innovatech_erp_local_test_p5_anual_compacto`. La copia tuvo migraciones
hasta 101 y `ANALYZE`; el arnés eliminó la copia al terminar (exit 0). Todas las
consultas de la sonda estuvieron en una transacción `REPEATABLE READ READ ONLY`.

Volumen del clon: 126 814 UP, 26 036 órdenes; la ventana operativa predeterminada
de Consumo incluyó 9 061 trabajos y la ventana de 60 días de Órdenes, 4 118
órdenes. `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)` midió, en **una ejecución**:

| Consulta reducida | Filas de fuente | SQL (`Execution Time`) | Observación |
| --- | ---: | ---: | --- |
| `inventory_material_charges` con `work_id=ANY` y suma de costo | 8 841 | 259,9 ms | 7 710 bloques leídos; escanea 137 605 `inventory_custody_entries` antes de elegir los trabajos. |
| Misma función, todo el laboratorio, con suma de costo | 137 609 | 151,9 ms | Derramó 1 926 bloques temporales; se ejecutó después de la consulta anterior. |
| Alcance de órdenes con ventana de 60 días | 4 118 | 9,9 ms | Solo selecciona IDs; omite las uniones, agregados y JSON del productor real. |

La primera versión de la sonda usó `count(*)` sobre cargos y dio 71,4 ms.
Ese número **no mide el costo**: PostgreSQL omitió computar `unit_cost`.
Por eso la versión conservada exige `sum(quantity*unit_cost)`. El segundo
ensayo también se beneficia de caché calentada por el primero; no es A/B.

Las trazas HTTP existentes del entorno Railway dieron productores de Órdenes
de 2,65–3,07 s, con SQL de fuente de 1,50–2,09 s; Consumo 3,41–3,46 s,
dominado por SQL de unidades y materiales. Preparar bloques en Consumo no
superó 133 ms. La sonda local confirma que el simple predicado de ventana
no explica esos p95: hay que perfilar la **consulta completa** y los agregados
antes de seleccionar un índice o una proyección. No se modificó código de
producto ni se atribuyó ganancia a una optimización sin medirla.

## Fuente SQL completa y dos reescrituras de Órdenes

`p6-ordenes-consumo-full-probe.mjs` extrae las plantillas SQL del código bajo
prueba, ejecuta `EXPLAIN (ANALYZE, BUFFERS)` y después lee las filas con `pg`.
Usó otra copia desechable con la misma preparación y una sola instantánea
`REPEATABLE READ READ ONLY`. No imprimió filtros, IDs ni filas. El método de
costo del diagnóstico fue `promedio_ponderado`; la proyección D20 era válida.

| Fase completa | Filas / JSON | EXPLAIN primera corrida | `pg` posterior |
| --- | ---: | ---: | ---: |
| Órdenes | 4 116 / 7,75 MB | 757,7 ms | 220,5 ms |
| Consumo: unidades | 9 061 / 4,32 MB | 701,1 ms | 264,2 ms |
| Consumo: materiales y KPI | 1 / 4,66 MB | 412,6 ms | 313,7 ms |
| Consumo: lotes | 1 / 10 B | 10,8 ms | 14,7 ms |

El plan de Órdenes dedicó hasta 402,8 ms al CTE `corte_materiales` en la
primera corrida; un `Nested Loop` consultó `health_material_facts` 4 575 veces.
El plan de unidades de Consumo llamó al agregado de estado de material por
cada una de 9 061 UP. Los tiempos `EXPLAIN` y `pg` no son la misma ejecución;
la segunda lectura se beneficia de caché de PostgreSQL. Tampoco incluyen
autorización, caché del API, filtros JavaScript, compresión ni persistencia.

Se probó reemplazar la lectura puntual de `health_material_facts` en Órdenes
por dos CTE materializadas: B con todos los facts del laboratorio, C solo con
los relevantes para reservas de órdenes abiertas. En una misma instantánea,
las dos devolvieron **4 116/4 116 filas fuente con JSON exacto**, tras ordenar
por `__order_position`. `EXPLAIN` en un clon nuevo, secuencia A1/B/A2/C/A3:

| Consulta | Ejecución | Bloques temporales escritos |
| --- | ---: | ---: |
| Control A1 | 421,0 ms | 0 |
| B, todos los facts | 173,5 ms | 1 073 |
| Control A2 | 129,9 ms | 0 |
| C, facts relevantes | 126,3 ms | 0 |
| Control A3 | 120,9 ms | 0 |

B parece mejorar frente al primer control frío, pero empeora el control
caliente y derrama a disco. C tampoco supera el control caliente de forma
reproducible. Por eso **no se cambió el SQL del producto**. La paridad aquí
es de fuente cruda, no de filtros, permisos, resumen y páginas públicas.
Una solución de P6 para estas rutas aún necesita evitar reconstruir esos
conjuntos completos en cada primera lectura, con cobertura transaccional
específica y medición HTTP/RSS A/B/A antes de integrarse.

## Proyección estática y fuente puntual por orden

`p6-orders-projection-static.mjs` creó `p6_orders_probe.facts` únicamente en
otra copia desechable. Guardó cada fila fuente con orden y JSONB, y leyó
resumen y páginas mediante SQL. Hubo paridad profunda de **4 114/4 114** filas
fuente, conteos y las primeras dos páginas de 50, en el mismo snapshot RR.
El backfill por conjunto tardó 258,8 ms y la tabla con índices midió 8,72 MB;
el contador WAL avanzó 4,06 MB durante ese tramo. La lectura completa de la
proyección tardó 73,4 ms, el resumen 6,5 ms y las páginas 0,85/0,80 ms.
Hubo un intento concurrente de clonado de otra sonda al inicio: estos tiempos
son **orientativos**, no A/B limpio ni p95 HTTP. La copia fue eliminada.

`p6-orders-point-probe.mjs` restringió `corte_ordenes` y el SELECT final por
`order_id`. Comparó cada fila puntual con la fuente completa en una sola
instantánea: **4 113/4 113** iguales al omitir `__order_position`, cuyo valor
solo tiene sentido en el conjunto; entre ellas hubo **297 órdenes sin UP**.
Las 4 113 lecturas secuenciales calientes dieron p50 0,46 ms, p95 1,24 ms,
máximo 11,22 ms y 2,37 s acumulados. Es una fuente apta para probar refresco
de las órdenes afectadas, pero aún no acredita su publicación transaccional.

La tabla del experimento usa `sort_position` de un conjunto, que cambia si se
captura una orden más reciente. Para el diseño incremental hay que guardar
`submitted_at` y `order_id` como clave de orden y cursor; los conteos se
actualizan con la fila sustituida. El índice y los límites de ventana deben
usar el reloj de la solicitud. Faltan paridad de filtros y autorizaciones,
escrituras reales, commits inversos, pérdida de cobertura, reinicio, WAL de
refresco y tiempo HTTP/RSS. No se creó una migración ni se activó el lector.

## Escrituras reales y cardinalidad de dependencias

`p6-orders-write-cycle.mjs` usó la API real en otra copia anual aislada:
captura, devolución para revisión, corrección y cancelación de una orden
sintética **sin UP**. Después de cada commit de negocio comparó la fuente
completa, la fuente restringida por orden y una fila JSONB de proyección de
ensayo. La actualización de la proyección ocurrió en una **transacción
posterior**, por lo que prueba paridad y costo, pero no frescura atómica.
El arnés eliminó la base al terminar con exit 0.

| Escritura | Fuente completa | Fuente puntual | Upsert de ensayo | WAL del upsert |
| --- | ---: | ---: | ---: | ---: |
| Captura | 526,0 ms | 5,62 ms | 3,78 ms | 2 496 B |
| Revisión | 169,3 ms | 4,53 ms | 3,97 ms | 1 416 B |
| Corrección | 132,6 ms | 6,00 ms | 5,01 ms | 1 488 B |
| Cancelación | 127,2 ms | 4,07 ms | 2,84 ms | 1 520 B |

Las cuatro comparaciones fueron idénticas omitiendo `__order_position`, que
depende del conjunto. Hubo marcas `unit_changes` de orden y trabajo en las
cuatro etapas, pero `unit_change_relevant(...)` fue falso en todas al no
existir UP. Por tanto, la cobertura de la migración 101 **no certifica** la
frescura de Órdenes. Estos tiempos son secuenciales en el clon local, no p95
HTTP ni impacto en latencia de escritura con refresco dentro de su commit.

`p6-orders-dependencies-probe.mjs` midió fanout por clave de dependencia en
otra copia anual, RR solo lectura. La base se eliminó con exit 0. Su alcance
incluye las 26 036 órdenes, no solo la ventana predeterminada; así cuantifica
el costo máximo de mantener una proyección durable de todas las órdenes.

| Dependencia modificada | Claves | Órdenes/filas asociadas | Máximo por clave | p95 por clave |
| --- | ---: | ---: | ---: | ---: |
| Dentista solicitante | 10 | 26 036 | 4 603 | 4 603 |
| Cliente | 7 | 26 036 | 4 603 | 4 603 |
| Sede de orden | 4 | 26 036 | 26 005 | 26 005 |
| Variante de catálogo | 17 | 110 091 | 9 811 | 9 811 |
| Estación de UP | 7 | 25 505 | 24 336 | 24 336 |
| Trabajo de orden | 26 036 | 132 073 | 7 | 7 |
| Hecho material de trabajo | 26 034 | 144 000 | 12 | 9 |

Los totales de variante y material son asociaciones, no órdenes distintas:
pueden existir varios trabajos o hechos por orden. El p95 de claves pequeñas
equivale casi al máximo y no representa distribución de escrituras. El dato
decisivo es el fanout: refrescar sincrónicamente miles de órdenes por cambio
de sede/estación no es una política segura para latencia de escritura.

## Contrato propuesto y decisión de integración

Una proyección viable mantendría una fila actual por `(laboratory_id,order_id)`
con hechos independientes del reloj y clave de orden `(submitted_at DESC,
order_id ASC)`. La solicitud RR filtraría la ventana con su propio reloj y
zona, calcularía los agregados y paginaría desde filas proyectadas. Las
marcas específicas de Órdenes tendrían que abarcar tanto altas sin UP como
hechos de producción, materiales, cobranza, demanda y terminaciones. Una
captura/corrección/cancelación refrescaría su orden en la **misma transacción**
que confirma el negocio. Un cambio compartido con fanout alto invalidaría
la proyección y obligaría al lector canónico hasta reconstrucción certificada.

La tabla de filas actuales podría usar MVCC de PostgreSQL: una lectura RR
iniciada antes del commit vería las versiones anteriores, y otra iniciada
después vería las nuevas. Esto elimina la necesidad de usar XID como orden de
commit. Los cortes de cinco minutos ya persisten sus bloques de página: una
página posterior lee el corte histórico y no necesita versiones antiguas de
la proyección. **Esta propiedad todavía es diseño, no prueba de integración**;
faltan ensayo de commits inversos, rollback, reinicio y revocación de permisos.

No se creó migración ni lector alterno. Antes hay que cerrar el mapa de
dependencias por tabla y probar que el refresco se ejecuta después de todos
los efectos de los triggers diferidos de negocio; hay constraints diferidas
en Órdenes y Cobranza. Hay que demostrar invalidación por cambios de sede,
catálogo y estación, así como por DDL/trigger faltante; de otro modo el lector
podría servir filas obsoletas. La búsqueda textual de Órdenes usa normalización
Unicode en JavaScript, y una variante SQL necesita paridad exacta o respaldo
canónico para ese filtro. Finalmente se requieren paridad de respuesta pública
completa, permisos, HTTP p95, RSS y A/B/A en carga aislada. Con esos huecos,
integrar ahora una proyección sería prematuro aunque su fila puntual sea
barata. Consumo tampoco tiene aquí una reescritura estructural acreditada.
