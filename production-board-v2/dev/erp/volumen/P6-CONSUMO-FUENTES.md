# Consumo: cobertura experimental de siete fuentes omitidas por 101

2026-10-13. `p6-consumption-source-draft.sql` y
`p6-consumption-source-probe.mjs` se ejecutaron mediante `entorno-prueba.mjs`
en un clon anual sintético marcado, PostgreSQL 18 y Node 22.23.3. La primera
corrida encontró que PostgreSQL no ofrece `min(uuid)`; se corrigió a
`min(uuid::text)::uuid` y la segunda terminó exit 0. Ambas bases se eliminaron.

La instalación experimental creó 14 triggers `ENABLE ALWAYS` sobre siete
fuentes que 101 no cubre; tardó 18,01 ms bajo el clon. Una edición de nombre
de SKU produjo una marca global nueva mientras 101 produjo cero. Un UPDATE de
un lote usado por más de un trabajo también produjo una marca global. El
desmontaje quitó los 14 triggers (2,07 ms) y `unit_change_valid()` siguió
verdadero. Todas las ediciones de la sonda fueron revertidas.

La función intenta acotar cambios de movimientos y snapshots a trabajos
ligados a consumo o custodia; una relación futura queda cubierta por 101 al
crearse. Un lote recién insertado no tiene dependientes y no genera marca;
un lote ya usado por varios trabajos genera global. Los cambios de ajustes
sólo cuentan para `inventario.costeo`. Estas reglas necesitan pruebas de
captura/corrección/cancelación, snapshots antes/después de asociación y
commits concurrentes. Falta además certificar estructura, vistas, funciones,
triggers y permisos; publicar versiones en la transacción; resolver la cola
histórica de 101 sin anti-join costoso; medir escrituras y almacenamiento.

Por ello el borrador no es migración de producto ni habilita el fast path.
Los tiempos de instalación y desmontaje coincidieron parcialmente con una
suite funcional de Producción en otra base del mismo PostgreSQL y no son
mediciones de rendimiento comparables.
