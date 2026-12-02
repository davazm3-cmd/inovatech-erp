---
status: migrated
fecha: 2026-11-27
fuente: commit b52b470 (rama dev, incluye el PR #257)
modulo: 10-nomina
---

# Tareas migradas: Nómina por destajo

Completada 2026-11-27: lectura completa y contraste con 11-27. `[x]` = existe en el código de `dev`; `[ ]` = no existe. Rutas relativas a `production-board-v2/`.

## API

- [x] Registrar y corregir participación con versiones y motivo (`apps/api/src/modulos/destajo.js:356`, `:401`)
- [x] Lecturas de registro y de nómina (10) (`apps/api/src/modulos/destajo.js:192`, `:226`, `:266`, `:290`, `:300`, `:501`, `:509`, `:522`, `:570`, `:617`)
- [x] Abrir, calcular, revisar y reabrir periodo (`apps/api/src/modulos/destajo.js:643`, `:655`, `:669`, `:684`)
- [x] Ajustes con signo y aprobación con cuatro ojos; sin autoajuste (`apps/api/src/modulos/destajo.js:698`, `:713`; `apps/api/src/dominio/destajo.js:506`)
- [x] Pago manual y reverso con motivo; reverso no repetible (`apps/api/src/modulos/destajo.js:729`, `:871`; `apps/api/src/dominio/destajo.js:611`)
- [x] Cancelación directa y por solicitud: autorizar, rechazar, retirar (`apps/api/src/modulos/destajo.js:782`, `:813`, `:834`, `:855`)
- [x] Avisos: 8 tipos, uno de cuarentena y siete de nómina (`apps/api/src/avisos-catalogo.js:47-55`)
- [x] Montos ocultos sin `destajo.leer`, DEC-5 (`apps/api/src/modulos/destajo.js:20-24`)
- [x] Dirección cambia la política de nómina, CAP-07 (`apps/api/src/roles-propuestos.js:33-37`; `docs/PREGUNTAS-LABORATORIO.md:115`)
- [x] Apagar una regla de cuatro ojos exige `nomina.politica` (`apps/api/src/modulos/ajustes.js:12-30`)
- [ ] Importación de tarifas desde Excel (`docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:35`, `:271`)
- [ ] Esquema por técnico y salario de garantía (`docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:174`, `:269-270`)
- [ ] Reparto 50/50 por enfermedad con confirmación de la jefa de producción (`docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:179`)
- [ ] Reporte de retrabajos por técnico (`docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:273`)

## Base de datos

- [x] Once tablas de nómina (`apps/api/migrations/025_destajo.sql:25`, `:67`, `:94`, `:106`, `:158`, `:174`, `:194`, `:211`, `:225`; `apps/api/migrations/062_correcciones_destajo_nomina.sql:26`; `apps/api/migrations/065_cuatro_ojos_nomina.sql:24`)
- [x] Disparadores de inmutabilidad, doble pago y cancelación pendiente (`apps/api/migrations/062_correcciones_destajo_nomina.sql:33` (inmutabilidad), `:86-104` (liquidación al aprobar), `:152-177`; `apps/api/migrations/065_cuatro_ojos_nomina.sql:81-94`)
- [x] Privilegios por migración (`apps/api/src/privilegios/025_destajo.js`, `062_correcciones_destajo_nomina.js`, `063_guardas_alta_nomina.js`, `065_cuatro_ojos_nomina.js`, `066_rechazo_y_aviso_cancelacion_nomina.js`)
- [x] Avisos con personas excluidas y urgencia por trabajo (`apps/api/migrations/066_rechazo_y_aviso_cancelacion_nomina.sql:46-48`; `apps/api/migrations/068_avisos_dos_personas_fuera.sql:12-15`; `apps/api/migrations/180_captura_destajo_urgencia_trabajo.sql:14-18`)
- [ ] Tablas para esquema de pago por técnico y garantía (no existen)

## Configuración

- [x] Seis ámbitos versionados (`apps/api/src/ajustes/destajo.js:45-119`)
- [x] Cuatro ojos: cinco reglas encendidas de fábrica (`apps/api/src/ajustes/destajo.js:31-37`)
- [x] Semilla de ejemplo sintética (`apps/api/src/semillas/050_destajo.js`)
- [ ] Tarifas y multiplicadores reales del laboratorio (bonos retirados por CX-07) (solo ejemplo; `apps/api/src/contracts/payroll.contract.md`)
- [ ] `separar_calculo_y_aprobacion` sin valor de fábrica: espera decisión (`apps/api/src/ajustes/destajo.js:43`)
- [ ] Periodicidad de la nómina fijada (`docs/PREGUNTAS-LABORATORIO.md:65`)

## Web

- [x] Finanzas › Nómina productiva (`apps/web/src/components/finanzas/NominaProductiva.jsx`)
- [x] Producción › Destajo (`apps/web/src/components/produccion/ProduccionDestajo.jsx`)
- [x] Diálogos de participación, evidencia, historial y nómina (`apps/web/src/components/destajo/`)
- [x] Aviso de saldo negativo, cálculo desactualizado e incidencias (`apps/web/src/components/finanzas/NominaProductiva.jsx:161-165`, `:541-545`, `:551-555`)
- [ ] Pantalla del esquema por técnico y de importación (no existe)
- [ ] La web no valida el tope de 63 días ni los métodos de pago frente a la política (lo impone el servidor, `apps/api/src/dominio/destajo.js:268`, `:565`)

## Pruebas existentes

- [x] `apps/api/test-erp/destajo.test.js` (10), `apps/api/test-erp/destajo-correcciones.test.js` (10), `apps/api/test-erp/nomina-cuatro-ojos.test.js` (21)
- [x] Navegador: `tests/erp-nomina-correcciones.e2e.mjs`, `tests/erp-nomina-cuatro-ojos.e2e.mjs`, `tests/erp-pagos-costos-dec5.e2e.mjs`
- [ ] Prueba de `REGLA_EMPLEADO` (`apps/api/src/modulos/destajo.js:349` no tiene prueba propia)
- [ ] Prueba de `PERIODO_CON_PAGOS` (`apps/api/migrations/062_correcciones_destajo_nomina.sql:172` no tiene prueba propia)
- [ ] Prueba de navegador de los interruptores de cuatro ojos en Configuración (`tests/configuracion-browser/f2-destajo.mjs` no los cubre)
- [ ] Pruebas de lo no construido (esquema por técnico, garantía, 50/50, importación)

## Contraste con las respuestas del 2026-11-27

- [x] Leídas completas y contrastadas en la rama `origin/docs/entregas-laboratorio-1127` (fuente aún no en dev); detalle en `spec.md` §9.2
- [ ] C-3/PAG-01: sueldo base para todos; hoy solo destajo (`origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:58`, `:124`)
- [ ] C-4/ARR-10: tarifas por tipo de trabajo y lado, sin estación; hoy por estación, línea y nodo (`origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:37`, `:125`)
- [ ] ARR-10b: salario de garantía, vigencia y periodicidad (`origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:109`)
- [ ] C-7/ACC-01: producción no entra al sistema; existe el rol `tecnico` (`origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:80`, `:128`)
- [ ] COB-01: retrabajos 3-5 %; decide David (`origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:72`)

## Huecos

| # | Hueco | Referencia |
|---|---|---|
| H-2 | Esquema por técnico y salario de garantía no existen | `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:174` |
| H-3 | Importación de tarifas desde Excel | `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:35`, `:271` |
| H-4 | Reparto 50/50 por enfermedad | `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:179` |
| H-5 | Arrastre del saldo negativo sin decidir | `apps/api/src/modulos/destajo.js:476-477`; `docs/PREGUNTAS-LABORATORIO.md:399` |
| H-6 | Regla de repetición sin definir; la semilla la deja inactiva | `apps/api/src/contracts/payroll.contract.md`; `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:72` |
| H-7 | Tarifa vigente frente a trabajo tardío, abierta | `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:182` |
| H-8 | Periodicidad de la nómina sin fijar | `docs/PREGUNTAS-LABORATORIO.md:65` |
| H-9 | Pago al ayudante: la tarifa de colaborador no interviene | `apps/api/src/ajustes/destajo.js:49`; `docs/PREGUNTAS-LABORATORIO.md:147` |
| H-10 | Aprobación solo por directores no es regla del código | `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:183` |
| H-12 | Sin diagrama UML de nómina | `docs/uml` |
| H-14 | `destajo.cuarentena` duplicado en el mapa de etiquetas | `apps/web/src/components/configuracion/estructura.js:1107`, `:1132` |
| H-15 | Cinco choques con las respuestas del 2026-11-27 sin salida elegida | `spec.md` §9.2 |

Cerrados respecto de la versión anterior: H-1 (Dirección ya trae `nomina.politica`), H-11 (el contrato ya cubre 065 y 066) y H-13 (cuerpos leídos completos).

## Pendientes de construir (trazabilidad 2026-11-28)

- [ ] PEND-10-001: Construir la regla 70/30 de retrabajo sin culpa con decisión de Calidad (C8) (C8; requiere autorización de David; no se construye sin ella)
- [ ] PEND-10-002: Espera respuesta del laboratorio: confirmación del contador o abogado y base de cálculo; no construir el descuento del 30 % al trabajador (C7) (C7 (COB.desc-trabajador); requiere autorización de David; no se construye sin ella)
- [ ] PEND-10-003: Espera respuesta del laboratorio: monto y duración; no construir el sueldo base con fecha de fin (PAG.sueldo-base) (PAG.sueldo-base; requiere autorización de David; no se construye sin ella)
- [ ] PEND-10-004: Espera respuesta del laboratorio: salario de garantía (la regla del bono quedó retirada por CX-07); no construir los esquemas por técnico (PAG.colaboradores, DES-9.5.b; choca con C-3) (PAG.colaboradores y DES-9.5.b; requiere autorización de David; no se construye sin ella)
- [ ] PEND-10-005: Sin tarea en el ERP: la capacitación es entrega de Inovatech (PAG.capacitacion) (PAG.capacitacion; requiere autorización de David; no se construye sin ella)
- [ ] PEND-10-006: Espera respuesta del laboratorio: pago de emergencia o sueldo base; no construir vacaciones (C9) (C9 (PAG.vacaciones); requiere autorización de David; no se construye sin ella)
- [ ] PEND-10-007: Construir los dos turnos y su asignación por técnico, tras la lista de PAG-01 (PAG.turnos, N9, PRO-T4) (PAG.turnos y N9 (PRO-T4); requiere autorización de David; no se construye sin ella)
- [ ] PEND-10-008: Construir el reparto 50/50 por enfermedad con aval de la jefa de producción (PAG.compartido, DES-9.5.c) (PAG.compartido y DES-9.5.c; requiere autorización de David; no se construye sin ella)
- [ ] PEND-10-009: Construir la imputación del retrabajo al técnico que lo generó y su reporte por periodo (PAG.retrabajo-tecnico, DES-9.5.d; migración nueva) (PAG.retrabajo-tecnico y DES-9.5.d; requiere autorización de David; no se construye sin ella)
- [ ] PEND-10-010: Espera respuesta del laboratorio: localizar la decisión D-DES-10 que el registro cita (D-DES-10) (D-DES-10; requiere autorización de David; no se construye sin ella)
