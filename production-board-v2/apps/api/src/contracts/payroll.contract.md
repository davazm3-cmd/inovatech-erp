# Contrato: módulo Nómina por destajo

**Estado (2026-10-09, H-106):** al día con el código de `dev` en el estado, el modelo de datos, las rutas, los permisos y la política de cuatro ojos. Fuentes: `src/modulos/destajo.js`, `src/dominio/destajo.js`, `src/ajustes/destajo.js` y las migraciones 025, 062, 063, 065, 066 y 068; detalle de las decisiones en `docs/ERP-PRODUCCION.md` §4.11. Lo que no se comprobó: los cuerpos y respuestas de cada ruta, la fórmula del cálculo (`calcularPeriodo`) y los avisos uno por uno; no se describen aquí.

Estado: **implementado**. Producción › Destajo registra la participación; Finanzas › Nómina productiva calcula, revisa, aprueba y registra el pago; Configuración › Nómina por destajo guarda tarifas, reglas y política.

La versión anterior de este documento proponía eventos `estacion_completada` y `trabajo_rechazado`, un consumidor `payroll_participation_consumer` y las tablas `work_participations`, `piecework_lines`, `payroll_cuts` y `piecework_rate_versions`. **Nada de eso existe en el código.** El modelo real es el siguiente.

## 1. Participación (Producción › Destajo)

- **Qué es.** Un hecho ligado a la visita de la unidad de producción a una estación: el evento `salida` del nodo en `production_unit_events` (migración 025).
- **Cómo nace.**
  - Sola, desde el tablero, cuando el evento `salida` trae `data.participacion` (disparador de la 025).
  - O después, con `registrarParticipacion` (`POST /api/v1/destajo/participaciones`).
- **Una por visita:** `UNIQUE (laboratory_id, source_event_id)` en `piecework_participations`. Un duplicado responde `409 PARTICIPACION_EXISTENTE`.
- **Persona** es quien ejecutó y cobra la estación completa; no hay responsable ni colaborador (laboratorio, 2026-11-24, PAG-01; CX-08). Quien captura queda como actor de la versión. La columna `collaborators` de las versiones queda sin uso (siempre `[]`).
- **Libro de solo alta.** Cada corrección, incluida la anulación, es una versión nueva con motivo en `piecework_participation_versions` (`corregirParticipacion`, `POST /api/v1/destajo/participaciones/:id/correccion`). Nada se edita ni se borra.
- **Liquidada** (pagable en la corrida vigente de un periodo aprobado o pagado): ya no se corrige (`409 PARTICIPACION_LIQUIDADA`); la diferencia va como ajuste del periodo abierto.
- **Cuarentena propia.** Si la participación que envía el tablero no se puede crear, el evento del tablero no falla: queda en `piecework_quarantine` con el error y un aviso, y la visita se registra a mano. No usa el despachador de `business_events`.
- **Trabajo parcial (H-08, migración 062).** Se paga por las unidades declaradas por una persona (`units_declared`). Un parcial sin unidades declaradas no se guarda (`422 UNIDADES_REQUERIDAS`).
- **Visitas sin destajo (AUD-08, migración 062).** Las que nacen de un adelanto o de una corrección de ubicación no admiten participación (`422 VISITA_SIN_DESTAJO`).

## 2. Nómina productiva (Finanzas)

- **Estados del periodo** (`payroll_periods`): `abierto` → `en_revision` → `aprobado` → `pagado`; `en_revision` → `abierto` es la reapertura con motivo. Un solo periodo en curso; los traslapes se rechazan (`409 PERIODO_TRASLAPADO`).
- **Cálculo.** Cada cálculo es una corrida inmutable (`payroll_runs`, `payroll_run_items`, `payroll_lines`) y el periodo apunta a la vigente. Solo se calcula un periodo abierto. Entra toda participación con fecha de trabajo hasta el fin del periodo que no esté liquidada.
- **Tarifas y reglas.** Configuración versionada con `vigente_desde` (ámbitos `destajo.tarifas`, `destajo.reglas_especialidad`, `destajo.reglas_empleado`, `destajo.ajustes` y `destajo.reglas_estacion`). A cada participación se aplica la versión vigente a la fecha de su trabajo. Sin tarifa o sin configuración vigente es una incidencia del cálculo y el periodo no se aprueba; nunca se usa tarifa cero.
- **Montos.** Texto decimal calculado en `numeric` de PostgreSQL, con signo explícito, sin recorte a cero. Redondeo por línea según `destajo.reglas_estacion` (`centavo`, `entero` o `decena`). El importe a pagar va siempre en centavos (AUD-16, migración 062).
- **Doble pago imposible (AUD-08, migración 062).** Al aprobar, cada participación pagable queda liquidada en `payroll_settlements`, cuya llave es la participación. Liquidarla dos veces responde `409 PARTICIPACION_YA_LIQUIDADA`.
- **Aprobado no se edita.** Se corrige con un ajuste (`payroll_adjustments`) en el periodo siguiente, que puede señalar el periodo que corrige (`corrects_period_id`).
- **Pago** (`payroll_payments`). Registro manual por empleado, con método de la política (`transferencia` o `efectivo`); sin integración bancaria ni timbrado. El periodo queda pagado al pagar a todos los que tienen total positivo.
- **Reverso de un pago** (062). Con motivo, una sola vez, sin borrarlo. El empleado vuelve a tener pago pendiente y un periodo pagado vuelve a aprobado.
- **Alta controlada (063).** La base solo admite un pago que nace vigente y un periodo que nace abierto; reverso y cancelación son actualizaciones posteriores limitadas por disparador.
- **Cancelación de un periodo abierto** (062, 065, 066). Con motivo y sin pagos; sus participaciones quedan libres. Si el periodo tiene ajustes de otra persona o en la ficha de quien cancela, se crea una solicitud (`payroll_cancellation_requests`) y el periodo queda en pausa:
  - la autoriza otra persona con `nomina.aprobar` (AUD-23, AUD-30);
  - otra persona la rechaza con motivo y el periodo sigue abierto (AUD-29, migración 066);
  - quien la pidió la retira;
  - se resuelve una sola vez y no se borra.
- **Avisos de la cancelación.** Al pedirla se avisa a quienes tienen `nomina.aprobar`, menos a quien la pidió (AUD-31, 066). El aviso de cómo se resolvió deja fuera también a quien la resolvió (AUD-48, columna `audience_except_user_id_2` de la 068). Los avisos no llevan montos.

## 3. Lo que sigue sin datos confirmados del laboratorio

- Tarifas, multiplicadores, penalizaciones y su efecto en repeticiones: son configuración. La semilla de desarrollo carga valores de ejemplo (`src/ajustes/destajo.js`); ninguna cifra está confirmada. La regla de repeticiones sigue sin definir: en la semilla va inactiva (`src/semillas/050_destajo.js`).
- Periodicidad de los periodos y quién aprueba: el código no fija ninguna; depende de cómo el laboratorio abra periodos y asigne permisos.
- Retenciones y cálculo fiscal: fuera del módulo hasta una definición legal confirmada (sin reglas fiscales).

El código cita esta sección como «payroll.contract.md §3» (`src/ajustes/destajo.js`, `src/semillas/050_destajo.js`).

## 4. Rutas y permisos (`src/modulos/destajo.js`)

| Acción | Ruta | Permiso |
|---|---|---|
| Leer unidades, participaciones y su detalle | `GET /api/v1/destajo/unidades`, `…/unidades/:id`, `…/participaciones/:id` | `destajo.leer` o `destajo.registrar` |
| Leer personal | `GET /api/v1/destajo/personal` | catálogos o `destajo.registrar` |
| Leer configuración | `GET /api/v1/destajo/configuracion` | `destajo.leer`, `destajo.configurar`, `nomina.leer` o `configuracion.leer` |
| Registrar y corregir participación | `POST /api/v1/destajo/participaciones`, `…/:id/correccion` | `destajo.registrar` |
| Leer periodos, resumen, detalle, ficha de empleado y pagos | `GET /api/v1/nomina/periodos`, `…/resumen`, `…/periodos/:id`, `…/periodos/:id/empleados/:staffId`, `…/pagos` | `nomina.leer` |
| Abrir, calcular, enviar a revisión, reabrir, ajustar, aprobar | `POST /api/v1/nomina/periodos`, `…/:id/calculo`, `…/revision`, `…/reapertura`, `…/ajustes`, `…/aprobacion` | `nomina.aprobar` |
| Cancelar; autorizar, rechazar o retirar la solicitud | `POST …/periodos/:id/cancelacion`, `…/cancelacion/autorizacion`, `…/rechazo`, `…/retiro` | `nomina.aprobar` |
| Registrar y reversar pagos | `POST …/periodos/:id/pagos`, `…/pagos/:pagoId/reverso` | `nomina.pagar` |

- **Montos.** Solo los ve `destajo.leer` (DEC-5, rol «Pagos y costos»). Quien solo registra (`destajo.registrar`, Coordinación) ve unidades, visitas y participaciones sin montos ni tarifas.
- **Rol de partida.** «Pagos y costos» trae `destajo.leer`, `nomina.leer`, `nomina.aprobar`, `nomina.pagar` e `inventario.costos` (`PAGOS_Y_COSTOS`, `src/roles-propuestos.js`).

## 5. Política de cuatro ojos (ámbito `nomina.politica`)

Reglas (`src/ajustes/destajo.js`). Las cinco de `CUATRO_OJOS` vienen encendidas; una clave ausente cuenta como encendida:
- `prohibir_autoajuste`: nadie registra un ajuste a su propia ficha.
- `separar_ajuste_y_aprobacion`: quien aprueba un periodo con ajustes no es quien los registró.
- `separar_aprobacion_y_pago`: quien paga no es quien aprobó.
- `separar_pago_y_reverso`: el reverso de un pago lo autoriza otra persona.
- `separar_cancelacion_con_ajustes`: la cancelación con ajustes de otra persona, o en la ficha propia, la autoriza otra persona.
- Además, `separar_calculo_y_aprobacion` («Quien calcula no aprueba») **no tiene valor de fábrica**: sin versión guardada cuenta como apagada (AUD-32, AUD-45).

Apagar cualquiera de esas seis exige además el permiso «Política de nómina» (`nomina.politica`, migración 065). Encender una regla o cambiar otro campo no lo exige. De fábrica lo traen Administración y Dirección (D6, David, 2026-11-27, CAP-07). Con una regla apagada, la operación que se apoya en ella deja la excepción en su auditoría con la versión de la política que la apagó (AUD-46). Pruebas: `test-erp/nomina-cuatro-ojos.test.js`, `test-erp/destajo.test.js` y `test-erp/destajo-correcciones.test.js`.

- Sin bonos de producción (laboratorio, 2026-11-24, PAG-01; CX-07): el ámbito `destajo.ajustes` solo admite penalizaciones y su cálculo ignora cualquier bono de una versión anterior. Las penalizaciones no las citó el laboratorio: siguen como configuración sin valor de fábrica. El ajuste manual por empleado y periodo (`payroll_adjustments`) no es un bono de producción y no cambia.
