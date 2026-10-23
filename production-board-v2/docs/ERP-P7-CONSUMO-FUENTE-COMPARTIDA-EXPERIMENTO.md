# P7: fuente compartida de Consumo por UP — experimento descartado

Fecha: 2026-10-12. Base: `9a830aef87220b468fae514d98f54ca7237d2260` (rama de coordinación desde `origin/dev`). No se integra cambio de producto.

## Hipótesis y cambio ensayado

`consumoPorUP` conserva una respuesta final por filtro y visibilidad de costos. Su consulta de UP no usa la visibilidad ni el método. Un caché MVCC interno de esa fuente, anterior al cálculo de cargos, podría compartir una lectura de aproximadamente 300 ms entre productores de dos perfiles después de una mutación. El cambio ensayado añadió `leerFuenteConsumo` con una entrada, la misma frontera de tiempo y la guardia de `crearCacheLectura`; no alteró el SQL, JSON, permisos, paginación, corte de cinco minutos ni aislamiento `REPEATABLE READ`. Diff de producto ensayado: SHA-256 `782ecef34ebf83ef225724220a6ad40507f25d20b80e451855f5a764069f1ac6`.

El perfil previo de 20 cortes mostró dos productores de Consumo: la consulta de UP tardó 298 y 301 ms; la de cargos, 520 y 399 ms. Los demás lectores esperaron el productor compartido. Se esperaba ahorrar una de esas consultas solo si dos productores tenían igual fuente, instantánea y filtro. El caché agregado retiene también el árbol de UP, por lo que podía empeorar memoria.

## Protocolo

Tres clones desechables de la misma base anual sintética `innovatech_erp_local_test_p5_anual_compacto`, en la instancia exclusiva `inovatech-escala-20261009`, con `entorno-prueba.mjs` y `clonar-evidencia.mjs`. A1 y A2 ejecutaron exactamente el commit base; B ejecutó ese commit con el diff de producto anterior. Cada réplica arrancó API nueva, preparó cola, hizo una ronda fría con 20 sesiones y midió 60 s mixtos con pausa de 10 s y una escritura de captura, corrección y cancelación al inicio. Los tres destinos fueron eliminados por el arnés. No se consultó ni modificó la base de trabajo.

Node `22.23.3`, `pg` `8.23.0`, PostgreSQL 18. La regla de instantánea de `REPEATABLE READ` y el reloj de transacción se contrastaron con [PostgreSQL 18](https://www.postgresql.org/docs/18/transaction-iso.html) y [funciones de fecha y hora](https://www.postgresql.org/docs/18/functions-datetime.html) mediante Context7. La prueba API focal en clon pequeño pasó 3/3: dos perfiles concurrentes tras una mutación, paridad de primera página con la lectura completa, ocultamiento de costos y dueño del corte. Los tres ensayos anuales registraron 0 errores de medición y 0 errores HTTP en la primera ronda. El verificador devolvió código 1 por presupuestos incumplidos; los informes son válidos para comparar esta hipótesis, no acreditan la aceptación de 300 s.

| Métrica | A1 control | B fuente compartida | A2 control |
| --- | ---: | ---: | ---: |
| Consumo frío p95, ms (20 cortes) | 825 | 1073 | 1742 |
| Consumo sostenido p95, ms | 2439 (23) | 3696 (26) | 2637 (22) |
| RSS máximo API, MiB | 636 | 554 | 552 |
| Consultas SQL que leen UP, número | 12 | 16 | 18 |
| Tiempo acumulado de esas consultas, ms | 5631 | 8108 | 7348 |
| Inserciones `read_query_items`, número | 120 | 126 | 119 |
| Tiempo acumulado de inserción, ms | 12179 | 13574 | 17740 |

Fuentes privadas de evidencia: `/private/tmp/inovatech-p7-cons-fuente-a1.json`, `/private/tmp/inovatech-p7-cons-fuente-b.json` y `/private/tmp/inovatech-p7-cons-fuente-a2.json`. Los conteos SQL incluyen todas las peticiones de cada réplica, no solo la segunda oleada; el número sostenido de cortes tampoco fue idéntico. El RSS varió 84 MiB entre los dos controles, de modo que la cifra menor de B no demuestra ahorro de memoria. La ronda fría del control varió 917 ms entre A1 y A2. Las medidas no permiten atribuir una mejora de latencia al cambio ni una reducción estable de las consultas de UP o de las escrituras de cortes.

## Decisión

Descartar la fuente cacheada. El protocolo de aceptación usa los roles admin, coordinación, dirección, calidad y técnico; estos roles propuestos no traen `inventario.costos`, de modo que el segundo perfil de costos del supuesto ahorro no aparece de forma estable en esta carga. La entrada adicional mantiene objetos grandes y aumenta el trabajo de congelación; no hay mejora reproducible que compense ese costo. Una optimización posterior debe perfilar la segunda oleada sincronizada entre módulos y demostrar menor p95 **y** RSS en el mismo protocolo antes de integración. El costo de `read_query_items` (119–126 inserciones por réplica) y los productores SQL de UP/cargos siguen siendo superficies de investigación, sin cambiar permisos ni la instantánea para compartir bloques privados.
