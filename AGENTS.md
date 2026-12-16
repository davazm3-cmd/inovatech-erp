# Trabajo en Inovatech ERP

ERP de un solo laboratorio dental (piloto de LABDEN 2.0). Código en `production-board-v2/`; especificación y plan de la
Captura de orden en `docs/specs/`; convenciones técnicas en `production-board-v2/docs/ERP-GUIA-MODULOS.md`.

## Ramas y sesiones
- Siempre existen `main` y `dev`. Todo cambio va a `dev`; a `main` solo se pasa con el OK de David, por pull request
  desde `dev`. `main` está protegida: sin forzar ni borrar, y solo se llega por pull request.
- Cada característica trabaja en su rama o worktree que sale de `dev`; al terminarla se fusiona en `dev` y se elimina.
- Primero en local (David, 2026-12-03): todo cambio que se vea en el portal se le muestra a David en su portal local
  antes de abrir el PR a `dev`. Se termina en la rama con la verificación local (§Verificación y los subagentes), se sube
  la rama (ese push queda autorizado por esta regla) y se corre `npm run erp:sincronizar -- --vista-previa <rama>` desde
  `production-board-v2`: el portal local corre esa rama sin migrar la base. La rama debe incluir lo último de `dev`. Si
  cambia migraciones, la herramienta no mueve el portal: se le dice a David y él elige entre verla después de fusionar en
  `dev` (`erp:sincronizar` migra la base del portal) o darle OK a migrar antes la base del portal. Los ajustes que pida
  se hacen en la rama y se le vuelven a mostrar igual. Con su visto bueno se abre el PR a `dev`, se fusiona y el portal
  regresa a `dev` con `erp:sincronizar`. Si no le gusta y se abandona, el portal regresa a `dev` con
  `npm run erp:sincronizar -- --sin-railway`.
- Como máximo 2 o 3 sesiones en paralelo, cada una con su área y su rama; nunca dos sobre el mismo archivo o la misma
  migración.
- Repositorio privado `davazm3-cmd/inovatech-erp`. No cambiar propiedad, visibilidad ni licencias.

## Dominio y seguridad
- Un laboratorio por instalación: se configura y valida en el servidor; nunca se confía en un id del navegador ni se
  quitan filtros por `laboratory_id` para simplificar. Claves compuestas `(laboratory_id, id)`.
- Sin autoservicio de laboratorios, selector entre laboratorios ni suscripciones de plataforma.
- Las respuestas del laboratorio y de David en `docs/DECISIONES-RESPUESTAS-LABORATORIO-*.md` prevalecen: lo que las
  contradiga en SPEC, código, semillas o pruebas se modifica; sus puntos «Decide David» esperan su respuesta.
- Carga de lo que manda el laboratorio (David, 2026-11-27): «Toda la información que mande el laboratorio se carga al ERP. "Arrancar en blanco" solo significa no migrar su historial de trabajos ni lo que el propio laboratorio diga que no es confiable (por ejemplo, los saldos de ARR-01 y ARR-02). Lo que el laboratorio manda, lo manda porque confía en que es fidedigno, y se carga.» El plan de carga vive en
  `production-board-v2/docs/ERP-CARGA-LABORATORIO.md`.
- Precedencia: levantamiento y decisiones del laboratorio, después la SPEC, después el código. El levantamiento vive en
  Notion; dentro del repositorio son las decisiones anotadas: `docs/DECISIONES-RESPUESTAS-LABORATORIO-*.md` y
  `docs/DECISIONES-DISCREPANCIAS-SPEC.md`, que tiene la misma autoridad.
- Si la SPEC y el código se contradicen y ninguna decisión anotada lo resuelve, es una «discrepancia SPEC–código»
  (`REVIEW.md`): no se corrige el código ni la SPEC por cuenta propia. Antes de preguntar, buscar en
  `docs/DECISIONES-DISCREPANCIAS-SPEC.md` si David ya la decidió. Si no, cada PR le presenta una sola tabla con sus
  discrepancias y tres salidas: prevalece la SPEC; prevalece el código y se actualiza la SPEC; o manda el levantamiento.
  En la tercera, si el levantamiento ya tiene la respuesta, David la dicta, se anota y la SPEC y el código se ajustan;
  si no se sabe, va una fila a `docs/PREGUNTAS-LABORATORIO.md`, el punto queda pendiente y no se cambia la SPEC ni el
  código mientras tanto. Cada respuesta de David se anota en `docs/DECISIONES-DISCREPANCIAS-SPEC.md` (fecha, PR, qué
  chocaba, salida elegida, regla dictada) y, si cambia la SPEC, se actualiza en el mismo PR. Cuando el laboratorio
  contesta un pendiente: la respuesta va al archivo de decisiones del laboratorio, su fila se borra de
  `docs/PREGUNTAS-LABORATORIO.md` (la respuesta queda en el archivo de decisiones del laboratorio; David, 2026-12-06),
  se agrega la fila en el archivo de discrepancias, y la SPEC y el código se ajustan en un PR.
- `docs/PREGUNTAS-LABORATORIO.md` es el registro único de preguntas al laboratorio: ninguna pregunta nueva sin fila ahí; los cuestionarios web se generan desde ese archivo. Lo que el laboratorio escribió en el comentario o en los incisos prevalece sobre la letra que eligió (David, 2026-11-26). Si la letra contradice lo escrito, manda lo escrito y no se abre una duda nueva. Solo se abre una duda cuando lo escrito no contesta lo que se preguntó o le falta un dato. Las dudas abiertas las contesta el laboratorio, nadie más (David, 2026-11-26). Ninguna sesión las resuelve por su cuenta ni toma la opción «propuesta» como respuesta. Lo que depende de ellas no se construye: queda como «espera respuesta» o como configuración sin valor de fábrica. Cuando el laboratorio conteste, su respuesta pasa al repo con el procedimiento de AGENTS.md antes de construir nada, y manda sobre la SPEC, el código, las semillas y las pruebas.
- No crear reglas fiscales, comerciales ni clínicas sin información confirmada por el laboratorio: lo que falta queda
  como configuración sin valor de fábrica o como decisión pendiente.
- Nunca versionar datos reales, credenciales ni `.env`. Desarrollo y pruebas usan datos de ejemplo.
- No usar credenciales, datos, dominios ni despliegues de LABDEN. LABDEN es solo evidencia de lectura: no se copia su
  código y nunca se abre `ops/incidents/dumps`.

## Migraciones
- Número siguiente libre al crearla, una por tema. Desde cero deben pasar siempre la base de desarrollo (base nueva →
  migraciones → semillas → auditoría) y la instalación real (migraciones → `npm run instalar`, sin datos de ejemplo).
- Ningún dato de ejemplo ni regla «solo sintético» en las migraciones: los ejemplos viven en `apps/api/src/semillas`.
- Una migración que ya está en `dev` o `main` no se edita: se corrige con una nueva.

## Verificación
- Leer los scripts antes de ejecutarlos. Las suites de base de datos y navegador corren solo con el arnés aislado
  `production-board-v2/dev/erp/entorno-prueba.mjs`; nunca contra la base de trabajo.
- Desde `production-board-v2`: `npm ci --ignore-scripts --no-audit --no-fund`, `npm run build`, `npm run lint`,
  `npm test`, `npm run test:api` (arnés) y `npm run test:db-isolation` (clúster desechable). Navegador: ERP-LOCAL-MAC §5.
- Registrar aprobadas, fallidas, omitidas y no ejecutadas. No desactivar pruebas ni rebajar reglas para obtener verde.
- El gancho versionado `.githooks/pre-push` (`npm run verificar`; instalación en ERP-LOCAL-MAC §1) no se salta con
  `--no-verify` ni se desactiva sin el OK de David. Si falla, se corrige la causa o se le informa.
- El gancho Stop de Claude (`.claude/hooks/verificar-al-terminar.sh`, declarado en `.claude/settings.json`) corre lint,
  build y `npm test` al terminar cada turno si el código cambió desde la última vez que pasaron, y avisa una sola vez por
  versión del código y del entorno (Node y dependencias). No sustituye `npm run verificar` ni las suites del arnés, y no
  se desactiva sin el OK de David. Si avisó de un fallo y no se corrigió en el turno, el agente lo declara en su entrega
  como fallida o no ejecutada, con la salida del aviso.
- Rendimiento: **sin tope de memoria ni de CPU** (David, 2026-11-18). La aplicación usa la RAM y la CPU que necesite;
  nada reprueba ni se optimiza por memoria o CPU, solo por tiempos de respuesta. Los topes de informes P6/P7 (512 MiB,
  1,25 GiB, 2 vCPU) quedan sin efecto. El límite de 70 MiB por archivo y los límites por IP siguen. Detalle: D-A3 en
  `production-board-v2/docs/ERP-DECISIONES-PENDIENTES.md`.
- Pruebas de carga (David, 2026-12-07): parten de **días, horarios y datos ficticios**. Lo que importa es medir la
  velocidad del sistema con la carga de 26 000 órdenes, no el día ni la hora reales. Ninguna medición se condiciona a un
  día hábil o a un horario real ni se invalida por ellos: si la copia no tiene actividad donde la prueba la necesita, se
  reancla (`dev/erp/volumen/reanclar.mjs --al-reloj`) y se mide en ese momento.

## Infraestructura
- El CI de verificación está autorizado (David, 2026-10-05); sus minutos se pagan. Desde el 2026-11-21 cada PR a `dev`
  o `main` corre su job barato (migraciones, lint, build, pruebas sin base, oráculo y secretos), y nada más. Desde el
  2026-12-15 (David, minutos al 90 %) los PR a `dev` ya no corren suites de navegador en GitHub: las del módulo tocado las
  corren en local antes de fusionar. El plan lo da `git diff --name-only origin/dev...HEAD | node
  dev/erp/suites-por-cambio.mjs`; hasta 12 suites las corre `verificador-navegador`; si pasa de 12, la sesión corre el
  plan con `npm run test:navegador-completo -- --suites "<lista>"`; si el plan recomienda la verificación completa
  (núcleo o más de 24 suites), se corre `npm run test:navegador-completo` entero. En GitHub, la API, el
  clúster aislado, el navegador y el volumen solo corren a mano. Cada PR lleva en su descripción la verificación local con el arnés
  (§Verificación). Toda descripción de PR sigue `.github/pull_request_template.md`, también cuando el PR se abre con `gh`
  (GitHub solo la rellena sola en la web). Despliegues, tareas programadas, servicios pagados o recursos de nube requieren autorización explícita
  de David.
- Antes de abrir cada PR de `dev` a `main` se corre en local, sobre el commit de `dev` que va a pasar, la verificación
  equivalente al CI completo (David, 2026-12-15; sustituye la corrida en GitHub del 2026-11-21), desde `production-board-v2`
  y con el Mac sin otras pruebas (turno de `test:api`): `npm run verificar`, `npm run test:api -- --seguir` (todos los
  grupos aunque uno falle), `npm run test:db-isolation` y `npm run test:navegador-completo` (las 4 partes de navegador y
  las suites de instalación de `ci.yml`, una tras otra en el arnés). Si algo entra a `dev` después, se cubre lo que trajo
  (sus suites o herramientas) y se vuelve a correr `npm run verificar` sobre la punta; salvo
  que `git diff --name-only <commit probado> origin/dev` muestre solo archivos `.md` o de `production-board-v2/apps/web/`,
  se repiten además `npm run test:db-isolation` y `npm run test:api -- --seguir` sobre la punta. El PR
  a `main` lleva la tabla con lo aprobado, fallido y omitido de cada comando, el commit probado, que el árbol estaba
  limpio (`git status --porcelain` vacío) y la lista de lo que entró después. El CI completo en GitHub
  (`gh workflow run ci.yml --ref dev -f navegador=true`) queda como alternativa, con las reglas de evidencia que siguen. Una corrida completa en verde sobre la rama de un PR vale como «CI completo sobre
  `dev`» si, después de fusionarlo, `git rev-parse origin/dev^{tree}` es igual al árbol del commit probado. También vale
  si entre el commit probado y `origin/dev` solo cambiaron archivos `.md` (`git diff --name-only <commit probado>
  origin/dev`), ninguno bajo `.github/`, `.githooks/`, `.claude/hooks/` ni `production-board-v2/apps/api/migrations/`,
  y el job barato de cada PR que los trajo salió en verde. Si cambió cualquier otro archivo, no vale y se corre la
  completa. El PR a `main` muestra los dos árboles o esa lista de archivos (David, 2026-11-26). Como máximo un PR de
  `dev` a `main` por día, en hora de México (David, 2026-11-26). Un segundo pase el mismo día solo va con el OK
  explícito de David para ese pase; si se fuera a usar el CI completo en GitHub, la sesión le recuerda antes que ronda
  los 160 minutos (medido el 2026-11-25).
  Tras un rojo en el CI completo en GitHub (David, 2026-11-26):
  1. Antes de lanzar otra corrida, se lee el registro del job que falló y se dice si el fallo parece intermitente
     (tiempos, infraestructura, no se reproduce) o real.
  2. Si es intermitente, se reintentan una vez solo los jobs fallidos de esa misma corrida
     (`gh run rerun <id> --failed`). Si vuelve a fallar, se trata como real.
  3. Si es real, el arreglo va por su rama y su PR a `dev`, como cualquier cambio. Después se lanza una corrida dirigida
     sobre el `dev` nuevo:
     - Si falló la API o el clúster aislado: `gh workflow run ci.yml --ref dev`, sin navegador. Corre la API, el clúster
       y el job barato, en unos 58 minutos.
     - Si falló el navegador: `gh workflow run ci.yml --ref dev -f suites="<suites que fallaron>"`. Corre solo esas
       suites y el job barato.
     - Si fallaron la API o el clúster y además el navegador: se lanzan las dos, una después de la otra y nunca a la
       vez. Las corridas a mano sobre `dev` comparten grupo de concurrencia (`concurrency` en `ci.yml`): lanzar una
       cancela la que esté en curso.
     - Si el rojo es solo el job barato, no hace falta corrida a mano: vale el job barato en verde del PR del arreglo a
       `dev`.
  4. El PR a `main` puede enlazar la completa original más las dirigidas en verde (o el job barato del PR del arreglo),
     en lugar de una completa nueva, solo si se cumplen las tres condiciones:
     - en la completa original, todos los jobs que no fallaron terminaron en verde;
     - entre el commit de la completa original y el de la última dirigida (o el del arreglo), `dev` solo recibió el
       arreglo de ese rojo y cambios documentales;
     - el plan de suites del arreglo (`dev/erp/suites-por-cambio.mjs`) no recomendó la verificación completa: no tocó el
       núcleo ni pidió más de 24 suites.
     Si falla alguna, se corre la completa otra vez. La descripción del PR a `main` lista las corridas enlazadas, sus
     commits y por qué vale la evidencia combinada.
  Además de la verificación completa, se corre el Semgrep de
  `production-board-v2/docs/ERP-AMENAZAS-STRIDE.md` §3 y se compara con su tabla; un hallazgo que no esté en ella se
  presenta a David antes de abrir el PR. Si Semgrep no está instalado, se reporta como no ejecutada y no se instala sin
  su OK.
- Tras cada fusión en `dev` o `main`, correr `npm run erp:sincronizar` desde `production-board-v2` (David,
  2026-10-29); no mover el portal, reiniciar la API ni desplegar a mano. El portal local sigue a `dev`, salvo durante una vista previa
  (`--vista-previa <rama>`, §Ramas y sesiones), y Railway sigue a `main`, nunca a `dev`. Solo despliega con autorización vigente; si no la hay, `--revisar` o `--sin-railway`. No migra la
  base de Railway: si `main` trae migraciones nuevas, pedir OK a David. No se da por terminado sin su tabla final en ✓.

## Continuidad y herramientas de IA
- Al retomar, leer `docs/CONTINUIDAD-IA.md`: distingue antecedentes, decisiones vigentes y estado comprobable. Confirmar
  rama, commit y cambios con Git; una nota histórica no acredita el estado actual ni amplía una autorización.
- El verificador puede inspeccionar y ejecutar pruebas pertinentes con el aislamiento de §Verificación. Solo puede
  producir resultados y temporales propios de las pruebas; no modifica fuentes, debilita pruebas ni corrige hallazgos.
  Para cambios documentales, verificar lectura, referencias y diff; no ejecutar suites del ERP sin una razón funcional.
- Subagentes del proyecto en `.claude/agents/`: `revisor-spec` revisa el diff, sin editar ni ejecutar, contra las
  decisiones del laboratorio, la SPEC y la guía de módulos; es obligatorio antes de fusionar en `dev` y opcional antes
  del commit. `verificador-navegador` corre en el arnés aislado las suites de navegador y de API del módulo tocado
  (máximo 12 suites o 15 minutos; si son más, la sesión las corre con `npm run test:navegador-completo -- --suites`, Infraestructura); es obligatorio antes de fusionar en `dev` todo cambio que
  toque la web o la API de un módulo. La descripción del PR lleva el resultado de ambos: hallazgos, la tabla de
  discrepancias SPEC–código, suites corridas y lo no ejecutado. Desde la segunda ronda de `revisor-spec`, quien lo
  invoca le pasa el número de ronda, el informe anterior (guardado en `production-board-v2/test-results/revision/`) y
  el diff solo de lo cambiado desde esa ronda; si tras la ronda 3 queda un hallazgo importante abierto, se replantea el
  enfoque con David y no hay ronda 4 sin su OK; el PR dice cuántas rondas hubo (`REVIEW.md`, «Rondas de revisión»).
  Las rondas se cierran antes de abrir el PR; si hay que corregir con el PR ya abierto, las correcciones se juntan y se
  suben en un solo push, porque cada push a un PR abierto vuelve a correr el CI y sus minutos se pagan.
  `revisor-seguridad` revisa, sin editar ni ejecutar, contra `production-board-v2/docs/ERP-AMENAZAS-STRIDE.md`. Es
  obligatorio antes de abrir un PR cuyo «Riesgo» sea alto (plantilla de PR) y antes de cada PR de `dev` a `main`, sobre
  el diff de `dev` contra `main`. Sigue las mismas reglas de rondas que `revisor-spec`. Su resultado va en la
  descripción del PR.
  Ninguno de los tres edita, corrige ni integra. El Bash
  de `verificador-navegador` pasa por `.claude/hooks/guardia-verificador.mjs`, que bloquea escrituras, Git, la base de trabajo y suites fuera del arnés; es
  una lista de exclusión (solo corre si se aceptó la confianza de la carpeta), así que su `git status` final sigue valiendo.
- Auditoría periódica (David, 2026-12-15; `docs/specs/SPEC-AUDITORIA.md`): en construcción, todavía no se corre (falta el
  examen reservado, S2E de `docs/specs/PLAN-AUDITORIA.md`). Después, el skill `/auditoria` la correrá a mano con
  `auditor-avance`, `cazador-bugs` y `revisor-seguridad`. Solo observa: no corrige, no abre PR y no sustituye las revisiones
  de cada PR. Escribe en `_privado/auditoria/`; Claude Duet, asistente de David, lee solo `_privado/auditoria/duet/`.
- `REVIEW.md` (raíz) fija qué es un fallo, la gravedad y los errores repetidos; `revisor-spec` lo lee en cada revisión.
- Un commit solicitado incluye solo archivos o fragmentos de la tarea previamente revisados. Conservar el índice y
  trabajo ajenos; si no se puede separar con seguridad, detener solo el commit. No incrementar versiones ni hacer push
  o abrir PR sin petición explícita. En Claude, `mycommit` está desactivada en este proyecto: usar `erp-commit`.
- Antes de usar una biblioteca o modificar una integración, identificar la versión del proyecto y consultar Context7;
  si no está disponible, usar documentación oficial y señalar la incertidumbre. Enviar solo consultas públicas, sin
  código, rutas, datos ni secretos del ERP. `.mcp.json` declara el Context7 existente para Claude, sin credenciales.

## Tarea activa de captura
- Antes de continuar trabajo en este worktree, leer `docs/specs/PLAN-CIERRE-CAPTURA-ORDEN.md`, luego el corte más reciente de `docs/tareas/CAPTURA-ACTIVA.md`, y contrastar rama, HEAD, índice y diff.
- Confirmar Git antes de atribuir estado y checkpoint al árbol actual; al iniciar otro sprint, mantener solo uno y una tarea en curso.
- Ese registro es la única fuente del estado de captura; no usar el registro de performance ni memoria histórica como
  relevo. Respetar el rol pedido: revisión no autoriza implementación. Solo tomar el relevo si indica disponible.
- David autorizó el 2026-10-14 un commit local por cada sprint de Captura terminado desde S8, sin esperar otra orden. Aplicar la selección y revisión de archivos de la sección «Continuidad y herramientas de IA»; no hacer push, merge, PR ni despliegue por esta autorización.
