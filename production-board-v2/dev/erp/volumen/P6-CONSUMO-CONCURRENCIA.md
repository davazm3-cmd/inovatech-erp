# Consumo: lectura concurrente de hechos estáticos

2026-10-13. `p6-consumption-concurrent-prototype.mjs` se ejecutó con Node
22.23.3, `pg` 8.23.0 y PostgreSQL 18 mediante `entorno-prueba.mjs` sobre un
clon desechable de `innovatech_erp_local_test_p5_anual_compacto`. La base
`p6_consumption_concurrent` fue eliminada al terminar (exit 0). El script
extrajo las plantillas SQL del commit `a99dd4b`, construyó hechos privados
desde el lector canónico y comparó la primera página, KPI, estaciones y lotes
en una instantánea `REPEATABLE READ`.

La prueba estática incluyó 9 061 UP, 9 061 trabajos, 9 937 materiales y 89
lotes. La tabla de hechos con índices ocupó 13 893 632 B. Construir los
hechos de UP y trabajo tomó 195,93 y 97,61 ms, y la contribución monetaria
61,19 ms; estos costos de backfill quedan fuera de la lectura. La primera
página tardó 2,54 ms y el resumen 5,95 ms en una lectura secuencial local.

Después del backfill, veinte clientes PostgreSQL abrieron transacciones RR
de solo lectura al mismo tiempo. Cada uno leyó y comparó página de 50,
resumen y número de lotes. Todas las comparaciones pasaron. El p95 por
solicitud compuesta fue **59,73 ms**, máximo 59,92 ms y pared total de la
oleada 80,41 ms. El RSS del proceso de la sonda pasó de 142 295 040 a
150 945 792 B; no representa el RSS de la API.

Esta medición acredita únicamente la lectura de hechos ya construidos para
la ventana y visibilidad de costos predeterminadas. No incluye HTTP,
autorización, creación/persistencia de cortes de cinco minutos, filtros
alternos, otras ventanas, actualización tras escritura, invalidación por SKU,
DDL, commits inversos ni carga mixta con Salud/Órdenes/Producción. No es una
medición de p95 del producto ni habilita el fast path. La brecha de marca
tras renombrar SKU y la cobertura pendiente están descritas en
`P6-CONSUMO-PROTOTIPO.md`.

Antes de cambiar SQL o esquemas se consultaron las versiones instaladas y
Context7 para PostgreSQL 18 y node-postgres. Su contrato exige usar el mismo
cliente en una transacción; los veinte clientes de la sonda mantuvieron cada
uno sus tres consultas en su propia RR.

## Paridad de métodos de costo

La misma sonda se amplió para comparar la primera página completa tras
reconstruir los hechos privados en la instantánea RR con `estandar`,
`identificado_por_lote` y sin método; las tres comparaciones profundas pasaron,
además de `promedio_ponderado`. El caso sin método mantuvo `cost: null` y
costos de material nulos. Una segunda repetición también comparó
`ups_con_material`, costo total, en proceso y de retrabajo para cada método
configurado; todos coincidieron. La comparación de `ups_con_material` sin
método se corrigió para exigir el `null` público del endpoint, en lugar del
cero interno. La repetición final pasó para los cuatro estados de costeo:
primera página profunda, KPI, estaciones y lotes. Falta comprobarlo a través
de HTTP y bajo escrituras concurrentes.

Esta repetición terminó exit 0 y eliminó la base. Coincidió temporalmente con
una suite HTTP de Órdenes en otra base del mismo PostgreSQL. Por ello los
416,72 ms p95 de veinte lecturas de la primera repetición son sólo dato
diagnóstico bajo contención y **no** reemplazan los 59,73 ms de la corrida
anterior ni acreditan rendimiento. La segunda repetición sin esa suite
simultánea dio 282,15 ms p95 tras tres actualizaciones masivas de hechos; el
estado de caché y la acumulación de versiones muertas impiden compararla
directamente con la primera corrida estática. La tabla temporal llegó a
34 193 408 B tras actualizar los hechos; ese tamaño incluye versiones muertas
no aspiradas y no estima el almacenamiento estable del producto.
