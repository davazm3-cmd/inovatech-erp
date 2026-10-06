# Trabajo en Inovatech ERP

ERP de un solo laboratorio dental (piloto de LABDEN 2.0). Código en `production-board-v2/`; especificación y plan de la
Captura de orden en `docs/specs/`; convenciones técnicas en `production-board-v2/docs/ERP-GUIA-MODULOS.md`.

## Ramas y sesiones
- Siempre existen `main` y `dev`. Todo cambio va a `dev`; a `main` solo se pasa con el OK de David, por pull request
  desde `dev`. `main` está protegida: sin forzar ni borrar, y el pull request exige los cinco jobs de CI en verde.
- Cada característica trabaja en su rama o worktree que sale de `dev`; al terminarla se fusiona en `dev` y se elimina.
- Una sola sesión escribe mientras dura la limpieza previa a la primera subida a GitHub. Después, como máximo 2 o 3
  sesiones en paralelo, cada una con su área y su rama; nunca dos sobre el mismo archivo o la misma migración.
- Repositorio privado `davazm3-cmd/inovatech-erp`. No cambiar propiedad, visibilidad ni licencias.

## Dominio y seguridad
- Un laboratorio por instalación: se configura y valida en el servidor; nunca se confía en un id del navegador ni se
  quitan filtros por `laboratory_id` para simplificar. Claves compuestas `(laboratory_id, id)`.
- Sin autoservicio de laboratorios, selector entre laboratorios ni suscripciones de plataforma.
- No crear reglas fiscales, comerciales ni clínicas sin información confirmada por el laboratorio: lo que falta queda
  como configuración sin valor de fábrica o como decisión pendiente.
- Nunca versionar datos reales, credenciales ni `.env`. Desarrollo y pruebas usan datos de ejemplo.
- No usar credenciales, datos, dominios ni despliegues de LABDEN. LABDEN es solo evidencia de lectura: no se copia su
  código y nunca se abre `ops/incidents/dumps`.

## Migraciones
- Número siguiente libre al crearla, una por tema. Desde cero deben pasar siempre la base de desarrollo (base nueva →
  migraciones → semillas → auditoría) y la instalación real (migraciones → `npm run instalar`, sin datos de ejemplo).
- Ningún dato de ejemplo ni regla «solo sintético» en las migraciones: los ejemplos viven en `apps/api/src/semillas`.
- La limpieza previa a la primera subida las reescribe por última vez (decisión de David del 2026-10-05). Desde la
  primera subida, una migración que ya está en `dev` o `main` no se edita: se corrige con una nueva.

## Verificación
- Leer los scripts antes de ejecutarlos. Las suites de base de datos y navegador corren solo con el arnés aislado
  `production-board-v2/dev/erp/entorno-prueba.mjs`; nunca contra la base de trabajo.
- Desde `production-board-v2`: `npm ci --ignore-scripts --no-audit --no-fund`, `npm run build`, `npm run lint`,
  `npm test`, `npm run test:api` (arnés) y `npm run test:db-isolation` (clúster desechable). Navegador: ERP-LOCAL-MAC §5.
- Registrar aprobadas, fallidas, omitidas y no ejecutadas. No desactivar pruebas ni rebajar reglas para obtener verde.

## Infraestructura
- El CI de verificación está autorizado (David, 2026-10-05). Despliegues, tareas programadas, servicios pagados o
  recursos de nube requieren autorización explícita de David.
