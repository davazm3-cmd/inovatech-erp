# P6 Consumo: contrato para convertir la sonda en candidato

> **Nota (2026-11-26):** las cifras de memoria de este documento (512 MiB, 1,25 GiB, `VmHWM` como puerta) son
> históricas. Desde el 2026-11-18 no hay tope de memoria ni de CPU: la memoria se mide e informa, no reprueba (David;
> D-A3 en [ERP-DECISIONES-PENDIENTES.md](ERP-DECISIONES-PENDIENTES.md)).

Estado 2026-10-13: **prototipo de lectura, no candidato**. El corte HTTP sigue
reconstruyendo las 9 061 UP y sus materiales en la ventana predeterminada;
su p95 de Railway fue 6 345 ms frente a 1 000 ms. La sonda de hechos
estáticos dio 59,73 ms p95 local para 20 lecturas concurrentes de página,
resumen y lotes, pero construyó los hechos desde el canónico y no incluyó
escrituras ni autorización.

## Vertical mínimo

1. Mantener hechos privados por `(laboratory_id, unit_id)` y
   `(laboratory_id, work_id)` para **todo** el alcance, con versiones
   inmutables mientras existan cortes que las referencian. Guardar una fila
   de material por trabajo/artículo y contribuciones monetarias exactas; la
   suma del costo de trabajo se replica por UP sólo al componer los KPI,
   porque así lo hace el productor vigente. `count(DISTINCT lot_id)` se
   calcula sobre hechos por trabajo/lote, sin duplicar lotes compartidos.
2. El POST abre una RR, lee método de costeo y permisos, fija reloj y filtro,
   obtiene resumen y referencias ordenadas desde los hechos y persiste un
   corte de cinco minutos. El GET consulta como máximo 50 versiones. Un
   helper común debe validar actor, laboratorio, hash de autorización,
   expiración y cursor antes de leer refs.
3. Las escrituras de API publican filas afectadas **antes del COMMIT**,
   dentro de la transacción del negocio; un replay idempotente no refresca.
   Resolver marcas de unidad, trabajo y orden de la migración 101 sin
   `unit_change_relevant`: esta función excluye trabajo/orden sin UP, que
   pueden incorporarse después. El lector necesita detectar marcas visibles
   no consumidas y commits tardíos sin usar el mayor XID como orden de commit.
4. `skus` y `stock_lots` pueden cambiar nombre/código en muchas filas;
   son invalidaciones globales hasta probar un fanout acotado. Una edición
   real de SKU cambió `sku_name` con **cero marcas 101**. Las fuentes fuera
   de 101, las vistas `inventory_consumptions_net`, la función
   `inventory_material_charges`, instantáneas de costo, método vigente y
   cambios de DDL requieren cobertura/certificado propio. Una marca global,
   trigger faltante o estado sin certificar manda al canónico en el primer
   GET posterior al commit; no hay TTL de obsolescencia.
5. Separar las filas públicas de los hechos/versiones de costo en tablas
   privadas; unir costo sólo tras comprobar `inventario.costos` y leer el
   ajuste `inventario.costeo` en la misma RR. La sonda igualó primera página,
   KPI, estaciones y lotes para los tres métodos y sin método; resta paridad
   HTTP tras escrituras concurrentes. El perfil
   sin permiso no debe recibir importes ni deducirlos de resumen, filtros,
   cursores o referencias compartidas. Revocar el permiso entre POST y GET
   invalida el corte como hoy.

## Cobertura de las fuentes que usa este corte

El SQL de `consumoPorUP` lee `production_units`, `order_admin`, `works`,
`work_versions`, `catalog_items`, `catalog_item_versions`, `stations`,
`reworks`, `stock_reservations`, `inventory_delivery_custody` e
`inventory_consumptions`; esas tablas tienen marca en 101. También lee
`inventory_capture_corrections`, cuya marca 101 es global. La marca no
contiene el resultado proyectado y el refrescador debe resolver todas las
claves OLD/NEW, incluso trabajos que aún no tienen UP.

El mismo SQL depende de `stock_movements`, `inventory_custody_entries`,
`skus`, `stock_lots`, `inventory_movement_cost_snapshots`, `settings_current` y
`settings_versions`, que **no** figuran
entre las fuentes de 101. `inventory_consumptions_net` es una vista sobre
consumos y correcciones; `inventory_material_charges` usa además entradas de
custodia, entregas e instantáneas de costo. Por eso una edición de SKU pudo
cambiar el nombre presentado con cero marcas 101. Hasta que exista una marca
certificada para estas fuentes, el fast path debe permanecer apagado o caer
al lector canónico ante cualquier lectura cuya frescura no pueda probarse.
Los cambios de método en `inventario.costeo` (versiones de ajustes) también
deben invalidar los hechos monetarios; una instantánea por método sólo sirve
si el corte fija el método en su misma RR.

Las marcas de 101 son append-only; consultar todos sus XID con un anti-join
en cada corte puede costar más que el lector actual. La cobertura deberá usar
una cola acotada o reconciliación con instantánea que soporte commits tardíos,
medida con historial grande; no se acepta `MAX(transaction_id)` como orden de
commit. El borrador de siete triggers sólo prueba captura de fuentes y no
resuelve todavía esa consulta ni el certificado.

## Puerta antes de migración

Comparar JSON completo, todas las páginas, resumen, lotes, estaciones y
orden del corte canónico para `activas`/`todas`, ventanas, búsqueda, con y
sin costos, y cada método configurado. Repetir tras consumo directo,
custodia, pérdida, corrección, incorporación/cancelación, SKU/lote y cambio
de método; probar RR antigua, commits inversos, rollback, reinicio, DDL,
trigger deshabilitado/reactivado y limpieza de cortes. Medir por separado
latencia/WAL de cada escritura, disco estable, RSS y p95 HTTP de primera
lectura y oleada mixta. La salida local de 59,73 ms no reemplaza la puerta
de 1 000 ms HTTP ni el límite de RSS de 512 MiB.
