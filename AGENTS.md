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
- **Sin GitHub Actions** (David, 2026-12-15: se cobran y ya no hay créditos). No se lanza ninguna corrida en GitHub, ni
  siquiera el job barato de cada PR; toda la verificación se corre en local. `ci.yml` sigue en el repositorio (`npm run
  verificar` lee de ahí el control de migraciones) y se lanza solo con cada PR, así que el último commit de toda rama que
  se suba a un PR lleva `[skip ci]` en su mensaje. La fusión en `dev` también lo lleva en el asunto (`gh pr merge <n>
  --merge --subject "… [skip ci]"`), porque ese commit es la punta del PR de `dev` a `main`. En el título o la
  descripción del PR no cuenta. Si aun así arranca una corrida, se cancela y se le dice a David. Solo David reactiva
  Actions.
- Lo que hacía el job barato se corre en local antes de abrir cada PR a `dev` o `main`: `npm run verificar`; el oráculo
  de dinero (`node tests/oraculo/calc-spec.mjs > /dev/null && git diff --exit-code -- tests/oraculo/resultados-spec.json`,
  desde `production-board-v2`, y su `resumen` debe decir 70/70, sondas 35/35 y comprobaciones 8/8) y `gitleaks git . --redact --no-banner` desde la raíz, sobre todo el historial. Un fallo
  de cualquiera detiene la fusión. La descripción del PR dice que GitHub Actions no corrió por indicación de David.
- Las suites de navegador del módulo tocado se corren en local antes de fusionar en `dev`. El plan lo da
  `git diff --name-only origin/dev...HEAD | node dev/erp/suites-por-cambio.mjs`; hasta 12 suites las corre `verificador-navegador`; si pasa de 12, la sesión corre el
  plan con `npm run test:navegador-completo -- --suites "<lista>"`; si el plan recomienda la verificación completa
  (núcleo o más de 24 suites), se corre `npm run test:navegador-completo` entero. Cada PR lleva en
  su descripción la verificación local con el arnés (§Verificación). Toda descripción de PR sigue `.github/pull_request_template.md`, también cuando el PR se abre con `gh`
  (GitHub solo la rellena sola en la web). Despliegues, tareas programadas, servicios pagados o recursos de nube requieren autorización explícita
  de David.
- Antes de abrir cada PR de `dev` a `main` se corre en local, sobre el commit de `dev` que va a pasar, la verificación
  completa (David, 2026-12-15; sustituye la corrida en GitHub del 2026-11-21), desde `production-board-v2`
  y con el Mac sin otras pruebas (turno de `test:api`): `npm run verificar`, `npm run test:api -- --seguir` (todos los
  grupos aunque uno falle), `npm run test:db-isolation` y `npm run test:navegador-completo` (las 4 partes de navegador y
  las suites de instalación de `ci.yml`, una tras otra en el arnés). Si algo entra a `dev` después, se cubre lo que trajo
  (sus suites o herramientas) y se vuelve a correr `npm run verificar` sobre la punta; salvo
  que `git diff --name-only <commit probado> origin/dev` muestre solo archivos `.md` o de `production-board-v2/apps/web/`,
  se repiten además `npm run test:db-isolation` y `npm run test:api -- --seguir` sobre la punta. El PR
  a `main` lleva la tabla con lo aprobado, fallido y omitido de cada comando, el commit probado, que el árbol estaba
  limpio (`git status --porcelain` vacío) y la lista de lo que entró después. Como máximo un PR de
  `dev` a `main` por día, en hora de México (David, 2026-11-26). Un segundo pase el mismo día solo va con el OK
  explícito de David para ese pase.
  Si algo falla en la verificación completa local, se lee su registro y se dice si parece intermitente (tiempos,
  infraestructura, no se reproduce) o real. Lo intermitente se repite una vez, solo lo que falló; si vuelve a fallar, se
  trata como real. Lo real se corrige por su rama y su PR a `dev`, y se cubre como «algo que entra a `dev` después».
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
  suben en un solo push, con `[skip ci]` en el último commit.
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
