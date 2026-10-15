# P7 · Opción A · Sprint 0: consolidar y medir — informe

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
18.6, `shared_buffers` 160 MB, `work_mem` 4 MB, `effective_cache_size` 5 GB, `jit` on; 50 bases y 118 GB, todas sin conexiones
salvo `postgres`; copia anual `innovatech_erp_local_test_p5_anual26000` (7 140 MB).

## Día 2 · Arnés mínimo, configuración y línea base B0

**Arnés (solo diagnóstico; la puerta `aceptacion-cinco-minutos.mjs` no cambia):**
- `--solo-rutas produccion`: los 20 actores ejecutan por turno la cadena Resumen → POST corte → GET página con cadencia fija de `--pausa-ms` (atraso máximo 5 s); la puerta mixta no se evalúa en este modo.
- `--escritura-en-ms N`: el primer ciclo de escritura empieza en t₀+N; cada escritura registra `commits_ms` (fin de cada comando) y el informe calcula `distancia_a_oleada_ms` hasta el primer inicio de la oleada siguiente.
- `--escritura-up`: el ciclo es un avance de UP (técnico sembrado) sobre una UP en flujo fuera de Calidad con nodo siguiente (3 129 elegibles en la copia anual); marca `unit_changes`.
- Informe: `sostenida.oleadas` (por oleada y ruta: `n`, p95, máximo, simultáneas, errores; ELU media y retraso p95 del event loop alineados al reloj del padre; lecturas post-escritura), `valles` (pico de heap de la ventana, heap tras `gc()`, transitorio, delta de contadores de caché por valle), `cache_rondas` y `api.cache` (contadores por caché y motivo: `productores`, `hit`, `wait`, `miss.{empty,key_mismatch,expired,late_commit}`, `fallback.{old_snapshot,time_boundary,coverage,no_disponible}`), `api.sql_fijas` (huella de catálogo, lista de unidades, pendientes sin UP, procesadas hoy, límites de vigencia, reloj, comprobación de commit tardío, INSERT de páginas/consulta/versión, conteos de auditoría, unidades de Consumo, corte de Órdenes, proyección válida), `operaciones_en_ventana` (comandos por nombre y estado desde el inicio del arnés) además de `causas_marcas` por `xmin`.
- Hijo de la API con `--expose-gc` siempre; `gc()` solo en los valles (t = inicio de oleada + 75 % del intervalo).
- `corte-aislado.mjs`: cadena Resumen → corte → página a concurrencia 1, tres arranques fríos y tres repeticiones calientes, con trazas de fase.
- Contadores con nombre en `salud-cache.js` (sin cambio de comportamiento) y prueba «las estadísticas de caché cuentan por nombre…» en `lectura-cache.test.js` (15/15 en el arnés aislado); `tests/oleadas.test.mjs` (4/4).
- Humo en un clon pequeño (`codexesc2k`, 251 MB, 232 UP en flujo), 20:00–20:12: solo Producción 30 s con cadencia de 10 s y escritura en t=8,5 s (3 oleadas de 60 muestras, 20 simultáneas por ruta, 0 turnos omitidos; `distancia_a_oleada_ms` 1 352; valles con heap tras `gc()` 78–81 MB y transitorio 50–52 MB; tablero: 0 productores en la oleada sin marca previa, 3 en la posterior a la escritura; 7 marcas = 6 comandos no exentos + 1 sin comando) y mixto 30 s con escritura de UP (3 avances 200, 3 marcas, `operaciones_en_ventana` las atribuye). Ambas corridas «aprobadas» por el arnés; sin cambios en la puerta.

**Revisión adversaria del arnés (20:00–20:45, cuatro lentes: métricas, protocolo, sesgo de medición, robustez; verificación cruzada de cada hallazgo):** 49 hallazgos brutos. Corregidos antes del commit del día 2: orden `gc()` → suelo de la ventana (el transitorio no arrastra la basura del valle anterior); referencia de la oleada post-escritura en el último COMMIT y no en el fin del ciclo; oleada post-escritura = la programada siguiente (cadencia) o 1,25 intervalos (libre), con ELU sobre su lapso real; `gc()` de valle solo con cadencia o `--valles-gc` (la corrida mixta de la puerta conserva la misma sonda que la línea base, sin recolección forzada); valle omitido si hay peticiones en vuelo tras 20 s; `huella_catalogo`/`huella_historial`/`huella_unidades` y `proyeccion_privilegio`/`proyeccion_valida` separadas; `sql_fijas` por ruta y con reservorio; `sql_rondas`/`cache_rondas` separadas de la fase sostenida (`reset-sql` y `reset-cache`); `pg_settings`, cuota del contenedor y hora de reloj del inicio sostenido en el informe; protocolo canónico declarado; heap viejo (sin generación joven) además de `heapUsed`; marcas del planificador aparte; escritura con UP verificada (revisión y marca en `unit_changes`) y elegibilidad recomprobada por ciclo; evaluador propio de solo Producción (`aceptacion-solo-produccion.mjs`); IPC con API caída registrado sin perder el informe; `--escritura-en-ms` acotado a la fase; `--escritura-up` prohibido en la puerta mixta; corte aislado con cierre garantizado y trazas por cadena. Aceptados como límites declarados (sin cambio): «frío» del corte aislado es API fría con base caliente salvo la primera cadena; la cadena secuencial no garantiza 20 cortes simultáneos (se reporta `simultaneas_max`); `hit`/`wait` se cuentan antes del recálculo por frontera posterior a la espera (se reporta `calculos_propios`).

**Commit del día 2:** 51142e7 (`feat(volumen)`), gitleaks sin hallazgos; `npm test` 304/304; `lectura-cache.test.js` 15/15 en el arnés aislado; `npm run lint` y `npm run build` en verde.

**Protocolo de corrida (fijo desde aquí):** Node 22.23.3; `ERP_COMPOSE_PROJECT=inovatech-escala-20261009 ERP_DB_PORT=55465 ERP_OIDC_PORT=58092`; copia anual `innovatech_erp_local_test_p5_anual26000`; `node dev/erp/entorno-prueba.mjs --caso <caso> --sin-servidores -- node dev/erp/volumen/clonar-evidencia.mjs innovatech_erp_local_test_p5_anual26000 dev/erp/volumen/verificar-concurrencia.mjs --resultado <json> --modo mixto --rondas 3 --segundos 300 --pausa-ms 60000 --intervalo-escritura-ms 360000 --primera-fria --primero-corte-produccion --preparar-cola --escrituras --diagnostico-event-loop --perfil-cpu` (mixto); solo Producción añade `--solo-rutas produccion`; las variantes añaden `--escritura-en-ms N` o `--escritura-up`. Las corridas empiezan entre los minutos 05 y 50 de la hora.

**B0 (corrida a, 2 vCPU, valores de fábrica; 20:05–20:31; commit 51142e7; JSON y perfiles de CPU en el archivo `sprint-0/`).** Todas las corridas con protocolo canónico declarado por el arnés; `pg_settings` registrado en cada JSON (`shared_buffers` 160 MB, `work_mem` 4 MB, `effective_cache_size` 5 GB, `jit` off en la sesión de la API); contenedor 2 vCPU / 3 GiB.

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

**Regla de cambio (a), ELU:** la ELU de la oleada post-escritura en mixto fue 0,73 y 0,72 (< 0,8): no se adelanta el hilo de Node al sprint 1 por esta regla. Sin embargo, en solo Producción la ELU es 0,80–0,85 en todas las oleadas, también sin productores: el trabajo por petición (28 ms de Resumen y ≈100 ms de corte a concurrencia 1) se serializa en el hilo y explica por sí solo los 530–740 ms del Resumen y los 1,5–1,9 s del corte con 20 simultáneos. Esto entra en el diseño del sprint 1 (resumen compartido por generación, facetas y segundo de reloj) y del sprint 2 (corte sin páginas por actor), no como regla de cambio.

## Día 3 · Matriz decisiva

_Pendiente._

## Cierre del sprint

_Pendiente: meta dura, regla de cambio aplicada y decisión «seguir / cambiar»._
