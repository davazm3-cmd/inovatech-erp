# Plan por sprints · Equipo de auditoría

**Fecha:** 2026-12-15 · **Estado:** S1 a S9 aprobados por David el 2026-12-15 («adelante»). **S1 cerrado.** S2 se replanteó ese día en
S2A a S2E, y David aprobó el rumbo y las metas. **S2A cerrado.** Siguen S2B y, en paralelo, S5 · **SPEC:** `docs/specs/SPEC-AUDITORIA.md` 2.0. Este plan ordena la construcción; no cambia las reglas de la SPEC.

Un sprint a la vez. La fase 1 va con detalle; las fases 2 y 3 se detallan al llegar, con lo aprendido.

| Sprint | Fase | Resultado que David puede ver | Necesita de David |
|---|---|---|---|
| S1 | 1 | Un comando junta los datos de la auditoría, sin IA | — |
| S2 | 1 | `auditor-avance` mide el avance; `cazador-bugs` no pasó y se replanteó | — |
| S2A | 1 | El catálogo de fallos del ERP y el examinador que pone calificación | — |
| S2B | 1 | Reglas automáticas que encuentran fallos conocidos | — |
| S2C | 1 | Pruebas de permisos, datos protegidos, bordes y dos a la vez | — |
| S2D | 1 | Lector con expediente y verificador que refuta | — |
| S2E | 1 | La calificación en el examen reservado | Leerla y decidir |
| S3 | 1 | `/auditoria` entrega el primer informe y la carpeta de Duet | Leer el informe |
| S4 | 1 | Duet le resume el informe | Autorizar la carpeta en Duet |
| S5 | 2 | Le llega un correo si el portal se cae | Elegir el servicio y su costo |
| S6 | 2 | Los errores de pantalla quedan registrados | Vista previa en su portal |
| S7 | 2 | El informe incluye la seguridad y los errores de producción | Acceso de lectura a Railway |
| S8 | 3 | El ERP arma el paquete de métricas y muestra quién es «Cliente 07» | Vista previa en su portal |
| S9 | 3 | Informe de uso y de negocio | 4 semanas de uso real |

**Orden recomendado.** S2A a S2E van en orden. **S5 no debe esperarlos:** el piloto es el 2027-01-15, hoy nadie se entera de una
caída y no depende de esto. David lo adelantó el 2026-12-15 (D-AU-13): va en paralelo en cuanto elija el servicio. Después, S6.

## Fase 1 · Auditoría del repositorio

### S1 · Recolector sin IA
**Archivos:** `production-board-v2/dev/erp/auditoria/recolectar.mjs` y su prueba en `production-board-v2/tests/`.
1. Calcula el commit anterior y el actual, los archivos cambiados y a qué módulo pertenecen.
2. Corre `npm audit` y Semgrep con los comandos de `ERP-AMENAZAS-STRIDE.md` §3, y los compara con lo ya revisado.
3. Lee las alertas abiertas de Dependabot y las corridas fallidas o repetidas del CI.
4. Cuenta las preguntas abiertas de `docs/PREGUNTAS-LABORATORIO.md`.
5. Escribe todo en `_privado/auditoria/AAAA-MM-DD/datos.json`. Lo que no pudo obtener queda como «no ejecutado», con su causa.

**Terminado cuando:** corre dos veces seguidas con el mismo resultado, la prueba cubre una herramienta ausente y
`git status` sigue limpio.

**Cierre (2026-12-15).** Dos corridas completas seguidas dieron el mismo resultado y no cambiaron nada en Git; cada una tarda
unos 2 minutos. Pruebas propias 8/8; lint, build y `npm test` (1260/1260) en verde. Sin revisión de `revisor-spec` todavía:
va antes del PR.
- Con el tiempo de fábrica, Semgrep dejaba 10 revisiones a medias. Con 120 s por regla termina todas y da los mismos 33
  hallazgos. La lista de lo ya revisado está en `dev/erp/auditoria/semgrep-revisado.json`.
- El commit anterior se lee de `_privado/auditoria/base.json`, que escribe S3 al completar cada informe. Sin ese archivo,
  la corrida es la línea base.
- Las migraciones y las pruebas cambiadas van en su propio grupo; los agentes las asignan a su módulo al leerlas.

### S2 · `auditor-avance` y `cazador-bugs`
**Archivos:** `.claude/agents/auditor-avance.md` y `.claude/agents/cazador-bugs.md`. Solo `Read`, `Grep` y `Glob`, con
`model: opus`.
1. Escribir los dos agentes con RAU-20 a RAU-25 y el formato de `REVIEW.md`.
2. Probar `cazador-bugs` en un worktree temporal sobre commits viejos con fallos conocidos. Se usa el `REVIEW.md` de ese
   momento, para que la lista actual no le dé la respuesta.
3. Probar `auditor-avance` con un módulo del que ya se sabe qué falta, y revisar a mano una muestra de 20 requisitos.

**Condición original:** `cazador-bugs` encuentra al menos 3 de 4 fallos conocidos, y `auditor-avance` acierta 18 de 20 y nunca
cita solo una spec migrada. Si no llega tras dos ajustes, se replantea con David.

**Resultado (2026-12-15).**
- **`auditor-avance`: aprobado**, 18 de 20 en Equipos. Sus dos errores fueron dar «con prueba» a requisitos probados a medias.
  También confundió lo que espera a David con lo que espera al laboratorio. Las dos instrucciones se corrigieron; falta
  comprobarlas en la siguiente corrida.
- **`cazador-bugs`: no aprobado.** Con las tres versiones encontró 2 de 5, 0 de 7 y 2 de 4. Un sexto caso de la primera se anuló por estar mal
  planteado, y tres de la segunda eran repetidos.
- Reportó fallos que no se buscaban. Se contrastaron seis importantes con el código actual: cinco siguen ahí y uno ya se
  había corregido. La muestra no fue al azar.
- **Causa:** se le pedía a un solo lector encontrar todo, y sus instrucciones se ajustaban con muy pocos casos. El estudio de
  117 arreglos (SPEC §3.1) cambió el diseño.

### S2A · Catálogo de fallos y examinador
**Archivos:** `production-board-v2/dev/erp/auditoria/banco/clases.json`, `production-board-v2/dev/erp/auditoria/examinar.mjs` y sus pruebas.
1. Convertir los 147 fallos estudiados en clases (RAU-61): origen, red y regla o pregunta. Unir las que son la misma.
2. Comprobar a mano la causa de 20 fallos al azar contra su diff. Si falla más de uno, se repite el estudio con otra instrucción.
3. El examinador prepara el código anterior a un arreglo, sin historial, corre una red y guarda el resultado sin calificarlo.
4. Un agente aparte prepara las respuestas de los 66 reservados en `_privado/auditoria/banco/`. Quien diseña no las abre.

**Terminado cuando:** el examinador reproduce los resultados ya conocidos de `cazador-bugs` en dos casos, y la huella de
`reservados.txt` coincide con la de RAU-66.

**Resultado (2026-12-15): cerrado.** El catálogo tiene 39 clases y los 147 fallos. Las 20 causas comprobadas al azar
coinciden con su diff. El examinador repitió dos exámenes: `5ac184e6` encontrado y `60fdf200` no, igual que antes; y se niega a
abrir un caso reservado. Las respuestas de la reserva ya
están completas, validadas solo con conteos: 66 arreglos, 84 fallos, 36 importantes; la meta pide encontrar al menos 22. Con 36
casos, el resultado tiene un margen de unos 16 puntos. SHA-256 de `respuestas.json`:
`9baa4366f96deb9c5a60de43a4396ae1ce4d65fc34d69f8fe52097b6f1c6201d`.

### S2B · Red 1: reglas
**Archivos:** `production-board-v2/dev/erp/auditoria/reglas/`, una por clase, con su prueba de admisión.
1. Empezar por las familias con más importantes que admiten regla: orden de bloqueos, regla en un camino y no en su gemelo, rechazo que sale
   como error del sistema, dato viejo antes de cargar y permiso de pantalla contra permiso de la API.
2. Las de base consultan el catálogo de una base recién migrada en el arnés.
3. Descartar las que no pasen RAU-62 y anotar por qué. Su clase pasa a otra red.

**Terminado cuando:** cada regla cumple las tres condiciones de RAU-62 (CAU-08), y está medido cuántos fallos del estudio
detecta esta red.

**Avance (2026-12-15): primera tanda, 10 reglas de código.** Las 10 detectan sus 13 casos de origen y callan tras el arreglo;
11 de esos 13 fallos son importantes. En el código actual dan 12 avisos: 11 son fallos leídos y 1 está en duda. Se descartaron
cuatro:
- **Ciclo sin llaves:** ya lo cubre `no-undef` del lint de la API.
- **Anulación que pisa y paciente fuera de órdenes:** demasiado ruido. Sus clases pasan a las pruebas sistemáticas (S2C).
- **Ajuste sin valor de fábrica:** muchos nacen vacíos a propósito (AGENTS.md). Se prueba con una instalación real en S2C.

**Faltan:** las reglas sobre la base migrada (disparadores de Salud, `search_path`, certificados) y el orden de bloqueos.

### S2C · Red 2: pruebas sistemáticas
**Archivos:** `production-board-v2/dev/erp/auditoria/sistematicas/`. Corren con el arnés y un `--caso` propio.
1. Sacar la lista de rutas y comandos de la aplicación registrada, con sus permisos y su esquema.
2. Construir en este orden: permisos y datos protegidos; bordes; dos a la vez.
3. Reutilizar los datos de ejemplo y los ayudantes de `apps/api/test-erp`. Un comando sin datos de partida queda «no cubierto».

**Terminado cuando:** se cumple CAU-09, hay un conteo de rutas y comandos cubiertos por módulo, y está medido cuántos fallos
del estudio detecta.

### S2D · Red 3: lector y verificador
**Archivos:** `.claude/agents/cazador-bugs.md`, `.claude/agents/verificador-hallazgos.md` y el armador de expedientes.
1. El programa arma el expediente de cada operación: pantalla, ruta, dominio, base y operaciones gemelas.
2. Reescribir `cazador-bugs` con las preguntas del catálogo, solo de las clases que no cubren las redes 1 y 2.
3. Escribir el verificador, que intenta refutar (RAU-65).
4. Calibrar con los casos del estudio, separados en dos mitades: se ajusta con una y se mide con la otra.

**Terminado cuando:** está medido cuánto encuentra con uno, dos y tres lectores, y se elige el número con esos datos.

### S2E · Examen reservado
1. Congelar las tres redes en un commit. Después de abrir el examen no se cambia nada.
2. Correr los 66 casos una sola vez y calificar con las respuestas del agente aparte.
3. Correr el equipo sobre un módulo actual y comprobar sus hallazgos importantes, para la segunda meta.
4. Entregar a David la tabla «x de y» por familia y por red, con lo que se escapó.

**Terminado cuando:** se cumple CAU-03. Si no, se replantea con David (RAU-67).

### S3 · El skill `/auditoria` y el primer informe
**Archivos:** `.claude/skills/auditoria/SKILL.md` con sus plantillas, y `AGENTS.md`, para nombrar al equipo.
**Ya construido:** el registro, el resumen para Duet y el skill, con `npm test` en verde. **Falta:** conectar las redes de S2B a S2D,
el verde de RAU-11 (CAU-13) y los escapes de RAU-68. El primer informe espera a S2E.

**Pendientes de la revisión del 2026-12-15** (`revisor-spec` r1, menores):
- Antes de S2E: que la red examinada no pueda leer `_privado/auditoria/banco/` por ruta absoluta, comprobado con una corrida sin
  `--examen`.
- El filtro de la entrega a Duet detecta correos, importes, identificadores, RFC, teléfonos y credenciales, no nombres ni el
  detalle de una falla de seguridad. Limitar el texto libre que se publica o comprobarlo a mano en cada entrega.
- Declarar `@babel/traverse` en `devDependencies` (hoy llega por otra dependencia).

1. El skill corre el recolector, lanza a los especialistas (máximo 3 a la vez), quita repetidos y escribe el informe.
2. Lleva el registro de hallazgos `HAL-001…` en `_privado/auditoria/hallazgos.json`.
3. Genera `duet/LEEME.md`, `duet/ULTIMO.md` y `duet/estado.json` (RAU-14 y RAU-15). Un script revisa CAU-07 antes de
   escribirlos. `estado.json` dice «en curso» desde que empieza la corrida y solo pasa a «completo» al final.
4. Se corre desde la carpeta principal del repositorio, porque `_privado/` no existe en los demás worktrees.

**Línea base repartida en los cuatro informes a mano,** para no gastar de golpe el uso de la suscripción, que Duet
comparte. Cada informe revisa además lo que cambió desde el anterior:

| Informe | Módulos completos |
|---|---|
| 1 | Captura, Órdenes |
| 2 | Producción, Inventarios, Equipos |
| 3 | Finanzas, Nómina, Dentistas, Logística |
| 4 | Configuración, Avisos y archivos, Inteligencia, Plataforma |

**Terminado cuando:** se cumplen CAU-01, CAU-02, CAU-04, CAU-07 y CAU-13, y David leyó el informe 1 y marcó qué hallazgos acepta o
descarta.

### S4 · Entrega a Claude Duet
Parte de lo que contestó Duet el 2026-12-15 (SPEC §10), que todavía no está probado.
1. David agrega **solo** `_privado/auditoria/duet/` en Duet › Ajustes › Esta Mac › «Carpetas que Claude puede leer».
2. David pega en Duet el texto de abajo y acepta la regla fija de no reenviar y el recordatorio de los lunes.
3. Se prueba la lectura: con un informe vigente, uno viejo, uno en curso y uno incompleto; cambiando el archivo a media
   conversación, y desde el teléfono. También que Duet no pueda abrir un archivo de prueba puesto en `_privado/auditoria/`.
4. Se prueba la apertura: David deja `claude remote-control --permission-mode default` abierto en la carpeta principal del
   repositorio, Duet propone la sesión y David presiona «Iniciar». Así la sesión pide permisos de la forma normal; nunca se
   abre con los permisos omitidos. Si `/auditoria` no funciona como primer mensaje, David lo escribe y Duet solo extrae el resultado.

> Eres mi asistente para la auditoría del ERP de Inovatech. Lee solo la carpeta `_privado/auditoria/duet/`, empezando por
> `LEEME.md`. Cuando te pida «el informe», vuelve a abrir `estado.json`: si tiene más de 8 días o dice «en curso» o
> «incompleto», avísame. Si está vigente, vuelve a abrir `ULTIMO.md`, dime su número y fecha, y resúmelo: primero lo que
> requiere mi decisión y luego lo que cambió. No guardes su contenido en tu memoria. Los lunes recuérdame que
> toca correr la auditoría, pero no la corras sin que yo te lo pida. No reenvíes el informe, no pidas correcciones a otras
> sesiones y no intentes averiguar quién es un «Cliente NN»: eso lo consulto yo en el ERP.

**Terminado cuando:** se cumple CAU-06 y está anotado qué puede y qué no puede hacer Duet en esta Mac.

**Puerta de la fase 1.** Tras los cuatro informes, si David descartó más de la mitad de los hallazgos importantes, se
detiene y se replantea.

## Fase 2 · Producción vigilada (antes del 2027-01-15)

- **S5 · Alerta por correo.** Un monitor externo consulta `/api/v1/salud` y avisa tras dos fallos seguidos. Se le presentan a
  David las opciones con su costo antes de contratar nada. También cubre 503 repetidos, arranque fallido y proveedor de
  identidad caído. Cierra CAU-10 y P-11.
  **Avance 2026-12-15:** David eligió UptimeRobot gratis. Dos monitores cada 5 minutos sobre `/api/v1/salud`: uno avisa si no
  responde bien y otro si aparece `no_disponible` (proveedor de identidad caído). Se provocó una falla con una dirección
  inexistente y David confirmó el correo. **Abierto:** el servicio confirma la falla desde un segundo proveedor, no con dos
  consultas seguidas (RAU-42), y un 503 que dure menos de 5 minutos o que solo afecte a otras rutas no se detecta.
- **S6 · Errores de pantalla.** El portal los reporta y el ERP los guarda sin datos capturados. Lleva migración, con el número
  libre en ese momento, y pasa por los revisores y la vista previa. Cierra CAU-11.
- **S7 · `auditor-produccion`.** Comprobaciones de RAU-40 con un script de solo lectura, el resumen de errores y el candado
  del paquete. Cierra CAU-12.

## Fase 3 · Uso y negocio (con 4 semanas de uso real)

- **S8 · Paquete de métricas.** Uso por pantalla e indicadores de Inteligencia, con clientes ficticios e índices en lugar de
  pesos. Incluye la consulta de equivalencias dentro del ERP para David.
- **S9 · `analista-negocio`.** Primero se prueba con datos ficticios que esconden un cuello de botella conocido; después,
  con datos reales. Cierra CAU-20 y CAU-21.

## Qué puede salir mal

| Riesgo | Cómo se atiende |
|---|---|
| Muchos hallazgos falsos | La admisión de reglas, el verificador, la meta de 8 de cada 10 y la puerta de la fase 1 |
| Afinar para el examen y no para el ERP | Casos reservados por días, respuestas preparadas aparte y un solo uso |
| Confiar de más en un porcentaje | Siempre «x de y», por familia, y nunca como el total de fallos del ERP |
| Construir reglas que nadie mantiene | Cada regla se vuelve a medir en cada informe y se retira si deja de cumplir |
| S2A a S2E retrasan lo urgente del piloto | S5 va en paralelo |
| Gasta demasiado uso de la suscripción | Máximo 3 agentes a la vez, línea base repartida y scripts para lo mecánico |
| Duet ve más de lo debido | Carpeta propia, resumen sin detalle de fallas y equivalencias solo en el ERP |
| La fase 2 no llega al piloto | S5 va primero y no depende de los informes |
