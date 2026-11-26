# Integridad de lecturas y rendimiento · implementación

> **Nota (2026-11-26):** las cifras de memoria de este documento (512 MiB, 1,25 GiB, `VmHWM` como puerta) son
> históricas. Desde el 2026-11-18 no hay tope de memoria ni de CPU: la memoria se mide e informa, no reprueba (David;
> D-A3 en [ERP-DECISIONES-PENDIENTES.md](ERP-DECISIONES-PENDIENTES.md)).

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

El punto 2 se integró en `dev` mediante el [PR #8](https://github.com/davazm3-cmd/inovatech-erp/pull/8),
commit `3f6ecfe`, con los cinco controles requeridos aprobados. David autorizó el
punto 3 y pidió resolver primero los dos segundos del resumen y la creación del
listado. `main` continúa en `94b5c54`; actualizar significa exclusivamente GitHub.

## Punto 3 · integridad del CSV, navegador y primera lectura de Producción

Base: `dev` en `3f6ecfe`. Rama `feat/exportaciones-rentabilidad-frio`.
Trabajo autorizado por David; sin despliegue ni cambios de datos reales. La puerta
de rendimiento y la regresión se ejecutan solamente con el arnés aislado.

### Cambio y compatibilidad

La API ya preparaba el CSV completo antes de transferirlo. Este bloque añade pruebas
HTTP que demuestran el corte ante una captura y un cambio de prioridad concurrentes,
la respuesta explícita 429 a una segunda preparación, el aborto durante preparación
y transferencia, la eliminación del temporal y la liberación de conexiones. No fue
necesario cambiar el producto para esos casos. El lector de la prueba cuenta registros
CSV interpretando comillas y saltos dentro de celdas; no confunde líneas con filas.

El recorrido de Órdenes en Chromium crea 53 órdenes por comandos reales, deja una
pendiente de 400 días en la segunda página y verifica 50+3 filas, búsqueda y recarga.
Complementa los recorridos de Producción y Calidad del punto 2.

Producción mantenía miles de subconsultas sobre eventos y conteos por UP. La lectura
por conjuntos selecciona el historial mediante el índice de UP y busca cada inicio
por secuencia; conserva la definición canónica ante fechas fuera de orden. La
proyección de las filas se materializa antes de unir mediciones: evita el plan con
millones de pares UP×visita. Nodos, retrabajos, NC y evidencias se cuentan una vez
por conjunto; materiales se calcula una vez por trabajo, sin repetirlo por sus UP.
No se pierden los ceros ni cambia la instantánea. La migración nueva
094 incorpora dos índices parciales para regresos y último técnico. No modifica
migraciones integradas ni introduce un precálculo persistente nuevo.

El resumen y el corte que no muestra entregadas difieren únicamente su último evento,
técnico e inspección. Conservan sus medidas y todos los indicadores globales. Mostrar
entregadas, la lectura heredada de UP y el detalle bajo demanda recuperan todos los
campos. La equivalencia compara el contrato JSON completo de indicadores a un instante
fijo y las huellas de todas las filas activas, además de los casos de detalle entregado.

La lectura reutiliza las líneas de materiales de 090 solo si tiene sus privilegios
y la huella prueba validez dentro de la misma transacción. Ante falta de permisos,
productores incompletos o estado inválido utiliza el cálculo directo. Las pruebas
revocan permisos e invalidan el productor en una transacción que después se revierte;
no se toleran datos desactualizados ni se eluden permisos.

El corte de Producción guarda rutas, nombres de campos y estructuras repetidas de
Calidad/destajo/ruta en diccionarios privados y filas en bloques de 50. Reduce
serialización, filas, índices y comprobaciones FK
al crearlo. Las posiciones públicas siguen siendo por registro: se puede cambiar
el límite entre páginas sin duplicar ni omitir filas. El lector reconstruye el mismo
contrato público y también acepta los cortes planos anteriores. Los otros recursos
conservan su representación. Actor, laboratorio, hash de autorización, filtros,
orden, vigencia de cinco minutos y límite de tres cortes permanecen comprobados.

El cambio de los auxiliares compartidos se justifica por ese costo de almacenamiento;
las regresiones cubren Producción y Calidad para detectar efectos en otros consumidores.
No cambia comandos de negocio, cálculos monetarios ni reglas comerciales.

### Puerta de medición y límites

`verificar-produccion.mjs` usa HTTP nativo con el servidor listo antes del cronómetro;
informa el arranque por separado y no calienta el negocio. Puede medir primero el
resumen o primero la creación del listado (`--corte-primero`). Usa milisegundos sin
redondear para exigir ≤2 000 ms, recorre todas las páginas y compara flujo, materiales
y conteos de todas las UP elegibles con consultas canónicas independientes. «Frío»
significa primera petición de negocio de un proceso nuevo; no se vacían las cachés
de PostgreSQL ni del sistema operativo. No mide todavía carga inicial de pantalla,
WAN ni recursos de AWS.

La copia contiene 26 468 órdenes, 125 840 UP y 2 222 389 eventos. El copiador retira
solamente del destino cuatro índices históricos de ensayo ajenos a las migraciones
y alinea sus secuencias. El origen queda intacto. Esa copia histórica replicada no
demuestra un año independiente de 100 órdenes diarias: sigue en el punto 5.

La puerta final del código del bloque pasó en tres copias distintas:

| Caso | Tiempo HTTP | Resultado |
|---|---|---|
| Resumen como primera petición | **1 426 ms** | 200, sin calentamiento del negocio |
| Crear listado como primera petición | **1 791 / 1 754 ms** | Dos respuestas 201, dos copias distintas |
| Crear listado después del resumen | **920 ms** | 201 |
| Todas las páginas | p95 **11–15 ms**, máximo **24 ms** | 5 343 filas, 107 páginas por ejecución, sin omisiones/duplicados |
| Veinte sesiones leyendo páginas | p95 **118–289 ms**, máximo **292 ms** | Cero errores; una identidad con veinte sesiones |
| Arranque separado de esas mediciones | **211–214 ms** | No adelanta el cálculo al arranque |

Las tres ejecuciones contrastaron 9 932 UP con la medición canónica, estado directo
de materiales y conteos independientes. También comprobaron todos los indicadores
y filas activas a un instante fijo, con y sin diferir el detalle de entregadas.
Esto demuestra el objetivo local de dos segundos en esas ejecuciones, sin certificar
capacidad sostenida, veinte identidades o tiempos de la pantalla completa.

Comparación controlada adicional: código de `dev 3f6ecfe`, en otra copia con el mismo
esquema 094 y transporte HTTP, dio **3 436 ms** de primer resumen y **1 965 ms** de
creación posterior. El artefacto anterior recibió únicamente los archivos de migración
y privilegios 094 para que el guardia admitiera ese esquema; sus consultas y lógica
eran las anteriores. Por tanto, compara código con índices iguales y no reproduce
exactamente el DDL ni el cronómetro de la medición histórica 3 441/2 111 ms.

Se conservan los ensayos fallidos: primeras creaciones de 2 148–2 304 ms durante
los ajustes y un índice de cobertura de 127 MiB que no alcanzó dos segundos.
Ese índice no se incorpora. Un verificador se interrumpió antes de emitir resultado
final, sin señal registrada; su causa no está confirmada. La comparación posterior
usa huellas por UP para limitar su memoria y el copiador informa señales/error del
proceso hijo. Las dos primeras expectativas del nuevo test comparaban funciones o
campos `undefined` internos con JSON público: se corrigió el oráculo de transporte,
sin rebajar indicadores ni comprobaciones. Ningún resultado caliente sustituye una
primera lectura fallida; la puerta exige milisegundos sin redondear.

`verificar-exportacion.mjs` exige >20 000 filas, orden/identidad/hash completos,
concurrencia de escritura, desconexiones y recursos durante una descarga pausada.
Incluye cinco lecturas individuales y veinte sesiones de Rentabilidad. Aplica
1 500 ms a la latencia individual y p95 concurrente: una lectura correcta pero lenta
termina con código 1. Las veinte sesiones de este ensayo pertenecen a una identidad;
no sustituyen la carga mixta sostenida con veinte identidades del punto 6. CPU/RSS
del conductor incluyen el lector CSV y los oráculos, no solo la API.

La ejecución final CSV entregó **26 468 filas**, **8 433 184 bytes**, en **3 553 ms**,
con orden, identidad, tamaño y SHA-256 completos. Conservó el corte anterior a una
captura y un cambio de prioridad concurrentes; otra preparación respondió 429.
El aborto en preparación liberó recursos en **146 ms**, sin pedir otro lote; el aborto
en transferencia eliminó el temporal en **3 ms**. El umbral diagnóstico anual del
verificador es 30 s; no cambia el presupuesto histórico de 3 s para 2 000 órdenes
de `medir.mjs` ni acredita descarga WAN.

**Rentabilidad bajo veinte lecturas no cumple capacidad:** cinco lecturas individuales
dieron **456 / 248 / 235 / 212 / 217 ms**, todas 200 y con los mismos importes.
Durante la descarga CSV pausada, veinte sesiones respondieron 200 y conservaron
todos los importes, pero dieron p95 **7 896 ms**, superior a **1 500 ms**. El
verificador terminó con **código 1** por ese incumplimiento; no se rebajó el umbral.
Queda para el punto 6, junto con la carga mixta, identidades distintas y recursos
sostenidos. No hay corrección financiera en este bloque ni certificación productiva.

Antes de lanzar esas veinte lecturas, la descarga pausada dejó **cero transacciones
ociosas y cero consultas activas** del runtime (dos conexiones inactivas). Las 100
muestras durante las lecturas observaron máximo de **20 conexiones / 20 activas**,
**cero esperas de bloqueo** y hasta seis transacciones entre sentencias de las lecturas;
no prueban una fuga de la exportación. No hubo fallos del muestreo. El RSS máximo
del proceso combinado API/conductor fue **418 234 368 bytes**: incluye el CSV completo,
oráculos y resultados, por lo que no constituye el consumo aislado de la API. Falta
medir CPU/memoria de PostgreSQL y espera del pool durante carga sostenida en el punto 6.

La primera suite completa detectó una expectativa inválida en `inteligencia.test.js`:
comparaba las 200 filas del detalle de hechos con un indicador completo de 202.
El contrato existente de ese detalle declara `truncado`; otra prueba del mismo
archivo ya comprueba esa frontera. Se conserva la captura, el incremento del
indicador, el pago y la aparición del folio nuevo. Se añade conteo SQL independiente
del día y se exige el aviso exacto de truncamiento. No se cambió el producto ni se
aumentó el límite. **El detalle de hechos de Inteligencia sigue siendo una lectura
acotada a 200, con aviso; no se presenta como una lista completa recuperada en este
bloque.** Su paginación y totales completos quedan registrados para la revisión
de cobertura de lecturas antes de certificar el ERP.

### Verificación funcional final

| Verificación | Resultado |
|---|---|
| Dependencias del lockfile, sin scripts | Aprobada; permanece el aviso de deprecación de Recharts 2 |
| Lint / compilación | Aprobados; lint sin avisos, build conserva el aviso de bundle de 3,31 MB |
| Unitarias | **185/185**, cero fallos y omisiones |
| API completa después de corregir el oráculo | **932/932**, cero fallos, cancelaciones y omisiones |
| Privilegios / instalación sin ejemplos / migrador | **37 + 4 + 30 = 71**, clúster desechable eliminado |
| Chromium: comandos, recarga, páginas, búsquedas y 400 días | **18/18**, cero fallos y omisiones |
| Puertas finales de Producción de dos segundos | Tres ejecuciones aprobadas, código 0 |
| CSV/Rentabilidad bajo descarga pausada | Integridad y limpieza aprobadas; código 1 por p95 concurrente de Rentabilidad |
| Firefox / AWS / recuperación coordinada en cuatro horas | No ejecutados |

La primera API completa dio **931/932** por el oráculo de Inteligencia descrito;
se conserva junto con la repetición aprobada. No se desactivaron pruebas ni se
rebajaron reglas. Los informes HTTP, planes, resultados, fallos anteriores y
manifiestos SHA-256 de fuentes se conservan en
`_privado/propuestas/infraestructura-20261010/implementacion/punto3-exportaciones-produccion/`,
excluido de Git. El esquema evaluado es 094, PostgreSQL 18.6 con dos CPU/3 GiB,
Node 22.23.3 en el Mac; los orígenes históricos no se modifican y las bases de
cada ejecución se eliminan mediante sus arneses. Los cinco controles de CI deben
aprobar el mismo commit del PR antes de integrar en `dev`; no autorizan despliegue.

### Reversión y pendientes

Conservar 094 y sus declaraciones en cualquier artefacto de reversión compatible
con el esquema: el binario anterior sin ellas se niega a arrancar. Revertir consultas
o dejar de crear bloques nuevos no exige borrar hechos. Mantener el lector de bloques
y diccionarios hasta que caduquen todos los cortes nuevos (cinco minutos, con escritores
detenidos), o conservarlo en el artefacto de reversión. Un lector antiguo no interpreta
la representación nueva. No borrar datos ni reescribir migraciones publicadas.

Al cerrar este punto, informar a David y esperar su OK antes del punto 4, el presupuesto
de 600 ms de creación del corte de Órdenes. Los incumplimientos de concurrencia quedan
registrados para el punto 6. AWS permanece al final; Firefox y recuperación coordinada
en cuatro horas todavía no se han ejecutado.

## Punto 4 · corte de Órdenes bajo 600 ms

Base: `dev` en `9704a9a`, integración del punto 3 por
[PR #9](https://github.com/davazm3-cmd/inovatech-erp/pull/9). Rama:
`feat/ordenes-corte-600ms`. David autoriza continuar hasta el punto 7 sin
pausas de aprobación; se informa al cerrar cada punto. AWS permanece al final.
David confirma el calendario del punto 5: 260 días laborales, 100 órdenes por día,
26 000 órdenes independientes. Es un escenario sintético de verificación.

### Causa y cambios

La medición HTTP con servidor listo, sin calentar lecturas de negocio, sobre
una copia desechable de la evidencia sintética histórica reprodujo **1 407 ms**
en la primera creación y **765/712 ms** después. El conjunto operativo tenía
4 771 órdenes: leer su proyección consumía 942 ms en frío y guardar 4 771
filas de corte otros 382 ms. No se mezcla el arranque con esta latencia.

Órdenes calcula por conjuntos los trabajos, unidades y materiales de las órdenes
elegibles en la misma transacción REPEATABLE READ. Conserva la lectura canónica
cuando la proyección D20 existente no es válida o carece de privilegios. Los
materiales de entregadas y canceladas siguen sin aplicar; se mantiene la demanda
pendiente, el estado por reservar y la definición de custodia sin resolver.
La condición «por decidir» se evalúa solo si la orden está cancelada, condición
necesaria de su definición existente. No se altera una regla de cobranza.

Los trabajos viajan de PostgreSQL como arreglos privados y se reconstruyen antes
de filtrar y proyectar. El corte se almacena en bloques de 50 mediante el soporte
ya publicado de `consultas-lectura.js`; este archivo compartido añade únicamente
opciones internas de codificación/decodificación de bloques, con los formatos
anteriores como valores predeterminados para los demás recursos. El
codec de Órdenes comparte nombres de campos y valores repetidos. El diccionario
admite 512 valores: los adicionales quedan completos en su fila, sin truncar
registros. Página y cursor conservan posiciones por orden, permisos, actor,
laboratorio, hash de autorización y expiración. El lector admite cortes planos
anteriores y retira el metadato privado de las respuestas públicas. Órdenes
comprime sus bloques con deflate nivel 1: PostgreSQL almacena y analiza un
envoltorio pequeño, y se descomprimen solo los bloques necesarios de la página.
Si un bloque supera 8 MiB sin comprimir o la compresión no reduce su tamaño,
se guarda completo como JSON; no existe un nuevo límite de registros o contenido.

EXPLAIN de la primera consulta encontró aproximadamente 114 ms en búsquedas de
custodia descartada y 33 ms en reservas. La migración nueva 095 añade un índice
parcial por trabajo para `pending+in_return+rejected>0` y un índice de reservas
vigentes por orden que incluye trabajo, artículo y estado. Un tercer índice
parcial resuelve la existencia de líneas de demanda sin leer el JSON completo
del evento. En esta copia los dos primeros ocuparon
16 KiB y 12,5 MiB. La visibilidad MVCC puede exigir heap fetches aun con el índice
de cobertura: no se acredita una reducción de I/O que no aparezca en el plan.
No se reescribe una migración publicada ni se añade un precálculo persistente.

### Evidencia y puerta de aceptación

`dev/erp/volumen/verificar-ordenes.mjs`, siempre hijo del arnés, verifica la primera
creación y dos renovaciones a **600 ms cada una**, recorre todas las páginas sin
duplicados y contrasta cada fila pública con la lectura canónica completa. Guarda
latencias sin redondearlas, planes, hashes de fuentes y tamaño de índices. Una
ejecución con `--explicar-primera` altera el costo medido al ejecutar EXPLAIN antes
de la consulta: se identifica como diagnóstico y no acredita el presupuesto.

Primer resultado aprobado con agregación completa: **559,75/365,14/411,52 ms**;
4 771 filas idénticas a la lectura canónica. Arranque separado: 225,86 ms.
Copias sobre PostgreSQL 18.6, dos CPU, 3 GiB y 256 MiB de memoria compartida;
Node 22.23.3. La copia sigue siendo evidencia histórica replicada, no el año
independiente del punto 5. Los ensayos intermedios conservaron incumplimientos
en frío de 1 238, 1 121, 796, 766, 713, 829, 654, 691, 799 y 650 ms; no se
ocultan ni se aumenta el presupuesto. Las repeticiones siguientes dieron 685,
631 y 667 ms en frío: el resultado inicial aprobado no bastó para cerrar el punto.
El ensayo de demanda pendiente materializada no mejoró el resultado y se retiró.
También se retiró la transformación de UUID a base64: su costo de codificación
no justificaba mantenerla una vez incorporada la compresión de bloques.
El EXISTS de demanda pendiente en la proyección externa se transformaba en una
lectura global de eventos JSON; el escalar con LIMIT 1 conserva semántica y fuerza
la búsqueda por orden, siguiendo el patrón existente de demanda por reservar.

Primer ensayo con bloques comprimidos: **566,05/262,94/265,73 ms** y guardado
de 96 bloques en 34,61 ms. La repetición final y comparación con código anterior
mediante el mismo cliente HTTP nativo se registran a continuación.

### Medición final con el mismo protocolo

Para evitar ordenar a disco el JSON completo, PostgreSQL asigna un ordinal por
`submitted_at DESC,id` al conjunto de cabeceras. La API ordena referencias por
ese ordinal BigInt y lo elimina antes de presentar o almacenar las filas. Esto
conserva los microsegundos de la fecha pública, aunque JavaScript Date los reduzca
a milisegundos; la nueva regresión incluye fechas iguales al convertirlas a Date, microsegundos distintos y
el desempate por UUID. No se eleva work_mem ni se altera el orden del contrato.

Dos copias nuevas, con **los mismos hashes de fuentes**, dieron primera creación
**494,26 y 495,62 ms**. Sus renovaciones dieron 299,22/258,68 y 318,35/349,28 ms:
las seis creaciones cumplen 600 ms. Cada recorrido devolvió las 4 771 filas
en el orden del oráculo, sin omisiones ni duplicados, y todas sus propiedades
coincidieron con la lectura canónica completa. Arranques separados: 231,58 y
233,20 ms. Los payloads sumaron 1 145 504 bytes, en 96 bloques comprimidos.

Control con código de `9704a9a`, más los archivos de compatibilidad de esquema
095 y el mismo verificador HTTP nativo, sobre otra copia de la misma fuente:
primera creación **1 348,29 ms**, renovaciones 564,91/634,01 ms. Los payloads
sumaron 7 790 388 bytes en 4 771 filas. El control mantiene las consultas y el
guardado anteriores; no representa exactamente el binario anterior sin 095.
La primera creación mejoró aproximadamente 63 % y el tamaño de los payloads
reportado por pg_column_size cayó 85 %. El ensayo previo sin ordinal dio
603,98 ms y se conserva como incumplimiento. El resultado final no se elige
solo entre repeticiones de ese mismo código: incorpora la eliminación del sort
del JSON completo y vuelve a comprobarlo en copias nuevas.

El tercer índice de 095 ocupó 1 343 488 bytes en esta evidencia. La memoria y
CPU bajo veinte identidades y escrituras se validan en el punto 6; estas lecturas
aisladas no certifican capacidad concurrente ni AWS.

Regresiones nuevas: páginas de tamaños variables, cortes planos anteriores,
materiales con D20 válido y fallback, ocultamiento económico y diccionario
acotado sin pérdida de valores. Los casos existentes comprueban pendiente de
400 días, orden estable ante inserciones, idempotencia, dueño, cursores,
autorización cambiada y vencimiento explícito.

Verificación intermedia antes de los ajustes finales de compresión: `npm ci`,
build, lint y **187/187** unitarias aprobados; **934/934** API, **71/71** aislamiento
de base e instalación, y Chromium **1/1**, con 53 órdenes y pendiente de 400 días.
La primera API se ejecutó mientras se cambió un comentario de 095: el guardia de
huellas rechazó los arranques posteriores (567 aprobadas, 350 fallidas, 44 canceladas).
Fue un error del procedimiento de verificación, conservado; la repetición con
archivos congelados pasó 934/934. No se modifica ni se omite el guardia de integridad.
Estas cifras son intermedias: hay que repetir los controles afectados sobre
el cambio final, que ahora incluye el helper compartido y el tercer índice.
La primera repetición final dio 934 aprobadas y una fallida: la regresión nueva
esperaba por error fechas públicas truncadas a milisegundos, pero isoText conserva
microsegundos. Se corrige la expectativa: dos fechas públicas distintas, una fecha
al convertirlas a JavaScript Date, y el orden completo del oráculo SQL. La repetición
íntegra pasó **935/935**, sin canceladas ni omitidas; no se elimina ninguna comprobación de orden.
La versión final también pasó build, lint, **189/189** unitarias, **71/71** de
aislamiento/instalación y Chromium **1/1**. npm ci se ejecutó sin scripts, auditoría
ni financiación; no cambiaron dependencias. La evidencia local completa se conserva
en `_privado/propuestas/infraestructura-20261010/implementacion/punto4-ordenes/`,
fuera de Git, incluidos los intentos fallidos y hashes de las dos mediciones finales.
Persiste el aviso de tamaño del bundle web. No se ejecutan AWS ni recuperación
en cuatro horas en este punto.

### Reversión

Conservar 095 y su declaración en el artefacto de reversión compatible con el
esquema. Retirar el SQL optimizado no necesita borrar datos ni índices. Conservar
el nuevo decodificador hasta que venzan los cortes compactos, cinco minutos con
escritores detenidos, o incluirlo en el artefacto anterior compatible. Los índices
añaden almacenamiento y costo de escritura que se contrastará en el punto 6;
su creación exige considerar bloqueo de escrituras en la ventana de migración.
No se aplica esta migración a una base real durante el trabajo local.

## Punto 5 · año independiente de 26 000 órdenes

Base: `dev` en `4a4e4b9`, integración del punto 4 mediante
[PR #10](https://github.com/davazm3-cmd/inovatech-erp/pull/10), con los cinco
jobs requeridos aprobados sobre `54fcfde` y árbol equivalente. El punto 4 conserva
494/496 ms en las copias históricas medidas; el año nuevo se contrasta aparte.
Rama aislada: `feat/volumen-anual-26000`. Los cambios documentales y de herramientas
de otras sesiones en el checkout principal se conservan fuera de este commit.

### Preparación y fallos del arnés

Calendario confirmado por David: 260 días laborales × 100 órdenes = 26 000.
El reparto usa los últimos 260 días de lunes a viernes y no modela feriados.
Se dejan 1 000 órdenes abiertas, equivalentes a diez días de altas, en distintos
estados operativos. Es una distribución de prueba, sin configurar reglas reales.

El piloto original creó 100 órdenes, pero dos trabajadores terminaron con
`409 SALDO_CAMBIO`: dos pagos distintos actualizaron la misma cuenta. Es una
protección válida del producto. El generador relee la cuenta y usa una nueva llave
de idempotencia, hasta ocho intentos acotados. Conserva el conteo de conflictos;
un rechazo distinto o un agotamiento siguen haciendo fallar el lote. El padre
ahora suma también los conteos de los trabajadores fallidos, sin acreditar éxito.

El repartidor original intentaba reescribir `health_changes.instance_started` y
falló en su guardia inmutable incluso sin filas elegibles. Excluir esa tabla
infraestructural conserva el mecanismo de invalidación. La recepción general
precede a la primera captura: anclar solamente en esta dejaba entradas hoy y
salidas en el pasado. El inicio toma la operación de recepción más antigua del
laboratorio validado en el servidor. El primer ajuste omitió resolver el laboratorio
en el script y produjo 507 errores cronológicos; se conserva ese fallo de prueba.

El reparto completo y la reconstrucción de las proyecciones de producción,
custodia y materiales ocurren en una transacción. Un ensayo que desplazó la semilla
falló por una fecha de recogida nula: se corrigió el uso de un instante opcional como
referencia, prefiriendo created_at y conservando fechas sin referencia. El rollback
dejó intactas las altas, usadas para repetir en otra copia.

`--semilla-anterior` sitúa el negocio de ejemplo antes del año generado, conserva
su orden relativo y desplaza fechas en la zona del laboratorio. No modifica
identidad de base, contexto de laboratorio, migraciones, sesiones ni marcas
inmutables. Evita que el costeo del año sintético use cronológicamente una apertura
de inventario situada después de sus movimientos. Los ejemplos no entran en una
migración ni en una base real. Después se reconstruyen proyecciones y se ejecuta
VACUUM ANALYZE en la copia.

### Evidencia en curso

El piloto corregido conservó los 100 recibos de captura, sus operaciones y todos
sus trabajos; las proyecciones coincidieron con sus cálculos canónicos y todas las
invariantes de nivel error de Inventarios tuvieron cero fallos, incluida cronología.
Los avisos se conservan: diferencias aceptadas contradichas, eventos pendientes,
sobrantes y costeo. El desplazamiento de la apertura redujo los avisos de costeo
del piloto de 16 a uno; no se convierten automáticamente en errores del producto.

El generador real completó **26 000 capturas independientes**, **132 036 trabajos**,
24 119 entregas, 881 cancelaciones y 17 605 pagos. Registró **653 conflictos de saldo**,
todos resueltos por consulta y reintento; sin rechazos agotados ni trabajadores
fallidos. Duración: **14 361,2 s**, aproximadamente cuatro horas de generación.
Esto no demuestra recuperación en cuatro horas. Se conservan 26 000 recibos en
cuatro diarios privados, con IDs de orden, operación y trabajos. El original
`innovatech_erp_local_test_p5_anual_altas` permanece intacto; el calendario y las
lecturas se verifican en copias marcadas por el arnés.

`verificar-anual.mjs` exige cantidad y unicidad de recibos, coteja cada operación
confirmada y su huella con la orden y los trabajos, verifica 260 días con exactamente
100 altas cada uno y compara en ambas direcciones las tres proyecciones con los
cálculos canónicos completos. No acepta una etiqueta de volumen ni un grafo copiado
como demostración de altas independientes. A continuación ejecuta la auditoría de
Inventarios sin reducir sus reglas. Un incumplimiento guarda el informe y sale con 1.
Los comandos de correr.mjs propagan las opciones de calendario y apertura.

Node instalado: 22.23.3; pg 8.23.0; PostgreSQL 18.6. Context7 no está expuesto en
esta sesión; se consultó documentación oficial de Node 22 para fs/process y de
PostgreSQL 18 para fechas, ventanas y consultas. No se añaden dependencias. La
validación de las APIs usadas en los scripts se realiza además en los pilotos reales.
AWS, carga mixta de veinte identidades y recuperación coordinada quedan fuera de
esta comprobación de generación: siguen pendientes de sus puntos respectivos.

### Preparación física y primeras lecturas

El backdate masivo en una transacción dejó espacio vacío aun después de VACUUM
ANALYZE: hechos de producción pasó de 13,0 MiB en el original a 201,5 MiB (15,49×),
eventos de producción de 401 a 802 MiB, hechos de material de 16,0 a 51,8 MiB y
operaciones de 559,4 a 1 101,7 MiB. Las estimaciones de filas muertas ya eran cero.
No equivale a una carga anual normal: es un efecto de reescribir el conjunto entero
y ejecutar sus productores ALWAYS antes de la reconstrucción. Estos productores
permanecieron activos: no se deshabilitaron guardias para obtener la evidencia.

La primera copia no compactada incumplió: Salud 4 251 ms, resumen 3 183 ms,
Órdenes 983 ms y Consumo por UP 1 808 ms. Se conserva ese informe con salida 1.
Una copia separada se compactó mediante `compactar-evidencia.mjs`, exclusivamente
en la instancia de pruebas, con todos sus lectores/escritores detenidos. La
preparación tardó 54,17 s. VACUUM FULL cambia relfilenode y hace inválidas las
huellas existentes: se reconstruyeron las tres proyecciones con las funciones
del propietario y se repitieron recibos, calendario, comparación canónica e
Inventarios. Todo conservó el resultado previo. La compactación es preparación
del arnés; no se prescribe para producción ni sustituye su mantenimiento.

Dos copias nuevas de ese año, sin cambiar código del producto ni presupuestos,
pasaron las **35 mediciones HTTP cada una**, incluidas las primeras lecturas:

| Recurso | Primera copia ms | Segunda copia ms | Presupuesto ms |
|---|---:|---:|---:|
| Salud | 1 605,72 | 1 544,65 | 2 000 |
| Resumen de Producción | 1 757,50 | 1 678,86 | 2 000 |
| Crear listado de Producción | 1 837,83 | 1 134,83 | 2 000 |
| Crear corte de Órdenes | 522,09 | 401,50 | 600 |
| Diferencias | 2 254,67 | 2 094,96 | 4 000 |
| Rentabilidad | 333,81 | 297,49 | 1 500 |
| Consumo por UP | 960,32 | 884,72 | 1 000 |

Cada recurso abrió una aplicación nueva con calentarConexiones=true; no hubo una
lectura de negocio previa de esa aplicación. Arranque separado: 76–283 ms.
ANALYZE, la preparación y otros recursos pueden calentar almacenamiento: no se
acredita disco físicamente frío. Las ventanas móviles siguieron usando la hora
real; unas pocas entregas antiguas salieron de ellas entre mediciones. No son
omisiones de paginación: los recorridos de 4 322 y 4 320 órdenes coincidieron
íntegramente con sus oráculos contemporáneos, sin duplicados y con la pendiente
de 400 días añadida en cada copia. El almacenamiento explica parte del
incumplimiento inicial; estas dos mediciones no certifican carga concurrente.

### Exportación, avisos y regresión

CSV anual: **26 036 filas**, 8 288 377 bytes, **3 406 ms**, contra el oráculo de la
base y el SHA-256 del archivo. Una captura y cambio de prioridad concurrentes
quedaron fuera del corte esperado. El cliente lento no retuvo transacciones ni
consultas activas de la API; los abortos de preparación y transferencia liberaron
recursos en 199 y 3 ms. La prueba completa salió con 1 por el p95 financiero
concurrente, **9 441 ms >1 500**, aunque las veinte sesiones respondieron 200 y
las cinco lecturas individuales cumplieron. No se rebaja ni omite esa puerta.
Son veinte sesiones de una misma identidad y CPU/RSS compartidos con el
conductor; el punto 6 debe separar proceso, identidades, roles y carga sostenida.
El informe se recuperó íntegro del stdout: el primer comando usó --salida, mientras
que este verificador escribe su archivo con --resultado.

La auditoría de solo lectura del original tuvo exactamente los mismos avisos que
el año repartido: 1 744 COSTO_ORDEN, 1 062 eventos pendientes, una cobertura
duplicada y un sobrante entregado. Los avisos de costeo no nacieron del backdate.
Su causa sigue por reproducir y clasificar en el punto 6; no se corrigen precios
ni se reescriben movimientos para borrar el aviso. Las invariantes de nivel error
pasaron tanto en original como en las copias repartida y compactada.

Build y lint pasaron; **189/189** unitarias y **935/935** API, sin omitidas ni
canceladas. El primer intento unitario se lanzó antes de terminar el build del
worktree y falló por dist/apps/web/assets ausente (188/189); la repetición después
del build pasó íntegra. No se cambia la prueba. Producto, migraciones e instalador
conservan el árbol verificado en el punto 4 (71 pruebas de aislamiento/instalación
y Chromium de la pendiente de 400 días); el CI vuelve a verificarlo al integrar.
Persiste el aviso de tamaño del bundle. El objetivo del punto 5 queda demostrado
para generación, integridad, primeras lecturas individuales y exportación. La
capacidad mixta de veinte identidades permanece abierta, junto con el aviso de
costeo, AWS y recuperación coordinada.

### Reversión y evidencia

Retirar estos scripts no modifica el producto ni requiere una migración. Los
originales de altas, año repartido y año compactado se mantienen separados y
marcados por el arnés; los ensayos HTTP utilizan copias desechables. No repetir
el backdate sobre la evidencia ya repartida: partir del original conservado.
Logs, diarios de las cuatro capturas, hashes y resultados completos, incluidos
fallos, se archivan fuera de Git en
`_privado/propuestas/infraestructura-20261010/implementacion/punto5-anual-26000/`.

## Puntos 6 y 7 · trabajo en curso, 2026-10-11

La decisión y secuencia de cierre revisadas por tres perspectivas independientes
están en [ERP-P6-PLAN-PRINCIPAL.md](ERP-P6-PLAN-PRINCIPAL.md). P6 ya fue
medido y falló; la aceptación de capacidad queda abierta mientras se ejecuta
la remediación prevista en P7.

El PR #11 se fusionó en `dev` (`626a2ca`), con los cinco controles de CI
aprobados. Este bloque parte de ese commit en `feat/concurrencia-20-identidades`.
Los puntos 6 y 7 todavía no están cerrados ni integrados: las mediciones de
reutilización sin escrituras no certifican el comportamiento bajo mutaciones.

El nuevo arnés usa veinte usuarios y sesiones diferentes, cinco perfiles y API
en proceso separado, con arranque habitual, despachador y planificador activos.
Node 22.23.3; PostgreSQL 18.6, dos CPU y 3 GiB; la API del Mac sigue sin cuota.
Los permisos se obtienen de la sesión real; los rechazos esperados se distinguen
de errores. No se prueban veinte autenticaciones OIDC simultáneas.

La plantilla anual conserva 1 062 eventos `orden_enviada` pendientes de publicación.
El intervalo habitual del despachador (diez eventos cada cinco segundos) hace
que su recuperación no sea una condición estable. Se conservaron los ensayos
con esa cola. Los ensayos estables procesan los eventos de la copia mediante
ticks reales seguidos antes de arrancar la API: esta preparación, aproximadamente
10,5 segundos, no acredita el vaciado al intervalo habitual ni recuperación RTO.
Otros 24 960 eventos `material_surtido` sin consumidor se mantienen separados.

Las primeras mejoras comparten cálculos exactos por instantánea, visibilidad y
filtros. Conservan las guardias de catálogo, las transacciones activas y el
cálculo original ante pérdida de cobertura. Los recibos de cortes temporales
dejan de invalidar lecturas de negocio (migración 096). No se aumenta el plazo
SQL de diez segundos ni se introduce tolerancia de antigüedad. Las ventanas
de Producción usan el instante de inicio de su transacción; SLA y ETA de unidades
activas se calculan para cada petición. Los bloques privados se comprimen sin
perder filas y las lecturas anteriores siguen siendo compatibles.

Rentabilidad reutilizada pasó tres ráfagas de veinte usuarios de Finanzas:
p95 445 / 84 / 65 ms, cero errores y respuestas iguales. El ensayo mixto posterior
`inovatech-p6-mixto-d20.json`, sin precalentar lecturas de negocio, mantuvo cero
errores en sus tres ráfagas, pero incumplió varios presupuestos en frío. La
primera lectura de Diferencias bajó a 3 280 ms, por debajo de 4 000 ms. Producción
resumen dio 2 952 ms, su corte 2 473 ms, Salud 3 579 ms, Consumo 1 436 ms y el corte
de Órdenes 985 ms; sus objetivos siguen pendientes en ese escenario.

Ese mismo ensayo añadió 60 segundos de veinte lectores con pausa de un segundo
y una captura cada diez segundos, seguida de corrección administrativa y
cancelación. Las seis escrituras se completaron y sus cancelaciones fueron
visibles. Las lecturas sostenidas produjeron errores 503 y p95 de 5–12,5 segundos.
No se descarta este resultado de estrés: la interfaz contiene refrescos de
60 segundos, de modo que la carga representativa y la carga extrema deben
registrarse por separado. El pico de RSS de API fue aproximadamente 955 MB;
no acredita un presupuesto de 512 MiB ni dimensionamiento de AWS.

Verificación parcial: build aprobado (persiste aviso de tamaño del bundle),
192/192 pruebas unitarias tras construir los assets y 55/55 regresiones de
inventario, Diferencias y proyecciones. La ejecución unitaria inicial falló
porque faltaban los assets del build; no fue una regresión del producto.
Después de compartir historia y evitar ordenar todo el JSON de demanda, pasaron
34/34 regresiones de Diferencias, cortes de Producción y reutilización exacta.
Quedan pendientes la suite API completa, aislamiento, navegador y mediciones
finales repetidas sobre fuentes congeladas. Los fallos y resultados parciales
se conservan con manifiesto SHA-256 fuera de Git en
`_privado/propuestas/infraestructura-20261010/implementacion/punto6-concurrencia/`.

### Segunda iteración: primeras lecturas y Consumo paginado

Las cifras anteriores describen ensayos intermedios; no son el resultado final
del código actual. Se añadieron reutilización del catálogo, historia y contexto
comercial, preparación inmutable de Producción y plantillas estáticas de UP
entregadas, pendientes y activas. Edad, espera, eficiencia, ETA, buffer y SLA de
las activas se actualizan en cada petición y se comparan contra el motor original.
La preparación vence al cambiar la hora civil, el día o las ventanas de hechos.
Captura, corrección y cancelación invalidan los cálculos dentro de la transacción.
La ausencia de cobertura, los cambios de catálogo o READ COMMITTED obligan al
cálculo canónico. Se mantienen versiones antiguas acotadas para lectores ya abiertos.

Consumo incorpora POST `/inventario/consumo-up/lista/consultas` y GET
`/inventario/consumo-up/lista`, con bloques de cincuenta filas, orden estable,
totales sobre el conjunto completo y autorización vigente del actor. Migración
097 registra el comando; 096 excluye únicamente recibos de comandos conocidos
que guardan cortes. La pantalla principal usa esas páginas. El GET completo
anterior permanece para los diálogos existentes: no se afirma haber eliminado
todas las descargas completas del ERP. Sin costos autorizados, método e importes
son null. Otro actor recibe 404; autorización cambiada y vencimiento reciben 409.

En `inovatech-p6-lecturas-finales.json`, dos lecturas por recurso y aplicación
nueva, todas las catorce mediciones individuales cumplieron su presupuesto.
Primera lectura: Salud **1 804 ms**, resumen **1 801 ms**, creación del listado
de Producción **1 087 ms**, corte de Órdenes **425 ms**, Diferencias **1 207 ms**,
Rentabilidad **345 ms**, GET completo de Consumo **749 ms**. No hubo precalentamiento
de negocio ni se certifica disco físicamente frío. La paginación recuperó las
**4 269** órdenes del oráculo SQL, únicas y en su orden, incluida la pendiente
de cuatrocientos días. El total cambia con la ventana de fechas del ensayo.

El ensayo `inovatech-p6-mixto-cadencia-normal.json` conserva veinte identidades,
arranque habitual y tres ráfagas sin precalentamiento de negocio. Cero errores
HTTP, pero la primera ráfaga incumplió resumen (**2 575 ms**), Órdenes (**975 ms**)
y Salud (**4 038 ms**). Creación del listado de Producción **1 888 ms**,
Diferencias **2 352 ms**, Rentabilidad **484 ms**, corte de Consumo **870 ms**
y su primera página **54 ms** sí cumplieron. Las ráfagas posteriores cumplieron
todos sus presupuestos. No se certifica capacidad solo con esos resultados calientes.

Después se ensayaron 120 segundos, pausa de navegación/refresco de 60 segundos
y una captura/corrección/cancelación cada 288 segundos: corresponde a cien altas
en una jornada hipotética de ocho horas, que requiere confirmación del laboratorio.
La única escritura del ensayo terminó y su cancelación fue visible. No hubo
errores HTTP, pero los p95 sostenidos incumplieron: resumen **7 825 ms**, corte de
Producción **8 511 ms**, Órdenes **3 090 ms**, Salud **7 476 ms**, Diferencias
**6 872 ms**, corte de Consumo **5 761 ms**. Rentabilidad cumplió (**101 ms**).
El intervalo de escritura no representa una aprobación del calendario horario;
el calendario anual confirmado sigue siendo 260 días y 26 000 órdenes.

Confirmación posterior de David: jornada de **diez horas** y **una consulta por
usuario por minuto**. Para veinte usuarios son 12 000 consultas por jornada;
cien altas diarias equivalen a una cada **360 segundos** como promedio. Los
próximos ensayos usan esos intervalos y mantienen las ráfagas de arranque como
caso separado. El ensayo anterior de ocho horas se conserva como evidencia
histórica; su intervalo de escritura de 288 segundos no representa la jornada
confirmada. El reparto horario de los datos sintéticos existentes también usa
ocho horas y debe distinguirse de la cadencia del nuevo ensayo.

Las tres proyecciones permanecieron válidas antes y después de las escrituras;
las guardias de material consultadas también fueron válidas durante las lecturas.
No se atribuye el fallo a proyecciones corruptas ni a datos faltantes. Espera de
adquisición del pool p95 **1,51 ms**, máximo **1 815 ms**; al finalizar no quedaron
transacciones inactivas. El SQL de Unidades y Diferencias pasó a unos **6,6 s**
al coincidir tras una escritura. La competencia por recursos y el alcance global
de invalidación requieren diagnóstico adicional; esos tiempos por sí solos no
distinguen ejecución PostgreSQL de espera del bucle de Node.

Verificación de esta iteración: build y lint aprobados; **195/195** unitarias;
Chromium **1/1**, noventa UP recorridas y comparadas con el GET canónico, búsqueda,
vencimiento y reintento. Los tres intentos previos de navegador fallaron por
supuestos del test: búsqueda por paciente no admitida y códigos parciales que
coincidían con varias UP. Se corrigió el test conservando el contrato del producto.
Instalación/aislamiento: **71/71** aprobadas en un clúster independiente, sin
puertos publicados, retirado al terminar. La suite API tuvo **946/947** aprobadas:
falló la cobertura que comparaba todos los comandos de Inventarios con los que
exigen bitácora de movimiento, al agregar el nuevo comando de corte de lectura.
Se declaró explícitamente la consulta sin mutación junto al catálogo de comandos;
la comprobación sigue exigiendo cobertura exacta y categorías sin solapamiento.
Una regresión nueva prueba que un corte real no modifica inventario ni genera
un falso movimiento sin bitácora. La prueba existente de mutación sin bitácora
sigue activa. **16/16** comprobaciones afectadas pasaron después de ese cambio.
CI del commit `c3b9e25`, PR 12 en borrador, aprobó los cinco jobs: build/lint/
unitarias, migraciones, aislamiento, secretos y API. La suite API aprobó
**948/948**, además de la comprobación de instalación y sus tres avisos esperados.
Ese resultado certifica ese commit; no certifica experimentos posteriores.

Reversión: volver al artefacto anterior de API/web; conservar migraciones 096/097
y cortes, sin borrar hechos. Los codecs admiten cortes anteriores; los cortes
temporales vencen a los cinco minutos. Sin servicios adicionales, cambios de
plazos SQL, alteraciones de datos reales ni despliegues. Los puntos 6 y 7 siguen
abiertos por latencia sostenida y presupuesto de memoria; AWS y demostración
coordinada de recuperación en cuatro horas siguen pendientes y separados.

### Tercera iteración: contención y precálculo descartado

La integración exacta pasó **11/11** regresiones de caché, build/lint y
**204/204** unitarias. El diagnóstico posterior con profiler y veinte sesiones
todavía incumplió tras una escritura: resumen **8 436 ms**, corte **8 955 ms**,
Salud **8 971 ms**. Cero errores HTTP; retraso máximo del event loop **558 ms**,
PostgreSQL llegó a **210,48 %** de una CPU con cuota de dos CPU. Los tiempos del
wrapper SQL incluyen cola, ejecución, transferencia, parseo y callback; no se
atribuyen íntegramente a PostgreSQL. Este intento sondeó previamente los recursos
para determinar permisos porque el wrapper omitió `--primera-fria`: sus ráfagas
son calientes y no acreditan primera lectura. El siguiente ensayo exige ese
indicador y se ejecuta sin profiler ni monitor adicional para evaluar SLA.

Un diagnóstico separado compara productores dentro de la misma RR (ABA): las
**9 064** filas de Unidades son idénticas al limitar agregados de retrabajos,
NC y evidencias a las UP elegibles. Ejecución **573 → 292 → 491 ms**. Hay pocos
registros de Calidad en esa fuente; el ahorro observado está en el plan completo,
no prueba una gran reducción del escaneo de Calidad. El candidato de Diferencias
`NOT MATERIALIZED` dio **1 247 → 1 246 → 1 028 ms** y se descartó por no acreditar
ganancia. No se recorta historia ni se aumentan límites.

Se incorpora reutilización de geometría de ruta solo durante cada cálculo:
sumas y búsquedas comunes, con arrays públicos independientes. **60 casos y
120 comparaciones** contra el motor anterior conservan unidades y modelo
completos; no cambian permisos, importes, reloj ni SLA. Tras estos cambios:
build/lint aprobados, **205/205** unitarias y **30/30** regresiones API aisladas.
El primer intento de esas regresiones dio **26/30**: se ejecutaron por error
varios archivos en paralelo sobre la misma base; una suite revocaba privilegios
y otras observaban cambios simultáneos. La repetición usó `--test-concurrency=1`,
igual que el script del repositorio, y pasó sin modificar ni desactivar pruebas.
El rendimiento de la combinación sigue pendiente de medición.

Ensayo posterior de cinco minutos, ya con jornada de diez horas, pausa de
sesenta segundos y escritura cada 360 segundos: cero errores HTTP, pero no
cumplió latencias. Resumen p95 **8 556 ms**, corte de Producción **8 916 ms**,
Salud **7 780 ms**, Diferencias **6 976 ms**, Órdenes **3 438 ms** y corte de
Consumo **5 937 ms**; Rentabilidad cumplió con **499 ms**. Unir los dos controles
MVCC en una sentencia redujo viajes pero no resolvió la saturación. Se conserva
el experimento fallido y se sustituye por una comprobación exacta de instantáneas
con `BigInt`: omite la consulta adicional únicamente cuando demuestra que no
puede existir un commit tardío. Ante duda conserva el SQL original. El helper
pasó **9/9** pruebas puras y **17/17** comparaciones con PostgreSQL real; todavía
no se acredita rendimiento de su integración. La regresión nueva fuerza dos
commits tardíos y una publicación concurrente para comprobar que un lector
antiguo no elimina la entrada más reciente. El caso NULL operacional del oráculo
quedó sin ejecutar porque ya existían marcas; el caso funcional NULL sí pasó.

La comparación local con cuatro CPU de PostgreSQL, manteniendo el mismo
protocolo y sin cambiar pool ni plazos, redujo los p95 sostenidos del resumen
de 7 825 a **2 739 ms** y del corte de Producción de 8 511 a **3 502 ms**.
No alcanzó los objetivos. Hubo cero errores HTTP y la cuota volvió a dos CPU
al terminar. Es evidencia de contribución de recursos; no prueba un tamaño
adecuado para AWS ni autoriza contratarlo. Node se ejecuta en el Mac, sin una
cuota equivalente a una instancia de producción.

El plan de Diferencias mostró temporales de aproximadamente 342 MiB.
Proyectar sólo las claves de demanda necesarias, conservando las
clasificaciones y el detalle de la página, redujo ese volumen a unos 215 MiB
y la ejecución aislada observada de 1 447 a 1 180 ms. Las diecisiete regresiones
afectadas pasaron. Un ensayo con `work_mem` de 32 MiB no produjo una mejora
de latencia suficiente: no se incorporó ese ajuste al producto.

El perfil de Node mostró costo de recorrer y congelar árboles JSON. Se evitó
crear arrays auxiliares por objeto, manteniendo inmutabilidad profunda y
copias independientes para Date/Map; nueve pruebas de caché pasaron.
Estas dos optimizaciones no acreditan por sí mismas capacidad concurrente.

Se ensayó una proyección técnica adicional de visitas y segundos de flujo.
La primera reconstrucción agotó el plazo de migración de diez segundos;
la reconstrucción por conjuntos posterior sí pasó. Las pruebas de equivalencia,
rollback, permisos y guardias pasaron, pero las mediciones HTTP no demostraron
una ganancia consistente. La última variante conservó exactamente 9 064 filas
en el oráculo comparativo y bajó una ejecución SQL de 387 a 340 ms, mientras
el resumen concurrente inicial tardó 4 021 ms y el sostenido 9 411 ms.
No hubo errores HTTP. **El experimento 098 se archivó y retiró sin publicar**:
no se añade una tabla, disparadores ni reconstrucción sin beneficio acreditado.

Los informes muestran sólo dos ejecuciones de los productores grandes de
Producción y Diferencias: inicial y posterior a escrituras. La caché agrupa
las lecturas equivalentes; no se acredita una estampida de veinte productores.
La revisión siguiente separa planificación SQL, ejecución, preparación de DTO,
compresión y persistencia de cortes. Los tiempos acumulados de operaciones
concurrentes no se suman como duración de una petición. No se aumenta el pool
ni se debilita la coherencia MVCC para reducir las cifras.

La evidencia detallada, incluidos intentos fallidos, se conserva en el directorio
privado ignorado por Git. Los puntos 6/7 permanecen abiertos. Archivos y
recuperación se trabajan en ramas independientes, y AWS queda al final.

Repetición fría de cinco minutos sobre `093ba69`, sin precalentamiento de
negocio, perfilador ni diagnóstico adicional del bucle de eventos: veinte
identidades, consulta cada sesenta segundos y escritura cada 360 segundos.
La primera lectura dio resumen **2 544 ms**, corte de Producción **1 728 ms**,
Salud **4 596 ms** y Diferencias **2 990 ms**. Hubo cero errores HTTP, pero
tras escribir los p95 fueron resumen **7 699 ms**, Producción **8 186 ms**,
Salud **6 970 ms** y Diferencias **5 866 ms**. El máximo RSS de la API fue
**640 794 624 bytes**; el presupuesto de 512 MiB sigue sin confirmación y no
se acredita. PostgreSQL tenía dos CPU; Node seguía sin cuota en el Mac.
Esta medición mantiene abiertos los puntos 6/7 y justifica evaluar el
precálculo de claves y nodos originales de demanda, con invalidación,
reconstrucción y camino canónico ante falta de validez.

La inspección de dos clones aislados confirmó **1 744 avisos COSTO_ORDEN**
preexistentes entre **140 056 snapshots**, con el mismo conjunto completo
de movimientos en el original y el reparto temporal sintético. No hubo
inversiones de `frozen_at`; el mayor retroceso de `created_at` era 1,756 s
en el original y 16,29 h después del reparto. Esto distingue la evidencia
original de los efectos del generador; no acredita un error de importes ni
autoriza modificar reglas contables o rebajar la auditoría.

La proyección 099 conserva por trabajo y SKU las claves y nodos del evento
original que usa Diferencias. La migración anual en un clon marcado terminó
en **7 168 ms** sin ampliar el plazo de ejecución; la instalación nueva sin
semillas terminó con cero órdenes y guardas válidas. Ocho regresiones aisladas
comprueban equivalencia con el SQL canónico, historial, corrección,
cancelación, permisos, rollback, disparadores y un lector anterior a un commit
concurrente. El listado anual produjo las mismas filas y estados en la misma
instantánea; su consulta pasó de 1 184 a 676 ms en lectura caliente de
diagnóstico. Las guardas agregaron 141–200 ms. Estos tiempos no acreditan
todavía el objetivo HTTP ni la carga de veinte sesiones.

Salud ahora calcula todos los errores y los dos avisos de inventario que
presenta. La auditoría general sigue ejecutando todos los avisos, incluido
`COSTO_ORDEN`; once regresiones aisladas compararon el JSON de Salud,
confirmaron los avisos y errores visibles, y comprobaron que el SQL omitido
solo correspondía a avisos fuera de esa vista. La combinación con archivos,
la proyección 099 y los cambios de concurrencia pasó build, lint y **212/212**
pruebas sin base. La suite API integrada pasó **970/970** pruebas; el CI de
verificación de esta rama pasó sus cinco jobs requeridos.

La prueba fría conjunta sobre la copia anual, PostgreSQL con dos CPU/3 GiB,
veinte identidades, pausa de sesenta segundos y escritura cada 360 segundos
**falló por latencia**. Hubo cero errores HTTP y la captura, corrección y
cancelación (201/200/200) quedó visible; las tres proyecciones previas
permanecieron válidas. Primera ronda p95: Resumen **2 651 ms**, creación de
Producción **1 664 ms**, Salud **3 748 ms**, Órdenes **1 289 ms**, Diferencias
**2 057 ms** y Consumo **1 225 ms**. Tras la escritura, los p95 fueron
respectivamente **7 870**, **8 421**, **7 124**, **2 693**, **6 533** y
**4 943 ms**; Rentabilidad dio **283 ms**. Las consultas productoras de Unidades
y Diferencias tuvieron dos ejecuciones cada una, con máximos medidos de
**5 753** y **4 898 ms**. Los tiempos `Client.query` incluyen espera/cola;
no son por sí solos tiempo de ejecución de PostgreSQL. Pico RSS API:
**598 491 136 bytes** (~571 MiB), aún por encima de 512 MiB, umbral sin
confirmar. PostgreSQL alcanzó 201,46 % de una CPU, aproximadamente su cuota
de dos CPU; el máximo de espera de conexión fue 1 829 ms, cola máxima uno.
Las mediciones mantienen abierta la aceptación de capacidad. El siguiente
diagnóstico separa subplanes de Unidades y el costo de sus transformaciones,
sin bajar presupuestos ni usar las rondas calientes como prueba de éxito.

El SQL exacto de Unidades, con plan genérico y 9 064 filas, tardó **325–484 ms**
en `EXPLAIN ANALYZE` aislado. La consulta escribió unos 3 470 bloques
temporales, de los cuales unos 1 980 correspondieron a la CTE de unidades.
Un ensayo de solo lectura con la misma instantánea ejecutó Unidades
y Diferencias secuencialmente y a la vez: PostgreSQL tardó **299–386 ms** en
Unidades y **848–906 ms** en Diferencias; la ejecución simultánea no produjo
bloqueos. Estas cifras no sustituyen los tiempos de red, preparación y carga
mixta: el productor integrado llegó a 5 753 ms en `Client.query`.

Una repetición diagnóstica de **90 s** con veinte identidades, una consulta por
minuto y una captura/corrección/cancelación, conservó **cero errores HTTP** y
repitió el incumplimiento: p95 sostenido de Resumen **7 970 ms**, Producción
**8 347 ms**, Salud **8 003 ms**, Diferencias **7 007 ms**, Órdenes **2 499 ms**
y Consumo **5 712 ms**. El observador leyó actividad cada 200 ms durante 180 s,
sin SQL ni parámetros en su salida: encontró ocho instantes con espera de
extensión de `read_queries` y su tabla TOAST durante las inserciones de los
cortes. Los hashes coincidieron con `INSERT read_queries` y
`INSERT read_query_items`, **no** con el borrado de cortes caducados. Por eso
la propuesta exploratoria para cambiar dicha limpieza no se integró. La
extensión fue una ráfaga breve; no explica por sí sola los ocho segundos.

La guarda de demanda original 099 se desglosó en el clon anual (132 073
trabajos), en tres lecturas `REPEATABLE READ READ ONLY`: mediana completa
**228 ms**, fingerprint de catálogo **1,9 ms**, correspondencia de encabezado
con fuente **101 ms** y las otras tres comprobaciones **0,4/19/17 ms**.
Se conserva íntegra: quitarla o debilitar su verificación no resolvería la
saturación observada.

Como optimización acotada, Órdenes comparte ahora su fuente SQL interna entre
las variantes con y sin visibilidad económica; cada perfil conserva su
proyección, filtro autorizado y corte privado. Nueve pruebas aisladas pasaron,
incluida la orden de 400 días, igualdad con la lectura canónica, permisos y
captura concurrente. En el clon anual, el oráculo comparó **4 227 órdenes** y
la segunda variante pasó de **325 a 131 ms**, eliminando una de dos ejecuciones
SQL de la fuente. Una comparación ABA posterior en tres procesos Node 22
independientes, con la misma copia anual marcada, conservó los hashes completos
de las **4 227** órdenes para administración y recepción. La primera lectura
de administración fue **845/491/851 ms** (base/cambio/base) y la de recepción
**424/120/394 ms**. El RSS máximo del proceso, sin recolección forzada, fue
**332/373/317 MiB**: el cambio agregó aproximadamente **40–55 MiB** en esta
prueba. Aún requiere medición de veinte sesiones; no acredita el presupuesto
de 512 MiB ni el SLA global.

Ya existe una medición anterior con **ocho CPU** de PostgreSQL sobre
`7cc2d0e`, anterior a la integración 099 y a esta mejora: Resumen y Salud
iniciales **2 399/2 890 ms**, y sostenidos **2 947/3 551 ms**; Producción
sostenida **3 492 ms**. También falló, por lo que aumentar la cuota a ciegas
no constituye una corrección ni una validación del tamaño de AWS.

La carga repetida sobre `58978f1` conservó veinte identidades, una lectura por
minuto durante cinco minutos, una escritura cada 360 segundos y PostgreSQL con
dos CPU/3 GiB. La primera preparación del clon falló **antes de HTTP**:
`inventory_demand_original_rebuild()` de la migración 099 agotó los 10 s de
`statement_timeout`; el arnés eliminó la base. Una repetición idéntica sí aplicó
099 y completó la prueba. Es variación del arranque administrativo anual, no un
error HTTP ni evidencia de que la primera lectura cumpla. Se separa el plazo
del migrador (120 s por sentencia) del de la API (10 s), sin editar 099 ni sus
datos, y se comprueba en el clúster desechable que una configuración de 1 ms
para peticiones no interrumpe una instalación nueva. El plazo administrativo
no limita la duración total de la transacción de migraciones.

La primera ronda HTTP siguió fuera de presupuesto: Resumen **3 559 ms**,
Salud **4 199 ms**, corte de Órdenes **1 482 ms** y Consumo **1 466 ms**;
Producción **1 725 ms**. Tras captura/corrección/cancelación visible
(201/200/200), los p95 sostenidos fueron Resumen **8 430 ms**, Producción
**9 040 ms**, Salud **7 635 ms**, Diferencias **7 428 ms**, Órdenes **2 088 ms**
y Consumo **5 536 ms**. Rentabilidad **308 ms**; **cero errores HTTP**.
Las tres guardas de proyección finales siguieron válidas. Unidades y
Diferencias ejecutaron dos consultas productoras cada una, con máximos de
**5 991** y **5 520 ms** medidos en `Client.query`; son tiempo de cola,
ejecución y transferencia, no sólo del motor. PostgreSQL llegó a **211,87 %**
de una CPU con cuota de dos; el pool esperó como máximo **636 ms**, cola
máxima uno. El pico RSS de la API fue **632 012 800 bytes** (~603 MiB) y
`heapUsed` final **361 343 568 bytes** (~345 MiB). La optimización de Órdenes no acredita el SLA
mixto ni el umbral provisional de 512 MiB; se conserva el incumplimiento.

La conciliación `RESERVA_ATENDIDA` de Salud agrupaba todos los movimientos de
inventario por motivo antes de compararlos con cada reserva. Ahora relaciona
cada reserva con su motivo exacto antes de agregar; no filtra por estado ni
descarta movimientos de otro SKU. En la copia anual marcada, la comparación
`EXCEPT ALL` conservó las **138 710** reservas y todos sus errores; la
consulta aislada pasó de **561–631 ms** a **108–118 ms** en una secuencia
alternada base/cambio/base/cambio/base. Una regresión nueva cubre una reserva
cancelada, SKU distinto, motivos ajenos y mal formados, el JSON completo de
Salud con dos perfiles y los rechazos 401/403. La rama pasó build, lint,
**212/212** pruebas sin base y **12/12** pruebas API dirigidas en arnés aislado.
Falta medir el efecto HTTP de veinte sesiones sobre el commit integrado.

La retención de la fuente compartida de Órdenes se midió además en tres
procesos Node nuevos con recolección forzada, dos perfiles y dos invalidaciones
sintéticas. Los hashes completos se conservaron. El heap retenido del cambio
superó al de ambas bases en **12,56 MiB** tras las lecturas y **21–25 MiB**
tras invalidar. El RSS tras recolección fue variable entre procesos; esos datos
no justifican añadir una política de expulsión sin evidencia de un beneficio
neto. Tampoco certifican el presupuesto provisional de 512 MiB, ya superado
por las pruebas mixtas. Las invalidaciones se hicieron sólo en el clon marcado
y el arnés lo eliminó al terminar.

La comparación anual sobre `174de9b` incorporó la conciliación optimizada de
reservas. Con dos CPU/3 GiB, veinte identidades, pausa de 60 s y cinco minutos,
el primer p95 fue Resumen **2 640 ms**, Producción **1 549 ms**, Salud
**2 617 ms**, Órdenes **1 053 ms**, Diferencias **2 959 ms** y Consumo
**1 936 ms**. Tras la escritura, p95 fue **7 340/7 775/6 520/1 790/6 369/
4 856 ms**, respectivamente; Rentabilidad **413 ms**. Hubo cero errores HTTP,
captura/corrección/cancelación 201/200/200 visibles y tres guardas válidas.
PostgreSQL llegó a 201,62 % de una CPU con cuota de dos; RSS API máximo
**736 411 648 bytes** (~702 MiB). El commit aprobó los cinco jobs de CI,
pero **no** el SLA ni el presupuesto provisional de memoria.

Un arnés temporal fuera del producto separó fases en otro clon anual: tras
escribir, tres productores de datos del tablero tardaron **5,73–6,40 s**.
Unidades ocupó **2,81–3,03 s** e Historial **2,30–2,34 s**; preparar y construir
el modelo en Node tardó como máximo **~0,16 s**. La cuota de dos CPU se saturó;
el retraso máximo del bucle de eventos en esas ventanas fue **295–468 ms**.
No se atribuye toda la espera de `Client.query` a ejecución PostgreSQL.

Una prueba reversible con cuota de **ocho CPU** y los mismos 3 GiB, código y
parámetros de cadencia siguió fallando: primera lectura Resumen **2 357 ms**,
Salud **2 104 ms**, Órdenes **900 ms**, Consumo **1 031 ms** y Producción
**1 652 ms**. Tras escribir, p95 Resumen **3 908 ms**, Producción **4 231 ms**,
Salud **3 139 ms**, Órdenes **940 ms**, Diferencias **2 629 ms** y Consumo
**2 030 ms**; RSS API **666 501 120 bytes** (~636 MiB), cero errores HTTP y
guardas válidas. La cuota se restauró a dos CPU. El planificador del arnés
permitió que un temporizador despertara justo antes del fin y empezara un
segundo ciclo de escritura; la corrida de dos CPU hizo uno. Ambos ensayos
rechazan el SLA, pero su diferencia **no** es una comparación causal estricta
de CPU. Se corrige el planificador y se volverá a usar una carga idéntica.

Dos A/B SQL en clones marcados descartaron ajustes puntuales. Para Unidades,
`work_mem` de 4/16/32/4 MiB conservó las **9 064** filas y eliminó el derrame
temporal, pero ahorró sólo **59–68 ms** frente a la base caliente final y
elevaría memoria por nodo, worker y sesión. Un índice parcial para salidas de
Historial conservó las seis filas y se usó en el plan, pero ahorró **~3 ms**
frente a la base caliente; añadiría mantenimiento de escrituras. Ninguno se
integra. Los dos arneses revirtieron sus cambios y eliminaron los clones.

El planificador de carga se corrigió en `4898aa3` para impedir que una
escritura empiece cuando ya no queda tiempo para completar su ciclo. Build,
lint y **215/215** pruebas sin base pasaron. Una primera ejecución de pruebas
simultánea con build produjo un `ENOENT` del artefacto que aún se estaba
generando; la repetición secuencial pasó sin cambiar la prueba.

Un perfil **diagnóstico**, no una prueba de aceptación, sobre ese commit con
ocho CPU/3 GiB y **un ciclo de escritura** midió la reconstrucción posterior:
las lecturas de datos del tablero llegaron a **2,62 s**, Unidades a **1,39 s**
e Historial a **0,46 s**; la preparación y el motor en Node estuvieron por
debajo de **0,20 s** en las muestras relevantes. La compresión del corte llegó
a aproximadamente **0,27 s** al reconstruir y a **0,99 s** en la primera
ronda; su persistencia alcanzó aproximadamente **0,34 s**. La primera ronda
instrumentada observó Resumen **2,66 s** y Salud **2,40 s**. Las sondas alteran
el perfil, de modo que estas cifras sirven para localizar trabajo, no para
comparar p95 con la corrida sin instrumentar. El pico observado de PostgreSQL
fue **354 %** de una CPU y el RSS de la API **581 124 096 bytes** (~554 MiB).
La cuota de PostgreSQL se restituyó a dos CPU y el clon se eliminó. Sigue
pendiente repetir los cinco minutos completos de veinte identidades con el
planificador corregido y verificar todos los presupuestos sobre un mismo SHA.

La marca específica de Historial se incorporó de forma experimental en
`9231804`. Cubre seis tablas canónicas, conserva la comprobación global de
esquema y revierte al cálculo canónico si falta la fuente. Build, lint y
**215/215** pruebas sin base pasaron; el CI exacto sigue en curso. Una revisión
de concurrencia detectó una carrera en la exención de `order_admin`: una
actualización de fecha anterior a la entrega puede confirmar después de ella.
La corrección y una regresión con confirmaciones invertidas son requisito
antes de aceptar esta marca; todavía no se acredita mejora de latencia.

Se ensayó por separado una caché acotada de bloques comprimidos, sólo en un
arnés privado, con tres procesos frescos base/candidato/base, veinte identidades
y una primera ronda sin escrituras sobre el año marcado y dos CPU. Hubo
**1 164 aciertos de 2 000 bloques**, pero el p95 del corte de Producción fue
**1 584/1 503/1 618 ms** y el tiempo máximo de la fase de compresión
**1 076/1 036/1 040 ms**. El candidato agregó aproximadamente 23–26 MiB al
heap final sin recolección forzada; el RSS no permitió una atribución causal.
Los HTTP fueron 2xx y pasó la paridad del codec por perfiles y reloj. La
ganancia no supera con claridad la variación entre las dos bases: se descarta
la caché y no se incorporan sus cambios al producto.

La recuperación local coordinada verificó 1 000 adjuntos sintéticos en un
piloto anterior y repitió un ensayo corto sobre la migración 100 con un objeto
de 60 MiB, hashes, permisos, cola y fallos de objeto/proveedor. Es evidencia
local aislada: siguen pendientes el mapeo de versiones y la restauración real
en AWS, una copia independiente y la demostración de recuperación en cuatro
horas. Ningún resultado local sustituye la medición de aceptación de cinco
minutos ni la jornada de diez horas.

Un arnés separado invirtió sólo la primera ronda para medir la creación del
corte de Producción antes de cualquier resumen por cada actor autorizado. En
`9231804`, con veinte sesiones, un clon anual y PostgreSQL limitado a dos CPU
y 3 GiB, el primer corte dio **p95 3 633 ms** (máximo 3 634 ms). El resumen
posterior dio 330 ms y por orden de ejecución **no** acredita primera lectura.
No hubo errores HTTP ni escrituras; las tres guardas de proyección siguieron
válidas y el RSS máximo de la API fue **651 476 992 bytes** (~621 MiB). La
primera petición de negocio del log fue un `POST` del corte (201, 3 539 ms).
La prueba enfría cachés del proceso API, no buffers de PostgreSQL o del sistema
operativo. Sigue faltando más de 1,6 s para el presupuesto de 2 s en este
escenario; el siguiente diagnóstico separará productor, modelo, compresión y
persistencia antes de elegir otro cambio.

Se examinó separar la marca de Unidades de la marca global. Una captura sin UP
no añade filas a esa fuente, pero el SQL de Unidades depende de más de veinte
tablas, entre ellas administración, catálogo, calidad y hechos de inventario.
Una exención por `NOT EXISTS(UP)` en correcciones/cancelaciones tiene una carrera
de confirmaciones con la incorporación de UP; tampoco basta con seis disparadores
como en Historial. Clasificar toda la cascada de captura y sus escrituras
futuras, o duplicar disparadores para cada fuente, no tiene todavía una
prueba de beneficio y coherencia suficiente. Se descarta en esta ronda y se
mantiene la invalidación global conservadora.

También se comparó quitar el `contexto()` completo de la precisión del
pronóstico embebida en Producción: ese cálculo usa sólo laboratorio, zona y
día, y una variante redujo sus consultas de 3–4 a una. El oráculo temporal
inicial no cubrió dos días distintos; sí comparó el JSON completo de seis
perfiles con la misma instantánea. En el A/B con tres procesos frescos, la
fase de BI tardó como máximo **14,1/12,3/6,6 ms** y el resumen completo
**2 443/2 385/2 013 ms** (base/cambio/base). La variación de la segunda
base domina cualquier ahorro atribuible a BI. Se descarta el cambio sin
publicarlo; no se gasta una nueva migración ni se adjudica una mejora del SLA.

### Fuente de Unidades y aceptación local posterior (2026-10-12)

El [PR 18](https://github.com/davazm3-cmd/inovatech-erp/pull/18) se fusionó a
`dev` en `ac796eb12417141c1073bb19d3bc714c8b58022c`, con los cinco jobs
obligatorios aprobados. Incorpora la migración nueva **101** y deja intactas
las migraciones publicadas. Una fuente específica permite reutilizar las
filas de Unidades tras capturar, corregir o cancelar una orden sin UP. El
resumen, Salud, cartera, reloj y demás contextos conservan su marca global.

La fuente registra referencias OLD/NEW en 36 tablas mediante 72 productores
ALWAYS. Conserva marcas append-only, usa el mismo predicado de elegibilidad
que la consulta y un índice parcial de marcas UNIT. El horizonte se calcula
por conjuntos; los XIDs activos de la instantánea anterior detectan commits
tardíos aunque el máximo no cambie. Las guardas comprueban estructura,
permisos efectivos, productores completos y ausencia de triggers o reglas
auxiliares en log/estado. Ante invalidez o DDL permitido sólo al owner vuelve
a la consulta canónica. No hay recertificación automática después de restore:
se requiere verificar las definiciones contra el artefacto aprobado. La
reversión del consumidor vuelve a la fuente global y conserva 101 y su log.
El log no se purga por antigüedad: un scope antiguo puede volver a ser relevante.

Pasaron **27/27** pruebas focales y **235/235** sin base, build y lint. Los
oráculos incluyen diez identidades, commits invertidos, lector RR antiguo,
SAVEPOINT y rollback de marca, UUID cero, OLD/NEW, permisos por columna,
DDL, triggers/reglas auxiliares y ventanas 30/3 650 días con una UP entregada
hace 400 días. La edición de su padre conserva RAW30 y actualiza RAW3650;
el productor global del tablero se vuelve a ejecutar. La instalación sin
semillas final pasó nueve gates. Recuperación verificó dump/restore real,
log y estado exactos, fallback sin recertificar, 19 adjuntos y archivo máximo,
cola, permisos, reinicio en PostgreSQL aislado y commit invertido postrestore.
Estas pruebas sobre c478 no acreditan un ensayo de 1 000 archivos ni una
exportación >20 000 filas sobre ese SHA; la evidencia anterior se conserva.

Un A/B/A anual HTTP con veinte identidades, dos CPU/3 GiB, procesos API
frescos y la misma 101 alternó únicamente fuente global/específica/global.
Después de una captura/corrección/cancelación, p95 Resumen fue
**7 386/2 568/4 056 ms** y creación de corte **7 798/3 294/4 816 ms**.
Hubo cero errores HTTP, escritura 201/200/200 visible, marcador pendiente
cero y guardas válidas. El beneficio posterior a escritura no cierra el SLA:
la primera lectura Resumen fue **2 523/2 386/2 692 ms** y el primer corte,
en corridas separadas que lo solicitan antes del resumen,
**3 661/3 565/3 563 ms**. El A/B no compara costo de escritura o arranque
contra dev sin 101. Un ensayo corto separado alternó el productor activado y
desactivado durante seis ciclos de captura/corrección/cancelación, sin
errores; no representa carga concurrente ni dispatcher. El arranque anual
frío de PR16 es evidencia anterior: falta comparar arranque y escritura
con dev sin 101 sobre el mismo protocolo.

La aceptación de cinco minutos sobre **1c487cb** (producto idéntico al merge
ac796eb), sin profiler, con PostgreSQL limitado temporalmente a ocho CPU/3 GiB,
20 identidades, pausa 60 s y escritor 360 s, también **rechaza el SLA**:

| Ruta | Primera lectura p95 (ms) | Sostenida p95 (ms; muestras) | Presupuesto (ms) |
| --- | ---: | ---: | ---: |
| Resumen | 2 359 | 1 579; 17 | 2 000 |
| Creación del corte de Producción | 3 494, corrida separada | 2 141; 17 | 2 000 |
| Salud | 2 172 | 2 990; 9 | 2 000 |
| Corte de Órdenes | 841 | 1 762; 18 | 600 |
| Corte de Consumo por UP | 1 098 | 2 159; 16 | 1 000 |
| Diferencias | 1 338 | 2 050; 17 | 4 000 |

Los máximos sostenidos se concentran en las posiciones 21–40 de las 100
respuestas, la segunda oleada observada: Órdenes 1 761–1 762 ms, Consumo
2 121–2 159 ms, Salud 2 990 ms y Producción 2 138–2 141 ms. Las oleadas
siguientes quedaron por debajo de sus presupuestos. Las muestras no guardan
timestamp ni actor: el orden y la cadencia permiten investigar invalidación,
pero no asignar minutos exactos ni afirmar una cronología causal completa.

No hubo errores HTTP ni de medición; el único ciclo confirmó 201/200/200,
las guardas siguieron válidas y el marcador quedó en cero. RSS máximo de la
API fue **571 228 160 bytes (544,8 MiB)**, superior al presupuesto provisional
512 MiB. La corrida separada del primer corte alcanzó **575,6 MiB**. El
máximo de espera de conexión fue 843 ms; PostgreSQL llegó a 241,83 % de una
CPU y hubo hasta seis sesiones esperando bloqueo. Ambos clones se eliminaron
y se verificó la restitución a dos CPU/3 GiB. Es dimensionamiento local, no
un A/B causal de CPU, ni una jornada de diez horas ni una validación AWS.

Un perfil SQL posterior sobre dev ac796eb, rol runtime, RR de sólo lectura,
plan genérico preparado y dos CPU, midió el productor D20 exacto: EXPLAIN
frío **1 357 ms** y caliente **451 ms**, con overhead de instrumentación.
Las consultas completas posteriores tardaron **477/317 ms**, devolviendo
9 064 filas idénticas y 14 501 911 bytes de JSON. Serializar en Node costó
17/17 ms y congelar 23/20 ms; `SERIALIZE TEXT` en PG caliente midió 7,35 ms.
No se resta el tiempo de una consulta caliente a un EXPLAIN frío para
atribuir red/parseo. «Frío» aquí significa primera ejecución en el clon: no
se vacía la caché del sistema operativo. SERIALIZE mide conversión de salida,
no transmisión de red ([PostgreSQL 18](https://www.postgresql.org/docs/18/sql-explain.html)). El scan de eventos alcanzó 428 ms y 10 821 bloques
leídos; materiales 349 ms incluye 251 ms en hechos de material y 4 573 loops.
Son tiempos inclusivos: no se suman padres e hijos.

Una agregación por conjuntos de reservas/hechos/custodia, sólo SQL privado,
conservó las 9 064 filas y todos los estados, pero el A/B/A dio PG
**1 101 ms frío / 430 ms candidato caliente / 318 ms base caliente** y
Client.query **431/299/295 ms**. No mejoró frente a la base caliente; se
**descarta**, sin DDL ni parche de producto. Los ajustes de work_mem,
compresión, índice covering de eventos, gate de productores y contadores
mutables previamente descartados no se consideran ganancias nuevas.

El **punto 7 permanece abierto**. El siguiente trabajo debe separar el
recálculo que ocurre al invalidar, el I/O frío de eventos y la creación del
modelo/corte, antes de elegir otro cambio. Un precálculo de métricas debe
probar paridad completa, correcciones/cancelaciones, commits invertidos,
fronteras de reloj, permisos, reconstrucción y fallback; todavía no se
aprueba una nueva proyección. El recorrido navegador manual no se ejecutó
en esta ronda. AWS y la demostración de recuperación en cuatro horas siguen
al final del plan.

### Ensayo descartado de 25 conteos de Salud

Una rama experimental desde **ac796eb**, sin PR ni migración publicada,
probó reutilizar únicamente los totales de 25 comprobaciones de Inventarios
de Salud. Sus 20 fuentes dejaban marcas transaccionales append-only por
laboratorio, tabla y xid; la guardia comprobaba triggers, esquema y permisos,
y una reconstrucción exclusiva del dueño cambiaba el token de caché. Los nueve
checks restantes y todos los ejemplos se seguían leyendo en la misma
instantánea y con los permisos de la petición. La cota privada anterior de
**901 ms** tras escritura precargaba totales y omitía el costo completo del
producto; no era una prueba de aceptación.

La migración experimental se instaló desde cero con semilla y en instalación
sin semilla. Pasaron **37/37** pruebas API focales, **31/31** de aislamiento,
build, lint y **235/235** unitarias; una regresión adicional confirmó hits
reales y paridad de **34 checks** frente al cálculo canónico. En un clon anual
marcado, una repetición instrumentada observó **25/25 hits post-escritura**.
La selección top-5 de `EVENTOS_PENDIENTES` carece de `ORDER BY`; se compararon
sus conteos y la validez de cada referencia, sin afirmar orden determinista.
Las pruebas no acreditan aún paridad HTTP completa tras las tres clases de
mutación ni una jornada sostenida.

Un A/B/A privado con procesos API frescos, PostgreSQL limitado a dos CPU y
3 GiB, veinte sesiones distintas (ocho Resumen, ocho Corte, cuatro Salud del
mismo actor admin), una primera ráfaga mixta y una captura sintética antes de
la segunda, dio p95 en milisegundos:

| Ruta | Fría A1 / candidato / A2 | Tras captura A1 / candidato / A2 |
| --- | ---: | ---: |
| Resumen | 4 258 / 2 624 / 2 812 | 1 454 / 1 333 / 1 175 |
| Creación del corte | 4 473 / 3 280 / 3 528 | 1 730 / 1 941 / 1 738 |
| Salud | 2 979 / 3 269 / 3 535 | 2 790 / 2 185 / 2 991 |

Todos los HTTP de Salud/Resumen fueron 200, los cortes 201 y no hubo errores.
El control tenía el mismo esquema experimental y solo la exclusión técnica de
la tabla de marcas en la cobertura global; no activaba la reutilización. El
RSS pico post-escritura fue **540/516/513 MB decimales** aproximadamente.
En el candidato, la huella costó como máximo **14,5 ms** en frío y **162,9 ms**
tras escritura (incluye espera); los locks de lectura, hasta **1,2 ms**.
Una segunda B con 25 hits reales dio Salud **2 048 ms** post-escritura y
**2 477 ms** en frío, con primer Corte **4 461 ms**. La mejora de Salud del
A/B/A de dos CPU fue **605–806 ms**, inferior al criterio de decisión de un
segundo del experimento, y Corte empeoró aproximadamente 0,2 s.

Se repitió el mismo A/B/A anual con PostgreSQL limitado temporalmente a
**ocho CPU/3 GiB**. La cuota se comprobó antes, durante y después, y se
restauró a dos CPU en `finally`. En B hubo **25 hits reales** de conteos y
siete misses dinámicos tras captura; el oráculo en otra RR comparó los 34
checks con cálculo canónico. El p95 fue:

| Ruta | Fría A1 / candidato / A2 (ms) | Tras captura A1 / candidato / A2 (ms) |
| --- | ---: | ---: |
| Resumen | 4 359 / 2 901 / 2 839 | 1 289 / 1 186 / 1 203 |
| Creación del corte | 4 593 / 3 671 / 3 759 | 1 563 / 1 789 / 1 666 |
| Salud | 2 670 / 3 593 / 3 805 | 2 791 / 2 023 / 2 503 |

Los 20 HTTP fueron válidos en cada ronda. Salud post-escritura mejoró
**480–768 ms**, pero quedó **23 ms** por encima de 2 s y la primera lectura
continuó sobre el límite. Corte post-escritura empeoró **123–226 ms**. El RSS
pico de B fue **481 443 840 bytes**; A1/A2 dieron **464 846 848 / 547 127 296
bytes**, sin atribución causal por la variación del control. La huella de Salud
costó máximo **19,3 ms** en frío y **67,5 ms** tras captura (incluye espera);
los locks, máximo **2,5 ms**. Este ensayo corto no reemplaza aceptación
sostenida de cinco minutos ni prueba AWS. Se **descartó la variante 102** por
no cerrar el presupuesto, no alcanzar el criterio de mejora reproducible y
regresar Corte; su migración y consumidor nunca llegaron a GitHub. Los clones
se eliminaron.

Entre los checks dinámicos que aún se recalculan, el perfil SQL secuencial
anterior situó `OPERACION_SIN_BITACORA` en **3 077 ms frío / 320 ms caliente**,
`RESERVA_ORIGEN` en **196/94 ms** y el grupo de línea D20 en **117/24 ms**.
La variante LATERAL de la primera consulta ya se descartó por A/B/A HTTP; no
se acredita una optimización nueva restando tiempos secuenciales de un p95
mixto. El punto 7 y el objetivo de dos segundos permanecen abiertos.

### Cota de bitácora descartada y recorrido Firefox

Se midió una cota superior privada que omitía únicamente el conteo de
`OPERACION_SIN_BITACORA` cuando su resultado canónico era cero. El parche
experimental se revirtió y no se publicó. Tres clones anuales independientes
desde el mismo TEMPLATE, con API fresca, ocho CPU/3 GiB temporales y veinte
sesiones distintas, dieron estos p95 (ms):

| Ruta | Fría A1 / omisión / A2 | Tras captura, corrección y cancelación A1 / omisión / A2 |
| --- | ---: | ---: |
| Salud | 2 251 / 2 017 / 1 991 | 2 679 / 2 797 / 2 630 |
| Resumen | 3 798 / 3 626 / 3 321 | 1 392 / 1 406 / 1 092 |
| Creación del corte | 4 037 / 3 865 / 3 554 | 1 629 / 1 708 / 1 265 |

Las veinte respuestas fueron 2xx en cada ronda; la escritura sintética
confirmó 201/200/200 y la cancelación fue visible. El conteo canónico fue
cero antes y después de esas escrituras. Los controles ejecutaron el SQL
omitido una vez por ráfaga; tardó **313–315 ms** en frío y **114–251 ms** tras
escritura. El ensayo verificó 401 sin sesión, 403 de técnico y la redacción
de Inventarios para un lector autorizado. La conciliación de Inventarios
en frío conservó conteo y ejemplos entre los tres clones; tras escritura
se comparó su conteo. Los checks dinámicos no fueron objeto de una
comparación JSON completa entre procesos. La omisión no ahorró un segundo,
no consiguió Salud bajo dos segundos de forma reproducible y empeoró
la ronda tras escritura. Se descarta también un ledger transaccional de esa
única comprobación: agregaría escritura, guardias y recuperación sin beneficio
causal suficiente. Los tres clones se eliminaron y la cuota de PostgreSQL
volvió a dos CPU/3 GiB. El experimento breve no sustituye la aceptación
sostenida de veinte sesiones.

El recorrido de paginación en Firefox de Playwright 1.63.0 pasó **6/6**
pruebas, **0 fallidas y 0 omitidas**, en tres bases desechables independientes
desde `dev` tras PR #21. Órdenes pasó 1/1 con 53 filas y una pendiente de
400 días en la segunda página; Producción pasó 4/4 con dos o tres páginas,
totales, búsqueda, recarga, no conformidades y retrabajos; Consumo por UP
pasó 1/1 comparando códigos y orden completos, sin duplicados, y la
recuperación de un corte vencido. Se usó un hook temporal que sustituyó sólo
el import del navegador en esas tres suites, sin editar las pruebas ni el
producto. Cada arnés eliminó su base al terminar. Firefox confirma el flujo
UI de estas muestras pequeñas; CSV superior a 20 000 filas, volumen anual,
permisos y p95 concurrente tienen oráculos API/SQL separados. El punto 7 y
el objetivo de dos segundos siguen abiertos; AWS permanece al final.

### Reanudación tras bloqueo del Mac · 2026-10-12

El punto 5 sigue cerrado en `dev` por el PR #11. La rama aislada de
reanudación partió de `origin/dev` en `b45d5a6`; la copia de trabajo principal
tenía cambios ajenos y no se alteró. Se recuperó el verificador de aceptación
de cinco minutos y se ejecutó contra un clon desechable del año sintético,
PostgreSQL con cuota de 2 CPU/3 GiB y API Node 22. El ensayo incluyó veinte
identidades, primera ronda fría, tres rondas, lecturas cada 60 s, un ciclo de
escritura inmediato con intervalo de 360 s, diez rutas (incluidas las tres
páginas), y sondeos de base/Docker.

El informe local `/private/tmp/inovatech-p7-aceptacion-resume-20261012.json`
rechazó la aceptación, sin errores HTTP ni de medición. La captura, corrección
y cancelación respondieron 201/200/200 y fueron visibles. Las páginas tuvieron
p95 sostenido de 76–102 ms, pero los cortes y Salud excedieron presupuesto:

| Ruta | Primera p95 (ms) | Sostenida p95 (ms) | Límite (ms) |
| --- | ---: | ---: | ---: |
| Resumen | 2 395 | 1 432 | 2 000 |
| Corte de Producción | 1 771 | 2 408 | 2 000 |
| Corte de Órdenes | 1 050 | 1 790 | 600 |
| Salud | 3 083 | 3 166 | 2 000 |
| Corte de Consumo por UP | 1 020 | 2 412 | 1 000 |

RSS máximo de la API: 658 276 352 bytes frente a 512 MiB; heap usado al
terminar: 405 511 464 bytes. El pool tuvo p95 de espera de 1,39 ms y hasta 21
conexiones totales. No se atribuye el pico de memoria a un componente sin un
perfil de retención. La segunda oleada sostenida concentra las respuestas
largas, pero las muestras aún no tienen marca temporal por petición.

Un diagnóstico adicional observó 20 marcas frías y 20 `UPDATE` de
`business_events` del dispatcher cuando la cola sintética no se preparó. La
aceptación sí vació 1 062 eventos antes del arranque y registró cuatro marcas
durante el ciclo de escritura. La atribución intentada por `xmin` se descartó:
los comandos usan `SAVEPOINT`, de modo que el `xmin` de la fila puede ser un
subxid distinto al xid principal de `health_changes`. Sus informes privados
son exploratorios y no acreditan una causa para la oleada sostenida.

El punto 7 sigue abierto. Se requiere medir tiempo y memoria por fase de la
creación de cortes, corregir las rutas sobre presupuesto y repetir la
aceptación; después faltan la jornada de diez horas y AWS. La corrección del
manifiesto de recuperación rechaza `version_id` literal `null`, inválido para
un respaldo recuperable. Pasaron build, lint y 272/272 unitarias en una
ejecución aislada. La primera ejecución simultánea con build/lint registró
271/272 y no se usa como aprobación de la suite.

Una instrumentación opcional del hijo API, en otro clon anual con la cola
preparada, registró la primera ronda mixta sin datos de órdenes en el perfil.
Las 180 respuestas fueron correctas; el SLA volvió a fallar. Antes del primer
POST de corte, tras las lecturas de Resumen, RSS ya había subido a unos 393 MB
decimales desde 53 MB al iniciar el proceso. El máximo de la ronda fue
603 930 624 bytes. Por eso los bloques persistidos no explican por sí solos
todo el consumo. Los sesenta payloads serializados sumaron aproximadamente
16,2 MiB Producción, 22,5 MiB Órdenes y 28,0 MiB Consumo; son tamaños de
transferencia de este ensayo, no memoria retenida ni bytes en disco.

Desde la reserva de `operations` hasta el primer `INSERT read_queries`, los
p95 medidos fueron 1 050 ms Producción, 490 ms Órdenes y 1 014 ms Consumo.
Desde ese `INSERT` hasta `COMMIT`, los p95 fueron 266, 232 y 244 ms,
respectivamente. Son fases observadas dentro de peticiones concurrentes, sin
atribución exclusiva de CPU/memoria; el tiempo previo a la reserva y la red
también cuentan en HTTP. El perfil no mide aún bytes retenidos por las cachés
ni identifica el objeto causante del pico. Su informe está en
`/private/tmp/inovatech-p7-memoria-arranque-20261012.json`.

Un perfil de CPU separado, también sobre clon anual y con cola preparada,
encontró entre las funciones JS con más muestras propias a
`deriveProductionUnits` (208), el recorrido de congelación (142),
compactación asíncrona de bloques (129), `guardarConsulta` (103) y la serie
de eficiencia de flujo (77 en su archivo, además de 52 en `delPeriodo`).
Las muestras del profiler no son tiempos exclusivos exactos ni comparables
directamente con p95 HTTP; orientan experimentos de función pura. El perfil
está en `/private/tmp/inovatech-p7-cpu-arranque-20261012.json.cpuprofile`.

Se ensayó una candidata SQL de Consumo que calcula `materials_status` una vez
por trabajo, solo dentro de una transacción RR de lectura en un clon anual. Hubo
paridad exacta de las 9 064 filas y su orden, pero también 9 064 trabajos
distintos: no había repetición que amortizar. A/B/A cliente dio 628/155/158
ms; la primera cifra es fría y no se compara directamente con la candidata
caliente. `EXPLAIN ANALYZE` caliente registró 120 ms base y 142 ms candidata,
con sobrecarga de instrumentación. Se descarta; no se cambió la consulta del
producto. Informe: `/private/tmp/inovatech-p7-status-trabajo-20261012.json`.

La serie diaria de eficiencia de flujo se agrupó en una pasada por fecha sin
cambiar fórmula ni orden de las UP. La prueba de paridad con 26 000 unidades y
30 días pasó. En un benchmark puro de Node 22, mediana 7,14→1,55 ms y p95
13,24→2,06 ms en 80 mediciones alternadas; esta mejora local no demuestra
todavía un p95 HTTP ni el objetivo del punto 7.

El diagnóstico siguiente, sobre otro clon anual con la cola preparada, atribuyó
duraciones SQL por cliente y fase sin guardar consultas, parámetros ni filas.
Las 180 respuestas de la primera ronda fueron correctas; el SLA volvió a
fallar: p95 de 2 855 ms en Resumen, 1 263 ms en el corte de Órdenes, 3 456 ms
en Salud y 1 492 ms en Consumo. El máximo RSS fue 547 930 112 bytes (~523 MiB).
En los veinte cortes de Producción, la fase entre reserva y guardado llegó a
1 157 ms y acumuló hasta 840 ms de consultas por cliente en un corte; el
residual fuera de SQL llegó a 1 070 ms. Son intervalos concurrentes, por lo
que no se suman ni se atribuyen a CPU exclusiva. Solo uno de veinte cortes de
Órdenes ejecutó la fuente SQL completa, coherente con la reutilización de
fuente; los demás siguieron pagando proyección y persistencia. En Consumo,
dos cortes ejecutaron las fuentes completas. La clasificación de consultas
desconocidas queda como «otra»; no se infiere una causa específica de ellas.
Informes: `/private/tmp/inovatech-p7-sql-fases-20261012.json` y su
`*.api-memoria.json`.

La primera suite API del checkout reanudado aprobó 994/996. Las dos fallas
fueron de login OIDC porque el contenedor Keycloak del proyecto de ensayo
estaba detenido; tras generarlo y levantarlo, esas dos pruebas pasaron 2/2
en una base nueva del arnés. Repetida completa con el proveedor sano, la suite
API aprobó **996/996**, sin omitidas ni fallidas. El aislamiento de base de datos pasó
37/37, 4/4 y 31/31 en su clúster desechable, que se retiró al terminar.

Una microoptimización del empaquetado privado de Órdenes reemplazó búsquedas
repetidas en 23 nombres compartidos por un `Set`, conservando exactamente los
2 028 645 bytes de JSON del benchmark de 9 064 órdenes y cinco trabajos por
orden. En 30 pares alternados, la mediana bajó de 33,12 a 31,33 ms y el p95
de 49,94 a 43,91 ms. Es una ganancia local pequeña; no acredita 600 ms HTTP.

Se descartó bajar el nivel de compresión del bloque de Órdenes. Con 4 227
órdenes sintéticas y 85 bloques, 30 pares alternados de Node 22 dieron una
mediana de 26,33 ms y 1,74 MB con el nivel vigente; el nivel cero tardó
5,52 ms pero produjo 4,16 MB (2,38 veces), y Huffman tardó 15,09 ms pero
produjo 2,29 MB (+31 %). Todos se expandieron sin pérdida y pasaron 5/5
pruebas del codec. El posible ahorro de CPU es pequeño frente a los 382 ms
p95 de `guardar_items` observados en la ronda de Órdenes, y aumentar bytes
puede empeorar esa fase. No se cambió la compresión del producto.

La primera corrida del navegador aprobó 12/13. El caso restante sí navegó a
Producción, pero al recargar restauró `?modulo=produccion&pestana=capacidad`;
la prueba esperaba columnas del Tablero de Flujo sin seleccionar esa pestaña.
Una captura del navegador confirmó que Capacidad mostraba sus métricas y la
API respondía 200. El recorrido se corrigió para elegir explícitamente
Tablero de Flujo antes de buscar estaciones; no se aumentó el plazo ni se
cambió el producto. La suite completa corregida aprobó **13/13**. Sobre este
checkout también aprobaron build, lint y **277/277** unitarias. El build
conserva el aviso conocido de paquete web mayor a 500 kB.

Se ensayó aisladamente solapar las ramas independientes de Salud cuando el
lector dispone de dos conexiones con la misma instantánea. La candidata
conservó el JSON completo en una regresión DB y drenó las consultas antes de
liberar conexiones tras un error (4/4); las pruebas puras pasaron 2/2. Un
A/B/A con procesos frescos y tres clones desechables del mismo año de 26 036
órdenes, 20 identidades, cola preparada y PostgreSQL 2 CPU/3 GiB dio p95
frío de Salud A1/B/A2 de **8 108/6 061/5 718 ms** (12 respuestas 200 en cada
uno), y RSS API de **539 656 192/546 537 472/560 709 632 bytes**. La
candidata fue 343 ms más lenta que el segundo control y Resumen y el corte de
Producción también fueron más lentos que ambos controles. La caída de A1 a
A2 impide atribuir mejora al cambio; se descarta sin integrarlo. Informes:
`/private/tmp/inovatech-salud-aba-{a1,b,a2}-20261012.json`. Este ensayo
registró una variación fuerte del host; no reemplaza la aceptación de cinco
minutos sobre una misma revisión.

La aceptación repetida sobre `15cb15d` más la documentación posterior,
`/private/tmp/inovatech-p7-aceptacion-final-20261012.json`, volvió a usar un
clon anual desechable, 20 identidades, tres ráfagas, cinco minutos sostenidos y
captura, corrección y cancelación. Esas tres escrituras devolvieron 201/200/200
y fueron visibles; las 151 lecturas sostenidas devolvieron 200 o 201, sin error
HTTP ni error de medición. **No aprobó**. En la primera ráfaga los p95 de
Resumen, corte de Órdenes, Salud y corte de Consumo UP fueron **2 461/900/2 846/
1 140 ms** frente a presupuestos **2 000/600/2 000/1 000 ms**. En sostenida,
los cortes de Producción, Órdenes, Salud y Consumo UP dieron **2 641/2 136/
4 199/2 684 ms**, también por encima de sus presupuestos. El RSS máximo de la
API fue **615 514 112 bytes** frente a 512 MiB. Las dos ráfagas calientes sí
cumplieron sus presupuestos. El arnés eliminó la base al terminar; el código
de salida 1 refleja correctamente la puerta fallida.

La inspección de Resumen y Salud no encontró una reducción acotada con impacto
defendible: las fuentes equivalentes ya comparten productor, el Resumen frío
lee el año completo y calcula métricas necesarias, y el solapamiento de Salud
falló el A/B/A. Se documentó una opción de bloques durables compartidos de
Órdenes y Consumo en `ERP-CORTES-BLOQUES-COMPARTIDOS-EXPERIMENTO.md`.
Puede quitar copias repetidas, pero necesita coordinar los comandos antes de
fijar su instantánea y adaptar la cobertura de Salud; no se integró una
migración experimental sin evidencia de que cierre el primer p95 o el RSS.
Por estos resultados siguen abiertos los puntos 6 y 7; no se inicia la
jornada de diez horas ni se certifica capacidad en AWS sobre esta revisión.

### Retención de memoria del congelador de lecturas

En un perfil anual de la API sobre `b45d5a6`, el `WeakSet` global de
`congelarLectura` registraba todos los nodos de cada árbol JSON. Su tabla
interna ocupó **16 777 256 bytes** tras GC, con 1 162 729 slots. Dos textos
completos de Consumo por UP seguían retenidos en resultados de caché y
ocupaban **8 261 016 + 8 206 096 bytes**. La variante experimental
`6776bfb` marca sólo la raíz compartible después de congelar recursivamente
el árbol; las raíces especiales con `Date` o `Map` siguen sin compartirse.
En su snapshot anual, la tabla del `WeakSet` ocupó **1 048 616 bytes**.
Los snapshots tienen cargas de duración distinta; prueban el mecanismo y
los objetos retenidos, pero no una reducción causal exacta del RSS.

Un microbenchmark aislado en Node 22.23.3, con 100 000 filas sintéticas y
aproximadamente un millón de objetos, alternó base/candidato/base/candidato:
el heap adicional tras GC fue **33 566 984 bytes** en ambas bases y
**9 240 bytes** en ambos candidatos; el pico RSS fue aproximadamente
**261/186/261/186 MB** y congelar tardó **197/119/194/122 ms**.
Pasaron cuatro pruebas puras de identidad, subárbol compartido, mutación,
objeto especial y ciclo, build, lint, **266/266** pruebas sin base tras build
y **11/11** pruebas de caché en el arnés aislado. El primer `npm test` se
ejecutó antes del build y falló sólo por `dist/apps/web/assets` ausente;
se repitió tras cumplir ese prerrequisito. No se versionaron las sondas.

Dos A/B/A HTTP cortos usaron clones anuales frescos del mismo origen,
20 identidades, una ronda fría, 60 s sostenidos con pausa de 10 s y un ciclo
sintético de captura/corrección/cancelación. En el primero sólo cambió
`salud-cache.js` según el manifiesto SHA-256, pero B activó `--expose-gc`
para un snapshot **después** de fijar el pico RSS; esta diferencia de flag
limita la atribución de latencia. En el segundo se usó el mismo código
instrumentado con modo `todos/raíz/todos`, `--expose-gc` en las tres y sin
snapshot. Las cifras son A1/B/A2:

| Ensayo | RSS máximo (MiB) | Corte Producción frío / sostenido p95 (ms) | Corte Consumo frío / sostenido p95 (ms) |
| --- | ---: | ---: | ---: |
| Código base/raíz/base | 542,1 / 500,5 / 620,7 | 1 791/2 105/1 557 · 2 211/2 766/2 417 | 1 201/1 449/1 190 · 2 523/3 747/2 728 |
| Modo todos/raíz/todos | 536,6 / 523,0 / 556,8 | 1 921/1 401/1 697 · 2 684/2 437/2 668 | 893/1 049/1 037 · 3 027/2 838/2 601 |

En el segundo A/B/A, las **59 727** llamadas por corrida recorrieron
**1 139 311/1 828 619/1 139 269** nodos y tardaron en conjunto
**684/573/735 ms** en `congelarLectura`. Marcar sólo raíces repite el
recorrido de algunos subárboles, pero en esta carga cuesta menos que
insertar cada nodo en el `WeakSet`. En las seis corridas hubo cero errores
HTTP, exactamente un ciclo 201/200/200 visible, tres guardas de proyección
válidas y ningún marcador de orden nueva pendiente. Los clones se eliminaron.
La variante reduce memoria, pero **no garantiza RSS bajo 512 MiB** en el
segundo ensayo ni cierra los p95 de Producción y Consumo. Estos 60 s tampoco
sustituyen la aceptación de cinco minutos ni la jornada de diez horas.

### Texto diferido de Consumo por UP: ensayo descartado

Se probó en una rama aislada construir el JSON completo de la ruta heredada
`GET /api/v1/inventario/consumo-up` sólo cuando alguien lo pide, usando los
bloques ya comprimidos del corte paginado. El objetivo era evitar los dos
textos de aproximadamente **8,30 y 8,25 MB** retenidos en el caché de cortes.
En un clon anual por variante, los GET de administrador y técnico conservaron
**exactamente los mismos bytes y SHA-256**: 8 301 817 bytes
(`155e792741e803c946207387c8781692c4dcb42986a98127ba90218cc13f1b7e`)
y 8 246 894 bytes
(`173df91015c4d0883cafaf9860a7b69864b1acfd42adfb09a63dab78de9d00bd`).
El primer GET tardó **45,2/82,8 ms** en el control/candidato para administrador
y **50,3/69,7 ms** para técnico; la segunda lectura con memoización tardó
**38,5/36,1 ms** y **32,3/50,1 ms**, respectivamente. El ensayo focal tuvo
cero errores HTTP, aunque falló el gate global por p95 de otras rutas.

El A/B/A siguiente utilizó tres clones anuales independientes, API fresca,
veinte sesiones, 60 segundos de carga sostenida y una escritura sintética por
réplica. Las fuentes tuvieron SHA-256 iguales; sólo cambió el modo diagnóstico
`always/lazy/always`. No se mezcló la variante experimental de WeakSet.

| Métrica | Control A1 | Texto diferido B | Control A2 |
| --- | ---: | ---: | ---: |
| RSS máximo API (MiB) | 543,23 | **570,70** | 544,98 |
| p95 Consumo, primer corte (ms) | 1 540 | 1 282 | 1 257 |
| p95 Consumo, sostenido (ms) | 3 640 | 2 663 | 3 094 |
| p95 Producción, sostenido (ms) | 2 286 | 1 522 | 1 923 |

Hubo cero errores HTTP; las tres escrituras dieron 201/200/200, fueron
visibles y dejaron cero marcadores sin consumir. Cada clon se eliminó al
terminar. Aunque el p95 de Consumo bajó en B, quedó por encima de su límite
de un segundo y el RSS aumentó unos 26 MiB respecto a ambos controles,
superando el máximo de 512 MiB en las tres rondas. El experimento **no acredita
una reducción de memoria del proceso** ni cierra el punto 7. El código
candidato permanece separado y no se integra.

### Aceptación de cinco minutos de la marca por raíz

Se repitió la aceptación anual con veinte identidades, tres ráfagas (primera
fría), 300 segundos sostenidos y un ciclo de captura/corrección/cancelación en
dos clones desechables del mismo origen. El candidato `1bf061d` incluye el
cambio de `congelarLectura`; el control en el worktree de
`experiment/p7-consumo-fuente-compartida` conserva el congelador anterior.
Ambos completaron 151 lecturas sostenidas, escrituras 201/200/200 visibles,
cero errores de medición y cero marcadores de orden sin consumir. Informes
locales: `/private/tmp/inovatech-p7-aceptacion-{memoria,control}-20261012.json`.

| Medida | Raíz | Control anterior |
| --- | ---: | ---: |
| RSS máximo API | 834 387 968 B | 882 638 848 B |
| Heap usado final | 301 033 272 B | 402 784 256 B |
| p95 sostenido Producción corte | 2 490 ms | 2 793 ms |
| p95 sostenido Órdenes corte | 1 985 ms | 2 393 ms |
| p95 sostenido Salud | 3 600 ms | 4 560 ms |
| p95 sostenido Consumo corte | 2 644 ms | 3 495 ms |

El A/B/A corto anterior también redujo memoria retenida y tiempo de congelación
con la variante por raíz. Las corridas largas fueron secuenciales y el host
varía, por lo que la diferencia de p95 y RSS no es una garantía causal exacta.
El control reciente también subió respecto a la aceptación anterior de
615 514 112 B, lo que muestra esa variación. El mecanismo de la tabla
`WeakSet` y el heap final respaldan conservar el cambio, pero **ambas
aceptaciones fallaron**: primera lectura de Resumen, Órdenes, Salud y Consumo,
las cuatro rutas sostenidas anteriores y RSS sobre 512 MiB. La raíz tampoco
cierra los puntos 6 y 7 ni autoriza la jornada de diez horas.

Verificación de la revisión integrada con Node 22.23.3: build y lint
aprobaron; pruebas unitarias **281/281**; suite API en el arnés aislado
**996/996**, sin fallidas ni omitidas; aislamiento de base aprobado en su
clúster desechable; navegador Chromium **6/6** (Producción 4, Órdenes 1,
Consumo 1), en tres bases independientes. Las bases y el clúster temporales
se eliminaron. La ejecución inicial de `test:api` sin `ERP_COMPOSE_PROJECT`
no encontró el contenedor predeterminado apagado y no creó base; la repetición
contra el proyecto aislado activo aprobó.

### Validación en Railway del clon anual sintético

La instalación de pruebas dispone de una API y una base PostgreSQL exclusivas
para rendimiento, separadas de la instalación funcional. El procedimiento,
guardas de identidad y resultados están en [ERP-RAILWAY-PRUEBAS.md](ERP-RAILWAY-PRUEBAS.md)
y [RAILWAY.md](../dev/erp/volumen/RAILWAY.md). La restauración invalidó las tres
proyecciones persistidas de Salud porque sus huellas dependen del catálogo del
clúster; se reconstruyeron mediante las funciones existentes antes de repetir
la aceptación. El arnés exige ahora que estén válidas antes de medir.

La aceptación remota de cinco minutos con veinte identidades, proyecciones
válidas y una escritura sintética visible produjo cero errores HTTP, pero
incumplió Resumen **3 513 ms** (límite 2 000), corte de Producción **5 900 ms**
(2 000), Órdenes **3 781 ms** (600), Salud **6 064 ms** (2 000) y Consumo
**6 345 ms** (1 000). El RSS máximo fue **701 591 552 B**, por encima de
**536 870 912 B**. Diferencias, Rentabilidad y las páginas cumplieron.
La corrida comenzó con el proceso ya caliente; el pico de RSS no constituye
una comparación A/B desde frío. Los puntos 6 y 7 y la jornada de diez horas
siguen abiertos.

Las trazas focalizadas atribuyeron **714 ms** de ida y vuelta al SQL de las
**9 064** UP elegibles de Producción, **936 ms** a la lectura completa de esas
unidades, **428 ms** al historial y **398 ms** al modelo. En la auditoría de
Inventario, los dos conteos de cargos relevantes tardaron **581** y **257 ms**
en el cliente; la latencia de esa medición incluye servidor, red y
decodificación. Estas sondas no suman directamente al p95 HTTP ni prueban una
causa única del RSS. La siguiente intervención requiere paridad exacta y una
reducción demostrada del trabajo global de los productores; ninguna mejora
local acredita por sí sola el presupuesto completo.

El ensayo de compartir dos conteos de cargos de Salud conservó paridad en el
clon anual local, pero su A/B/A de una sola instantánea dio **468/322/342 ms**
para control/candidato/control: la ventaja frente al segundo control fue de
unos **20 ms**. Se retiró del candidato sin desplegarlo. Un codec de filas RAW
de Producción redujo bytes en una semilla de 30 filas, pero tampoco evita la
consulta y el modelo globales; se retiró. La arquitectura aún por validar es
una proyección transaccional de hechos por UP u orden, versionada para cortes
de cinco minutos, con cobertura certificada y regreso al lector canónico al
faltar una fuente. Antes de una migración se necesita demostrar, en una copia
anual, huella de disco/WAL, paridad bajo escrituras y que su lectura deja de
recorrer el conjunto completo. La base remota no estuvo disponible para esas
mediciones finales: el túnel cerró el handshake y luego falló el DNS local.

El análisis sin nueva carga de un heap snapshot local existente encontró cuatro
entradas de la caché de Producción. Su grafo alcanza **118,4 MB** de un heap de
**282,3 MB**, pero al retirar esas cuatro referencias solo **10,4 MB** quedan
inalcanzables en ese snapshot. Es una aproximación de retención, no una medida
de RSS ni del proceso Railway. Reducir el LRU de cuatro a una entrada podría
elevar el p95 por más recálculos y no tiene evidencia suficiente para cerrar
la brecha de memoria; se descarta ese cambio por ahora.

La marca de Unidades de la migración 101 tampoco certifica una proyección de
Órdenes: omite terminaciones, rutas de catálogo, cargos, aplicaciones de pago,
créditos y decisiones de cobranza; además descarta cambios de órdenes sin UP,
que el tablero sí incluye. `health_changes` cubre más tablas, pero solo marca
laboratorio y XID, sin orden afectada ni generación publicada. Para Órdenes
harán falta marcas propias y una generación transaccional serializada; usar el
máximo XID como orden de commit sería incorrecto.

En Producción, un experimento de solo lectura sobre el clon anual local
comparó `UNIDADES_SQL` puntual con la lectura por conjunto en la misma
instantánea. La fuente por conjunto devolvió **9 061 UP en 537 ms**; nueve UP
estratificadas entre flujo, listas y entregadas tuvieron paridad JSON exacta
con consultas puntuales de **14,6–31,9 ms**. Los **887 trabajos pendientes sin UP**
siguen en una consulta separada. Nueve filas no prueban la paridad de todas,
ni una proyección persistida: todavía hay que certificar las definiciones de
vistas y funciones, la cobertura de cambios y el costo de escritura. Persistir
RAW tampoco elimina por sí solo construir el modelo y resumen globales. Por
estas razones no se creó la migración 102.

Una comparación posterior exhaustiva en la misma clase de clon y una única
transacción `REPEATABLE READ READ ONLY` confirmó **9 061/9 061** UP con valores,
tipos y JSON anidado iguales: 3 133 en flujo, 974 listas y 4 954 entregadas.
Las consultas puntuales secuenciales dieron p95 **19,23 ms**, pero sumaron
**143,7 s**: un backfill o cambio global debe procesarse por conjunto. La
serialización byte a byte aún difiere porque `flow_measure` ocupa otra posición
entre las claves JSON del SQL puntual; cualquier proyección debe preservar el
orden de columnas del contrato. Este resultado avala la fuente de filas, no
prueba refresco transaccional, p95 HTTP ni RSS.

Un prototipo desechable de invalidación transaccional, ejecutado mediante el
arnés en una base recién creada, aprobó **2/2** pruebas. El disparador diferido
marcó la proyección como no certificada tras captura, corrección y cancelación
reales; una lectura `REPEATABLE READ` abierta antes del commit conservó su
instantánea y una lectura nueva observó la invalidación. También se comprobaron
`SAVEPOINT`/rollback, marca global y dos transacciones que confirmaron en orden
inverso a sus XID. La función `unit_change_valid()` de la migración 101 pasó
de verdadero a falso al añadir el disparador: falla cerrada, pero una eventual
migración 102 tendría que actualizar y recertificar su huella. El prototipo
solo invalida; **no refresca ni publica filas, no lo usa el lector y no se
desplegó**. Su prueba está en
[`proyeccion-transaccional-prototipo.mjs`](../dev/erp/volumen/proyeccion-transaccional-prototipo.mjs).

En una lectura local del clon anual, las 9 061 filas RAW ocupan **14 010 363 B**
de JSON compacto (13,36 MiB; promedio 1 546 B por fila). No equivale al
tamaño físico de JSONB, índices o WAL. La base Railway de rendimiento tenía
aproximadamente 600 MB libres en su volumen de 5 GB en la última inspección;
la huella real de almacenamiento y escritura debe medirse en un clon
desechable antes de llevar allí una proyección completa.

El 13 de octubre se ensayó en un clon anual aislado solapar la auditoría
exacta de Inventarios con las otras fases de Salud usando la segunda conexión
en la misma instantánea. La prueba funcional dirigida aprobó **4/4** en una
base desechable. El A/B/A de seis evaluaciones completas dio para control
**1 429 / 1 148 / 1 070 ms** y candidato **1 387 / 2 001 / 1 343 ms**:
no mostró una mejora reproducible. Los conteos coincidieron, pero las listas
de cinco ejemplos cambiaron incluso entre controles porque la consulta actual
usa `LIMIT 5` sin orden explícito. Se retiraron el flag, código y prueba del
candidato; no hubo despliegue. Las mediciones del clon son una sonda, no un
p95 HTTP concurrente ni una prueba de paridad byte a byte.
