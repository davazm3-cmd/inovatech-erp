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
| Salud | Mediana caliente 8 452 ms; primera lectura hasta 18,8 s | Sigue incumpliendo 2 000 ms; optimización pendiente |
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

1. Completar navegador de paginación multipágina y caso antiguo con el volumen anual;
   repetir las mediciones después del último cambio de Rentabilidad.
2. Paginación de Producción, no conformidades y retrabajos; métricas globales en servidor,
   detalle bajo demanda y eliminación de descargas completas del modelo general.
3. Llevar Salud y la creación del corte de Órdenes a sus presupuestos; verificar Diferencias,
   Rentabilidad y Consumo con concurrencia. No se han introducido precálculos nuevos de Salud.
4. Veinte identidades y sesiones, ráfagas y carga sostenida con escritura; medir espera del
   pool, CPU, memoria, conexiones, bloqueos, transferencia y p95 por recorrido.
5. Solo si lo anterior no alcanza: precálculo versionado, con invalidación, reconstrucción
   y manejo de fallos. La tolerancia a antigüedad de Salud requiere decisión de David.
6. Archivos: adaptador privado, autorizaciones, migración por manifiesto y checksum,
   copia independiente y recuperación conjunta con PostgreSQL. Retención/región siguen
   pendientes. No se ha contratado, desplegado ni migrado almacenamiento real.
7. AWS: repetir capacidad con recursos definidos. Recuperación: demostrar RPO máximo
   de 15 minutos y RTO de cuatro horas, restaurando base y objetos compatibles, antes
   de producción y según la periodicidad ya acordada. Una prueba local no acredita esto.

## Reversión del primer bloque

Antes de publicar: volver al artefacto anterior de API/web, conservando las tablas de
cortes y la función nueva. No borrar datos ni reescribir migraciones publicadas. Las tablas
temporales no son fuente de negocio. La eliminación del límite CSV y de las listas heredadas
puede aumentar recursos; conservar el diagnóstico como puerta antes de fusionar en `dev`.
No fusionar en `main` ni desplegar sin el procedimiento y autorización del repositorio.
