---
status: migrated
fecha: 2026-11-27
fuente: commit b52b470 (rama dev)
modulo: 10-nomina
---

# Tareas migradas: Nómina por destajo

Completada 2026-11-27: lectura completa y contraste con 11-27. `[x]` = existe en el código de `dev`; `[ ]` = no existe. Rutas relativas a `production-board-v2/`.

## API

- [x] Registrar y corregir participación con versiones y motivo (`apps/api/src/modulos/destajo.js`)
- [x] Lecturas de registro y de nómina (10) (`apps/api/src/modulos/destajo.js`)
- [x] Abrir, calcular, revisar y reabrir periodo (`apps/api/src/modulos/destajo.js`)
- [x] Ajustes con signo y aprobación con cuatro ojos; sin autoajuste (`apps/api/src/modulos/destajo.js`; `apps/api/src/dominio/destajo.js`)
- [x] Pago manual y reverso con motivo; reverso no repetible (`apps/api/src/modulos/destajo.js`; `apps/api/src/dominio/destajo.js`)
- [x] Cancelación directa y por solicitud: autorizar, rechazar, retirar (`apps/api/src/modulos/destajo.js`)
- [x] Avisos: 8 tipos, uno de cuarentena y siete de nómina (`apps/api/src/avisos-catalogo.js`)
- [x] Montos ocultos sin `destajo.leer`, DEC-5 (`apps/api/src/modulos/destajo.js`)
- [x] Dirección cambia la política de nómina, CAP-07 (`apps/api/src/roles-propuestos.js`; `docs/PREGUNTAS-LABORATORIO.md`)
- [x] Apagar una regla de cuatro ojos exige `nomina.politica` (`apps/api/src/modulos/ajustes.js`)
- [ ] Importación de tarifas desde Excel (`docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md`)
- [ ] Esquema por técnico y salario de garantía (`docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md`)
- [ ] Reparto 50/50 por enfermedad con confirmación de la jefa de producción (`docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md`)
- [ ] Reporte de retrabajos por técnico (`docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md`)

## Base de datos

- [x] Once tablas de nómina (`apps/api/migrations/025_destajo.sql`; `apps/api/migrations/062_correcciones_destajo_nomina.sql`; `apps/api/migrations/065_cuatro_ojos_nomina.sql`)
- [x] Disparadores de inmutabilidad, doble pago y cancelación pendiente (`apps/api/migrations/062_correcciones_destajo_nomina.sql` (inmutabilidad) (liquidación al aprobar); `apps/api/migrations/065_cuatro_ojos_nomina.sql`)
- [x] Privilegios por migración (`apps/api/src/privilegios/025_destajo.js`, `062_correcciones_destajo_nomina.js`, `063_guardas_alta_nomina.js`, `065_cuatro_ojos_nomina.js`, `066_rechazo_y_aviso_cancelacion_nomina.js`)
- [x] Avisos con personas excluidas y urgencia por trabajo (`apps/api/migrations/066_rechazo_y_aviso_cancelacion_nomina.sql`; `apps/api/migrations/068_avisos_dos_personas_fuera.sql`; `apps/api/migrations/180_captura_destajo_urgencia_trabajo.sql`)
- [ ] Tablas para esquema de pago por técnico y garantía (no existen)

## Configuración

- [x] Seis ámbitos versionados (`apps/api/src/ajustes/destajo.js`)
- [x] Cuatro ojos: cinco reglas encendidas de fábrica (`apps/api/src/ajustes/destajo.js`)
- [x] Semilla de ejemplo sintética (`apps/api/src/semillas/050_destajo.js`)
- [ ] Tarifas y multiplicadores reales del laboratorio (bonos retirados por CX-07) (solo ejemplo; `apps/api/src/contracts/payroll.contract.md`)
- [ ] `separar_calculo_y_aprobacion` sin valor de fábrica: espera decisión (`apps/api/src/ajustes/destajo.js`)
- [ ] Periodicidad de la nómina fijada (`docs/PREGUNTAS-LABORATORIO.md`)

## Web

- [x] Finanzas › Nómina productiva (`apps/web/src/components/finanzas/NominaProductiva.jsx`)
- [x] Producción › Destajo (`apps/web/src/components/produccion/ProduccionDestajo.jsx`)
- [x] Diálogos de participación, evidencia, historial y nómina (`apps/web/src/components/destajo/`)
- [x] Aviso de saldo negativo, cálculo desactualizado e incidencias (`apps/web/src/components/finanzas/NominaProductiva.jsx`)
- [ ] Pantalla del esquema por técnico y de importación (no existe)
- [ ] La web no valida el tope de 63 días ni los métodos de pago frente a la política (lo impone el servidor, `apps/api/src/dominio/destajo.js`)

## Pruebas existentes

- [x] `apps/api/test-erp/destajo.test.js` (10), `apps/api/test-erp/destajo-correcciones.test.js` (10), `apps/api/test-erp/nomina-cuatro-ojos.test.js` (21)
- [x] Navegador: `tests/erp-nomina-correcciones.e2e.mjs`, `tests/erp-nomina-cuatro-ojos.e2e.mjs`, `tests/erp-pagos-costos-dec5.e2e.mjs`
- [ ] Prueba de `REGLA_EMPLEADO` (`apps/api/src/modulos/destajo.js` no tiene prueba propia)
- [ ] Prueba de `PERIODO_CON_PAGOS` (`apps/api/migrations/062_correcciones_destajo_nomina.sql` no tiene prueba propia)
- [ ] Prueba de navegador de los interruptores de cuatro ojos en Configuración (`tests/configuracion-browser/f2-destajo.mjs` no los cubre)
- [ ] Pruebas de lo no construido (esquema por técnico, garantía, 50/50, importación)

## Contraste con las respuestas del 2026-11-27

- [x] Leídas completas y contrastadas en `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md`; detalle en `spec.md` §9.2
- [ ] C-3/PAG-01: esquema de pago por colaborador (sueldo base más destajo, solo destajo, o destajo más bonos), configurado sin valores de fábrica; PAG-01 «sueldo base para todos» sin efecto (David, 2026-12-10, C-3); por construir; hoy solo destajo (`docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md`)
- [ ] C-4/ARR-10: tarifa solo por pieza hecha, por tipo de trabajo y lado; se retira la búsqueda por estación, línea y nodo (David, 2026-12-10, C-4); por construir; hoy por estación, línea y nodo (`docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md`)
- [ ] ARR-10b: salario de garantía, vigencia y periodicidad (`docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md`)
- [ ] C-7/ACC-01: producción no entra al sistema; existe el rol `tecnico` (`docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md`)
- [ ] COB-01: retrabajos 3-5 %; decide David (`docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md`)

## Huecos

| # | Hueco | Referencia |
|---|---|---|
| H-2 | Esquema por técnico y salario de garantía no existen | `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md` |
| H-3 | Importación de tarifas desde Excel | `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md` |
| H-4 | Reparto 50/50 por enfermedad | `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md` |
| H-5 | Arrastre del saldo negativo sin decidir | `apps/api/src/modulos/destajo.js`; `docs/PREGUNTAS-LABORATORIO.md` |
| H-6 | Regla de repetición sin definir; la semilla la deja inactiva | `apps/api/src/contracts/payroll.contract.md`; `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md` |
| H-7 | Tarifa vigente frente a trabajo tardío, abierta | `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md` |
| H-8 | Periodicidad de la nómina sin fijar | `docs/PREGUNTAS-LABORATORIO.md` |
| H-9 | Pago al ayudante: la tarifa de colaborador no interviene | `apps/api/src/ajustes/destajo.js`; `docs/PREGUNTAS-LABORATORIO.md` |
| H-10 | Aprobación solo por directores no es regla del código | `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md` |
| H-12 | Sin diagrama UML de nómina | `docs/uml` |
| H-14 | `destajo.cuarentena` duplicado en el mapa de etiquetas | `apps/web/src/components/configuracion/estructura.js` |
| H-15 | Cinco choques con las respuestas del 2026-11-27 sin salida elegida | `spec.md` §9.2 |


## Pendientes de construir (trazabilidad 2026-11-28)

- [ ] PEND-10-001: Construir la regla 70/30 de retrabajo sin culpa con decisión de Calidad (C8) (C8; requiere autorización de David; no se construye sin ella)
- [ ] PEND-10-002: Espera respuesta del laboratorio: confirmación del contador o abogado y base de cálculo; no construir el descuento del 30 % al trabajador (C7) (C7 (COB.desc-trabajador); requiere autorización de David; no se construye sin ella)
- [ ] PEND-10-003: El sueldo base es parte del esquema por colaborador, decidido por David (2026-12-10, C-3); por construir, sin montos de fábrica; la duración (fecha de fin) sigue sin respuesta del laboratorio y no se construye (PAG.sueldo-base) (PAG.sueldo-base; requiere autorización de David; no se construye sin ella)
- [ ] PEND-10-004: Esquema de pago por colaborador decidido por David (2026-12-10, C-3): sueldo base más destajo, solo destajo, o destajo más bonos, sin valores de fábrica; por construir. El salario de garantía sigue sin respuesta del laboratorio y no se construye (PAG.colaboradores, DES-9.5.b) (PAG.colaboradores y DES-9.5.b; requiere autorización de David; no se construye sin ella)
- [ ] PEND-10-005: Sin tarea en el ERP: la capacitación es entrega de Inovatech (PAG.capacitacion) (PAG.capacitacion; requiere autorización de David; no se construye sin ella)
- [ ] PEND-10-006: Espera respuesta del laboratorio: pago de emergencia o sueldo base; no construir vacaciones (C9) (C9 (PAG.vacaciones); requiere autorización de David; no se construye sin ella)
- [ ] PEND-10-007: Construir los dos turnos y su asignación por técnico, tras la lista de PAG-01 (PAG.turnos, N9, PRO-T4) (PAG.turnos y N9 (PRO-T4); requiere autorización de David; no se construye sin ella)
- [ ] PEND-10-008: Construir el reparto 50/50 por enfermedad con aval de la jefa de producción (PAG.compartido, DES-9.5.c) (PAG.compartido y DES-9.5.c; requiere autorización de David; no se construye sin ella)
- [ ] PEND-10-009: Construir la imputación del retrabajo al técnico que lo generó y su reporte por periodo (PAG.retrabajo-tecnico, DES-9.5.d; migración nueva) (PAG.retrabajo-tecnico y DES-9.5.d; requiere autorización de David; no se construye sin ella)
- [ ] PEND-10-010: Espera respuesta del laboratorio: localizar la decisión D-DES-10 que el registro cita (D-DES-10) (D-DES-10; requiere autorización de David; no se construye sin ella)
