# Lectura directa de marcas 101 para Órdenes

2026-10-13. Sonda `p6-orders-101-antijoin-probe.mjs` en clon anual descartable
`p6_orders_101`; el arnés eliminó la base. No hay cambios de producto. El
origen anual se generó antes de 101 y no tenía marcas, así que la sonda insertó
100 000 marcas sintéticas del mismo `instance_started`, repartidas entre 1 000
transacciones y ámbitos orden/trabajo/UP. Se copió ese historial a una tabla
privada de marcas consumidas en la misma instantánea que las 4 085 filas
canónicas iniciales. `unit_change_valid()` siguió verdadero. El GET usa
anti-join por las cinco columnas de la clave, sin watermark de XID; así no
confunde orden de asignación con orden de commit.

| Fase | Medición local |
| --- | ---: |
| Insertar 100 000 marcas sintéticas | 1 446,48 ms, fuera del GET |
| Backfill de consumidas | 117,38 ms, fuera del GET |
| `ANALYZE` de ambas tablas tras backfill | 47,89 ms, fuera del GET |
| Anti-join caliente, 0 pendientes | 30,66 ms, `EXPLAIN ANALYZE BUFFERS` |
| Anti-join caliente, 1 pendiente | 24,39 ms, `EXPLAIN ANALYZE BUFFERS` |
| 20 lectores simultáneos, sólo anti-join | p95 789,84 ms |
| Espacio de `consumed` / `unit_changes` | 18 161 664 / 29 794 304 bytes |

Con `work_mem=4MB`, PostgreSQL eligió Hash Anti Join y escaneó las dos tablas
tras `ANALYZE`; no hay acceso acotado por cambio nuevo. Sin estadísticas
actualizadas, estimó dos filas y eligió Nested Loop Anti con `Materialize`:
dos ensayos agotaron `statement_timeout=120s` en la primera lectura sin marca
pendiente. Por ello una instalación/reconstrucción tendría que ejecutar
`ANALYZE` antes de certificar. La sonda confirmó lectura RR antigua y consumo
atómico de marca/fila, pero el p95 de 789,84 ms ya excede los 600 ms del POST
HTTP completo de Órdenes. No usar esta forma directa en producto.

El resultado no mide tasa real de marcas: 100 000 es carga sintética de
historial, mientras el clon tenía cero marcas de 101. Tampoco cubre el
resolutor orden/trabajo/UP, las siete fuentes fuera de 101, certificados,
autorización o HTTP. La alternativa que merece contraste es una cola pendiente
acotada alimentada transaccionalmente por fuentes específicas; debe demostrar
su costo en escrituras y certificar cobertura antes de habilitarse.
