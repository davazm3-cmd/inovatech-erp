<!-- Plantilla de AGENTS.md. Si el PR se abre con gh, copiar estas secciones: GitHub solo la rellena sola en la web. -->

## Qué cambia y por qué
<!-- Resumen corto y sus identificadores (CA-, AUD-, H-, DP). -->

## Cómo se probó
<!-- Verificación local con el arnés (AGENTS.md §Verificación). Si el gancho Stop avisó de un fallo sin corregir, va aquí como fallida o no ejecutada. -->

| Comprobación | Aprobadas | Fallidas | Omitidas | No ejecutadas |
|---|---|---|---|---|
|  |  |  |  |  |

- **verificador-navegador:** suites corridas, resultado y lo no ejecutado (o «no aplica: no toca la web ni la API de un módulo»).
- **revisor-spec:** número de rondas y hallazgos (importantes, detalles menores, fallos que ya estaban) con su estado final. Las rondas se cierran antes de abrir el PR; correcciones posteriores, en un solo push.
- **revisor-seguridad:** número de rondas y hallazgos con su estado final (o «no aplica: riesgo bajo o medio»).
- **PR de `dev` a `main`:** tabla de la verificación local completa (`verificar`, `test:api -- --seguir`, `test:db-isolation`, `test:navegador-completo`) con lo aprobado, fallido y omitido de cada uno, el commit probado, el árbol limpio (`git status --porcelain`) y lo que entró a `dev` después y cómo se cubrió (AGENTS.md, Infraestructura); o, si se usó el CI en GitHub, enlace a la corrida completa del CI sobre `dev`, o a la completa original más las dirigidas en verde, con sus commits y por qué vale la evidencia combinada (AGENTS.md, Infraestructura). Si se usa una corrida completa de la rama de un PR: los dos árboles (`origin/dev^{tree}` y el del commit probado) o la lista de archivos `.md` que cambiaron entre ese commit y `origin/dev`. Resultado de Semgrep (ERP-AMENAZAS-STRIDE.md §3) comparado con su tabla.

## Discrepancias SPEC–código
<!-- La tabla de revisor-spec con las tres salidas para que elija David (REVIEW.md), o «ninguna». -->

## Riesgo
<!-- Bajo, medio o alto, y por qué. Alto si toca dinero o precios, permisos o autorización, migraciones, despliegue o
     infraestructura, .github/workflows, .githooks o .claude/hooks. -->

## Cómo se deshace
<!-- Pasos concretos. Migración: no se revierte editándola, sino con una migración nueva (decir cuál). Configuración
     versionada o datos: cómo se regresa. Si ya llegó a main: qué pasa con el entorno desplegado. -->
