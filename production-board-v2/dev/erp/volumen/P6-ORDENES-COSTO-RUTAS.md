# Costo comparado de los caminos para Órdenes

2026-10-13. Evidencia de la fuente SQL en clon anual desechable
`p6_orders_plan`, con `EXPLAIN (ANALYZE,BUFFERS,FORMAT JSON)` y plan genérico
del `fullSql` vigente de `tablero-ordenes.js` (D20, 60 días y
`por-decidir`). La base se eliminó tras exit 0. Sin cambios de producto.

La fuente devolvió 4 085 filas. `Execution Time` fue 682,56 ms en la primera
lectura y 227,25 ms en la segunda; `Planning Time` 19,91 y 4,29 ms. El CTE de
trabajos recorrió 24 425 filas base para 4 857 trabajos y el plan frío leyó
14 140 bloques compartidos, sin derrame temporal. El SQL ya agrupa trabajos,
materiales y unidades por orden; reducir una subconsulta no elimina los otros
conjuntos ni el costo de filtrar, compactar y guardar el corte.

El perfil anterior de primera oleada mixta, archivo
`/private/tmp/inovatech-p7-sql-fases-20261012.json.api-memoria.json`, contiene
20 cortes de Órdenes: **sólo uno** ejecutó la fuente completa (435,82 ms de
cliente SQL). Los otros 19 tuvieron cálculo de 676–761 ms, con 649–678 ms
fuera de SQL. Esa porción incluye espera del productor/cache y trabajo Node;
no es CPU exclusiva. `guardar_items` tardó 55,85–382,83 ms de cliente SQL;
reserva a commit tardó 769–1 188 ms. Por tanto, optimizar únicamente el SQL
del productor no resuelve a esos 19 seguidores. Compartir bloques durables
podría ahorrar copias de hasta ~383 ms en seguidores, pero conserva la espera
del primer productor y su lectura fría. La puerta actual exige 600 ms p95
HTTP, y con menos de 20 muestras por ruta su p95 de rango es el máximo.

Comparación para decidir implementación:

| Camino | Trabajo que elimina | Límite demostrado |
| --- | --- | --- |
| Índices/CTE sobre lector actual | Parte de la fuente del primer corte | 19/20 no ejecutaron esa fuente y aun tardaron 769–1 188 ms antes de HTTP. |
| Bloques durables compartidos | Persistencia repetida de seguidores | La espera del productor fue 649–678 ms fuera de SQL; no cierra 600 ms por sí solo. |
| Leer 101 por anti-join directo | Triggers propios en 36 fuentes | Con 100k marcas y 20 lectores, sólo esa consulta dio p95 789,84 ms, sin HTTP. |
| Proyección por orden + cola pendiente acotada + refs | Reconstrucción y serialización global por corte | Falta medir 43 fuentes/86 triggers propios, captura/corrección/cancelación, HTTP/autorización y cinco minutos. |

Los números provienen de corridas distintas, así que no se suman como un
presupuesto causal. El criterio de avance es que la primera lectura tras una
escritura y los seguidores cumplan 600 ms HTTP en A/B/A comparable, además de
paridad exacta, RSS y latencia de escritura aceptable. La proyección sólo es
candidata si sus 86 triggers, certificado y fallback no trasladan el problema
al commit ni obligan al respaldo canónico con frecuencia material.
