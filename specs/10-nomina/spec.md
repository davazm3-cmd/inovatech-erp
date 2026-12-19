---
status: migrated
fecha: 2026-11-27
fuente: commit b52b470 (rama dev), ingeniería inversa de production-board-v2; contraste con las respuestas del laboratorio del 2026-11-27 aún no fusionadas
modulo: 10-nomina (Nómina por destajo: participación por visita, periodos, ajustes, aprobación, pago manual y política de cuatro ojos)
---

# Especificación migrada: Nómina por destajo

Completada 2026-11-27: lectura completa y contraste con 11-27.

Todas las rutas son relativas a `production-board-v2/`, salvo `docs/`. Las citas `ruta:línea` se verificaron una por una (existencia de la ruta y contenido de la línea) contra el commit `b52b470`. Las respuestas del laboratorio del 2026-11-27 ya están en dev. Esta spec describe lo que el código hace hoy; no fija reglas nuevas.

## 1. Resumen

**Qué es «Nómina».** Es el cálculo y el pago manual del **destajo** del personal técnico: cada salida de estación (evento `salida` de `production_unit_events`) genera una participación pagable; en un periodo se calcula cuánto le toca a cada persona, se revisa, se aprueba y se registra el pago. La nómina del laboratorio es **solo destajo** (`docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md`; `docs/PREGUNTAS-LABORATORIO.md`): el módulo no calcula sueldo, IMSS, ISR ni CFDI de nómina, y el contrato lo deja fuera (`apps/api/src/contracts/payroll.contract.md`, «retenciones y cálculo fiscal quedan fuera del módulo»). Esa premisa está en choque con la respuesta del 2026-11-27 (sección 9, C-3).

Son tres superficies: Producción › Destajo (registrar y corregir la participación), Finanzas › Nómina productiva (calcular, revisar, aprobar, pagar) y Configuración › Nómina por destajo (tarifas, reglas y política). El servidor es un solo archivo de rutas (`apps/api/src/modulos/destajo.js`, 10 lecturas y 14 comandos bajo `/api/v1/destajo` y `/api/v1/nomina`, autorregistrado por `apps/api/src/app.js`), el dominio (`apps/api/src/dominio/destajo.js`), seis ámbitos de configuración (`apps/api/src/ajustes/destajo.js`) y las migraciones 025, 062, 063, 065, 066, 068, 084 y 180.

Rasgos de diseño:

- **Libro de solo alta.** Las versiones de participación y las corridas de cálculo no admiten UPDATE ni DELETE (disparador `immutable_record`, `apps/api/migrations/025_destajo.sql`). Una corrección crea una versión nueva con motivo.
- **Ciclo del periodo:** `abierto` → `en_revision` → `aprobado` → `pagado`, más `cancelado`; la reapertura va de `en_revision` a `abierto` (guarda vigente de transición en `apps/api/migrations/062_correcciones_destajo_nomina.sql`, que reemplaza a la de `025_destajo.sql`). Solo hay un periodo en curso (índice `payroll_periods_en_curso`, `apps/api/migrations/025_destajo.sql`).
- **Sin doble pago por diseño:** al aprobar, cada participación pagable se liquida en `payroll_settlements` (`apps/api/migrations/062_correcciones_destajo_nomina.sql`).
- **Dinero exacto:** los montos viajan como texto decimal y se calculan en `numeric` de PostgreSQL; el importe a pagar es siempre al centavo (AUD-16, `apps/api/src/dominio/destajo.js`).
- **Cuatro ojos:** reglas de separación de funciones configurables, apagables solo con el permiso `nomina.politica` y auditadas (`apps/api/src/ajustes/destajo.js`).
- Todo comando lleva `Idempotency-Key`, acuse (`receiptFrom`) y `expected_revision`. Un laboratorio por instalación; claves compuestas con `laboratory_id`.
- Sin límite por IP específico de nómina: rigen los generales de la API.

## 2. Actores

- Quien registra y corrige participaciones: `destajo.registrar` (Coordinación); no ve montos ni tarifas (`apps/api/src/roles-propuestos.js`; DEC-5).
- Quien ve montos y tarifas de destajo: `destajo.leer` (rol «Pagos y costos»); el técnico no lo tiene (`docs/ERP-DECISIONES-PENDIENTES.md`). Finanzas necesita «Pagos y costos» (`apps/api/test-erp/destajo.test.js`).
- Quien lee nómina: `nomina.leer`. Quien calcula, revisa, ajusta, aprueba y cancela: `nomina.aprobar`. Quien paga y reversa pagos: `nomina.pagar` (`apps/api/src/modulos/destajo.js`).
- Quien apaga una regla de cuatro ojos: `nomina.politica`. **Administración y Dirección lo traen de fábrica** (CAP-07/D6: `apps/api/src/roles-propuestos.js` y `apps/api/src/ajustes/destajo.js`; `docs/PREGUNTAS-LABORATORIO.md`). Dirección queda con `sin: ['finanzas.politica_pagos_manuales']` (`apps/api/src/roles-propuestos.js`); si esa política debe ir a Dirección es una pregunta abierta (sección 11).
- Quien configura tarifas y reglas: `configuracion.gestionar` o `destajo.configurar`; la política: `configuracion.gestionar` o `finanzas.configurar` con `nomina.leer` (`apps/api/src/ajustes/destajo.js`).
- Personal del laboratorio por puesto: el técnico es el pagado, no un actor; la asistente de dirección y el director 1 pagan; ambos directores revisan y aprueban (`docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md`). Esa asignación a puestos es una decisión de roles, no está en el código.

## 3. Escenarios de usuario

Cada uno cita la prueba de la que se derivó; el cuerpo de las pruebas se leyó completo (no se ejecutaron: ver «Límites de lectura»).

- **E1. Participación nace del avance.** Al avanzar una estación el tablero materializa la participación; una que la base rechaza queda en cuarentena sin romper el avance y avisa con `destajo.cuarentena` (`apps/api/test-erp/destajo.test.js`). Sin responsables ni colaboradores (CX-08): el cuerpo solo admite una persona (`staff_id`) y rechaza con 400 `responsable_staff_id` y `colaboradores`.
- **E2. Registro posterior.** Una visita sin participación se registra después, con validaciones, idempotencia y permisos (`apps/api/test-erp/destajo.test.js`); sin `destajo.registrar`, 403 (`apps/api/test-erp/destajo.test.js`). Una visita inexistente da 404; un evento que no es salida, 422 `VISITA_INVALIDA` (`apps/api/test-erp/destajo.test.js`). Un personal inexistente o inactivo da 422 `PERSONAL_INVALIDO` (`apps/api/test-erp/destajo.test.js`).
- **E2b. Avance con participación sin permiso.** Declarar la participación desde el avance sin `destajo.registrar` da 403 `NO_AUTORIZADO` solo si el avance lleva participación (`apps/api/test-erp/destajo.test.js`; `apps/api/test-erp/destajo.test.js`; `apps/api/src/modulos/produccion.js`).
- **E3. Corrección con motivo.** Versiones append-only, anulación y restauración; la evidencia va a archivos (`apps/api/test-erp/destajo.test.js`). El retiro de evidencia lo niega Finanzas con 403 y Calidad con 404; la descarga del técnico da 404 (`apps/api/test-erp/destajo.test.js`); una evidencia retirada responde 410 (`apps/api/test-erp/destajo.test.js`).
- **E4. Parcial.** Con `pagar_parcial`, un parcial sin unidades da 422 `UNIDADES_REQUERIDAS` al registrar y al corregir (`apps/api/test-erp/destajo-correcciones.test.js`), y la base lo impide (`apps/api/test-erp/destajo-correcciones.test.js`); desde el tablero va a cuarentena (`apps/api/test-erp/destajo-correcciones.test.js`); `PARCIAL_SIN_UNIDADES` solo aplica a filas heredadas (`apps/api/test-erp/destajo-correcciones.test.js`). Un parcial corregido a «completa» se paga por la cantidad vigente (`apps/api/test-erp/destajo-correcciones.test.js`).
- **E5. Visitas que no pagan.** Las que nacen de un adelanto o de una corrección de ubicación no generan destajo (`apps/api/test-erp/destajo-correcciones.test.js`); en una corrección de ubicación de dos o tres nodos no se repiten los intermedios (`apps/api/test-erp/destajo-correcciones.test.js`). Un nodo saltado por adelanto sí se paga (`apps/api/test-erp/destajo-correcciones.test.js`), el origen de un adelanto no cobra (`apps/api/test-erp/destajo-correcciones.test.js`) y el `retorno-operativo` paga normal (`apps/api/test-erp/destajo-correcciones.test.js`).
- **E6. Periodo completo.** Abrir, calcular con incidencias y frescura, enviar a revisión, aprobar (inmutable), pagar a mano y abrir el siguiente (`apps/api/test-erp/destajo.test.js`). Los folios son `PAR-nnnnn` para participaciones, `NOM-nnnn` para periodos y `PN-nnnnn` para pagos (`apps/api/test-erp/destajo.test.js`).
- **E6b. Sin saldo.** Un empleado sin total positivo queda `sin-pago` y pagarle da 409 `SIN_SALDO_A_PAGAR` (`apps/api/test-erp/destajo.test.js`); pagar a quien ya tiene pago da 409 `PAGO_REGISTRADO` (`apps/api/test-erp/destajo.test.js`); el cursor de pagos incompatible da 400 `CURSOR_INCOMPATIBLE` (`apps/api/src/comun.js`; `apps/api/test-erp/destajo.test.js`).
- **E7. Sin repetir lo liquidado.** El periodo siguiente no repite lo ya liquidado y la base impide liquidar dos veces la misma participación (`apps/api/test-erp/destajo-correcciones.test.js`).
- **E8. Cuatro ojos en ajuste, aprobación, pago y reverso.** Aprobar tras un ajuste propio, pagar el periodo que uno aprobó y reversar el pago que uno mismo registró dan 409 `SEGREGACION_FUNCIONES` (`apps/api/test-erp/destajo-correcciones.test.js`, prueba `apps/api/test-erp/destajo-correcciones.test.js`). Ajustar la ficha propia da 409 `AUTOAJUSTE_NO_PERMITIDO` (`apps/api/test-erp/destajo-correcciones.test.js`) y reversar un pago ya reversado, 409 `PAGO_REVERSADO` (`apps/api/test-erp/destajo-correcciones.test.js`); no son `SEGREGACION_FUNCIONES`. Un ajuste fuera de lo corregible da 422 `CORRECCION_INVALIDA` (`apps/api/test-erp/destajo-correcciones.test.js`). La prueba de política por omisión solo comprueba cuatro de las cinco reglas de fábrica (`apps/api/test-erp/destajo-correcciones.test.js`).
- **E9. Calcular y aprobar.** Con la regla encendida no aprueba quien calculó ni quien envió a revisión; apagada, la excepción queda en la auditoría con la versión de la política (`apps/api/test-erp/nomina-cuatro-ojos.test.js`).
- **E10. Cancelación directa.** Un periodo abierto se cancela con motivo, no cuenta para el traslape y libera sus participaciones (`apps/api/test-erp/destajo-correcciones.test.js`; la liberación se infiere: `apps/api/src/dominio/destajo.js` solo fija columnas de estado y las liquidaciones solo se escriben al aprobar). Un periodo `en_revision` no se cancela: 409 `TRANSICION_INVALIDA` (`apps/api/test-erp/destajo-correcciones.test.js`). Tras cancelar, el siguiente periodo puede abrirse (`ultimo_hasta` y `puede_abrir`, `apps/api/test-erp/destajo-correcciones.test.js`).
- **E11. Cancelación por solicitud.** Con ajustes de otra persona o en la ficha propia, cancelar deja una solicitud y el periodo en pausa; otra persona la autoriza, la rechaza con motivo o quien la pidió la retira (`apps/api/test-erp/nomina-cuatro-ojos.test.js`).
- **E12. Avisos de la cancelación.** Aviso a quienes pueden aprobar, menos a quien la pidió; el aviso de resolución es configurable (`apps/api/test-erp/nomina-cuatro-ojos.test.js`). Los avisos no llevan importes ni motivo.
- **E13. Apagar una regla.** Sin `nomina.politica`, 403 `APAGAR_REGLA_NO_AUTORIZADO` y sin escritura (`apps/api/test-erp/nomina-cuatro-ojos.test.js`; `apps/api/src/modulos/ajustes.js`); con el permiso, 200 y bitácora; Dirección, que lo trae de fábrica, puede apagar una regla y queda el rastro (`apps/api/test-erp/nomina-cuatro-ojos.test.js`); una política anterior a la 065 sigue funcionando (`apps/api/test-erp/nomina-cuatro-ojos.test.js`); la base 065 y 066 repite las reglas (`apps/api/test-erp/nomina-cuatro-ojos.test.js`); AUD-32 (`apps/api/test-erp/nomina-cuatro-ojos.test.js`).
- **E14. Quién lee qué.** Cada rol ve lo que DEC-5 le da; el servidor responde 403 sin permiso (`apps/api/test-erp/destajo.test.js`; e2e `tests/erp-pagos-costos-dec5.e2e.mjs`).
- **E15. Puntualidad (captura S30).** Dos pruebas de captura cubren CA-131 sobre Destajo y CA-128 sobre Inteligencia y Dentistas (`apps/api/test-erp/captura-s30-destajo-puntualidad.test.js`).

## 4. Requisitos funcionales

### Participación (Producción › Destajo)

- **NOM-FR-001.** Registrar la participación de una visita: una persona (`staff_id`; sin responsable ni colaboradores, CX-08), complejidad `simple|media|alta`, evidencia, completitud `completa|parcial`, unidades (hasta 4 decimales, 8 enteros), tiempo en minutos (0 a 10000), marcas y motivo (`apps/api/src/modulos/destajo.js`; validadores `apps/api/src/modulos/destajo.js`). Permiso `destajo.registrar`.
- **NOM-FR-002.** Las marcas posibles son `penalizacion_retrabajo` y `penalizacion_nc`, sin repetir, máximo 2 (sin bonos, CX-07; `apps/api/src/modulos/destajo.js`).
- **NOM-FR-003.** Una visita admite una sola participación (409 `PARTICIPACION_EXISTENTE`, traducida desde 23505 en `apps/api/src/modulos/destajo.js`); una visita inexistente da 404 `NO_ENCONTRADO` (`apps/api/src/modulos/destajo.js`); un evento que no es salida, 422 `VISITA_INVALIDA` (`apps/api/src/modulos/destajo.js`); una visita de adelanto o de corrección de ubicación, 422 `VISITA_SIN_DESTAJO` (`apps/api/src/modulos/destajo.js`; disparador `guard_participation_visit`, `apps/api/migrations/062_correcciones_destajo_nomina.sql`; `apps/api/migrations/084_salud_origen_destajo.sql`).
- **NOM-FR-004.** La persona que registra el trabajo cobra el 100 % del monto de la estación, sin roles ni reparto (CX-08, decisión del laboratorio PAG-01.d: no hay responsables por área). Las filas históricas conservan su rol y su porcentaje; la migración 236 deja la columna `role` de `payroll_lines` sin obligatoriedad.
- **NOM-FR-005.** Corregir una participación crea una versión nueva con motivo, con revisión optimista (409 `REVISION_CAMBIO`, `apps/api/src/modulos/destajo.js`); permite anular y restaurar (`apps/api/src/modulos/destajo.js`).
- **NOM-FR-006.** Una participación liquidada no se corrige ni cambia su evidencia (409 `PARTICIPACION_LIQUIDADA`) (`apps/api/src/modulos/destajo.js`).
- **NOM-FR-007.** Las reglas por empleado (`destajo.reglas_empleado`) advierten o bloquean según `aplicacion`; bloqueada, 422 `REGLA_EMPLEADO` (`apps/api/src/ajustes/destajo.js`; `apps/api/src/modulos/destajo.js`). No existe prueba de esta regla en los archivos de destajo (ver hueco H-9).
- **NOM-FR-008.** La evidencia se sube como archivos de la entidad `participacion_destajo`; leen `destajo.leer`, `nomina.leer` o `destajo.registrar`; suben y retiran con `destajo.registrar` (`apps/api/src/modulos/destajo.js`).
- **NOM-FR-009.** Consultar unidades, una unidad, una participación y el personal elegible (`apps/api/src/modulos/destajo.js`).
- **NOM-FR-010.** El avance de una estación crea la participación y, si es inválida, la manda a `piecework_quarantine` sin romper el avance (`apps/api/migrations/025_destajo.sql`; función `destajo_materializar` redefinida en `apps/api/migrations/180_captura_destajo_urgencia_trabajo.sql`).
- **NOM-FR-010b.** En órdenes de `captura-v1` la urgencia se toma del trabajo y no de la orden (`apps/api/migrations/180_captura_destajo_urgencia_trabajo.sql`); una participación enviada a cuarentena genera el aviso `destajo.cuarentena` (`apps/api/migrations/180_captura_destajo_urgencia_trabajo.sql`; `apps/api/src/avisos-catalogo.js`).
- **NOM-FR-010c.** Declarar la participación desde el avance exige `destajo.registrar`: 403 `NO_AUTORIZADO` (`apps/api/src/modulos/produccion.js`).

### Cálculo

- **NOM-FR-011.** Una participación se evalúa como `pagable`, `excluida` o `incidencia`; los motivos son anulada, visita sin destajo, sin evidencia, parcial no pagable, parcial sin unidades, configuración pendiente, sin tarifa y sin multiplicador (`apps/api/src/dominio/destajo.js`, `evaluar` `apps/api/src/dominio/destajo.js`).
- **NOM-FR-012.** Importe de estación = tarifa × unidades × multiplicador de complejidad; importe de línea = estación × porcentaje ÷ 100 × (1 + ajuste ÷ 100), redondeado según la regla vigente. Puede ser negativo: no se recorta a cero (`apps/api/src/dominio/destajo.js`). Un importe fuera de rango da 422 `MONTO_FUERA_DE_RANGO` (`apps/api/src/dominio/destajo.js`).
- **NOM-FR-013.** La tarifa se busca por estación, línea y nodo, con respaldo a la fila sin nodo; no hay tarifa cero por omisión: sin fila es incidencia (`apps/api/src/dominio/destajo.js`; `apps/api/test-erp/destajo.test.js`).
- **NOM-FR-014.** Cada ámbito de cálculo se aplica por fecha de vigencia: la mayor `vigente_desde` que no supere la fecha del trabajo; con empate, la revisión más reciente (`apps/api/src/dominio/destajo.js`). `apps/api/src/ajustes/destajo.js` fija `vigente_desde` y máximo 600 tarifas.
- **NOM-FR-015.** El laboratorio no tiene bonos de producción (CX-07, PAG-01.c): solo hay penalizaciones, con las condiciones `prioridad_alta`, `marca_penalizacion_retrabajo`, `marca_penalizacion_nc` y `repeticion` (visita > 1) (`apps/api/src/ajustes/destajo.js`). La prioridad solo es normal o alta (`apps/api/src/ajustes/destajo.js`). Máximo 50 reglas de ajuste (`apps/api/src/ajustes/destajo.js`).
- **NOM-FR-016.** La evidencia exigida es `ninguna`, `declarada` o `archivo`; el parcial se paga solo si `pagar_parcial` y por las unidades registradas; `tiempo_como_trabajo` solo admite `false` (`apps/api/src/ajustes/destajo.js`).
- **NOM-FR-017.** Redondeo `centavo`, `entero` o `decena`; «Sin redondeo» ya no se ofrece y se paga al centavo (AUD-16, `apps/api/src/dominio/destajo.js`). Un `redondeo:'exacto'` nuevo da 422 `DATOS_INVALIDOS` y uno heredado se evalúa como `centavo` (`apps/api/test-erp/destajo-correcciones.test.js` prueba el 422; lo heredado).
- **NOM-FR-017b.** El saldo negativo no se recorta; qué hacer con él en el siguiente periodo es decisión pendiente (`apps/api/src/modulos/destajo.js`).

### Periodo

- **NOM-FR-018.** Abrir un periodo con `desde`, `hasta` y `etiqueta` (80 caracteres); máximo 63 días (mensaje en `apps/api/src/dominio/destajo.js`; CHECK en `apps/api/migrations/025_destajo.sql`); no puede traslaparse con el último no cancelado; solo uno en curso (409 `PERIODO_EN_CURSO`, `PERIODO_TRASLAPADO`) (`apps/api/src/dominio/destajo.js`; `apps/api/src/modulos/destajo.js`).
- **NOM-FR-019.** Calcular genera una corrida numerada con partidas, líneas y totales; exige los cuatro ámbitos de cálculo configurados (409 `CONFIGURACION_PENDIENTE`, `apps/api/src/dominio/destajo.js`) y que el periodo esté abierto (409 `PERIODO_NO_ABIERTO`, `apps/api/src/dominio/destajo.js`) (`apps/api/src/dominio/destajo.js`; `apps/api/src/modulos/destajo.js`).
- **NOM-FR-020.** Enviar a revisión exige un cálculo (409 `SIN_CALCULO`, `apps/api/src/dominio/destajo.js`) y reabrir permite recalcular (`apps/api/src/modulos/destajo.js`; `apps/api/src/dominio/destajo.js` es `enviarRevision`).
- **NOM-FR-021.** Registrar un ajuste de monto con signo, hasta 2 decimales y distinto de cero (10 enteros, `apps/api/src/modulos/destajo.js`), a la ficha de una persona, solo con el periodo abierto o en revisión (409 `PERIODO_CERRADO`, `apps/api/src/dominio/destajo.js`) (`apps/api/src/dominio/destajo.js`; `apps/api/src/modulos/destajo.js`).
- **NOM-FR-022.** Aprobar exige estado `en_revision`, política configurada, cero incidencias (409 `PERIODO_CON_INCIDENCIAS`, `apps/api/src/dominio/destajo.js`) y cálculo vigente (409 `CALCULO_DESACTUALIZADO`, `apps/api/src/dominio/destajo.js`); bloquea con `FOR UPDATE` (`apps/api/src/dominio/destajo.js`) y liquida las participaciones del cálculo (`apps/api/src/dominio/destajo.js`).
- **NOM-FR-023.** Un periodo aprobado es inmutable en sus montos; un empleado con total menor o igual a cero queda `sin-pago` (`apps/api/test-erp/destajo.test.js`; `apps/api/src/dominio/destajo.js`).
- **NOM-FR-024.** El cálculo queda «desactualizado» si cambian las participaciones elegibles, sus revisiones o la configuración con que se corrió (`apps/api/src/dominio/destajo.js`).

### Pago

- **NOM-FR-025.** Registrar el pago de uno, varios o todos los empleados pendientes (1 a 200 `staff_ids`, validados en `apps/api/src/modulos/destajo.js`), con fecha no futura (`apps/api/src/dominio/destajo.js`), método `transferencia|efectivo` y referencia (120); el importe es el total aprobado que calcula el servidor (`apps/api/src/dominio/destajo.js`; `apps/api/src/modulos/destajo.js`). No hay integración bancaria ni timbrado.
- **NOM-FR-026.** Los métodos permitidos salen de `nomina.politica.metodos_pago` (1 o 2 métodos, `apps/api/src/ajustes/destajo.js`); fuera de ellos, 422 `METODO_NO_PERMITIDO` (`apps/api/src/dominio/destajo.js`). La web no filtra la lista por la política; lo impone el servidor (`apps/web/src/components/destajo/NominaDialogs.jsx`).
- **NOM-FR-027.** El periodo queda `pagado` cuando ya no hay empleados con total positivo sin pago vigente (`apps/api/src/dominio/destajo.js`).
- **NOM-FR-028.** Reversar un pago exige motivo y solo procede una vez (409 `PAGO_REVERSADO`, `apps/api/src/dominio/destajo.js`); el pago reversado deja de ser vigente (índice `payroll_payments_vigente`, `apps/api/migrations/062_correcciones_destajo_nomina.sql`; `apps/api/src/modulos/destajo.js`). Tras el reverso el periodo vuelve a `aprobado`, `pagado_en` queda nulo y el pago nuevo lleva folio nuevo (`apps/api/test-erp/destajo-correcciones.test.js`).
- **NOM-FR-029.** Un pago solo nace vigente y un periodo solo nace abierto, aunque el código fallara (migración 063: `PAGO_NACE_VIGENTE`, `PERIODO_NACE_ABIERTO`; prueba `apps/api/test-erp/destajo-correcciones.test.js`).
- **NOM-FR-029b.** El pago es inmutable (`PAGO_INMUTABLE`) y la base impide cancelar un periodo con pagos (`PERIODO_CON_PAGOS`, `apps/api/migrations/062_correcciones_destajo_nomina.sql`; la inmutabilidad y el borrado se prueban en `apps/api/test-erp/destajo-correcciones.test.js`; `PERIODO_CON_PAGOS` no tiene prueba propia en las suites de destajo).

### Cuatro ojos y cancelación

- **NOM-FR-030.** De fábrica están encendidas `prohibir_autoajuste`, `separar_ajuste_y_aprobacion`, `separar_aprobacion_y_pago`, `separar_pago_y_reverso` y `separar_cancelacion_con_ajustes`; una clave ausente cuenta como encendida (`apps/api/src/ajustes/destajo.js`; `apps/api/src/dominio/destajo.js`). Violarlas responde 409 `AUTOAJUSTE_NO_PERMITIDO` (`apps/api/src/dominio/destajo.js`) o 409 `SEGREGACION_FUNCIONES` según la regla (`apps/api/src/dominio/destajo.js`).
- **NOM-FR-031.** `separar_calculo_y_aprobacion` no tiene valor de fábrica: sin versión que la traiga en `true` cuenta como apagada (`apps/api/src/ajustes/destajo.js`; `apps/api/src/dominio/destajo.js`; semilla en `false`).
- **NOM-FR-032.** Apagar cualquiera de las seis reglas exige `nomina.politica` (403 `APAGAR_REGLA_NO_AUTORIZADO`, `apps/api/src/modulos/ajustes.js`); encender o editar los demás campos no lo exige. Administración y Dirección traen el permiso de fábrica (sección 2).
- **NOM-FR-033.** Con una regla apagada, la operación que se apoya en ella deja la excepción en la auditoría con la versión de la política que la apagó, su autor, fecha y motivo (`apps/api/src/dominio/destajo.js`).
- **NOM-FR-034.** Cancelar un periodo abierto exige motivo; es directa salvo que haya ajustes de otra persona o en la ficha propia: entonces crea una solicitud y el periodo queda en pausa (`apps/api/src/dominio/destajo.js`; `apps/api/src/modulos/destajo.js`).
- **NOM-FR-035.** La solicitud se autoriza (otra persona, sin ajustes propios con la regla encendida: 409 `SEGREGACION_FUNCIONES`; sin solicitud: 409 `SIN_SOLICITUD`, `apps/api/src/dominio/destajo.js`), se rechaza con motivo obligatorio (otra persona: 409 `RECHAZO_NO_PERMITIDO`, `apps/api/src/dominio/destajo.js`) o la retira quien la pidió (409 `RETIRO_NO_PERMITIDO`, `apps/api/src/dominio/destajo.js`) (`apps/api/src/modulos/destajo.js`; migración 066). Mientras haya una solicitud pendiente, otra cancelación da 409 `CANCELACION_PENDIENTE` (`apps/api/src/dominio/destajo.js`).
- **NOM-FR-036.** Solo una solicitud pendiente por periodo (índice único, `apps/api/migrations/065_cuatro_ojos_nomina.sql`); la base repite las reglas aunque el código fallara (`SOLICITUD_NACE_PENDIENTE`; `guard_payroll_cancellation_pending`; `SOLICITUD_SIN_CANCELACION`; `SOLICITUD_RESUELTA`).
- **NOM-FR-037.** Un periodo cancelado no cuenta para el traslape; sus participaciones quedan sin liquidar y por tanto disponibles (inferencia, ver E10).
- **NOM-FR-037b.** Con la regla apagada, el solicitante puede autorizar su propia solicitud y queda una excepción en la auditoría (`apps/api/test-erp/nomina-cuatro-ojos.test.js`; `apps/api/src/dominio/destajo.js`).

### Avisos, lecturas y configuración

- **NOM-FR-038.** Avisos: `nomina.revision` y `nomina.cancelacion_solicitada`/`resuelta` a quienes tienen `nomina.aprobar`; `nomina.aprobado` y `nomina.reverso` a `nomina.pagar`; `nomina.cancelacion_rechazada` y `nomina.ajustes_descartados` dirigidos; más `destajo.cuarentena` (`apps/api/src/avisos-catalogo.js`). Excluyen a quien actuó mediante `audience_except_user_id` (`apps/api/migrations/066_rechazo_y_aviso_cancelacion_nomina.sql`) y `audience_except_user_id_2` (`apps/api/migrations/068_avisos_dos_personas_fuera.sql`). Ningún aviso lleva importes: los cuerpos son el rótulo del periodo, el código, el nombre de quien actuó y, en el reverso, el nombre del pagado (`apps/api/src/modulos/destajo.js`); la cancelación solicitada y las resoluciones además omiten el motivo (comentarios).
- **NOM-FR-039.** Lecturas de nómina: periodos, resumen, detalle de periodo, ficha por empleado y pagos con cursor (`apps/api/src/modulos/destajo.js`).
- **NOM-FR-040.** El servidor calcula las acciones disponibles del periodo según su estado, la política y quién pidió qué (`acciones()` en `apps/api/src/modulos/destajo.js`; `apps/api/src/modulos/destajo.js`): por ejemplo `autorizar_cancelacion` no se ofrece a quien la pidió.
- **NOM-FR-041.** La web no decide qué se puede hacer: pinta las `acciones.*` que manda la API (`apps/web/src/components/finanzas/NominaProductiva.jsx`).
- **NOM-FR-042.** Seis ámbitos de configuración versionados; los cuatro ámbitos de cálculo, incluida `destajo.tarifas`, llevan `vigente_desde` (`apps/api/src/ajustes/destajo.js`). La lista de versiones muestra 50 (`apps/api/src/modulos/destajo.js`). La semilla carga solo valores de ejemplo (`apps/api/src/semillas/050_destajo.js`); `apps/api/src/instalar.js` no siembra destajo.
- **NOM-FR-043.** Con DEC-5, sin `destajo.leer` los montos salen `null` (`apps/api/src/modulos/destajo.js`); la bitácora genérica de los módulos `nomina` y `destajo` también los oculta, y exige `nomina.leer` (regla `IMPORTES_BITACORA`, `apps/api/src/modulos/configuracion.js`).
- **NOM-FR-044.** Pantalla: la web muestra la franja «Regla(s) de cuatro ojos apagada(s)», los avisos `cancelacion-pendiente` y `cancelacion-rechazada`, la frescura, las incidencias, el historial de pagos con cursor, el banner `destajo-sin-montos`, la cuarentena, el chip «Reproceso N» y los diálogos de evidencia e historial (`apps/web/src/components/finanzas/NominaProductiva.jsx`; `apps/web/src/components/produccion/ProduccionDestajo.jsx`). Motivo obligatorio en reabrir, cancelar, rechazar y reverso; no en aprobar, autorizar ni retirar.
- **NOM-FR-045.** Visibilidad de las pestañas: Finanzas › Nómina productiva (`apps/web/src/components/finanzas/FinanzasPage.jsx`) y Producción › Destajo (`apps/web/src/components/produccion/ProduccionPage.jsx`); la visibilidad por permiso está en `apps/web/src/lib/orderConfig.js` (`nomina.leer`; `destajo.leer` o `destajo.registrar`), no en `apps/web/src/lib/navegacion.js`.
- **NOM-FR-046.** Configuración › Nómina por destajo: sección `nomina-destajo` (`apps/web/src/components/configuracion/estructura.js`), con bloqueos de apagado (`apps/web/src/components/configuracion/Ambitos.jsx`).

### Pendientes de construir (respuestas del laboratorio sin implementar)

- **PEND-10-001.** **Pendiente de construir (respuesta del laboratorio C8, `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md`; `docs/PREGUNTAS-LABORATORIO.md`):** Calidad decide si un retrabajo no fue culpa del laboratorio; en ese caso el cobro del trabajo es del 70 % y el 30 % se calcula sobre el importe guardado en la orden por esos trabajos (no sobre el precio de lista). Código parcial: `apps/api/src/ajustes/captura.js` y `shared/captura-casos.mjs` (trato de repetición `descuento` con porcentaje configurable, sin valor de fábrica ni decisión de Calidad); ninguna regla 70/30.
- **PEND-10-002.** **Pendiente de construir (respuesta del laboratorio C7 (COB.desc-trabajador), `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md`; `docs/PREGUNTAS-LABORATORIO.md`):** Se descuenta el 30 % al trabajador que generó el retrabajo. Mientras no se confirme, no se descuenta nada del destajo de forma automática. Código parcial: `apps/api/src/ajustes/destajo.js` y `apps/api/src/dominio/destajo.js` (penalización por condiciones genéricas; ninguna imputa el 30 % al causante). Espera respuesta: confirmación del contador o abogado del laboratorio (la Ley Federal del Trabajo limita los descuentos al salario) y si el 30 % se calcula sobre el precio del trabajo o sobre el destajo de esa pieza.
- **PEND-10-003.** **Pendiente de construir (respuesta del laboratorio PAG.sueldo-base, `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md`):** El personal que inicia con el ERP cobra sueldo base durante un tiempo, con fecha de fin; existe el esquema «sueldo base» por técnico. Código parcial: ninguno hallado (`staff_members` no guarda datos de pago). Decidido por David el 2026-12-10 (C-3): el sueldo base es una opción del esquema de cada colaborador, que configura el laboratorio sin valor de fábrica; por construir. Monto y duración, sin respuesta.
- **PEND-10-004.** **Pendiente de construir (respuesta del laboratorio PAG.colaboradores y DES-9.5.b, `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md`):** Cada colaborador tiene su esquema: sueldo base más destajo, solo destajo, o destajo más bonos (David, 2026-12-10, C-3; revisa CX-07 en lo de los bonos) y el destajo de un periodo nunca queda por debajo del salario de garantía. Código parcial: `apps/api/src/dominio/destajo.js` (condiciones de penalización) y `calcularPeriodo` (`calcularPeriodo`, sin salario de garantía); `apps/api/src/semillas/050_destajo.js` (solo la penalización «repeticion» apagada); no hay esquema por colaborador (por construir). Sin respuesta: monto del salario de garantía, si alguien lo tiene (ARR-10b).
- **PEND-10-005.** **Pendiente de construir (respuesta del laboratorio PAG.capacitacion, `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md`):** El sistema de capacitación y la metodología de plan de vida y carrera son una entrega de Inovatech al laboratorio; no se programa en el ERP mientras David no lo pida. Código parcial: ninguno hallado.
- **PEND-10-006.** **Pendiente de construir (respuesta del laboratorio C9 (PAG.vacaciones), `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md`; `docs/PREGUNTAS-LABORATORIO.md`):** Los técnicos tienen una semana al año de vacaciones pagadas; el aviso de la Ley Federal del Trabajo queda registrado y el sistema no fija días de fábrica. Código parcial: ninguno hallado (sin coincidencias de «vacacion» en `apps/api/src` ni migraciones). Espera respuesta: si se paga el «pago de emergencia» (salario de garantía) o el sueldo base, y a quién le toca cada uno marca la construcción como «Espera C9».
- **PEND-10-007.** **Pendiente de construir (respuesta del laboratorio PAG.turnos y N9 (PRO-T4), `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md`; `docs/PREGUNTAS-LABORATORIO.md`):** Existen dos turnos del laboratorio (8:00 a 18:30 y 9:00 a 19:30, con una hora de comida) y el turno se asigna por técnico. Código parcial: `apps/api/src/ajustes/base.js` (`produccion.capacidad`, turno por estación como texto libre) y `apps/api/src/semillas/010_base_erp.js` (turnos de ejemplo). Espera respuesta: lista de turno por técnico (PAG-01). La diferencia de jornada (9.5 h con 8.5 efectivas frente a la jornada de 8 h de la semilla) está en §9.1 D-7.
- **PEND-10-008.** **Pendiente de construir (respuesta del laboratorio PAG.compartido y DES-9.5.c, `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md`):** Cuando un trabajo pasa a otro técnico por enfermedad, el destajo de esa pieza se reparte 50/50 solo si la jefa de producción confirma en el sistema que había avance; si no lo confirma, se paga todo a quien lo terminó. Código parcial: `apps/api/src/ajustes/destajo.js` (reparto por porcentaje entre colaboradores) y `apps/api/migrations/025_destajo.sql` (`piecework_participations`); sin regla 50/50 ni aval.
- **PEND-10-009.** **Pendiente de construir (respuesta del laboratorio PAG.retrabajo-tecnico y DES-9.5.d, `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md`):** Cada retrabajo queda ligado al técnico que lo generó y hay un reporte de retrabajos por técnico y por periodo; va antes de C7 y C8. Código parcial: `apps/api/migrations/023_calidad.sql` (`assigned_staff_id` es quien lo rehace, no quien se equivocó), `apps/api/src/ajustes/destajo.js` (imputación pendiente) y `apps/api/src/dominio/destajo.js` (solo marca).
- **PEND-10-010.** **Pendiente de construir (respuesta del laboratorio D-DES-10, `docs/PREGUNTAS-LABORATORIO.md`):** El registro dice «Decididas» con referencia a 10-30 §6, pero esa sección no tiene una fila D-DES-10; no hay requisito que construir. Código parcial: ninguno hallado. Espera respuesta: cuál es la decisión D-DES-10 y dónde está anotada (`docs/DECISIONES-RESPUESTAS-LABORATORIO-20261030.md` no la contiene).
- **Sin requisito nuevo (PAG.cancelaciones, `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md`):** el laboratorio cerró que no hay regla de pago por cancelación; no hay nada que construir. El código solo cancela el periodo abierto y descarta sus ajustes (`apps/api/src/dominio/destajo.js`).

## 5. Entidades de datos

Once tablas (`apps/api/migrations/025_destajo.sql`, `062`, `065`): `piecework_participations`, `piecework_participation_versions`, `piecework_quarantine`, `payroll_periods`, `payroll_runs`, `payroll_run_items`, `payroll_lines`, `payroll_adjustments`, `payroll_payments`, `payroll_settlements` (`apps/api/migrations/062_correcciones_destajo_nomina.sql`) y `payroll_cancellation_requests` (`apps/api/migrations/065_cuatro_ojos_nomina.sql`). Configuración en `settings_versions` por ámbito. Archivos: entidad `participacion_destajo`. Migraciones que las redefinen: 063 (guardas de alta), 066, 068, 084 y 180.

## 6. Permisos

| Permiso | Qué permite | Cita |
|---|---|---|
| `destajo.leer` | Ver montos y tarifas; leer unidades y participaciones | `apps/api/src/modulos/destajo.js` |
| `destajo.registrar` | Registrar, corregir y subir evidencia (sin ver montos) | `apps/api/src/modulos/destajo.js` |
| `nomina.leer` | Leer periodos, fichas y pagos | `apps/api/src/modulos/destajo.js` |
| `nomina.aprobar` | Abrir, calcular, revisar, reabrir, ajustar, aprobar y cancelar | `apps/api/src/modulos/destajo.js` |
| `nomina.pagar` | Registrar y reversar pagos | `apps/api/src/modulos/destajo.js` |
| `nomina.politica` | Apagar reglas de cuatro ojos | `apps/api/src/ajustes/destajo.js` |
| `destajo.configurar`, `configuracion.gestionar` | Editar tarifas y reglas | `apps/api/src/ajustes/destajo.js` |

Rol «Pagos y costos»: `destajo.leer`, `nomina.leer`, `nomina.aprobar`, `nomina.pagar`, `inventario.costos` (`apps/api/src/roles-propuestos.js`). Administración y Dirección: `nomina.politica`. Desde el 2026-12-18 Administración también ve el destajo y la nómina con montos (`destajo.leer`, `nomina.leer`, e `inventario.costos`), sin aprobar ni pagar la nómina (AUD-23; David); Dirección trae los cinco (CAP-07) (`apps/api/src/roles-propuestos.js`). Cada comando cita su permiso en `plan.md`.

## 7. Criterios de éxito (de aserciones de prueba)

- **CE-1.** Un periodo se calcula, se revisa, se aprueba y se paga sin repetir lo liquidado (`apps/api/test-erp/destajo.test.js`; `apps/api/test-erp/destajo-correcciones.test.js`).
- **CE-2.** Nunca hay tarifa cero: sin tarifa vigente la participación es incidencia (`apps/api/test-erp/destajo.test.js`).
- **CE-3.** Ningún importe a pagar tiene más de 2 decimales con ninguna configuración (`apps/api/test-erp/destajo-correcciones.test.js`).
- **CE-4.** La base impide liquidar dos veces la misma participación (`apps/api/test-erp/destajo-correcciones.test.js`).
- **CE-5.** Sin `nomina.politica`, apagar una regla da 403 y no escribe (`apps/api/test-erp/nomina-cuatro-ojos.test.js`); con Dirección sí procede y deja rastro (`apps/api/test-erp/nomina-cuatro-ojos.test.js`); AUD-32 (`apps/api/test-erp/nomina-cuatro-ojos.test.js`).
- **CE-6.** Quien pidió una cancelación no la autoriza; otra persona sí (`apps/api/test-erp/nomina-cuatro-ojos.test.js`).
- **CE-7.** La base repite las reglas de la cancelación aunque el código fallara (`apps/api/test-erp/nomina-cuatro-ojos.test.js`).
- **CE-8.** Los permisos del runtime no se desvían del contrato declarado (`apps/api/test-erp/destajo.test.js`).
- **CE-9.** Sin permiso de lectura el servidor responde 403 por rol (`apps/api/test-erp/destajo.test.js`).
- **CE-10.** El ajuste de la ficha propia, el pago de lo que uno aprobó y el reverso de lo que uno pagó se rechazan (`apps/api/test-erp/destajo-correcciones.test.js`).

## 8. Límite con otros módulos

- **Producción:** la participación nace del evento `salida` de la UP; la repetición se define por el número de visita (`apps/api/src/dominio/destajo.js`).
- **Calidad:** las marcas de penalización se declaran a mano; su imputación automática desde Calidad está pendiente (`apps/api/src/ajustes/destajo.js`). Los retrabajos no ligan al técnico que se equivocó (`docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md`).
- **Finanzas:** `nomina.leer` alimenta el ámbito `nomina` de `apps/api/src/modulos/finanzas.js`, y el destajo entra en costos de la orden y rentabilidad. No se leyeron a fondo los consumidores `apps/web/src/components/finanzas/Rentabilidad.jsx`, `apps/web/src/components/inteligencia/Rentabilidad.jsx` ni `apps/web/src/components/inventarios/Reportes.jsx`.
- **Archivos y avisos:** evidencia como entidad `participacion_destajo`; avisos por el catálogo (`apps/api/src/avisos-catalogo.js`).
- **Fuera del módulo:** IMSS, ISR, CFDI de nómina, vacaciones y bancos (`apps/api/src/contracts/payroll.contract.md`; vacaciones: `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md`, C9 pendiente del contador).

## 9. Diferencias con decisiones

### 9.1 Contra el 2026-11-09 (fuentes ya en dev)

| # | Qué dice la decisión | Qué hace el código | Cita |
|---|---|---|---|
| D-2 | Cada colaborador tiene su esquema de pago: sueldo base más destajo, solo destajo, o destajo más bonos; el laboratorio lo configura por colaborador en Configuración, sin esquema ni montos de fábrica (David, 2026-12-10, C-3; los bonos vuelven solo como opción del esquema y esto revisa CX-07) | No existe el esquema por colaborador ni el sueldo base: por construir; `staff_members` no guarda datos de pago | `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md` |
| D-3 | El destajo del periodo nunca queda por debajo del salario de garantía | No hay salario de garantía; un total ≤ 0 queda `sin-pago` | `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md` |
| D-4 | Trabajo pasado por enfermedad: 50/50 si la jefa de producción confirma avance | No existe esa confirmación ni ese reparto; el reparto es por porcentaje | `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md` |
| D-5 | Las tarifas se entregan en Excel: construir su importación y no usar las de ejemplo | No hay importación de tarifas; se editan en Configuración y la semilla trae ejemplos | `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md` |
| D-6 | Aprobación solo por los directores; la asistente de dirección no aprueba lo que paga | El código separa por permiso y por persona (`separar_aprobacion_y_pago`), no por puesto | `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md` |
| D-7 | N9 y PAG.turnos (2026-11-09): dos turnos de 9.5 horas con 1 hora de comida (8.5 efectivas), asignados por técnico; PRO-T4 aplica ese turno. Marcado [I]. | El turno es por estación (`produccion.capacidad`) y la jornada de la semilla es 8 horas (`jornada_horas: 8`); no existe turno por técnico. El 11-27 PAG-01 da los horarios 8:00-18:30 y 9:00-19:30, que suman 10.5 horas de entrada a salida. Sin resolver; se presenta a David con las tres salidas de AGENTS.md (prevalece la SPEC; prevalece el código y se actualiza la SPEC; o manda el levantamiento). | `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md`; `docs/PREGUNTAS-LABORATORIO.md`; `apps/api/src/ajustes/base.js`; `apps/api/src/semillas/010_base_erp.js`; `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md` |


### 9.2 Contra las respuestas del 2026-11-27

Las respuestas viven en `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md`. Las tres salidas posibles de cada choque (prevalece la SPEC, prevalece el código, manda el levantamiento) las elige David; aquí no se elige.

| # | Qué dice la respuesta | Qué hace el código | Cita |
|---|---|---|---|
| C-3 (PAG-01) | Sueldo base para todos por horario y días; destajo solo en producción; dos horarios (8:00-18:30 y 9:00-19:30); sin bonos de producción; sin responsables por área. FIN-06 pierde su premisa «nómina solo destajo» | Solo destajo; el sistema no calcula sueldo base; solo hay penalizaciones por condición, sin bonos (`apps/api/src/ajustes/destajo.js`) | `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md` **Decidida 2026-12-10 (David, C-3, `docs/DECISIONES-DISCREPANCIAS-SPEC.md`): PAG-01 «sueldo base para todos» queda sin efecto; cada colaborador tiene su esquema (sueldo base más destajo, solo destajo, o destajo más bonos), configurado sin valores de fábrica. Sueldo base y esquema por colaborador: por construir.** |
| C-4 (ARR-10) | Tarifas por pieza del 2026-11-24, 26 conceptos, por tipo de trabajo y lado (unilateral/bilateral), sin estación, línea ni nodo | `destajo.tarifas` se busca por estación, línea y nodo (`apps/api/src/dominio/destajo.js`; `apps/api/src/ajustes/destajo.js`) | `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md`; `production-board-v2/docs/ERP-CARGA-LABORATORIO.md` **Decidida 2026-12-10 (David, C-4): la tarifa es solo por pieza hecha, por tipo de trabajo y lado; se retira la búsqueda por estación, línea y nodo. Por construir.** |
| ARR-10b | Faltan salario de garantía (si aún aplica), fecha de vigencia y periodicidad | `vigente_desde` es obligatorio en `destajo.tarifas`; no hay periodicidad ni garantía | `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md`; `production-board-v2/docs/ERP-CARGA-LABORATORIO.md` |
| C-7 (ACC-01) | Accesos por puesto de hoy; producción no entra al sistema. El rol `tecnico` y la SPEC de captura suponen lo contrario | Existe el rol `tecnico` y el avance lo puede registrar quien tiene `destajo.registrar`. **Decidido por David el 2026-12-10:** los técnicos registran con su gafete en la tablet de su estación, sin usuario; así queda quién hizo cada pieza | `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md` |
| COB-01 | Retrabajos 3-5 % | No hay ajuste que use ese porcentaje; decide David | `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md`; `production-board-v2/docs/ERP-CARGA-LABORATORIO.md` |
| C-3 (PAG-01.c) | No hay bonos de producción (PAG-01, 2026-11-24). Choque C-3. | Resuelta: se quitaron los bonos de ajustes, cálculo, semilla, pantallas y pruebas. **Revisada 2026-12-10 (David, C-3): los bonos vuelven solo como opción del esquema del colaborador que los lleve, sin bonos de fábrica; por construir.** | `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md` **Decidida 2026-11-28: CX-07, manda la respuesta (docs/DECISIONES-DISCREPANCIAS-SPEC.md); ya en dev.** |
| C-3 (PAG-01.d) | No hay responsables por área (PAG-01, 2026-11-24). Choque C-3; el 11-09 §3 y PRO-03 anotan un responsable por área. | Resuelta: se pagan sin roles; no hay 30 % para el colaborador. | `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md` **Decidida 2026-11-28: CX-08, manda la respuesta (docs/DECISIONES-DISCREPANCIAS-SPEC.md); ya en dev.** |

Regla de carga del 2026-11-27: `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md`. La otra respuesta del 2026-11-27 (`docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127.md`, BAR-11) trata de barras y no toca nómina.

Cómo afecta cada choque a esta spec: lo descrito arriba como «solo destajo» (sección 1) y los requisitos de tarifas (NOM-FR-013, NOM-FR-014) quedaron decididos por David el 2026-12-10 (C-3: esquema de pago por colaborador, con sueldo base más destajo, solo destajo, o destajo más bonos; C-4: tarifa solo por pieza hecha, tipo de trabajo y lado, sin estación, línea ni nodo). El sueldo base, el esquema por colaborador y la tarifa por tipo de trabajo y lado están por construir; la periodicidad sigue sin respuesta y no se construye. C-4 no decide la importación de tarifas (D-5), que sigue como estaba.

## 10. Dudas

1. El arrastre del saldo negativo de un periodo es decisión pendiente (`apps/api/src/modulos/destajo.js`; `apps/web/src/components/finanzas/NominaProductiva.jsx` lo avisa en pantalla; `docs/PREGUNTAS-LABORATORIO.md`, D-DES-06).
2. La regla de repetición sigue sin definir y entra en conflicto con C7 y DEC-3 (`docs/PREGUNTAS-LABORATORIO.md`; `apps/api/src/contracts/payroll.contract.md`).
3. Una nota en la prueba dice «interpretación de R19, por confirmar con David» (`apps/api/test-erp/destajo-correcciones.test.js`).
4. No hay un diagrama UML dedicado a nómina en `production-board-v2/docs/uml`; solo menciones en `03-produccion.md`, `07-finanzas.md`, `09` y `10-inteligencia.md`.
5. `docs/ERP-DECISIONES-PENDIENTES.md` registra DES-02 (reparto con colaboradores), que CX-08 deja sin objeto: ya no hay colaboradores ni tarifa de colaborador.
6. Liberación de participaciones al cancelar: es inferencia (`apps/api/src/dominio/destajo.js`).
7. `destajo.cuarentena` aparece duplicado en el mapa de etiquetas de `apps/web/src/components/configuracion/estructura.js`.
8. La web no valida el tope de 63 días ni el de minutos; lo impone el servidor.

## 11. Preguntas propuestas al laboratorio

Solo propuestas; no se escribieron en `docs/PREGUNTAS-LABORATORIO.md`.

1. ¿Cada cuánto se paga el destajo: semanal, quincenal o mensual? (relacionada con D-DES-09, ARR-10 y ARR-10b).
2. Si cambió la tarifa, o el trabajo se registró tarde, o el periodo ya estaba cerrado: ¿se paga la tarifa del día en que se terminó la pieza y lo tardío entra al siguiente periodo? (`docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md`, sigue abierta).
3. Cuando un periodo da un total negativo por penalizaciones, ¿se arrastra al siguiente o se condona?
4. ¿Un retrabajo repetido se paga completo aunque el error sea propio, o con descuento (C7 frente a DEC-3)?
5. ¿Quién decide si el 30 % se calcula sobre el precio o sobre el destajo de la pieza (C7)? Lo laboral va con el contador o el abogado del laboratorio.
6. Resuelta (David, 2026-12-10, C-4): la tarifa es solo por pieza hecha, por tipo de trabajo y lado; no se mantiene la tarifa por estación.
7. Con el sueldo base de PAG-01, ¿qué parte del pago sigue siendo destajo y quién lo paga? (David, 2026-12-10, C-3: PAG-01 queda sin efecto; cada colaborador tiene su esquema, configurado por el laboratorio. Los montos siguen sin respuesta.)
8. ¿Dirección también debe tener `finanzas.politica_pagos_manuales`, hoy excluida (`apps/api/src/roles-propuestos.js`)?

## 12. Límites de lectura

Solo lo que no existe en dev:

- Las respuestas del 2026-11-27 (`docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md`) están en dev y se leyeron ahí.
- No existe una suite de navegador específica de Nómina para los interruptores de cuatro ojos en Configuración: `tests/configuracion-browser/f2-destajo.mjs` no los cubre.
- Las pruebas citadas se leyeron completas pero no se ejecutaron.
