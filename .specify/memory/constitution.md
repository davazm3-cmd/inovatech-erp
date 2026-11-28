# Constitución de Inovatech ERP para Spec Kit

Versión 1.0 · 2026-11-24 · Alcance: specs `status: migrated` sacadas del código (brownfield).

Esta constitución **no sustituye** a las reglas del proyecto: solo dice cómo se escriben las specs. Las reglas de
trabajo, dominio, seguridad, migraciones y verificación viven en `AGENTS.md` (y `CLAUDE.md`), que mandan sobre esta
constitución y sobre cualquier spec. Este archivo nunca modifica `AGENTS.md`.

## Principios

### I. Jerarquía de fuentes
Cuando el código y un documento no coinciden, manda, en este orden:
1. `docs/DECISIONES-RESPUESTAS-LABORATORIO-*.md` y `docs/DECISIONES-*.md` (respuestas del laboratorio y de David).
2. `docs/specs/SPEC-CAPTURA-ORDEN.md` (SPEC aprobada) para todo lo que toque Captura.
3. El código de `production-board-v2/` como evidencia de lo que hoy hace el sistema.

Una spec migrada describe lo que hace el código, pero toda diferencia con (1) o (2) se anota en una sección
«Diferencias con decisiones» con la cita del documento y la ruta del código. No se resuelve en la spec.

### II. Nada inventado
Cada requisito cita su evidencia (ruta y línea del código, prueba o documento). Lo que el código no aclara queda
como «Duda» explícita, nunca como explicación supuesta. No se crean reglas fiscales, comerciales ni clínicas sin
confirmación del laboratorio: lo que falte queda como configuración sin valor de fábrica o decisión pendiente, y
toda pregunta nueva al laboratorio se propone como fila para `docs/PREGUNTAS-LABORATORIO.md`, sin escribirla ahí.

### III. Solo documentación
Las specs migradas no cambian código, pruebas, migraciones, semillas ni documentos existentes. Se escriben solo en
`specs/<módulo>/` (spec.md, plan.md, tasks.md). La SPEC aprobada de Captura no se edita: Captura recibe un informe
de cotejo aparte.

### IV. Un laboratorio por instalación
Toda spec respeta que el laboratorio se configura y valida en el servidor, con claves compuestas
`(laboratory_id, id)`. Ninguna spec propone selector de laboratorios, autoservicio ni suscripciones.

### V. Huecos visibles
Cada spec lista huecos detectados: requisitos sin prueba, pruebas sin requisito, manejo de errores ausente y
pantallas o endpoints sin documento. Los huecos se reportan; no se corrigen desde la spec.

### VI. Idioma y nombres
Español y tuteo. El personal del laboratorio se nombra por puesto, nunca por nombre. Sin datos reales, credenciales
ni dominios de LABDEN.

## Gobierno
Cambiar esta constitución requiere el OK de David. Ante conflicto con `AGENTS.md`, manda `AGENTS.md`.
