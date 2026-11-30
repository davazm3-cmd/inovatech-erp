---
status: migrated
fecha: 2026-11-27
fuente: commit b52b470 (rama dev, incluye el PR #257)
modulo: 10-nomina
---

# Plan migrado: Nómina por destajo

Completada 2026-11-27: lectura completa y contraste con 11-27. Rutas relativas a `production-board-v2/`. Cada cita se verificó contra la extracción de `b52b470`. Las citas con prefijo `origin/` son de la rama de respuestas del laboratorio del 2026-11-27, aún no en dev.

## 1. Arquitectura

- Rutas: `apps/api/src/modulos/destajo.js` (886 líneas). Dos prefijos: `/api/v1/destajo` (registro) y `/api/v1/nomina` (periodos, ajustes, pagos). Las guardas de error de dominio se traducen con `ERRORES_BASE` (`apps/api/src/modulos/destajo.js:48-50`) y `conGuardas` (`apps/api/src/modulos/destajo.js:51-64`). Validadores de unidades (`apps/api/src/modulos/destajo.js:32`) y de monto (`apps/api/src/modulos/destajo.js:33`).
- Dominio: `apps/api/src/dominio/destajo.js` (623 líneas). `redondeoDePago` (28), `MOTIVOS` (29-38), `CONDICIONES` (39-45), `vigenteA` (68), `evaluar` (123), `conMontos` (168), `reglaActiva` (220-221), `estadoCuatroOjos` (250), `excepcion` (260), `abrirPeriodo` (265; tope de 63 días en 268), `cancelarPeriodo` (332-350), `autorizarCancelacion` (358), `rechazarCancelacion` (381), `retirarCancelacion` (393), `calcularPeriodo` (404), `frescura` (446), `enviarRevision` (484), `registrarAjuste` (498), `aprobarPeriodo` (524), `registrarPagos` (560), `reversarPago` (604).
- Configuración: `apps/api/src/ajustes/destajo.js` (120 líneas), seis ámbitos (`apps/api/src/ajustes/destajo.js:45-119`) con esquema zod y versiones; permisos `LEER` y `ESCRIBIR` en `apps/api/src/ajustes/destajo.js:19-20`.
- Montos: `numeric` en PostgreSQL, texto decimal en la API.
- DEC-5: sin `destajo.leer` los montos salen en `null` (`apps/api/src/modulos/destajo.js:20-24`).
- Web: `apps/web/src/components/finanzas/NominaProductiva.jsx` (822 líneas), `apps/web/src/components/produccion/ProduccionDestajo.jsx` (634), `apps/web/src/components/destajo/` (714 en 5 archivos: `EvidenciaDialog.jsx` 107, `formato.js` 109, `HistorialDialog.jsx` 65, `NominaDialogs.jsx` 154, `ParticipacionDialog.jsx` 279), `apps/web/src/data/nomina.js` (41).
- Montaje: `apps/api/src/app.js:32-42` y `:252-253`.

## 2. Endpoints

Permisos como constantes en `apps/api/src/modulos/destajo.js:19-29`: `VER_REGISTRO` (19), `verMontos` (20), `sinMontos*` (21-24), `REGISTRAR` (25), `LEER_NOMINA` (26), `PREPARAR_NOMINA` = `nomina.aprobar` (27), `PAGAR_NOMINA` (28), `LEER_CATALOGOS` (29). La columna «Permiso» de las tablas sale de la línea `permissions:` de cada definición, leída una por una.

### Lecturas (10)

| Ruta | Línea | Notas |
|---|---|---|
| `GET /api/v1/destajo/unidades` | 192 | `VER_REGISTRO`; sin montos si no hay `destajo.leer` |
| `GET /api/v1/destajo/unidades/:id` | 226 | `VER_REGISTRO`; 404 `NO_ENCONTRADO` (229) |
| `GET /api/v1/destajo/participaciones/:id` | 266 | `VER_REGISTRO`; versiones y cálculo |
| `GET /api/v1/destajo/personal` | 290 | `LEER_CATALOGOS` o `destajo.registrar` |
| `GET /api/v1/destajo/configuracion` | 300 | solo ámbitos legibles (305); lista 50 versiones (307) |
| `GET /api/v1/nomina/periodos` | 501 | `nomina.leer` |
| `GET /api/v1/nomina/resumen` | 509 | `nomina.leer` |
| `GET /api/v1/nomina/periodos/:id` | 522 | `nomina.leer`; estado del corte (479-481) y acciones (486-498) |
| `GET /api/v1/nomina/periodos/:id/empleados/:staffId` | 570 | `nomina.leer`; ficha |
| `GET /api/v1/nomina/pagos` | 617 | `nomina.leer` |

### Comandos (14)

Todos pasan por `command(...)` con `Idempotency-Key`. Errores tomados de los `fail(...)` de `apps/api/src/modulos/destajo.js` y `apps/api/src/dominio/destajo.js`.

| Comando | Línea en `apps/api/src/modulos/destajo.js` | Permiso | Errores principales (línea) |
|---|---|---|---|
| `registrarParticipacion` | 356 | `destajo.registrar` | `NO_ENCONTRADO` 404 (`apps/api/src/modulos/destajo.js:371`), `VISITA_INVALIDA` 422 (372), `VISITA_SIN_DESTAJO` 422 (374), `PARTICIPACION_EXISTENTE` 409 (376), `UNIDADES_REQUERIDAS` 422 (379), `COLABORADOR_INVALIDO` 422 (328, 345), `PERSONAL_INVALIDO` 422 (332, 334), `REGLA_EMPLEADO` 422 (349), `CONFIGURACION_PENDIENTE` 409 (341) |
| `corregirParticipacion` | 401 | `destajo.registrar` | `REVISION_CAMBIO` 409 (414), `PARTICIPACION_LIQUIDADA` 409 (416; el 180 es la subida de evidencia), `UNIDADES_REQUERIDAS` 422 (422) |
| `abrirPeriodoNomina` | 643 | `nomina.aprobar` | `DATOS_INVALIDOS` 422 (`apps/api/src/dominio/destajo.js:266`, `:268`), `PERIODO_EN_CURSO` 409 (270), `PERIODO_TRASLAPADO` 409 (272) |
| `calcularPeriodoNomina` | 655 | `nomina.aprobar` | `PERIODO_NO_ABIERTO` 409 (`apps/api/src/dominio/destajo.js:405`), `CONFIGURACION_PENDIENTE` 409 (411) |
| `enviarPeriodoRevision` | 669 | `nomina.aprobar` | `TRANSICION_INVALIDA` 409 (`apps/api/src/dominio/destajo.js:485`), `SIN_CALCULO` 409 (487) |
| `reabrirPeriodoNomina` | 684 | `nomina.aprobar` | `TRANSICION_INVALIDA` 409 (`apps/api/src/dominio/destajo.js:492`) |
| `registrarAjusteNomina` | 698 | `nomina.aprobar` | `PERIODO_CERRADO` 409 (`apps/api/src/dominio/destajo.js:499`), `AUTOAJUSTE_NO_PERMITIDO` 409 (506), `CORRECCION_INVALIDA` 422 (514) |
| `aprobarPeriodoNomina` | 713 | `nomina.aprobar` | `TRANSICION_INVALIDA` 409 (`apps/api/src/dominio/destajo.js:525`), `SEGREGACION_FUNCIONES` 409 (534, 542), `PERIODO_CON_INCIDENCIAS` 409 (546), `CALCULO_DESACTUALIZADO` 409 (551) |
| `registrarPagoNomina` | 729 | `nomina.pagar` | `PERIODO_PAGADO` 409 (`apps/api/src/dominio/destajo.js:561`), `PERIODO_NO_APROBADO` 409 (562), `METODO_NO_PERMITIDO` 422 (565), `SEGREGACION_FUNCIONES` 409 (568), `PAGO_REGISTRADO` 409 (583), `SIN_SALDO_A_PAGAR` 409 (584) |
| `cancelarPeriodoNomina` | 782 | `nomina.aprobar` | `CANCELACION_PENDIENTE` 409 (`apps/api/src/dominio/destajo.js:313`), `TRANSICION_INVALIDA` 409 (333-334) |
| `autorizarCancelacionNomina` | 813 | `nomina.aprobar` | `SIN_SOLICITUD` 409 (`apps/api/src/dominio/destajo.js:360`), `SEGREGACION_FUNCIONES` 409 (367-368) |
| `rechazarCancelacionNomina` | 834 | `nomina.aprobar` | `SIN_SOLICITUD` 409 (`apps/api/src/dominio/destajo.js:383`), `RECHAZO_NO_PERMITIDO` 409 (384) |
| `retirarCancelacionNomina` | 855 | `nomina.aprobar` | `SIN_SOLICITUD` 409 (`apps/api/src/dominio/destajo.js:395`), `RETIRO_NO_PERMITIDO` 409 (396) |
| `reversarPagoNomina` | 871 | `nomina.pagar` | `NO_ENCONTRADO` 404 (`apps/api/src/dominio/destajo.js:610`), `PAGO_REVERSADO` 409 (611), `SEGREGACION_FUNCIONES` 409 (615) |

`PERIODO_CON_PAGOS` no es un error de la API: lo lanza el disparador de BD (`apps/api/migrations/062_correcciones_destajo_nomina.sql:172`) y no tiene prueba propia. `AUTOAJUSTE_NO_PERMITIDO` y `PAGO_REVERSADO` no son `SEGREGACION_FUNCIONES` (corrige a la versión anterior de este plan). Avisos: `avisarDescartados` (`apps/api/src/modulos/destajo.js:748-758`), código `NOM-…` del aviso (comentario en `apps/api/src/modulos/destajo.js:763`), `avisarResolucion` (`apps/api/src/modulos/destajo.js:765-774`). Archivos de evidencia: entidad `participacion_destajo` (`apps/api/src/modulos/destajo.js:175-180`).

## 3. Modelo de datos

| Tabla | Migración y línea | Nota |
|---|---|---|
| `piecework_participations` | `apps/api/migrations/025_destajo.sql:25` | una por visita; código por `participation_code` (47-50) |
| `piecework_participation_versions` | `apps/api/migrations/025_destajo.sql:67` | solo alta (inmutable, 89) |
| `piecework_quarantine` | `apps/api/migrations/025_destajo.sql:94` | participaciones inválidas (inmutable, 103) |
| `payroll_periods` | `apps/api/migrations/025_destajo.sql:106` | CHECK de 63 días (110); índice `payroll_periods_en_curso` (125) |
| `payroll_runs` | `apps/api/migrations/025_destajo.sql:158` | corrida inmutable (170) |
| `payroll_run_items` | `apps/api/migrations/025_destajo.sql:174` | partidas (inmutable, 191) |
| `payroll_lines` | `apps/api/migrations/025_destajo.sql:194` | líneas por persona (inmutable, 208) |
| `payroll_adjustments` | `apps/api/migrations/025_destajo.sql:211` | ajustes con signo (inmutable, 222) |
| `payroll_payments` | `apps/api/migrations/025_destajo.sql:225` | folio por `payroll_payment_folio` (239-242); inmutable (243); índice `payroll_payments_vigente` (`apps/api/migrations/062_correcciones_destajo_nomina.sql:135`) |
| `payroll_settlements` | `apps/api/migrations/062_correcciones_destajo_nomina.sql:26` | llave que impide el doble pago |
| `payroll_cancellation_requests` | `apps/api/migrations/065_cuatro_ojos_nomina.sql:24` | pendiente única (40); nace pendiente (`SOLICITUD_NACE_PENDIENTE`, 50) |

Funciones y disparadores de `apps/api/migrations/025_destajo.sql`: `guard_piecework_participation` (51-63), `payroll_period_code` (127-136), `guard_payroll_period` (137-155), `guard_payroll_write` (246-263), `guard_piecework_version` (268-291), `destajo_materializar` (297-334).

Funciones de `apps/api/migrations/062_correcciones_destajo_nomina.sql`: `origen_sin_destajo` (66), `guard_participation_visit` (73-83), `payroll_settle_on_approval` (86-104), `guard_payroll_payment` (137-149), guarda de transición (152-177), `guard_payroll_adjustment_correction` (183-192).

Funciones de `apps/api/migrations/065_cuatro_ojos_nomina.sql`: `guard_payroll_cancellation_request` (45-64), `check_payroll_cancellation_authorized` (68-72; `SOLICITUD_SIN_CANCELACION`, 72), `guard_payroll_cancellation_pending` (81-94); permiso `nomina.politica` (21).

Otras migraciones: `apps/api/migrations/063_guardas_alta_nomina.sql` (el pago nace vigente y el periodo nace abierto); `apps/api/migrations/066_rechazo_y_aviso_cancelacion_nomina.sql` (rechazo con motivo y `audience_except_user_id`, 46-48); `apps/api/migrations/068_avisos_dos_personas_fuera.sql` (segunda persona excluida, `audience_except_user_id_2`, 12-15); `apps/api/migrations/084_salud_origen_destajo.sql` (`origen_sin_destajo` más eficiente, 5-10); `apps/api/migrations/180_captura_destajo_urgencia_trabajo.sql` (urgencia por trabajo, 14-18, y aviso de cuarentena, 37-43). Los permisos nacen en `apps/api/migrations/020_*.sql` (línea 22).

Privilegios: `apps/api/src/privilegios/025_destajo.js`, `062_correcciones_destajo_nomina.js`, `063_guardas_alta_nomina.js`, `065_cuatro_ojos_nomina.js`, `066_rechazo_y_aviso_cancelacion_nomina.js`.

## 4. Dependencias

- Producción (`production_unit_events`, visitas, estaciones): `apps/api/src/modulos/produccion.js:526-531`.
- Configuración versionada: `apps/api/src/modulos/ajustes.js` (aviso en `apps/api/src/modulos/configuracion.js:31`); visibilidad de importes de nómina y destajo en la bitácora: `apps/api/src/modulos/configuracion.js:99-101`.
- Avisos: `apps/api/src/avisos-catalogo.js:47-55` (comentario y 8 tipos: `destajo.cuarentena` en 48 y 7 `nomina.*`).
- Roles propuestos: `apps/api/src/roles-propuestos.js:9` («Pagos y costos»); Dirección excluye `finanzas.politica_pagos_manuales` (`apps/api/src/roles-propuestos.js:38`); trae `nomina.politica` por CAP-07 (`permisos: null`, comentario en `apps/api/src/roles-propuestos.js:33-37`; prueba `apps/api/test-erp/nomina-cuatro-ojos.test.js:149-152` con `deFabrica` = Administración y Dirección, y `:183-199` con la sesión de Dirección que apaga una regla con 200).
- Finanzas: `apps/api/src/modulos/finanzas.js:62`.

## 5. Configuración

| Ámbito | Contenido | Línea en `apps/api/src/ajustes/destajo.js` |
|---|---|---|
| `destajo.tarifas` | tarifa por estación, línea y nodo; multiplicadores; porcentaje de colaborador | 49 |
| `destajo.reglas_especialidad` | especialidad pagable por estación | 56 |
| `destajo.reglas_empleado` | `aplicacion`: advertir o bloquear | 66 |
| `destajo.ajustes` | bonos y penalizaciones por condición (`CONDICIONES`, 28) | 74 |
| `destajo.reglas_estacion` | evidencia, parcial, redondeo, `tiempo_como_trabajo` | 87 |
| `nomina.politica` | cuatro ojos, `metodos_pago` (comentario D6 en 104) | 102-119 |

Cuatro ojos: `CUATRO_OJOS` (`apps/api/src/ajustes/destajo.js:31-37`); cinco reglas encendidas de fábrica y `separar_calculo_y_aprobacion` sin valor de fábrica. Apagar una regla exige `nomina.politica` (403 `APAGAR_REGLA_NO_AUTORIZADO`, `apps/api/src/modulos/ajustes.js:12-30`); las reglas protegidas al apagar están en `apps/api/src/ajustes/destajo.js:43`. Administración y Dirección traen el permiso (PR #257, CAP-07; `apps/api/src/ajustes/destajo.js:104`, `apps/api/src/roles-propuestos.js:33-38`).

Semilla de ejemplo: `apps/api/src/semillas/050_destajo.js` (118 líneas; tres periodos quincenales de ejemplo y `separar_calculo_y_aprobacion=false`). `apps/api/src/instalar.js` no siembra destajo: una instalación real empieza sin configurar y el cálculo responde `CONFIGURACION_PENDIENTE`. Contrato: `apps/api/src/contracts/payroll.contract.md` (75 líneas; ya cubre 065 y 066).

## 6. Web

- `apps/web/src/components/finanzas/NominaProductiva.jsx`: saldo negativo avisado (161-165), barra de acciones y estado del cálculo (417-484), bloque de la solicitud de cancelación (494), aviso de cálculo desactualizado (541-545) e incidencias del periodo (551-555).
- `apps/web/src/components/produccion/ProduccionDestajo.jsx`: chip de reproceso (131) y aviso de participación en cuarentena (258-261).
- `apps/web/src/components/destajo/NominaDialogs.jsx`: selector del método de pago (108-110).
- Pestañas: `apps/web/src/components/finanzas/FinanzasPage.jsx:203-205` y `apps/web/src/components/produccion/ProduccionPage.jsx:107` (`verDestajo`) y `:457-459` (monta `ProduccionDestajo`).
- Visibilidad: `apps/web/src/lib/orderConfig.js:288` y `:290`.
- Configuración: `apps/web/src/components/configuracion/estructura.js:407`; `apps/web/src/components/configuracion/Ambitos.jsx:211` (`bloqueosDeApagado`, bloqueo al apagar reglas).
- La web no valida el tope de 63 días ni los métodos de pago frente a la política; lo impone el servidor.

## 7. Pruebas existentes

Se leyeron completas; no se ejecutaron.

| Archivo | Pruebas | Líneas de `test(` |
|---|---|---|
| `apps/api/test-erp/destajo.test.js` | 10 | 91, 134, 160, 200, 210, 252, 294, 356, 393, 524 |
| `apps/api/test-erp/destajo-correcciones.test.js` | 10 | 134, 200, 239, 281, 361, 417, 549, 617, 682, 713 |
| `apps/api/test-erp/nomina-cuatro-ojos.test.js` | 21 | 143, 183, 203, 278, 310, 411, 446, 504, 533, 625, 709, 747, 774, 801, 865, 895, 969, 1009, 1044, 1091, 1120 |

Además: `apps/api/test-erp/captura-s30-destajo-puntualidad.test.js:39` y `:60`. Navegador: `tests/erp-nomina-correcciones.e2e.mjs`, `tests/erp-nomina-cuatro-ojos.e2e.mjs`, `tests/erp-pagos-costos-dec5.e2e.mjs`. Se ejecutan solo con el arnés aislado `dev/erp/entorno-prueba.mjs`.

## 8. Contraste con las respuestas del 2026-11-27

Cinco choques (C-3/PAG-01, C-4/ARR-10, ARR-10b, C-7/ACC-01, COB-01) detallados en `spec.md` §9.2, con fuente `origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:58`, `:37`, `:109`, `:80`, `:72`. Hasta que David elija salida no se construye sueldo base, periodicidad ni importación de tarifas.
