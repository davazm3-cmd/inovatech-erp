# Punto 6 · decisión de capacidad y plan de cierre

> **Sin tope de memoria ni de CPU (David, 2026-11-18).** Se elimina cualquier tope de memoria o de CPU para la API, PostgreSQL, Keycloak y el portal. La prioridad es el rendimiento de la aplicación: usa la RAM y la CPU que necesite. Ninguna prueba, puerta, plan ni revisión reprueba o pide optimizar por memoria o CPU; se miden e informan solo para dimensionar el servidor. Las metas que deciden son los tiempos de respuesta que nota el usuario. Sustituye D-A3 (512 MiB y luego 1,25 GiB) y los 2 vCPU usados como meta en P6/P7; esas cifras de los informes son históricas. No son topes de este tipo el máximo de 70 MiB por archivo (R-145), los límites por IP (H-32) ni la cuota del Docker del Mac, que solo protege el equipo compartido: un resultado medido con esa cuota no define un límite del producto. Las metas o umbrales de memoria y CPU de este documento quedan sin efecto; las cifras son históricas.

Estado: **medido y no aprobado**. Este plan integra revisión independiente de
arquitectura, rendimiento y riesgo el 2026-10-13. No cambia los SLA ni autoriza
una migración o un despliegue.

## Decisión

El [plan original](ERP-ESCALA-IMPLEMENTACION.md) define P6 como veinte
identidades y sesiones, ráfagas y carga sostenida con escritura, midiendo p95,
espera del pool, CPU, memoria, conexiones, bloqueos y transferencia. P7 es el
precálculo versionado *si P6 no alcanza*. Por tanto, la medición de P6 ya
activó P7; no se puede declarar P6 aprobado antes de corregir y repetir la
capacidad. Se puede cerrar la **decisión diagnóstica** de P6 como «falló; entrar
a P7», manteniendo abierta su **aceptación** hasta que pase la puerta completa.

La [aceptación Railway](ERP-RAILWAY-PRUEBAS.md) con veinte identidades,
proyecciones de Salud válidas, una captura/corrección/cancelación visible y
cero errores HTTP dio estos p95:

| Recurso | Medido | SLA |
| --- | ---: | ---: |
| Resumen de Producción | 3 513 ms | 2 000 ms |
| Crear corte de Producción | 5 900 ms | 2 000 ms |
| Crear corte de Órdenes | 3 781 ms | 600 ms |
| Salud | 6 064 ms | 2 000 ms |
| Crear corte de Consumo | 6 345 ms | 1 000 ms |

Diferencias, Rentabilidad y páginas cumplieron. El RSS llegó a 701 591 552 B
frente a 536 870 912 B. Este pico comenzó con el proceso caliente y no es un
A/B de memoria. P6 y P7 siguen sin aceptación; la cifra de RSS se informa por
separado, pero la puerta integrada no será verde mientras exceda el límite.

## Secuencia de trabajo

1. **Congelar contrato y línea base.** Registrar SHA y artefacto, clon anual
   sintético marcado, salud de proyecciones, recursos de API/PostgreSQL, estado
   de cola, espacio libre, datos y reloj. Mantener intactos los límites
   publicados. Una medición solo se compara con otra que tenga las mismas
   cuotas y condiciones de inicio.
2. **Atribuir el costo por ruta.** Medir primera lectura, lectura tras
   captura/corrección/cancelación y estado caliente. Para cada productor,
   registrar tiempo de SQL y filas/bytes, cálculo, filtros/orden, serialización,
   persistencia del corte, espera del pool, CPU, WAL y RSS temporal. Usar
   `EXPLAIN (ANALYZE, BUFFERS)` en clones aislados. No sumar tiempos de
   fases concurrentes como si fueran latencia HTTP exclusiva.
3. **Fijar presupuesto interno con margen.** Como criterio de diseño previo a
   la aceptación, aspirar a ≤1 600 ms para Resumen/Producción/Salud, ≤480 ms
   para Órdenes y ≤800 ms para Consumo. Son metas internas de ingeniería (20 %
   de margen), **no nuevos SLA**. Una reducción de una consulta aislada no
   cuenta si el p95 HTTP del flujo sigue fuera de SLA.
4. **Un vertical estructural cada vez.** Producción puede probar hechos
   transaccionales por UP, pero debe demostrar resumen exacto y selección,
   orden y página sin reconstruir todas las UP por solicitud. Antes de la
   migración, mapear cada campo/filtro/orden/ventana a sus hechos, medir
   almacenamiento JSONB/índices/WAL en clon y costo de escritura. La paridad
   9 061/9 061 de la fuente puntual y el prototipo 2/2 de invalidación solo
   acreditan esas piezas: todavía falta refresco/publicación. Si el camino
   normal recorre el año o el costo de escritura es inaceptable, descartar
   esta forma y ensayar agregados y paginación SQL con el mismo contrato.
5. **Tratar las otras rutas por su propia causa.** Órdenes y Consumo tienen
   productores SQL sobre conjuntos completos; sus dependencias y marcas no
   equivalen a `unit_changes` de Producción. Salud conserva detección exacta
   de inconsistencia en el siguiente GET; perfilar Inventario sin introducir
   frescura diferida. Ninguna proyección de Producción puede acreditar estas
   tres rutas ni el RSS.

   La revisión posterior de Salud encontró Inventarios a 1 365 ms en frío y
   802 ms tras escritura en un perfil local aislado, frente al p95 HTTP de
   6 064 ms en Railway bajo mezcla. Primero se debe repetir tras reducir la
   contención de los productores, separando espera y tiempo de consulta. Si
   sigue fuera de 2 000 ms sin contención, el siguiente vertical es un índice
   transaccional de discrepancias por clave para las comprobaciones
   dominantes, con respaldo canónico inmediato cuando falte cobertura; una
   actualización periódica violaría el contrato del siguiente GET.
6. **Comparar A/B/A.** Usar clones idénticos y orden alternado, mismo estado
   de caché y cuotas, primer corte y ventanas antes/después de varios commits.
   Verificar respuesta completa contra lector canónico: resumen, filas,
   orden, filtros, todas las páginas, permisos, importes, instantánea RR,
   reversión, reinicio y pérdida de cobertura. Rechazar candidatos con
   diferencias, respaldo frecuente, trabajo anual en el camino normal,
   regresión material de escritura o WAL/espacio incompatible.
7. **Aceptar capacidad.** Conservar la puerta de cinco minutos como estrés
   de oleadas. Añadir cadencia fija con inicios anclados; veinte usuarios
   a una consulta/minuto generan unas cien solicitudes *totales* en cinco
   minutos, insuficientes para un p95 estable por ruta. Con los permisos del
   arnés, solo ocho actores alcanzan Finanzas y cada uno recorre siete rutas;
   alcanzar cien muestras de esa ruta exige cerca de 90 minutos. Reservar
   100–120 minutos para la cadencia intermedia y ventanas dirigidas tras
   escritura. Informar n y
   distribución por ruta; no combinar los p95 de ambas cargas. Ejecutar la
   jornada de diez horas solo tras puerta corta verde en el mismo SHA.

El verificador local ya ofrece `--cadencia-fija` para la medición intermedia:
requiere modo mixto, entre 6 000 y 7 200 segundos, 60 segundos entre inicios de
lectura, 360 segundos entre inicios de escritura y `--escrituras`. Registra
hora programada, inicio y fin por actor, atrasos y turnos omitidos; exige
al menos 100 muestras por ruta, ninguna omisión y una escritura confirmada.
La prueba sigue pasando por `entorno-prueba.mjs` y una copia sintética.
Los 6 000 segundos son un mínimo de duración, no una garantía de cobertura:
los permisos y el reparto de rutas determinan el número final por ruta.
La cadencia guarda un checkpoint atómico cada minuto con muestras, turnos,
resultados de escrituras y recursos; el archivo final marca `final: true`.
La puerta comprueba RSS ≤512 MiB y sondeos válidos de PostgreSQL y Docker en
cada minuto, además de cero errores de medición.
No se ha ejecutado esa medición mientras la puerta de cinco minutos siga roja.

## Puertas de avance

- **De diagnóstico a implementación:** causa dominante por ruta y presupuesto
  de fase, paridad definida, huella de disco/WAL y reversión viable.
- **De prototipo a candidato:** cero diferencias funcionales o de autorización,
  frescura y RR demostradas, sin recorrido anual en solicitudes normales,
  escritura y almacenamiento dentro del presupuesto medido.
- **De candidato a P6 aprobado:** cero errores, veinte sesiones distintas,
  escritura visible, todas las rutas dentro de sus SLA en primeras lecturas y
  sostenidas, recursos completos y RSS ≤512 MiB en la puerta integrada.
- **De P6 corto a jornada:** repetir la puerta en Railway sobre el mismo
  artefacto y recursos, después cadencia fija y finalmente las diez horas.

No existe hoy evidencia para prometer que una sola intervención cierre las
cinco rutas. La migración 102 y un nuevo despliegue de candidato quedan
condicionados a demostrar primero el vertical en un clon desechable; no se
reducen umbrales ni se ocultan fallos para obtener un resultado verde.

## Evidencia vertical posterior, todavía experimental

Una sonda de Producción en clon anual reprodujo exactamente el JSON público
completo de `resumenTablero` antes y después de un avance real de Escaneo a
Recepción. Releyó 9 949 hechos angostos y siete estaciones: 270,8 ms para el
resumen proyectado frente a 1 098,8 ms del oráculo global en la instantánea
posterior. La actualización puntual experimental tomó 1,21 ms y 1 456 B de
WAL; tabla e índices ocuparon 11,58 MB. El clon se eliminó. El backfill
inicial todavía usa el lector canónico; el avance probado no cambia NC ni BI,
el refresco no estuvo dentro de la transacción de negocio y el `UPDATE` de
hechos no conserva versiones para páginas de cortes anteriores. Por ello esta
paridad **no habilita** el fast path ni acredita el SLA HTTP o RSS.
La lectura de esos 9 949 hechos en cada resumen aún escala con el conjunto
elegible y crea objetos en Node; el siguiente experimento debe devolver
agregados acotados. Un corte SQL con referencias inmutables conservó la página
de la versión anterior y produjo el orden inicial exacto de 4 995 filas,
pero el orden posterior a un avance divergió: `waitingHours` envejece con el
reloj aun sin nueva escritura. El lector puntual existente usa un contexto
reducido y tampoco reproduce por sí solo el JSON de una página del tablero.
El corte necesita reloj fijo, claves temporales equivalentes y derivación de
la página con su contexto/versiones; esa paridad aún no está demostrada.

Una sonda siguiente recompuso **todo** el JSON público de
`resumenTablero` desde agregados SQL y contexto, sin traer las 9 949 unidades
a Node ni invocar `model.units`, con paridad exacta antes y después del mismo
avance. Contexto y SQL tardaron 79,9/83,9 ms; el oráculo canónico posterior,
836,5 ms en la misma instantánea. SQL todavía recorre los hechos elegibles de
la ventana y el backfill inicial vino del lector canónico. No están probados
20 lectores concurrentes, RSS, actualización dentro del commit ni una página
completa; por tanto sigue siendo prueba de viabilidad, no candidato.
Veinte resúmenes experimentales simultáneos dieron p95 local de 1 615 ms
(otra corrida 1 382 ms) y RSS de Node de 255,5 MB. `EXPLAIN` atribuyó los
temporales a dos ordenamientos externos de unas cinco mil filas, estaciones
y eficiencia diaria; las veinte llamadas produjeron unos 183,7 MB de temp.
El proceso y el escenario no equivalen al HTTP mixto de Railway, y queda
por comprobar índice/plan y memoria con el corte paginado.
Una sonda posterior eliminó el derrame de eficiencia diaria mediante
agregación hash y ordenó sus ≤30 días al componer el JSON: paridad exacta y
unos 13,9 MB de temporales en 20 lecturas, frente a ~93–102 MB en controles
ordenados. El p95 varió entre controles y no se atribuye al cambio.

El overlay temporal de páginas ya reprodujo orden y JSON profundo de 4 995
filas antes y después del avance, y conservó la página v1 tras publicar v2.
Las referencias SQL tomaron 35,8/41,0 ms; dos cortes ocuparon 1,57 MB y
v2 más corte generaron ~1,40 MB de WAL. V2 tomó su fila nueva del oráculo
canónico después del commit y sólo probó filtros predeterminados; falta
fuente puntual y publicación atómica, permisos, TTL, relojes límite y vistas
especiales.
Una repetición reemplazó la fila v2 prestada del oráculo por la lectura
puntual tras el avance: 4 995/4 995 filas y todas las páginas siguieron
idénticas, con la página v1 estable. La lectura puntual tomó 60,7 ms y los
cortes SQL 39,6/42,4 ms. El contexto global y el reloj todavía se fijaron
desde el oráculo de la sonda; captura, corrección y cancelación quedan por
probar antes de publicar dentro del commit.
Las sondas y límites completos están en
[`ERP-P6-PRODUCCION-VERTICAL`](ERP-P6-PRODUCCION-VERTICAL.md).

La validación posterior amplió la paridad del vertical sin habilitarlo en el
producto. Dos pendientes obtenidos por SQL puntual, su incorporación a dos
UP y su cancelación conservaron orden y JSON profundo de todos los cortes,
incluidos los cortes antiguos. El resumen público compuesto desde agregados
SQL también igualó al canónico después de cada etapa. Dieciséis filtros y
vistas adicionales pasaron en todas sus páginas, con cortes SQL de 19–55 ms.
Siguen fuera del camino rápido `q`, inspección y `entregadas=true`; faltan
autorización/TTL, publicación en el mismo commit, certificación completa,
poda estable de versiones y HTTP mixto. Los ensayos publicaron después del
commit y construyeron la base inicial desde el oráculo; no acreditan todavía
frescura de la ruta real ni el SLA.

El helper común de página versionada valida actor, laboratorio, recurso,
vigencia, hash de autorización y cursor antes de resolver filas; 12 pruebas
aisladas de helper y consultas legacy pasaron. Un hook acotado del runner
invoca refrescadores después de confirmar el comando y antes de COMMIT;
las pruebas puras cubrieron confirmación, replay, rechazo, rollback y reintento.
La primera variante experimental de 102 (referencias y pins por fila) pasó
base nueva → migraciones 001–102 → semillas, instalación sin semillas y 16
pruebas focales. Esa variante fue descartada por costo y sustituida en el
candidato local por un vector `bigint[]` por corte. La nueva 102 pasó 18/18
pruebas focales en base nueva sembrada y la instalación sin semillas en otro
clon. Ambas verificaciones se repitieron tras integrarla al candidato con
resultado verde; los cuatro clones fueron eliminados.
Ninguna variante acredita publicación transaccional de hechos ni paridad HTTP.
La revisión de integración encontró que las tablas internas de 102 anulaban
la caché de Salud al no llevar sus triggers de negocio. Se excluyeron de la
huella global y una prueba aislada en base migrada y sembrada confirmó que
dos lecturas iguales reutilizan el cálculo; la base se eliminó. Las futuras
tablas internas de 103/104 deberán mantener esta exclusión y su prueba.
El escritor vectorial comprueba cardinalidad, unicidad y existencia de
versiones antes del commit; el lector exige posiciones contiguas y una página
completa. El GC toma un fence transaccional y conserva versiones de cortes
vigentes. La prueba de una RR anterior al GC rechaza con `40001` y exige
reintentar el corte desde `BEGIN`.
Con ~9 949 filas por corte, 20 actores y cadencia de un minuto,
cinco minutos implicarían cerca de un millón de referencias y otro millón de
pins de Producción si cada actor guarda su propio resultado. Hay que medir
bytes, índices, WAL y latencia, o compartir resultados inmutables por corte
equivalente; el volumen Railway no admite asumir que este diseño escala.
La medición aislada de 20 productores concurrentes × tres cortes × 9 949
versiones confirmó el límite: 596 940 refs y 596 940 pins añadieron 224 MB a
la base y 435 MB de WAL; insertar un corte tomó 2 383 ms p50 y 3 797 ms p95,
sin HTTP, autorización ni construcción del resumen. Por tanto el esquema
refs+pins por actor es **NO GO** para activar Producción. La nueva 102
vectorial sigue experimental y no certifica P6. Debe medir costo de escritura,
carreras RR, permisos y paridad de HTTP antes de activar el camino rápido.
La primera comparación aislada del vector (`bigint[]`) con el mismo volumen
dio p95 SQL de guardado de 183,2 ms, GET50 de 5,29 ms, 2,19 MB de WAL y
2,34 MB de aumento de base. El POST mantuvo `state FOR SHARE` hasta confirmar
y bloqueó un GC que quería actualizar ese estado; una versión siguió viva
durante el corte y pudo borrarse al vencer. Esta sonda todavía usó un solo
actor, SQL directo y GC por búsqueda en arrays, no la futura regla por
generación; no acredita HTTP, seguridad ni carrera RR antigua. El pivote está
justificado como experimento, no como fast path aprobado.
El compositor SQL de resumen y un publicador puntual para `iniciarUnidad`
pasaron 2/2 pruebas HTTP en clon sembrado: inicio real publicó una versión en
el mismo commit, una RR antigua conservó su resumen y una nueva igualó al
canónico. Un fallo sintético del INSERT de proyección confirmó el negocio con
HTTP 200, revirtió la versión parcial e invalidó el certificado en el mismo
commit. Los módulos quedaron integrados en el candidato con registro
explícito apagado por defecto; el GET/POST público aún usa el lector canónico.
Un backfill independiente ya dio paridad profunda por clave de 9 948 filas
públicas low-auth y sus hechos en clon anual. Tardó 2 105 ms; es costo de
recuperación, no del GET normal. El certificado tomó 4,37 ms en baseline y
entre 6,43 y 8,33 ms con 10 000 marcas cubiertas, sin lecturas de disco en
el EXPLAIN observado. En esa sonda faltaban concurrencia y orden estable de
pendientes empatados; también faltan otros cambios, filtros/cortes y carga
mixta.
El orden de pendientes con `submitted_at` idéntico se hizo determinista con
`o.id,w.position,w.id`; `unit_number` ya es único por laboratorio desde la
migración 022. La batería conjunta del candidato pasó 20/20 en base nueva
sembrada, incluyendo resumen, inicio real, certificado, vector, páginas y
Salud; la instalación sin semillas pasó en otro clon. Ambos clones se
eliminaron. `npm run build`, `npm run lint` y `npm test` (298/298) también
pasaron en el candidato. El POST público sigue canónico y el publicador es
opt-in; esto todavía no acredita capacidad P6 ni paridad de todas las vistas
en carga.
La iteración siguiente agregó bootstrap desde fuente pública independiente,
retención de versiones retiradas y refresco puntual de `avanzarUnidad` además
de `iniciarUnidad`. En la batería integrada 102 pasaron 21/21 pruebas: dos
backfills consecutivos, resumen exacto tras ambos comandos, RR antigua y
respaldo al fallar el publicador. El clon se eliminó. El código de corte y
página vectorial está preparado pero todavía no tiene paridad HTTP ni ruta
habilitada; sus resultados de rendimiento siguen sin medirse.
La auditoría de cobertura encontró una brecha previa al gate: `leerEstructura`
usa `settings_current`/`settings_versions` para SLA, capacidad y otros
parámetros, pero las 36 fuentes de marcas de 101 no incluyen esas tablas.
Un cambio de configuración podría dejar certificado el resumen anterior.
Hay que marcarlo o invalidar transaccionalmente la generación y probar el
siguiente GET, además de cerrar el mapa de todas las fuentes dependientes.
La 102 experimental añadió marcas globales para configuración y dos fuentes
de ruta. Su primera batería nueva pasó 7/8 en clon: el corte vectorial
predeterminado igualó resumen, orden y todas las páginas/payload; HTTP opt-in
probó actor, cambio de permiso y respaldo tras cambiar capacidad. Falló el
fixture que intentó un `UPDATE` prohibido de `route_versions.notes`; en ese
momento faltaban transición válida e instalación sin semillas.
El fixture de ruta se cambió a una inserción `borrador` válida y la batería
experimental pasó 8/8; eliminó el clon. La instalación sin semillas de esta
variante quedó **no ejecutada en el worktree experimental**: Docker denegó el
intento en sandbox y la escalación posterior fue abortada sin crear base. El
publicador de Inicio y Avance permanece inhabilitado para certificar hasta
corregir su fuente puntual.
La revisión independiente del publicador puntual detectó dos diferencias
semánticas aún abiertas: `unidadesBajoDemanda` no carga NC, de modo que una UP
con NC histórica perdería `calidad.ncIds` al versionarse; y lee hermanas
canceladas/fuera de la ventana que el canónico excluye, alterando
`indexInOrder` y `totalInOrder`. También usa `clock_timestamp()` en esa fuente.
Antes de cubrir un XID debe derivar con las mismas fuentes, elegibilidad y
reloj que el canónico, y pasar casos tras escritura con NC y hermanas antiguas.
Los nuevos triggers de cobertura de 102 se crean `ENABLE ALWAYS`. La
revisión señaló que la huella debía exigir explícitamente `tgenabled='A'`
también al recertificar; se añadió esa condición y el test de modo réplica.
Tras integrar la variante 102 con ruta HTTP opt-in en el candidato, la batería
conjunta pasó 24/24 en base nueva sembrada: vector con resumen, orden y páginas
completas, actor/permisos, fallback tras configuración y fuentes de ruta,
triggers `ALWAYS` en modo réplica y negocio 200 con certificado invalidado
tras Inicio/Avance. La instalación real sin semillas pasó en otro clon;
ambos se eliminaron. Build, lint y `npm test` 298/298 pasaron en el candidato
antes de esta batería. En ese corte, el publicador invalidaba toda generación
tras una escritura relevante; no había mejora sostenida acreditada ni se
había corrido la puerta Railway con el fast path.
El primer intento de la suite API completa, sin variables del proyecto
aislado, no pudo abrir el contenedor Docker predeterminado y terminó antes
de crear base; ese intento no acreditó pruebas API.

### Sprints pequeños desde el 13 de octubre

1. **Inicio de una UP con NC y hermana — cerrado en coherencia.** Alcance:
   comando HTTP `iniciarUnidad`, invalidación en el mismo commit, lectura
   posterior del resumen y corte por respaldo canónico, y corte anterior
   estable. La prueba nueva `proyeccion-produccion-inicio.test.js` creó orden
   sintética con dos UP y una NC previa; pasó 1/1 en base migrada y sembrada
   por `entorno-prueba.mjs`. Comprobó HTTP 200, un evento `inicio`, certificado
   inválido, corte nuevo sin vector, fila nueva iniciada con la NC y ambas
   hermanas, y páginas idénticas del corte previo. El arnés eliminó la base.
   El resultado prueba coherencia mediante respaldo, **no** refresco puntual
   ni mejora de p95.
2. **Publicación puntual del mismo Inicio — cerrado en coherencia.** La fuente
   elegible usa el predicado, las mediciones, la zona y el reloj del tablero;
   incorpora NC de la orden y conserva el índice de hermanas. La prueba
   integrada reprodujo primero el fallo esperado (certificado inválido tras
   Inicio). Con el publicador limitado a `iniciarUnidad`, el comando HTTP
   confirmó el evento y publicó una versión cubierta en el mismo commit;
   resumen publicado y canónico fueron idénticos en la misma RR, el corte
   nuevo usó vector con NC y hermana correctas, y el corte anterior quedó
   estable. Un error sintético de INSERT revirtió solo el refresco: el negocio
   quedó confirmado, sin versión parcial ni XID cubierto, y el siguiente
   corte usó el canónico. `avanzarUnidad` sigue invalidando. La batería focal
   conjunta pasó 6/6 en base aislada; el arnés la eliminó. Build, lint y
   `npm test` con Node 22 pasaron (298/298). La suite API completa posterior
   pasó 1 013/1 013, sin fallidas ni omitidas; el arnés eliminó su clon.
   La primera invocación de
   `npm test` con Node 24 falló por la guarda `.nvmrc`; no fue un defecto de
   este cambio. No se midió p95 ni RSS.
3. **Rendimiento de Producción — cerrado como NO GO del vector actual.** La
   sonda local `p6-production-ab.mjs` clonó la base anual sintética marcada:
   26 036 órdenes, 126 814 UP y 9 948 filas publicadas. Revalidó las
   proyecciones de Salud en el clon, preparó veinte sesiones con solo
   `produccion.leer` y comparó A/B/A en procesos API nuevos, con una lectura
   de calentamiento y tres oleadas de veinte actores por fase. Cada actor
   consultó resumen, creó corte y leyó página por HTTP. Los cortes temporales
   se limpiaron entre fases; no hubo escrituras de negocio durante la carga.

   | Fase | Resumen p95 (60) | Corte p95 (60) | Página p95 (60) | Vector resumen/corte | RSS pico Node |
   | --- | ---: | ---: | ---: | ---: | ---: |
   | A1, OFF | 464 ms | 1 639 ms | 213 ms | 0/0 | 531 988 480 B |
   | B, ON | 3 548 ms | 5 332 ms | 112 ms | 60/60 | 194 199 552 B |
   | A2, OFF | 464 ms | 1 988 ms | 257 ms | 0/0 | 523 239 424 B |

   Hubo cero errores HTTP y el vector persistió en los 60 cortes ON; por
   tanto no se atribuyeron al lector rápido resultados del fallback. El
   p95 ON supera el SLA de 2 000 ms en ambas rutas, aunque su RSS queda bajo
   536 870 912 B. La traza local ubica el tiempo en los handlers publicados:
   p95 de 3 519 ms en resumen y 4 702 ms en corte. No separa los SQL
   individuales, de modo que la causa exacta es pendiente y no se debe
   optimizar por conjetura. El primer intento de preparación creó actores
   después del backfill, dejó una marca global sin cubrir y se detuvo antes
   de medir; se corrigió el orden y se conservó
   `/private/tmp/inovatech-p6-production-ab-sprint3-preparacion-fallida.json`.
   La traza del lector vectorial necesitó admitir sus dos nombres de fase
   literales; su prueba falló antes de corregirla y pasó después.
   Evidencia: `/private/tmp/inovatech-p6-production-ab-sprint3.json` y sus
   trazas indicadas en `logs`. Ambos clones fueron eliminados por el arnés.

   Esta A/B/A local **no** sustituye la aceptación HTTP mixta de cinco
   minutos, veinte sesiones, p95 por ruta y RSS ≤536 870 912 B. Resumen y
   corte de Producción deben cumplir ≤2 000 ms; Órdenes ≤600 ms, Salud
   ≤2 000 ms y Consumo ≤1 000 ms, además de las demás rutas de la puerta.
   La siguiente decisión técnica requiere medir los SQL internos del resumen
   y de `orderedVersions`/guardado vectorial bajo concurrencia, antes de
   cambiar índices, agregados o publicación. No se activó el experimento en
   producción.
4. **Atribución SQL de Producción — cerrada; vector aún NO GO.** Se conservó
   el desglose de `pg` por sentencia tras el calentamiento y se muestreó
   `pg_stat_activity` cada 50 ms en el mismo clon anual sintético, con los
   mismos veinte actores, tres oleadas y A/B/A. Tres corridas de atribución
   reprodujeron el fallo: con ON, resumen p95 quedó entre 3 230 y 3 337 ms,
   corte entre 5 196 y 5 622 ms; el vector cubrió 60/60 en ambas rutas y
   persistió en 60/60 cortes. En la corrida con atribución de espera, OFF
   inicial/final dio resumen 421/351 ms y corte 2 013/1 819 ms; ON dio
   resumen 3 326 ms y corte 5 331 ms. La variación de OFF, incluido un corte
   sobre 2 000 ms, impide declarar aceptación de la ruta canónica por esta
   sonda. Los procesos ON quedaron bajo 512 MiB RSS; OFF varió entre corridas.

   | SQL ON, corrida atribuida | Ejecuciones | Media por ejecución | p95 SQL | Filas devueltas |
   | --- | ---: | ---: | ---: | ---: |
   | Agregado global de riesgo/SLA | 120 | 815 ms | 1 204 ms | 1 por ejecución |
   | Agregado por estación | 120 | 409 ms | 615 ms | 7 por ejecución |
   | Eficiencia de flujo | 120 | 373 ms | 599 ms | 11 por ejecución |
   | Agregado de calidad | 120 | 347 ms | 594 ms | 7 por ejecución |
   | Ordenar e insertar vector | 60 | 1 525 ms | 1 994 ms | 1 por ejecución |

   Los agregados de hechos se ejecutan una vez en cada resumen y otra vez
   en cada corte; cada sentencia vuelve a recorrer `production_board_current`
   y `production_board_versions`. `rowCount` registra filas **devueltas**,
   no filas examinadas; no se ejecutó `EXPLAIN ANALYZE`. El vector ordenado
   es otro costo propio del corte. La espera por conexión p95 en ON fue
   0,04 ms. De 1 265 muestras activas con `LWLock/LockManager`, 1 261
   correspondieron al INSERT del vector; hubo también 4 109 muestras
   activas sin espera declarada y 208 en `BuffileRead/Write`. El muestreo
   identifica la sentencia activa, pero no demuestra por sí solo qué
   operación interna de PostgreSQL provocó el LWLock ni atribuye toda la
   E/S temporal al vector. No se modificaron SQL, índices ni producto.

   **Decisión:** priorizar un siguiente vertical únicamente del resumen
   compartido por GET y POST: reducir los recorridos completos de hechos
   manteniendo paridad y repetir A/B/A. Tratar después, por separado, la
   construcción del vector y su espera `LockManager`; acelerar solo el
   resumen no cerraría el corte. Si el resumen no cumple 2 000 ms p95 sin
   elevar materialmente escrituras o RSS, descartar esa vía antes de ampliar
   cobertura. Evidencia: `/private/tmp/inovatech-p6-production-ab-sprint4.json`,
   `/private/tmp/inovatech-p6-production-ab-sprint4-activity.json` y
   `/private/tmp/inovatech-p6-production-ab-sprint4-attributed.json`.
   Una invocación inicial abortó antes de medir porque se pasó `node` como
   archivo al clonador; el arnés eliminó esa base. Las tres corridas
   posteriores terminaron con cero errores HTTP y cero errores de muestreo;
   sus clones también fueron eliminados. Sigue pendiente la aceptación
   HTTP mixta de cinco minutos con veinte sesiones, p95 por ruta y RSS.
5. **Resumen vectorial de Producción — sprint funcional cerrado.** Se
   reunieron estación, riesgo/SLA, calidad, pronóstico y eficiencia en una
   consulta sobre la misma RR. `base` y `classified` se materializan porque
   tienen varios consumidores; los CTE `facts` y `dynamic` se consumen una
   sola vez. No se cambiaron el escritor del vector, el publicador, los
   filtros ni las rutas de Órdenes/Consumo. El primer corte de esta edición,
   con eficiencia aún en un SQL separado, dio resumen ON p95 2 051 ms y
   corte 4 405 ms. Integrar también eficiencia dio resumen 1 860 ms en una
   corrida, pero 2 131 ms en la repetición: no era un margen estable. Quitar
   las dos materializaciones innecesarias produjo estas dos A/B/A finales
   sobre clones anuales equivalentes (26 036 órdenes, 126 814 UP, 9 948
   hechos publicados; 20 actores, tres oleadas, 60 muestras por ruta/fase):

   | Corrida | Resumen OFF A1/B ON/A2 p95 | Corte OFF A1/B ON/A2 p95 | RSS pico ON | Vector ON |
   | --- | --- | --- | ---: | ---: |
   | Final 1 | 402 / **1 401** / 511 ms | 2 169 / **3 507** / 2 407 ms | 213 762 048 B | 60/60 |
   | Final 2 | 396 / **1 507** / 343 ms | 1 774 / **3 407** / 1 686 ms | 200 654 848 B | 60/60 |

   El resumen quedó bajo su umbral local de 2 000 ms en ambas repeticiones,
   con baja memoria; sigue más lento que OFF. El corte permanece **NO GO**:
   acelerar su resumen no resolvió la construcción/espera del vector. La
   paridad profunda del resumen completo contra el canónico pasó en la
   **misma RR del clon anual** antes de cada corrida final. La batería
   integrada de Producción pasó 5/5 tras cada ajuste: resumen, corte,
   páginas, permisos, fallback y publicación/invalidez. `npm run build`,
   `npm run lint`, `npm test` (299/299) y `npm run test:api` (1 013/1 013,
   cero fallidas/omitidas) pasaron con Node 22; las bases de prueba se
   eliminaron. No se ejecutó `test:db-isolation` porque no hubo cambio de
   esquema. Evidencia: `/private/tmp/inovatech-p6-production-ab-sprint5.json`,
   `/private/tmp/inovatech-p6-production-ab-sprint5-unified.json`,
   `/private/tmp/inovatech-p6-production-ab-sprint5-parity.json`,
   `/private/tmp/inovatech-p6-production-ab-sprint5-lean.json` y
   `/private/tmp/inovatech-p6-production-ab-sprint5-lean-repeat.json`.
   Esta A/B/A local no acredita escrituras mixtas ni aceptación HTTP de
   cinco minutos. El siguiente sprint, si se autoriza, debe limitarse al
   INSERT del vector del corte y su espera `LockManager`, con paridad y
   medición propia. No hubo despliegue ni activación.
6. **Corte vectorial de Producción — sprint funcional cerrado; rendimiento NO GO.**
   Objetivo incluido: reducir el costo de crear el vector para el perfil
   predeterminado ya cubierto, manteniendo el mismo orden, resumen, permisos,
   instantánea RR, páginas y respaldo canónico. Excluidos: publicador, demás
   filtros, Órdenes, Consumo y aceptación global. La línea base del Sprint 5
   fue 3 507/3 407 ms p95 ON para crear el corte (60 muestras por fase).
   El plan aislado del SELECT anterior, con 4 994 filas ordenadas, ejecutó en
   61,5 ms y no usó bloques temporales; esto no representa 20 sesiones
   concurrentes. Se separó el agregado ordenado del INSERT: `array_agg`
   obtiene los IDs en la misma RR y el INSERT parametrizado guarda el arreglo
   sin repetir el SELECT ni contar el conjunto por separado. La validación
   posterior del vector permanece vigente. Una variante adicional que
   materializaba un CTE estrecho empeoró el corte ON a 4 316 ms p95 y se
   descartó antes de cerrar el sprint.

   | Corrida final A/B/A | Resumen OFF A1/B ON/A2 p95 | Corte OFF A1/B ON/A2 p95 | Página ON p95 | RSS pico ON |
   | --- | --- | --- | ---: | ---: |
   | 1 | 632 / **1 173** / 493 ms | 2 396 / **2 882** / 1 846 ms | 92 ms | 226 639 872 B |
   | 2 | 484 / **1 336** / 468 ms | 1 494 / **3 018** / 1 609 ms | 100 ms | 184 975 360 B |

   Ambas corridas usaron clones anuales equivalentes, 20 actores y tres
   oleadas, con 60 muestras por ruta y fase, cero errores HTTP, paridad exacta
   del resumen anual y 60/60 cortes vectoriales persistidos en cada ON. Las
   bases clonadas se eliminaron. La espera `LWLock/LockManager` siguió a la
   sentencia SELECT de `array_agg` (1 378 de 1 388 muestras activas con esa
   espera en la primera corrida), y no al breve INSERT separado; por tanto,
   la hipótesis de que el INSERT por sí mismo causaba la espera quedó
   refutada. El corte mejoró parcialmente frente a Sprint 5, pero **no cumple
   2 000 ms p95**; el resumen sí permaneció bajo ese umbral en estas corridas.
   El RSS ON quedó bajo 512 MiB. La suite integrada de Producción pasó 5/5
   después de separar el agregado y también tras la variante descartada; la
   versión final se ejercitó en la segunda A/B/A. Build, lint y `npm test`
   pasaron (299/299) con Node 22. `npm run test:api` pasó en el arnés aislado
   (1 013/1 013, cero fallidas/omitidas), que eliminó su base al terminar.
   No se ejecutó `test:db-isolation`: no cambió el esquema. Evidencia:
   `/private/tmp/inovatech-p6-production-vector-plan-sprint6.json`,
   `/private/tmp/inovatech-p6-production-ab-sprint6.json`,
   `/private/tmp/inovatech-p6-production-ab-sprint6-narrow.json` y
   `/private/tmp/inovatech-p6-production-ab-sprint6-repeat.json`.
   Sigue pendiente la aceptación HTTP mixta de cinco minutos con 20 sesiones,
   p95 por ruta y RSS ≤512 MiB. No hubo despliegue ni activación.

### Sprint único de diagnóstico y decisión del corte de Producción · 2026-10-13

**Estado: COMPLETADO como diagnóstico; capacidad NO GO.** Alcance: solo la
creación HTTP del corte predeterminado de Producción, sin escrituras de negocio
durante la carga. No se cambió código de producto, contratos, permisos,
índices, configuración de PostgreSQL ni infraestructura. La instrumentación
solo se activa con `--p6-cut-diagnostic` en el hijo del arnés; sus dos scripts
nuevos correlacionan peticiones y resumen intervalos. No se activó el lector
experimental fuera del proceso de prueba, ni hubo despliegue.

**Contrato y umbrales.** La puerta aprobada exige 20 sesiones, cero errores,
escritura visible, p95 HTTP de Resumen y de creación de corte de Producción
≤2 000 ms cada uno, RSS ≤536 870 912 B, y aceptación mixta de cinco minutos
con p95 de todas las rutas. La jornada confirmada por David dura diez horas,
con una consulta por usuario por minuto; la cadencia fija se mide aparte.
La meta interna de ≤1 600 ms para Producción es una propuesta de ingeniería,
no un SLA nuevo. No están aprobados umbrales separados de hit rate de caché,
latencia de escritura de proyección, WAL o antigüedad temporal tolerable.
El corte actual se crea en RR, guarda resumen y filtros, y para el vector
guarda posiciones implícitas de IDs de versiones inmutables; la página usa el
reloj/ajustes fijados en el resumen para reconstruir solo hasta 50 filas.
La autorización se reevalúa en cada página por actor y hash de permisos; un
cambio devuelve 409, otro actor 404. Una escritura confirmada debe aparecer
en la lectura nueva mediante publicación cubierta o respaldo canónico; un
corte anterior conserva filas, posiciones y resumen anteriores mientras sea
accesible. Un corte nuevo cruza el día con el reloj y zona de su propia RR;
el anterior mantiene su reloj. **Ambigüedad para David:** la documentación
dice que el corte dura cinco minutos, pero el escritor conserva como máximo
tres cortes por actor/recurso y una cuarta creación puede eliminar el primero
antes de vencer. También falta decidir si alguna reutilización entre peticiones
puede compartir un reloj redondeado: hoy no hay tolerancia aprobada, por lo
que la exactitud exige el instante de cada transacción. Los ensayos existentes
de inicio, revocación, fallback y páginas antiguas cubren casos concretos;
no demuestran todos los cambios de día ni todos los productores.

**Entorno y ejecución.** Worktree `feat/p7-railway-20261012`, HEAD
`a99dd4b89d43dc5bbc116865cd8fbbf826631926`, índice limpio; había cambios
sin commit previos y se conservaron. Este sprint solo añadió instrumentación
condicionada a una bandera en `dev/erp/volumen/api-concurrente.mjs`, los scripts
`p6-cut-request-diagnostic.mjs` y `p6-cut-analyze.mjs`, y este apartado.
`api-concurrente.mjs` ya tenía cambios anteriores; no se reescribieron.
La fuente del corte tenía SHA-256
`1d502aba7962feb07b09152f433211ad9a9d764343c972a76e46c2ce134c8a72`.
La sonda creó y eliminó `innovatech_erp_local_test_p6_cut_diag` mediante
`entorno-prueba.mjs` y `clonar-evidencia.mjs`, copiando la fuente anual
**sintética y marcada** `innovatech_erp_local_test_p5_anual_compacto`.
Aplicó migraciones hasta 102, alineó secuencias y ejecutó `ANALYZE` solo en
el clon. Volumen: 26 036 órdenes y 126 814 UP. PostgreSQL 18.6 en Docker:
2 vCPU, 3 GiB de RAM, `max_connections=100`, `shared_buffers=128MB`,
`work_mem=4MB`; API Node 22.23.3 en el Mac de 10 CPU lógicas/16 GiB, sin
cuota equivalente, pool de 20. Otras cargas del host no estaban aisladas.
Fastify instalado: 5.12.5; `pg`: 8.23.0. Se consultó Context7 para sus
hooks y la API de `Pool.connect`/`Client.query` antes de instrumentarlos.
Cada fase usó proceso API nuevo, 20 sesiones con solo `produccion.leer`, un
corte de calentamiento, tres oleadas y limpieza de `read_queries` entre
oleadas. Se midió el cliente HTTP, los hooks `onRequest`/`preSerialization`/
`onSend`/`onResponse`, adquisición de pool y cada `pg.Client.query` mediante
`AsyncLocalStorage` y un ID sintético de correlación. Los intervalos SQL y de
pool se unen antes de restarlos del tiempo de una petición; los percentiles de
fases diferentes **no** se suman. La duración etiquetada SQL incluye viaje
local, ejecución y decodificación de `pg`, no es tiempo exclusivo del motor.
El tiempo fuera de esos intervalos incluye aplicación, espera de event loop y
otros trabajos no interceptados; no se atribuye todo a CPU JavaScript.

| Camino, concurrencia | n | HTTP p95 | SQL ocupado p95 | Fuera de DB antes de serializar p95 | RSS pico Node |
| --- | ---: | ---: | ---: | ---: | ---: |
| Canónico, 1 | 3 | 129 ms | 52 ms | 74 ms | 248 823 808 B |
| Proyectado, 1 | 3 | 186 ms | 181 ms | 4 ms | 174 604 288 B |
| Canónico, 5 | 15 | 388 ms | 280 ms | 259 ms | 398 327 808 B |
| Proyectado, 5 | 15 | 446 ms | 442 ms | 5 ms | 185 974 784 B |
| Canónico, 20 A1 | 60 | 1 297 ms | 883 ms | 878 ms | 655 867 904 B |
| Proyectado, 20 B | 60 | 2 961 ms | 2 950 ms | 4 ms | 206 798 848 B |
| Canónico, 20 A2 | 60 | 1 213 ms | 948 ms | 890 ms | 635 731 968 B |

Los n=3 y n=15 son observaciones descriptivas: allí p95 es prácticamente el
máximo. Incluso n=60 en tres oleadas no estima una jornada. Hubo cero errores
HTTP, 60/60 cortes vectoriales en B y 60/60 canónicos en cada A; no se
atribuyó al camino rápido un fallback. La cola del pool fue cero y la espera
p95 de adquisición en B20 fue 0,052 ms. La serialización de la respuesta de
189 B fue 0,008 ms p95 y el recorrido desde `onSend` hasta `onResponse`,
0,221 ms p95. El remanente cliente menos servidor llegó a 9,159 ms p95.
La fase canónica usa memoria por encima de 512 MiB en este ensayo local;
estos picos separados por proceso y sin mezcla no son la puerta RSS de Railway.

**Desglose correlacionado, una petición: la de rango p95 HTTP en B20.** Sus
2 961,040 ms de cliente contienen 2 952,140 ms desde `onRequest` hasta
`onResponse` y 8,901 ms fuera de ese intervalo. Dentro del servidor,
2 949,054 ms están cubiertos por la **unión** de SQL y adquisición de pool
(pool 0,016 ms); 3,044 ms antes de serializar no tienen una operación DB
interceptada; serializar tomó 0,002 ms y terminar de enviar, 0,039 ms.
En **esa misma petición**, seleccionar/ordenar el vector ocupó 1 426,339 ms,
el agregado de resumen 885,017 ms, el certificado 135,754 ms, insertar el
vector 7,655 ms, validar sus versiones 85,680 ms, y el resto de SQL
aproximadamente 409 ms. La escritura del corte incluye además metadatos
(4,700 ms) y commit (1,873 ms); no se publica una versión de negocio durante
este POST. En las 60 peticiones B20, el SELECT del vector tuvo p95 propio de
1 845 ms y el SQL de resumen 918 ms; esos dos p95 pertenecen a peticiones
potencialmente distintas. El SELECT aislado de Sprint 6 (61,5 ms) describía
otra condición de concurrencia y no predecía esta duración HTTP.

**Una comprobación causal adicional.** En otro clon equivalente, se conservó
el producto, pool, volumen, 20 usuarios, tres oleadas y 60 cortes vectoriales
por fase; solo se espacian 100 ms los inicios de los 20 actores en la fase
central. Dos controles de ráfaga encerraron el tratamiento:

| Patrón ON20 | n | HTTP p95 | SELECT vector p95 | Resumen SQL p95 | Muestras de PID `active/LWLock/LockManager` |
| --- | ---: | ---: | ---: | ---: | ---: |
| Ráfaga A1 | 60 | 4 002 ms | 2 630 ms | 1 201 ms | 1 780 |
| Inicios cada 100 ms | 60 | 369 ms | 184 ms | 98 ms | 7 |
| Ráfaga A2 | 60 | 4 799 ms | 2 513 ms | 1 906 ms | 1 828 |

Las observaciones de actividad son **PID-muestras** cada 50 ms, no duración
exclusiva ni un conteo de bloqueos o filas. `active` sin `wait_event` fue
etiquetado `CPU` por la sonda, pero no demuestra CPU ejecutada. El sondeo
añadió carga y las dos ráfagas variaron; por eso no se compara su valor
absoluto con la primera A/B/A. Dentro de esta comprobación, espaciar inicios
redujo tanto la duración de SQL como las muestras `LockManager`, y la segunda
ráfaga volvió a ser lenta. Esto respalda que **superponer productores de los
mismos agregados y orden** es el factor dominante. No prueba cuál cerradura
interna del gestor se disputa, ni identifica una fila o un PID bloqueador.
Separar el INSERT no lo vuelve gratuito: alcanzó 52 ms p95 en B20 y 61–71 ms
en las ráfagas sondeadas. Se descartan como causas dominantes de B20 la cola
del pool, la serialización HTTP y el cálculo JavaScript posterior al SQL.
No se descartan cuota de CPU del contenedor, costos de `pg`/decodificación,
planes concurrentes o presión compartida del host; faltaría medirlos si el
siguiente prototipo no reduce las llamadas concurrentes.

**Una recomendación para el siguiente sprint, sujeta a autorización de David:**
probar en clon un **productor único por generación certificada de insumos
públicos inmutables de Producción**, con lectores concurrentes que reutilicen
ese trabajo; conservar metadatos y vector final por actor. Es la intervención
que ataca directamente los dos SQL duplicados que dominan B20. No compartir
sin más el JSON o el orden final: tiempo, filtros y visibilidad son propios de
cada transacción y actor. El prototipo debe medir separadamente (1) primera
creación sin insumo compartido, (2) 19 reutilizaciones simultáneas, y (3)
reconstrucción de la nueva generación tras captura, corrección y cancelación,
incluidas solicitudes abiertas antes/después del commit y fallback. Debe
comparar todos los ítems, posiciones, valores y resumen contra el canónico en
la misma RR, más invariantes independientes de conteo, privacidad, cursor y
retención. Entre usuarios solo se puede reutilizar el insumo si comparten
laboratorio, generación y **el mismo perfil de visibilidad**; autorización,
hash, TTL y página siguen siendo por actor. Un permiso añadido/revocado,
perfil económico, vínculo a dentista o pérdida de cobertura debe impedir la
reutilización indebida. Cada petición recalcula claves dependientes de su
`transaction_timestamp` y zona, con casos de medianoche, hora y ventana de
30 días; no hay autorización para servir un resumen de reloj anterior.
Registrar hit/miss, productores efectivos, CPU, WAL, RSS y p95 HTTP de 1/5/20,
con controles A/B/A, antes de considerar implementación. Si la primera
creación o la reconstrucción no cumplen ≤2 000 ms, si la reutilización no
ocurre con el patrón real o si RSS excede 512 MiB, descartar esa vía. El
experimento de inicios espaciados **no** sustituye la puerta de ráfaga ni
acredita la aceptación mixta de cinco minutos en Railway, que continúa
pendiente.

Comandos ejecutados (Node 22; proyecto Docker exclusivo; para repetir hay que
elegir nombres de resultado nuevos porque los scripts no sobrescriben):

```sh
export PATH=/Users/dav/.nvm/versions/node/v22.23.3/bin:$PATH
ERP_COMPOSE_PROJECT=inovatech-escala-20261009 ERP_DB_PORT=55465 ERP_OIDC_PORT=58092 node dev/erp/entorno-prueba.mjs --caso p6_cut_diag --sin-servidores -- node dev/erp/volumen/clonar-evidencia.mjs innovatech_erp_local_test_p5_anual_compacto dev/erp/volumen/p6-cut-request-diagnostic.mjs --resultado /private/tmp/inovatech-p6-cut-request-diagnostic-20261013.json
ERP_COMPOSE_PROJECT=inovatech-escala-20261009 ERP_DB_PORT=55465 ERP_OIDC_PORT=58092 node dev/erp/entorno-prueba.mjs --caso p6_cut_diag --sin-servidores -- node dev/erp/volumen/clonar-evidencia.mjs innovatech_erp_local_test_p5_anual_compacto dev/erp/volumen/p6-cut-request-diagnostic.mjs --causal --resultado /private/tmp/inovatech-p6-cut-request-causal-20261013.json
node dev/erp/volumen/p6-cut-analyze.mjs /private/tmp/inovatech-p6-cut-request-diagnostic-20261013.json /private/tmp/inovatech-p6-cut-request-diagnostic-analysis-v2-20261013.json
node dev/erp/volumen/p6-cut-analyze.mjs /private/tmp/inovatech-p6-cut-request-causal-20261013.json /private/tmp/inovatech-p6-cut-request-causal-analysis-v2-20261013.json
```

Los cuatro JSON indicados existen bajo `/private/tmp`; los dos clones se
eliminaron. `node --check` de los tres archivos de diagnóstico y
`git diff --check` pasaron. Build, lint, suites API y aceptación mixta:
**no ejecutadas en este sprint**, porque el código de producto no cambió y
estas sondas no las sustituyen.

La suite API completa **sí se ejecutó después** del intento fallido anterior:
con el proyecto Docker y puertos aislados, `npm run test:api` terminó con
1 012 aprobadas, 0 fallidas, 0 omitidas; el arnés eliminó su base. La primera
invocación focal del Sprint 1 volvió a topar con acceso denegado al socket
Docker dentro del sandbox y no creó ni tocó una base. Repetida fuera del
sandbox, con aprobación del gestor de permisos y el mismo arnés aislado,
pasó 1/1 y eliminó su clon. No se cambiaron permisos de Docker.

En Consumo, una operación real de renombrar un artículo cambió `sku_name` de
los materiales, potencialmente en 43 030 trabajos del clon, mientras la marca
`unit_changes` de la migración 101 aumentó **cero** y su guarda permaneció
válida. Antes de servir Consumo desde hechos incrementales se requiere una
marca global transaccional para ese catálogo o respaldo canónico inmediato;
la cobertura de Producción no se puede reutilizar como certificación de
Consumo.
Una sonda de hechos estáticos de Consumo comparó página, resumen y lotes en
20 lectores RR simultáneos: p95 local de 59,73 ms, con paridad de las salidas
comparadas. Esto confirma que **leer** los hechos ya construidos puede ser
barato; no mide mantenerlos, autorizar HTTP ni la mezcla de rutas. Véase
[`P6-CONSUMO-CONCURRENCIA`](../dev/erp/volumen/P6-CONSUMO-CONCURRENCIA.md)
y el [contrato del vertical](ERP-P6-CONSUMO-VERTICAL.md).
La página profunda, KPI, estaciones y lotes coincidieron para los tres
métodos de costeo y sin método. El KPI público `ups_con_material` sin método
es `null`, no el cero interno; la repetición corrigió y verificó ese contrato.
No se atribuye un p95 de producto a estas corridas SQL.
Un borrador aislado de siete fuentes omitidas por 101 instaló y retiró 14
triggers en clon anual: un cambio de SKU y otro de lote compartido marcaron
global, mientras 101 siguió sin marcar el SKU. Esa cobertura parcial no
incluye certificado ni publicación de versiones y no activa la ruta rápida.
La evidencia y los límites están en
[`P6-CONSUMO-FUENTES`](../dev/erp/volumen/P6-CONSUMO-FUENTES.md).
La migración 104 experimental añadió versiones UP/trabajo con datos públicos
separados de costos, 14 triggers y certificado cerrado por defecto. Pasó 6/6
pruebas en base nueva sembrada, incluidas recepción sin trabajo, guardas,
FK y rechazo de importes en payload público; el clon se eliminó. Es una
validación provisional de 101→104: faltan la cadena definitiva 102–103,
instalación real sin semillas, A/B de escrituras, lector y corte vectorial.
Una sonda posterior en clon anual provisional 001–102→104 comparó 9 061
UP/trabajos en la misma RR: primera página, KPI, estaciones y lotes fueron
exactos. El refresco puntual de un trabajo y una UP tomó 22,08 ms; la lectura
proyectada completa tardó **1 619,81 ms** aislada frente al SLA HTTP de corte
de Consumo de 1 000 ms. EXPLAIN atribuyó el costo a una unión de unas
9 061×4 531 comparaciones elegida justo después del backfill, antes de
estadísticas. Otra corrida dio 2 022,59 ms en frío; `ANALYZE` tomó 98,65 ms
y la misma lectura bajó a 33,31 ms, con paridad exacta. Esto identifica una
condición de publicación del backfill, pero **no** acredita HTTP, escrituras
posteriores ni la cadena final 001–104. La ruta sigue apagada.
Una unión lateral indexada dio 53,48 ms aun antes de `ANALYZE` y 29,91 ms
después, con respuesta exacta. En otro clon provisional 001–102→104 se
confirmó backfill y `ANALYZE`; el primer lector RR tomó 37,17 ms. Un cambio
válido de UP y el refresco puntual de trabajo/UP se confirmaron juntos en
21,08 ms; el siguiente lector igualó página, KPI, estaciones y lotes del
canónico. Faltan cobertura de otras escrituras, permisos, cortes y HTTP mixto.
La cadena final experimental 001–104 pasó base nueva con semilla 7/7 e
instalación sin semilla exit 0. En clon anual, 9 061 UP mantuvieron la paridad
de esos campos; el primer GET proyectado publicado tomó 47 ms, un cambio de UP
con refresco transaccional 53,71 ms y el siguiente GET volvió a coincidir.
Todos los clones se eliminaron. 104 sigue fuera del candidato hasta completar
runtime de certificado, permisos, cortes y prueba de carga mixta.

Un A/B/A/B de 20 muestras secuenciales por operación observó sobrecosto
pequeño de los 14 triggers de 104, pero no acredita veinte actores ni latencia
HTTP; las transacciones fueron revertidas y el WAL varió con el calentamiento.
La prueba focal de 104 pasó 8/8 en la cadena 001–104 y eliminó el clon:
certificado cerrado por defecto, fence RR, vector 102, página sin importes para
perfil público y con costos para permiso autorizado. Una marca de SKU de 104 y
otra de trabajo sin UP de 101 invalidaron la cobertura. El estado sintético de
la prueba se revirtió. Aún faltan publicador transaccional, GC, HTTP y carga;
el gate continúa apagado.
El publicador 104 está preparado y desconectado de las rutas: sólo propone
refrescar `consumirMaterial` cuando todas las marcas del XID señalan el mismo
trabajo; global/otra clave invalidan el certificado dentro del commit.
Tres pruebas nuevas de publicación y frescura quedaron **no ejecutadas**:
Docker denegó el arnés en sandbox y la solicitud de escalación fue abortada.
Sintaxis, build y lint sí pasaron en ese worktree; no se acredita aún un
consumo HTTP real, GC ni carga.

El productor de Órdenes también consulta cargos, aplicaciones de pago,
créditos, decisiones de cobro y sus reversiones para estado y filtro de
cobranza. La migración 101 no marca esas tablas. Una proyección de Órdenes
necesita cobertura propia por orden y respaldo canónico ante fuentes o
dimensiones compartidas sin certificación; la prueba MVCC limitada a cambios
de `order_admin` no valida todavía la ruta completa.
El lector actual separa ya por lista blanca hechos públicos y económicos,
sin cambiar la respuesta; 14 pruebas HTTP focales de Órdenes pasaron en clon.
La proyección transaccional y su certificado de 43 fuentes siguen pendientes,
por lo que la ruta rápida permanece apagada.
El borrador aislado de las 43 fuentes/86 triggers pasó instalación y retiro en
clon. Una revisión detectó que una marca única por orden podía perder el
segundo commit mientras un reconciliador leía una RR antigua. Se cambió a
marcas append-only por transacción; una intercalación de dos commits y borrado
exacto conservó la marca nueva. Faltan commits en orden inverso, certificado
y ruta de lectura antes de usarlo en producto.
La 103 experimental pasó base nueva → migraciones → semillas y dos pruebas
focales: instaló 43 fuentes/86 triggers ALWAYS, quedó sin certificar,
detectó alteraciones del trigger y preservó una segunda marca tras la RR del
reconciliador; Salud conservó su caché. La instalación real sin semillas
también pasó en clon. Sigue aislada, sin ruta rápida ni A/B del costo de
escritura. La rama experimental de 103 ya se adaptó al vector común, pero
retención/GC y paridad siguen pendientes antes de integrarla. La cadena
adaptada 001–103 pasó 2/2 pruebas focales en base nueva sembrada: 43 fuentes,
86 triggers ALWAYS, permisos cerrados, MVCC y reutilización de caché de Salud;
la instalación sin semillas también pasó. Ambos clones se eliminaron. Esto
valida esquema, no runtime ni SLA.
Una comparación OFF/ON/ON/OFF con 20 actores por fase y calentamiento mostró
100 marcas 103 por fase ON y ninguna por fase OFF, sin fallo funcional. El
p95 de captura osciló de 106 a 415 ms incluso entre fases ON; por esa deriva
no permite atribuir causalmente el costo de los triggers. La 103 sigue fuera
del candidato hasta repetir en clones/órdenes alternados e incluir economía.
La sonda SQL anual del lector 103 pasó sobre 4 055 órdenes: 28 combinaciones
de filtros/perfiles y 967 páginas de 50 conservaron resumen y payload profundo
del canónico; una actualización puntual mantuvo el corte viejo y produjo uno
nuevo exacto. El clon fue eliminado. Esa corrida no contenía una cancelada
antigua `por-decidir`, y no ejercitó HTTP, certificado ni GC; el gate sigue OFF.
Una repetición con fixture histórico incluyó esa cancelada: 4 054 filas,
28 combinaciones y 967 páginas conservaron paridad y la inclusión/exclusión
esperada. La suite HTTP focal pasó 8/8 en otro clon, incluida una página
vectorial idéntica y el rechazo 404 a otro actor. El vector del test fue
armado manualmente; aún faltan POST incremental, certificado, GC y SLA mixto,
por lo que 103 permanece fuera del candidato.
La revisión independiente del publicador 103 detectó un bloqueo de
integración: el callback precommit llama `orders_read_publish`, pero esa
función y su fuente canónica aún viven sólo en SQL experimental, no en la
migración 103, y son owner-only sin permiso de ejecución para la API. Activar
el gate así haría fallar escrituras marcadas antes de COMMIT. Debe quedar OFF
hasta migración/privilegios seguros y pruebas de RAW obsoleto y respaldo.
Una sonda posterior en clon anual comparó la fuente SQL puntual/función DB
contra Node para 40 órdenes (20 recientes y 20 antiguas): JSON profundo igual,
orden ausente `NULL` y rol API sin `EXECUTE`. El clon fue eliminado. Una
primera corrida de esa sonda falló antes de comparar por placeholder mal
tipado; se corrigió y repitió. Esto valida la fuente, no el publicador,
POST HTTP ni los SLA.

Las matrices de dependencias y las sondas reproducibles están en
[`P6-ORDENES-CONSUMO-GATE`](../dev/erp/volumen/P6-ORDENES-CONSUMO-GATE.md),
[`P6-ORDENES-MVCC-PROTOTIPO`](../dev/erp/volumen/P6-ORDENES-MVCC-PROTOTIPO.md)
y [`P6-CONSUMO-PROTOTIPO`](../dev/erp/volumen/P6-CONSUMO-PROTOTIPO.md).
El [diagnóstico de Salud](../dev/erp/volumen/P6-SALUD-DIAGNOSTICO.md)
mantiene su lector exacto: los ensayos anteriores no demostraron una mejora
reproducible del p95 HTTP mixto.
Una [lectura de trazas mixtas](../dev/erp/volumen/P6-SALUD-TRAZAS-20261013.md)
separó seis misses y 18 hits: el miss tras escritura tomó 2,937 s,
con Coberturas 1,318 s e Inventario 0,802 s, solapado con productores.
El RSS ya rondaba 393 MB antes del primer corte. La superposición no permite
atribuir causalmente Salud ni el crecimiento de memoria a una sola fase;
primero corresponde medir A/B/A con productores versionados.

Una sonda posterior de Órdenes guardó referencias/posiciones a versiones
inmutables de 4 096 filas: 7,29 ms para referencias y 5,88 ms para una página
de 50, frente a 916,41 ms del SQL canónico en ese clon. El corte anterior
conservó sus filas tras una corrección y el nuevo coincidió con el oráculo.
La prueba todavía obtiene el backfill del canónico y no incluye todos los
filtros, permisos ni invalidación financiera; no acredita el SLA HTTP.
Una sonda ampliada comparó 15 filtros individuales, resumen y todas las 82
páginas de 4 094 órdenes. Un fixture aislado añadió una orden cancelada de 90
días, sin UP y con saldo pendiente: `por-decidir` incluyó exactamente esa fila
adicional fuera de la ventana predeterminada. Se preparó la fecha antigua
sólo en el clon; no acredita actualización transaccional ni autorización.
Una sonda adicional instaló disparadores diferidos experimentales para cinco
fuentes de cobro y ejerció por API una decisión y su reverso. La fila de la
orden se retiró y repuso dentro de cada commit; lectores RR antiguos y
cortes anteriores conservaron su instantánea. La fuente puntual dio p95
local de 4,35 ms en 12 muestras; la decisión HTTP completa tardó 51,1 ms
y el reverso 16,7 ms en esa corrida. Una corrida posterior ejerció por API
las cinco fuentes económicas y verificó paridad puntual tras cada commit.
Un certificado experimental detectó disparador deshabilitado, función
alterada y sello de reinicio; siguió cerrado tras restaurar el disparador,
hasta reconstrucción y recertificación.

Otro prototipo probó marcas propias de un **subconjunto** de fuentes de
Órdenes, overlay de hasta 20 órdenes en GET RR y reconciliación atómica de
fila y marca. Coexistió con `unit_change_valid()`, conservó página y resumen,
y dio p95 local de 376,54 ms para 20 lectores (sin HTTP ni autorización);
una marca global o 21 órdenes pendientes activó el lector canónico. Faltan
todas las fuentes, permiso/hash de corte y página y carga HTTP: el gate sigue
apagado. Detalles en
[`P6-ORDENES-OVERLAY`](../dev/erp/volumen/P6-ORDENES-OVERLAY.md).

La lectura directa de las marcas de 101 mediante anti-join, sin confiar en el
orden de XID como orden de commit, se descartó: con 100 000 marcas sintéticas,
20 lectores simultáneos tardaron 789,84 ms p95 **solo en el anti-join**.
Un ensayo separado instaló 86 disparadores experimentales en 43 tablas de un
clon, sin tocar la migración 101; confirmó la guarda existente y la
reconciliación RR. El overlay completo dio 614,24 ms p95 local antes de HTTP
y autorización, también fuera del SLA de Órdenes de 600 ms. El costo de 20
`UPDATE order_admin` pasó de ~1,04–1,08 a 1,32 ms p95 con marcas, pero eso no
representa una captura/corrección/cancelación completa. Ambos caminos quedan
**NO GO** en su forma medida. El desglose y el costo comparado se registran en
[`P6-ORDENES-101-ANTIJOIN`](../dev/erp/volumen/P6-ORDENES-101-ANTIJOIN.md)
y [`P6-ORDENES-COSTO-RUTAS`](../dev/erp/volumen/P6-ORDENES-COSTO-RUTAS.md).
El [contrato previo a migración de Órdenes](../dev/erp/volumen/P6-ORDENES-CONTRATO-CANDIDATO.md)
enumera las fuentes, cobertura y puertas HTTP aún pendientes; mantiene el
gate apagado.

### Decisión del lector de Producción · 2026-10-13

**CANÓNICO RECHAZADO para aceptación de capacidad; se conserva como lector
funcional actual.** Esta decisión sustituye la recomendación de probar un
productor compartido de la sección de diagnóstico anterior. No autoriza
activar el proyectado, desplegar ni cambiar el contrato.

**Requisito que obliga a intervenir.** No se identificó un incumplimiento
funcional aprobado del canónico. El POST público usa
`calcularTablero` en `REPEATABLE READ`, aplica los filtros declarados y el
orden global antes de cortar, guarda el resumen y todos los bloques de 50.
El GET limita la transferencia de una página; comprueba laboratorio, actor,
recurso, expiración, hash de autorización y cursor. La fuente incluye UP
activas, listas, entregadas dentro de su ventana y trabajos pendientes sin UP;
la prueba `consultas-produccion.test.js` verifica cobertura de UP activas,
totales globales, búsqueda antes de paginar, orden entre páginas, cruce de
bloques, permisos, y detalle entregado solicitado. El corte guarda valores
y posiciones, por lo que escrituras posteriores no reconstruyen sus páginas.
El límite de tres cortes por actor/recurso puede retirar el primero antes de
cinco minutos al crear un cuarto: es una contradicción del contrato actual que
David debe resolver, pero la carga declarada de una consulta por minuto no
ejerció cuatro cortes en cinco minutos. La tolerancia de reloj redondeado
pertenece solo a la arquitectura propuesta y no condiciona esta evaluación.
No se afirma que la corrida remota pruebe equivalencia profunda de todos los
filtros durante cada escritura: su puerta sí verifica el ciclo de escritura
y visibilidad, y los casos funcionales anteriores cubren aspectos separados.

**Prueba vigente que lo descarta.** Se reutilizó la aceptación HTTP mixta
existente `/private/tmp/inovatech-p7-railway-rebuilt-20261012.json`, ejecutada
del 2026-10-13 04:50:43 al 04:55:45 UTC. El despliegue Railway aislado
`0aecdc03-9da5-4b44-9403-fd51d96a5846`, instancia
`93872706-d888-4c01-88c6-c05c49c209a3`, proyecto
`12d066fd-d400-4c6d-b3bf-e662475ea46f`, entorno
`5992742e-7423-48ff-a3db-c117c2f24f23`, base sintética marcada
`innovatech_erp_railway_perf_p7` y fuente declarada `a99dd4b89d43dc5bbc116865cd8fbbf826631926`.
El arnés validó despliegue, instancia y huella del artefacto antes de cargar.
`server.js` invoca `createApp` sin `proyeccionProduccion.leer`; esa opción
debe ser literalmente `true` para elegir el proyectado. Por ello las
solicitudes públicas de Producción de esta corrida usaron el canónico.
Las tres proyecciones de Salud ya eran válidas. Hubo 20 identidades
independientes en cinco perfiles, 300 s, 149 lecturas, una
captura/corrección/cancelación 201/200/200 visible, cero errores HTTP o de
medición, 61 sondeos de DB y 21 de RSS. El arnés mide el tiempo HTTP completo
desde `fetch` hasta consumir y analizar la respuesta, incluidas las colas.

| Criterio aprobado | Observado | Resultado |
| --- | ---: | --- |
| Resumen Producción p95 ≤2 000 ms | 3 513 ms (n=11) | Falla |
| Crear corte Producción p95 ≤2 000 ms | 5 900 ms (n=14) | Falla |
| Página Producción p95 ≤2 000 ms | 821 ms (n=14) | Pasa |
| RSS API ≤536 870 912 B | 701 591 552 B | Falla |
| 20 sesiones, 300 s, cero errores, escritura visible | 20, 300 s, 0, sí | Pasa |

El p95 de 11 o 14 muestras por ruta equivale al máximo por nearest-rank:
identifica una infracción de esta puerta, no estima una jornada. Los otros
SLA de la aceptación mixta también quedaron rojos (Órdenes, Salud y
Consumo); no se atribuyen al lector de Producción. El RSS es del proceso
compartido, por lo que no se atribuye exclusivamente a Producción. La
instrumentación remota documentada observó hasta 4,4 s en
`calcularTablero`; la ruta materializa el modelo completo antes de filtrar,
ordenar, compactar y guardar. La medición local comparable posterior
(`p6-cut-request-diagnostic-20261013.json`) dio canónico 1 297/1 213 ms
p95 con 20 solicitudes y RSS 655 867 904/635 731 968 B: confirma que
ser más rápido que el proyectado no basta para cumplir la puerta de memoria.
No se suman fases ni se infiere causa única del RSS.

**Corrección mínima respaldada y límite de esta decisión.** Mantener el
canónico como ruta pública y concentrar el siguiente cambio autorizado en
reducir el costo de `calcularTablero` y su materialización/retención en
Resumen y POST de corte, sin recortar UP, filtros, orden, resumen ni bloques.
Medir esas fases y RSS con el mismo arnés antes y después; la evidencia aún
no identifica una transformación específica que garantice ambos umbrales.
No continuar complejizando el proyectado por su sola rapidez de SELECT.
Se leyó `dev/erp/volumen/RAILWAY.md`,
`verificar-railway.mjs` y `railway-protocolo.mjs`; no se lanzó otra prueba
remota porque esta aceptación vigente ya rechaza el canónico. Un intento de
`railway deployment list --project 12d066fd-d400-4c6d-b3bf-e662475ea46f
--environment 5992742e-7423-48ff-a3db-c117c2f24f23 --service api-perf-p7
--limit 5 --json` devolvió «You do not have access to this resource» con la
sesión CLI local `davazm@gmail.com`; eso impide comprobar el estado actual
del despliegue o repetir la puerta, pero no altera la identidad ni los
fallos del artefacto ya medido. No se tocó Railway ni la base. Worktree
`feat/p7-railway-20261012`, HEAD `a99dd4b89d43dc5bbc116865cd8fbbf826631926`;
se conservan los cambios ajenos. El único cambio de este sprint es esta
sección documental; se verifican referencias y diff sin suites nuevas. Para
reproducir la decisión con la evidencia conservada: desde la raíz del repo,
leer `/private/tmp/inovatech-p7-railway-rebuilt-20261012.json` y ejecutar
`evaluarRailwayCincoMinutos` de `dev/erp/volumen/railway-protocolo.mjs`
sobre ese JSON. Se hizo esa comprobación: los 11 fallos recalculados coinciden
exactamente con `fallos` guardados, incluidos Resumen, corte y RSS. El comando
original de captura fue `node dev/erp/volumen/verificar-railway.mjs` con el
alcance explícito `P7_*` de `dev/erp/volumen/RAILWAY.md` y resultado privado
`/private/tmp/inovatech-p7-railway-rebuilt-20261012.json`.

### Sprint de corrección mínima del canónico · 2026-10-13

**HIPÓTESIS DESCARTADA.** Se probó una sola corrección reversible de Producción, se midió y se revirtió. No queda cambio de producto ni se inició otra solución. Railway sigue pendiente para cualquier candidato posterior.

**Identidad de la aceptación anterior.** El JSON `/private/tmp/inovatech-p7-railway-rebuilt-20261012.json` identifica commit `a99dd4b89d43dc5bbc116865cd8fbbf826631926`, artefacto `d0405678e3f1cb881fb4f88908bd5f6ca3fb305cfec94c50a665eb2d02635e48`, 20 sesiones, 300 s, 149 lecturas entre diez rutas y una captura/corrección/cancelación visible (201/200/200). Su base sintética tras las escrituras tenía 26 038 órdenes, 132 075 trabajos, 126 814 UP, 2 241 715 eventos de UP y 140 056 movimientos. El artefacto no registra las cuotas configuradas de los servicios ni el tamaño efectivo del pool remoto; los picos de uso de CPU no son cuotas. La sesión CLI local carece de acceso a ese proyecto. El checkout local conserva el HEAD pero incluye cambios preexistentes sin confirmar y una migración posterior: no es el mismo artefacto desplegado.

**Reproducción aislada.** `entorno-prueba.mjs` creó y retiró clones desechables de `innovatech_erp_local_test_p5_anual_compacto` para cada corrida. Su punto de partida tenía 26 036 órdenes, 132 073 trabajos, 126 814 UP, 2 241 715 eventos y 140 056 movimientos. PostgreSQL 18.6 en Docker tenía límite de 2 vCPU/3 GiB, `shared_buffers=128MB`, `work_mem=4MB` y `max_connections=100`; el pool API tenía máximo 20 conexiones. Node 22.23.3 corrió en Mac de 10 CPU/16 GiB sin cuota Railway. Ambas corridas locales usaron proceso API fresco, 20 identidades/perfiles, las mismas rutas, una escritura visible y 300 s sostenidos con pausa de 60 s por actor. La primera ronda local inició los 20 actores por corte de Producción; Railway repartió rutas iniciales. También difieren host, red/HTTPS y código local. Esta pareja A/B permite evaluar el cambio local, no reproducir completamente Railway ni atribuirle a Producción todo el RSS de la mezcla.

**Hipótesis formulada antes de editar.** «`deriveProductionUnits` construye una lista de UP hermanas por orden para todas las unidades y busca `indexOf` al materializar cada unidad sin caché; sustituir listas y búsquedas por conteo y posición por orden debería reducir CPU y asignaciones de Resumen y corte sin alterar registros, filtros, permisos, orden, resumen, frescura ni estabilidad del corte». La inspección mostró ese trabajo repetido y un perfil previo tuvo 208 muestras propias en `deriveProductionUnits`, sin aislar `indexOf`. El diff temporal sustituyó el arreglo de hermanas y `indexOf(u)+1` por `{total,posicion}` por orden; no cambió consultas ni contratos. Un test temporal cubrió 24 UP intercaladas entre dos órdenes y mezcla de unidades con y sin caché. Diff y test quedaron revertidos tras medir.

Fragmento sustantivo del diff ensayado y descartado (el incremento de posición se hacía antes del posible retorno por caché):

```diff
-for (const u of apiUnits) (porOrden[u.order_id] ||= []).push(u);
+for (const u of apiUnits) (porOrden[u.order_id] ||= {total:0,posicion:0}).total++;
 for (const u of apiUnits) {
+  const hermanas = porOrden[u.order_id];
+  const indexInOrder = ++hermanas.posicion;
   // ... rama de caché y materialización existente ...
-  indexInOrder: hermanas.indexOf(u) + 1,
-  totalInOrder: hermanas.length,
+  indexInOrder,
+  totalInOrder: hermanas.total,
 }
```

Comando idéntico en ambos casos, cambiando solo `CASO` y `RESULTADO`:

```sh
PATH=/Users/dav/.nvm/versions/node/v22.23.3/bin:$PATH ERP_COMPOSE_PROJECT=inovatech-escala-20261009 ERP_DB_PORT=55465 ERP_OIDC_PORT=58092 node dev/erp/entorno-prueba.mjs --caso CASO --sin-servidores -- node dev/erp/volumen/clonar-evidencia.mjs innovatech_erp_local_test_p5_anual_compacto dev/erp/volumen/verificar-concurrencia.mjs --resultado RESULTADO --modo mixto --rondas 1 --segundos 300 --pausa-ms 60000 --intervalo-escritura-ms 360000 --primera-fria --primero-corte-produccion --escrituras
```

Base: `CASO=p6_can_fix_base`, `RESULTADO=/private/tmp/inovatech-p6-can-fix-base-20261013.json`. Ensayo: `CASO=p6_can_fix_after`, `RESULTADO=/private/tmp/inovatech-p6-can-fix-after-20261013.json`. Ambos comandos salieron con código 1 por SLA incumplido y conservaron el JSON. Los p95 son de HTTP completo, incluida espera; con n pequeño expresan esta puerta, no una estimación estable de jornada.

| Métrica local | Antes | Ensayo |
| --- | ---: | ---: |
| Primer corte p95, n=20 | 5 721 ms | 5 028 ms |
| Primer Resumen p95, n=20 | 860 ms | 1 602 ms |
| Corte sostenido p95, n=17 | 2 527 ms | 4 456 ms |
| Resumen sostenido p95, n=17 | 1 979 ms | 2 440 ms |
| Página sostenida p95, n=17 | 105 ms | 181 ms |
| Lecturas sostenidas de todas las rutas | 151 | 152 |
| Errores HTTP inesperados / de medición | 0 / 0 | 0 / 0 |
| Escritura y visibilidad | 201/200/200; sí | 201/200/200; sí |
| RSS máximo API | 493 142 016 B | 519 307 264 B |

La primera creación bajó 693 ms en esta pareja, pero corte sostenido y Resumen empeoraron. Otras rutas variaron y la espera máxima del pool pasó de 1 779 a 4 857 ms; no se atribuye causalmente toda la diferencia al diff. La comprobación acotada del conjunto elegible contó 1 808 órdenes y 9 061 UP, máximo siete por orden: `SUM(n*(n+1)/2)` da 29 168 comparaciones lineales como cota del trabajo de `indexOf`. Esto debilita la hipótesis de un costo dominante. El corte local incumplió 2 000 ms antes y después. El fallo de RSS Railway no se reprodujo: ambos máximos locales quedaron bajo 536 870 912 B. No se demostró una mejora reproducible de la carga mixta.

Con el ensayo aplicado pasaron 5/5 pruebas puras (`node --test tests/flujo-geometria.test.mjs tests/flujo-entregadas-cache.test.mjs`) y 11/11 pruebas integradas de consultas de Producción bajo `entorno-prueba.mjs` (`node --test --test-concurrency=1 apps/api/test-erp/consultas-produccion.test.js`). Tras revertir, no se ejecutaron suites generales: la entrega solo añade este registro. `shared/flujo/motor.js` y `tests/flujo-geometria.test.mjs` quedaron sin diff; SHA-256 restaurado del motor: `26ddb7288e99bc8c268a8d80f99d93083b76bec5492bfc01d954a5a6852580cb`.
