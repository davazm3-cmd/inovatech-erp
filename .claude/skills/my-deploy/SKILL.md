---
name: my-deploy
description: Preparar o realizar un despliegue solicitado del proyecto, respetando su destino real y la autorización de infraestructura.
---

# Despliegue

Lee `AGENTS.md` de la raíz del repositorio y las instrucciones aplicables antes de preparar el despliegue.

- Identifica con evidencia el proveedor, proyecto, servicio, entorno y revisión que se pretende desplegar. No presupongas que existen staging, producción, ramas de base de datos ni servicios concretos. Si el destino no está confirmado, detén esa parte y pide el dato faltante.
- Prepara un resultado revisable con el destino, los cambios y la verificación disponible. Según AGENTS, los despliegues, tareas programadas, servicios pagados y recursos de nube requieren autorización explícita de David. La activación de esta skill, el nombre «staging», una fusión o un hotfix no sustituyen esa autorización. Comprueba que la autorización vigente cubra el destino y la acción antes de ejecutarla; si falta, solicítala sobre la propuesta concreta.
- Respeta el flujo de ramas de AGENTS: cambios por una rama o worktree desde `dev`; a `main` solo por pull request desde `dev`, con el OK de David y la verificación local con el arnés en la descripción (el CI solo corre a mano desde el 2026-10-20). Preparar un despliegue no autoriza commit, push ni merge.
- En este ERP el despliegue se hace con `npm run erp:sincronizar` desde `production-board-v2` (Node 22), no con
  `railway up` ni pasos a mano: pone al día las ramas locales, deja el portal local en `dev`, despliega Railway desde
  `main` y compara la huella del código y la última migración en los 8 lugares. Sin autorización para Railway, usa
  `--sin-railway`; para solo comparar, `--revisar`. No migra la base de Railway ni fusiona: si avisa de migraciones o de
  `main` atrás de `dev`, informa y pide el OK. Reporta su tabla final; con código 1 no está desplegado.
- Conserva cambios, ramas y worktrees de otras sesiones. No uses credenciales, datos, dominios ni despliegues de LABDEN; no abras `ops/incidents/dumps` ni reproduzcas secretos.
- Si se autoriza y ejecuta un despliegue, informa el destino, la revisión y el resultado observado. Si no se ejecutó o no se pudo comprobar, indícalo sin declararlo exitoso.
