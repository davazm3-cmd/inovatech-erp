# P7 · Opción A · Sprint 0: consolidar y medir — informe

> **Nota (2026-11-26):** las cifras de memoria de este documento (512 MiB, 1,25 GiB, `VmHWM` como puerta) son
> históricas. Desde el 2026-11-18 no hay tope de memoria ni de CPU: la memoria se mide e informa, no reprueba (David;
> D-A3 en [ERP-DECISIONES-PENDIENTES.md](ERP-DECISIONES-PENDIENTES.md)).

Plan: [ERP-P7-PLAN-OPCION-A.md](ERP-P7-PLAN-OPCION-A.md) §3 «Sprint 0». Decisiones: `ERP-DECISIONES-PENDIENTES.md` §4.14.
Rama `feat/p7-version-compartida`, worktree `/private/tmp/inovatech-p7-railway`. Evidencia pesada (JSON de corridas,
perfiles) fuera del repositorio, en `../lab-inovatech-archivo/_analisis/p7-diagnostico-20261014/sprint-0/`.

Convención: cada medición se registra como **aprobada**, **fallida**, **omitida** (decisión) o **no ejecutada** (impedimento),
con su hora de inicio y fin en hora local (CST). Ninguna otra sesión usa el contenedor de pruebas durante una corrida.

## Día 1 · Consolidación, decisiones y continuidad (2026-10-14)

**Estado de partida verificado (19:12):** worktree `feat/p7-railway-20261012` en a99dd4b con 22 archivos modificados y 90 sin
seguimiento; worktree de Codex (`feat/production-generation-cut-20261014`, mismo a99dd4b) con 15 modificados y 45 sin
seguimiento, última edición a las 13:06 (arnés) y proceso `codex` abierto pero inactivo, con cwd en el checkout `dev`;
seis archivos compartidos ya divergían (`consultas-lectura.js`, `dominio/tablero-produccion.js`, `modulos/produccion.js`,
`modulos/tablero-produccion.js`, `api-concurrente.mjs`, `verificar-concurrencia.mjs`). Codex **no** commiteó su candidato;
el plan lo pedía antes del día 1. Mitigación aplicada: respaldo completo de los dos árboles (parche de lo rastreado y tar
de lo no rastreado) en `../lab-inovatech-archivo/_analisis/p7-diagnostico-20261014/resguardo-worktrees-20261014/`, y A no
vuelve a tocar el worktree de Codex. Mientras Codex siga abierto, el riesgo de edición concurrente lo acota que A trabaja en
otro worktree y otra rama; la coordinación sigue pendiente de David.

**Retiro del candidato del árbol de A (19:20).** Borrados (copias idénticas en el worktree de Codex y en el respaldo):
migración 102 y `privilegios/102`, los diez `dominio/proyeccion-produccion-*.js`, `consultas-lectura-resolver.test.js`,
`proyeccion-produccion-{certificado,inicio,resumen}.test.js`, `puro-commands-hook.test.js`,
`salud-cache-tablas-internas.test.js` (exige las tablas de la 102), `p6-production-ab.mjs`, `p6-production-vector-plan.mjs`,
`p6-cut-request-diagnostic.mjs`, `p6-cut-analyze.mjs`. Revertidos por completo: `commands.js` (gancho previo al COMMIT) y
`consultas-lectura.js` (vector). Recortados conservando solo trazas: `dominio/tablero-produccion.js`
(`unidadesElegiblesBajoDemanda`), `modulos/produccion.js` (`leerUnidadesElegiblesDeOrden`), `modulos/tablero-produccion.js`
(ramas `proyeccionProduccion`), `salud-cache.js` (exclusión de tablas de la 102 en la huella: fuera, no «inocua
documentada»), `p7-phase-trace.js` (fases `resumen_publicado` y `guardar_consulta_vector`), `api-concurrente.mjs`
(`--p6-production-on/off` → `--sql-detalle`). Se retira la prueba «lector vectorial» de `p7-phase-trace.test.mjs` porque
afirma una función del candidato; no se desactiva ninguna otra prueba. `git status --porcelain` tras los commits: vacío.

**Commits (rama nueva sobre a99dd4b; sin push):**

| Commit | Contenido | gitleaks |
|---|---|---|
| 2eb6a9e | `fix(cache)`: cupo que no expulsa productores activos; traza `motivoMiss`; `salud-trace.js`; pruebas | sin hallazgos |
| bbf156b | `feat(diagnostico)`: trazas por fase (`P7_PHASE_TRACE=1`), `queryMeasured`, `sinImportesUnidades`, `ordenes-hechos.js`; pruebas | sin hallazgos |
| 39e00a2 | `chore(resguardo)`: `Dockerfile.api`, `deploy/`, `DB_SSL_CA`, cadencia fija mixta, Railway y documentos P6 | sin hallazgos |
| f7f7b65 | `chore(volumen)`: sondas y notas P6 del 13 de octubre (solo diagnóstico) | sin hallazgos |
| (día 1, final) | `docs(p7)`: plan, §4.14 y este informe | sin hallazgos |

**Verificación del día 1:**
- `npm test` (Node 22.23.3): 298 aprobadas, 0 fallidas (tras retirar la prueba del lector vectorial, 299 → 298).
- `npm run test:api` (arnés aislado sobre la pila `inovatech-escala-20261009`, base `innovatech_erp_local_test_api`, 19:25–19:31): 1 000 aprobadas, 0 fallidas, 0 omitidas; incluye las tres pruebas nuevas de caché y la de filas sin importes.
- `npm run lint`, `npm run build`, `test:db-isolation`: no ejecutadas el día 1 (sin migración ni cambio web); se ejecutan al cierre del sprint.

**Decisiones registradas:** §4.14 de `ERP-DECISIONES-PENDIENTES.md` con D-A1..D-A9. Autorizaciones derivadas de «adelante con
el plan, impleméntalo» (D-A5a, D-A5b, D-A5d), con su alcance y sus límites explícitos (sin push, PR, despliegues ni Railway).

**Entorno medido el día 1:** Mac M5 de 10 núcleos y 16 GiB; Docker Desktop con 10 CPU y 8 GiB; disco de datos al 96 %
(19 GiB libres; `Docker.raw` 183 GiB reales); contenedor `inovatech-escala-20261009-postgres-1` con 2 vCPU, 3 GiB, PostgreSQL
18.6, `shared_buffers` 128 MB, `work_mem` 4 MB, `effective_cache_size` 4 GB, `jit` on; 50 bases y 118 GB, todas sin conexiones
salvo `postgres`; copia anual `innovatech_erp_local_test_p5_anual26000` (7 140 MB).

## Día 2 · Arnés mínimo, configuración y línea base B0

**Arnés (solo diagnóstico; la puerta `aceptacion-cinco-minutos.mjs` no cambia):**
- `--solo-rutas produccion`: los 20 actores ejecutan por turno la cadena Resumen → POST corte → GET página con cadencia fija de `--pausa-ms` (atraso máximo 5 s); la puerta mixta no se evalúa en este modo.
- `--escritura-en-ms N`: el primer ciclo de escritura empieza en t₀+N; cada escritura registra `commits_ms` (fin de cada comando) y el informe calcula `distancia_a_oleada_ms` hasta el primer inicio de la oleada siguiente.
- `--escritura-up`: el ciclo es un avance de UP (técnico sembrado) sobre una UP en flujo fuera de Calidad con nodo siguiente (3 129 elegibles en la copia anual); marca `unit_changes`.
- Informe: `sostenida.oleadas` (por oleada y ruta: `n`, p95, máximo, simultáneas, errores; ELU media y retraso p95 del event loop alineados al reloj del padre; lecturas post-escritura), `valles` (pico de heap de la ventana, heap tras `gc()`, transitorio, delta de contadores de caché por valle), `cache_rondas` y `api.cache` (contadores por caché: `productores` cuenta solo los fallos que pueblan la caché; `calculos_propios` las construcciones en la petición por `fallback.*`; `hit`/`wait`; `miss.{empty,key_mismatch,expired,late_commit}`; `fallback.{old_snapshot,time_boundary,coverage,no_disponible}`; un `hit`/`wait` no garantiza servicio desde caché si después cruza una frontera temporal), `api.sql_fijas` (huella de catálogo, lista de unidades, pendientes sin UP, procesadas hoy, límites de vigencia, reloj, comprobación de commit tardío, INSERT de páginas/consulta/versión, conteos de auditoría, unidades de Consumo, corte de Órdenes, proyección válida), `operaciones_en_ventana` (comandos por nombre y estado desde el inicio del arnés) además de `causas_marcas` por `xmin`.
- Hijo de la API con `--expose-gc` siempre; `gc()` solo en los valles (t = inicio de oleada + 75 % del intervalo).
- `corte-aislado.mjs`: cadena Resumen → corte → página a concurrencia 1, tres arranques fríos y tres repeticiones calientes, con trazas de fase.
- Contadores con nombre en `salud-cache.js` (sin cambio de comportamiento) y prueba «las estadísticas de caché cuentan por nombre…» en `lectura-cache.test.js` (15/15 en el arnés aislado); `tests/oleadas.test.mjs` (4/4).
- Humo en un clon pequeño (`codexesc2k`, 251 MB, 232 UP en flujo), 20:00–20:12: solo Producción 30 s con cadencia de 10 s y escritura en t=8,5 s (3 oleadas de 60 muestras, 20 simultáneas por ruta, 0 turnos omitidos; `distancia_a_oleada_ms` 1 352; valles con heap tras `gc()` 78–81 MB y transitorio 50–52 MB; tablero: 0 productores en la oleada sin marca previa, 3 en la posterior a la escritura; 7 marcas = 6 comandos no exentos + 1 sin comando) y mixto 30 s con escritura de UP (3 avances 200, 3 marcas, `operaciones_en_ventana` las atribuye). Ambas corridas «aprobadas» por el arnés; sin cambios en la puerta.

**Revisión adversaria del arnés (20:00–20:45, cuatro lentes: métricas, protocolo, sesgo de medición, robustez; verificación cruzada de cada hallazgo):** 49 hallazgos brutos. Corregidos antes del commit del día 2: orden `gc()` → suelo de la ventana (el transitorio no arrastra la basura del valle anterior); referencia de la oleada post-escritura en el último COMMIT y no en el fin del ciclo; oleada post-escritura = la programada siguiente (cadencia) o 1,25 intervalos (libre), con ELU sobre su lapso real; `gc()` de valle solo con cadencia o `--valles-gc` (la corrida mixta de la puerta conserva la misma sonda que la línea base, sin recolección forzada); valle omitido si hay peticiones en vuelo tras 20 s; `huella_catalogo`/`huella_historial`/`huella_unidades` y `proyeccion_privilegio`/`proyeccion_valida` separadas; `sql_fijas` por ruta y con reservorio; `sql_rondas`/`cache_rondas` separadas de la fase sostenida (`reset-sql` y `reset-cache`); `pg_settings`, cuota del contenedor y hora de reloj del inicio sostenido en el informe; protocolo canónico declarado; heap viejo (sin generación joven) además de `heapUsed`; marcas del planificador aparte; escritura con UP verificada (revisión y marca en `unit_changes`) y elegibilidad recomprobada por ciclo; evaluador propio de solo Producción (`aceptacion-solo-produccion.mjs`); IPC con API caída registrado sin perder el informe; `--escritura-en-ms` acotado a la fase; `--escritura-up` prohibido en la puerta mixta; corte aislado con cierre garantizado y trazas por cadena. Aceptados como límites declarados (sin cambio): «frío» del corte aislado es API fría con base caliente salvo la primera cadena; la cadena secuencial no garantiza 20 cortes simultáneos (se reporta `simultaneas_max`); `hit`/`wait` se cuentan antes del recálculo por frontera posterior a la espera (se reporta `calculos_propios`).

**Commit del día 2:** 51142e7 (`feat(volumen)`), gitleaks sin hallazgos; `npm test` 304/304; `lectura-cache.test.js` 15/15 en el arnés aislado; `npm run lint` y `npm run build` en verde.

**Protocolo de corrida (fijo desde aquí):** Node 22.23.3; `ERP_COMPOSE_PROJECT=inovatech-escala-20261009 ERP_DB_PORT=55465 ERP_OIDC_PORT=58092`; copia anual `innovatech_erp_local_test_p5_anual26000`; `node dev/erp/entorno-prueba.mjs --caso <caso> --sin-servidores -- node dev/erp/volumen/clonar-evidencia.mjs innovatech_erp_local_test_p5_anual26000 dev/erp/volumen/verificar-concurrencia.mjs --resultado <json> --modo mixto --rondas 3 --segundos 300 --pausa-ms 60000 --intervalo-escritura-ms 360000 --primera-fria --primero-corte-produccion --preparar-cola --escrituras --diagnostico-event-loop --perfil-cpu` (mixto); solo Producción añade `--solo-rutas produccion`; las variantes añaden `--escritura-en-ms N` o `--escritura-up`. Las corridas empiezan entre los minutos 05 y 50 de la hora.

**B0 (corrida a, 2 vCPU, valores de fábrica; 20:05–20:31; commit 51142e7; JSON y perfiles de CPU en el archivo `sprint-0/`).** Todas las corridas con protocolo canónico declarado por el arnés; `pg_settings` registrado en cada JSON (`shared_buffers` 128 MB, `work_mem` 4 MB, `effective_cache_size` 4 GB, `jit` apagado en la sesión de la API; el JSON guarda el valor crudo en páginas de 8 kB y en el informe se convierte); contenedor 2 vCPU / 3 GiB.

| Mixto (puerta) | mixto 1 (20:06) | mixto 2 (20:13) |
|---|---|---|
| Ronda 1 (fría): corte Producción / Órdenes / Consumo / Salud / Diferencias | 5 826 / 1 722 / 2 037 / 7 457 / 2 976 | 5 852 / 1 719 / 1 973 / 7 326 / 3 043 |
| Rondas 2–3 (calientes): Resumen / corte / Órdenes / Consumo | 553–391 / 1 472–1 938 / 736–1 348 / 253–1 306 | 479–575 / 1 302–1 647 / 416–563 / 239–488 |
| Sostenida p95 (n 17–18): Resumen / corte / Órdenes / Salud / Diferencias / Consumo | 1 705 / **3 524** / **2 155** / **7 892** / **6 348** / **6 394** | **2 238** / **2 972** / **2 540** / **7 637** / 3 633 / **5 081** |
| Oleada 2 (post-escritura, t≈60 s): simultáneas por ruta | 1–7 | 1–7 |
| Oleadas 3–5 (calientes, sin marca): peor p95 por ruta | corte 552, Órdenes 273, Consumo 877, Salud 928, Diferencias 50 | corte 538, Órdenes 167, Consumo 114, Salud 933, Diferencias 19 |
| CPU PostgreSQL máx por oleada (% de una CPU) | 190 · **203** · 67 · 36 · 65 | — · **174**+ (ver JSON) |
| ELU media / retraso p95 del loop en la oleada 2 | 0,73 / 652 ms | 0,72 / 49 ms |
| RSS máx (sonda del arnés, macOS) / heap máx | 558 MiB / 854 MiB | 601 MiB / 895 MiB |
| Marcas durante la fase (comandos no exentos / sin comando) | 4 (3 / 1) | ver JSON |
| Productores del tablero en la fase sostenida (motivo) | 3 (`key_mismatch`) | ver JSON |
| Puerta de cinco minutos | FALLIDA (6 rutas y RSS) | FALLIDA (5 rutas y RSS) |

Lectura: las dos repeticiones coinciden. Solo la oleada posterior a la escritura incumple; en ella PostgreSQL llega al 200 % y los cinco módulos recomputan a la vez (Salud 7,6–7,9 s; Consumo 5,1–6,4 s; Diferencias 3,6–6,3 s; corte 3,0–3,5 s; Órdenes 2,2–2,5 s; Resumen 1,7–2,2 s). Las oleadas calientes cumplen todas las rutas, incluidas Órdenes y Consumo (confirma la premisa corregida en la revisión del plan). El outbox aparece como carga de fondo: el sondeo del despachador (`SELECT * FROM business_events WHERE published_at …`) corre cada 5 s y acumula 5,9 s con picos de 1,3 s en mixto 1. `causas_marcas` por `xmin` sigue vacío (SAVEPOINT); `operaciones_en_ventana` y `marcas_atribucion` atribuyen las marcas.

| Solo Producción (cadencia 60 s, n=100 por ruta, 0 turnos omitidos) | solo 1 (20:19) | solo 2 (20:25) |
|---|---|---|
| Ronda 1 (fría): corte / Resumen / página | 5 165 / 447 / 280 | 6 333 / 381 / 443 |
| Rondas 2–3: Resumen / corte | 334–379 / 1 352–1 399 | 438–525 / 1 495–1 711 |
| Sostenida p95 (6.ª peor de 100): Resumen / corte / página | 1 287 / 1 845 / 178 | 1 722 / 1 728 / 269 |
| Oleada 2 (post-escritura, orden; 20 simultáneas): Resumen / corte / página | 1 422 / 1 567 / 151 | 1 724 / 1 615 / 272 |
| Oleadas 3–5 (calientes, caché acertando): Resumen / corte | 533–633 / 1 666–1 864 | 611–736 / 1 498–1 730 |
| Productores del tablero por oleada (valles) | 3 en la oleada 2; 0 en las demás | ver JSON |
| ELU media por oleada / retraso p95 | 0,82–0,85 / 111–251 ms | 0,80–0,84 / 85–251 ms |
| CPU PostgreSQL máx por oleada | 132 · 113 · 74 · 152 · 78 | 37 · 174 · 113 · 133 · 42 |
| Heap tras `gc()` en los valles / transitorio por oleada (heap viejo) | 177–179 MB / 173–207 MB | 174–176 MB / ver JSON |
| RSS máx / heap máx | 627 / 919 MiB | 753 / 712 MiB |
| SQL fija (sostenida): `huella_catalogo` n / p95 / total; `insert_paginas` n / p95 / total; `insert_consulta` total; `reloj_tablero` p95 | 208 / 443 / 36 952 ms; 100 / 429 / 25 754 ms; 17 008 ms; 244 ms | ver JSON |

Lectura: con la caché acertando (0 productores, sin marcas) el Resumen con 20 simultáneos cuesta 530–740 ms y el corte 1,5–1,9 s: el hilo de Node está al 80–85 % en cada oleada serializando el trabajo por petición (ver el corte aislado), y PostgreSQL paga por cada corte la persistencia de páginas (p95 429 ms) más la consulta de corte, el DELETE de limpieza y la huella de catálogo (443 ms p95 bajo carga; 208 ejecuciones por 200 lecturas). Tras la escritura, el Resumen sube a 1,4–1,7 s con 3 productores (una clave de visibilidad por perfil) y 17 esperas.

| Corte aislado (concurrencia 1, `corte-aislado.mjs`, 20:30) | Resumen | corte | página |
|---|---|---|---|
| Primera cadena tras el clon (API y base frías) | 3 199 | 413 | 13 |
| API fría, base caliente (repeticiones 2 y 3) | 1 470, 1 350 | 370, 369 | 14, 14 |
| Caliente (tres repeticiones) | 31, 27, 28 | 117, 105, 124 | 11, 13, 18 |

Fases (trazas): productor frío = `leer_unidades` 2 519 ms (SQL de 8 552 filas 2 259 ms en frío de base; 749 ms p95 con base caliente) + historial 240 + contexto comercial 166 + precisión 176 + preparar 36 + congelar 23; primera construcción del modelo 129 ms; en caliente `build_flow_model` 19–20 ms y corte = calcular 25 + filtrar 5 + compactar 21 + comprimir 24 + guardar 26 ms. **Costo del productor único con base caliente: ≈1,4 s** (cifra que alimenta D-A1 junto con la corrida (c)).

**EXPLAIN (ANALYZE, BUFFERS) de la lista de unidades (`explicar-unidades.mjs`, 20:30; sentencia real capturada, plan genérico, BEGIN…ROLLBACK, tres repeticiones):** 8 552 filas en ambas variantes; con detalle de entregadas 663 / 371 / 347 ms (mediana 371; 284 000 bloques en caché, 32 400 leídos, 881 temporales); sin detalle 634 / 310 / 268 ms (mediana 310; 224 000 / 30 400 / 755). El delta del detalle es ≈60 ms (20 %) a concurrencia 1: usar siempre la variante con detalle en el productor único (sprint 1) cuesta eso y ahorra una clave de caché. La primera ejecución tras el clon paga ≈300 ms más de lectura fría.

**Regla de cambio (a), ELU:** la ELU de la oleada post-escritura en mixto (leída en `oleadas[2].loop.elu_media`, la oleada que sigue al commit) fue 0,73 y 0,72 (< 0,8): no se adelanta el hilo de Node al sprint 1 por esta regla. Sin embargo, en solo Producción la ELU es 0,80–0,85 en todas las oleadas, también sin productores: el trabajo por petición (28 ms de Resumen y ≈100 ms de corte a concurrencia 1) se serializa en el hilo y explica por sí solo los 530–740 ms del Resumen y los 1,5–1,9 s del corte con 20 simultáneos. Esto entra en el diseño del sprint 1 (resumen compartido por generación, facetas y segundo de reloj) y del sprint 2 (corte sin páginas por actor), no como regla de cambio.

## Día 3 · Matriz decisiva (2026-10-14, 20:32–21:23; commit f4dd2a5)

**(c) 2 vCPU, valores de fábrica, solo Producción con la escritura en t=150 s (oleada posterior = 4.ª, t=180 s, 30 s después del COMMIT):**

| (c) | orden 1 (20:33) | orden 2 (20:39) | UP 1 (20:45) | UP 2 (21:05) |
|---|---|---|---|---|
| Resumen p95 en la oleada posterior (20 simultáneos; productores / esperas del tablero) | 1 240 (3 / 17) | 1 257 (3 / 17) | **2 580** (3 / 17; `unidades` 1 productor) | **2 270** (3 / 17; `unidades` 1) |
| corte p95 en la oleada posterior | 1 654 | 1 599 | 1 993 | 1 471 |
| Oleadas calientes: Resumen p95 (rango) · corte p95 (rango) | 504–649 · 1 334–1 623 | 549–797 · 1 520–1 797 | 452–624 · 1 310–1 698 | 464–665 · 1 425–1 610 |
| ELU oleada posterior / calientes | 0,82 / 0,81 | 0,80 / 0,84 | 0,78 / 0,83 | 0,79 / 0,83 |
| CPU PostgreSQL media / máx en la oleada posterior | 84 / 100 % | 10 / 20 % | 56 / 93 % | 81 / 142 % |
| `lista_unidades` SQL en la fase sostenida (n / p95) | 1 / — | 1 / — | 1 / 1 130 ms | 1 / ver JSON |

Lectura de (c): la escritura de una orden sin UP invalida el tablero (3 productores, uno por clave de visibilidad) pero no la fuente de unidades (marca por alcance de la 101): el Resumen posterior cuesta 1,24–1,26 s con 17 lectores esperando. La escritura con UP invalida además `unidades` y el productor repite el SQL de 8 552 filas (1,1 s bajo carga): Resumen posterior 2,27–2,58 s, por encima del presupuesto de 2 s. **Tiempo del productor único tras escritura (cifra para D-A1):** ≈1,25 s (orden) y ≈2,3–2,6 s (UP) con 20 lectores simultáneos; 1,35–1,47 s a concurrencia 1 con la base caliente (corte aislado).

**(b) 4 vCPU + configuración (`ALTER SYSTEM`: `shared_buffers` 768 MB, `work_mem` 32 MB, `effective_cache_size` 2 GB, `jit` off; reinicio del contenedor a las 21:11; `pg_settings` en los JSON), mixto ×2 (21:12 y 21:18):**

| (b) | mixto 1 | mixto 2 | (a) mixto 1 / 2, para comparar |
|---|---|---|---|
| Sostenida p95: Resumen / corte / Órdenes / Salud / Diferencias / Consumo | 1 449 / **2 473** / **2 139** / **5 451** / 3 245 / **3 545** | 1 543 / **2 628** / **2 283** / **4 635** / 2 951 / **2 903** | 1 705–2 238 / 2 972–3 524 / 2 155–2 540 / 7 637–7 892 / 3 633–6 348 / 5 081–6 394 |
| Ronda 1 (fría): corte / Salud / Consumo / Diferencias | 4 656 / 7 553 / 3 665 / 1 363 | ver JSON | 5 826–5 852 / 7 326–7 457 / 1 973–2 037 / 2 976–3 043 |
| Oleada 2: ELU / retraso p95 / CPU PostgreSQL media / máx | 0,73 / 283 / 178 / 269 % | 0,74 / 213 / 198 / 401 % | 0,72–0,73 / 49–652 / 123–134 / 200–203 % |
| Oleadas calientes: corte p95 · CPU PostgreSQL máx | 482–520 · 128 % | 449–478 · 235 % | 330–552 · 67–172 % |
| Puerta de cinco minutos | FALLIDA (4 rutas y RSS) | FALLIDA (4 rutas y RSS) | FALLIDA |

Lectura de (b): con el doble de CPU y la configuración de memoria, PostgreSQL usa 2,7–4 núcleos en la oleada posterior a la escritura y los tiempos bajan entre 25 y 40 % (Salud 5,5 y 4,6 s; Consumo 3,5 y 2,9 s; corte 2,5 y 2,6 s), pero cuatro rutas siguen fuera de presupuesto en las dos repeticiones y el hilo de Node sigue al 73–74 %. Diferencias pasa a cumplir. La cuota vuelve a 2 vCPU al terminar; la configuración de memoria se conserva para los sprints siguientes (D-A5a).

**Matriz (a)(b)(c) completa** (`sprint-0/matriz-abc.md`; valores de `pg_settings` convertidos a MB):

| Corrida | cpus | config PG | oleada post-escritura | dur (s) | ELU | retraso p95 | CPU PG media/máx en la oleada | productores tablero (esperas) | Resumen p95 | corte p95 | oleadas calientes: Resumen p95 (rango) · corte p95 (rango) · ELU media · CPU PG máx |
|---|---|---|---|---|---|---|---|---|---|---|---|
| p7_b0_mixto_1 | 2 | 128 MB / 4 MB | 2 (commit 1510 ms, dist 58665) | 9.1 | 0.73 | 652 | 134 / 203 % | 3 (5) sostenida | 1705 | 3524 | 77–170 · 548–552 · 0.70 · 67 % |
| p7_b0_mixto_2 | 2 | 128 MB / 4 MB | 2 (commit 542 ms, dist 59524) | 7.9 | 0.72 | 49 | 123 / 200 % | 3 (5) sostenida | 2238 | 2972 | 79–156 · 330–538 · 0.70 · 172 % |
| p7_b_mixto_1 | 4 | 768 MB / 32 MB | 2 (commit 431 ms, dist 59655) | 5.7 | 0.73 | 283 | 178 / 269 % | 3 (5) sostenida | 1449 | 2473 | 55–160 · 482–520 · 0.70 · 128 % |
| p7_b_mixto_2 | 4 | 768 MB / 32 MB | 2 (commit 501 ms, dist 59517) | 5.0 | 0.74 | 213 | 198 / 401 % | 3 (5) sostenida | 1543 | 2628 | 48–175 · 449–478 · 0.70 · 235 % |
| p7_b0_solo_1 | 2 | 128 MB / 4 MB | 2 (commit 2221 ms, dist 57779) | 3.0 | 0.85 | 232 | 73 / 113 % | 3 (17) | 1422 | 1567 | 533–633 · 1666–1864 · 0.83 · 152 % |
| p7_b0_solo_2 | 2 | 128 MB / 4 MB | 2 (commit 2098 ms, dist 57902) | 3.6 | 0.80 | 160 | 83 / 174 % | 3 (17) | 1724 | 1615 | 611–736 · 1498–1730 · 0.84 · 133 % |
| p7_c_solo_orden_1 | 2 | 128 MB / 4 MB | 4 (commit 150211 ms, dist 29789) | 2.8 | 0.82 | 244 | 84 / 100 % | 3 (17) | 1240 | 1654 | 504–649 · 1334–1623 · 0.81 · 78 % |
| p7_c_solo_orden_2 | 2 | 128 MB / 4 MB | 4 (commit 150314 ms, dist 29687) | 2.9 | 0.80 | 487 | 10 / 20 % | 3 (17) | 1257 | 1599 | 549–797 · 1520–1797 · 0.84 · 72 % |
| p7_c_solo_up_1 | 2 | 128 MB / 4 MB | 4 (commit 150113 ms, dist 29889) | 4.5 | 0.78 | 280 | 56 / 93 % | 3 (17) | 2580 | 1993 | 452–624 · 1310–1698 · 0.83 · 161 % |
| p7_c_solo_up_2 | 2 | 128 MB / 4 MB | 4 (commit 150103 ms, dist 29897) | 3.7 | 0.79 | 206 | 81 / 142 % | 3 (17) | 2270 | 1471 | 464–665 · 1425–1610 · 0.83 · 108 % |

Conteo de causas de marcas (D-A7): en todas las corridas de 300 s las marcas de `health_changes` fueron 2–4: una por comando no exento (captura, corrección y cancelación de la orden, o el avance de UP) más 0–1 sin comando (outbox tras la captura). El planificador no corrió (apagado de fábrica). Con `--preparar-cola` el outbox llega vacío; sin él (humo de las 19:46 sobre un clon pequeño con cola pendiente) el despachador dejó 66 marcas en 30 s e invalidó el tablero en cada oleada. Para D-A7 la causa dominante de marcas en operación será el propio negocio (una por comando confirmado o rechazado) y el outbox que lo sigue; las marcas «espurias» relevantes son las de los comandos rechazados y las del despachador.

## Cierre del sprint 0 (2026-10-14, 21:40)

**Meta dura:** cumplida. Tabla B0 con `n`, p95, máximo y simultáneas por ruta en los tres protocolos (mixto, solo Producción y variantes de escritura); matriz (a)(b)(c) con la fracción Node (ELU, retraso), PostgreSQL (CPU) e invalidación (productores) de la oleada posterior a la escritura; tiempo del productor único con cada escritura; D-A1, D-A3 y D-A5a..e registradas con cifra o con su valor por omisión; §4.14 escrito.

**Reglas de cambio aplicadas:**
- (b) 4 vCPU + configuración **no** deja verde la puerta en ninguna de las dos repeticiones (cuatro rutas fuera de presupuesto y RSS): el problema no era solo capacidad y configuración. **A sigue.** Órdenes y Consumo cumplen en caliente en B0 (así que su fallo en (b) se atribuye a la saturación, como prevé la regla, y no exime a (b)).
- (a) ELU de la oleada posterior a la escritura en mixto 0,72–0,74 (< 0,8): no se adelanta el hilo de Node por esta regla. En solo Producción la ELU es 0,80–0,85 en todas las oleadas por el trabajo por petición serializado: entra al diseño de los sprints 1 y 2, no como regla.
- (c) la oleada caliente cumple (Resumen 452–797 ms, corte 1,3–1,8 s, ambos < 2 s) y solo falla la posterior a la escritura con UP (2,3–2,6 s): **la invalidación es el eje y A sigue como está**, con una precisión: la invalidación de la fuente de unidades por un avance de UP cuesta por sí sola ≈1,1 s de SQL (8 552 filas) en el productor.

**Decisiones registradas (§4.14):** D-A1 queda con su valor por omisión (estricta) y la cifra medida (productor único tras escritura ≈1,25 s sin UP y ≈2,3–2,6 s con UP a 20 simultáneos; 1,4 s a concurrencia 1); con el refrescador de D-A5b el lector solo espera cuando la escritura cae dentro de ese intervalo antes de su lectura. D-A3 queda en 512 MiB por omisión; cifras de la sonda local (macOS, no comparable con `VmRSS`): 558–820 MiB de RSS máximo y 833–919 MiB de heap máximo, con meseta tras `gc()` de 158–218 MB y transitorio de 150–390 MB por oleada en solo Producción. D-A5a ejecutada (cuota solo durante (b); configuración conservada; poda de 32 clones). D-A5e queda por omisión (A apilada sobre `feat/p7-railway-20261012`; la PR final incluirá esos 25 commits). D-A7: conteo entregado; sin migración mientras el refrescador absorba las marcas.

**Decisión «seguir / cambiar»: seguir con A; el sprint 1 arranca con D-A5b (refrescador) construido como opción apagable.** Dos ajustes al diseño del sprint 1 que salen de B0: (1) además del productor único, el Resumen necesita trabajo por petición menor o compartido (a concurrencia 1 cuesta 28 ms y con 20 simultáneos 530–740 ms solo por serialización en el hilo): el modelo del Resumen se memoriza por generación, facetas y segundo de reloj; (2) una huella de catálogo por transacción (hoy 206–208 ejecuciones por 200 lecturas, p95 443–457 ms bajo carga, 37–41 s acumulados en 300 s).

**Verificación al cierre:** `npm test` 304/304 (tras los residuales de la revisión: ver más abajo); `test:api` 1 000/1 000 (día 1) y `lectura-cache.test.js` 15/15 en el arnés aislado tras los contadores; `npm run lint` y `npm run build` en verde; `test:db-isolation` no ejecutada (sin migración ni privilegios en el sprint). Corridas: 12 ejecutadas y aprobadas por el arnés como mediciones (la puerta mixta, como se esperaba, fallida en las seis mixtas); 0 omitidas; 0 no ejecutadas. Ninguna otra sesión usó el contenedor durante las corridas.

**Residuales de la revisión aplicados al cierre (sin cambiar lo medido):** guarda de hijo vivo y registro de salida inesperada de la API en el arnés; `loopSobre` (ventanas que solapan las lecturas, no la envolvente) para la ELU post-escritura en modo libre; `simultaneidad` por ruta en el informe; `pg_settings` con `current_setting` (unidades legibles); `calculos_propios` en el delta vacío y en la prueba de contadores.
