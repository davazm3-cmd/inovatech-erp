# Jornada real de 60 minutos con el año de datos en Railway (2026-11-19)

> **Días, horas y datos ficticios (David, 2026-12-07).** Las pruebas de carga de 26 000 órdenes parten de días, horarios y
> datos FICTICIOS: el laboratorio todavía no arranca. Lo que importa es medir la velocidad del sistema con esa carga, no el
> día de la semana ni la hora reales. Ninguna corrida se condiciona a un día hábil o a un horario real ni se invalida por
> ellos: `dev/erp/volumen/reanclar.mjs --al-reloj` desplaza la copia justo antes de medir para que «ahora» sea una mañana
> hábil de sus datos, a cualquier hora y cualquier día reales, y el arnés usa ese reloj ficticio (`reanclar.desfase_s`).
> Donde este documento diga «de miércoles a viernes», «entre 8:00 y 20:00» o «día hábil» para cuándo medir, se refiere
> al reloj ficticio de la copia, no al calendario real.

Corrida autorizada por David el 2026-11-19 (tope de gasto 10 USD). Solo medición: no se cambió código del ERP, ni
presupuestos, ni pruebas.

> **Modo degradado.** Esta medición se hizo con las cachés de `unidades` e `historial` desactivadas. El reanclaje del
> arnés invalidó su certificado (§13.1). Vale como medición del ERP después de una restauración, no de su funcionamiento
> normal. La repetición con el certificado válido está planeada en §13.3.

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

**Memoria (RSS, máximo de cada minuto).** Es la del proceso de la API solo: el arnés la arranca como proceso hijo
(`fork`, `dev/erp/volumen/verificar-concurrencia.mjs:131`) y la mide ese proceso (`api-concurrente.mjs:122`). Los dos
comparten el contenedor `carga`: la métrica de Railway del contenedor sí suma la API, el generador de carga, `socat` y
el realm falso (corregido el 2026-11-19, §13.4).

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

## 12. Diagnóstico pedido por David (2026-11-19)

Hecho con los datos ya guardados, sin correr nada nuevo en Railway salvo lo que el punto 3 y el punto 4 piden: leer el
PostgreSQL de `production` y contar las tablas de `vol26k_base`, ambos de solo lectura. No se cambió código del ERP. Las
referencias de código son de `main` a6d120d, el mismo código de la corrida.

Los contadores finales de las cachés difieren por 2 de los de §7, que se leyeron antes del cierre de la API: `unidades` e
`historial` tienen 1 444 cálculos cada una (no 1 442), y el resumen de producción tiene 624 (no 622).

### 12.1 Resumen de producción: motivos de reconstrucción

**Las 1 444 reconstrucciones de `unidades` y de `historial` son todas `coverage`.** Ninguna se debe a la frescura, a
una escritura, a una lectura exacta ni al límite de entradas. `coverage` significa que la caché no pudo comprobar que su
registro de cambios estuviera completo, así que vació sus entradas y calculó directo
(`apps/api/src/dominio/salud-cache.js`, rama `fallback.coverage`). En las 500 muestras de revisión guardadas
(`api.versiones`), las marcas `unit_changes` e `history_changes` salen con `completa=false` en 99 de 99 muestras
cada una. Eso es lo que dice `unit_change_valid()`: la huella guardada en `unit_change_state` no coincide con la actual.

**Causa probable: el reanclaje del arnés, no el ERP.**

- La huella incluye el `xmin` de la fila de `pg_trigger` del disparador de guarda `unit_changes_immutable`
  (`migrations/101_unidades_marcas_fuente.sql:147` y `:175`). La de historial hace lo mismo en la migración 100.
- `dev/erp/volumen/reanclar.mjs:107-109` hace `ALTER TABLE … DISABLE TRIGGER` y `ENABLE ALWAYS TRIGGER` sobre
  `unit_changes_immutable`, `history_changes_immutable` y `health_changes_immutable`. Eso reescribe la fila de
  `pg_trigger` y le da un `xmin` nuevo, y reanclar no vuelve a certificar la huella.
- Contraste: en los escalones de ayer, sin reanclaje, `unidades` e `historial` tuvieron 3 a 5 aciertos cada una y cero
  caídas por `coverage`.
- (Confirmado después en Railway con la consulta autorizada: §13.1.) No lo confirmé entonces con `SELECT public.unit_change_valid(), public.history_change_valid()` en `vol26k_base` y en
  `vol26k_jornada`. Sería una consulta de solo lectura en `pgcarga`, pero pediste no correr nada nuevo en Railway para
  este diagnóstico. En la copia restaurada del punto 4 no sirve: una restauración crea `oid` y `relfilenode` nuevos, así
  que la huella tampoco coincidiría.

**Consecuencia para la lectura de la corrida.** La familia 1 de §5 (59 % del SQL) es sobre todo `lista_unidades`: 1 444
ejecuciones, 1 763 s y 1.2 s en promedio. Se atribuye a estas rutas:

| Ruta | Ejecuciones |
|---|---:|
| resumen de producción | 653 |
| avance de UP | 575 |
| consumos | 71 |
| inspección | 56 |
| consulta del tablero | 31 |
| otras | 58 |

Si la causa es el reanclaje, en producción esa caché sí funcionaría, y la jornada **sobrestima** el costo del resumen y
de las escrituras de avance. La frase de §5 «reconstruye el historial completo de unidades en cada petición» vale para
esta copia, no necesariamente para producción.

**Caché propia del resumen (`resumen_produccion`, `modulos/tablero-produccion.js:34`, límite 8):**

| Motivo | Cuántas |
|---|---:|
| Producciones (`productores`) | 889 |
| · invalidada por escritura o cambio de generación (`key_mismatch`) | 629 |
| · venció el minuto de frescura (`expired`) | 259 |
| · vacía al arrancar (`empty`) | 1 |
| Cálculos propios (sin foto compartida utilizable) | 624 |
| · la foto no cubría la hora de la lectura (`time_boundary`) | 621 |
| · instantánea vieja (`old_snapshot`) | 3 |
| Lectura exacta pedida (`actualizar=1`) | 0 |
| Expulsión por el límite de 8 | 0 (no se cuenta; ver abajo) |
| Servidas de la foto fresca (`frescura`) | 754 |
| Aciertos exactos (`hit`) | 41 |
| Esperas por la reserva de otro cálculo | 455 (251 agotaron el plazo) |

- **El arnés no pide `actualizar=1`.** No aparece en `dev/erp/volumen/`; las 1 404 peticiones al resumen (1 200 sondeos
  y 204 de navegación) van sin parámetros.
- **Combinaciones de facetas: como máximo 5, contra el límite de 8.** La clave es `facetasDe(auth)`
  (`dominio/tablero-produccion.js:49-58`), que depende solo de los permisos del rol. Los 20 actores son 5 perfiles
  (`admin`, `coordinador`, `direccion`, `calidad`, `tecnico`; `verificar-concurrencia.mjs:114`), 4 actores por
  perfil, así que hay a lo sumo 5 claves. El límite de 8 nunca se alcanza y no hubo expulsiones. Si dos perfiles
  comparten facetas son menos de 5. El número exacto sale de los permisos de cada rol; no lo calculé.

### 12.2 Las 5 rutas fuera de presupuesto: SQL, armado y espera

**Con los datos guardados no se puede partir cada petición** en SQL, armado y espera. Hay dos razones:

- el arnés atribuye a la ruta solo las sentencias «fijas» (`api.sql_fijas.por_ruta`), y solo como número de
  ejecuciones, no como tiempo;
- las 20 000 sentencias con hora guardadas (`diagnostico_event_loop.sql_intervalos`) son solo las primeras 20 000 de
  164 937 y no llevan la petición.

Lo que sí se puede decir, por ruta:

| Ruta | n | Media | p95 | Suma de tiempos | SQL atribuible | Lectura |
|---|---:|---:|---:|---:|---:|---|
| resumen de producción | 1 404 | 4 286 | 17 479 | 6 018 s | ≈971 s en sentencias fijas, 797 s de ellos en `lista_unidades` | La mayor parte es espera: 455 esperas por la reserva de otro cálculo (251 agotadas) y 237 esperas a un productor, sumadas a su propio SQL |
| diferencias | 200 | 2 657 | 12 168 | 531 s | ≈558 s en su familia (`demandas`/`base`: 275 × 1.66 s; validación de la demanda original: 275 × 0.37 s) | Dominada por SQL. Hay más cálculos (275) que peticiones porque el refrescador también calcula. 66 esperas por reserva, 17 agotadas |
| consulta de órdenes | 202 | 3 151 | 11 057 | 637 s | ≈27 s en sentencias fijas; ≈154 s en la familia 7 | Solo un cuarto es SQL identificable. El resto no se puede repartir con lo guardado (96 esperas por reserva en `corte_ordenes`, 19 agotadas) |
| consulta de Consumo UP | 202 | 1 694 | 10 121 | 342 s | ≈300 s en cargos de material (familia 3) | Dominada por SQL. 41 esperas por reserva, 10 agotadas |
| consulta del tablero | 204 | 2 130 | 6 329 | 435 s | ≈66 s en sentencias fijas y ≈162 s en la familia 5 | Mezcla. En frío (§6): 1.2 s de SQL y ≈0.6 s de armado en la API |

Medias y p95 en ms. Medidas comunes a todas las rutas:

- **Espera por conexión del pool:** casi nula. 9 737 tomas de conexión, p95 0.18 ms, máximo 36 ms (`api.esperas`).
- **Armado en la API (CPU del event loop):** utilización media 33 % en ventanas de 1 s. El p95 de las ventanas es 85 %,
  y 123 de 3 499 ventanas pasaron de 90 %. El mayor retraso del event loop fue 995 ms. No dice qué ruta usó la CPU.
- **Espera por la caché:** es el tiempo que una petición espera a que otra, o el refrescador, termine el mismo cálculo.
  En el resumen de producción es la parte mayor.

Para partir cada petición hace falta repetir con `--sql-detalle` y con la ruta en cada intervalo de SQL. Eso sería otra
corrida; no se hizo.

### 12.3 Escrituras: p95 por tipo

| Tipo | n (correctas) | p95 de la petición | p95 del comando |
|---|---:|---:|---:|
| avance | 225 | 738 | 735 |
| inspección | 41 | 1 290 | 1 288 |
| consumo | 35 | 1 124 | 1 118 |
| aprobación | 8 | 1 888 | 1 619 |
| surtido | 8 | 1 454 | 1 450 |
| pago | 6 | 740 | 311 |
| captura | 2 (de 8) | 560 | 560 |
| entrega | 8 | 341 | 303 |

En ms. Con n ≤ 8 el p95 por rango más cercano es el máximo de la muestra, así que esos valores no son un percentil
estable. El p95 de escrituras cuenta solo las correctas (`aceptacion-uso-real.mjs:60`).

### 12.4 Qué valida el evaluador y de qué respuestas son los tiempos

- **Contenido:** solo que la respuesta sea JSON. `verificar-concurrencia.mjs:161` hace `JSON.parse` del cuerpo, y si
  falla registra estado 0. Además guarda los bytes. No comprueba campos, filas ni valores por ruta. Las 5 398 lecturas
  fueron JSON, 4 790 con 200 y 608 con 201, ninguna vacía. Las escrituras sí comprueban el código esperado por paso
  (`uso-real.mjs:119-121`). Los sondeos en frío comprueban claves y filas (`sondeo-frio.mjs:75-76`).
- **Tiempos de lecturas:** el p95 de cada ruta se calcula sobre **todas** las muestras, correctas o no
  (`aceptacion-uso-real.mjs:38`, `p95(xs.map(m=>m.ms))`). Las correctas se cuentan aparte (`:32`). En esta corrida da
  igual porque las 5 398 fueron 2xx. Corrección a §2: allí dice «Los tiempos son de respuestas correctas»; lo exacto es
  que son de todas las respuestas, y todas fueron correctas.
- **Tiempos de escrituras:** solo de las correctas (`aceptacion-uso-real.mjs:60`).

### 12.5 Desde dónde corrió el generador de carga

Desde **el mismo contenedor que la API**, en el servicio `carga` del entorno `rendimiento`. El arnés
(`verificar-concurrencia.mjs`) arranca la API como proceso hijo y le pide por HTTP a `127.0.0.1`, sin red de por medio.
La API llega a PostgreSQL (servicio `pgcarga`) por un túnel `socat` en `127.0.0.1:55465` hacia la red privada de Railway
(`dev/erp/railway-carga/arrancar.sh:7`). Consecuencias:

- los tiempos no incluyen la red del laboratorio ni el navegador;
- el arnés compite por la CPU del contenedor con la API, aunque su retraso propio fue bajo (p99 máximo 13 ms, §1).

### 12.6 Escalones de ayer: escrituras

**Prácticamente ninguna.** Cada escalón (5, 10, 20 y 40 usuarios) sostuvo 300 s con un intervalo de escritura de
360 000 ms, o sea **un solo ciclo de escritura**: una orden capturada, corregida y cancelada (3 comandos:
`actualizarOrden`, `cancelarOrden`, `enviarOrden`). No hubo avances, inspecciones, consumos, surtidos ni entregas. Al
ritmo de 3 comandos cada 5 minutos serían ≈36 por hora, contra ≈333 escrituras de 8 tipos en la jornada. **Sus tiempos
«en caliente» no son comparables con la jornada:** casi nada invalidaba las cachés, y además no hubo reanclaje
(§12.1), así que `unidades` e `historial` sí aprovecharon su caché.

### 12.7 Fallas por `/dev/shm` durante la tarea

Todas en el mismo lugar: el refresco en segundo plano de la **auditoría de inventario**
(`refrescador-lecturas:auditoria_inventario`), con el código 53100 al pedir un segmento de 16 MiB.

| Cuándo (UTC) | Dónde | Veces | Qué afectó |
|---|---|---:|---|
| 16:17:32–16:17:48 | API del sondeo frío de Salud | 1 | El refresco de la auditoría en esa API. El sondeo respondió 200 con contenido válido |
| 16:17:48–16:18:01 | API del sondeo frío del tablero | 1 | Igual, en esa API |
| 16:18:31–16:18:38 | API de la jornada, en el calentamiento, antes de medir | 1 | El único refresco fallido de 499 (`refrescador_lecturas.fallidos=1`). La caché `auditoria_inventario` se produjo después (7 producciones, 5 aciertos), y ninguna petición falló |
| 17:18:50 | `auditar-inventario.js` al cerrar | 1 | La auditoría abortó con 25P02 por un 53100 previo en su transacción. Se repitió sin paralelismo (§8) |
| 17:24 | API del sondeo frío repetido del tablero | 1 | El refresco de la auditoría; el sondeo respondió bien |

Los 2 eventos de las 16:17 y los 2 de las 16:18 en el registro de `pgcarga` son los de esta tabla. **Durante la hora
medida (16:18:50–17:18:50) no hubo ninguna falla por `/dev/shm`.**

### 12.8 Auditoría de inventario: qué falló y por qué la entrega lo permite

**`TRABAJO_ENTREGADO` es el único tipo con falla** (6). De las demás comprobaciones:

- 32 quedaron en 0;
- 3 son **avisos** que no quedaron en cero: `SOBRANTE_ENTREGADO` 5, `COBERTURA_DUPLICADA` 1 y `COSTO_ORDEN` 8 277.

No es cierto que «todas las demás quedaron en cero»: los avisos no se consideran fallas, pero tienen filas. Fuente:
`posterior/auditoria-sin-paralelo.txt`.

**Por qué la entrega acepta un trabajo con reservas pendientes.** Las 6 reservas están en estado **«surtida»**, no
«reservada» ni «faltante»:

- `dominio/flujo.js:320-336`: al entregar todas las UP de un trabajo, la entrega **cancela solo las reservas
  `reservada` o `faltante`** (DEF-INV-03), porque lo pendiente ya no protege nada.
- Una reserva «surtida» ya se entregó a la custodia de producción, así que la entrega no la toca. Lo que sigue asignado
  en esa custodia queda a la vista de Almacén con el aviso `inventario.custodia_sobrante` (`dominio/flujo.js:338-348`):
  «no se resuelve solo».
- `dominio/consistencia-inventario.js:249`: `TRABAJO_ENTREGADO` también falla cuando la línea de demanda del trabajo
  entregado tiene pendiente distinto de 0, es decir, lo estimado no quedó satisfecho por consumo ni por una diferencia
  aceptada. Es el caso de estas 6: se surtió material, nadie declaró el consumo y el trabajo se entregó.
- El comando de entrega (`modulos/tablero-ordenes.js:1065-1094`) no comprueba la custodia ni la línea de demanda. Por
  diseño, la entrega no espera a Inventarios.

**Ya existe una vía para resolverlo:** `POST /api/v1/inventario/material-entregado/:id/resolucion`
(`modulos/inventarios/custodia.js:185-191`, permiso `inventario.surtir`). Desde lo asignado, Almacén declara lo que había
como consumido, perdido (con motivo) o devuelto (excedente o sustitución). Es la misma lista que señala
`SOBRANTE_ENTREGADO`: los 5 avisos son de los mismos trabajos (OT-0014, OT-0020 y OT-0023, más OT-0024, que ya estaba en
la base). Declararlo consumido deja el pendiente en 0. En la devolución o la pérdida, el recibo del comando trae una
diferencia «aceptada» o «en revisión», que es la que cerraría la línea; esto no lo comprobé ejecutándolo. Para un
trabajo entregado con consumo corregido a la baja existe además el aviso `inventario.consumo_corregido` a Coordinación
(ERP-PENDIENTES §11.21). **No se cambió nada.**

### 12.9 `/dev/shm` en el PostgreSQL que sigue a `main`

Leído el 2026-11-19 con `railway ssh` al servicio `postgres18` del entorno `production`, solo lectura, sin cambiar
configuración:

| Dato | `production` / `postgres18` | `rendimiento` / `pgcarga` |
|---|---|---|
| `/dev/shm` | 64 000 000 bytes (61 MiB), 1.2 MB usados | 62 MB |
| `dynamic_shared_memory_type` | `posix` (archivo de configuración) | `posix` |
| `max_parallel_workers_per_gather` | 2 (de fábrica) | 2 |
| `max_parallel_workers` / `max_worker_processes` | 8 / 8 | |
| `min_dynamic_shared_memory` | 0 | |
| `work_mem` / `hash_mem_multiplier` | 4 MB / 2 | |
| `shared_buffers` | 160 MB | 8 GB |
| Datos | 120 MB en el volumen de 19 GB | 43 de 46 GB |
| Versión | 18.6 | 18.6 |

**Producción tiene el mismo límite.** Hoy, con 120 MB de datos, PostgreSQL casi no elige planes en paralelo. Con el año
de datos los elegirá, y fallarán igual que en `pgcarga`: la auditoría, Salud en frío y el refresco de la auditoría de
inventario. La documentación de Railway dice que el valor de fábrica es 64 MB (67 108 864 bytes); el contenedor muestra
64 000 000.

**Opciones (no se aplicó ninguna):**

| # | Opción | Cómo | Riesgo |
|---|---|---|---|
| A | **Subir `/dev/shm`** | Variable `RAILWAY_SHM_SIZE_BYTES` en el servicio `postgres18`, por ejemplo 536 870 912 (512 MiB) o 1 073 741 824 (1 GiB) | Hay que volver a desplegar el servicio para que tome la variable: la base se reinicia y el piloto queda sin servicio unos segundos o minutos (la documentación no dice si reinicia). Lo que se usa de `/dev/shm` es RAM y cuenta en la factura, pero solo mientras una consulta paralela lo ocupa. Se revierte quitando la variable. Corrige la causa sin perder paralelismo |
| B | **Quitar el paralelismo** | `max_parallel_workers_per_gather = 0` con `ALTER DATABASE` (o `ALTER ROLE` del usuario de la API), sin reiniciar; rige en las sesiones nuevas | Sin reinicio y reversible con `RESET`. Las consultas grandes pierden paralelismo y pueden tardar más: Salud en frío sumó 10.6 s de SQL en 3 s de pared gracias a él (§6). No corrige el límite, solo deja de usarlo |
| C | **Reservar memoria al arrancar** | `min_dynamic_shared_memory`, por ejemplo 256 MB | Requiere reiniciar. Reserva esa RAM siempre. Si se agota, PostgreSQL vuelve a pedir a `/dev/shm` y la falla regresa con carga alta. Alivia, no corrige |
| D | `dynamic_shared_memory_type = mmap` | Archivo de configuración y reinicio | La documentación de PostgreSQL lo desaconseja porque aumenta la E/S a disco. No recomendada |

**Recomendación:** A en una ventana acordada, con B como medida inmediata si hiciera falta antes. En ambos casos medir de
nuevo Salud en frío y la auditoría.

Fuentes:

- PostgreSQL 18, «Resource Consumption»: `dynamic_shared_memory_type`, `min_dynamic_shared_memory`, `work_mem` y
  `hash_mem_multiplier`. https://www.postgresql.org/docs/18/runtime-config-resource.html
- PostgreSQL 18, la misma página, `max_parallel_workers_per_gather`: «Setting this value to 0 disables parallel query
  execution»; «each worker process is a completely separate process…».
- Railway, PostgreSQL, «Increasing the SHM size»: «By default it is set to 64MB»; se cambia con `RAILWAY_SHM_SIZE_BYTES`
  en bytes. https://docs.railway.com/databases/postgresql
- Railway, referencia de variables, `RAILWAY_SHM_SIZE_BYTES`: «default value of 67108864 bytes (64 MB)».
  https://docs.railway.com/variables/reference

### 12.10 Restauración del volcado (punto 4): pasa

**Conteos en Railway.** Se contaron las 306 tablas de `public` en `vol26k_base`, dentro de `pgcarga`, con `count(*)`
exacto en una transacción de solo lectura. Tardó 27 s.

**Restauración local, 2026-11-19 18:42–18:43 UTC.** Se hizo cuando la sesión de la Tanda 1 dijo «libre». Un primer
intento a las 18:26 se cortó a las 18:34, cuando el Mac se reinició, y no dejó resultado.

| Paso | Resultado |
|---|---|
| sha256 del volcado leído en el contenedor | `4c8c35b2…199884`, igual al de Railway |
| `pg_restore -j 2` | salió 0, **53 s**, 0 errores en su registro |
| Tamaño de la base restaurada | 4 765 MB (en Railway ocupa 8.96 GB: allí tiene la hinchazón de la generación; aquí, índices recién creados) |
| Conteo de las 306 tablas | **iguales** a los de Railway, tabla por tabla (`diff` vacío) |
| `unit_change_valid()` / `history_change_valid()` | **`false` / `false`**. Las huellas actuales (`1cc32585…`, `913d0726…`) no coinciden con las guardadas (`139a6704…`, `dc5ab7a6…`) |
| Total, del arranque al borrado del contenedor | 54 s más el arranque de PostgreSQL |

Cómo se hizo:
- **Lugar.** No se usó el clúster del arnés: `dev/compose.erp-aislado.yml` guarda sus datos en `tmpfs` y no cabe una
  base de este tamaño. Se usó un contenedor propio y desechable `postgres:18.6` (misma imagen fijada por digest), con
  2.5 GB de memoria, 512 MB de `/dev/shm` y un volumen anónimo. El volcado se montó en solo lectura. Al terminar se
  borraron el contenedor y su volumen.
- **Roles y permisos.** Se crearon antes los roles `innovatech_owner` e `innovatech_api` y se restauró con dueños y
  permisos, como pide §4.8 de `ERP-PRODUCCION.md`.
- **El tiempo es optimista.** El contenedor corrió con `fsync`, `synchronous_commit` y `full_page_writes` apagados. Una
  restauración real, con escritura segura y en otra máquina, tardará más; este número no acredita el objetivo de
  restaurar en 4 h.
- **Resultados.** Están en
  `/Users/dav/Documents/APPS IA/inovatech-resultados-rendimiento/volcado-vol26k_base-20261119/restauracion-local/`
  (`salida.txt`, `pg_restore.log`, `conteos-local.txt`, `diferencias.txt`, `huella-y-costo.txt`).

**Lo que dice la huella restaurada:** una restauración deja las cachés de `unidades` e `historial` en modo degradado.
Es el mismo modo que tuvo la jornada (§13.1). En la copia restaurada nadie reancló ni tocó un disparador: basta con
restaurar.

## 13. Segunda ronda de respuestas de David (2026-11-19)

### 13.1 Causa confirmada en Railway: el reanclaje invalida el certificado

David autorizó **una** consulta de solo lectura en `pgcarga` (`vol26k_jornada`, la base que usó la API).
- **Primer intento.** Falló por un error de tipos en el propio SQL (`text || "char"`): la transacción de solo lectura
  abortó sin leer nada.
- **Segundo intento.** Con el tipo corregido, la misma consulta, en `BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY`.

Las cuatro condiciones de `salud-cache.js:256`:

| Condición | Resultado |
|---|---|
| aislamiento | `repeatable read`, bien |
| `completa` | **falla**. La cobertura de las tablas fuente está bien (`true`), pero `completa` también exige `unit_change_valid()` (`salud-cache.js:100`) y da `false`. Historial, igual con `history_change_valid()` (`:69`) |
| `guarda` | presente y `enabled=A`, bien |
| registro válido | `true`, bien |

Las huellas y los `xmin` que se leyeron:

| Dato | Unidades | Historial |
|---|---|---|
| Huella guardada (`*_change_state`) | `139a6704599911b653e01a27c2a623ca` | `dc5ab7a6bc7642409834330a0b2f59ea` |
| Huella actual | `b2d2f71f52a18fe6744d80f57f65d774` | `799d99811450eff0857187b59ee85c98` |
| `xmin` de la fila del certificado | 769 (migraciones) | 769 |
| `xmin` de los disparadores fuente (máximo) | 769 | — |
| `xmin` de la guarda | **4175261** | **4175261** |

- **Las tres guardas cambiaron en una sola transacción.** `unit_changes_immutable`, `history_changes_immutable` y
  `health_changes_immutable` tienen el mismo `xmin` 4175261, posterior al del certificado: es la de
  `reanclar.mjs:107-109`.
- **La huella guardada es la misma que la de la copia restaurada** (§12.10). La base anual estaba certificada, porque los
  escalones tuvieron aciertos, y el reanclaje rompió el certificado.
- **Confirmado:** las 1 444 reconstrucciones por `coverage` de §12.1 se deben al arnés. La jornada midió el ERP en modo
  degradado. Tras una restauración, el ERP queda en ese mismo modo (§12.10).

### 13.2 Cómo se vuelve a certificar, qué rompe la huella, si se ve y en qué cachés

**a. Quién vuelve a certificar después de restaurar: nadie, y es a propósito.**
- **Comandos.** Ningún comando de la aplicación ni del arnés escribe `unit_change_state` o `history_change_state`. Solo lo
  hacen las migraciones que tocan las tablas fuente, al final, como dueño, con
  `UPDATE public.unit_change_state SET fingerprint=public.unit_change_fingerprint()`: la 186 (`186_captura_recertificar_marcas.sql:22-25`)
  y después las 190, 191, 192, 194, 199, 217, 218, 219 y 220. Fuera de las migraciones solo lo hace una prueba
  (`apps/api/test-erp/unidades-fuente.test.js:12`).
- **Por qué no es automático.** `docs/ERP-ARCHIVOS-RECUPERACION.md:9-23` lo decide así: el ensayo de recuperación
  «no renueva automáticamente `unit_change_state`: la huella anterior debe seguir inválida». Revalidar queda como
  «paso posterior explícito» del dueño, que debe «comparar definiciones contra un artefacto confiable del código
  conocido». **Ese paso no tiene comando ni procedimiento escrito.**
- **Los procedimientos de restauración no lo mencionan.** Ni el de producción (`docs/ERP-PRODUCCION.md` §4.8,
  líneas 239-262) ni `npm run erp:restaurar` (`dev/erp/restaurar.mjs`).
- **El migrador no lo revisa.** Comprueba que la guarda exista y esté activa (`src/privilegios/101_unidades_marcas_fuente.js`),
  no el certificado.
- **Consecuencia.** Después de restaurar, Producción › Unidades e Historial funcionan con datos correctos, pero sin caché,
  hasta que se aplique la siguiente migración que vuelva a certificar.

**b. Qué operaciones cambian la huella.** La huella (`101_unidades_marcas_fuente.sql:135-176`; la de historial en la
100) junta tres cosas:
- de las 36 tablas fuente, de `unit_changes` y de `unit_change_state`: `oid`, `relfilenode` y columnas; de las dos
  últimas, además, su ACL y sus restricciones;
- de los disparadores y de la guarda: el `xmin` de su fila;
- las definiciones de los índices y de las 4 funciones, con su `oid` y su `xmin`.

Si además falla una condición de forma (un disparador desactivado, un permiso de escritura para `innovatech_api`), la
huella da `NULL` y no coincide.

| Operación | ¿Invalida? | Por qué |
|---|---|---|
| `pg_dump` / `pg_restore` (respaldo lógico) | **Sí** | `oid`, `relfilenode` y `xmin` nuevos. Medido en §12.10 |
| Pasar a otro servidor con volcado lógico, o `pg_upgrade` de versión | **Sí** | Lo mismo: `pg_upgrade` vuelve a crear el catálogo, así que los disparadores y funciones tienen `xmin` nuevos |
| `VACUUM FULL`, `CLUSTER`, `TRUNCATE` o `ALTER TABLE` que reescriba una tabla fuente, `unit_changes` o el estado | **Sí** | `relfilenode` nuevo |
| `ALTER TABLE … DISABLE/ENABLE TRIGGER`, recrear o renombrar un disparador fuente o la guarda | **Sí** | `xmin` nuevo en `pg_trigger`. Es el caso del reanclaje |
| `CREATE OR REPLACE` de una de las 4 funciones | **Sí** | `xmin` nuevo |
| Agregar o cambiar columnas de una tabla fuente, o cambiar los permisos de `unit_changes` o del estado | **Sí** | Por eso las migraciones vuelven a certificar |
| `VACUUM` normal, `ANALYZE`, `REINDEX` | No | No cambian `relfilenode` de la tabla, ni las definiciones, ni el `xmin` del catálogo |
| Reiniciar PostgreSQL | No | Medido en `ERP-ARCHIVOS-RECUPERACION.md:40-44`: la huella sigue válida y solo cambia la época de las marcas |
| Réplica física, failover o recuperación a un instante (PITR) | No, por diseño | Es el mismo catálogo copiado bloque a bloque. No lo probé |
| `CREATE DATABASE … TEMPLATE` (clonar del arnés) | No | Copia los archivos con sus `oid`. Por eso los escalones sí tuvieron caché |

**c. ¿Se ve el modo degradado? No.**
- **Salud del dato** no consulta `unit_change_valid()` ni `history_change_valid()`: solo las usa la caché
  (`salud-cache.js:69,100`).
- **Bitácora.** La caída por `coverage` (`salud-cache.js:256-257`) no escribe nada.
- **Aviso.** No genera ninguno.
- **Dónde sí queda.** En contadores en memoria (`estadisticasCache`, `salud-cache.js:138`) que solo lee el arnés
  (`dev/erp/volumen/api-concurrente.mjs:8`), y en la traza de fases cuando se activa `P7_PHASE_TRACE=1`. El usuario solo
  nota que Producción › Unidades, Historial y el resumen de producción son más lentos.

**d. Las otras cachés de lectura.** Las 14 cachés usan el mismo mecanismo (`crearCacheLectura`), pero solo `unidades` y
`historial` (`modulos/produccion.js:177,297`) dependen de un certificado.
- **Las otras 12 usan la fuente `global`.** Entre ellas: corte, fuente y resumen de órdenes; diferencias; consumo;
  auditoría de inventario; resumen de producción; tablero; Salud.
- **Su condición es solo de forma.** Que las tablas tengan `health_record_change` activo y que la guarda exista. El `xmin`
  de la guarda entra en la clave, así que tras reanclar o restaurar solo cambia la clave una vez y la caché vuelve a
  funcionar.
- **No se degradan por restaurar.** Pero el resumen de producción cuelga del historial de unidades, que sí se degrada.

### 13.3 Repetición de la jornada: lo que cambiaría en el arnés (espera el OK de David)

No se ha cambiado nada ni se ha corrido nada. Todo es del arnés (`dev/erp`); no se toca código del ERP.

| # | Cambio | Detalle | Riesgo o costo |
|---|---|---|---|
| a | **No romper el certificado** | `reanclar.mjs` deja de desactivar y reactivar las guardas y conserva las marcas que sus `UPDATE` generan, en lugar de borrarlas (líneas 104-110). Antes de medir, el arnés exige `unit_change_valid()` y `history_change_valid()` en `true` y se detiene si no. No se escribe la huella a mano | Quedan unas 285 000 marcas de una sola transacción, la del reanclaje (órdenes, trabajos y unidades). La consulta de versión las filtra por transacción; los sondeos en frío dirán si cuestan. Si costaran, la alternativa es reiniciar `pgcarga` después de reanclar: las marcas pasan a otra época, pero requiere tu OK para reiniciar el servicio |
| b | **Generador en un servicio aparte** | Un servicio `generador` nuevo en `rendimiento`, con la misma imagen. La API sigue sola en `carga` y escucha en la red privada (`::`) en lugar de `127.0.0.1`. El arnés gana un modo «API remota»: sin `fork`, con los contadores y la memoria pedidos por HTTP privado | Es un recurso nuevo en Railway: requiere tu autorización. Cuesta poco (unos 0.3 GB y menos de 0.5 vCPU durante unas 2 h). Agrega la latencia de la red privada, que es lo realista |
| c | **Memoria de la API cada minuto** | Ya se mide por minuto en el proceso de la API (§4). Agregaría el heap, el `external` y el RSS del generador por separado, para que nadie los sume | Ninguno |
| d | **Validar el contenido** | Por ruta, una comprobación de forma: campos obligatorios, listas no vacías donde la copia tiene datos y laboratorio correcto. Una de cada 10 respuestas se compara contra la base en solo lectura: totales de la consulta de órdenes, conteo del tablero y de las diferencias. Una respuesta 200 con contenido mal contaría como error | Las comparaciones son consultas extra a la base, fuera de la medición. Se cuentan aparte |
| e | **Variantes de captura reales** | El escritor pedía «Guarda oclusal», «Retenedor» y «Modelo de trabajo», que la migración 218 quitó (§8). Las leería de la base al arrancar: las variantes activas del catálogo sembrado, como «Corona de zirconio», «Puente metal-cerámica», «Prótesis híbrida», «Rebase de prótesis», etc. Así no vuelven a desfasarse | Ninguno |
| f | **Muestras suficientes por tipo** | La hora medida se queda igual para poder comparar. Después vendría una fase de muestras de 30 min, con las mismas 20 sesiones leyendo y los tipos raros a ritmo fijo, hasta llegar a 40 muestras de cada uno. Su p95 se informa aparte | La fase de muestras escribe unas 5 veces más que el ritmo real de esos tipos: sus tiempos son con algo más de carga que la real. Antes de correr hay que comprobar que la copia tenga candidatos suficientes (órdenes en revisión, trabajos por entregar, pagos) |
| g | **Tiempo por petición** | Con `P7_PHASE_TRACE=1` en la API, cada petición de las 5 rutas registra su SQL (`queryMeasured`: espera del pool e ida y vuelta) y su pared. Armado = pared − SQL − espera, por petición, con p50 y p95 | La traza escribe una línea por fase. Mediría su costo en el sondeo en frío; si sube más del 5 % el p50, se trazaría solo 1 de cada N peticiones |
| h | **Motivo de cada reconstrucción** | Se queda como hoy (`estadisticasCache`), con el corte al inicio y al final de la hora | Ninguno |

**Muestras por tipo en la repetición (f):**

| Tipo | Hora medida (como hoy) | Fase de muestras | Total |
|---|---:|---:|---:|
| avance | 225 | — | 225 |
| inspección | 41 | — | 41 |
| consumo | 35 | 5 | 40 |
| captura | 8 (ahora sin errores del arnés) | 32 | 40 |
| aprobación | 8 | 32 | 40 |
| surtido | 8 | 32 | 40 |
| entrega | 8 | 32 | 40 |
| pago | 6 | 34 | 40 |

Con 40 muestras, el p95 es el valor 38.º. Es una estimación todavía gruesa, pero ya no depende de una sola petición
lenta. Con 8 muestras, como hoy, el «p95» es el máximo.

**Costo de la repetición:** parecido al de hoy (la tarea de hoy costó ≈0.75 USD; el entorno encendido, ≈4.61 USD desde el 2026-11-18), más la fase de 30 min y el servicio `generador`.

**Los resultados de hoy se conservan, etiquetados como «modo degradado».** Valen como medición del ERP después de una
restauración: las cachés de unidades e historial no funcionan y el resto sí. Así quedan señalados en este informe y en
`/Users/dav/Documents/APPS IA/inovatech-resultados-rendimiento/2026-11-19-jornada-26k/MODO-DEGRADADO.md`.

### 13.4 Avisos de la auditoría y memoria

**Los dos avisos ya estaban en la base antes de la jornada, con la misma cifra.** La auditoría de `vol26k_base`
(`posterior/auditoria-base.txt`) da `COBERTURA_DUPLICADA` 1 y `COSTO_ORDEN` 8 277, iguales a las de después de la
jornada. La jornada no agregó ninguno.

- **`COBERTURA_DUPLICADA` (1): es un ejemplo sembrado a propósito.**
  - **Qué significa.** Se aceptó una diferencia de menor consumo y después un consumo posterior cubrió parte de lo
    aceptado: la aceptación queda contradicha en esa cantidad. Qué hacer con eso es la decisión D25, todavía abierta
    (`dominio/consistencia-inventario.js:175-180`).
  - **Dónde.** OT-0032, trabajo 1, SKU-PORC-OPACA: aceptado 2, cubierto después 1.
  - **Quién lo crea.** La semilla `apps/api/src/semillas/055_inventarios.js`:
    - el comentario de las líneas 45-48 lo declara como el caso de «cobertura duplicada»;
    - el plan de las líneas 711-722 lo programa en este orden: consumo (`consumir`); sobrante devuelto al almacén
      (`devolverUp`, motivo excedente); diferencia de menor consumo aceptada (`diferencia` → `aceptarDiferencia`, con el
      cierre de la línea); y al final `consumirDirecto` de 1 g más, con la constancia de quien consume (`cubre: true`).
  - **Cuándo.** Todo ocurre mientras la unidad está en el nodo del material (al 0 %, 30 %, 60 % y 80 % de su estancia).
    Es la semilla de ejemplo, anterior al volumen generado. Su `COBERTURA_DUPLICADA_SIN_CONSTANCIA` está en 0, como
    debe.
- **`COSTO_ORDEN` (8 277): lo provoca el reparto de fechas de los datos sintéticos, no el ERP.**
  - **Qué significa.** El promedio ponderado se calculó en el orden en que se registraron los movimientos (`seq`), pero
    sus `created_at` no siguen ese orden en 8 277 casos (`consistencia-inventario.js:302-307`). Es un aviso: el costo es
    coherente con el orden de registro.
  - **Medido en la copia restaurada:** las fechas van del 2025-11-20 13:59:59 al 2026-11-18 18:33; el atraso mediano es
    de 257 s y el máximo de 362 días.
  - **El máximo de 362 días.** `repartir.sql` lleva el año generado hacia atrás, pero no mueve lo que es anterior a `t0`
    (comentario inicial y líneas 32-47). Los movimientos de la semilla de ejemplo, registrados antes en `seq`, conservan la
    fecha del día en que se generó la base. Por eso quedan «después» de casi todo el año.
  - **El atraso de minutos.** `generar.mjs` usa 8 procesos a la vez, cuyos movimientos se registran en un orden un poco
    distinto al de sus horas. El reparto estira unas horas de generación a un año, y esos milisegundos se vuelven minutos.
  - Sin un caso así en datos reales, no hay nada que corregir en el ERP. Sí conviene que el generador no lo produzca, para
    que la auditoría de una copia sintética quede limpia; es un cambio del arnés y no se hizo.
- **La memoria de 3.0 GB no incluye al generador.** El RSS por minuto (2.88 GB de pico) y los 3.02 GB de la estadística
  global se midieron dentro del proceso de la API, un hijo aparte (§4, corregido). El generador no entra. Los 3.13 GB de
  Railway son del contenedor entero: API, generador, `socat` y el realm falso. La diferencia (unos 0.1 GB) es lo más que
  pesan juntos el generador y los dos auxiliares.

### 13.5 Encargos pasados a la sesión de la Tanda 1

La sesión de la Tanda 1 registró los dos encargos en su rama `docs/decision-clinicas-volumen`, commit local `a6dbc86`,
sin push. Este informe no edita esos archivos:
- **Fila INV-49** en `docs/PREGUNTAS-LABORATORIO.md` (§4 Inventario › Abiertas), con el texto que aprobó David.
- **Paso 15 de `ERP-LISTA-ARRANQUE.md`: memoria compartida de PostgreSQL.** David eligió la opción A
  (`RAILWAY_SHM_SIZE_BYTES`). Se aplicará en el próximo despliegue que él autorice; ahora no se aplicó nada.

**Estado de Railway:** el entorno `rendimiento` sigue encendido y se queda así hasta repetir la jornada (David,
2026-11-19). No se ha apagado ni borrado nada. No se empezó la corrección del resumen de producción.
