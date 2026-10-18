---
name: myreview
description: Inspeccionar cambios y ejecutar pruebas pertinentes en aislamiento, sin modificar fuentes, corregir hallazgos ni integrar ramas.
---

# Verificación sin modificar fuentes

Lee `AGENTS.md` de la raíz del repositorio y las instrucciones aplicables. Identifica la rama, el estado local y el conjunto de cambios solicitado; distingue los cambios de otras sesiones y conserva todo el trabajo pendiente.

- Revisa el alcance acordado contra la SPEC, las convenciones y las reglas vigentes. No modifiques código fuente ni definiciones de pruebas, no prepares commits ni hagas commit, push, merge o eliminación de ramas/worktrees. Una recomendación de integración no autoriza ejecutarla.
- Examina la seguridad pertinente al cambio: dependencias, referencias a secretos y controles de backend/frontend, con evidencia concreta. No reproduzcas valores sensibles ni abras `ops/incidents/dumps`; respeta las restricciones sobre LABDEN.
- Inspecciona las pruebas y la evidencia existente. Puedes ejecutar las pruebas pertinentes al alcance después de leer sus scripts. Las suites de base de datos y navegador se ejecutan dentro de `production-board-v2/dev/erp/entorno-prueba.mjs`, siguiendo §5.3 de `docs/specs/PLAN-CONSTRUCCION-CAPTURA-ORDEN.md` y `production-board-v2/docs/ERP-LOCAL-MAC.md` §5; `test:db-isolation` usa su clúster desechable. Usa casos propios y puertos libres, sin detener procesos de otras sesiones ni operar sobre datos reales o la base de trabajo.
- Puedes generar resultados, logs, capturas y temporales propios de las pruebas, en sus rutas previstas e ignoradas o en un temporal propio. No modifiques código fuente ni definiciones de pruebas, no actualices snapshots esperados, no rebajes aserciones y no corrijas hallazgos. Si una comprobación requiere esas acciones, informa el bloqueo y pásalo al corrector. Las modificaciones deliberadas para evaluar tests requieren otro alcance autorizado y aislado.
- Para cambios exclusivamente documentales, verifica lectura, referencias y diff; no ejecutes suites del ERP para validar texto.
- Entrega cada hallazgo con archivo y línea, impacto, regla afectada y mejora propuesta. Distingue evidencia estática, resultados de ejecución disponibles y aspectos no verificables. Registra pruebas aprobadas, fallidas, omitidas y no ejecutadas sin declarar verde lo que no se comprobó.
