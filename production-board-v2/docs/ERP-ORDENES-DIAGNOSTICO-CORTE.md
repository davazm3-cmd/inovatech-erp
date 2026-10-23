# Diagnóstico del corte de Órdenes

Estado al 2026-10-12: el presupuesto local de creación del listado de Órdenes (600 ms) sigue pendiente. Este documento registra evidencia causal; no acredita el SLA global de dos segundos ni una validación AWS.

## Ensayo corto y alcance

Se evaluó el producto `98e73a3fbbccbd0ef6216705302c1760d3086830`, con Node 22.23.3, pg 8.23.0 y PostgreSQL 18.6. El arnés `dev/erp/entorno-prueba.mjs` creó una copia desechable del escenario anual sintético de 26 000 órdenes. La API arrancó con calentamiento de conexiones, dispatcher y planificador habituales. PostgreSQL usó ocho CPU y 3 GiB durante el ensayo; el wrapper restituyó y verificó dos CPU y 3 GiB al terminar. El origen histórico quedó intacto y se eliminó el clon.

El protocolo fue: veinte identidades y sesiones distintas solicitan primero un corte por POST; cada una lee su primera página; una sesión de recepción captura una orden y Administración la corrige y cancela; después, las veinte sesiones vuelven a crear y leer su corte. Las respuestas de escritura fueron 201/200/200 y la cancelación quedó visible. No se cambiaron permisos ni se hicieron veinte solicitudes simultáneas de una misma sesión.

Este protocolo breve no representa la jornada aprobada de diez horas: en esa jornada, veinte sesiones realizan una acción de lectura por minuto, incluida su página, y una captura ocurre cada 360 segundos. Tampoco sustituye las primeras lecturas frías de los demás recursos. La instrumentación introduce costo y sus cifras sirven para atribuir trabajo, no para aprobar latencia.

## Resultados y causas delimitadas

Los cuarenta cortes devolvieron 201, sus páginas devolvieron 200 y no hubo errores de medición ni eventos omitidos. El p95 instrumentado fue 2 755 ms en la primera tanda y 1 098 ms después del ciclo de escritura. Un oráculo posterior, en un único cliente y una transacción REPEATABLE READ READ ONLY, comparó las 4 211 filas completas de la fuente con y sin el parser instrumental: igualdad exacta. Su EXPLAIN caliente y sin concurrencia dio 323 ms de ejecución; esta condición es distinta de la carga HTTP concurrente.

La primera tanda creó tres productores de fuente y cinco productores de presentación. La captura de VERSION muestra tres horizontes de transacciones y un mismo catálogo, funciones y guardas. **No se pudo atribuir el autor de esos commits**: la evidencia conservada no incluye un inventario suficiente de marcas por tabla y transacción. Por ello, no se concluye que sean escrituras de negocio ni un defecto del producto. La preparación de usuarios precedió al horizonte inicial, `sesion()` sólo inserta sesiones y la migración 096 excluye los recibos `consultarOrdenes`; dispatcher y planificador activos son una hipótesis pendiente de contrastar.

Después de la escritura se compartió una sola fuente y se construyeron dos presentaciones, conforme a su distinta visibilidad económica. En la ruta observada:

| Etapa | Tiempo observado |
| --- | ---: |
| SQL de la fuente del productor | 344 ms |
| Espera de la fuente | 414 ms |
| Espera de presentación compartida | 768 ms |
| Proyectar, filtrar, compactar y codificar ambas presentaciones, ejecutadas en serie | 273 ms |
| Diferencia restante entre fuente y presentación | aproximadamente 73 ms, aún sin atribuir |
| SQL de persistencia por actor observado | 149–260 ms |
| VERSION y guardas | aproximadamente 7–18 ms |
| Parser JSON de la fuente | aproximadamente 13 ms |

Los dos productores de presentación ocuparon aproximadamente 132 y 140 ms de JavaScript medido. La diferencia restante puede incluir congelación y continuación de promesas, pero la traza no lo prueba. Los seguidores esperaron el cálculo compartido; ese tiempo no es CPU propia del actor. Los intervalos SQL incluyen el tiempo hasta ejecutar el callback de Node y pueden incluir demora del event loop. Se observaron pausas globales de hasta 409 ms en la primera tanda y 373 ms después de la escritura; no se atribuyen íntegramente a PostgreSQL ni a un request específico.

La compresión síncrona por sí sola, el parser, los límites de pool y las guardas no muestran una cota segura de ahorro de 400 ms. No se propone compresión asíncrona, ampliar LRU, quitar auditorías ni compartir presentaciones entre autorizaciones diferentes a partir de esta evidencia.

## Próxima prueba causal, antes de modificar producto

En una nueva ventana exclusiva y un clon marcado, registrar las marcas `health_changes` y `unit_changes`, las transacciones de fondo y el estado de la cola antes/después de cada tanda, sin conservar pacientes ni parámetros de peticiones. Separar los cambios de preparación de los cambios operativos y verificar que el protocolo de primera lectura no resulte contaminado por la preparación del arnés. Instrumentar congelación y continuación de la presentación, manteniendo la separación económica. Comparar siempre filas y permisos completos en el mismo snapshot; aprobar un cambio sólo con ganancia reproducible y regresiones pertinentes. No hay parche de Órdenes derivado de este ensayo.

## Información completa y recuperación: evidencia separada

La orden pendiente de 400 días, el CSV completo de 26 037 filas y el piloto integrado de 1 019 objetos sintéticos ya tienen evidencia propia en [ERP-ARCHIVOS-RECUPERACION.md](ERP-ARCHIVOS-RECUPERACION.md), atribuida al producto `4b3c8cf`, no a este diagnóstico de latencia. El perfil de mil archivos de 64 KiB no representa una distribución real del laboratorio. Tras restaurar, ANALYZE y las reconstrucciones administrativas permiten el RAW canónico, mientras la guarda 101 sigue inválida y no se recertifica automáticamente.

La copia independiente, PITR, permisos e identidad en AWS, portabilidad de versiones de objetos y la recuperación operativa demostrada en cuatro horas continúan pendientes según [ERP-AWS-VALIDACION-PENDIENTE.md](ERP-AWS-VALIDACION-PENDIENTE.md). Los ensayos locales no acreditan esos compromisos.

Los drivers y las trazas de este diagnóstico son artefactos privados, fuera de Git. La CI de este documento valida el estado del repositorio; no ejecuta ni certifica nuevamente este experimento instrumental.
