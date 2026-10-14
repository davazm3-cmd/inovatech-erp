---
name: erp-commit
description: Preparar o crear un commit solicitado del ERP con solo los archivos o fragmentos de la tarea, preservando el trabajo ajeno y sin publicar automáticamente.
---

# Commit por tarea

Lee `AGENTS.md` en la raíz del repositorio. Esta skill sustituye el flujo personal `mycommit` únicamente en este proyecto; `.claude/settings.json` desactiva ese nombre. Invocarla no autoriza por sí sola commit, push, PR, merge ni cambio de versión: identifica qué acción pidió el usuario.

1. Inspecciona rama, `git status --short`, diff de trabajo y diff del índice. Delimita la tarea por archivos y, si son compartidos, por fragmentos. Revisa también el contenido pertinente de archivos nuevos. No infieras propiedad solo porque un archivo está modificado. Conserva el trabajo y el índice de otras sesiones.
2. Presenta o verifica la lista concreta de cambios de la tarea y su diff antes de preparar el commit. Si hay cambios ajenos ya staged, o no puedes separar los fragmentos con seguridad, detén solo el commit y explica el impedimento. No vacíes ni reconstruyas el índice ajeno, no uses reset, checkout, restore, stash o limpieza para resolverlo.
3. Solo cuando se haya solicitado preparar o crear el commit, añade rutas explícitas con `git add -- <ruta...>` si todo su diff pertenece a la tarea. Para archivos compartidos selecciona únicamente los fragmentos revisados, por ejemplo con `git add -p -- <ruta>`. Nunca uses `git add -A`, `git add .`, `git add --all` ni comodines para capturar todo. Relee el diff staged completo y su lista de rutas; si apareció trabajo ajeno, no lo retires ni lo incluyas: informa y detén el commit.
4. Verifica que el índice incluya solo el alcance autorizado y que no exponga datos reales, credenciales ni archivos privados. No reproduzcas secretos. Revisa los hooks pertinentes antes de invocarlos y registra la verificación disponible. Para documentación basta lectura, referencias y diff; no ejecutes suites del ERP sin motivo funcional. No incrementes versiones ni cambies manifiestos/lockfiles por el hecho de hacer un commit.
5. Crea el commit solo si el usuario lo pidió, en la rama de la tarea desde `dev`, siguiendo AGENTS. Si estás en `main` o `dev`, no traslades un árbol compartido a otra rama automáticamente: informa que falta la rama de tarea adecuada. No uses amend, force ni `--no-verify`; no añadas atribuciones automáticas. Si un hook falla, informa el fallo o corrígelo solo dentro del alcance autorizado.
6. Push y PR son acciones independientes: ejecútalas únicamente si se solicitaron explícitamente, con su destino identificado y respetando el OK de David para main. No abras un PR ni publiques por defecto. No hagas merge ni borres ramas/worktrees como parte de esta skill.

Entrega: archivos o fragmentos seleccionados, verificación y acciones realmente realizadas. Si hubo commit, indica rama y hash; si solo se preparó, dilo. Nunca declares push/PR hechos sin evidencia.
