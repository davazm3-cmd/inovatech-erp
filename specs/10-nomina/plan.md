---
status: migrated
fecha: 2026-11-27
fuente: commit b52b470 (rama dev)
modulo: 10-nomina
---

# Plan migrado: Nómina por destajo

Completada 2026-11-27: lectura completa y contraste con 11-27. Rutas relativas a `production-board-v2/`. Cada cita se verificó contra la extracción de `b52b470`.

## 1. Arquitectura

- Rutas: `apps/api/src/modulos/destajo.js`. Dos prefijos: `/api/v1/destajo` (registro) y `/api/v1/nomina` (periodos, ajustes, pagos). Las guardas de error de dominio se traducen con `ERRORES_BASE` (`apps/api/src/modulos/destajo.js`) y `conGuardas` (`apps/api/src/modulos/destajo.js`). Validadores de unidades (`apps/api/src/modulos/destajo.js`) y de monto (`apps/api/src/modulos/destajo.js`).
- Dominio: `apps/api/src/dominio/destajo.js`. `redondeoDePago`, `MOTIVOS`, `CONDICIONES`, `vigenteA`, `evaluar`, `conMontos`, `reglaActiva`, `estadoCuatroOjos`, `excepcion`, `abrirPeriodo` (tope de 63 días), `cancelarPeriodo`, `autorizarCancelacion`, `rechazarCancelacion`, `retirarCancelacion`, `calcularPeriodo`, `frescura`, `enviarRevision`, `registrarAjuste`, `aprobarPeriodo`, `registrarPagos`, `reversarPago`.
- Configuración: `apps/api/src/ajustes/destajo.js`, seis ámbitos (`apps/api/src/ajustes/destajo.js`) con esquema zod y versiones; permisos `LEER` y `ESCRIBIR` en `apps/api/src/ajustes/destajo.js`.
- Montos: `numeric` en PostgreSQL, texto decimal en la API.
- DEC-5: sin `destajo.leer` los montos salen en `null` (`apps/api/src/modulos/destajo.js`).
- Web: `apps/web/src/components/finanzas/NominaProductiva.jsx`, `apps/web/src/components/produccion/ProduccionDestajo.jsx`, `apps/web/src/components/destajo/` (5 archivos: `EvidenciaDialog.jsx`, `formato.js`, `HistorialDialog.jsx`, `NominaDialogs.jsx`, `ParticipacionDialog.jsx`), `apps/web/src/data/nomina.js`.
- Montaje: `apps/api/src/app.js`.

## 2. Endpoints

Permisos como constantes en `apps/api/src/modulos/destajo.js`: `VER_REGISTRO`, `verMontos`, `sinMontos*`, `REGISTRAR`, `LEER_NOMINA`, `PREPARAR_NOMINA` = `nomina.aprobar`, `PAGAR_NOMINA`, `LEER_CATALOGOS`. La columna «Permiso» de las tablas sale de la línea `permissions:` de cada definición, leída una por una.

### Lecturas (10)

| Ruta | Notas |
|---|---|
| `GET /api/v1/destajo/unidades` | `VER_REGISTRO`; sin montos si no hay `destajo.leer` |
| `GET /api/v1/destajo/unidades/:id` | `VER_REGISTRO`; 404 `NO_ENCONTRADO` |
| `GET /api/v1/destajo/participaciones/:id` | `VER_REGISTRO`; versiones y cálculo |
| `GET /api/v1/destajo/personal` | `LEER_CATALOGOS` o `destajo.registrar` |
| `GET /api/v1/destajo/configuracion` | solo ámbitos legibles; lista 50 versiones |
| `GET /api/v1/nomina/periodos` | `nomina.leer` |
| `GET /api/v1/nomina/resumen` | `nomina.leer` |
| `GET /api/v1/nomina/periodos/:id` | `nomina.leer`; estado del corte y acciones |
| `GET /api/v1/nomina/periodos/:id/empleados/:staffId` | `nomina.leer`; ficha |
| `GET /api/v1/nomina/pagos` | `nomina.leer` |

### Comandos (14)

Todos pasan por `command(...)` con `Idempotency-Key`. Errores tomados de los `fail(...)` de `apps/api/src/modulos/destajo.js` y `apps/api/src/dominio/destajo.js`.

| Comando | Permiso | Errores principales |
|---|---|---|
| `registrarParticipacion` | `destajo.registrar` | `NO_ENCONTRADO` 404 (`apps/api/src/modulos/destajo.js`), `VISITA_INVALIDA` 422, `VISITA_SIN_DESTAJO` 422, `PARTICIPACION_EXISTENTE` 409, `UNIDADES_REQUERIDAS` 422, `PERSONAL_INVALIDO` 422, `REGLA_EMPLEADO` 422, `CONFIGURACION_PENDIENTE` 409 |
| `corregirParticipacion` | `destajo.registrar` | `REVISION_CAMBIO` 409, `PARTICIPACION_LIQUIDADA` 409, `UNIDADES_REQUERIDAS` 422 |
| `abrirPeriodoNomina` | `nomina.aprobar` | `DATOS_INVALIDOS` 422 (`apps/api/src/dominio/destajo.js`), `PERIODO_EN_CURSO` 409, `PERIODO_TRASLAPADO` 409 |
| `calcularPeriodoNomina` | `nomina.aprobar` | `PERIODO_NO_ABIERTO` 409 (`apps/api/src/dominio/destajo.js`), `CONFIGURACION_PENDIENTE` 409 |
| `enviarPeriodoRevision` | `nomina.aprobar` | `TRANSICION_INVALIDA` 409 (`apps/api/src/dominio/destajo.js`), `SIN_CALCULO` 409 |
| `reabrirPeriodoNomina` | `nomina.aprobar` | `TRANSICION_INVALIDA` 409 (`apps/api/src/dominio/destajo.js`) |
| `registrarAjusteNomina` | `nomina.aprobar` | `PERIODO_CERRADO` 409 (`apps/api/src/dominio/destajo.js`), `AUTOAJUSTE_NO_PERMITIDO` 409, `CORRECCION_INVALIDA` 422 |
| `aprobarPeriodoNomina` | `nomina.aprobar` | `TRANSICION_INVALIDA` 409 (`apps/api/src/dominio/destajo.js`), `SEGREGACION_FUNCIONES` 409, `PERIODO_CON_INCIDENCIAS` 409, `CALCULO_DESACTUALIZADO` 409 |
| `registrarPagoNomina` | `nomina.pagar` | `PERIODO_PAGADO` 409 (`apps/api/src/dominio/destajo.js`), `PERIODO_NO_APROBADO` 409, `METODO_NO_PERMITIDO` 422, `SEGREGACION_FUNCIONES` 409, `PAGO_REGISTRADO` 409, `SIN_SALDO_A_PAGAR` 409 |
| `cancelarPeriodoNomina` | `nomina.aprobar` | `CANCELACION_PENDIENTE` 409 (`apps/api/src/dominio/destajo.js`), `TRANSICION_INVALIDA` 409 |
| `autorizarCancelacionNomina` | `nomina.aprobar` | `SIN_SOLICITUD` 409 (`apps/api/src/dominio/destajo.js`), `SEGREGACION_FUNCIONES` 409 |
| `rechazarCancelacionNomina` | `nomina.aprobar` | `SIN_SOLICITUD` 409 (`apps/api/src/dominio/destajo.js`), `RECHAZO_NO_PERMITIDO` 409 |
| `retirarCancelacionNomina` | `nomina.aprobar` | `SIN_SOLICITUD` 409 (`apps/api/src/dominio/destajo.js`), `RETIRO_NO_PERMITIDO` 409 |
| `reversarPagoNomina` | `nomina.pagar` | `NO_ENCONTRADO` 404 (`apps/api/src/dominio/destajo.js`), `PAGO_REVERSADO` 409, `SEGREGACION_FUNCIONES` 409 |

`PERIODO_CON_PAGOS` no es un error de la API: lo lanza el disparador de BD (`apps/api/migrations/062_correcciones_destajo_nomina.sql`) y no tiene prueba propia. `AUTOAJUSTE_NO_PERMITIDO` y `PAGO_REVERSADO` no son `SEGREGACION_FUNCIONES`. Avisos: `avisarDescartados` (`apps/api/src/modulos/destajo.js`), código `NOM-…` del aviso (comentario en `apps/api/src/modulos/destajo.js`), `avisarResolucion` (`apps/api/src/modulos/destajo.js`). Archivos de evidencia: entidad `participacion_destajo` (`apps/api/src/modulos/destajo.js`).

## 3. Modelo de datos

| Tabla | Migración y línea | Nota |
|---|---|---|
| `piecework_participations` | `apps/api/migrations/025_destajo.sql` | una por visita; código por `participation_code` |
| `piecework_participation_versions` | `apps/api/migrations/025_destajo.sql` | solo alta (inmutable) |
| `piecework_quarantine` | `apps/api/migrations/025_destajo.sql` | participaciones inválidas (inmutable) |
| `payroll_periods` | `apps/api/migrations/025_destajo.sql` | CHECK de 63 días; índice `payroll_periods_en_curso` |
| `payroll_runs` | `apps/api/migrations/025_destajo.sql` | corrida inmutable |
| `payroll_run_items` | `apps/api/migrations/025_destajo.sql` | partidas (inmutable) |
| `payroll_lines` | `apps/api/migrations/025_destajo.sql` | líneas por persona (inmutable) |
| `payroll_adjustments` | `apps/api/migrations/025_destajo.sql` | ajustes con signo (inmutable) |
| `payroll_payments` | `apps/api/migrations/025_destajo.sql` | folio por `payroll_payment_folio`; inmutable; índice `payroll_payments_vigente` (`apps/api/migrations/062_correcciones_destajo_nomina.sql`) |
| `payroll_settlements` | `apps/api/migrations/062_correcciones_destajo_nomina.sql` | llave que impide el doble pago |
| `payroll_cancellation_requests` | `apps/api/migrations/065_cuatro_ojos_nomina.sql` | pendiente única; nace pendiente (`SOLICITUD_NACE_PENDIENTE`) |

Funciones y disparadores de `apps/api/migrations/025_destajo.sql`: `guard_piecework_participation`, `payroll_period_code`, `guard_payroll_period`, `guard_payroll_write`, `guard_piecework_version`, `destajo_materializar`.

Funciones de `apps/api/migrations/062_correcciones_destajo_nomina.sql`: `origen_sin_destajo`, `guard_participation_visit`, `payroll_settle_on_approval`, `guard_payroll_payment`, guarda de transición, `guard_payroll_adjustment_correction`.

Funciones de `apps/api/migrations/065_cuatro_ojos_nomina.sql`: `guard_payroll_cancellation_request`, `check_payroll_cancellation_authorized` (`SOLICITUD_SIN_CANCELACION`), `guard_payroll_cancellation_pending`; permiso `nomina.politica`.

Otras migraciones: `apps/api/migrations/063_guardas_alta_nomina.sql` (el pago nace vigente y el periodo nace abierto); `apps/api/migrations/066_rechazo_y_aviso_cancelacion_nomina.sql` (rechazo con motivo y `audience_except_user_id`); `apps/api/migrations/068_avisos_dos_personas_fuera.sql` (segunda persona excluida, `audience_except_user_id_2`); `apps/api/migrations/084_salud_origen_destajo.sql` (`origen_sin_destajo` más eficiente); `apps/api/migrations/180_captura_destajo_urgencia_trabajo.sql` (urgencia por trabajo y aviso de cuarentena). Los permisos nacen en `apps/api/migrations/020_*.sql`.

Privilegios: `apps/api/src/privilegios/025_destajo.js`, `062_correcciones_destajo_nomina.js`, `063_guardas_alta_nomina.js`, `065_cuatro_ojos_nomina.js`, `066_rechazo_y_aviso_cancelacion_nomina.js`.

## 4. Dependencias

- Producción (`production_unit_events`, visitas, estaciones): `apps/api/src/modulos/produccion.js`.
- Configuración versionada: `apps/api/src/modulos/ajustes.js` (aviso en `apps/api/src/modulos/configuracion.js`); visibilidad de importes de nómina y destajo en la bitácora: `apps/api/src/modulos/configuracion.js`.
- Avisos: `apps/api/src/avisos-catalogo.js` (comentario y 8 tipos: `destajo.cuarentena` y 7 `nomina.*`).
- Roles propuestos: `apps/api/src/roles-propuestos.js` («Pagos y costos»); Dirección excluye `finanzas.politica_pagos_manuales` (`apps/api/src/roles-propuestos.js`); trae `nomina.politica` por CAP-07 (`permisos: null`, comentario en `apps/api/src/roles-propuestos.js`; prueba `apps/api/test-erp/nomina-cuatro-ojos.test.js` con `deFabrica` = Administración y Dirección con la sesión de Dirección que apaga una regla con 200).
- Finanzas: `apps/api/src/modulos/finanzas.js`.

## 5. Configuración

| Ámbito | Contenido |
|---|---|
| `destajo.tarifas` | tarifa por estación, línea y nodo; multiplicadores |
| `destajo.reglas_especialidad` | especialidad pagable por estación |
| `destajo.reglas_empleado` | `aplicacion`: advertir o bloquear |
| `destajo.ajustes` | penalizaciones por condición (sin bonos, CX-07) (`CONDICIONES`) |
| `destajo.reglas_estacion` | evidencia, parcial, redondeo, `tiempo_como_trabajo` |
| `nomina.politica` | cuatro ojos, `metodos_pago` (comentario D6) |

Cuatro ojos: `CUATRO_OJOS` (`apps/api/src/ajustes/destajo.js`); cinco reglas encendidas de fábrica y `separar_calculo_y_aprobacion` sin valor de fábrica. Apagar una regla exige `nomina.politica` (403 `APAGAR_REGLA_NO_AUTORIZADO`, `apps/api/src/modulos/ajustes.js`); las reglas protegidas al apagar están en `apps/api/src/ajustes/destajo.js`. Administración y Dirección traen el permiso (CAP-07; `apps/api/src/ajustes/destajo.js`, `apps/api/src/roles-propuestos.js`).

Semilla de ejemplo: `apps/api/src/semillas/050_destajo.js` (tres periodos quincenales de ejemplo y `separar_calculo_y_aprobacion=false`). `apps/api/src/instalar.js` no siembra destajo: una instalación real empieza sin configurar y el cálculo responde `CONFIGURACION_PENDIENTE`. Contrato: `apps/api/src/contracts/payroll.contract.md` (ya cubre 065 y 066).

## 6. Web

- `apps/web/src/components/finanzas/NominaProductiva.jsx`: saldo negativo avisado, barra de acciones y estado del cálculo, bloque de la solicitud de cancelación, aviso de cálculo desactualizado e incidencias del periodo.
- `apps/web/src/components/produccion/ProduccionDestajo.jsx`: chip de reproceso y aviso de participación en cuarentena.
- `apps/web/src/components/destajo/NominaDialogs.jsx`: selector del método de pago.
- Pestañas: `apps/web/src/components/finanzas/FinanzasPage.jsx` y `apps/web/src/components/produccion/ProduccionPage.jsx` (`verDestajo`) (monta `ProduccionDestajo`).
- Visibilidad: `apps/web/src/lib/orderConfig.js`.
- Configuración: `apps/web/src/components/configuracion/estructura.js`; `apps/web/src/components/configuracion/Ambitos.jsx` (`bloqueosDeApagado`, bloqueo al apagar reglas).
- La web no valida el tope de 63 días ni los métodos de pago frente a la política; lo impone el servidor.

## 7. Pruebas existentes

Se leyeron completas; no se ejecutaron.

| Archivo | Pruebas |
|---|---|
| `apps/api/test-erp/destajo.test.js` | 10 |
| `apps/api/test-erp/destajo-correcciones.test.js` | 10 |
| `apps/api/test-erp/nomina-cuatro-ojos.test.js` | 21 |

Además: `apps/api/test-erp/captura-s30-destajo-puntualidad.test.js`. Navegador: `tests/erp-nomina-correcciones.e2e.mjs`, `tests/erp-nomina-cuatro-ojos.e2e.mjs`, `tests/erp-pagos-costos-dec5.e2e.mjs`. Se ejecutan solo con el arnés aislado `dev/erp/entorno-prueba.mjs`.

## 8. Contraste con las respuestas del 2026-11-27

Cinco choques (C-3/PAG-01, C-4/ARR-10, ARR-10b, C-7/ACC-01, COB-01) detallados en `spec.md` §9.2, con fuente `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md`. David decidió C-3 y C-4 el 2026-12-10: esquema de pago por colaborador (sueldo base más destajo, solo destajo, o destajo más bonos, sin valores de fábrica) y tarifa solo por pieza, tipo de trabajo y lado, sin estación, línea ni nodo; ambos por construir. La periodicidad sigue sin respuesta y no se construye. La importación de tarifas (D-5) no la decidió C-4: sigue como estaba.
