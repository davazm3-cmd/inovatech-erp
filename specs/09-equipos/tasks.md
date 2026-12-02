---
status: migrated
fecha: 2026-11-27
estado_lectura: "Completada 2026-11-27: lectura completa y contraste con 11-27"
fuente: commit b52b470 (rama dev)
modulo: 09-equipos
---

# Tareas migradas: Equipos

Completada 2026-11-27: lectura completa y contraste con 11-27.

Estado de lo que ya existe (marcado `[x]`) y huecos visibles (`[ ]`). Nada se construye aquí: es inventario.

## API

- [x] 13 lecturas y 19 comandos en `apps/api/src/modulos/equipos.js` bajo `/api/v1/equipos` (EQU-FR-001 a 048).
- [x] Estado derivado, alertas derivadas y avisos con deduplicación (EQU-FR-009, 032, 033).
- [x] Tarea de planificador `equipos.alertas` registrada (`equipos.js:1033`).
- [x] Adjuntos `equipo` y `equipo_ot`.
- [x] Prefijo HTTP confirmado: `/api/v1/equipos`.

## Base de datos

- [x] Migración `027_equipos.sql` con 8 tablas, disparadores de inmutabilidad y guardas de revisión.
- [x] Ninguna migración posterior toca Equipos.
- [ ] Revisar si `npm run instalar` carga valores de las dos configuraciones (hoy solo la semilla de ejemplo).

## Configuración

- [x] Ámbitos `equipos.mantenimiento` y `equipos.vida_util` sin valor en el código; sin versión, 409 `CONFIGURACION_PENDIENTE` en falla y cierre.
- [ ] Valores reales: esperan al laboratorio (ver `spec.md` §11).

## Web

- [x] 9 pestañas: catálogo, ficha, mantenimiento, uso, alertas, historial, bloqueos, vida útil, financiero.
- [x] «Solicitar repuesto» hacia Inventarios.
- [x] Pestaña «Equipos y mantenimiento» de Inventarios y resumen del panel lateral leídos.
- [x] La web sí ofrece `servicio_externo` en el selector de costos (`meta.js:105`, `dialogos.jsx:649`).
- [x] `dialogos.jsx`, `Mantenimiento.jsx` y `Financiero.jsx` leídos completos.

## Pruebas existentes

- [x] 11 pruebas de API en `equipos.test.js` (líneas 51, 79, 143, 206, 231, 287, 319, 354, 387, 405, 428).
- [x] e2e `tests/erp-equipos-costos.e2e.mjs` y `tests/configuracion-browser/f2-equipos.mjs`.

## Huecos

| # | Hueco | Referencia |
|---|---|---|
| H-1 | Sin prueba para `PLAN_INACTIVO`, `SIN_CAMBIOS`, `EQUIPO_EN_SERVICIO`, `ORDEN_CANCELADA`, `CONFIGURACION_PENDIENTE`, `/uso/registros`, estado «vencido» de bloqueos, ni para las opciones de configuración apagadas. Las pestañas web no tienen e2e propio. (`BLOQUEO_VIGENTE` y `LINEA_ANULADA` sí tienen prueba) | EQU-FR-006, 012, 020, 027, 046 |
| H-2 | Bloqueo solo informativo; DEC-4 abierta | `docs/ERP-DECISIONES-PENDIENTES.md:320-379` **Decidido por David el 2026-11-30, DV-1130-08 (docs/DECISIONES-DISCREPANCIAS-SPEC.md): un equipo bloqueado impide que entren piezas a su estación y un supervisor (`produccion.supervisar`) puede forzar el paso con un motivo en la bitácora; construido el 2026-12-01.** |
| H-3 | `servicio_externo` frente a N6: la web y la API lo ofrecen | `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:329` **Decidida 2026-11-28: CX-06, manda la respuesta (docs/DECISIONES-DISCREPANCIAS-SPEC.md); se construye en la rama fix/contradicciones-cx.** |
| H-5 | Sin valores de fábrica para recordatorio, umbral y vida útil | EQU-FR-044 |
| H-6 | Uso derivado se atribuye a la estación, no a la máquina | EQU-FR-027 |
| H-7 | UML desfasado (`65353c0`, 2026-10-25) | `docs/uml/05-equipos.md` |
| H-9 | La tarea `equipos.alertas` queda apagada sin ajuste del planificador; quién la enciende y con qué frecuencia en la instalación real no consta en Equipos | `apps/api/src/planificador.js:53` |
| H-10 | Sin `expected_revision` en crear plan, abrir orden, registrar falla y registrar bloqueo; no consta si es intencional | `equipos.js:698`, `:767`, `:793`, `:986` |
| H-11 | Definición de «UP afectadas» distinta entre código (`en_flujo`/`lista`) y documentos («no entregadas») | `equipos.js:181-182`; `ERP-DECISIONES-PENDIENTES.md:333` |
| H-12 | EQU-06, 07 y 08 abiertas [O] sin valor de fábrica | `ERP-DECISIONES-PENDIENTES.md:867-875` |

Cerrados en la lectura completa: H-4 (409 `CONFIGURACION_PENDIENTE` en `equipos.js:795`, `:864`) y H-8 (resumen, historial, bloqueos y la pestaña de Inventarios leídos).
