# P7 · Opción A · Sprint 4b: corte de Órdenes como descriptor sobre una versión de lectura compartida — informe

> **Nota (2026-11-26):** las cifras de memoria de este documento (512 MiB, 1,25 GiB, `VmHWM` como puerta) son
> históricas. Desde el 2026-11-18 no hay tope de memoria ni de CPU: la memoria se mide e informa, no reprueba (David;
> D-A3 en [ERP-DECISIONES-PENDIENTES.md](ERP-DECISIONES-PENDIENTES.md)).

Plan: [ERP-P7-PLAN-OPCION-A.md](ERP-P7-PLAN-OPCION-A.md) §3 «Sprint 4b» (condicional a D-A9; valor por omisión aplicado: 4b). Antecedente: [sprint 4a](ERP-P7-SPRINT-4A-INFORME.md), cuya ventana sostenida falló solo por el corte de Órdenes. Rama `feat/p7-s4a` (commit 41bf58c).

## 1. Diseño y trabajo

- **Más simple que el de Producción:** las filas del corte de Órdenes no dependen del reloj del corte (el día del laboratorio está en la clave), y el corte ya se calcula y comprime una vez por generación, filtros y faceta de economía (caché `corte_ordenes`, refrescable desde el 4a). La versión es ese mismo corte: sus bloques de 50 filas se guardan **una vez** y cada actor guarda solo un descriptor (`summary.__bloques`, `read_queries.version_id`).
- **Migración 103** (`103_versiones_lectura.sql` y su contrato de privilegios): `read_versions` (cabecera, recurso `ordenes`) y `read_version_items` (bloques, FK con borrado en cascada); GRANT SELECT/INSERT/DELETE; excluidas de las marcas de Salud. `dominio/version-lectura.js`: versión por corte compartido, persistencia por el primer corte que gana el candado, LRU de cuatro versiones en memoria, bloques desde memoria o tabla, limpieza de versiones de más de seis minutos sin corte vigente. `ORDENES_CORTE_BLOQUES=1` restaura la copia por actor.
- **Corrección transversal (Producción y Órdenes):** una versión queda marcada como persistida **solo tras el COMMIT** del corte que la guardó (`alConfirmar` del ejecutor de comandos; se descarta si el negocio se revierte). Antes, un reintento por serialización dejaba la versión marcada sin fila (lo detectó la prueba de 10 cortes simultáneos). La inserción tolera que otra transacción la confirme después de la instantánea (`ON CONFLICT DO NOTHING`; REPEATABLE READ responde 40001 y el comando se reintenta).
- **Pruebas:** `corte-ordenes-version.test.js` (10 cortes simultáneos de actores distintos → una versión, 0 bloques por actor, 0 reintentos, páginas iguales; páginas desde la tabla tras expulsar la memoria; CONSULTA_VENCIDA sin versión). `consultas-ordenes.test.js` «los bloques privados…»: cambia por diseño (lee los bloques de la versión y no del corte).

## 2. Verificación (41bf58c)

`test:db-isolation` 37 + 4 + 31; `npm test` 317/317; build y lint verdes; `test:api` 1 021/1 022: la falla fue un reintento 40001 en la prueba de 20 cortes de Producción, causado por la limpieza de cortes vencidos de todo el laboratorio que los 20 cortes ejecutaban a la vez (comportamiento previo); corregida en 9a9bb6e (rama del sprint 3: esa limpieza corre a lo sumo cada 30 s por proceso).

## 3. Mediciones (puerta mixta ×2, copia anual)

| Ruta (presupuesto, ms) | 4a mixto 1 / 2 | 4b mixto 1 / 2 |
|---|---|---|
| Órdenes corte (600) | 588 / 742 | **680 / 636** (solo en la oleada posterior a la escritura; el resto 38–221) |
| Salud (2 000) | 1 439 / 1 781 | 1 737 / 1 716 |
| Consumo corte (1 000) | 669 / 857 | 766 / 790 |
| Diferencias (4 000) | 126 / 175 | 68 / 111 |
| Producción corte (2 000) | 729 / 774 | 736 / 828 |
| RSS máximo (512 MiB) | 472 / 446 | 418 / 434 |

INSERT de bloques de Órdenes por actor: 0 (antes 0,8–1,5 MB por actor); versiones de Órdenes persistidas: 4 por corrida (117 ms p95).

**Lectura:** en la oleada posterior a la escritura el corte de Órdenes ya acierta en caché (20 aciertos, sin productor nuevo) y no copia bloques; sus 636–680 ms son espera de la base mientras Salud recalcula en esa misma oleada (≈1,7 s, el único productor que el refrescador del 4a no adelantaba) junto con los cortes de Consumo. Se ataca en el sprint 3 (Salud refrescable).

## 4. Cierre del sprint 4b

| Meta dura | Resultado |
|---|---|
| Corte de Órdenes ≤ 600 ms con los simultáneos de la puerta | **Fallida por 36–80 ms** en la oleada posterior a la escritura; cumplida en las demás |
| Puerta mixta en verde salvo Consumo | Ventana sostenida: verde salvo el corte de Órdenes en esa oleada. Rondas frías: fallan como desde B0 |

**Decisión:** el mecanismo del 4b queda (elimina la copia por actor sin riesgo de paridad); el resto del margen depende de quitar el recálculo de Salud de la oleada, que hace el sprint 3. El sprint 4c (Consumo como descriptor) no se activa: el corte de Consumo cumple su presupuesto en la ventana sostenida de las cuatro corridas del 4a y 4b.
