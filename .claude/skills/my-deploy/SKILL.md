---
name: my-deploy
description: Preparar o realizar un despliegue solicitado del proyecto, respetando su destino real y la autorización de infraestructura.
---

# Despliegue

Lee `AGENTS.md` de la raíz del repositorio y las instrucciones aplicables antes de preparar el despliegue.

- Identifica con evidencia el proveedor, proyecto, servicio, entorno y revisión que se pretende desplegar. No presupongas que existen staging, producción, ramas de base de datos ni servicios concretos. Si el destino no está confirmado, detén esa parte y pide el dato faltante.
- Prepara un resultado revisable con el destino, los cambios y la verificación disponible. Según AGENTS, los despliegues, tareas programadas, servicios pagados y recursos de nube requieren autorización explícita de David. La activación de esta skill, el nombre «staging», una fusión o un hotfix no sustituyen esa autorización. Comprueba que la autorización vigente cubra el destino y la acción antes de ejecutarla; si falta, solicítala sobre la propuesta concreta.
- Respeta el flujo de ramas de AGENTS: cambios por una rama o worktree desde `dev`; a `main` solo por pull request desde `dev`, con el OK de David y los cinco jobs de CI en verde. Preparar un despliegue no autoriza commit, push ni merge.
- Conserva cambios, ramas y worktrees de otras sesiones. No uses credenciales, datos, dominios ni despliegues de LABDEN; no abras `ops/incidents/dumps` ni reproduzcas secretos.
- Si se autoriza y ejecuta un despliegue, informa el destino, la revisión y el resultado observado. Si no se ejecutó o no se pudo comprobar, indícalo sin declararlo exitoso.
