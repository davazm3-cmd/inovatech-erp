# P7 · Lecturas incrementales con la ventana de 30 días llena (LIS-30, opción 1)

> **Días, horas y datos ficticios (David, 2026-12-07).** Las pruebas de 26 000 órdenes usan días, horas y datos ficticios.
> Lo que importa es medir la velocidad del sistema con esa carga, no el día ni el horario. `reanclar.mjs --al-reloj`
> deja la copia en una mañana hábil de sus datos a cualquier hora real.

David, 2026-12-08: «bien, haz la propuesta 1».

## Diagnóstico (Railway, 2026-12-08, INFORME-RAILWAY-20261208-ETAPA-C)
- **La carga real.** Con `--al-reloj`, la ventana de 30 días quedó llena por primera vez: 10 831 UP. Las corridas anteriores medían 4 000–6 000.
- **Qué falla.** Tras cada COMMIT con marca, el tablero relee todas las UP de la ventana: la consulta `elegibles` costó 1,4 s de base por producción, 446 veces en la hora. También relee el historial: 0,46 s más 0,23 s.
- **A quién afecta.**
  - Quien acaba de escribir espera esa producción: p95 de 4,7 s.
  - Los demás la resienten porque la base está ocupada: Consumo 2,0 s y Órdenes 0,9 s para lectores.
- **Qué no es.** No hay errores. No falta CPU (la base usa poca de la disponible). Las consultas son razonables; lo que pesa es cuántas veces se repiten y sobre cuántos datos.

## Sprint 1: lista de UP incremental (hecho; PR #339)
- **Qué cambia.** `listaUnidades` (`modulos/produccion.js`) guarda la última lista producida como base, con su instantánea. La siguiente producción:
  - relee solo las UP marcadas en `unit_changes` desde esa instantánea (marcas de UP, de orden o de trabajo);
  - quita las que salieron de la ventana por tiempo;
  - conserva las demás.
- **Cuándo vuelve a la lectura completa:**
  - hay una marca global;
  - PostgreSQL es otra instancia;
  - las marcas no son válidas;
  - la instantánea actual no incluye a la base;
  - el reloj es anterior al de la base;
  - el aislamiento no es REPEATABLE READ;
  - cambió la validez de la proyección de materiales (D20);
  - hay más de 2 000 UP por releer.
- **Exactitud.** Las filas no dependen del reloj; solo la pertenencia a la ventana depende de él. Por eso el resultado es idéntico al de la lectura completa. Con `ERP_UNIDADES_VERIFICAR=1`, cada producción se compara con la lectura completa y falla si difiere. Las suites del tablero corren con esa comparación.
- **Meta en Railway, misma copia y mismo guion:**
  - menos del 10 % de las producciones de UP son completas;
  - la base total baja al menos 30 % frente a 3 253 s;
  - `calcular_tablero` p50 de quien escribe baja al menos 40 % frente a 2 268 ms.
- **Puerta de abandono:** si alguna suite muestra diferencia con la lectura completa y no se puede corregir sin perder exactitud, o si en Railway la ganancia en `calcular_tablero` es menor que 25 %, se revierte y se replantea con David.

## Resultado del sprint 1 (Railway, 2026-12-08, INFORME-RAILWAY-20261208-INCREMENTAL)
- `calcular_tablero` p50 2 268 → 1 607 ms (−29 %): pasa la puerta (25 %), no llega a la meta (40 %).
- Lecturas completas de la lista 446 → 70 (17 % de las producciones, meta < 10 %). Base 3 253 → 3 113 s (−4 %), con casi
  todas las demás consultas, idénticas, 15–30 % más lentas por llamada en esa corrida.
- p95 del tablero de quien escribe sin mejora (4 666 → 4 844 ms). El motivo de cada lectura completa no quedó registrado:
  desde el sprint de Consumo cada producción incremental deja una línea `p7_incremental` en la traza con su motivo.

## Sprint 2: Consumo por UP sin migración (hecho; PR #348; David 2026-12-08, opción 1)
- **Por qué Consumo.** Es la lista fuera de meta para quien solo consulta (p95 2 216 ms; meta 1 000) y para quien escribe
  (2 834 ms). Se produce ≈680 veces por hora: cualquier escritura invalida su fuente global y se calculaba dos veces, con
  costos y sin costos. Cada producción cuesta ≈1 s de base (unidades ≈300 ms, materiales ≈700 ms). Lo que más pesa en la
  base es Diferencias (≈1 180 s por hora), pero sus lectores están dentro de meta.
- **Qué cambia.**
  - Un solo cálculo por filtros, con el método de costeo vigente. Quien no ve costos recibe esa lectura sin costos
    (`sinCostosConsumo`, `modulos/inventarios/operaciones.js`), idéntica a su cálculo directo con método nulo.
  - La lista de UP de Consumo es incremental (`dominio/consumo-incremental.js`), con el método del sprint 1. Todo lo que
    lee `unidadesConsumoSql` deja marca en `unit_changes`, así que no hace falta migración.
  - Los materiales se siguen calculando completos: hacerlos incrementales exige marcas nuevas para movimientos de almacén,
    entradas de custodia, costos congelados, artículos y lotes (opción 2, descartada por ahora).
- **Exactitud.** Con `ERP_CONSUMO_VERIFICAR=1` cada producción compara su lista de UP con la lectura completa y la lectura
  sin costos derivada con el cálculo directo, en la misma instantánea; si difieren, falla.
- **Meta en Railway, misma copia y mismo guion que la etapa C y el sprint 1:**
  - la base de las consultas de Consumo (unidades, materiales y lotes) baja al menos 50 % frente a ≈700 s;
  - p95 de `/inventario/consumo-up/lista/consultas` para quien solo consulta, por debajo de 1 000 ms.
- **Puerta de abandono:** cualquier diferencia con la lectura completa o con el cálculo directo que no se pueda corregir
  sin perder exactitud, o una ganancia menor que 25 % en la base de Consumo: se revierte y se replantea con David.

## Resultado del sprint 2 (Railway, 2026-12-08, INFORME-RAILWAY-20261208-CONSUMO)
- Producciones de Consumo 677 → 355 por hora; la lista de UP leyó incremental 377 de 379 veces.
- Base de Consumo 755 → ≈281 s por hora (−63 %): cumple la meta de −50 % y pasa la puerta.
- p95 de quien solo consulta 2 216 → 2 065 ms: no cumple. Cada producción sigue gastando ≈660 ms en materiales (EXPLAIN:
  635–703 ms para 10 809 trabajos; es volumen, no un índice).
- La medición se contaminó con la 261, que dejó inválido el certificado de demanda original; lo corrigió la 262 (#354).

## Sprint 3: materiales de Consumo incrementales (hecho; PR #359; David 2026-12-09, «has la 1 y la 2 al mismo tiempo»)
- **Qué cambia.**
  - La 263 agrega a las marcas de `unit_changes` los movimientos de almacén por trabajo y, como global, artículos y
    lotes. Con eso todo lo que leen los materiales de Consumo deja marca: reservas, custodias de entrega (cada entrada de
    la bitácora de custodia mueve su custodia en la misma transacción), consumos, inutilizaciones, correcciones (global) y
    los costos congelados, que se insertan con su movimiento. La huella del certificado de Unidades pasa a 39 fuentes.
  - Los materiales de cada trabajo quedan en la base de la lista (misma instantánea). La siguiente producción relee
    solo los trabajos con marcas desde la base (y los nuevos en la lista) y recompone KPI y costo por estación en
    PostgreSQL con las sumas por trabajo sin redondear, así que la aritmética es la misma que la consulta completa.
  - Un movimiento sin trabajo (compra, ajuste) marca global y relee completo, como cualquier fuente con la referencia
    vacía.
- **Exactitud.** Con `ERP_CONSUMO_VERIFICAR=1` cada producción incremental con costos se compara byte a byte con la
  consulta completa del mismo método, además de las comparaciones del sprint 2.
- **Meta en Railway, misma copia y mismo guion:**
  - la base de las consultas de materiales de Consumo baja al menos 70 % frente a ≈259 s por hora;
  - p95 de `/inventario/consumo-up/lista/consultas` para quien solo consulta, por debajo de 1 000 ms.
- **Puerta de abandono:** cualquier diferencia con la consulta completa que no se pueda corregir sin perder exactitud, o
  una ganancia menor que 25 % en la base de materiales: se revierte (código y, con una migración nueva, las marcas).

## Resultado del sprint 3 (Railway, 2026-12-10, INFORME-RAILWAY-20261210-MATERIALES)
- La base de materiales de Consumo bajó de 263 s a 8 s por hora (−97 %); 381 de 382 producciones de materiales fueron
  incrementales.
- p95 de `/inventario/consumo-up/lista/consultas` para quien solo consulta: 1 427 → 682 ms (meta < 1 000 cumplida); autor
  2 351 → 1 598 ms. Sin diferencias de paridad; la puerta no se activa.
- Lo que sigue fuera de meta es el autor: tablero de Producción (p95 2 630 ms) y corte de Órdenes (840 ms contra 600).

## Sprint 4: historial de Producción por días (en curso; David 2026-12-10, «Historial por días»)
- **Diagnóstico (rep12).** Quien acaba de guardar espera la preparación del tablero (`espera_cache` p95 1,4 s), y en ella
  el historial de 30 días es el camino más largo (`leer_historial` p50 826 ms; el tiempo por estación solo, ≈455 ms):
  cualquier escritura en sus fuentes invalidaba el historial entero.
- **Qué cambia.**
  - La 264 hace que cada marca de Historial anote desde qué instante pudo cambiar el resultado
    (`history_change_days.since`): el `at` de un evento (y el de los eventos posteriores de su UP), la fecha de alta de un
    retrabajo o no conformidad, las fechas que cambian de una UP, la primera entrega de la orden al cambiar su fecha
    compromiso, y todo (-infinity) con estaciones o TRUNCATE. La huella de Historial cubre la tabla nueva y se renueva.
  - El lector (`dominio/historial-por-dias.js`) guarda los días cerrados con su instantánea y, si todas las marcas nuevas
    son de hoy en adelante, solo recalcula hoy: conteos del día, flujo y tiempo por estación de hoy (suma exacta y
    muestras, promediados al final con la misma división que `avg`), trabajo en proceso de hoy (ayer + altas − cierres) y
    entregas por hora.
- **Exactitud.** Con `ERP_HISTORIAL_VERIFICAR=1` cada lectura se compara con la de una pieza; calidad-entrega y
  cancelacion-produccion leen el historial verificado después de cada caso.
- **Meta en Railway, misma copia y mismo guion:** `leer_historial` p50 por debajo de 150 ms y p95 del autor en
  `/produccion/tablero/consultas` por debajo de 2 000 ms.
- **Puerta de abandono:** cualquier diferencia con la lectura de una pieza que no se pueda corregir, o menos de 25 % de
  ganancia en `leer_historial`: se revierte (código y, con una migración nueva, la tabla y la función).

## Sprint 5: lo que siga dominando (se decide con la medición)
Candidatos:
- Diferencias: la consulta de demanda original y las dos validaciones de su certificado;
- preparación del tablero en el proceso (`build_flow_model` y `construir_preparado`, ≈330 ms p95 cada una);
- `persistir_version` (≈310 ms p50);
- la fuente del corte de Órdenes (`ordenes-corte`), con el mismo patrón.
