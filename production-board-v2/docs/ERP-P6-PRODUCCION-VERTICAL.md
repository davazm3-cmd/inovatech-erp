# P6 Producción: prueba de viabilidad del vertical

> **Nota (2026-11-26):** las cifras de memoria de este documento (512 MiB, 1,25 GiB, `VmHWM` como puerta) son
> históricas. Desde el 2026-11-18 no hay tope de memoria ni de CPU: la memoria se mide e informa, no reprueba (David;
> D-A3 en [ERP-DECISIONES-PENDIENTES.md](ERP-DECISIONES-PENDIENTES.md)).

Estado: vertical experimental con migración 102 local y puerta HTTP todavía
desactivada. Base de código:
`a99dd4b89d43dc5bbc116865cd8fbbf826631926`. El candidato Railway tiene
ediciones sin commit; este documento no acredita paridad con ese candidato.

**Estado comprobado:** resumen público completo desde agregados SQL y contexto
sin cargar `model.units` por GET en una base sembrada; paridad profunda tras
un inicio real de UP. El publicador experimental registra la versión en la
transacción del comando; si falla, el comando confirma el negocio e invalida
el certificado para que el futuro lector use el canónico.
El filtro predeterminado y sus páginas tienen paridad profunda de 4 995 filas
con reloj congelado, refs/versiones inmutables y una UP nueva derivada de la
fuente puntual; un corte viejo se conserva. Captura/corrección de dos pendientes
también tienen paridad pública con fuente SQL puntual en dos perfiles. Cinco
cortes mantuvieron paridad profunda tras captura, incorporación y cancelación
de dos trabajos, incluidos los cortes antiguos. Dieciséis filtros/vistas
también pasaron paridad profunda. Quedan
sin cerrar backfill independiente, publicación en el commit para todos los
cambios, costo de certificado anual, búsqueda, inspección, entregadas,
fronteras de reloj y puerta HTTP de cinco
minutos. Ningún experimento habilita el fast path en producción todavía.

## Corte vectorial: resultado y límite actual

Un primer esquema de refs+pins por fila se descartó en clon anual: 20 actores,
3 cortes cada uno y 9 949 IDs por corte escribieron 596 940 refs y otros tantos
pins; p95 del SQL de inserción 3 797 ms, WAL 434,8 MB y crecimiento de base
224 MB. La sonda ejecutó SQL directo con el mismo actor para los 60 cortes;
acredita presión de filas, no latencia HTTP ni autorización.

La alternativa `bigint[]` por corte, con igual cardinalidad y concurrencia,
midió p95 de inserción 183,2 ms, GET de 50 p95 5,29 ms, WAL 2,19 MB y
crecimiento de base 2,34 MB. Sigue siendo una sonda SQL sin endpoint. La
migración 102 local instala `read_query_vectors`, versiones inmutables,
estado certificado y retiros por generación; el lector legacy sigue separado.
La base nueva migrada y sembrada pasó 18/18 pruebas focales, incluyendo
actor, permisos, TTL, cursor, contrato del vector, certificado, GC generacional
y compatibilidad de Producción/Salud. La instalación sin semillas terminó con
exit 0. Un ensayo HTTP aislado adicional pasó 2/2: resumen SQL exacto,
inicio de una UP con resumen exacto tras el commit, RR antigua que conserva
v1 y fallo forzado del publicador que deja `certified=false` sin revertir el
inicio de negocio. No acredita captura, corrección o cancelación como
publicaciones incrementales, ni latencia HTTP mixta.
El GET y el resumen HTTP aún usan el lector canónico; la ruta rápida no se
activará sin publicación transaccional y paridad de `/produccion/resumen`.
El helper compartido admite 100 filas para respetar Órdenes; la ruta de
Producción conserva su máximo de 50. Una prueba focal con 100 filas, cola de
51 y rechazo de 101 pasó 3/3 en base aislada. La fuente de backfill low-auth
(`produccion.leer`, sin lectura comercial, economía ni BI) coincidió por clave
en **9 948 filas públicas y hechos angostos** del clon anual dentro de una RR.
Su lectura costó 2 105 ms frente a 160 ms del oráculo ya caliente; esos tiempos
no son A/B equivalente. Un empate de `submitted_at` alteró el orden fuente de
pendientes entre dos lecturas. El worktree añade desempates canónicos por
orden/trabajo para los pendientes. Una prueba con dos trabajos del mismo
`submitted_at` y nueve vistas/subvistas comparó orden y fronteras de página
entre lecturas independientes, en semilla; la suite conjunta de certificado y
resumen pasó 5/5. `production_units.unit_number` ya es único por laboratorio en
la migración 022, así que el orden de UP por ese campo no tiene empate. Esto
todavía **no acredita** cursores ni todas las páginas del POST vector en
volumen anual. Compararlas antes de habilitarlo.

En ese clon el certificado tardó 4,37 ms inicialmente. Tras insertar 10 000
marcas sintéticas de un XID cubierto, cinco consultas secuenciales tardaron
8,33, 7,04, 6,57, 6,43 y 6,62 ms; el EXPLAIN marcó 3,96 ms, 10 161 bloques
en caché y cero lecturas físicas. No mide concurrencia ni una historia larga de
transacciones diferentes. El backfill aún no se publica ni certifica en
runtime; sólo se probó su derivación contra el oráculo. La página pública de
perfiles con `ordenes.leer` y los cambios distintos de `iniciarUnidad` siguen
en respaldo canónico.
Las secciones posteriores conservan la bitácora cronológica de sondas; cuando
mencionan refs por fila o ausencia de migración describen hipótesis anteriores,
no el diseño vectorial vigente.

## Hallazgo que fija el experimento

`POST /produccion/tablero/consultas` construye todo el modelo, filtra/ordena
todas las UP y guarda todos los bloques antes de responder. El resumen también
llama `buildFlowModel` sobre el conjunto. Materializar solamente la fuente
`LISTA_UNIDADES_SQL` como JSONB conserva esos dos recorridos y la escritura de
todos los bloques. La paridad de 9 061/9 061 filas RAW del SQL puntual acredita
la fuente individual. Las pruebas posteriores de resumen y páginas figuran
abajo; todavía no acreditan un lector incremental integrado al endpoint.

## Dependencias del contrato

| Salida | Fuente exacta actual | Condición para evitar el recorrido anual |
| --- | --- | --- |
| Unidad visible | SQL de UP, cabecera/obra/orden, ruta, NC y contexto comercial; `deriveProductionUnits` | Proyectar fila base e información de hermanas por orden; evaluar reloj/ajustes al leer o mantener clave de frontera. |
| Trabajos sin UP | Consulta separada de `leerUnidades`, `routing`, contexto de orden | Proyectar también pendientes y su transición atómica a UP; no desaparecen por paginar UP. |
| Orden, filtros y `totalItems` | `coincideUnidad`, `ordenarUnidades`, grupos por estación, buffer/espera/SLA | Claves SQL equivalentes y conteo en la instantánea elegida; la búsqueda `q` incluye textos de orden. Un filtro por `unidad` no reduce el costo del resumen global. |
| Filas de todas las páginas durante cinco minutos | Bloques íntegros en `read_queries` y `read_query_items` | Conservar bloques actuales o guardar referencias a versiones **inmutables** de filas; una página no puede releer el estado nuevo. |
| Estaciones, capacidad y restricción | `computeStationMetrics`, `computeActiveConstraint`, `computeCapacity` | Conteos y sumas por estación/estado, siguiente nodo, riesgo, retrabajos, proceso, espera y configuración; recomponer solo las estaciones. |
| KPI, SLA, calidad y validación | `computeExecutiveKpis`, `computeSla`, `computeQualityMetrics`, `validateModel` | Conteos/sumas, agrupación de riesgo por orden, y registros NC separados; mantener identidades y redondeos del motor. |
| Eficiencia y pronóstico | `flowEfficiencyTrend`, `flowEfficiencyKpi`, `computeForecast`, `prepararOperacion` | Agregados diarios por ventana y carga de rutas futuras; frontera de hora/día/30 días en zona del laboratorio. |
| Permisos/importes | `labScope`, `ambito`, `contextoComercial` | Aplicar autorización de la solicitud en corte y página; mantener importes fuera de filas compartidas entre perfiles. |

## Diseño conceptual inicial (histórico)

En un esquema aislado de un clon desechable, medir cuatro conjuntos por
`laboratory_id`: (1) hechos por UP/pendiente con dependencias de orden;
(2) contribuciones aditivas por UP a estación, día, SLA y calidad;
(3) agregados por estación/día/orden; (4) filas inmutables versionadas para
cortes de cinco minutos. El comando debe obtener resumen y `count(*)` desde
agregados, y solo los **ID y claves de orden** de la selección. Una página lee
hasta 50 filas de la versión que fijó el comando. Si se siguen comprimiendo
todas las filas en el POST, el experimento no cumple el objetivo estructural.

Forma de la consulta del experimento (nombres conceptuales, aún sin DDL):

```sql
-- Una sola instantánea RR y un número de versión certificado y visible.
SELECT version FROM projection_state
 WHERE laboratory_id = $1 AND certified = true;

-- Resumen: agregados acotados por estaciones, ventanas y órdenes en riesgo.
SELECT station_id, sum(wip_count), sum(wait_hours), sum(process_minutes),
       sum(sla_risk), sum(reworks), sum(incoming)
  FROM projection_station_current
 WHERE laboratory_id = $1 AND version = $2
 GROUP BY station_id;

-- Selección: guardar referencias y posición, sin materializar cada payload.
INSERT INTO projected_cut_refs(consulta_id, ordinal, unit_id, row_version)
 SELECT $3, row_number() OVER (ORDER BY station_rank, risk_rank,
          priority_rank, waiting_rank, unit_id), unit_id, row_version
   FROM projection_unit_keys
  WHERE laboratory_id = $1 AND valid_from <= $2
    AND (valid_to IS NULL OR valid_to > $2) /* filtros */;

-- Página: leer hasta 50 filas inmutables de la versión capturada.
SELECT r.ordinal, u.payload
  FROM projected_cut_refs r
  JOIN projection_unit_versions u ON
       (u.laboratory_id,u.unit_id,u.row_version)=($1,r.unit_id,r.row_version)
 WHERE r.consulta_id = $3 AND r.ordinal > $4
 ORDER BY r.ordinal LIMIT 50;
```

Contrastar con `EXPLAIN` índices por `(laboratory_id, claves de orden,
unit_id, valid_from)` y por `(laboratory_id, unit_id, valid_from, valid_to)`,
además de `(consulta_id, ordinal)` y `(laboratory_id, unit_id,
row_version)`. Cada escritura cierra sólo las claves afectadas y crea su
versión nueva; copiar todas las claves con cada commit sería inviable.
`q`, riesgo e inspección requieren claves o planes propios.
`waiting_rank` depende del reloj y de los empates tras `round1`: calcularlo
para la transacción o demostrar paridad de una clave estable. Los agregados
de estado presente y las ventanas históricas han de mantenerse separados para
no multiplicar conteos al sumar días. Este SQL sólo define el experimento;
no es una implementación ni afirma paridad del `ORDER BY` todavía.

Probar en la misma transacción `REPEATABLE READ` un corte canónico y el
experimental: resumen completo, totales, orden, todas las páginas, búsqueda,
inspección, riesgo, permisos e importes. Repetir tras captura, corrección,
cancelación, revocación y fronteras temporales. Cualquier discrepancia detiene
el experimento. La versión se asignaría con un contador transaccional
serializado por laboratorio; el XID no indica orden de commit. Los disparadores
de la migración 101 ya marcan cambios, pero agregar uno a `unit_changes`
invalida su fingerprint, y una marca no refresca los hechos. La futura
migración tendría que sustituir la certificación de cobertura, tratar cambios
globales y fallar hacia el lector canónico cuando no exista versión completa.
PostgreSQL 18 advierte que una transacción `REPEATABLE READ` que intenta
actualizar una fila cambiada desde su instantánea puede fallar por
serialización; el refrescador debe reintentar la transacción completa y el
lector conservar el respaldo canónico
([documentación oficial](https://www.postgresql.org/docs/18/transaction-iso.html)).

## Criterio de descarte antes de la migración 102

Medir en clon anual idéntico el almacenamiento, índices, WAL y latencia de
captura/corrección/cancelación de la proyección, junto con `EXPLAIN (ANALYZE,
BUFFERS)` del resumen, selección y página. Descartar esta forma si un GET o
POST normal sigue leyendo/procesando todas las UP, si la pérdida de cobertura
provoca respaldo frecuente, si la escritura crece materialmente o si la
retención de filas versionadas no cabe en disco. Comparar A/B/A del HTTP y RSS
con cuotas y estado de caché equivalentes antes de considerarlo candidato.

El primer corte útil de implementación requiere **modelo de agregados y
paginación con referencias durables** en conjunto. Una tabla RAW por UP por sí
sola sería un parche de SQL y no superaría esta puerta.

## Sondeo SQL del clon anual

El 2026-10-13 se consultó en solo lectura
`innovatech_erp_local_test_p5_anual_compacto`, marcada `entorno-prueba`. Tiene
126 814 UP, 122 707 entregadas y 4 107 activas/no canceladas. Un
`EXPLAIN (ANALYZE, BUFFERS)` de conteo de elegibles (activas más entregas de
30 días) recorrió 3 952 bloques y ejecutó en 45,08 ms. Un `SELECT` de 50
claves activas, unido a estación y prioridad administrativa, ordenado por
ordinal/prioridad/entrada/ID, ejecutó en 29,05 ms, con 6 240 bloques hit y
193 read. Estos son límites inferiores de factibilidad de SQL paginado: el
orden probado **no equivale** todavía al del motor (faltan SLA, espera
redondeada, pendientes y vistas especiales), y no hay resumen exacto. La
primera consulta simple de conteo tardó ~12 s de pared con caché fría o carga
del host; por eso no se usa como comparación de latencia del producto.

## Vertical de lectura estática probado

`dev/erp/volumen/p6-production-read-probe.mjs` corrió el 2026-10-13 mediante
`entorno-prueba.mjs` y `clonar-evidencia.mjs` sobre una copia desechable del
clon anual; el arnés eliminó la base al terminar (exit 0). Fijó una
instantánea `REPEATABLE READ`, calculó **una vez** la salida canónica con el
filtro predeterminado y la proyectó a tablas experimentales con resumen,
filas JSONB y referencias ordenadas del corte. La ruta experimental obtuvo
resumen, total y páginas desde PostgreSQL, sin invocar el motor en el comando
ni en cada página. Comparó el JSON completo de resumen y 4 994 filas en las
100 páginas: **cero diferencias** en esa instantánea.

| Fase local, una corrida | Tiempo |
| --- | ---: |
| Lector canónico + filtro y orden | 1 859,5 ms |
| Backfill canónico a JSONB | 508,6 ms |
| Crear referencias SQL del corte | 13,7 ms |
| Leer las 100 páginas de 50 | 193,0 ms total |

Las filas proyectadas ocuparon 13 656 064 B y las referencias 761 856 B
(tamaño de relaciones con índices). Esto prueba la viabilidad mecánica de
separar preparación y lectura, pero **no** es una comparación HTTP A/B/A:
el costo de backfill se trasladó fuera del comando y sólo se midió una
instantánea local. Además, la fila y el resumen fueron obtenidos del motor
canónico; no hay aún agregados SQL independientes, refresco incremental,
fronteras de reloj, versiones posteriores, permisos entre corte y página ni
cobertura del disparador. Esas omisiones impiden llamarlo candidato de P6.

## Costo del rebuild completo tras una captura

Una segunda sonda en el clon anual repitió el backfill, ejecutó una captura
real mediante la API y reconstruyó una segunda generación después del commit
de negocio. La captura añadió un trabajo pendiente: 4 994→4 995 filas, con
paridad del resumen y primera página, y visibilidad correcta de la generación
anterior para un lector `REPEATABLE READ` ya abierto. La fase de cálculo duró
353 ms; insertar toda la generación, actualizar estado, crear referencias y
confirmar tomó **774 ms**. Produjo **13 734 584 B de WAL** solo en esa
reconstrucción; las filas de dos generaciones ocuparon 27 181 056 B y las
referencias 1 474 560 B. El RSS muestreado pasó de 278 626 304 B a un pico
de 376 504 320 B en el proceso de la sonda.

Con ~2,24 millones de eventos de UP en 260 días de carga (~8 600/día), una
reconstrucción completa por evento exigiría del orden de 118 GB de WAL/día
si el costo observado se repitiera, antes de índices/retención y carga de
escritura; **se descarta como política de actualización**. El rebuild completo
puede seguir siendo una operación de recuperación. Esta prueba tampoco fue
atómica con la captura: entre el commit de negocio y el de la generación hay
una ventana que requeriría marca dirty y respaldo canónico. La sonda intentó
después una corrección y recibió 409 por no haber devuelto primero la orden;
la base fue eliminada y no se usa ese paso como evidencia.

Una tercera sonda creó una UP mediante captura/aprobación y registró un inicio
real. La marca `unit_changes` tuvo ámbito `unit`. Versionar una fila RAW y
publicar un agregado **parcial** de estación tomó 1,625 ms y 2 336 B de WAL;
el lector RR antiguo conservó v1 y uno nuevo vio v2. Este inicio no cambió
las contribuciones seleccionadas de WIP/espera/proceso al instante. El estado
experimental quedó `certified=false`: no acredita aún el resumen completo.
Se prepara un avance de estación para medir una resta y suma materiales.

El avance real de la misma UP, ejecutado en otro clon limpio, movió
`escaneo`→`recepcion` y `processMin` 20→10. La lectura RAW puntual duró
26,81 ms y la derivación pública puntual 24,16 ms. La publicación de nueva
fila, resta de la contribución de Escaneo, suma en Recepción y versión de
estado duró 4,31 ms y generó 2 608 B de WAL; el lector RR viejo vio v1 y uno
nuevo v2. La fila RAW de esa UP midió 1 689 B y su contribución parcial 99 B.
El subtotal de Escaneo quedó en cero y el de Recepción en uno. La base fue
eliminada (exit 0). Es un **límite inferior**: no incluye actualizar todos los
agregados del resumen ni mantener un corte completo con permisos y reloj.

En otro clon se amplió la comparación posterior al avance a la contribución
completa de estación obtenida con `unidadesBajoDemanda`: estación, conteo,
WIP, espera, proceso, riesgo, retrabajos, pendiente y siguiente estación
coincidieron exactamente con la misma UP del tablero canónico tras el commit.
La lectura RAW puntual tardó 21,71 ms, publicar la contribución parcial y la
versión 6,62 ms/2 176 B de WAL; RR antiguo/nuevo conservó v1/v2. El campo
`contribution_ms` de esa corrida incluyó por error el cálculo posterior del
tablero canónico completo usado como oráculo y **no mide** la derivación
puntual; el temporizador se corrigió para la siguiente corrida. `certified=false`
permanece porque la contribución de una UP no completa el resumen global.

Con el temporizador corregido, otro clon post avance dio: fuente RAW puntual
29,56 ms, estructura 9,23 ms, `unidadesBajoDemanda` puntual 53,77 ms,
oráculo canónico completo **1 919,94 ms**, publicación parcial 10,12 ms y
2 176 B de WAL. La contribución puntual siguió idéntica a la del oráculo y
RR v1/v2 se mantuvo. La diferencia entre 53,77 ms y ~1,92 s explica el
error de medición previo, pero una sola UP no representa todos los cambios
ni el costo de persistir el resumen completo.

## Mapa de descomposición exacta del resumen

El resumen público se construye en `resumenTablero`, que elimina los arrays
de UP pero conserva métricas derivadas de ellos. Para obtenerlo sin
`buildFlowModel` sobre 9 000 UP por solicitud se requiere:

| Campo visible | Contribución y frontera necesarias | Lectura acotada propuesta |
| --- | --- | --- |
| `parametros`, `estructura`, visibilidad de economía/costos, `hayOrdenes` | Ajustes y estructura de laboratorio, historial de 30 días, BI autorizada, reloj y permisos de la petición; cambios de catálogo/ruta son globales. | Reusar fuentes cacheadas/certificadas actuales, `EXISTS` de órdenes y autorización actual. `now` nunca es dato proyectado permanente. |
| `model.stations`, `constraint`, `capacity` | Por UP activa: estación, estado WIP, siguiente nodo, espera, proceso, riesgo y retrabajos; por pendiente: estación inicial e incoming; procesadas hoy por eventos. Los puntajes/restricción combinan máximos, sumas, medias y umbrales. | Contadores y sumas por estación; recomponer fórmulas sobre ~7 estaciones. La espera de UP no iniciadas varía con el reloj y exige agregado temporal o escaneo de **claves activas**, no de historial anual. |
| `model.kpis`, `periodo` | Throughput, WIP, retrabajo, riesgo y capacidad salen de estaciones; OTD/lead time/throughput ayer de historial; eficiencia usa sumas de segundos medidos y promedios de estimación por día con redondeo doble. | Agregados por día y estado; conservar los operandos antes de redondear. Un cambio de ventana 7/14/30 días debe recomponer desde buckets diarios. |
| `model.sla` y `sla.buckets/counts` | Conteos por SLA, minutos comprometidos de UP en riesgo, cinco intervalos de buffer, peor buffer por orden y predicción por umbral. Buffer de UP activa cambia con cada instante. | Claves activas con fecha compromiso, restante de ruta y umbral evaluadas contra `transaction_timestamp`; agregado por orden para riesgo. Las listas de UP se eliminan del resumen pero sus conteos/ordenaciones permanecen. |
| `model.calidad` y `validacion` | Conteos por estado, NC abierta por UP activa, liberadas, coincidencia con registros NC y ecuaciones de capacidad/WIP/pronóstico. | Deltas por UP y NC, recomponer comprobaciones con mismos redondeos y textos. `ncRegistros` se elimina del JSON, pero su cardinalidad interviene en `validacion`. |
| `model.pronostico`, `parametros.capacityForecast` | Carga futura por nodo de ruta de cada UP activa y pendiente, WIP, retrabajo, materiales bloqueados, NC abierta, capacidad y días hábiles. | Contribución por UP/pendiente a cada estación futura; recomponer sobre estaciones. Cambio de ruta/ajuste invalida lote o dispara respaldo. |
| `model.eficienciaSerie` | Por UP entregada en ventana: día, visitas, segundos de proceso/ciclo y estimación individual; promedio estimado se redondea por día y después por periodo. | Buckets diarios con suma, conteo y cobertura, conservando orden/semántica de coma flotante donde afecte paridad exacta. |
| `model.destajo` | Actualmente fija cero para registros/pagables y cuenta UP activas incorporadas sin registro. | Derivar del contador activo incorporado. |

Las filas paginadas añaden otro problema: `order`, importes, búsqueda libre,
`waitingHours`, `sla` y `etaTs` dependen de permisos, contexto de orden y hora.
Guardar un JSON público calculado para un perfil/instante no sirve a todos.
La proyección compartible debe guardar hechos no autorizados por sí mismos;
el POST evalúa claves/filtros al reloj de su transacción y la página conserva
una versión inmutable de la presentación ya autorizada o referencias a hechos
versionados más su contexto de autorización.

**Decisión de viabilidad:** la lectura acotada es plausible, pero aún no hay
paridad del resumen a partir de contribuciones. Los campos de reloj y las
medias/redondeos son el bloqueo concreto para certificarla hoy. El siguiente
incremento debe extraer las fórmulas del motor a funciones que acepten
operandos agregados y comparar JSON completo de resumen en la misma
instantánea para todos los perfiles; después probar capturas, avances,
correcciones y fronteras temporales. Solo entonces corresponde la migración
102. El refresco RAW puntual probado no autoriza servir `certified=true`.

### Primera paridad de operandos: estaciones

`p6-production-station-summary-probe.mjs` aisló las contribuciones de 4 994 UP
activas del modelo canónico y las agrupó en PostgreSQL por estación y siguiente
estación. Reconstruyó explícitamente los campos de las siete estaciones desde
contadores, sumas y configuración; la comparación campo por campo con
`model.stations` dio **7/7 estaciones exactas**, sin propiedades heredadas del
resultado esperado. Insertar las contribuciones y agrupar tardó 31,45 ms en
el clon anual; la tabla experimental ocupó 516 096 B. El arnés eliminó la
base al terminar (exit 0). La fuente de esas contribuciones siguió siendo
`data.model.units`, por lo que la prueba valida la descomposición de la
fórmula, no el costo de construirla desde RAW ni la frescura tras escritura.

La sonda se amplió en otro clon limpio a capacidad y calidad. Sobre 9 948 UP
del modelo (4 994 activas), los objetos completos `model.capacity` y los
contadores/`porEstado` de `model.calidad` coincidieron exactamente; el arreglo
`ncRegistros` se excluyó porque procede de registros NC, no de UP. Agrupar
estaciones tomó 27,61 ms e insertar/agrupar calidad 37,96 ms. Los tres
componentes siguen alimentados por `model.units` canónico: todavía falta
construir sus contribuciones desde RAW puntual y probar deltas tras escritura.

La exactitud temporal impide almacenar una única suma de espera. El motor
redondea `waitingHours` por UP a décimas de hora **antes** de sumar por
estación (`shared/flujo/motor.js`, derivación y métricas); recalcular la suma
sin los puntos de redondeo por UP daría resultados distintos. Un agregado
temporal necesita registrar las próximas fronteras de seis minutos de las UP
activas o evaluar esas claves con el reloj de la transacción. `bufferH` y SLA
también cambian en fronteras de reloj; ninguna versión certificada puede
ignorarlas al cruzar una frontera sin escritura.

Un tercer clon probó la segunda alternativa: leer sólo `entered_at` y
`started_at` de las **3 133 UP WIP** desde `production_units`/`stations` y
sumar en SQL los tiempos redondeados por UP al reloj de la transacción. Las
siete sumas y sus medias `waitH` coincidieron con el modelo canónico; la
inserción de hechos angostos y `GROUP BY` costó 15,29 ms. La prueba eligió IDs
WIP mediante el oráculo canónico para aislar la aritmética; un lector real
debe sustituir esa lista por predicados/indexación de estado certificados.
Demuestra que la espera puede calcularse sin cargar arrays de UP en Node,
pero todavía no mide el costo de selección de IDs ni SLA/buffer.

La restricción publicada (`constraint`, incluida la siguiente estación) se
recompuso sobre las siete filas agregadas y coincidió exactamente tras quitar
los arreglos de UP que `resumenTablero` tampoco publica. La comparación usa
igualdad estructural; una comparación por `JSON.stringify` produjo un falso
fallo al ordenar de modo distinto las claves de objetos equivalentes.

Al enumerar las claves de `resumenTablero` público contra la cobertura de la
sonda, quedan por derivar **`kpis`, `sla`, `destajo`, `pronostico`, `periodo`,
`validacion` y `eficienciaSerie`**. `units` y `calidad.ncRegistros` aparecen
en el JSON público como arreglos vacíos por contrato, sin costo de derivación.
Por tanto no existe todavía una proyección de resumen público completa ni
puede marcarse una generación `certified=true`.

La siguiente corrida derivó `model.sla` público completo desde una tabla de
hechos angostos por las 4 994 UP activas: `dueTs`, duración restante de ruta,
minutos restantes, orden y condición de pendiente. SQL calculó el buffer y
su clase al reloj de la transacción, órdenes distintas en riesgo, minutos
comprometidos, predicción y cinco buckets. Coincidió exactamente con el
oráculo; insertar/agrupar tomó 26,87 ms. El periodo se leyó con
`leerHistorial` y `historiaYPeriodo`, sin `buildFlowModel`, y también coincidió
exactamente (6,37 ms). Los operandos SLA iniciales aún fueron extraídos del
modelo canónico; falta probar su backfill/refresh desde RAW puntual, así como
los demás campos del resumen.

La última ampliación reconstruyó explícitamente **todo el JSON público** de
`resumenTablero` y comparó igualdad estructural: cero diferencias en 9 948 UP
del modelo y siete estaciones (`public_summary_parity=true`, exit 0). KPI y
destajo coincidieron; los KPI se obtuvieron con el motor existente sobre
9 948 hechos **angostos** (`delivered`, estación, estado, SLA y eficiencia),
estaciones/capacidad/periodo ya agregados. La llamada KPI tardó 2,53 ms.
Pronóstico, validación y serie de eficiencia coincidieron al pasar esos hechos
angostos más NC del modelo canónico; sus fórmulas tardaron 2,62 ms. Esto
acredita que el JSON puede componerse desde operandos menores sin volver a
derivar cada UP en ese paso. **No acredita todavía un lector incremental:**
el backfill de varios operandos provino de `model.units` y
`CAPACITY_FORECAST`/NC de la preparación canónica. Pasar 9 948 hechos por GET
normal tampoco es aún el diseño final; KPI/serie histórica requieren buckets
diarios retenidos y el resto puede recorrer solo hechos activos angostos. La
paridad de una instantánea no certifica escrituras posteriores ni frontera de
reloj para todo el resumen.

### Primer delta del resumen público tras escritura real

`p6-production-summary-after-write-probe.mjs` creó una tabla de 9 949 hechos
angostos en un clon anual y ejecutó un avance real de una UP sintética de
Escaneo a Recepción. El backfill inicial procede todavía del lector canónico,
pero el hecho cambiado se leyó de la fuente puntual de Producción. El JSON
público completo de `resumenTablero` coincidió antes y después del avance,
sin claves discrepantes (`before_parity=true`, `after_parity=true`, exit 0).
En la instantánea posterior, leer los hechos y recomponer el resumen tardó
270,77 ms frente a 1 098,83 ms del oráculo global. Actualizar el hecho puntual
y el contador experimental tomó 1,21 ms y generó 1 456 B de WAL; tabla e
índices ocuparon 11 583 488 B. El arnés eliminó la base.

Esta sonda demuestra descomposición exacta para **ese avance**, aún no una
arquitectura publicable. NC y BI se conservan del estado anterior porque el
avance ensayado no los cambia. El refresco experimental sucede fuera de la
transacción de negocio. El `UPDATE` del hecho conserva v1 para un lector RR
que ya estaba abierto, pero no para una página abierta después del commit:
el corte de cinco minutos requiere filas históricas inmutables. Captura,
corrección, cancelación, filtros/orden/páginas, cobertura de marcas y costes
concurrentes siguen sin probarse. La cifra de 270,77 ms tampoco acredita el
límite de RSS ni el p95 sostenido.

### Agregado diario y reloj del corte

La sonda de eficiencia diaria agregó en PostgreSQL las contribuciones
históricas y devolvió **11 filas de día**, en vez de leer 9 948 hechos en
Node. Tanto la serie pública completa como el KPI `flowEff` (valor, fuente,
delta y cobertura) coincidieron exactamente con el canónico; la consulta
tardó 20,49 ms en el clon anual. Sigue pendiente un índice por fecha de
entrega y el backfill independiente del modelo. Los demás componentes del
resumen todavía leen todos los hechos angostos en el prototipo v1/v2.

`p6-production-sql-cut-probe.mjs` probó un corte con filas base inmutables y
referencias por generación. El orden de 4 995 filas con filtro predeterminado
coincidió inicialmente; después de un avance, una página del corte anterior
continuó idéntica. Construir los dos índices de referencias costó 28,26 y
25,93 ms en la primera corrida; guardar una nueva fila y referencias del
segundo corte emitió 1,54 MB de WAL. **El orden del segundo corte falló**:
dos UP empatadas en espera a décimas cambiaron de orden cuando el lector
canónico avanzó unos segundos. La clave temporal de las demás filas había
quedado congelada en el backfill. La segunda corrida confirmó el mismo tipo
de diferencia, en otra posición (82), con los demás criterios iguales.
Por eso una nueva consulta debe recalcular espera/SLA con el reloj de su
transacción. Además, el payload visible de cada UP tiene edad, eficiencia,
ETA y buffer dependientes de ese reloj: ordenar de nuevo sin recomponer esos
campos tampoco cumple paridad. El experimento aún no demuestra corte completo
ni autoriza integrarlo al endpoint.

Un ensayo posterior calculó en SQL las contribuciones activas de estación al
reloj de la transacción, tanto antes como después del avance real. Las siete
estaciones coincidieron en unidades, WIP, espera redondeada por UP, proceso,
riesgo SLA, retrabajos e incoming. Cada consulta devolvió 1 486 B y tardó
20,72/23,11 ms. El mismo prototipo aún leyó 9 949 hechos en Node para el
resto del resumen (125/340 ms de lectura y composición, según instantánea),
por lo que la reducción final sigue pendiente. RSS observado: 315,4 MB en
un proceso aislado; no prueba 20 solicitudes concurrentes ni 512 MiB en
aceptación. El clon se eliminó con exit 0.

El prototipo completó la composición del **JSON público entero** desde
contexto de configuración/historial y agregados SQL. La ruta estricta llama
`contextFromSources(c,[])`: no carga hechos completos ni usa `model.units`
para producir el resultado. Reconstruye estaciones, capacidad, restricción,
calidad, SLA, destajo, los diez KPI, pronóstico, validación y serie de
eficiencia. Igualdad profunda exacta antes y después del avance real
(`strict_summary_before=true`, `strict_summary_after=true`, exit 0). En el
clon anual, contexto+SQL+composición tardó 79,89/83,89 ms; el oráculo global
posterior tardó 836,47 ms en la misma instantánea RR. El agregado activo
devolvió 2 281 B y el histórico 11 filas de día. La tabla experimental aún
guarda hechos JSON con backfill canónico y varias consultas SQL recorren esa
tabla; el contrato de fuente incremental, índices/costes bajo concurrencia y
política de cobertura siguen pendientes. NC, BI, visibilidad económica y
`hayOrdenes` se tomaron del contexto anterior para este avance, por lo que
captura/corrección/cancelación siguen sin acreditarse.

Una corrida de **20 lectores simultáneos** de esa ruta estricta, en un único
proceso contra el clon anual, midió p95 1 615 ms, máximo 1 619 ms y RSS pico
Node 255 492 096 B. La CPU de Node para la oleada fue 123 ms usuario y 18 ms
sistema; PostgreSQL registró +308 238 bloques de búfer acertados, +202
leídos, +1 550 640 tuplas devueltas internamente y +183 664 640 B de
temporales. Cada respuesta pública ocupó 53 708 B. El proceso conservaba
también el oráculo y el backfill en memoria, por lo que no es una prueba HTTP
comparable con la puerta de cinco minutos. Los temporales y scans de la
tabla JSON son un costo real por resolver antes de adoptar esta vía.

### Concurrencia, derrames y página temporal (2026-10-13)

`EXPLAIN (ANALYZE, BUFFERS)` de la ruta estricta mostró dos sorts externos:
el agregado por estación derramó 557 bloques con 4 995 hechos activos y
el diario de eficiencia, 566 bloques con 4 954 hechos entregados en la ventana.
En un A/B/A de veinte lectores en el mismo clon, índices de expresión para
estación activa y día de entrega redujeron los temporales de 183,7 a 93,0 MB,
pero el A2 sin índices quedó en 101,8 MB porque `ANALYZE` cambió también el
plan de estación. El p95 fue 1 700/1 253/1 309 ms: cache, estadísticas y
plan cambiaron entre fases; no se puede atribuir el ahorro de latencia al
índice. La tabla con índices ocupó 11,70 MB, incluidos 1,59 MB de índices.

`sqlEfficiency` no necesita `ORDER BY day`: `efficiencyFromSql` recompone la
serie usando el orden fijo de `history`. En la misma transacción RR, el JSON
público completo sin ese orden coincidió con el lector canónico. Otro A/B/A
sin índices midió temporales de 101,8/13,9/92,6 MB; EXPLAIN cambió el
agregado de eficiencia a hash sin derrame. Los p95 fueron
1 103/1 393/1 438 ms, por lo que esta prueba acredita menos temporales y
paridad, no una mejora de p95 bajo concurrencia. Se detiene la afinación de
SQL hasta cerrar página y actualización transaccional.

`p6-production-page-overlay-probe.mjs` almacenó filas base inmutables y
operandos de tiempo, guardó referencias ordenadas con reloj de corte y
recompuso sólo 50 filas por página. En clon anual, el filtro predeterminado
dio **paridad profunda de orden y JSON en 4 995/4 995 filas** antes y después
de un avance real; la primera página del corte anterior permaneció idéntica
después del commit. La ruta incluyó 645 trabajos pendientes en Escaneo y 242
en Recepción; su espera fija en cero preservó los desempates. Los cortes SQL
costaron 35,83 y 41,03 ms. La tabla de versiones ocupó 32,07 MB; referencias
de dos cortes, 1,57 MB; guardar la nueva versión y el corte produjo 1,40 MB
de WAL. La primera versión del ensayo tomó la versión nueva del oráculo completo
para aislar la capa de página y el reloj se fijó antes de insertar el corte.
Una repetición sustituyó la fila v2 por `unidadesBajoDemanda` después del
avance, sin tomar el payload del oráculo global. La fuente puntual tardó
60,68 ms; sus campos estáticos no tuvieron diferencias y el overlay mantuvo
paridad profunda de las 4 995 filas, incluido el corte anterior (exit 0).
La fuente sigue ejecutándose después del commit de negocio; la estructura,
NC y contexto global aún deben versionarse o certificarse para que la
publicación ocurra atómicamente. No hay aún autorización, TTL ni retención/limpieza integrada. La prueba no
acredita filtros especiales ni frescura cuando
otra transacción confirma durante el corte.

Una ampliación de `p6-production-page-overlay-probe.mjs` creó cinco cortes
inmutables sobre una orden de dos trabajos. La versión v3 usó la fuente SQL
puntual de pendientes (17,02 ms) y no el payload canónico; la v4 retiró dos
pendientes y publicó dos UP de `unidadesBajoDemanda`; la v5 retiró ambas UP
tras cancelación. Captura, incorporación, cancelación y las páginas de cortes
viejos tuvieron **paridad JSON profunda completa** con el lector canónico
(exit 0). Los tres cortes añadidos tardaron 38,22/33,39/37,94 ms y,
junto con seis versiones, generaron 5,30 MB de WAL en ese ensayo. Una primera
corrida falló al cambiar `flowEfficiency` de una UP antigua: el operando
`started_at` de su versión v2 se había tomado antes del avance. La fuente
puntual ahora refresca ese operando; el overlay vuelve a evaluar las filas
al reloj fijo de cada corte y la repetición pasó. Esta prueba confirma el
filtro predeterminado y transiciones de dos claves; la publicación todavía
ocurre después del commit.

`p6-production-summary-after-write-probe.mjs` añadió las mismas tres
transiciones sobre hechos angostos: después de captura insertó dos pendientes
de fuente puntual, tras incorporación los sustituyó por dos UP puntuales y
tras cancelación retiró ambos. En cada estado, `publicSummaryFromSql` compuso
el **JSON público completo** desde agregados SQL sin leer `model.units` para
la composición y coincidió en igualdad profunda con `resumenTablero` (exit 0).
El lector canónico sólo sirvió de oráculo. La fuente pendiente costó 41,11 ms
en esa corrida. Los hechos iniciales siguen siendo un backfill canónico y las
tres publicaciones se hicieron después de cada commit de negocio; el ensayo
no demuestra frescura atómica, retención de resumen por corte ni cobertura.

La selección SQL sobre las versiones v5 y el reloj congelado pasó igualdad
profunda de **orden y todas las páginas** en 16 filtros/vistas (exit 0): UP,
orden, estación, categoría, prioridad, dentista, clínica, incorporadas,
SLA ok/en riesgo/incumplido, prioritarias, hoy, vista riesgo y una combinación.
Las cardinalidades fueron de 1 a 4 108 y cada corte costó 19–55 ms en la
corrida aislada. La búsqueda textual `q`, inspección y `entregadas=true`
quedan fuera del camino experimental hasta tener equivalencia exacta; hoy
deberían usar el canónico. El SQL filtra payload y operandos versionados,
sin consultar filas actuales durante la página.

### Contrato de publicación transaccional pendiente

La versión siguiente no debe publicarse después de confirmar la operación
comercial o de flujo. Dentro de la misma transacción, el escritor tiene que
obtener las claves afectadas, leer su fuente puntual, calcular operandos y
contribuciones, retirar las claves que desaparecen y guardar filas inmutables
con una generación. Si un cambio global o una fuente no cubierta impide esa
actualización, publica una marca de invalidez en esa misma transacción y el
primer lector posterior usa el canónico. La marca 101 ya enumera escrituras
de fuente por UP, trabajo, orden y global y certifica que sus disparadores
siguen presentes; por sí sola no prueba que una proyección esté completa.

La certificación debe comparar *marcas visibles en la instantánea RR* con
refrescos exactos confirmados para esas mismas marcas; no puede usar el mayor
XID como orden de commits. El backfill inicial requiere una instantánea
guardada y prueba de que cada marca posterior visible quedó cubierta, incluso
si una transacción comenzó antes del backfill y confirmó después. Un cambio
de esquema, pérdida del certificado, reinicio sin estado válido o marca global
sin recálculo completo activa respaldo canónico. El refresco en commit no
debe depender sólo de `commandRoute`: hay escrituras del planificador,
despachador y mantenimiento que pasan por la base sin ese gancho. Para ellas
la marca relevante fuerza respaldo hasta reconciliación certificada.

La lectura POST toma generación, resumen, contexto y reloj dentro de la
misma RR; escribe refs ordenadas a versiones inmutables y guarda actor, hash
de autorización, expiración y filtros como `read_queries` vigente. Cada GET
valida de nuevo actor/hash/TTL y resuelve únicamente sus 50 refs. Las filas
versionadas sobreviven al menos hasta que expire el último corte que las
referencia; limpieza de refs vencidas y después de versiones huérfanas, por
laboratorio. Un corte anterior mantiene reloj/contexto/versiones aun cuando
una escritura nueva confirme. La rutina de limpieza no debe borrar ninguna
versión aún referenciada ni anticipar la expiración de cinco minutos.

`p6-production-write-fanout-probe.mjs` recorrió una orden sintética de dos
trabajos en el clon anual (exit 0). Captura añadió dos claves pendientes,
pero `unidadesBajoDemanda(orderId)` devolvió cero: esa función lee UP, no
trabajos sin incorporar. Corregir la descripción de ambos trabajos confirmó
una marca de fuente sin cambiar ninguna fila pública de Producción en esta
prueba. Incorporar retiró las dos claves pendientes y añadió dos claves UP;
la lectura puntual devolvió ambas UP con cero diferencias estáticas frente
al oráculo. Cancelar retiró ambas UP del tablero canónico, mientras la
lectura puntual todavía devolvió las dos filas canceladas. Por tanto, el
refresco debe leer pendientes por orden/trabajo, reconciliar todas las claves
anteriores contra las elegibles nuevas y publicar tombstones; no basta el
`unitId` cambiado ni interpretar toda fila puntual como visible. Las cuatro
lecturas puntuales tardaron 28–37 ms. Este ensayo usó el lector canónico para
enumerar claves afectadas y no mide un refresco en commit.

La fuente puntual pendiente se prototipó con la misma selección SQL de
`leerUnidades`, acotada a `o.id=$2`, más estructura y contexto comercial de
esa orden. Alimentó `prepararOperacion`/motor con el reloj del corte. En
captura y después de corregir ambos trabajos, las dos filas pendientes
coincidieron en JSON profundo con el canónico tanto para `produccion.leer`
como para `produccion.leer` + `ordenes.leer` (exit 0); cada lectura puntual
tardó 12–15 ms. El contexto comercial se omite para el primer perfil. Una
sonda previa produjo cuatro variantes en `order.work` porque su JOIN usó
`w.work_revision` en ambos lados: se corrigió a `wv.work_revision` y la
diferencia desapareció. No se atribuye ese fallo a la caché del producto.
Durante el PATCH real, `health_changes` aumentó uno, `unit_changes` tres y
`unit_change_valid()` permaneció verdadero. El lector fresco también igualó
la fuente puntual; el POST/GET HTTP filtrado por orden devolvió dos filas.

El ensayo actual **no implementa** este contrato. La tabla de 32 MB es un
backfill experimental de payloads públicos y operandos, no una migración
aplicable. A 4 995 refs por corte y 1,8 MB para dos cortes, el coste de WAL y
almacenamiento debe medirse con la cadencia real y limpieza continua antes de
habilitar el camino. Configuración, catálogo, sedes, usuarios, NC y BI se
tratan como dependencias compartidas: hasta probar su fanout y versión, su
marca produce respaldo canónico, no actualización puntual supuesta.

El `commandRunner` ofrece un punto de publicación para los comandos del API:
después de `execute` y de registrar la operación confirmada, antes del
`COMMIT`. Replay y rechazo no deben refrescar. El callback ve las marcas de
su transacción, incluida una captura que todavía no tiene UP; publica
versiones/contribuciones o registra invalidez en la misma transacción. Un
error que impida ambas cosas revierte operación y proyección. Los escritores
fuera de `commandRunner` quedan cubiertos sólo mediante marca certificada y
respaldo hasta reconciliación. Este gancho está diseñado, **no implementado**.

Presupuesto preliminar, no medición estable: 1,57 MB de refs/índices para dos
cortes implica unos 0,79 MB por corte de 4 995 filas. Con 20 actores a un
corte por minuto y cinco minutos de vida serían hasta 100 cortes, unos 79 MB
de refs antes de retención por actor; el límite vigente de tres cortes por
actor/recurso podría reducirlo a unos 60 cortes, si se aplica igual. El
ensayo de tres cortes y seis versiones produjo 5,30 MB de WAL, pero incluye
la transición multi-clave y no representa la tasa normal de escrituras. Se
necesita medir publicación, poda y WAL en régimen, y demostrar que la tabla
reutiliza espacio sin crecimiento sostenido, antes de usar esta cifra como
presupuesto de Railway.

### Estado del candidato experimental del 13 de octubre

Las secciones anteriores describen sondas previas. El worktree aislado ya
contiene un backend experimental de vector `bigint[]` por corte (migración
102), escritor y lector con actor/hash de autorización/TTL comunes, backfill
independiente para perfil `produccion.leer`, resumen SQL, página de 50 con
reloj congelado y bandera de lectura apagada por defecto. En clon sembrado,
la focal alcanzó 8/8: backfill dos generaciones, corte predeterminado con
igualdad profunda de resumen, orden, todas las páginas y payload, GET HTTP
con permisos, y respaldo tras cambio de configuración/ruta/catálogo. Esto
no acredita p95/RSS ni perfiles con economía, calidad o BI.

En esa revisión, el publicador transaccional de Inicio/Avance quedó **solo en invalidación**.
La fuente puntual anterior no era equivalente: omitía NC, incluía hermanas
canceladas o entregadas fuera de 30 días y usaba `clock_timestamp()` en vez
del reloj transaccional. Ante marca del XID, el hook deja
`production_board_state.certified=false` antes del commit y no escribe
versión ni cobertura; el siguiente resumen y corte usan el canónico. La
prueba focal se cambió para exigir esa conducta. Los
triggers globales experimentales de 102 para `settings_current`,
`settings_versions`, `route_versions` y `catalog_item_routing` son ALWAYS;
la huella ahora exige ese estado explícitamente. La prueba de réplica y
deshabilitación de trigger pasó en el candidato.

La instalación sin semillas de esta revisión de 102 falló primero en el
worktree experimental por acceso denegado al socket Docker. Tras integrar en
el candidato, el arnés aislado pasó 24/24 pruebas en base migrada/sembrada y
una instalación sin semillas en otro clon; ambos se eliminaron. El Sprint 2
posterior cerró el refresco puntual únicamente para Inicio; su evidencia y
pendientes vigentes están en [el plan](ERP-P6-PLAN-PRINCIPAL.md#sprints-pequeños-desde-el-13-de-octubre).
La puerta P6 sigue **NO GO**: faltan otras escrituras y perfiles/filtros,
presupuesto sostenido de disco/WAL y aceptación HTTP mixta de cinco minutos
con p95 y RSS ≤512 MiB.
