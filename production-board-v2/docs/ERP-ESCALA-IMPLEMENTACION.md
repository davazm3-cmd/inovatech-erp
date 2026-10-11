# Integridad de lecturas y rendimiento · implementación

Fecha: 2026-10-10. Rama: `feat/integridad-rendimiento`, desde `dev` en
`5f36e7ac278d86671bc84de25006a06843438ddb`. Este documento registra trabajo en curso;
no certifica capacidad ni autoriza producción, servicios de nube o migración de archivos reales.

## Cambios del primer bloque

- Órdenes: consultas autorizadas con corte consistente, filtros y conteos en el servidor,
  páginas de 50 filas y cursor estable. El corte dura cinco minutos; actualizar crea otro.
  La consulta mantiene pendientes antiguas, incluida la prueba de 400 días. El filtro
  «Por decidir» conserva canceladas antiguas y el permiso económico.
- Migración 082: almacenamiento temporal de proyecciones autorizadas, ligado al actor,
  laboratorio y autorización. Tres cortes por actor/recurso; lectura expirada o con
  autorización distinta devuelve un error explícito. Limpieza acotada al crear cortes.
- CSV: cursor de base de datos, archivo temporal privado, tamaño, cantidad y SHA-256.
  Se termina el artefacto antes de responder; la conexión se libera antes de transferirlo.
  La descarga comprueba su hash. No existe el recorte de 20 000 filas. Se limita a una
  preparación de exportación simultánea por proceso.
- Arranque: comprobaciones pequeñas de acceso en las conexiones; no ejecuta veinte
  veces los tableros completos. Cada comprobación SQL tiene plazo de un segundo.
- Migración 083: cálculo de líneas de material por conjuntos. Diferencias y consistencia
  reutilizan esa función; las pruebas comparan con el cálculo canónico por línea.
- Consumo por UP: cargos, movimientos, costos y lotes agrupados una vez por petición.
- Producción: medición de visitas por conjuntos, contrastada con la expresión canónica.
- Rentabilidad: selección directa de cargos para estimaciones de filas útiles, costos
  de canceladas unidos a su orden y cálculo compartido de filas y totales.

La interfaz general todavía usa las lecturas completas heredadas para construir su modelo
de flujo. No debe sustituirse ese conjunto por una página: alteraría los indicadores.
La paginación de Producción y sus métricas de servidor es un bloque pendiente separado.

## Evidencia y límites

Los resultados de volumen usan copias marcadas por `entorno-prueba` de la base sintética
conservada, en PostgreSQL 18 limitado a dos CPU y 3 GiB. La API corre en Node 22 en el Mac
sin límite equivalente. Las copias aplican migraciones nuevas y actualizan estadísticas;
no modifican el origen histórico. Los informes contienen SHA-256 de fuentes para distinguir
el código modificado de la revisión de origen.

El volumen conservado contiene 26 468 órdenes y deriva de replicar un grafo transaccional.
Sirve para investigar costos; no demuestra 26 000 ciclos independientes a 100 órdenes por
día laborable. El generador ahora falla si falta volumen o falla un trabajador, espera a
todos los trabajadores y renueva sesiones sin modificar las reglas de expiración. Su
prueba corta produjo 20 órdenes. El reparto laborable se ejecutó en una copia de esas
20 altas independientes; el escenario anual de 26 000 ciclos sigue por verificar. El
repartidor rechaza instantes duplicados y comprueba que un caso de 26 000 tiene exactamente
260 días con 100 órdenes por día, sin fines de semana. No modela feriados.

Resultados parciales, no una certificación de aceptación:

| Caso | Evidencia obtenida | Pendiente |
|---|---|---|
| Pendiente de 400 días | Prueba API de búsqueda y corte estable; incluida entre 4 811 órdenes elegibles de la copia anual | Navegador multipágina |
| Exportación superior a 20 000 | CSV de 26 469 filas frente al conteo de la base; prueba unitaria de 20 001 filas | Corte concurrente, aborto y recursos durante transferencia |
| Arranque habitual anual | 258–461 ms en las copias medidas, frente al fallo histórico del gancho | AWS y arranque bajo carga sostenida |
| Consumo por UP | Cinco respuestas 200; mediana caliente 932 ms | p95 concurrente y recursos |
| Rentabilidad | Cinco respuestas 200; mediana 250 ms después de unificar costos de canceladas | p95 concurrente y recursos |
| Diferencias | Cinco respuestas 200; mediana 1 577 ms, máximo 2 906 ms tras agrupar revisiones y diferir presentación | p95 concurrente y recursos |
| Salud | Primer bloque: mediana 8 452 ms; cierre local posterior: p95 hasta 1 570 ms sin caché y 1 153 ms tras cambio con veinte administradores | Año independiente, carga mixta sostenida y AWS |
| Veinte sesiones | 277 errores de 336 peticiones en las tres ráfagas: 94, 92 y 91; p95 de 10,6–11 s | Corregir saturación y repetir después de completar lecturas |

El evaluador sale con código 1 ante cualquier umbral incumplido. Omitir la carga mediante
`--sin-carga` queda registrado y no cuenta como capacidad aprobada. `--analizar` amplía
solamente el plazo del EXPLAIN en la copia aislada; no cambia los diez segundos del runtime.

La preparación histórica había insertado identidades explícitas sin avanzar sus secuencias.
Una captura adicional falló por folio duplicado en esa prueba. El copiador alinea las 44
secuencias de identidad solamente en el destino sintético, antes de los comandos adicionales.
El origen no se modifica. La prueba repetida pasó integridad; no pasó capacidad. Los registros
distinguen timeout de adquisición de conexión (cinco segundos) y cancelación SQL (diez segundos).
Crear el corte de órdenes tardó 983 ms en esa ejecución: aún incumple el presupuesto de 600 ms.

## Trabajo restante y orden

### Integración y siguiente bloque · 2026-10-10

El primer bloque se integró en `dev` (`1837fb3`) y en `main` mediante el
[PR #6](https://github.com/davazm3-cmd/inovatech-erp/pull/6), commit `94b5c54`,
con autorización de David y los cinco controles requeridos aprobados. Esto actualiza
GitHub; no acredita un despliegue. El destino de instalación sigue por confirmar.

La rama `feat/salud-hallazgos`, desde ese `dev`, separa conteos completos y selección
de cinco ejemplos en dos brechas de Salud. Mantiene selección, permisos e instantánea
transaccional. Evita ordenar el conjunto completo para contar. No introduce índices,
migraciones ni precálculos. Dos ejecuciones aisladas aprobaron 17 pruebas cada una
(con solapamiento entre suites); las 183 unitarias también pasaron.
En la copia grande, cinco lecturas respondieron 200: mediana 7 376 ms y máximo
15 070 ms. Sigue incumpliendo 2 000 ms; no se repitió concurrencia en este bloque.
La comparación con los 8 452 ms anteriores es orientativa, no una prueba controlada.

EXPLAIN en copias aisladas identifica el recorrido de visitas (1,73 millones de
eventos) y la conciliación de materiales como costos pendientes. Los índices candidatos
ensayados solo en una copia no demostraron una mejora suficiente y no se incorporaron.
La copia histórica contiene numerosas discrepancias de surtidos: debe contrastarse
la conservación de referencias de negocio durante su replicación antes de atribuirlas
al producto o certificar representatividad. No se modificó la evidencia de origen.
La reversión de este siguiente bloque consiste en retirar el cambio de API; no hay
estado persistente nuevo que revertir. Lint y build pasaron; persiste el aviso de
tamaño del paquete web. No se repitieron navegador, aislamiento ni la suite API
completa para este bloque sin cambios de esquema o interfaz.

### Salud · rendimiento local bajo 2 segundos e integración por CI

#### Estado vigente del objetivo de 2 segundos

David confirmó mantener el objetivo de 2 000 ms. Las mediciones históricas de esta
sección se conservan como antecedentes; no certifican el estado actual.

El [PR #7](https://github.com/davazm3-cmd/inovatech-erp/pull/7) contiene este bloque
para `dev`; su integración exige los cinco controles de CI aprobados. En las
verificaciones previas, cuatro controles aprobaron y la suite de API falló 910/911, dos veces,
en la prueba de un lector con instantánea antigua (conteo esperado 299, recibido
298 después de una corrección). Las trazas identificaron una causa del producto:
`transaction_id::text` también se llamaba `transaction_id`, y `ORDER BY transaction_id`
ordenaba el alias textual; elegía 9996 por encima del xid nativo 30039. El horizonte
subestimado permitía devolver una evaluación futura. En el Mac, todos los xids
recientes tenían la misma longitud y la suite completa pasaba. Se reprodujo allí
el fallo añadiendo una marca histórica de estrés 9, sin datos de negocio, solo en
la base del arnés. Ahora se ordena `h.transaction_id`, de tipo xid8, antes de
convertirlo a texto. Las 23 regresiones de caché, instantáneas y proyecciones pasan
con ese caso; la repetición de rendimiento también pasó. CI verifica el arreglo
completo antes de integrar. El estado de esos controles y la integración constan
en el PR; el OK de David para el siguiente punto es independiente de esta verificación.
No se modifica el umbral de dos segundos ni se inicia el punto siguiente.

Las migraciones agregadas en este bloque son 084–091. Además de las
agregaciones y el registro de cambios, 087, 088 y 090 mantienen proyecciones de
producción, custodia y materiales dentro de la transacción que cambia sus fuentes.
Se bloquea la fila de la unidad, entrega, consumo o trabajo afectado antes de
recalcularla; materiales calcula solo el trabajo cambiado. La demanda vigente
usa tablas de transición: cada trabajo se recalcula una vez por sentencia,
evitando repetirlo por cada artículo durante capturas grandes. Las proyecciones se
comparan con cálculos canónicos. Si cambia la definición, falta un disparador o
se invalida el estado, Salud usa la lectura canónica. La reconstrucción es exclusiva
del propietario y bloquea las fuentes; debe planearse una ventana de mantenimiento.
No hay trabajos programados ni tolerancia a resultados desactualizados. Las
migraciones 089 y 091 incorporan índices de bitácora y cobertura respaldados por
mediciones; los índices experimentales de las copias no forman parte del producto.

Se corrigió una carrera de la caché: varios lectores podían invalidar la misma
entrada y ejecutar auditorías independientes. Ahora se vuelve a comprobar la
entrada después de cada espera y se comparte una evaluación por versión.
La API reparte la auditoría entre dos lectores con la misma instantánea PostgreSQL,
con consultas en serie por conexión y drenaje de errores antes de liberarlas.
Esto añade un pool auxiliar de una conexión: máximo configurado de 21 conexiones
por proceso, cuyo presupuesto global queda por validar posteriormente en AWS.
El último ajuste desactiva los trabajadores paralelos internos para esta auditoría:
dos conexiones de lectura comparten las dos CPU del contenedor, evitando añadir
trabajadores internos que compiten por CPU y memoria compartida.

Última medición previa a ese ajuste, con veinte identidades en la copia histórica:
lectura fría p95 **2 106 ms**; reutilización **162 ms**; tras una corrección confirmada
**1 536 ms**. Cero errores y resultados actuales; una sola evaluación compartida.
Esta ejecución previa incumplió la lectura fría. Después del último ajuste y de
recuperar el entorno, tres evaluaciones iniciales dieron **1 428, 1 058 y 1 122 ms**;
veinte sesiones dieron p95 **1 095 ms** en frío, **115 ms** reutilizado y **1 152 ms**
tras una corrección. Cero errores, una sola evaluación y veinte resultados actuales.
La puerta final reproducible, después de corregir productores y orden de xids, pasó:

| Caso final | Latencia | Resultado |
|---|---|---|
| Tres primeras evaluaciones | 1 479 / 1 061 / 1 493 ms | Tres respuestas 200; una evaluación por apertura |
| Veinte administradores, sin resultado en caché | p95 1 570 / 1 383 ms | Dos rondas, cero errores, una evaluación compartida |
| Veinte administradores, reutilización | p95 154 / 88 ms | Dos rondas, cero errores, sin reevaluación |
| Veinte administradores, corrección confirmada | p95 1 153 / 1 130 ms | Dos rondas, cero errores, los veinte resultados actuales |
| Arranque habitual con calentamiento de conexiones | 90–295 ms; diagnóstico separado 242 ms | No se adelanta la auditoría al arranque |

**Salud cumple localmente los 2 000 ms en estas verificaciones.** Esta copia contiene
26 468 órdenes históricas sintéticas y no demuestra un año de operaciones
independientes ni la concurrencia mixta del ERP.

Verificación local: suite completa de API **911/911**, sin omisiones ni fallos,
anterior al último arreglo del orden de xids; después del arreglo, **23/23**
regresiones afectadas. La suite completa del arreglo se valida en CI mediante el PR;
clúster desechable **71/71** después del último arreglo (37 de privilegios, cuatro
de instalación sin ejemplos y 30 del migrador). Unitarias **183/183**, lint y build
aprobados; lint repetido después del script de rendimiento. El build conserva
el aviso de tamaño web. Navegador, AWS y recuperación no ejecutados.

La primera repetición completa posterior al reinicio dio 906/910: dos fallos por
ausencia del proveedor OIDC sintético, uno por recalcular materiales por cada
línea durante la captura de 200 trabajos, y uno de una prueba DDL que aumentaba
cantidades máximas de otras suites y desbordaba numeric(14,4). No se rebajaron
plazos ni reglas. Se restableció Keycloak real exclusivo de las pruebas, se cambió
el productor de demanda a refrescos por sentencia y la prueba DDL modifica solo
cantidades ordinarias. Las 24 regresiones focalizadas pasaron, incluido el recorrido
de 12 000 líneas de demanda y 40 000 de resolución. La nueva prueba de cardinalidad
fallaba antes con cuatro publicaciones en vez de dos y pasó después del arreglo.
La repetición completa pasó 911/911; el resultado fallido permanece en la evidencia privada.

El script `dev/erp/volumen/verificar-salud.mjs` permite reproducir la puerta de
rendimiento dentro del arnés: tres primeras evaluaciones, dos rondas de veinte
identidades/sesiones en frío, reutilización y corrección confirmada con comprobación
de actualidad y evaluación compartida. Termina con código 1 si falla el presupuesto,
la respuesta, la actualidad o la reutilización. «Frío» significa caché de Salud
vacía, no caché de PostgreSQL o del sistema operativo vacía. Solo usa bases marcadas
de prueba, registra su volumen y restaura la corrección sintética.

La comparación en volumen no encontró diferencias: 125 840 UP frente a búsquedas
independientes por salida; 136 630 entregas frente a sumas CASE de bitácora;
136 552 consumos frente a sumas por consumo; y 143 130 líneas de material, todas sus
columnas, frente a la fórmula canónica. La orden de 400 días apareció en las
4 798 elegibles recorridas sin omisiones ni duplicados. El CSV entregó las
26 469 filas esperadas. Crear el corte de Órdenes sigue superando 600 ms: se conserva
como fallo separado, sin declararlo resuelto por el cierre de Salud.

Recursos: PostgreSQL conservó dos CPU, 3 GiB y 256 MiB de memoria compartida.
Las 256 muestras tomadas durante preparación, mediciones, comparación y exportación
registraron máximo de CPU de 184,43 % (sobre dos CPU) y memoria de 23,83 % del límite
en la ejecución anterior al último arreglo SQL.
Son picos del conjunto de esa ejecución, no una medición aislada de Salud ni de
carga sostenida. Node registró máximo RSS de 213 424 KiB en el último benchmark de Salud.
La API corre en el Mac y no tiene el límite de memoria del contenedor de PostgreSQL.
No queda demostrada todavía la reserva de recursos para carga mixta o varias réplicas.

Los JSON, informes, fallos previos y manifiesto SHA-256 de fuentes se conservan en
`_privado/propuestas/infraestructura-20261010/implementacion/salud-cierre-final/`,
excluido de Git. La copia grande y las bases nuevas de las suites se eliminaron
automáticamente mediante los arneses; las referencias sintéticas permanecen.
Reproducción funcional con la semilla (no acredita capacidad anual):

```sh
node dev/erp/entorno-prueba.mjs --caso salud --sin-servidores -- node dev/erp/volumen/verificar-salud.mjs --salida /tmp/salud.json
```

Para volumen, ejecutar el mismo verificador después de preparar o clonar una base
sintética mediante el arnés y `dev/erp/volumen/clonar-evidencia.mjs`, que restringe
proyecto, puerto, identidad y marcas. El origen debe tener un historial compatible;
no se reescribe una migración ya aplicada para reutilizar una copia anterior.

La siguiente copia para medir el último ajuste falló antes de ejecutar el benchmark:
las copias sintéticas retenidas llenaron el disco del equipo; PostgreSQL informó
PANIC 58030 y Docker errores de entrada/salida. No se atribuye este fallo al
producto ni se registra como medición de latencia. Reiniciar solo el contenedor
aislado también falló. Se solicitó autorización para reiniciar Docker Desktop,
porque interrumpe otros proyectos. Este incidente
local no demuestra recuperación coordinada en cuatro horas. David autorizó el
reinicio global: Docker se recuperó y PostgreSQL completó su recuperación automática.
Se retiraron once copias temporales identificadas (aproximadamente 36 GB dentro
del volumen), conservando referencias e informes. La copia de la nueva medición
se eliminó automáticamente al terminar; el equipo quedó con 59 GiB disponibles.

Reversión vigente: antes de publicar, retirar la característica sin alterar bases
reales. Una vez publicadas las migraciones, usar una corrección compatible y nuevas
migraciones para invalidar las proyecciones y volver al cálculo canónico, aceptando
temporalmente su mayor latencia. La API exige coincidencia exacta de migraciones
y huellas: **no puede arrancarse simplemente un artefacto anterior sobre un esquema
más nuevo**. Conservar historial y fuentes; no reescribir migraciones publicadas.

#### Antecedentes de la optimización

David pidió terminar Salud primero, informar al cerrar cada punto y esperar su OK
antes del siguiente; AWS queda al final. «Actualizar» significa exclusivamente
GitHub. El trabajo se desarrolló en `feat/salud-hallazgos`, desde `dev` en `1837fb3`.

- Coberturas de técnico y Destajo y sus brechas comparten un recorrido de salidas.
  Se conservan las excepciones de origen y el trato de estaciones nulas; los
  ejemplos se ordenan por instante e identificador. Calidad une una vez las UP con
  inspección aprobada, sin multiplicarlas cuando tienen varios intentos.
- La auditoría cuenta sin construir referencias de todos los fallos; solo arma
  cinco ejemplos. Custodia y consumos agrupan su bitácora. Las líneas D20 sin
  posibilidad de incidencia se descartan antes de materializar los resultados.
- Migración 084: incorpora al plan la expresión de origen sin Destajo, con la
  misma precedencia y operadores calificados. Migración 085: agrega contribuciones
  de material y correcciones de consumo por conjuntos. Las funciones canónicas
  por trabajo no cambian; la función auxiliar nueva no se concede a PUBLIC.
- Salud precarga su única dependencia de Equipos antes de abrir su transacción;
  la primera apertura ya no descarta y repite toda la conciliación por descubrir
  esa dependencia. Cada API conserva su autorización y su conexión independiente.

La migración 086 registra cambios por laboratorio y transacción de forma atómica,
incluidos correcciones, cancelaciones y TRUNCATE. Salud reutiliza en memoria una
evaluación solo cuando las instantáneas PostgreSQL prueban que no hubo cambios
visibles. Detecta también transacciones que comenzaron antes y confirmaron después;
un lector antiguo nunca recibe resultados futuros. No hay tolerancia a datos
atrasados ni tareas programadas. Reiniciar reconstruye la evaluación. La caché
está acotada a 32 contextos por aplicación y conserva permisos y laboratorio.
Si faltan disparadores, protección del registro, privilegios o cobertura verificable,
calcula directamente. Nuevas tablas deben registrar sus cambios o la reutilización
se desactiva. La búsqueda de cambios usa índice, sin contar toda la bitácora.

Verificación: suite completa API 895/895; después del último ajuste de instantáneas
y cobertura RLS, regresiones afectadas 24/24. Unitarias 183/183; lint y build
aprobados (aviso de tamaño web conservado). Clúster desechable: 37 pruebas de
privilegios, cuatro de instalación y 30 del migrador, todas aprobadas. Navegador
no repetido: no hay cambios de interfaz. AWS y recuperación no ejecutados.
Una comparación previa de 143 130 líneas completas no encontró diferencias;
regresiones comparan todas las columnas con las funciones canónicas y verifican
filtros vacíos, repetidos y otro laboratorio. También prueban rollback, dos escritores
que confirman en orden inverso, instantáneas antiguas y desactivación de cobertura.

Medición final en copia aislada con 26 468 órdenes históricas sintéticas y un millón
de marcas técnicas de estrés: diez respuestas 200, mediana **63 ms**, máximo
**3 579 ms** (primera evaluación). Veinte identidades con rol administrador,
consulta reutilizada: **cero errores, p95 1 298 ms**. Tras una corrección confirmada:
**cero errores, los veinte resultados actuales, p95 5 515 ms**. Esta última ejecución
terminó con código 1: aún incumple el presupuesto de 2 000 ms. El envoltorio que
conserva los tres resultados no convierte ese fallo en aceptación. Una repetición
anterior dio 4 177 ms tras cambio; no se usa para ocultar la variación final.

La orden pendiente de 400 días permanece entre las 4 811 elegibles; el CSV entregó
las 26 469 filas esperadas. La creación del corte de Órdenes sigue incumpliendo
600 ms. Estas comprobaciones no certifican carga anual independiente, concurrencia
mixta del ERP ni AWS. La copia histórica contiene discrepancias de referencias
pendientes de contrastar; el millón de marcas prueba el índice, no un millón de
operaciones reales.

Se distinguieron dos causas de saturación: memoria compartida de Docker de 64 MiB
produjo errores 53100; con 256 MiB desaparecieron, pero persistieron los timeouts
por costo de consultas antes de reutilizar evaluaciones. Solo se recreó el contenedor
sintético dedicado, conservando volumen, dos CPU y límite de 3 GiB. Su respaldo
anterior queda detenido; no deben ejecutarse ambos sobre el mismo volumen.
Los índices candidatos y work_mem de 8 MiB ensayados en copias no demostraron
mejora suficiente y no se incorporaron. Se conservan también las ejecuciones fallidas.

En este avance anterior Salud seguía abierto por latencia de reevaluación. No se aceptó automáticamente
un presupuesto de cinco segundos: la medición final tampoco lo cumple. Falta llevar
la reevaluación al objetivo vigente o acordar explícitamente otro presupuesto y
verificarlo. No se inicia el siguiente punto sin el OK de David.
La reversión aplicable figura en el estado vigente anterior; los resultados en
memoria se reconstruyen al reiniciar.

Verificación del bloque: `npm test` 183/183; suite completa de API aislada 887/887
(antes de las últimas optimizaciones de presentación y agregación de Diferencias);
Chromium 5/5; `lint` y `build` aprobados. El build conserva el aviso de tamaño del
paquete principal (3,31 MB, 861 kB comprimido). El clúster desechable completó las tres
suites de privilegios, instalación sin ejemplos y migrador, y fue eliminado por su arnés.
La primera ejecución de lint detectó un aviso en la limpieza del hook de paginación:
se corrigió la cancelación de respuestas y la siguiente ejecución pasó sin avisos.
No se ejecutó todavía Firefox ni la recuperación en cuatro horas.
Tras el último cambio de Diferencias se aprobaron sus 22 regresiones de diferencias,
línea canónica y consistencia. La comprobación explícita de ACL de la función nueva y
la suite financiera afectada también pasaron (ocho pruebas).
La última comprobación de cortes y medición de flujo pasó nueve pruebas, incluida la
comparación con la fórmula canónica después de filtrar eventos que no intervienen en ella.

1. Salud: cerrado en `dev` por PR #7 (`e0990d0`), cinco controles de CI aprobados.
   Rendimiento local de dos segundos y regresión de consistencia verificados.
   David autorizó el punto 2 con «adelante».
2. Paginación de Producción, no conformidades y retrabajos; métricas globales en servidor,
   detalle bajo demanda y eliminación de descargas completas del modelo general.
3. Completar navegador de paginación multipágina y caso antiguo; exportaciones con
   escritura concurrente, aborto y recursos durante transferencia. Repetir las mediciones
   después del último cambio de Rentabilidad.
4. Llevar la creación del corte de Órdenes a su presupuesto.
5. Contrastar discrepancias de la copia histórica y generar el año representativo
   con operaciones independientes antes de certificar capacidad.
6. Veinte identidades y sesiones, ráfagas y carga sostenida con escritura; medir espera del
   pool, CPU, memoria, conexiones, bloqueos, transferencia y p95 por recorrido.
7. Solo si lo anterior no alcanza: precálculo versionado, con invalidación, reconstrucción
   y manejo de fallos en los módulos restantes. Salud ya incorpora proyecciones
   transaccionales reconstruibles y reutilización exacta, sin antigüedad tolerada.
8. Archivos: adaptador privado, autorizaciones, migración por manifiesto y checksum,
   copia independiente y recuperación conjunta con PostgreSQL. Retención/región siguen
   pendientes. No se ha contratado, desplegado ni migrado almacenamiento real.
9. Ensayo local de recuperación coordinada de base y objetos: cronómetro, comprobación
   de consistencia y procedimiento repetible; no acredita el resultado en AWS.
10. AWS, al final: repetir capacidad con recursos definidos. Recuperación: demostrar RPO máximo
   de 15 minutos y RTO de cuatro horas, restaurando base y objetos compatibles, antes
   de producción y según la periodicidad ya acordada. Una prueba local no acredita esto.

## Reversión del primer bloque

Antes de publicar: volver al artefacto anterior de API/web, conservando las tablas de
cortes y la función nueva. No borrar datos ni reescribir migraciones publicadas. Las tablas
temporales no son fuente de negocio. La eliminación del límite CSV y de las listas heredadas
puede aumentar recursos; conservar el diagnóstico como puerta antes de fusionar en `dev`.
No fusionar en `main` ni desplegar sin el procedimiento y autorización del repositorio.

## Punto 2 · Producción y Calidad · 2026-10-10

Base del bloque: `dev` en `e0990d0a7fc5a3df0ff920481a52c1f476e32f38`.
Rama de trabajo: `feat/paginacion-produccion-calidad`, PR #8 hacia `dev`. Solo GitHub; sin despliegue,
servicios contratados ni acceso a datos reales.

### Información completa y contratos

Las listas de NC y retrabajos recortaban a 500 filas. El tablero general descargaba
UP, pendientes y NC y calculaba sus métricas en el navegador. Se añadieron cortes
productivos y de Calidad sobre la infraestructura de 082: 50 filas por página,
filtros en servidor, orden con desempate y prioridad global antes de paginar, actor/laboratorio/autorización ligados al
corte, caducidad explícita y resultados estables ante modificaciones posteriores.
No se aumentaron los límites efectivos de las lecturas heredadas: ahora declaran
`truncated` y la ruta del contrato completo. La interfaz usa los cortes completos.

Producción ofrece búsqueda comercial, categoría, prioridad, dentista/cliente,
estación, orden, SLA, ingreso del día y vistas de tablero, riesgo e inspección.
Calidad ofrece estado, búsqueda, severidad/origen y pendientes. También se retiró
el recorte de la nueva lectura paginada de trazabilidad y sus pendientes.

Las fórmulas existentes de flujo se trasladaron a `shared/flujo`, con una instancia
por cálculo y parámetros del laboratorio. No hay estado compartido entre peticiones.
El servidor calcula el conjunto completo; las respuestas de resumen excluyen las
colecciones de filas y conservan indicadores, contadores, series y validaciones
completas. La presentación reincorpora iconos y estilos; Tailwind incluye el diccionario
compartido para conservar su CSS. No recalcula los totales
con la página. El cierre del día compromiso usa la zona del laboratorio.

La carga general de Órdenes ahora recibe un resumen global. Los selectores de orden
y UP buscan por páginas; detalle, hermanas de una UP, entrega, impresión y línea de
tiempo se recuperan bajo demanda. El selector no deduce hermanas de las filas visibles.
El indicador de cantidad de UP de Órdenes usa el total del servidor; el riesgo por
UP se consulta en el detalle. Las agrupaciones de riesgo muestran las UP de la página;
los indicadores y la distribución de buffers son globales.

Se modificó el núcleo de operación y sus consumidores porque sustituir solamente
las listas habría dejado cálculos parciales y selectores vacíos. No se modificaron
comandos de negocio, migraciones publicadas ni las proyecciones de Salud.
092/093 solo registran comandos de lectura; utilizan los privilegios existentes de
082. Los cortes son auxiliares y nunca sustituyen hechos de negocio.

### Evidencia y límites

- Regresiones API nuevas: 15/15, incluidas precedencia global, hermanas y zonas de fechas; última comprobación conjunta de lecturas y cortes:
  34/34 antes de añadir la comprobación de posición/total de hermanas. Tras el
  ajuste de orden pasaron 18 comprobaciones conjuntas. Tras reducir el contexto y
  reutilizar los formateadores pasaron 32 (15 API + 17 navegador).
- Unitarias: 183/183; lint sin avisos y build aprobados. El build conserva su aviso
  de tamaño de bundle, sin alterar el umbral para ocultarlo.
- Clúster desechable: 37 pruebas de privilegios, 4 de instalación y 30 del migrador,
  todas aprobadas, con 092/093 desde una base nueva.
- Navegador Chromium: 17/17 en una base desechable, con login real sintético,
  comandos, recarga, páginas de Producción y Calidad, selector de UP y 390×844.
  Una pendiente de 400 días con 60 trabajos recorrió 50+10 filas sin repetirlas;
  NC y retrabajos de 400 días recorrieron 105 filas en tres páginas.
- Copia histórica sintética: 26 468 órdenes, 125 840 UP y 2 222 389 eventos.
  Recorrido de 5 343 registros elegibles en 107 páginas, sin duplicados/omisiones,
  contrastado con SQL independiente. p95 de páginas: 9 ms (máximo 16 ms).
  Veinte sesiones de la misma identidad: p95 98 ms, máximo 100 ms, cero errores.
  Resumen 56 096 bytes; respuesta máxima 252 914 bytes, sin certificar transferencia WAN.
- **Costo reducido, objetivo todavía pendiente en frío:** las lecturas globales
  pasaron de hasta 5 904 ms a 3 441 / 1 540 / 1 508 ms; crear el corte pasó de
  3 478 ms a 2 111 ms. Se reutilizan formateadores y conversiones de fecha solo
  durante un cálculo (16 000 fechas, 445 → 3 ms, cero diferencias) y se lee únicamente
  el contexto comercial necesario de las órdenes, sin cartera/materiales para esas
  fórmulas. No hay un nuevo precálculo persistente. Esto no demuestra un tablero
  inicial de dos segundos: quedan el primer cálculo, preparación, inicialización de
  la pantalla y prueba sostenida. Se conservan las tres mediciones privadas, sin
  sustituir la primera evidencia por el resultado optimizado.
- La copia es evidencia histórica replicada, no el año independiente de 100 órdenes
  diarias. Las veinte sesiones anteriores no equivalen a veinte identidades/roles.
  La exportación de 26 469 filas ya demostrada en Salud no se volvió a medir aquí:
  sus pruebas concurrentes, aborto y transferencia siguen en el punto 3.
- No ejecutados: Firefox, AWS ni recuperación coordinada en cuatro horas.

Se conservaron los fallos iniciales como evidencia: una expectativa errónea de 403
para Finanzas (sí tiene lectura), un lector de pruebas que no inspeccionaba el nuevo
código compartido, presentación de estaciones sin iconos y dos regresiones de
navegador. Estas últimas eran la reapertura del drawer al refrescar su lista y la
revisión antigua de una UP después de iniciar. Se corrigieron manteniendo el registro
seleccionado durante la recarga y refrescando el corte tras los comandos; no se
rebajaron comprobaciones ni se desactivaron pruebas. Los recorridos existentes pasan.

Reversión: generar un artefacto compatible que restaure las lecturas/interfaz
anteriores y conserve los archivos 092/093, sus declaraciones de privilegios y los
cortes auxiliares. No arrancar el binario antiguo sin esas migraciones: el guardia
de versión lo rechaza con `ESQUEMA_MAS_NUEVO`. No borrar datos ni editar migraciones
publicadas. No fusionar a `main`
ni desplegar con este bloque. La preparación lenta y la prueba de carga final siguen
siendo restricciones materiales antes de declarar capacidad productiva.

Al cerrar la integración en `dev`, informar a David y esperar su OK antes del punto 3:
navegador/exportaciones concurrentes/aborto/transferencia y nueva medición de
Rentabilidad. AWS permanece al final.
