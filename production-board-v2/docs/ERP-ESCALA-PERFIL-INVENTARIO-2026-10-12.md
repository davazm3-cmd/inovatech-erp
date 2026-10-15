# Perfil de auditoría de Inventarios en Salud — 12 de octubre de 2026

## Alcance y oráculo

Se midió una ronda fría de 20 sesiones sintéticas y 60 segundos de lecturas posteriores a un ciclo de captura, corrección y cancelación. El arnés `dev/erp/entorno-prueba.mjs` creó y eliminó la base desechable `innovatech_erp_local_test_p7_invchecks_20261012`, clonada de `innovatech_erp_local_test_p5_anual_compacto`. PostgreSQL tuvo cuota de 2 CPU y 3 GiB. La revisión de la sonda experimental fue `78f74fbed256ddf10ec297497420dff7187da30b`; no está integrada en el producto.

La sonda `ERP_PERFIL_FASES=1` registró únicamente el código fijo de cada comprobación y el tiempo de su consulta desde que una de las dos colas la entregó al cliente PostgreSQL hasta su respuesta. Una prueba pura confirmó que dos consultas encoladas conservan sus códigos respectivos. El oráculo funcional del ensayo fue el arnés existente: no hubo errores de medición ni errores HTTP; el ciclo de escritura respondió 201/200/200 y quedó visible. **No se hizo comparación de cuerpos HTTP ni A/B de una modificación SQL**, por lo que el perfil no acredita paridad de un candidato.

Evidencia local: `/private/tmp/inovatech-p7-invchecks-20261012.json`, su `.json.api.log` y `/private/tmp/inovatech-p7-invchecks-20261012.resumen.json`. La corrida terminó con código 1 por límites de latencia incumplidos, incluidos Salud, Órdenes y Consumo; el clon se eliminó al finalizar.

## Tiempos de las consultas de auditoría

| Comprobación | Primera ronda fría | Segunda oleada tras escritura |
| --- | ---: | ---: |
| `CARGOS_MATERIAL` | 589 ms | 277 ms |
| `CUSTODIA_BITACORA` | 298 ms | 197 ms |
| `SALDO_CRONOLOGICO` | 223 ms | 197 ms |
| `RESERVA_ATENDIDA` | 292 ms | 148 ms |
| `COSTO_CARGOS` | 192 ms | 117 ms |
| `OPERACION_SIN_BITACORA` | 179 ms | 109 ms |

La auditoría completa de Inventarios tardó 1 365 ms en frío y 802 ms en la segunda oleada. La suma de las consultas medidas en esa oleada fue aproximadamente 1 536 ms, repartida entre dos conexiones. La cercanía entre 802 ms reales y 768 ms como mínimo aritmético para dos carriles sugiere que la espera en la cola de la aplicación aporta poco al total; es una inferencia de una sola muestra, no un perfil de CPU ni un `EXPLAIN` por comprobación.

## Conclusión

En la segunda oleada ninguna consulta aislada alcanzó 500 ms. `CARGOS_MATERIAL` y `COSTO_CARGOS` vuelven a calcular cargos mediante `inventory_material_charges`, pero eliminar ese trabajo requiere demostrar equivalencia de cantidades, costos, permisos y snapshot en una consulta o proyección compartida. Las comprobaciones de libro cronológico y bitácora tienen reglas distintas. Con esta evidencia no hay un parche acotado cuya ganancia material y paridad exacta estén demostradas. Las sondas permanecen solo en el worktree experimental; no se propone migración ni cambio de producto a partir de esta corrida.
