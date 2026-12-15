# Plan por sprints · Equipo de auditoría

**Fecha:** 2026-12-15 · **Estado:** **aprobado por David el 2026-12-15** («adelante»). **S1 cerrado** el 2026-12-15; sigue S2 · **SPEC:** `docs/specs/SPEC-AUDITORIA.md`
1.0. Este plan ordena la construcción; no cambia las reglas de la SPEC.

Un sprint a la vez. La fase 1 va con detalle; las fases 2 y 3 se detallan al llegar, con lo aprendido.

| Sprint | Fase | Resultado que David puede ver | Necesita de David |
|---|---|---|---|
| S1 | 1 | Un comando junta los datos de la auditoría, sin IA | — |
| S2 | 1 | Los dos agentes nuevos encuentran errores ya conocidos | — |
| S3 | 1 | `/auditoria` entrega el primer informe y la carpeta de Duet | Leer el informe |
| S4 | 1 | Duet le resume el informe | Autorizar la carpeta en Duet |
| S5 | 2 | Le llega un correo si el portal se cae | Elegir el servicio y su costo |
| S6 | 2 | Los errores de pantalla quedan registrados | Vista previa en su portal |
| S7 | 2 | El informe incluye la seguridad y los errores de producción | Acceso de lectura a Railway |
| S8 | 3 | El ERP arma el paquete de métricas y muestra quién es «Cliente 07» | Vista previa en su portal |
| S9 | 3 | Informe de uso y de negocio | 4 semanas de uso real |

**Orden recomendado.** S5 y S6 empiezan al terminar S4, sin esperar los cuatro informes a mano: el piloto es el 2027-01-15 y
hoy nadie se entera de una caída.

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

**Terminado cuando:** `cazador-bugs` encuentra al menos 3 de 4 fallos conocidos, y `auditor-avance` acierta 18 de 20 y
nunca cita solo una spec migrada (CAU-03 y CAU-05). Si no llega tras dos ajustes, se replantea con David.

### S3 · El skill `/auditoria` y el primer informe
**Archivos:** `.claude/skills/auditoria/SKILL.md` con sus plantillas, y `AGENTS.md`, para nombrar al equipo.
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

**Terminado cuando:** se cumplen CAU-01, CAU-02, CAU-04 y CAU-07, y David leyó el informe 1 y marcó qué hallazgos acepta o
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
| Muchos hallazgos falsos | La calibración de S2, el registro de descartados y la puerta de la fase 1 |
| Gasta demasiado uso de la suscripción | Máximo 3 agentes a la vez, línea base repartida y scripts para lo mecánico |
| Duet ve más de lo debido | Carpeta propia, resumen sin detalle de fallas y equivalencias solo en el ERP |
| La fase 2 no llega al piloto | S5 va primero y no depende de los informes |
