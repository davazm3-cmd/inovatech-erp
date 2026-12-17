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

## Sprint 4: historial de Producción por días (hecho; PR #365; David 2026-12-10, «Historial por días»)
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

## Resultado del sprint 4 (Railway, 2026-12-10, INFORME-RAILWAY-20261210-HISTORIAL)

| Medida | Antes | Después | Meta |
|---|---:|---:|---|
| `leer_historial` p50 | 826 ms | 37 ms | Cumplida |
| `leer_historial` p95 | 1 243 ms | 521 ms | — |
| `espera_cache` p95 | 1 414 ms | 790 ms | — |
| Autor del tablero p95 | 2 630 ms | 2 089 ms | No cumplida (meta: 2 000 ms) |

- De 283 lecturas del historial, 282 fueron incrementales. La puerta de abandono no se activa.
- Lectores y escrituras salieron más lentos en todas las rutas, también en las que el sprint no toca, aunque la media de las sentencias fue la misma. La API usó menos CPU que en rep12 (763 s contra 948 s). Probablemente fue el entorno.

## Sprint 5: guardar la versión del tablero después de responder (hecho; PR #367; David 2026-12-10, opción B)

- **Diagnóstico.** Se hizo con un perfil de CPU en local, sobre la misma copia de 26 000 órdenes (`lecturas-30s/local-20261210-s5diag`).
  - `leer_unidades` ya era incremental. Su p95 vienen de 16 lecturas completas, ninguna junto a un autor lento.
  - El autor paga `persistir_version`: cada versión nueva serializa ≈10 850 filas (≈125 ms de CPU) y sube 1,9 MB antes de responder. Después de escribir siempre se estrena versión.
  - `build_flow_model` ya reutiliza las derivadas.
  - El tiempo fuera del handler es entorno: ≈90 ms en local y ≈250 ms en Railway.
  - `congelarLectura` se llevaba el 16 % de la CPU.
- **Qué cambia.**
  - La versión se guarda después del COMMIT del corte, por una conexión propia (`persistirTrasConfirmar`). Va una a la vez, 1 s después de responder, con un tope de 4 pendientes y un reintento. Si falla, se registra.
  - Hasta guardarse, sus páginas salen de memoria. Si el proceso muere antes, la página responde CONSULTA_VENCIDA, igual que ya pasaba con los cortes simultáneos (102).
  - Un cierre ordenado espera los guardados pendientes.
  - Con la 265, `work_admin` y `orders` pasan a ser fuentes de Historial: corregir la fecha prometida de un trabajo vuelve a leer los días cerrados. Es un hueco que venía desde la 100.
- **Medido en local, misma copia y mismo guion** (`lecturas-30s/local-20261210-s5medida2`):

  | Medida | Antes | Después |
  |---|---:|---:|
  | Autor, p50 | 687 ms | 575 ms |
  | Autor, p95 | 937 ms | 831 ms |
  | `persistir_version` | 169 ms | 0 ms |
  | `guardar_consulta`, p95 | 13 ms | 196 ms |

  - La puerta local (menos del 25 %) se activó.
  - David eligió de todos modos la opción B: conservar el guardado posterior y la 265, y confirmar en Railway, donde `persistir_version` era de 297 ms p50 y al autor le faltaban 89 ms.
- **Descartado.** Se probó «congelar una sola vez», que registraba como inmutables las filas de las listas. Bajó la CPU de `congelarLectura` de 17,6 a 15,3 s, pero encareció el corte de Órdenes, y no compensa el riesgo.

## Resultado del sprint 5 (Railway, 2026-12-10, INFORME-RAILWAY-20261210-VERSIONES)

| Medida | rep13 | rep14 | Meta |
|---|---:|---:|---|
| Autor del tablero p95 | 2 089 ms | 1 848 ms | Cumplida (2 000 ms) |
| `persistir_version` p50 | 297 ms | 0 ms | — |
| `guardar_consulta` p95 | 21 ms | 354 ms | — |

- Ningún guardado falló y los lectores bajaron en todas las rutas.
- `guardar_consulta` subió: el guardado en segundo plano compite con la consulta siguiente.
- Un corte de Consumo agotó el `statement_timeout` de 10 s (57014) y respondió 503.

## Sprint 6: serializar por tramos y localizar la espera de Consumo (hecho; PR #376; serializar por tramos, abandonado; choque de limpiezas, arreglado y confirmado en Railway; metas del tablero, no cumplidas; David 2026-12-10, opción A)

- **Diagnóstico** (evidencia de rep14 y del perfil local `local-20261210-s5medida2`):
  - Serializar una versión cuesta ≈125 ms de CPU de una sola vez, en el hilo que atiende las peticiones. Pasa en el precálculo del refrescador (≈2/3) y en el guardado posterior (≈1/3); en 900 s locales suman 9,6 s. Lo que coincide con ese lapso se espera: de ahí el p95 de `guardar_consulta`.
  - El corte de Consumo que falló obtuvo la foto en 37 ms (`resolver_corte`) y pasó los 10,9 s restantes dentro de `guardarConsulta`, que no tenía medición por sentencia. El mismo usuario no tenía otra petición en curso y la limpieza periódica no registró borrados en toda la corrida. El registro de Postgres no dice qué sentencia se canceló.
  - El aviso de pg «client.query() when the client is already executing a query» sale una vez, al arrancar. Lo causa `conexiones.js`: al conectar, fija `transaction_timeout` y pg encola esa sentencia antes de la primera consulta del pool. Es inofensivo y no tiene relación con el error de Consumo.
- **Qué cambia.**
  - Se probó serializar por tramos de 500 filas, cediendo el hilo entre tramos (revertido; ver la medición).
  - Con `P7_PHASE_TRACE=1`, cada sentencia de `guardarConsulta` queda medida en la traza de los tres cortes (`gc_bloqueo`, `gc_vencidos`, `gc_propios`, `gc_insertar`, `gc_items`). Una sentencia cancelada queda también en la traza.
  - En la medición: `log_lock_waits` en el Postgres de prueba (local y `pgcarga`) y `--trace-deprecation` en la API.
- **Meta** (misma copia y mismo guion):
  - Railway: autor del tablero p95 por debajo de 1 600 ms y `guardar_consulta` p95 por debajo de 50 ms.
  - Ningún corte de Consumo cancelado por tiempo, con la causa identificada y una prueba que la cubra.
- **Puerta de abandono.** Si en local la serialización por tramos no baja `guardar_consulta` p95 a menos de la mitad (196 ms), o si aparece cualquier diferencia entre la versión guardada y la leída, se revierte esa parte. La de Consumo sigue por su lado.

- **Medido en local** (`lecturas-30s/local-20261210-s6medida`, misma copia y mismo guion que `s5medida2`):

  | Medida | s5medida2 | s6medida |
  |---|---:|---:|
  | `guardar_consulta` del tablero, p95 | 196 ms | 212 ms |
  | CPU de `serializarVersion` por versión | ≈109 ms | ≈141 ms |
  | Recolector de basura | 16 s | 28 s |
  | Heap máximo | 1 047 MB | 1 462 MB |
  | Bloqueos del hilo de más de 400 ms | 0 | 25 (máximo 1 387 ms) |

  - Se activó la puerta de abandono: `guardar_consulta` no bajó, y armar el JSON por tramos retuvo más memoria y duplicó el trabajo del recolector. La serialización por tramos se revirtió.
  - En Consumo, la sentencia más cara de `guardarConsulta` es la inserción de los bloques (`gc_items`: p95 343 ms, máximo 631 ms). En local no se reprodujo ninguna espera de 10 s.
- **Mover la serialización fuera del precálculo: descartado sin construirlo.** En `s5medida2` se precalcularon 60 versiones y se guardaron 77: casi todas las precalculadas se guardan después, así que el trabajo solo cambiaría de momento.
- **Causa de la espera de Consumo** (demostrada en local; en Railway es la causa probable hasta medirla allá; 60 usuarios, `local-20261210-s6consumo60`, con la medición por sentencia):
  - `guardarConsulta` borra dos cosas dentro del comando: los cortes vencidos del laboratorio (`gc_vencidos`, a lo sumo cada 30 s por proceso, solo sin la limpieza periódica) y los cortes del actor más allá de los tres más recientes (`gc_propios`). El segundo borraba también cortes ya vencidos del actor.
  - Cuando un corte borraba los vencidos y otro actor borraba a la vez su propio corte vencido, el primero esperaba a que el otro confirmara y luego fallaba con 40001; el comando se repetía completo. Medido: un corte de Consumo con `gc_vencidos` falló así, y su reintento tardó 255 ms en `gc_propios`. Si la otra transacción tarda, la espera llega al `statement_timeout` (57014).
  - La medición, en local y en Railway (`api-concurrente`), corre sin la limpieza periódica, así que este camino es el mismo en las dos. En rep14 el pico de 9 s del corte de Órdenes encaja con el mismo choque. No se vio qué transacción de Railway tardó 10 s.
- **Arreglo.** `gc_propios` borra solo cortes vigentes del actor y `gc_vencidos` solo los vencidos hace más de un minuto (el margen de la limpieza periódica). Como ninguna transacción dura más de 60 s (`transaction_timeout`, con PostgreSQL 17 o posterior), los dos nunca tocan la misma fila. Los cortes vencidos del actor los borra la limpieza, como los de cualquiera. Prueba `test-erp/consultas-choque-vencidos.test.js` (con `lock_timeout`, en los dos sentidos): con el código anterior, 0 de 2; con el arreglo, 2 de 2.
- **Medido con el arreglo** (`local-20261211-s6consumo60d`, 60 usuarios, Mac recién reiniciado; la corrida sin arreglo se hizo con el Mac más ocupado, así que la mejora de los cortes completos no es toda del arreglo):

  | Medida (p95) | Sin arreglo | Con arreglo |
  |---|---:|---:|
  | `guardar_consulta` de Consumo | 244 ms | 79 ms |
  | Corte de Consumo | 442 ms | 308 ms |
  | Corte de Órdenes | 488 ms | 296 ms |
  | Corte de Producción | 859 ms | 595 ms |
  | Choques 40001 / cancelaciones 57014 | 1 / 1 | 0 / 0 |

  Sin esperas por bloqueo en Postgres durante la medición y sin fallos de aceptación.

## Resultado del sprint 6 (Railway, 2026-12-11, INFORME-RAILWAY-20261211-CHOQUE)

Código de #376, misma copia y mismo guion que rep14 (339 de 339 escrituras, certificado en verde al inicio y al final),
con `log_lock_waits` en `pgcarga`.

| Medida | rep14 | rep15 | Meta |
|---|---:|---:|---|
| Cortes de Consumo cancelados (57014) | 1 (10,9 s) | 0 | Cumplida |
| Choques 40001 | 0 | 0 | — |
| Esperas de bloqueo sobre `read_queries` | — | 0 | — |
| Corte de Consumo, máximo | 10 932 ms | 4 583 ms | — |
| Autor del tablero p95 | 1 848 ms | 1 707 ms | No cumplida (1 600 ms) |
| `guardar_consulta` del tablero p95 | 354 ms | 340 ms | No cumplida (50 ms) |

- El corte de Consumo más lento pasó su tiempo en `resolver_corte`, no en el guardado.
- Postgres registró solo dos esperas, de 1,2 s y 1,5 s, ambas en `sessions` (la hora de la última actividad).
- En el tablero, `gc_bloqueo` p95 es de 298 ms, con la CPU del proceso igual al tiempo transcurrido. El guardado espera al
  hilo de la API, ocupado en otros cálculos, no a la base.
- Autores p95: Órdenes 1 957 → 1 623 ms, Consumo 1 961 → 1 548 ms. La API usó en promedio 0,21 vCPU, con un máximo por
  minuto de 0,85, de 32 disponibles (`railway metrics` del servicio `carga` durante la medición).

## Sprint 7: decidir cómo sacar el cálculo del tablero del hilo de la API (hecho; medido en local; B y C descartadas; David 2026-12-12, opción A)

- **Problema.** El autor del tablero paga `calcular_tablero` (p95 1 162 ms en rep15) y `guardar_consulta` (340 ms).
  Las dos cosas corren en el único hilo de la API. Lo que caiga en ese momento (el precálculo y el guardado de versiones,
  con serializaciones de ≈260 ms en Railway según el contador `serializar_ms_ultima` de la API, los cortes de Órdenes y Consumo, Salud) se forma detrás. Railway tiene 32
  vCPU y la API usa menos de una.
- **Opciones a comparar.**
  - **A. Un hilo de trabajo dueño del tablero** (`worker_threads`). El hilo guarda la preparación, lee la base con su
    propia conexión, construye el modelo y la versión y la serializa. El hilo principal le manda los filtros y recibe
    posiciones e id de versión, que pesan poco. Es el cambio más grande: la caché, el refrescador y la memo de resúmenes
    se mudan al hilo.
  - **B. Hilos para las piezas puras** (`construirPreparado`, `versionDePreparado`, `serializarVersion`). La caché se
    queda en el hilo principal y la preparación viaja al hilo en cada llamada. Es el cambio más chico, pero copiar la
    preparación puede costar tanto como calcularla.
  - **C. Varios procesos de la API** (réplicas en Railway o `cluster`). No mueve el cálculo, solo lo reparte. Cada
    proceso tiene su propia caché, así que calcula lo mismo N veces y multiplica la carga sobre la base. Además, las
    páginas de una versión aún no guardada salen de la memoria de un solo proceso (rep15: 470 páginas de memoria y 0 de la tabla, contadores `paginas_memoria` y `paginas_tabla` de la API), así que la petición
    siguiente tendría que llegar al mismo proceso o esperar el guardado.
- **Hipótesis por verificar** (local, misma copia de 26 000 órdenes, sin Railway):
  1. **El autor espera trabajo ajeno.** Se mide el retraso del bucle de eventos (`monitorEventLoopDelay`, solo con
     `P7_PHASE_TRACE=1`) junto a cada corte del tablero. Si el retraso explica menos de un tercio del p95 del autor,
     sacar el trabajo ajeno no basta y gana la opción que haga más rápido su propio cálculo.
  2. **Copiar la preparación a un hilo cuesta poco.** Se mide el tamaño y el tiempo de `structuredClone` de la
     preparación y de la versión. Si copiar cuesta más de la mitad de calcular, B se descarta.
  3. **Un hilo calcula igual de rápido.** Se mide `construirPreparado` y `serializarVersion` en un hilo de prueba
     con los mismos datos. Si tarda más del 20 % que en el hilo principal, A y B
     pierden esa parte de su ganancia y la tabla lo descuenta.
  4. **Varios procesos aguantan en la base.** Del rep15 se cuentan las preparaciones y las versiones por proceso y las
     consultas de cada una (`pgss.json`), y se estima la carga con 2 y 4 procesos. Si con 4 procesos la base pasa del
     doble de rep15, C se descarta.
- **Dónde vale.** Lo medido en local es una estimación: el Mac reparte la CPU distinto que Railway. La opción elegida
  se confirma en Railway en el sprint 8.
- **Qué se entrega.** Una tabla con las tres opciones: cuánto bajaría el autor del tablero (estimado con lo medido), el
  costo de construirla, el riesgo y lo que se descartó con datos. Construir C en Railway (réplicas o servicios nuevos)
  requiere la autorización de David para recursos de pago. David elige. Lo elegido va al sprint 8 con su meta
  (autor del tablero p95 < 1 600 ms y `guardar_consulta` p95 < 50 ms en Railway) y su puerta de abandono.
- **Puerta de abandono del diagnóstico.** Si las cuatro hipótesis no se pueden medir en una corrida local de 60 minutos
  más las pruebas sueltas, se informa lo que se tenga y no se agrega más medición.

## Resultado del sprint 7 (local, 2026-12-12, INFORME-S7-HIPOTESIS)

Copia de 26 000 órdenes (vol26k, 10 913 UP), dev 119f19bd, medianas de 5 corridas. La evidencia está en
`lecturas-30s/local-20261212-s7sonda/`.

| Paso (ms) | Hilo principal | Hilo de trabajo |
|---|---:|---:|
| preparar | 5,1 | 4,3 |
| congelar | 25,6 | 23,0 |
| construir | 131,8 | 113,6 |
| versión | 1,5 | 1,4 |
| serializar | 129,9 | 138,4 |

- **H1 (el autor espera trabajo ajeno): en local, no basta.** En el 10 % más lento de los cortes del tablero
  (s6consumo60d), el trabajo ajeno explica entre el 23 y el 28 % del p95 del autor, menos del tercio. En Railway no se
  pudo cerrar: el tiempo de CPU disponible cuenta todos los hilos del proceso. Lo que sí se sabe es que el
  `guardar_consulta` de Railway (340 ms) es espera del hilo: su SQL tarda unos 8 ms.
- **H2 (copiar cuesta poco): B descartada.** Ida y vuelta por corte: 146 ms, más que construir (132 ms). La vuelta
  además se deserializa en el hilo principal, y el modelo completo no se puede copiar porque lleva funciones. Copiar
  la fuente (19,9 MB) cuesta 57 ms.
- **H3 (un hilo calcula igual de rápido): se cumple.** Construir tarda un 14 % menos y serializar un 7 % más.
- **H4 (la base aguanta varios procesos): C descartada.** El 78 % del tiempo de la base en rep15 lo producen cachés en
  memoria del proceso. Estimado: 1,8× con 2 procesos y 3,3× con 4, más que el doble que permite la regla.
- **Hallazgo aparte.** Diferencias (la consulta de demanda y las validaciones de su certificado) se lleva más del 60 %
  del tiempo de la base en rep15.

## Sprint 8: el hilo del tablero (hecho; pasa la puerta en local; David 2026-12-12, «si hazlo», opción A)

- **Qué cambia frente a la A del sprint 7.** El hilo no abre conexiones: la caché del tablero, sus comprobaciones,
  el refrescador y todo el SQL se quedan en el hilo principal. Así cada corte sigue calculado con la instantánea de su
  propia transacción. El corte es un comando dentro de un SAVEPOINT, y PostgreSQL no exporta la instantánea desde una
  subtransacción, así que un hilo con conexión propia no podría leer lo mismo que el autor. El costo es copiar la
  fuente al hilo una vez por generación (57 ms medidos en H2). Es una vez por escritura, no por corte como en B.
- **Qué se muda al hilo** (`dominio/tablero-hilo.js`, con el mismo núcleo `crearNucleoTablero` que el hilo principal):
  - armar y congelar la preparación;
  - el modelo del segundo;
  - filtrar y ordenar el corte;
  - el resumen;
  - la versión compacta, su serialización y las páginas.

  El hilo principal manda filtros y reloj, y recibe posiciones, resumen y el descriptor de la versión. El guardado de
  la versión sigue después del COMMIT: el hilo la retiene y entrega el payload ya serializado, y el hilo principal solo
  hace el INSERT.
- **Fallos.** Si el hilo cae o ya no tiene la preparación, el corte y el resumen se calculan en el hilo principal,
  exactos. Si el hilo cayó con error, no se vuelve a arrancar durante 60 s; después, el siguiente pedido arranca uno
  nuevo. Si falla `preparar`, la generación entera se calcula en el hilo principal. Si el hilo no tiene una página, se
  lee de la tabla, como después de un reinicio. Costo aceptado (D-8 de la revisión): durante esa pausa, cada corte o
  resumen de una entrada que ya tenía hilo vuelve a leer sus fuentes en el hilo principal. El resultado sigue exacto;
  solo es más lento.
- **Versiones sin guardar (D-2).** Si el hilo se cae antes de entregar el payload de una versión, esa versión se pierde.
  La siguiente petición que la nombre recibe `CONSULTA_VENCIDA` y el navegador pide un corte nuevo. Es la misma
  garantía que cuando muere el proceso entre el COMMIT y el INSERT de la versión.
- **Interruptor.** `ERP_TABLERO_HILO=0` vuelve al cálculo en el hilo principal sin desplegar otra versión. Por omisión
  está encendido, también en el arnés de pruebas.
- **Meta (Railway, como en el sprint 7).** Autor del tablero p95 < 1 600 ms y `guardar_consulta` p95 < 50 ms.
- **Puerta de abandono.** Se revierte si pasa cualquiera de estas dos cosas:
  - en local (s6consumo60d, misma copia), el p95 del autor del tablero no baja al menos un 15 % frente a dev;
  - aparece cualquier diferencia entre lo que muestra el hilo y lo que muestra el hilo principal (prueba de paridad
    `tablero-hilo.test.js`, por vector de visibilidad, filtro y página).

  La confirmación en Railway es una corrida pagada y espera el OK de David.

## Resultado del sprint 8 (local, 2026-12-12 y 2026-12-15, INFORME-S8-HILO)

Medido en local como A/B: misma corrida que s6consumo60d (vol26k_base reanclada, 60 usuarios, mixto, 900 s,
`--autor-lee`) y mismo código. Solo cambia `ERP_TABLERO_HILO`. La evidencia está en
`lecturas-30s/local-20261212-s8hilo0|1` y en `local-20261215-s8rep-hilo0|1`.

| Autor, POST tablero/consultas (n=67, ms) | p50 | p90 | p95 | máx |
|---|---:|---:|---:|---:|
| 12-12, hilo=0 | 692 | 855 | 955 | 1 328 |
| 12-12, hilo=1 | 617 | 731 | 829 | 1 329 |
| 15-12, hilo=0 | 585 | 815 | 1 131 | 2 107 |
| 15-12, hilo=1 | 515 | 641 | 658 | 787 |

| Otras del 15-12 (p95, ms) | hilo=0 | hilo=1 |
|---|---:|---:|
| fase `guardar_consulta` | 160 | 28 |
| fase `calcular_tablero` | 534 | 567 |
| navegación del tablero | 298 | 235 |
| GET tablero (páginas) | 37 | 138 |
| tablero/ordenes/consultas | 568 | 287 |
| tablero/ordenes/resumen | 158 | 75 |

- **Puerta: se cumple en la repetición.** El p95 del autor baja 42 % (1 131 → 658 ms). La primera corrida, del
  12-12, se quedó en −13,2 %: la Mac tenía contenedores ajenos y una carga de 3,3 a 6,6. Para repetir se reinició la
  Mac y se detuvieron esos contenedores, y la carga bajó a 2,1–4,4. El p95 del hilo=0 del 15-12 lo inflan tres colas.
  Lo que se repite en las dos corridas es esto: p50 −11 y −12 %, p90 −15 y −21 %, y una cola máxima más corta.
- **Paridad: 0 diferencias.** `tablero-hilo.test.js` comparó 873 filas, y las pruebas de paridad también pasaron.
- **Lectura.** El hilo libera el event loop, y por eso bajan `guardar_consulta` (−84 %) y las demás rutas. El cálculo
  del corte cuesta lo mismo y ahora se encola en un solo hilo. Las páginas suben unos 100 ms porque cada una cruza al
  hilo, pero siguen por debajo de 150 ms.
- **Comparabilidad.** La ruta ya no marca las fases `filtrar_ordenar` ni `posiciones`: su costo cae dentro de
  `calcular_tablero`. Por eso esa fase no se compara con la del sprint 7.

## Resultado del sprint 8 en Railway (2026-12-15, INFORME-RAILWAY-20261215-HILO)

Código a1fb442, misma jornada y carga que rep15: 339/339 escrituras y certificado ✓ al inicio y al final. Las dos metas
se cumplen, la del autor por poco.

| p95 (ms) | rep15 | rep16 |
|---|---:|---:|
| Autor del tablero (meta < 1 600) | 1 707 | 1 590 |
| `guardar_consulta` del tablero (meta < 50) | 340 | 26 |
| Lector del tablero | 744 | 481 |
| Páginas del tablero (lector) | 110 | 254 |
| `/produccion/resumen` | 546 | 357 |

## Sprint 9: el resumen de Producción no espera al refrescador (hecho; en Railway mejora, pero no cumple toda la meta; David 2026-12-15, opción A)

- **Problema.** El resumen tenía llamadas de más de 3 s: 12, 11 y 19 de unas 1 400 en rep14, rep15 y rep16, con un
  máximo de 16 s. Ya ocurría antes del hilo del sprint 8.
- **Causa.** Con la foto vencida y un COMMIT sin cubrir, el lector esperaba la reserva del refrescador de lecturas (hasta
  10 s). El refrescador rehace las cachés en serie y el resumen de Producción es la última, detrás de Consumo y
  Diferencias. `esperas_reserva` de `resumen_produccion`: 19, 15 y 24; agotadas: 0, 1 y 3.
- **Cambio.** La ruta pide el resumen con `esperarReserva:false`: el primer lector calcula y los simultáneos comparten ese
  cálculo. El atraso máximo sigue en 1 minuto (David, 2026-10-17).
- **Lo que no cambia.** Para calcular, el resumen lee la preparación del tablero, que sí espera su propia reserva: la del
  refrescador del tablero, que solo rehace esa preparación (sprint 1 de la opción A). En rep14, rep15 y rep16 hubo entre
  3 y 5 de esas esperas, ninguna agotada.
- **Meta:** ninguna llamada de más de 3 s y p99 < 1 500 ms.

Medido en local con `ERP_TABLERO_HILO=0`, porque con el hilo encendido la espera no apareció en las dos corridas locales
del sprint 8. Una corrida por columna (vol26k_base, 60 usuarios, 900 s, n=985):

| `/produccion/resumen` | s8rep-hilo0 | resumen-hilo0 |
|---|---:|---:|
| Llamadas de más de 3 s | 3 | 0 |
| p95 (ms) | 178 | 185 |
| p99 (ms) | 2 387 | 705 |
| Máximo (ms) | 5 391 | 1 366 |
| Esperas de reserva | 10 | 0 |

- **No construido:** poner el resumen primero en el refrescador (opción B). No hizo falta para la meta.

**Resultado en Railway (rep17, 2026-12-16 01:30–02:32 UTC, `main` 1c349049).** Misma jornada y carga que rep16: 339/339
escrituras, 0 errores y certificado válido al inicio y al final.

| | rep16 | rep17 | Meta |
|---|---:|---:|---|
| Resumen: llamadas de más de 3 s (n=1 404) | 19 | 6 | 0 ✗ |
| Resumen: p99 (ms) | 4 081 | 904 | < 1 500 ✓ |
| Resumen: p95 (ms) | 357 | 276 | – |
| Resumen: máximo (ms) | 16 014 | 9 117 | – |
| Esperas de reserva de `resumen_produccion` | 24 | 0 | – |
| Autor del tablero: p95 (ms) | 1 590 | 1 475 | < 1 600 ✓ |
| `/tablero/ordenes/consultas`: p95 (ms) | 924 | 1 004 | < 600 ✗ |

- **Lo que queda.** Las 6 llamadas cayeron en dos momentos: 5 en el minuto 28 y 1 en el 36. Son los únicos minutos con
  esperas de la reserva del tablero (2 y 1), y en cada uno se programaron 12 fronteras.
- **Causa probable, sin reproducir todavía.** La preparación del tablero vence cuando una entrega cumple 30 días. Si varias
  los cumplen casi juntas, vence una y otra vez: el resumen espera a que se rehaga y, si vuelve a vencer mientras tanto,
  calcula todo por su cuenta (`time_boundary`). Hubo otros minutos con 12 fronteras y sin llamadas de más de 3 s (el 21).
- **Siguiente:** reproducirlo en una prueba y presentar a David las opciones antes de cambiar código.

## Sprint 10: fronteras de los 30 días (hecho en local; David 2026-12-15, «has el 1 y el 2»)

- **Reproducido en local** (vol26k_base, 26 000 órdenes, reanclada con `reanclar.mjs --al-reloj`): con una ráfaga de
  entregas que cumplen 30 días casi juntas, el resumen tuvo 23 y 27 lecturas de más de 3 s de 51, con un máximo de 18 s.
- **Cambio 1.** La ventana de 30 días de las entregadas se cuenta por días completos en Producción, Unidades y Consumo:
  la preparación vence una vez al día, no con cada entrega.
- **Cambio 2.** Si la hora cambia mientras alguien espera el resumen, ese lector usa el cálculo que ya estaba en marcha,
  con un minuto como máximo (`Math.min(panelMs, 60 000)`). Quien llega después de la frontera no recibe el resultado
  vencido: vuelve a resolver una vez, y los que llegan tarde comparten un cálculo.

Medido en local, una corrida por fase (52 lecturas por fase):

| Fase | Antes: más de 3 s | Antes: máximo | Después: más de 1 s | Después: máximo |
|---|---:|---:|---:|---:|
| Resumen con ráfaga | 23 y 27 de 51 | 18 132 ms | 0 | 55 y 71 ms |
| Consumo con ráfaga | sin medir | – | 0 | 143 ms |
| Cambio de hora | sin medir | – | 0 | 356 ms (1 preparación, 0 cálculos propios) |

- **Verificado (2026-12-16, rama `fix/lis30-fronteras-resumen` con `dev` 069e0e7a):** `npm test` 1288/0; `npm run
  verificar` todo aprobado; oráculo sin cambios; gitleaks sin fugas; navegador completo 96 suites, 0 fallidas;
  `test:api --seguir` 2635 aprobadas, 5 omitidas y 29 fallidas, todas de una prueba de `dev` que depende del orden
  (`auditoria-dentistas` deja activo un consultorio independiente y tres archivos de Captura eligen el primer cliente
  por UUID; la corrige Auditoría en `fix/prueba-dentistas-limpieza`). Repetidos solos: 29/29.
- **Sin medir:** Railway (espera OK de David cuando llegue a `main`); la ventana de 60 días de Órdenes (la decide David).

## Otros candidatos (después del tablero)
Candidatos:
- Diferencias: la consulta de demanda original y las dos validaciones de su certificado;
- preparación del tablero en el proceso (`build_flow_model` y `construir_preparado`, ≈330 ms p95 cada una);
- el corte de Órdenes (`proyectarComprimir`) y Salud, los mayores consumidores de CPU en el perfil local;
- ~~retención de `history_change_days`~~: hecha en la 269 (2026-12-12, David: «termina el sprint»): `history_change_purge` borra una vez al día, por tandas y con al menos 50 000 sobrantes, las marcas de Historial de otra instancia o anteriores al xmin; cada tanda deja su marca (`retencion-historial.js`);
- la fuente del corte de Órdenes (`ordenes-corte`), con el mismo patrón.
