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

**Protocolo de corrida (fijo desde aquí):** Node 22.23.3; `ERP_COMPOSE_PROJECT=inovatech-escala-20261009 ERP_DB_PORT=55465 ERP_OIDC_PORT=58092`; copia anual `innovatech_erp_local_test_p5_anual26000`; `node dev/erp/entorno-prueba.mjs --caso <caso> --sin-servidores -- node dev/erp/volumen/clonar-evidencia.mjs innovatech_erp_local_test_p5_anual26000 dev/erp/volumen/verificar-concurrencia.mjs --resultado <json> --modo mixto --rondas 3 --segundos 300 --pausa-ms 60000 --intervalo-escritura-ms 360000 --primera-fria --primero-corte-produccion --preparar-cola --escrituras --diagnostico-event-loop --perfil-cpu` (mixto); solo Producción añade `--solo-rutas produccion`; las variantes añaden `--escritura-en-ms N` o `--escritura-up`. Las corridas empiezan entre los minutos 05 y 50 de la hora.

**B0 (corrida a, 2 vCPU, valores de fábrica):** _pendiente_.

## Día 3 · Matriz decisiva

_Pendiente._

## Cierre del sprint

_Pendiente: meta dura, regla de cambio aplicada y decisión «seguir / cambiar»._
