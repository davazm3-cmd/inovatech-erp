# Jornada real de 60 minutos con el año de datos en Railway (2026-11-19)

Corrida autorizada por David el 2026-11-19 (tope de gasto 10 USD). Solo medición: no se cambió código del ERP, ni
presupuestos, ni pruebas.

| Dato | Valor |
|---|---|
| Fecha y hora | 2026-11-19, 16:18:01–17:18:50 UTC (10:18–11:18 hora del laboratorio) |
| Código de la API | `main` a6d120d (migración 227) + arnés a3f7092 (rama `docs/produccion-piloto`), sin cambios del ERP |
| Entorno | Railway, proyecto `inovatech-erp-pruebas`, entorno `rendimiento`: servicio `carga` (API + arnés, Node 22), servicio `pgcarga` (PostgreSQL 18.6) |
| Base | `innovatech_erp_local_test_vol26k_jornada`: copia nueva de `vol26k_base` (año de 26 000 órdenes), estirada al horario 8:00–20:00 (`reanclar.mjs --semanas 0 --horario 8-20`) |
| Perfil | ERP-P7-USO-REAL-PLAN.md §3: 20 sesiones con 3 sondeos de fondo por minuto, ≈339 escrituras por hora con su mezcla, `--modo mixto --primera-fria --pausa-ms 60000 --segundos 3600 --preparar-cola --diagnostico-event-loop` |
| Resultados en bruto | `/Users/dav/Documents/APPS IA/inovatech-resultados-rendimiento/2026-11-19-jornada-26k/` (fuera del repositorio) |
| Veredicto del evaluador | corrida **válida** (`validez` vacía); meta **no cumplida** (`aprobado=false`) |

## 1. Validez de la corrida

- Guarda de representatividad: la franja de la frontera de 30 días tuvo 698 órdenes contra una mediana de 614.
- Escritor: 339 escrituras planeadas, 339 lanzadas, 0 omitidas. El retraso propio del arnés tuvo un p99 máximo de 13 ms.
- La API arrancó en 8 629 ms. `--preparar-cola` publicó 879 eventos pendientes en 27.9 s antes de medir.
- Ninguna ventana de 5 minutos superó el 10 % de fallas, así que la regla de detención no se activó.

## 2. Rutas contra presupuesto

Los tiempos son de respuestas correctas. «Ventanas fuera» cuenta las ventanas de 5 minutos cuyo p95 supera el
presupuesto; «Fría» es la primera petición después del arranque, medida aparte.

| Ruta | Presupuesto | Peticiones (ok / falla / sin respuesta) | p95 | p99 | Máx | Ventanas fuera | Fría | Estado |
|---|---:|---|---:|---:|---:|---:|---:|---|
| `GET /avisos` | 2 000 | 1 200 / 0 / 0 | 958 | 1 359 | 2 437 | 0/12 | 384 | ✓ |
| `GET /finanzas/rentabilidad/ordenes` | 1 500 | 69 / 0 / 0 | 590 | 1 276 | 1 276 | 0/12 | 824 | ✓ |
| `GET /inteligencia/salud` | 2 000 | 109 / 0 / 0 | 862 | 2 989 | 4 870 | 1/12 (la 1.ª, por la fría) | 4 870 | ✓ en p95 |
| `GET /inventario/consumo-up/lista` | 2 000 | 202 / 0 / 0 | 139 | 396 | 599 | 0/12 | 55 | ✓ |
| `POST /inventario/consumo-up/lista/consultas` | 1 000 | 202 / 0 / 0 | **10 121** | 12 575 | 13 028 | 11/12 | 206 | ✗ |
| `GET /inventario/diferencias` | 4 000 | 200 / 0 / 0 | **12 168** | 12 942 | 13 324 | 11/12 | 9 582 | ✗ |
| `GET /produccion/resumen` | 2 000 | 1 404 / 0 / 0 | **17 479** | 19 729 | 23 251 | 11/12 | 3 819 | ✗ |
| `GET /produccion/tablero` (página) | 2 000 | 204 / 0 / 0 | 290 | 552 | — | 0/12 | — | ✓ |
| `POST /produccion/tablero/consultas` | 2 000 | 204 / 0 / 0 | **6 329** | 8 143 | 11 075 | 12/12 | 1 834 | ✗ |
| `GET /tablero/ordenes` (página) | 2 000 | 202 / 0 / 0 | 281 | 438 | — | 0/12 | — | ✓ |
| `POST /tablero/ordenes/consultas` | 600 | 202 / 0 / 0 | **11 057** | 12 012 | 15 061 | 12/12 | 10 677 | ✗ |
| `GET /tablero/ordenes/resumen` | 2 000 | 1 200 / 0 / 0 | 694 | 1 253 | 11 046 | 0/12 | — | ✓ |

Todos los tiempos están en ms.

**p95 por ventana de 5 minutos** de las rutas fuera de presupuesto (ventana 1 = 16:18–16:23):

| Ruta | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| resumen de producción | 19 936 | 16 844 | 19 674 | 17 682 | 4 647 | 4 061 | 721 | 2 529 | 15 442 | 15 020 | 17 558 | 8 939 |
| diferencias | 12 839 | 13 157 | 13 324 | 12 942 | 11 867 | 8 620 | 7 328 | 3 521 | 12 091 | 12 457 | 11 748 | 8 091 |
| consulta de órdenes | 12 445 | 11 105 | 11 738 | 15 061 | 10 993 | 9 027 | 10 519 | 9 038 | 10 537 | 10 982 | 10 140 | 11 228 |
| consulta del tablero | 6 816 | 8 143 | 9 262 | 11 075 | 3 619 | 4 368 | 2 050 | 2 415 | 7 664 | 5 101 | 7 464 | 5 303 |
| consulta de Consumo UP | 12 781 | 11 397 | 13 028 | 11 436 | 4 670 | 2 101 | 8 042 | 457 | 11 632 | 8 178 | 3 917 | 7 916 |

Entre las ventanas 5 y 8 (16:38–16:58) los tiempos bajan en todas las rutas a la vez y luego vuelven a subir. La
corrida no basta para decir por qué.

**Validación de contenido.** El arnés interpreta el JSON de cada respuesta; si no puede, la cuenta como falla con
estado 0, y además registra los bytes. Fuera de eso no comprueba campos por ruta. Los sondeos en frío (§6) sí comprueban
claves y filas.

## 3. Escrituras

| Tipo | Planeadas | Hechas | Errores | p95 (ms) |
|---|---:|---:|---:|---:|
| avance | 225 | 225 | 0 | 738 |
| inspección | 41 | 41 | 0 | 1 290 |
| consumo | 35 | 35 | 0 | 1 124 |
| captura | 8 | 2 | 6 (del arnés, §8) | 560 |
| aprobación | 8 | 8 | 0 | 1 888 |
| surtido | 8 | 8 | 0 | 1 454 |
| entrega | 8 | 8 | 0 | 341 |
| pago | 6 | 6 | 0 | 740 |
| **Total** | **339** | **333** | **6** | |

## 4. Memoria y event loop de la API

**Memoria (RSS, máximo de cada minuto).** Hay un solo proceso: la API y el arnés comparten el contenedor `carga`.

| Momento | Valor |
|---|---|
| Inicio (minuto 0) | 492 MB |
| Subida (minutos 1–3) | 1 899 → 2 270 → 2 675 MB |
| Meseta (minutos 3–34) | 2.70–2.88 GB |
| Recolección (minuto 35) | baja a 1 744 MB |
| Minutos 36–60 | 2.45–2.69 GB |
| Final | 2 532 MB (heap usado 1 639 MB) |
| Pico | 2 882 MB de RSS por minuto; 3.02 GB en la estadística global; heap máximo 2 415 MB |
| Métricas de Railway (`carga`) | promedio 2.76 GB, máximo 3.13 GB; CPU promedio 0.42 y máximo 1.1 vCPU |

**Tendencia:** sube durante los primeros 3 minutos, mientras se llenan los cachés, y después se mantiene plana; no
sigue subiendo. No hay tope de 1.25 GiB, por decisión de David del 2026-11-18.

**Event loop:**

- 3 499 ventanas de 1 s, con un retraso máximo de 995 ms.
- p99 por ventana: mediana 100 ms y p95 422 ms. 1 758 ventanas tuvieron un p99 mayor de 100 ms y 51, mayor de 500 ms.
- Uso del event loop (ELU): mediana 0.31 y p95 0.85.

## 5. PostgreSQL

| Medida | Valor |
|---|---|
| CPU (Railway) | promedio 1.1 vCPU, máximo 2.6 vCPU |
| Memoria (Railway) | promedio 27.9 GB, máximo 31.9 GB; casi todo es caché de páginas (`shared_buffers` 8 GB) |
| Conexiones a la base (muestra por minuto) | máximo 25 en total, 6 activas (mediana 1), 2 esperando un bloqueo |
| Pool de la API | máximo 24 conexiones, 20 por pool; 0 esperas por bloqueo según `recursos_db` |

**Familias de consultas por tiempo total.** Fuente: `pg_stat_statements`, puesto en cero justo antes de la corrida. Las
60 sentencias más costosas suman 4 047 s de ejecución en la hora.

| # | Familia | Tiempo | Parte | Llamadas | Origen |
|---|---|---:|---:|---:|---|
| 1 | **Historial de unidades de producción** (CTE `elegibles` + eventos, promedio de horas por estación, eventos por día, series de 7/30 días) | ≈2 378 s | **59 %** | 1 448 c/u | resumen de producción; `unidades` e `historial` se recalculan 1 442 veces por `coverage` |
| 2 | Diferencias de inventario (`demandas`/`base` + validación y huella de la demanda original) | ≈608 s | 15 % | 275 | `GET /inventario/diferencias` |
| 3 | Cargos de material por trabajo (`inventory_material_charges`, 2 variantes) | ≈300 s | 7 % | 638 | consulta de Consumo UP |
| 4 | Revisión vigente del trabajo (`production_work_changes`, dentro de una función) | 130 s | 3 % | 31 283 980 | varias lecturas de producción |
| 5 | Unidades del tablero (`pus`, vencimientos, lotes) | ≈162 s | 4 % | 638 | consulta del tablero |
| 6 | Avisos (lista + conteo de no leídos) | ≈132 s | 3 % | 1 200 | `GET /avisos` |
| 7 | Órdenes (lista de consulta, corte de órdenes, detalle) | ≈154 s | 4 % | 144–345 | consulta de órdenes |
| 8 | Sesiones (`UPDATE sessions … last_seen_at`) | 57 s | 1 % | 5 883 | cada petición autenticada |
| 9 | Cola de eventos (`business_events` sin publicar) | 29 s | 1 % | 1 591 | dispatcher |
| 10 | Revisión de tablas (`pg_class` con `xmin`), 2 variantes | 39 s | 1 % | 6 866 | huella de cachés |

**Domina la familia 1.** El resumen de producción reconstruye el historial completo de unidades en cada petición:
`unidades` e `historial` nunca aprovechan su caché (1 442 cálculos por el motivo `coverage`).

## 6. Arranque en frío: Salud y tablero de Producción

Cada sondeo arranca una API nueva, con las mismas opciones que la de la corrida, y hace dos vueltas:

- una primera petición fría;
- otra igual ya caliente, 2 s después.

La columna «SQL en curso» es tiempo de pared con al menos una consulta propia en curso. «CPU de la API» es la CPU de
todo el proceso durante la petición, así que incluye el calentamiento de lecturas que corre en segundo plano. Las dos
medidas se traslapan.

| Sondeo | Total | SQL en curso | Suma de SQL | Consultas | CPU de la API | Válido |
|---|---:|---:|---:|---:|---:|---|
| Salud, fría | 3 030 ms | 3 026 ms | 10 647 ms (en paralelo) | 209 | 1 071 ms | ✓ (11 592 bytes) |
| Salud, caliente | 50 ms | 21 ms | 21 ms | 19 | 8 ms | ✓ |
| Tablero, consulta fría (`POST`) | 1 790 ms | 1 168 ms | 1 168 ms | 33 | 1 062 ms | ✓ |
| Tablero, página fría (`GET`, 50 filas) | 77 ms | 51 ms | 51 ms | 7 | 53 ms | ✓ (250 894 bytes) |
| Tablero, consulta caliente | 136 ms | 42 ms | 42 ms | 29 | 137 ms | ✓ |
| Tablero, página caliente | 64 ms | 51 ms | 51 ms | 7 | 12 ms | ✓ |

- **Salud en frío está dominada por SQL.** Durante casi todo el tiempo de pared hay consultas en curso, y sus 209
  consultas suman 10.6 s porque corren en paralelo. Las más pesadas son:
  - cargos de material: 1.4 s;
  - unidades elegibles: 1.2 s;
  - unidades del tablero: 0.9 s;
  - 10 conteos de órdenes: 0.9 s.

  Caliente responde desde su caché en 50 ms.
- **El tablero en frío reparte el tiempo entre SQL y la API.** El SQL tarda 1.2 s, y la mayor parte es limpieza:
  - `DELETE FROM read_queries`: 521 ms;
  - `COMMIT`: 372 ms;
  - `DELETE` de versiones viejas del tablero: 149 ms.

  Unos 0.6 s se van en armar la respuesta en la API.
- El primer sondeo del tablero, antes de la corrida, respondió 400 porque el sondeo no enviaba `Idempotency-Key`. Es
  una falla del arnés (§8). Se corrigió el sondeo y se repitió a las 17:24 UTC contra la base ya usada por la jornada,
  con una API recién arrancada. Las cifras de la tabla son las de esa repetición.

## 7. Cachés: reconstrucciones por motivo

| Caché | Cálculos propios | Motivos de fallo | Caída al cálculo directo | Otros |
|---|---:|---|---|---|
| tablero | 689 | `key_mismatch` 392, `expired` 360, `late_commit` 1 | `time_boundary` 664, `old_snapshot` 25 | 1 042 aciertos |
| resumen de producción | 622 | `key_mismatch` 627, `expired` 258 | `time_boundary` 619 | frescura 754 |
| unidades | 1 442 | — | `coverage` 1 442 | — |
| historial | 1 442 | — | `coverage` 1 442 | — |
| consumo | 13 | — | — | 620 productores |
| diferencias | — | `key_mismatch` 273 | — | 274 productores |
| corte de órdenes | — | `key_mismatch` 512 | — | 512 productores |
| resumen de órdenes | — | `key_mismatch` 143 | — | frescura 1 196 |
| Salud | — | `key_mismatch` 11 | — | frescura 107 |

El refrescador hizo 895 refrescos, sin fallas. El refrescador de lecturas hizo 496, con 1 falla: falta de memoria
compartida (§8).

## 8. Fallas del arnés, del entorno y del ERP

**Del arnés (no son del ERP):**

1. **6 capturas con error.** El escritor de uso real pide variantes que no existen en la semilla de esta base
   («variante inexistente en la semilla: Guarda oclusal / Modelo de trabajo ×4 / Retenedor · EJEMPLO»). El evaluador las
   contó como `errores_sistema`, pero la causa son los datos del arnés.
2. **Sin `docker stats`.** En Railway no hay Docker. Con `ERP_COMPOSE_PROJECT=railway-rendimiento` el arnés omite esa
   medición, y se sustituyó por las métricas de Railway y por la muestra por minuto de `pg_stat_activity`.
3. **Primer sondeo frío del tablero con 400**, por la falta de `Idempotency-Key` (§6).
4. **Primer lanzamiento fallido** a los 22 s: un `&` en la cadena del script mandó toda la cadena al fondo y la prueba
   corrió contra una base que aún no existía. Se rehízo como `jornada-interna.sh`; el intento quedó en
   `/datos/fallida-jornada-1`.

**Del entorno de Railway:**

5. **`/dev/shm` de 62 MB en `pgcarga`.** Las consultas en paralelo fallan con `could not resize shared memory segment …
   No space left on device` (53100). Ocurrió:
   - una vez en el refrescador de lecturas (`auditoria_inventario`) durante la corrida;
   - en los sondeos;
   - en la auditoría final, que abortó con 25P02.

   Para auditar se desactivó el paralelismo solo en esa base y solo mientras corría la auditoría
   (`ALTER DATABASE … SET max_parallel_workers_per_gather=0`); después se restableció. No se revisó si el
   PostgreSQL de producción de Railway tiene el mismo límite.
6. **Volumen de `pgcarga` al 94 %** (43 de 46 GB), con las bases `vol26k_base` (8.96 GB) y `vol26k_jornada` (9.42 GB)
   y las de los escalones de ayer.

**Del ERP:**

7. **Cinco rutas fuera de presupuesto en 11 o 12 de 12 ventanas:** resumen de producción, diferencias, consulta de
   órdenes, consulta del tablero y consulta de Consumo UP (§2). El costo principal es la familia 1 (§5).
8. **La auditoría de inventario no quedó en cero después de la jornada.** La base anual, antes de la corrida, sale
   «Inventarios consistente» (0 fallas). La base de la jornada sale «Inventarios INCONSISTENTE»:
   - `TRABAJO_ENTREGADO`: 6 fallas;
   - `SOBRANTE_ENTREGADO`: 5 avisos (eran 1);
   - `COBERTURA_DUPLICADA`: 1 aviso;
   - `COSTO_ORDEN`: 8 277 avisos.

   Las 6 son reservas en estado «surtida» de OT-0014, OT-0020 y OT-0023. Esos trabajos ya tenían esas reservas
   (reservadas o surtidas) en la base. Durante la jornada, las escrituras de entrega del arnés los entregaron por la
   API a las 16:32, 16:39 y 17:17 UTC. **El ERP aceptó entregar trabajos con material surtido sin consumir**, y la
   auditoría marca justo eso. Falta decidir si debe impedirlo la entrega o resolverlo Almacén, como dice el aviso
   `SOBRANTE_ENTREGADO`.

## 9. Comparación con la jornada del 16 de octubre

`ur_jornada_1016_linux` corrió de 14:58 a 15:59 en el Mac, en Docker Linux, con PostgreSQL de 3 GiB, otra versión del
código y otra base. La comparación sirve como orientación; no son condiciones iguales.

| Medida | 16-oct | 19-nov (Railway, año de datos) |
|---|---|---|
| Resumen de producción | 416/1 404 fallas (30 %), p95 21.2 s | 0 fallas, p95 17.5 s ✗ |
| Salud | 57/109 sin respuesta (52 %) | 0 sin respuesta, p95 0.86 s ✓ |
| Resumen de órdenes | 38 errores, p95 10.0 s | 0 errores, p95 0.69 s ✓ |
| Avisos | p95 2.9 s | p95 0.96 s ✓ |
| Consultas de tablero, órdenes y Consumo UP, y Diferencias | p95 26.5–30 s | p95 6.3–12.2 s ✗ |
| Rentabilidad | p95 12.5 s | p95 0.59 s ✓ |
| Páginas de tablero, órdenes y Consumo UP | 0.3 / 0.5 / 0.4 s | 0.29 / 0.28 / 0.14 s ✓ |
| Escrituras | 333/339; aprobación p95 34.9 s, otras 2.4–8.1 s | 333/339 (las 6 del arnés); aprobación 1.9 s, otras 0.34–1.45 s |
| Memoria de la API | más de 1.25 GiB | meseta de 2.6–2.9 GB, plana |
| PostgreSQL | ≈2 núcleos, 2.6 de 3 GiB | promedio 1.1 y máximo 2.6 vCPU |
| Tablero calculado | 402 veces (358 por cambio de datos) | 689 cálculos propios (`key_mismatch` 392, `expired` 360) |
| Arranque de la API | 7.8 s | 8.6 s |

Ya no hay peticiones sin respuesta ni errores. Salud, el resumen de órdenes, los avisos, la rentabilidad y las
escrituras quedan dentro de presupuesto. Las cinco consultas pesadas siguen fuera, aunque bajaron de 2 a 4 veces.

## 10. Costo

| Concepto | Costo estimado |
|---|---:|
| Esta tarea, desde las 15:40 UTC hasta el cierre del informe | ≈0.75 USD |
| Entorno `rendimiento` desde el 2026-11-18 | ≈4.61 USD |

- Fuente: la API de uso de Railway, con los precios publicados por minuto de vCPU, de GB de RAM y de disco.
- La memoria de `pgcarga`, que es caché de páginas, es casi todo el costo.
- El entorno sigue encendido y sigue costando mientras exista. No se apagó ni se borró nada.

## 11. Volcado de la base anual

| Dato | Valor |
|---|---|
| Base volcada | `innovatech_erp_local_test_vol26k_base` |
| Comando | `pg_dump -Fc -Z 6`, versión 18.6, dentro de `pgcarga` |
| Tamaño | 676 314 729 bytes (645 MB) |
| En Railway | `/tmp/volcado/vol26k_base-20261119.dump` en `pgcarga`; disco efímero, no el volumen, que está al 94 %; se pierde si el servicio se reinicia |
| En el Mac | `/Users/dav/Documents/APPS IA/inovatech-resultados-rendimiento/volcado-vol26k_base-20261119/`, con la suma SHA-256 |
