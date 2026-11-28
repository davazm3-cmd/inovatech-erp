# Tareas derivadas de la trazabilidad

Generado de `trazabilidad.md` (misma fecha y base). Solo documentación: ninguna tarea se ejecuta sin autorización de David, las filas «Abierta» no se construyen y ninguna se resuelve sin la respuesta del laboratorio. Las discrepancias entre SPEC y código siguen el procedimiento de `AGENTS.md` (se presentan a David con sus tres salidas; no se corrige por cuenta propia). Para cada tarea, `ID` y `Fuente` remiten a la fila de la sección indicada de `trazabilidad.md`.

Resumen: contradichas 28; no implementadas ni anotadas 117; no implementadas pero anotadas 14; parciales 34; solo en SPEC sin código hallado 70; en rama sin fusionar 31; abiertas (espera al laboratorio) 200; respuestas del laboratorio sin transcribir 73.

## Captura de orden

#### Contradichas por el código (presentar a David con las tres salidas) (7)

| ID | Origen | Qué contestó | Estado | Evidencia o hueco |
|---|---|---|---|---|
| §1 CAP-03 | Laboratorio | A: manda siempre la orden completa; se quitan las casillas por trabajo. | CONTRA | production-board-v2/apps/web/src/components/captura/RevisionOrdenPanel.jsx:17; production-board-v2/apps/web/src/components/captura/RevisionOrdenPanel.jsx:25 **Decidida 2026-11-28: CX-03, manda la respuesta (docs/DECISIONES-DISCREPANCIAS-SPEC.md); se construye en la rama fix/contradicciones-cx.** |
| §4 CAP-03 | Laboratorio | A: siempre la orden completa. | CONTRA | production-board-v2/apps/web/src/components/captura/RevisionOrdenPanel.jsx:17; production-board-v2/apps/web/src/components/captura/RevisionOrdenPanel.jsx:25 **Decidida 2026-11-28: CX-03, manda la respuesta (docs/DECISIONES-DISCREPANCIAS-SPEC.md); se construye en la rama fix/contradicciones-cx.** |
| D10-CAP-03 | Laboratorio | «Aceptar y pasar a producción» manda siempre la orden completa | CONTRA | production-board-v2/apps/web/src/components/captura/RevisionOrdenPanel.jsx:35 (casilla por trabajo «Trabajos que pasan a producción» y texto «Los trabajos sin marcar quedan aceptados y se pasan a producción después, por trabajos»); production-board-v2/apps/api/src/dominio/captura-incorporacion.js:48 (work_ids obligatorio y parcial); docs/specs/SPEC-CAPTURA-ORDEN.md:51 (CAP-03: manda siempre la orden completa) **Decidida 2026-11-28: CX-03, manda la respuesta (docs/DECISIONES-DISCREPANCIAS-SPEC.md); se construye en la rama fix/contradicciones-cx.** |
| CAP-03 | David | «Aceptar y pasar a producción» manda siempre la orden completa, sin casillas por trabajo (A, confirmada 2026-11-10). | CONTRA | Regla: docs/specs/SPEC-CAPTURA-ORDEN.md:51,962-963. Contra: production-board-v2/apps/web/src/components/captura/RevisionOrdenPanel.jsx:25,35 (casilla por trabajo); production-board-v2/apps/api/src/modulos/captura-revision.js:25; production-board-v2/apps/api/src/dominio/captura-incorporacion.js:48 (exige `work_ids`); la SPEC conserva «Por trabajos» en :456,:965,:968,:2076,:2089 **Decidida 2026-11-28: CX-03, manda la respuesta (docs/DECISIONES-DISCREPANCIAS-SPEC.md); se construye en la rama fix/contradicciones-cx.** |
| DEC-CAP-86 | David | Retirar el precio manual y el total libre en la captura nueva (R-106); David decidió el cruce el 2026-10-07 (AUD-41). | CONTRA | docs/specs/SPEC-CAPTURA-ORDEN.md:132; docs/specs/SPEC-CAPTURA-ORDEN.md:457; production-board-v2/apps/api/src/modulos/tablero-ordenes.js:50-58 |
| CIERRE-19.b | David | Los descuentos aparecen en «Historia» solo para el laboratorio y quien ve importes. | CONTRA | production-board-v2/apps/api/src/dominio/captura-historia.js:10,14,16,40; docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:70 |
| D-CAP-53.b | David | DESCUENTO_DOBLE (resuelta 2026-10-21). | CONTRA | production-board-v2/shared/captura-textos-cotizacion.mjs:31-32; docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:70; docs/specs/CONCILIACION-CAPTURA-ORDEN.md:135 |

#### No implementadas ni anotadas (anotar en la SPEC y construir con autorización) (21)

| ID | Origen | Qué contestó | Estado | Evidencia o hueco |
|---|---|---|---|---|
| PPT-g2 | Laboratorio | Si es repetición cuenta como prueba nueva, si es modificación no | NOIMPL | grep de «repetici»/«modificaci» en captura-pruebas.js sin coincidencias; el tope cuenta todas las pruebas no canceladas: production-board-v2/apps/api/src/dominio/captura-pruebas.js:51 |
| PPT-g3.a | Laboratorio | La prueba de resina la pide sobre todo el dentista | NOIMPL | solo MEC (la prueba de resina se cobra como extra por código: production-board-v2/apps/api/migrations/216_captura_pruebas_por_material.sql:4) |
| PPT-g3.b | Laboratorio | Trabajos verificados y analizados por el puesto verificador que necesiten pruebas de resina pueden entrar sin costo | NOIMPL | docs/specs/PLAN-CAPTURA-SIMPLIFICADA.md:103 (dispensa «sin programar») |
| PPT-i3 | Laboratorio | Barra metálica de primera fase con aditamentos de semiprecisión más removible de segunda fase | NOIMPL | grep de «semiprecisi» sin coincidencias en production-board-v2/apps/api/src/ ni semillas; la ruta de barras versionada es sintética: production-board-v2/apps/api/src/semillas/015_catalogo_flujo.js:32-35 |
| PPT-i4 | Laboratorio | El aditamento se cobra en estado de cuenta solo en casos especiales autorizados por el puesto verificador, si no, no | NOIMPL | docs/specs/PLAN-CAPTURA-SIMPLIFICADA.md:103 («cobro de aditamento comprado») |
| PPT-f4 | Laboratorio | El laboratorio no hace carillas metal-porcelana | NOIMPL | PREGUNTAS/decisiones: docs/DECISIONES-RESPUESTAS-LABORATORIO-20261030.md:136,140 (el script local omite carillas MP/resta) |
| PPT-f6 | Laboratorio | Prueba de resina opcional de $100 (MXP) | NOIMPL | docs/specs/PLAN-CAPTURA-SIMPLIFICADA.md:102 («El MXP se quitó») |
| PPT-r6 | Laboratorio | Carillas oclusales no, solo incrustaciones | NOIMPL | docs/DECISIONES-RESPUESTAS-LABORATORIO-20261030.md:136,140 (el script local omite carillas oclusales) |
| PPT-r7 | Laboratorio | Guarda acetato (rígida/blanda) y guarda termomolde: sin pruebas | NOIMPL | las guardas se dieron de baja: production-board-v2/apps/api/migrations/218_captura_sin_ortodoncia_guardas_servicios.sql:1-9; docs/DECISIONES-RESPUESTAS-LABORATORIO-20261030.md:136,140; docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:364-376 (PRO-33) |
| PPT-r8 | Laboratorio | Estampados individuales: «no lo manejamos» | NOIMPL | docs/DECISIONES-RESPUESTAS-LABORATORIO-20261030.md:136,140; sin concepto «estampado» en production-board-v2/apps/api/src ni migraciones |
| PPT-o1 | Laboratorio | Precio propio del provisional PMMA por unidad (comentario: $600) | NOIMPL | docs/DECISIONES-RESPUESTAS-LABORATORIO-20261030.md:163 (lista de precios con PMMA P/U $600) |
| PPT-o2 | Laboratorio | Ruta corta (recepción, diseño, impresión, entrega) para MXP, encerado, diseño diagnóstico y modelos impresos | NOIMPL | las rutas versionadas son sintéticas: production-board-v2/apps/api/src/semillas/015_catalogo_flujo.js:17-38 |
| PPT-o3 | Laboratorio | Placas, flexibles, guardas y estampados siguen la ruta de Removible sin el paso de impresión de metal | NOIMPL | production-board-v2/apps/api/src/semillas/015_catalogo_flujo.js:17-38 (sin esa variante); guardas dadas de baja: production-board-v2/apps/api/migrations/218_captura_sin_ortodoncia_guardas_servicios.sql:1-9; estampados no se manejan (PPT-r8) |
| §1 CAP-09 | Laboratorio | A: agente de dictado con IA después del arranque. | NOIMPL | production-board-v2/docs/ERP-ARQUITECTURA.md:23 |
| C8.b | Laboratorio | El 30% se calcula sobre el importe guardado en la orden por esos trabajos | NOIMPL | docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:335 |
| C9 | Laboratorio | Una semana de vacaciones pagadas | NOIMPL | docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:336 |
| CAP-09 | David | Agente de dictado con IA después del arranque (A). | NOIMPL | docs/PREGUNTAS-LABORATORIO.md:114 («por construir»); sin mención de «dictado» en la SPEC ni en production-board-v2/apps/api/src ni en apps/web |
| DEC-CAP-81 | David | No existe folio externo: la captura no lo pide ni lo guarda; el único folio lo da el sistema. | NOIMPL | production-board-v2/apps/api/src/orders.js:68-69; production-board-v2/apps/api/src/contracts.js:44; production-board-v2/apps/api/src/modulos/correccion-ordenes.js:56 |
| C7 | Registro | 30 % de descuento al trabajador que generó el retrabajo: pendiente de confirmar con contador o abogado | NOIMPL | docs/PREGUNTAS-LABORATORIO.md:89; docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:72; docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:334; production-board-v2/docs/ERP-DECISIONES-PENDIENTES.md:5145; production-board-v2/apps/api/src/ajustes/destajo.js:28 |
| C8 | Registro | Retrabajo sin culpa del laboratorio: descuento del 30 % del trabajo; quién decide, abierto | NOIMPL | docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:335 |
| C9 | Registro | Una semana al año de vacaciones pagadas: choque con la Ley Federal del Trabajo | NOIMPL | docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:336 |

#### No implementadas, anotadas en SPEC (construir con autorización) (1)

| ID | Origen | Qué contestó | Estado | Evidencia o hueco |
|---|---|---|---|---|
| CAP-01 | David | B (2026-11-10): la fecha compromiso se recorre los días que el trabajo estuvo en prueba; cambiar SPEC y código. | SPEC+NOIMPL | SPEC: docs/specs/SPEC-CAPTURA-ORDEN.md:47-48 («Por construir en el código»), :5852. Código: sin lógica de prueba en production-board-v2/apps/api/src/dominio/captura-fechas.js (grep «prueba»: 0 coincidencias) |

#### Parciales (completar la parte sin construir) (21)

| ID | Origen | Qué contestó | Estado | Evidencia o hueco |
|---|---|---|---|---|
| PPT-i1 | Laboratorio | Implante: pruebas «pf1 / pf2, pf3» | IMPL+NOIMPL | MEC; production-board-v2/apps/api/src/dominio/captura-pruebas.js:45 |
| PPT-i2 | Laboratorio | Barra de titanio con acrílico | IMPL+NOIMPL | MEC |
| PPT-f1 | Laboratorio | Sin pruebas; prueba de resina opcional de $100 | IMPL+NOIMPL | MEC (`charged_proof_code` extra por cantidad: production-board-v2/apps/api/migrations/216_captura_pruebas_por_material.sql:4-9); PLAN-CAPTURA-SIMPLIFICADA.md:101 (resina $100 de la lista general) |
| PPT-f2 | Laboratorio | Sin pruebas; prueba de resina opcional de $100 | IMPL+NOIMPL | MEC; VAL |
| PPT-f3 | Laboratorio | Pruebas de metal y de color, incluidas en el precio | IMPL+NOIMPL | MEC (pruebas sugeridas sin cobro adicional); VAL |
| PPT-f5 | Laboratorio | Sin pruebas | IMPL+NOIMPL | production-board-v2/apps/api/migrations/216_captura_pruebas_por_material.sql:4-9 (`no_proofs`); production-board-v2/apps/api/src/dominio/captura-pruebas.js:44 |
| PPT-f7 | Laboratorio | Sin pruebas | IMPL+NOIMPL | MEC (`no_proofs`); VAL |
| PPT-f8 | Laboratorio | Una revisión de diseño, incluida | IMPL+NOIMPL | MEC; production-board-v2/apps/api/src/dominio/captura-pruebas.js:45 |
| PPT-f9 | Laboratorio | Sin pruebas (comentario: puede volver para ajustes) | IMPL+NOIMPL | MEC (`no_proofs`); VAL |
| PPT-r1 | Laboratorio | Prueba de metal, rodillos y dientes, incluida | IMPL+NOIMPL | MEC; VAL |
| PPT-r2 | Laboratorio | Prueba de rodillos y dientes, incluida | IMPL+NOIMPL | MEC; VAL |
| PPT-r3 | Laboratorio | La caracterizada cuesta extra | IMPL+NOIMPL | `charged_proof_code`: production-board-v2/apps/api/migrations/216_captura_pruebas_por_material.sql:4,9,71 |
| PPT-r4 | Laboratorio | Prueba de dientes de cera (comentario: la de rodillos también si el dentista la pide) | IMPL+NOIMPL | MEC; VAL |
| PPT-r5 | Laboratorio | Rodillos y dientes, incluida | IMPL+NOIMPL | MEC; VAL |
| PPT-r9 | Laboratorio | Sin pruebas | IMPL+NOIMPL | MEC (`no_proofs`); VAL |
| C8 | Laboratorio | Retrabajo sin culpa del laboratorio: cobra 70 %; lo decide calidad sobre el costo guardado en la orden. | IMPL+NOIMPL | production-board-v2/apps/api/src/ajustes/captura.js:22 |
| C11.7 | Laboratorio | Administración da `payments.manual.record` a cada recepcionista desde Configuración; paso obligatorio del arranque | IMPL+NOIMPL | production-board-v2/apps/web/src/components/configuracion/ManualPaymentGrants.jsx:6; production-board-v2/apps/web/src/components/configuracion/ConfiguracionPage.jsx:380; production-board-v2/apps/api/src/manual-payment-grants.js; production-board-v2/apps/api/src/semillas/010_base_erp.js:41; docs/specs/SPEC-CAPTURA-ORDEN.md:5398 |
| C11.10 | Laboratorio | Los días de crédito se muestran y se confirman al agregar o cambiar de grupo, sin valor de fábrica | IMPL+NOIMPL | production-board-v2/apps/api/migrations/021_clientes.sql:64 |
| DEC-CAP-105 | David | Aprobó la recomendación: Pedir la orden y el trabajo originales si los hizo el laboratorio y están en el sistema; si no, una descripción del aparato. Sin ninguna de las dos co… | IMPL+NOIMPL | production-board-v2/apps/api/migrations/164_captura_servicio_trabajo_existente.sql:3-4,92-93; production-board-v2/apps/api/migrations/106_captura_lineas_odontograma.sql:30,38,114 |
| C3 | Registro | Precio sin IVA con pago en efectivo; más IVA con transferencia | IMPL+NOIMPL | production-board-v2/apps/api/migrations/024_cxc.sql:67 |
| C4 | Registro | Al registrar un pago se anota la forma de pago (efectivo sin IVA, transferencia más IVA); cobro mensual a quien manda 45 mil | IMPL+NOIMPL | production-board-v2/apps/api/migrations/024_cxc.sql:72 |

#### Anotadas en SPEC sin código hallado (confirmar si falta construirlas) (31)

| ID | Origen | Qué contestó | Estado | Evidencia o hueco |
|---|---|---|---|---|
| §1 CAP-06 | Laboratorio | A: agregar el material de la línea a la reserva. | SPEC | docs/specs/SPEC-CAPTURA-ORDEN.md:2575; docs/specs/SPEC-CAPTURA-ORDEN.md:6939 |
| §2 CAP-01 | Laboratorio | B: la fecha compromiso se recorre los días en prueba. | SPEC | docs/specs/SPEC-CAPTURA-ORDEN.md:47-48; docs/PREGUNTAS-LABORATORIO.md:377 |
| §4 CAP-01 | Laboratorio | B: la fecha compromiso se recorre los días en prueba; cambiar SPEC y código. | SPEC | docs/specs/SPEC-CAPTURA-ORDEN.md:47-48; docs/specs/SPEC-CAPTURA-ORDEN.md:405; docs/specs/SPEC-CAPTURA-ORDEN.md:5852; docs/specs/SPEC-CAPTURA-ORDEN.md:10704 |
| C3 | Laboratorio | Efectivo sin IVA; transferencia con IVA sobre el total. | SPEC | docs/specs/SPEC-CAPTURA-ORDEN.md:5332; production-board-v2/apps/api/src/ajustes/base.js:39-42 (sin cálculo de impuestos) |
| C11 | Laboratorio | Grupos de pago «Volumen» y «Pago semanal», sin descuento fijo. | SPEC | docs/specs/SPEC-CAPTURA-ORDEN.md:25-27, :5428-5440 (R-253) |
| C1.d | Laboratorio | Respaldo en SPEC de la lista única (R-96, R-97, R-101, DP3) | SPEC | docs/specs/SPEC-CAPTURA-ORDEN.md:30-34 (aviso inicial) |
| C2.c | Laboratorio | R-251 documenta el 10% | SPEC | docs/specs/SPEC-CAPTURA-ORDEN.md:5374 (R-251); docs/specs/SPEC-CAPTURA-ORDEN.md:18,445 |
| C3.a | Laboratorio | Pago en efectivo sin IVA | SPEC | docs/specs/SPEC-CAPTURA-ORDEN.md:35-36,5332; specs/11-finanzas/spec.md:31,183,227 |
| C3.b | Laboratorio | Pago por transferencia más IVA | SPEC | docs/specs/SPEC-CAPTURA-ORDEN.md:35-36; specs/11-finanzas/spec.md:244,258,275,290,309; specs/11-finanzas/tasks.md:28,36; specs/16-configuracion/spec.md:167,179 |
| C3.c | Laboratorio | El IVA se guarda en la orden al salvarse como pago con transferencia | SPEC | docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:325 (decisión N2); docs/specs/SPEC-CAPTURA-ORDEN.md:5332 |
| C4.b | Laboratorio | Marca «cobro mensual» por cliente, desde Configuración | SPEC | docs/specs/SPEC-CAPTURA-ORDEN.md:18-25,35-39,445-446,5333,5378; docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:323 |
| C11.a | Laboratorio | Grupos de pago (Volumen y Pago semanal): R-253, CA-253 | SPEC | docs/specs/SPEC-CAPTURA-ORDEN.md:5428 (R-253); docs/specs/SPEC-CAPTURA-ORDEN.md:18-25,445-446 |
| CAP-11 | Laboratorio | Asistente de ayuda: se decide cuando exista la ayuda escrita; nada se construye | SPEC | docs/PREGUNTAS-LABORATORIO.md:110 |
| D10-CAP-01 | Laboratorio | La fecha compromiso se recorre los días que el trabajo estuvo en prueba | SPEC | docs/specs/SPEC-CAPTURA-ORDEN.md:47 (CAP-01) |
| C11.0 | Laboratorio | Grupos de pago «Volumen» y «Pago semanal»: texto aprobado el 2026-11-22; nada está construido | SPEC | docs/specs/SPEC-CAPTURA-ORDEN.md:18-25,39,445; docs/specs/SPEC-CAPTURA-ORDEN.md:5428 (R-253); docs/specs/SPEC-CAPTURA-ORDEN.md:10253 (CA-253) |
| C11.2 | Laboratorio | Grupos de pago asignados por Dirección o Administración: «Volumen» (cobro mensual y descuento fijo aunque deba) y «Pago semanal» | SPEC | docs/specs/SPEC-CAPTURA-ORDEN.md:5428 (R-253) |
| C11.3 | Laboratorio | Un cliente en un solo grupo a la vez | SPEC | docs/specs/SPEC-CAPTURA-ORDEN.md:5428; docs/specs/SPEC-CAPTURA-ORDEN.md:10253 (CA-253) |
| C11.4 | Laboratorio | Hoy: «Volumen» las dos clínicas de cobro mensual (C4 e I-2); «Pago semanal» los dos doctores de COB-02 | SPEC | docs/specs/SPEC-CAPTURA-ORDEN.md:39 |
| C11.5 | Laboratorio | Permiso propio para asignar grupos (de fábrica Dirección y Administración), con bitácora y aviso | SPEC | docs/specs/SPEC-CAPTURA-ORDEN.md:5428 |
| C11.6 | Laboratorio | Recepción no ve el cuadro de pronto pago para un cliente de «Volumen» | SPEC | docs/specs/SPEC-CAPTURA-ORDEN.md:5428 |
| C11.8 | Laboratorio | Rige para las órdenes que pasen a producción después del alta o del cambio; los cargos ya nacidos no cambian | SPEC | docs/specs/SPEC-CAPTURA-ORDEN.md:5428; docs/specs/SPEC-CAPTURA-ORDEN.md:10253 |
| C11.9 | Laboratorio | Nombre «Grupo de pago»; no reutilizar «segmento de precio» | SPEC | docs/specs/SPEC-CAPTURA-ORDEN.md:5428; docs/specs/SPEC-CAPTURA-ORDEN.md:25 |
| C11.11 | Laboratorio | Registrar un anticipo de pronto pago para «Volumen» responde 409 | SPEC | docs/specs/SPEC-CAPTURA-ORDEN.md:10253 (CA-253) |
| C11.12 | Laboratorio | El portal muestra el descuento, su etiqueta y el total a quienes ven precios | SPEC | docs/specs/SPEC-CAPTURA-ORDEN.md:10253 (CA-253) |
| C11.13 | Laboratorio | En la SPEC: R-253 nueva y R-251, R-119, R-252, aviso inicial, glosario y CA-253 marcados «por construir» | SPEC | docs/specs/SPEC-CAPTURA-ORDEN.md:5374,5428,10253,445 |
| CAP-06 | David | Agregar el material de la línea en la reserva (A). | SPEC | docs/specs/SPEC-CAPTURA-ORDEN.md:6939-6941 |
| DEC-CAP-107 | David | Aprobó la recomendación: Las dos opciones cumplen lo que decidiste sobre las pruebas. Mientras se decide, no hay espera obligatoria entre pruebas.… | SPEC | docs/specs/SPEC-CAPTURA-ORDEN.md:2709 |
| DEC-CAP-109 | David | Aprobó la recomendación: Rehacer la calculadora: un trabajo por cada unidad de producción, las clases de la especificación, los materiales de implantes dados de alta en implan… | SPEC | docs/specs/SPEC-CAPTURA-ORDEN.md:4711 |
| DEC-CAP-111 | David | Aprobó la recomendación: Confirmar que «ambas arcadas» crea dos trabajos, uno superior y uno inferior, cada uno con su renglón principal. El importe no cambia: son dos aparato… | SPEC | production-board-v2/shared/captura-cobro.mjs:26-27; production-board-v2/apps/api/migrations/106_captura_lineas_odontograma.sql:110-111; docs/specs/SPEC-CAPTURA-ORDEN.md:4338 |
| DEC-CAP-51 | David | Cotizar por segmento del cliente (2026-10-04); sustituida por C1 (2026-11-09): sin segmentos. | SPEC | production-board-v2/apps/api/migrations/231_retiro_segmentos_descuento_dentista.sql:1-4 |
| CIERRE-13 | David | Mientras el ajuste no tenga valor, aviso muy visible de que el laboratorio no lo llenó; no frena la captura. | SPEC | docs/specs/SPEC-CAPTURA-ORDEN.md:4325 |

#### Respuestas del laboratorio sin transcribir al repositorio (pasar a `docs/DECISIONES-RESPUESTAS-LABORATORIO-*.md` por el procedimiento de AGENTS.md) (29)

| ID | Origen | Qué contestó | Estado | Evidencia o hueco |
|---|---|---|---|---|
| PPT-g2 | Laboratorio | Si es repetición cuenta como prueba nueva, si es modificación no | NOIMPL | grep de «repetici»/«modificaci» en captura-pruebas.js sin coincidencias; el tope cuenta todas las pruebas no canceladas: production-board-v2/apps/api/src/dominio/captura-pruebas.js:51 |
| PPT-g3.a | Laboratorio | La prueba de resina la pide sobre todo el dentista | NOIMPL | solo MEC (la prueba de resina se cobra como extra por código: production-board-v2/apps/api/migrations/216_captura_pruebas_por_material.sql:4) |
| PPT-g3.b | Laboratorio | Trabajos verificados y analizados por el puesto verificador que necesiten pruebas de resina pueden entrar sin costo | NOIMPL | docs/specs/PLAN-CAPTURA-SIMPLIFICADA.md:103 (dispensa «sin programar») |
| PPT-i1 | Laboratorio | Implante: pruebas «pf1 / pf2, pf3» | IMPL+NOIMPL | MEC; production-board-v2/apps/api/src/dominio/captura-pruebas.js:45 |
| PPT-i2 | Laboratorio | Barra de titanio con acrílico | IMPL+NOIMPL | MEC |
| PPT-i3 | Laboratorio | Barra metálica de primera fase con aditamentos de semiprecisión más removible de segunda fase | NOIMPL | grep de «semiprecisi» sin coincidencias en production-board-v2/apps/api/src/ ni semillas; la ruta de barras versionada es sintética: production-board-v2/apps/api/src/semillas/015_catalogo_flujo.js:32-35 |
| PPT-i4 | Laboratorio | El aditamento se cobra en estado de cuenta solo en casos especiales autorizados por el puesto verificador, si no, no | NOIMPL | docs/specs/PLAN-CAPTURA-SIMPLIFICADA.md:103 («cobro de aditamento comprado») |
| PPT-f1 | Laboratorio | Sin pruebas; prueba de resina opcional de $100 | IMPL+NOIMPL | MEC (`charged_proof_code` extra por cantidad: production-board-v2/apps/api/migrations/216_captura_pruebas_por_material.sql:4-9); PLAN-CAPTURA-SIMPLIFICADA.md:101 (resina $100 de la lista general) |
| PPT-f2 | Laboratorio | Sin pruebas; prueba de resina opcional de $100 | IMPL+NOIMPL | MEC; VAL |
| PPT-f3 | Laboratorio | Pruebas de metal y de color, incluidas en el precio | IMPL+NOIMPL | MEC (pruebas sugeridas sin cobro adicional); VAL |
| PPT-f4 | Laboratorio | El laboratorio no hace carillas metal-porcelana | NOIMPL | PREGUNTAS/decisiones: docs/DECISIONES-RESPUESTAS-LABORATORIO-20261030.md:136,140 (el script local omite carillas MP/resta) |
| PPT-f5 | Laboratorio | Sin pruebas | IMPL+NOIMPL | production-board-v2/apps/api/migrations/216_captura_pruebas_por_material.sql:4-9 (`no_proofs`); production-board-v2/apps/api/src/dominio/captura-pruebas.js:44 |
| PPT-f6 | Laboratorio | Prueba de resina opcional de $100 (MXP) | NOIMPL | docs/specs/PLAN-CAPTURA-SIMPLIFICADA.md:102 («El MXP se quitó») |
| PPT-f7 | Laboratorio | Sin pruebas | IMPL+NOIMPL | MEC (`no_proofs`); VAL |
| PPT-f8 | Laboratorio | Una revisión de diseño, incluida | IMPL+NOIMPL | MEC; production-board-v2/apps/api/src/dominio/captura-pruebas.js:45 |
| PPT-f9 | Laboratorio | Sin pruebas (comentario: puede volver para ajustes) | IMPL+NOIMPL | MEC (`no_proofs`); VAL |
| PPT-r1 | Laboratorio | Prueba de metal, rodillos y dientes, incluida | IMPL+NOIMPL | MEC; VAL |
| PPT-r2 | Laboratorio | Prueba de rodillos y dientes, incluida | IMPL+NOIMPL | MEC; VAL |
| PPT-r3 | Laboratorio | La caracterizada cuesta extra | IMPL+NOIMPL | `charged_proof_code`: production-board-v2/apps/api/migrations/216_captura_pruebas_por_material.sql:4,9,71 |
| PPT-r4 | Laboratorio | Prueba de dientes de cera (comentario: la de rodillos también si el dentista la pide) | IMPL+NOIMPL | MEC; VAL |
| PPT-r5 | Laboratorio | Rodillos y dientes, incluida | IMPL+NOIMPL | MEC; VAL |
| PPT-r6 | Laboratorio | Carillas oclusales no, solo incrustaciones | NOIMPL | docs/DECISIONES-RESPUESTAS-LABORATORIO-20261030.md:136,140 (el script local omite carillas oclusales) |
| PPT-r7 | Laboratorio | Guarda acetato (rígida/blanda) y guarda termomolde: sin pruebas | NOIMPL | las guardas se dieron de baja: production-board-v2/apps/api/migrations/218_captura_sin_ortodoncia_guardas_servicios.sql:1-9; docs/DECISIONES-RESPUESTAS-LABORATORIO-20261030.md:136,140; docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:364-376 (PRO-33) |
| PPT-r8 | Laboratorio | Estampados individuales: «no lo manejamos» | NOIMPL | docs/DECISIONES-RESPUESTAS-LABORATORIO-20261030.md:136,140; sin concepto «estampado» en production-board-v2/apps/api/src ni migraciones |
| PPT-r9 | Laboratorio | Sin pruebas | IMPL+NOIMPL | MEC (`no_proofs`); VAL |
| PPT-o1 | Laboratorio | Precio propio del provisional PMMA por unidad (comentario: $600) | NOIMPL | docs/DECISIONES-RESPUESTAS-LABORATORIO-20261030.md:163 (lista de precios con PMMA P/U $600) |
| PPT-o2 | Laboratorio | Ruta corta (recepción, diseño, impresión, entrega) para MXP, encerado, diseño diagnóstico y modelos impresos | NOIMPL | las rutas versionadas son sintéticas: production-board-v2/apps/api/src/semillas/015_catalogo_flujo.js:17-38 |
| PPT-o3 | Laboratorio | Placas, flexibles, guardas y estampados siguen la ruta de Removible sin el paso de impresión de metal | NOIMPL | production-board-v2/apps/api/src/semillas/015_catalogo_flujo.js:17-38 (sin esa variante); guardas dadas de baja: production-board-v2/apps/api/migrations/218_captura_sin_ortodoncia_guardas_servicios.sql:1-9; estampados no se manejan (PPT-r8) |
| PPT-com | Laboratorio | Pide validar que los puntos 27 y 28 (o2, o3) no choquen con el resto | ABIERTA | docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:364-376 (PRO-33, flujos de encerado y diseño diagnóstico aún abiertos); docs/PREGUNTAS-LABORATORIO.md:133 (PRO-33) |

#### Abiertas, esperan al laboratorio (no se construyen; 45)

C7; D-CAP-03; D-CAP-06; D-CAP-07; D-CAP-10; D-CAP-13; D-CAP-14; D-CAP-15; D-CAP-16; D-CAP-17; D-CAP-19; D-CAP-20; D-CAP-21; D-CAP-22; D-CAP-23; D-CAP-33; D-CAP-35; D-CAP-36; D-CAP-37; D-CAP-42; D-CAP-43; D-CAP-45; D-CAP-50; D-CAP-51; D-CAP-54; D-CAP-55; D-CAP-56; D-CAP-58; D-CAP-59; D-CAP-61.b; D-CAP-65; D-CAP-78; D-CAP-82; D-CAP-83; D-CAP-84; D-CAP-89; D-CAP-90; D-CAP-91; D-CAP-92; D-CAP-93; D-CAP-94; D-CAP-96; D-CAP-98; PPT-com; §1 CAP-11

## Producción y Barras

#### Contradichas por el código (presentar a David con las tres salidas) (4)

| ID | Origen | Qué contestó | Estado | Evidencia o hueco |
|---|---|---|---|---|
| §7 PRO-08 | Laboratorio | A: plazos de fábrica 5/7/10 días. | CONTRA | Regla: docs/DECISIONES-RESPUESTAS-LABORATORIO-20261030.md:172; specs/14-produccion/tasks.md:20. Código: production-board-v2/apps/api/src/semillas/010_base_erp.js:122 |
| PRO-02 | David | Calidad arranca estricta: bloquear material incompleto, exigir causa, retorno solo con supervisor (B). | CONTRA | Regla: docs/DECISIONES-RESPUESTAS-LABORATORIO-20261030.md:50. Contra: production-board-v2/apps/api/src/semillas/010_base_erp.js:148 (`exigir_causa:false … materiales_incompletos:'advertir'`); production-board-v2/apps/api/src/ajustes/base.js:84 (esquema `advertir|bloquear`) **Decidida 2026-11-28: CX-04, manda la respuesta (docs/DECISIONES-DISCREPANCIAS-SPEC.md); se construye en la rama fix/contradicciones-cx.** |
| PRO-T4 | Registro | Se aplica el turno de 9.5 h (N9) | CONTRA | docs/PREGUNTAS-LABORATORIO.md:169; docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:332; production-board-v2/apps/api/src/ajustes/base.js:60; production-board-v2/apps/api/src/semillas/010_base_erp.js:122 |
| PRO-13 | Registro | Mismo asunto que CAP-03: ¿todos los trabajos pasan juntos o uno por uno? | CONTRA | production-board-v2/apps/web/src/components/captura/RevisionOrdenPanel.jsx:25; production-board-v2/apps/web/src/components/captura/RevisionOrdenPanel.jsx:35; production-board-v2/apps/api/src/modulos/captura-incorporacion.js:7; docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:106 **Decidida 2026-11-28: CX-03, manda la respuesta (docs/DECISIONES-DISCREPANCIAS-SPEC.md); se construye en la rama fix/contradicciones-cx.** |

#### No implementadas ni anotadas (anotar en la SPEC y construir con autorización) (32)

| ID | Origen | Qué contestó | Estado | Evidencia o hueco |
|---|---|---|---|---|
| BAR-01 | Laboratorio | La barra removible sí lleva prueba de rodillo, como dice la lista de precios. | NOIMPL | Sin ruta real de Barras en dev: la única es la de ejemplo `production-board-v2/apps/api/src/semillas/015_catalogo_flujo.js:32-36` (R-IMP-001), sin prueba de rodillo. Dev solo crea la línea (PR #253) (`origin/dev:production-board-v2/apps/api/src/lineas-fabrica.js:9-14`) y las rutas esperan SUP-23 (`origin/dev:production-board-v2/docs/ERP-PENDIENTES.md:7154-7156`) |
| BAR-02.a | Laboratorio | En los nombres de la lista, «metálico» es titanio (refuerzo metálico = zirconia + titanio; metálica con acrílico = titanio + acrílico; con semiprecisión = titanio + cromo + acrílico). | NOIMPL | Ningún concepto de Barras en semillas ni migraciones de dev (la única mención es la categoría, `production-board-v2/apps/api/migrations/226_captura_tipo_barras.sql:6`). La rama declara el catálogo real «fuera de Git» y el script en ensayo: `origin/dev:production-board-v2/docs/ERP-PENDIENTES.md:7138-7145` |
| BAR-03 | Laboratorio | PF1 es P1 y PF2/PF3 es P2-P3, y lo elige el dentista al capturar la orden. | NOIMPL | `docs/specs/SPEC-CAPTURA-ORDEN.md:65-73` dice que BAR-01..12 esperan respuesta (no recoge esta); la rama la lista como construida en el catálogo real fuera de Git, en ensayo: `origin/dev:production-board-v2/docs/ERP-PENDIENTES.md:7146` |
| BAR-04.a | Laboratorio | El provisional va dentro de la barra y cambia el precio (opción con precio); el de PMMA es de larga duración y el impreso de corta. | NOIMPL | Ningún concepto ni opción de provisional de Barras en dev; la rama lo describe fuera de Git, en ensayo: `origin/dev:production-board-v2/docs/ERP-PENDIENTES.md:7147-7148`; sin paso propio en rutas: `origin/dev:production-board-v2/docs/ERP-PENDIENTES.md:7166` |
| BAR-04.b | Laboratorio | El «nylon» de la lista de precios es resina impresa, no nylon. | NOIMPL | Sin concepto de Barras con «Nylon» en dev (nada que renombrar). La rama lo fija solo en el catálogo real fuera de Git: `origin/dev:production-board-v2/docs/ERP-PENDIENTES.md:7147-7148` |
| BAR-06.a | Laboratorio | En la removible, primero se hace la barra primaria y después, tras escanear, la secundaria; cada vuelta nombra su pieza en la ruta. | NOIMPL | Sin rutas de Barras (ver BAR-01): `production-board-v2/apps/api/src/semillas/015_catalogo_flujo.js:32-36` es solo ejemplo; `origin/dev:production-board-v2/docs/ERP-PENDIENTES.md:7154-7156` (rutas esperan SUP-23) |
| BAR-06.b | Laboratorio | La barra primaria es de titanio y la estructura secundaria de cromo (lo dice la letra A; el comentario no nombra materiales). | NOIMPL | Ninguna ruta ni concepto con ese orden de materiales en dev; ver `origin/dev:production-board-v2/docs/ERP-PENDIENTES.md:7154-7156` |
| BAR-07.a | Laboratorio | Si el acabado final incluye acrílico, siempre hay prueba de dientes. | NOIMPL | Solo ruta de ejemplo con «Prueba de dientes» en removible, `production-board-v2/apps/api/src/semillas/015_catalogo_flujo.js:30` (dato de ejemplo, no regla); la rama liga la regla a rutas pendientes: `origin/dev:production-board-v2/docs/ERP-PENDIENTES.md:7168-7169` |
| BAR-07.b | Laboratorio | Si el acabado final incluye zirconia, siempre hay prueba de resina. | NOIMPL | Ninguna regla ni paso «prueba de resina» en dev; la rama la liga a rutas: `origin/dev:production-board-v2/docs/ERP-PENDIENTES.md:7168-7169` |
| BAR-08 | Laboratorio | El fresado de titanio lo hace el laboratorio (sin maquila externa). | NOIMPL | Solo la ruta de ejemplo con «Fresado de titanio» en estación interna: `production-board-v2/apps/api/src/semillas/015_catalogo_flujo.js:35` (dato de ejemplo, no ruta real) |
| BAR-09.a | Laboratorio | Es barra cuando ya no quedan piezas naturales que determinen la relación oclusal. | NOIMPL | El tipo lo elige quien captura: `production-board-v2/apps/web/src/components/captura/capturaSimple.mjs:15-16`; `docs/specs/SPEC-CAPTURA-ORDEN.md:65-73` nombra «Barras (All on X)» sin la definición; ninguna validación la aplica |
| BAR-09.b | Laboratorio | Con 4 implantes puede ser puente en lugar de barra. | NOIMPL | Hoy lo decide quien elige Implante o Barras: `origin/dev:production-board-v2/docs/ERP-PENDIENTES.md:7167`; en dev, `production-board-v2/apps/web/src/components/captura/capturaSimple.mjs:15-16` |
| BAR-10 | Laboratorio | Plazo de barra: 2 días hábiles a la primera prueba, 2 a la segunda y 3 a la finalización (7), sin contar los días en prueba. | NOIMPL | production-board-v2/apps/api/src/ajustes/captura.js:24; production-board-v2/apps/web/src/components/configuracion/capturaSecciones.js:17; production-board-v2/apps/api/src/semillas/010_base_erp.js:122; production-board-v2/apps/api/migrations/226_captura_tipo_barras.sql:6; origin/dev:production-board-v2/docs/ERP-PENDIENTES.md:7159-7160 |
| BAR-12 | Laboratorio | En el terminado de zirconia, Cerámica hace maquillaje y glaseado, y ahí se hace la encía. | NOIMPL | Sin ruta de Barras ni paso de Cerámica: dev solo crea la línea (PR #253) (`origin/dev:production-board-v2/apps/api/src/lineas-fabrica.js:9-14`) y las rutas esperan SUP-23 (`origin/dev:production-board-v2/docs/ERP-PENDIENTES.md:7154-7156`) |
| BAR-02 | Laboratorio | «Metálico» es titanio y van en ese orden; «por default» tal cual | NOIMPL | docs/PREGUNTAS-LABORATORIO.md:362 (por construir); docs/specs/SPEC-CAPTURA-ORDEN.md:71 (nombres como duda) |
| BAR-04 | Laboratorio | El provisional va dentro de la barra y cambia el precio | NOIMPL | docs/PREGUNTAS-LABORATORIO.md:364; docs/specs/SPEC-CAPTURA-ORDEN.md:71 |
| BAR-06 | Laboratorio | La primera vuelta del terminado es la barra primaria (titanio) y la segunda la secundaria (cromo) | NOIMPL | docs/PREGUNTAS-LABORATORIO.md:365 |
| §1 PRO-02.b | Laboratorio | B: cargar al instalar los valores estrictos de Calidad. | NOIMPL | production-board-v2/apps/api/src/semillas/010_base_erp.js:148 **Decidida 2026-11-28: CX-04, manda la respuesta (docs/DECISIONES-DISCREPANCIAS-SPEC.md); se construye en la rama fix/contradicciones-cx.** |
| §6 PRO-01.g1 | Laboratorio | C: lista de precios, grupo 1 Barras (6 conceptos). | NOIMPL | docs/DECISIONES-RESPUESTAS-LABORATORIO-20261030.md:148-154 |
| §6 PRO-01.g2 | Laboratorio | C: grupo 2 Zirconio (4 conceptos). | NOIMPL | docs/DECISIONES-RESPUESTAS-LABORATORIO-20261030.md:155 |
| §6 PRO-01.g3 | Laboratorio | C: grupo 3 Disilicato (3 conceptos). | NOIMPL | docs/DECISIONES-RESPUESTAS-LABORATORIO-20261030.md:156 |
| §6 PRO-01.g4 | Laboratorio | C: grupo 4 Metal Porcelana (3 conceptos). | NOIMPL | docs/DECISIONES-RESPUESTAS-LABORATORIO-20261030.md:157 |
| §6 PRO-01.g5 | Laboratorio | C: grupo 5 Removibles (5 conceptos). | NOIMPL | docs/DECISIONES-RESPUESTAS-LABORATORIO-20261030.md:158 |
| §6 PRO-01.g6 | Laboratorio | C: grupo 6 Placas (6 conceptos). | NOIMPL | docs/DECISIONES-RESPUESTAS-LABORATORIO-20261030.md:159 |
| §6 PRO-01.g7 | Laboratorio | C: grupo 7 Flexible (2 conceptos). | NOIMPL | docs/DECISIONES-RESPUESTAS-LABORATORIO-20261030.md:160 |
| §6 PRO-01.g8 | Laboratorio | C: grupo 8 Otros (incluye «MXP» y «Guarda acetato»). | NOIMPL | docs/DECISIONES-RESPUESTAS-LABORATORIO-20261030.md:161 |
| §6 PRO-01.g9 | Laboratorio | C: grupo 9 Impresiones 3D (5 conceptos). | NOIMPL | docs/DECISIONES-RESPUESTAS-LABORATORIO-20261030.md:162 |
| §6 PRO-01.g10 | Laboratorio | C: grupo 10 Provisionales (3 conceptos). | NOIMPL | docs/DECISIONES-RESPUESTAS-LABORATORIO-20261030.md:163 |
| §6 PRO-03 | Laboratorio | A: un puesto por área. | NOIMPL | specs/14-produccion/tasks.md:23 |
| §6 PRO-28.b | Laboratorio | A: faltan «pendiente de enrutamiento» y sustituir Calidad y Entrega (D-RUT-08). | NOIMPL | production-board-v2/apps/api/src/orders.js:76 |
| PRO-21 | Registro | Decidida (10-30 §6) | NOIMPL | docs/PREGUNTAS-LABORATORIO.md:165 |
| BAR-05 | Registro | Barra metálica con acrílico: la pregunta BAR-02 ya pide cómo casa cada nombre con el flujo (David, 2026-11-19). | NOIMPL | docs/PREGUNTAS-LABORATORIO.md:360; docs/PREGUNTAS-LABORATORIO.md:362; docs/DECISIONES-RESPUESTAS-LABORATORIO-20261123.md:25 |

#### No implementadas, anotadas en SPEC (construir con autorización) (5)

| ID | Origen | Qué contestó | Estado | Evidencia o hueco |
|---|---|---|---|---|
| BAR-11.b | Laboratorio | BAR-11 (2026-11-27, mensaje del laboratorio): datos de la orden de una barra; prevalece sobre la del 2026-11-23 en lo que cambia | NOIMPL+SPEC | origin/dev:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127.md:17 (contrastado con repo/BARRAS-20261127.md y ramas/feat_barras-conceptos.diff, hoy fusionada en dev por el PR #253); los datos por construir van en BAR-11.e a 11.j |
| BAR-11.e (11-27) | Laboratorio | El pilar es obligatorio en toda barra. | NOIMPL+SPEC | NOIMPL: no hay forma de hacer obligatorios altura y diámetro, `origin/dev:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127.md:54`. SPEC (brownfield, por construir): `specs/14-produccion/spec.md:225` (D-8); `specs/14-produccion/tasks.md:28` |
| BAR-11.g (11-27) | Laboratorio | Código de referencia del pilar, opcional («de ser posible»). | NOIMPL+SPEC | NOIMPL: sin campo; `production-board-v2/shared/captura-formato-implante.mjs:13-25` (campos del formato) no lo trae; `origin/dev:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127.md:55`. SPEC (brownfield): `specs/14-produccion/spec.md:225` (D-8) |
| BAR-11.i (11-27) | Laboratorio | Botón que, al oprimirlo, se convierte en un cuadro de texto libre para las dudas del dentista. | NOIMPL+SPEC | NOIMPL: sin nada de «dudas» en `production-board-v2/apps/web/src` ni `production-board-v2/shared` (grep vacío); `origin/dev:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127.md:55`. SPEC (brownfield): `specs/14-produccion/spec.md:225` (D-8) |
| BAR-11.j (11-27) | Laboratorio | Validación de estos datos al enviar la orden de barra. | NOIMPL+SPEC | NOIMPL: CA-041 solo cubre marca y conexión con política obligatoria, `production-board-v2/shared/captura-odontograma.mjs:117`; `origin/dev:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127.md:52-54`; PRO-20 abierta: `docs/PREGUNTAS-LABORATORIO.md:135`. SPEC (brownfield): `specs/14-produccion/spec.md:225` (D-8) |

#### Parciales (completar la parte sin construir) (5)

| ID | Origen | Qué contestó | Estado | Evidencia o hueco |
|---|---|---|---|---|
| BAR-11.c (11-23 y 11-27) | Laboratorio | Marca del implante y tipo de conexión. | IMPL+NOIMPL | IMPL el mecanismo: bloqueo según la política «obligatorio» del concepto, `production-board-v2/shared/captura-odontograma.mjs:117`; campos de marca y conexión, `production-board-v2/shared/captura-odontograma.mjs:32`. NOIMPL: la política «obligatorio» en los conceptos de Barras, hoy «aviso», `origin/dev:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127.md:52-53` |
| BAR-11.f (11-27) | Laboratorio | Del pilar se piden altura y diámetro. | IMPL+NOIMPL | IMPL los campos opcionales: `production-board-v2/shared/captura-formato-implante.mjs:15-16`; prueba `production-board-v2/tests/captura-s3-formato-implante.e2e.mjs:65`. NOIMPL la obligatoriedad al enviar la orden: `origin/dev:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127.md:40-41,54` |
| BAR-11.h (11-27) | Laboratorio | Color de lo que se va a realizar. | IMPL+NOIMPL | IMPL campo opcional «Guía de color»: `production-board-v2/shared/captura-formato-implante.mjs:13`. NOIMPL la obligatoriedad: `origin/dev:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127.md:54` |
| BAR-11.a | Laboratorio | Datos obligatorios de barra (2026-11-23): paciente, tipo de barra, conexión y marca de implantes, medidas del multiunit o mini pilar | IMPL+NOIMPL | production-board-v2/apps/api/src/dominio/captura-ordenes-contrato.js:31; production-board-v2/apps/api/src/semillas/010_base_erp.js:75 |
| §1 PRO-02.c | Laboratorio | B: el retorno (retrabajo) solo con supervisor. | IMPL+NOIMPL | production-board-v2/apps/api/src/semillas/010_base_erp.js:122 **Decidida 2026-11-28: CX-04, manda la respuesta (docs/DECISIONES-DISCREPANCIAS-SPEC.md); se construye en la rama fix/contradicciones-cx.** |

#### Anotadas en SPEC sin código hallado (confirmar si falta construirlas) (9)

| ID | Origen | Qué contestó | Estado | Evidencia o hueco |
|---|---|---|---|---|
| §6 PRO-53 | Laboratorio | B: las entradas a Dados son parte del mismo trabajo. | SPEC | docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:199 |
| PRO-35 | Registro | No se pregunta: roles de Configuración (David, 2026-11-19) | SPEC | docs/PREGUNTAS-LABORATORIO.md:155 |
| PRO-38 | Registro | No se pregunta: tablets, gafetes y wifi son compra del piloto | SPEC | docs/PREGUNTAS-LABORATORIO.md:156 |
| PRO-45 | Registro | No se pregunta: el tablero ya existe | SPEC | docs/PREGUNTAS-LABORATORIO.md:157 |
| PRO-37 | Registro | Decidida: no hay copias idénticas | SPEC | docs/PREGUNTAS-LABORATORIO.md:165; docs/DECISIONES-RESPUESTAS-LABORATORIO-20261030.md:141; production-board-v2/apps/api/migrations/199_captura_copia_origen.sql:1 |
| PRO-53 | Registro | Decidida: Dados es una sola estación | SPEC | docs/PREGUNTAS-LABORATORIO.md:165; docs/DECISIONES-RESPUESTAS-LABORATORIO-20261030.md:142 |
| PRO-52 | Registro | Informativo: corridas de modelos siguen en papel | SPEC | docs/PREGUNTAS-LABORATORIO.md:180 |
| ESC-G1 | Registro | El escáner se prueba al final, piloto aparte del de Diseño (HR-5) (David, 2026-11-10). | SPEC | docs/PREGUNTAS-LABORATORIO.md:312; docs/DECISIONES-RESPUESTAS-LABORATORIO-20261030.md:173; docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:114; docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:352; docs/DECISIONES-HOJA-RUTA-20261021.md:37; docs/DECISIONES-HOJA-RUTA-20261021.md:45; specs/17-avisos-archivos/spec.md:193 |
| Escáner: piloto | Registro | Piloto en Diseño (G1 a G3) frente a HR-5: B (2026-11-10), el escáner se prueba al final como piloto aparte. | SPEC | docs/PREGUNTAS-LABORATORIO.md:387; docs/DECISIONES-RESPUESTAS-LABORATORIO-20261030.md:173; docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:114 |

#### En rama sin fusionar (transcribir o fusionar con el procedimiento de AGENTS.md) (2)

| ID | Origen | Qué contestó | Estado | Evidencia o hueco |
|---|---|---|---|---|
| TIE-01 | Laboratorio | Dio los tiempos por paso del flujo, incluidas esperas de sinterizado y enfriamiento. | RAMA+SPEC+IMPL | origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:88; origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:144-179; specs/09-equipos/spec.md:194; specs/14-produccion/spec.md:227; specs/14-produccion/spec.md:248; production-board-v2/apps/api/src/modulos/tiempos.js:45 (lectura); production-board-v2/apps/api/src/modulos/tiempos.js:80 (escritura); docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:219 |
| PRO-09 | Laboratorio | Dio la capacidad por persona y por día en cada lugar de trabajo, con rangos y capacidades por material. | RAMA+SPEC+IMPL | origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:89; origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:181-211; specs/14-produccion/spec.md:228; specs/14-produccion/spec.md:236; specs/14-produccion/spec.md:249; production-board-v2/apps/api/src/ajustes/base.js:62-65 |

#### Respuestas del laboratorio sin transcribir al repositorio (pasar a `docs/DECISIONES-RESPUESTAS-LABORATORIO-*.md` por el procedimiento de AGENTS.md) (1)

| ID | Origen | Qué contestó | Estado | Evidencia o hueco |
|---|---|---|---|---|
| PRO-09b | Laboratorio | La tercera lista de PRO-09 no tiene título; la SPEC la lee «probablemente personas por área». | ABIERTA+SPEC | origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:181-211; specs/14-produccion/spec.md:228 |

#### Abiertas, esperan al laboratorio (no se construyen; 47)

BAR-07; BAR-07.c; BAR-09; BAR-13; BAR-15; BAR-16; BAR-17; Barras como línea propia; ESC-A1; PRO-02; PRO-08; PRO-09; PRO-09b; PRO-15; PRO-17; PRO-19; PRO-20; PRO-26; PRO-29; PRO-33; PRO-33.a; PRO-33.b; PRO-33.c; PRO-33.d; PRO-33.e; PRO-34; PRO-40; PRO-46; PRO-47; PRO-56; PRO-60; PRO-61; PRO-62; PRO-65; PRO-T7; TIE-01; TIE-02; TIE-03; TIE-04; TIE-05; TIE-06; TIE-07; TIE-08; TIE-10

## Inventarios

#### Contradichas por el código (presentar a David con las tres salidas) (7)

| ID | Origen | Qué contestó | Estado | Evidencia o hueco |
|---|---|---|---|---|
| INV-12.a | Laboratorio | El material no caduca: no quieren aviso de caducidad. | CONTRA | production-board-v2/apps/api/src/modulos/inventarios/lecturas.js:262-264; production-board-v2/apps/api/src/modulos/inventarios/lecturas.js:321; production-board-v2/apps/api/src/ajustes/inventarios.js:21-23; production-board-v2/apps/api/src/semillas/055_inventarios.js:812; production-board-v2/apps/web/src/components/inventarios/PorCaducar.jsx:87; production-board-v2/apps/web/src/components/inventarios/Resumen.jsx:112; docs/DECISIONES-RESPUESTAS-LABORATORIO-20261123.md:41 **Decidida 2026-11-28: CX-01, manda la respuesta (docs/DECISIONES-DISCREPANCIAS-SPEC.md); se construye en la rama fix/contradicciones-cx.** |
| INV-12.d | Laboratorio | Aviso de orden aprobada sin avance después de 1 día hábil. | CONTRA | production-board-v2/apps/api/src/dominio/reservas.js:130; production-board-v2/apps/api/src/ajustes/inventarios.js:58; production-board-v2/apps/api/src/semillas/055_inventarios.js:816; docs/DECISIONES-DISCREPANCIAS-SPEC.md:32; docs/DECISIONES-RESPUESTAS-LABORATORIO-20261123.md:41; specs/15-inventarios/spec.md:275; specs/13-ordenes/tasks.md:26 |
| §3 D6 | Laboratorio | B: técnico consume libre; Coordinación devuelve pero no traspasa; traspaso solo Almacén. | CONTRA | Regla: specs/15-inventarios/tasks.md:28; specs/15-inventarios/spec.md:277. Código: production-board-v2/apps/api/src/modulos/inventarios/operaciones.js:26; production-board-v2/apps/api/src/modulos/inventarios/operaciones.js:184-187; production-board-v2/apps/api/src/roles-propuestos.js:12-14 **Decidida 2026-11-28: CX-02, manda la respuesta (docs/DECISIONES-DISCREPANCIAS-SPEC.md); se construye en la rama fix/contradicciones-cx.** |
| N6 | Laboratorio | Mantenimiento de equipos solo con distribuidor o fabricante; ningún otro servicio externo | CONTRA | Regla: docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:329 y docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:253 («Qué lo contradice: el mantenimiento externo de equipos»). Código: production-board-v2/apps/api/src/modulos/equipos.js:36-40 (`servicio_externo` como concepto de gasto de mantenimiento); production-board-v2/apps/api/src/semillas/060_equipos.js:41,43 **Decidida 2026-11-28: CX-06, manda la respuesta (docs/DECISIONES-DISCREPANCIAS-SPEC.md); se construye en la rama fix/contradicciones-cx.** |
| N9 | Laboratorio | Dos turnos de 9.5 horas con 1 hora de comida: 8.5 horas efectivas, turno por técnico | CONTRA | Regla: docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:332. Código: production-board-v2/apps/api/src/ajustes/base.js:56-65 (`produccion.capacidad`, turno por estación); production-board-v2/apps/api/src/semillas/010_base_erp.js:120-131 (`jornada_horas: 8`) |
| D6 | David | Técnico consume libre; Coordinación devuelve pero no traspasa; traspaso solo Almacén (B). | CONTRA | Regla: docs/DECISIONES-RESPUESTAS-LABORATORIO-20261030.md:81. Contra: production-board-v2/apps/api/src/modulos/inventarios/operaciones.js:26 (`SALIDA=['inventario.ajustar','inventario.surtir']`), :185 (`transferirMaterial` con SALIDA); production-board-v2/apps/api/src/roles-propuestos.js:13 (Coordinación con `inventario.surtir`) **Decidida 2026-11-28: CX-02, manda la respuesta (docs/DECISIONES-DISCREPANCIAS-SPEC.md); se construye en la rama fix/contradicciones-cx.** |
| N9 | Registro | Turno de 9.5 h (8.5 efectivas) | CONTRA | docs/PREGUNTAS-LABORATORIO.md:90; docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:332; production-board-v2/apps/api/src/ajustes/base.js:60; production-board-v2/apps/api/src/semillas/010_base_erp.js:122; production-board-v2/apps/web/src/components/configuracion/Tiempos.jsx:160 |

#### No implementadas ni anotadas (anotar en la SPEC y construir con autorización) (24)

| ID | Origen | Qué contestó | Estado | Evidencia o hueco |
|---|---|---|---|---|
| INV-11.b | Laboratorio | El método que usa el laboratorio queda configurado según su respuesta. | NOIMPL | production-board-v2/apps/api/src/ajustes/inventarios.js:17; production-board-v2/apps/api/src/dominio/inventarios.js:33; production-board-v2/apps/api/src/semillas/055_inventarios.js:810; docs/DECISIONES-RESPUESTAS-LABORATORIO-20261123.md:40 |
| REC-03.a | Laboratorio | Cromo-cobalto para todo lo de metal cerámico y metal porcelana. | NOIMPL | docs/DECISIONES-RESPUESTAS-LABORATORIO-20261123.md:45; production-board-v2/apps/web/src/components/captura/capturaSimple.mjs:189-192; production-board-v2/apps/api/src/dominio/ruta-automatica.js:9-11 |
| REC-07.b | Laboratorio | Los rebases son de acrílico inyectado. | NOIMPL | solo en docs/DECISIONES-RESPUESTAS-LABORATORIO-20261123.md:46 |
| REC-07.c | Laboratorio | El esquelético no se duplica: se escanea el modelo, se diseña y se imprime directo a metal. | NOIMPL | solo en docs/DECISIONES-RESPUESTAS-LABORATORIO-20261123.md:46; production-board-v2/apps/api/src/semillas/015_catalogo_flujo.js:56 (receta de «Esquelético» con SKU-COCR, sin pasos de escaneo ni impresión) |
| REC-13.b | Laboratorio | A veces el laboratorio compra los componentes de implante. | NOIMPL | búsqueda en production-board-v2/apps/api/src, migraciones y SPEC-CAPTURA-ORDEN.md sin regla ni marca para «lo compra el laboratorio»; docs/DECISIONES-RESPUESTAS-LABORATORIO-20261123.md:47 («Por construir») |
| REC-13.c | Laboratorio | La orden anota cuántos implantes lleva el trabajo («Sí»). | NOIMPL | búsqueda de implant_count, cantidad_implantes y variantes en production-board-v2/apps/api/src, migraciones y production-board-v2/apps/web/src sin resultado; docs/DECISIONES-RESPUESTAS-LABORATORIO-20261123.md:47 («hoy la orden no lo pide») |
| SUP-10 | Laboratorio | Sus áreas son 8: Escaneo, Diseño, Anidado/Fresado/impresión, Ajuste, Montaje/terminado, Prostodoncia/removibles, Control de calidad y Logística. | NOIMPL | solo en docs/DECISIONES-RESPUESTAS-LABORATORIO-20261123.md:48 |
| INV-9.3.c | Laboratorio | Alarma por retraso de la orden de compra | NOIMPL | production-board-v2/apps/api/src/avisos-catalogo.js:64 (solo inventario.oc_aprobada); production-board-v2/apps/api/src/modulos/inteligencia.js:389 (campo calculado `vencida` por fecha esperada en el informe de Inteligencia, no es aviso ni alarma) |
| INV-9.3.d | Laboratorio | Precio del proveedor con fecha de inicio | NOIMPL | production-board-v2/apps/api/src/modulos/inventarios/abastecimiento.js:296,345-358 (cotización solo con `valid_until`) |
| N7 | Laboratorio | Compras de mobiliario u operativas entran a una ubicación propia dentro del almacén | NOIMPL | docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:330 (decisión de David) |
| D5 | David | Marca «pieza entera» por artículo; fracción solo con unidad abierta (B). | NOIMPL | production-board-v2 sin código (grep `pieza_entera`/`whole`); spec brownfield specs/15-inventarios/spec.md:218,282; tasks.md:32 |
| D12 | David | Cierre mensual que congela reportes (B). | NOIMPL | solo en docs/DECISIONES-RESPUESTAS-LABORATORIO-20261030.md:83; spec brownfield specs/15-inventarios/spec.md:218,298 |
| D14 | David | Fletes e importación al costo si son relevantes y hay documento (B). | NOIMPL | solo en docs/DECISIONES-RESPUESTAS-LABORATORIO-20261030.md:85; spec brownfield specs/15-inventarios/spec.md:218,311 |
| D21 | David | Diferencias al recibir con efectos: dañado a cuarentena, rechazado sigue pendiente (B). | NOIMPL | solo en docs/DECISIONES-RESPUESTAS-LABORATORIO-20261030.md:88; production-board-v2/apps/api/src/dominio/inventarios.js:44-48 (almacén tipo cuarentena, solo infraestructura) |
| D22 | David | Mínimo calculado = consumo diario × entrega + días de seguridad; Almacén acepta o ajusta (B). | NOIMPL | spec brownfield specs/15-inventarios/spec.md:279 («el código no calcula el mínimo»); production-board-v2/apps/api/src/modulos/inventarios/abastecimiento-sql.js:66-67 (solo `lead_time_days`) |
| D25 | David | Aceptación contradicha: revisión obligatoria, ratificar o revocar con motivo (B). | NOIMPL | production-board-v2/apps/api/src/dominio/diferencias.js:74-78; production-board-v2/apps/api/src/dominio/diferencias.js:85 |
| N7 | Registro | Las compras de mobiliario entran a una ubicación propia dentro del almacén | NOIMPL | docs/PREGUNTAS-LABORATORIO.md:90; docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:330 |
| D5 | Registro | B: marca de pieza entera por artículo | NOIMPL | docs/PREGUNTAS-LABORATORIO.md:216; docs/DECISIONES-RESPUESTAS-LABORATORIO-20261030.md:80; specs/15-inventarios/tasks.md:32 |
| D6 | Registro | B: el técnico consume libre; traspaso solo Almacén; confirmar contra N5 | NOIMPL | production-board-v2/apps/api/src/modulos/inventarios/operaciones.js:26; production-board-v2/apps/api/src/roles-propuestos.js:12 **Decidida 2026-11-28: CX-02, manda la respuesta (docs/DECISIONES-DISCREPANCIAS-SPEC.md); se construye en la rama fix/contradicciones-cx.** |
| D12 | Registro | Cierre mensual | NOIMPL | production-board-v2/apps/api/src/modulos/inventarios/exportaciones.js:48 |
| D14 | Registro | Fletes | NOIMPL | docs/PREGUNTAS-LABORATORIO.md:218; docs/DECISIONES-RESPUESTAS-LABORATORIO-20261030.md:85; specs/15-inventarios/tasks.md:32 |
| D21 | Registro | Decidida (10-30 §3) | NOIMPL | docs/PREGUNTAS-LABORATORIO.md:218; docs/DECISIONES-RESPUESTAS-LABORATORIO-20261030.md:88 |
| D22 | Registro | Decidida (10-30 §3) | NOIMPL | docs/PREGUNTAS-LABORATORIO.md:218; docs/DECISIONES-RESPUESTAS-LABORATORIO-20261030.md:89 |
| D25 | Registro | Decidida (10-30 §3) | NOIMPL | production-board-v2/apps/api/src/dominio/diferencias.js:78 |

#### No implementadas, anotadas en SPEC (construir con autorización) (4)

| ID | Origen | Qué contestó | Estado | Evidencia o hueco |
|---|---|---|---|---|
| INV-9.3.a | Laboratorio | Pedido con confirmación del proveedor, factura previa y adjuntos de WhatsApp (D6, DEC-INV-12) | NOIMPL+SPEC | production-board-v2/apps/api/src/modulos/inventarios/abastecimiento.js:749 (`enviarOrdenCompra`, registro interno sin confirmación); specs/15-inventarios/spec.md:181 (INV-FR-129) |
| INV-9.3.f | Laboratorio | Devoluciones al proveedor y descuento sobre factura (D16, D21, D10) | NOIMPL+SPEC | specs/15-inventarios/spec.md:275-290; production-board-v2/docs/ERP-INVENTARIOS-DECISIONES-ABIERTAS.md:222 |
| INV-08 | Registro | Mínimo y máximo por artículo: ya decidido en D22 (mínimo = consumo diario x tiempo de entrega + días de seguridad; Almacén acepta o ajusta). | SPEC+NOIMPL | production-board-v2/apps/api/migrations/026_inventarios.sql:420-422; production-board-v2/apps/api/src/modulos/inventarios/abastecimiento-sql.js:17-19 |
| INV-09 | Registro | Conteo de arranque y carga inicial. | SPEC+NOIMPL | docs/PREGUNTAS-LABORATORIO.md:407; docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:30; docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:98; docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:230; docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:299; production-board-v2/apps/api/src/modulos/inventarios/carga-inicial.js:64 |

#### Parciales (completar la parte sin construir) (2)

| ID | Origen | Qué contestó | Estado | Evidencia o hueco |
|---|---|---|---|---|
| §3 D21 | Laboratorio | B: diferencias con efectos, cuarentena y pendiente. | IMPL+NOIMPL | production-board-v2/apps/api/migrations/041_cuarentena_evaluacion.sql; production-board-v2/apps/api/src/avisos-catalogo.js:66 |
| N5.b | Laboratorio | Se crean los puestos director, asistente de dirección y jefa de producción como roles | IMPL+NOIMPL | production-board-v2/apps/api/src/roles-propuestos.js:37 (direccion); production-board-v2/apps/api/src/roles-propuestos.js:12 (coordinacion «Coordinación de producción»); sin rol de asistente de dirección en roles-propuestos.js |

#### Anotadas en SPEC sin código hallado (confirmar si falta construirlas) (12)

| ID | Origen | Qué contestó | Estado | Evidencia o hueco |
|---|---|---|---|---|
| §3 D5 | Laboratorio | B: marca «pieza entera» por artículo; fracción solo con unidad abierta. | SPEC | specs/15-inventarios/tasks.md:32 |
| §3 D12 | Laboratorio | B: cierre mensual que congela reportes. | SPEC | specs/15-inventarios/spec.md:218; specs/15-inventarios/tasks.md:32 |
| §3 D14 | Laboratorio | B: sumar fletes e importación al costo si son relevantes y hay documento. | SPEC | specs/15-inventarios/tasks.md:39; specs/15-inventarios/spec.md:218 |
| §3 D22 | Laboratorio | B: mínimo = consumo diario × entrega + seguridad. | SPEC | specs/15-inventarios/spec.md:279 |
| §3 D25 | Laboratorio | B: revisión obligatoria de la aceptación contradicha. | SPEC | specs/15-inventarios/spec.md:163; specs/15-inventarios/spec.md:285; specs/15-inventarios/tasks.md:38; production-board-v2/docs/ERP-INVENTARIOS-DECISIONES-ABIERTAS.md:262-268; production-board-v2/apps/api/src/dominio/diferencias.js:78 |
| N2.c | Laboratorio | El IVA se guarda en la orden al salvarse como pago con transferencia | SPEC | docs/specs/SPEC-CAPTURA-ORDEN.md:35-36,5332 |
| N5 | Registro | El director 2 también da de alta usuarios; roles director, asistente de dirección y jefa de producción | SPEC | docs/PREGUNTAS-LABORATORIO.md:90; docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:328; docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:451; production-board-v2/apps/api/src/instalar.js:71; production-board-v2/apps/api/src/modulos/configuracion.js:36 |
| N6 | Registro | Mantenimiento de equipos solo con distribuidor o fabricante | SPEC | docs/PREGUNTAS-LABORATORIO.md:90; docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:329; production-board-v2/apps/api/migrations/027_equipos.sql:144; specs/09-equipos/spec.md:182 **Decidida 2026-11-28: CX-06, manda la respuesta (docs/DECISIONES-DISCREPANCIAS-SPEC.md); se construye en la rama fix/contradicciones-cx.** |
| SUP-18 | Registro | Materiales especiales: función inexistente, no se construye | SPEC | docs/PREGUNTAS-LABORATORIO.md:214; specs/09-equipos/spec.md:196; production-board-v2/apps/api/migrations/027_equipos.sql:35 |
| REC-15 | Registro | No aplican (migración 218) | SPEC | docs/PREGUNTAS-LABORATORIO.md:221; production-board-v2/apps/api/migrations/218_captura_sin_ortodoncia_guardas_servicios.sql:1 |
| REC-16 | Registro | No aplican (migración 218) | SPEC | docs/PREGUNTAS-LABORATORIO.md:221; production-board-v2/apps/api/migrations/218_captura_sin_ortodoncia_guardas_servicios.sql:1 |
| INV-26 (sedes) | Registro | Sedes: un solo local, no aplica (2026-11-19). | SPEC | docs/PREGUNTAS-LABORATORIO.md:408; docs/PREGUNTAS-LABORATORIO.md:225 |

#### En rama sin fusionar (transcribir o fusionar con el procedimiento de AGENTS.md) (1)

| ID | Origen | Qué contestó | Estado | Evidencia o hueco |
|---|---|---|---|---|
| SUP-03 | Laboratorio | Dio los consumos de material por trabajo. | RAMA+SPEC+IMPL | origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:90; origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:213-234; specs/14-produccion/spec.md:231; specs/15-inventarios/spec.md:290; production-board-v2/apps/api/src/modulos/recetas.js:9; production-board-v2/apps/api/src/modulos/recetas.js:17-18 |

#### Respuestas del laboratorio sin transcribir al repositorio (pasar a `docs/DECISIONES-RESPUESTAS-LABORATORIO-*.md` por el procedimiento de AGENTS.md) (2)

| ID | Origen | Qué contestó | Estado | Evidencia o hueco |
|---|---|---|---|---|
| SUP-03b | Laboratorio | Para el metal de impresión no hay dato de consumo. | ABIERTA+SPEC | origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:213-234; specs/14-produccion/spec.md:231 |
| INV-03 | Laboratorio | Sin respuesta: falta la lista de artículos del almacén. | ABIERTA | origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:104; docs/PREGUNTAS-LABORATORIO.md:57; specs/15-inventarios/spec.md:289; production-board-v2/apps/api/src/modulos/inventarios/carga-inicial.js:36 |

#### Abiertas, esperan al laboratorio (no se construyen; 56)

CAL-05; CAL-06; CAL-12; D12; D14; D22; D5; D6; INV-03; INV-04; INV-06; INV-07; INV-08; INV-10; INV-11.c; INV-12.b; INV-12.c; INV-13; INV-20; INV-21; INV-28.b2; INV-31; INV-40; INV-49; INV-51; INV-52; INV-54; REC-01; REC-02; REC-03; REC-04; REC-05; REC-06; REC-07; REC-08; REC-09; REC-10; REC-11; REC-12; REC-13; REC-14; REC-17; REC-18; REC-20; SUP-03b; SUP-11; SUP-12; SUP-13; SUP-15; SUP-23; SUP-3; SUP-4

## Finanzas y compras

#### Contradichas por el código (presentar a David con las tres salidas) (3)

| ID | Origen | Qué contestó | Estado | Evidencia o hueco |
|---|---|---|---|---|
| COM.externos | Laboratorio | Sin servicios externos ni maquila en compras ni producción; el mantenimiento es con distribuidor o fabricante (N6). | CONTRA | Regla: docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:134 y §12 N6 (:316-340). Código: production-board-v2/apps/api/migrations/027_equipos.sql:144 (concepto servicio_externo); production-board-v2/apps/api/src/modulos/equipos.js:38; production-board-v2/apps/web/src/components/equipos/meta.js:105 ('Servicio externo'); production-board-v2/apps/api/src/semillas/060_equipos.js:41, 43 (ejemplos «Calibración … del proveedor») **Decidida 2026-11-28: CX-06, manda la respuesta (docs/DECISIONES-DISCREPANCIAS-SPEC.md); se construye en la rama fix/contradicciones-cx.** |
| COB-03.b | Laboratorio | Quieren segmentar a los clientes entre odontólogos y laboratorios. | RAMA+SPEC+CONTRA | Respuesta: origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:74; origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:126 (C-5). Código y decisión: production-board-v2/apps/api/migrations/002_order_customers.sql:4 (kind solo independent_dentist o clinic); production-board-v2/apps/api/migrations/231_retiro_segmentos_descuento_dentista.sql:1-4; production-board-v2/apps/api/migrations/232_retiro_cliente_tecnico.sql:1-3 (DROP COLUMN is_technician); docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:163; docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:439-445 **Decidida 2026-11-28: CX-09, manda la respuesta (docs/DECISIONES-DISCREPANCIAS-SPEC.md); se construye tras el PR #255.** |
| FIN-06 | Registro | Costo por minuto y gastos fijos: pasa a las entregas de Arranque (:265); en :87 la misma pregunta figura como «no se pide por ahora, pendiente (después)». | ABIERTA+CONTRA | production-board-v2/apps/api/src/ajustes/finanzas.js:22-25; production-board-v2/apps/api/src/semillas/070_finanzas.js:14 |

#### No implementadas ni anotadas (anotar en la SPEC y construir con autorización) (10)

| ID | Origen | Qué contestó | Estado | Evidencia o hueco |
|---|---|---|---|---|
| COM.alarmas | Laboratorio | Alarma cuando un pedido rebasa los días habituales del proveedor. | NOIMPL | production-board-v2/apps/api/src/modulos/inteligencia.js:389 (marca vencida si expected_date < hoy); production-board-v2/apps/api/src/modulos/inventarios/abastecimiento-sql.js:66-67 (lead_time_days solo para sugerir reorden); specs/15-inventarios/spec.md:283 |
| COM.devoluciones | Laboratorio | Devolución registrada contra el pedido; el proveedor descuenta en factura. | NOIMPL | docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:133; production-board-v2/apps/api/src/modulos/inventarios/lecturas.js:114-115 y production-board-v2/apps/api/src/modulos/inventarios/custodia.js:75 (inventory_delivery_returns: devolución de material entregado a trabajos, otro tema) |
| COM.suplentes | Laboratorio | Aprobaciones solo de los dos directores, sin suplentes. | NOIMPL | docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:136 |
| COM.esporadicas | Laboratorio | Registrar compras no de producción, fuera del almacén. | NOIMPL | specs/15-inventarios/spec.md:320 (P-4, decide David) |
| COB.retrabajo-no-lab | Laboratorio | Retrabajo sin culpa: cliente paga 70 %. | NOIMPL | docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:160, :335 (C8, §12) |
| COB.desc-trabajador | Laboratorio | 30 % de descuento al trabajador. | NOIMPL | docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:161, :334 (C7, §12) |
| ACC.internet | Laboratorio | Caída de internet: dos enlaces. | NOIMPL | docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:195 |
| ACC.lentitud | Laboratorio | Lentitud del sistema actual. | NOIMPL | docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:197 |
| ACC.red | Laboratorio | Analizador de red: servicio de TI externo. | NOIMPL | docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:198 |
| COB-05 | Registro | Grupos de pago «Volumen» y «Pago semanal» asignados en Configuración (C11, David 2026-11-19) | NOIMPL | docs/PREGUNTAS-LABORATORIO.md:85; docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:76; docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:411-437 |

#### Parciales (completar la parte sin construir) (3)

| ID | Origen | Qué contestó | Estado | Evidencia o hueco |
|---|---|---|---|---|
| COM.canal | Laboratorio | Compras por WhatsApp; el sistema registra pedido, confirmación y factura previa. | IMPL+NOIMPL | production-board-v2/apps/api/migrations/026_inventarios.sql:475-483 (estados de la OC); production-board-v2/apps/api/src/modulos/inventarios/abastecimiento.js:748 (envío), :819 (recepción) |
| COM.precios | Laboratorio | Capturar precio nuevo con fecha de inicio sin cambiar pedidos hechos. | IMPL+NOIMPL | production-board-v2/apps/api/migrations/026_inventarios.sql:475; production-board-v2/apps/api/src/modulos/inventarios/abastecimiento.js:664; production-board-v2/apps/api/src/semillas/020_clientes.js:62 |
| ACC-05.b | Laboratorio | Asistente de dirección con Finanzas más Atención a clientes | IMPL+NOIMPL | production-board-v2/apps/api/src/roles-propuestos.js:27 (finanzas); production-board-v2/apps/api/src/roles-propuestos.js:38 (recepcion «Atención a clientes»); production-board-v2/apps/api/migrations/001_capture.sql:28 (user_roles admite varios roles por usuario) |

#### Anotadas en SPEC sin código hallado (confirmar si falta construirlas) (3)

| ID | Origen | Qué contestó | Estado | Evidencia o hueco |
|---|---|---|---|---|
| ACC.respaldo | Laboratorio | Respaldos automáticos con prueba de restauración. | SPEC | production-board-v2/package.json:32 (erp:respaldo, manual); production-board-v2/dev/erp/respaldo.mjs; production-board-v2/docs/ERP-PRODUCCION.md:295-304 |
| FIN-06 | Registro | Costo por minuto y gastos fijos: no se pide por ahora (David, 2026-11-10) | SPEC | docs/PREGUNTAS-LABORATORIO.md:87; specs/11-finanzas/spec.md:278 |
| FIN-03 | Registro | Anulada por C3, C4 y C5 (11-09). | SPEC | production-board-v2/apps/api/src/modulos/captura-anticipo.js:35; production-board-v2/apps/api/src/ajustes/base.js:46 |

#### En rama sin fusionar (transcribir o fusionar con el procedimiento de AGENTS.md) (15)

| ID | Origen | Qué contestó | Estado | Evidencia o hueco |
|---|---|---|---|---|
| COM-01.a | Laboratorio | Diez proveedores, todos tardan más de un día en entregar. | RAMA+SPEC+IMPL | origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:64; origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:132; specs/15-inventarios/spec.md:283; production-board-v2/apps/api/migrations/026_inventarios.sql:105 (lead_time_days); docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:129 |
| COM-01.b | Laboratorio | Seis proveedores dan 30 días de crédito. | RAMA+SPEC+IMPL | origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:64; specs/11-finanzas/spec.md:260; production-board-v2/apps/api/src/ajustes/finanzas.js:38 (finanzas.cxp); production-board-v2/apps/api/src/ajustes/finanzas.js:41-43; production-board-v2/apps/api/src/dominio/finanzas-cxp.js:64 |
| COM-01.c | Laboratorio | Dos proveedores se pagan antes de enviar y dos son pago contra entrega. | RAMA+SPEC+NOIMPL | origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:64; origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:132 (sin choque, falta construir); specs/11-finanzas/spec.md:260; production-board-v2/apps/api/src/ajustes/finanzas.js:41-43 |
| COM-02 | Laboratorio | Cromo-cobalto en lingote, lingotes de NPG, tablillas de dientes, cepillos y acetatos se compran en cualquier depósito, sin proveedor fijo. | RAMA+SPEC+NOIMPL | origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:65; specs/11-finanzas/spec.md:261; specs/15-inventarios/spec.md:287; production-board-v2/apps/api/migrations/026_inventarios.sql:460 (cotización, supplier_id NOT NULL); production-board-v2/apps/api/migrations/026_inventarios.sql:477 (orden de compra, supplier_id NOT NULL); docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:132 |
| COM-03.a | Laboratorio | Las compras directas a proveedores las hace el director 1. | RAMA+SPEC+NOIMPL | origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:66; origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:134-136; specs/11-finanzas/spec.md:262; specs/15-inventarios/spec.md:288; production-board-v2/apps/api/src/roles-propuestos.js:23 (rol Almacén con inventario.comprar sin distinción); docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:135 |
| COM-03.b | Laboratorio | Las compras en depósito y las no dentales (mensajería, papelería, aseo) las hace la asistente de dirección. | RAMA+SPEC+NOIMPL | origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:66; origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:134-136; specs/11-finanzas/spec.md:262; specs/15-inventarios/spec.md:288; production-board-v2/apps/api/src/roles-propuestos.js:23 |
| COB-01 | Laboratorio | Los retrabajos fluctúan entre 3 y 5 % de lo hecho, sobre órdenes nuevas. | RAMA+SPEC+NOIMPL | origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:72; specs/11-finanzas/spec.md:265; specs/10-nomina/spec.md:195; specs/14-produccion/spec.md:231; specs/18-inteligencia/spec.md:178; production-board-v2/apps/api/src/ajustes/base.js:82-83 (calidad.no_conformidades, sin porcentaje); docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:162 |
| COB-02 | Laboratorio | Mandó 8 doctores o clínicas con crédito de 15 a 30 días, en vez de los 2 de pago semanal. | RAMA+SPEC+IMPL | origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:73; origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:127 (C-6); specs/11-finanzas/spec.md:263; specs/08-dentistas/spec.md:180; specs/18-inteligencia/spec.md:179; production-board-v2/apps/api/migrations/021_clientes.sql:64 (credit_days 0..365); production-board-v2/apps/api/src/modulos/dentistas.js:336; docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:158 |
| COB-03.a | Laboratorio | Los costos son generales: un solo precio para odontólogo y para maquila de laboratorios. | RAMA+SPEC+IMPL | origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:74; origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:126 (C-5); specs/11-finanzas/spec.md:264; specs/08-dentistas/spec.md:160; production-board-v2/apps/api/migrations/231_retiro_segmentos_descuento_dentista.sql:1-4; production-board-v2/apps/api/migrations/232_retiro_cliente_tecnico.sql:1-3; docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:163; docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:439-445 |
| COB-03.c | Laboratorio | Hay odontólogos con fresadora que solo piden el diseño. | RAMA+SPEC+NOIMPL | origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:74; origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:126 (C-5); specs/08-dentistas/spec.md:181; specs/11-finanzas/spec.md:267; production-board-v2/apps/api/migrations/002_order_customers.sql:4 |
| COB-03.archivos | Laboratorio | Archivos subidos: 4 capturas de listas de precios. | RAMA | origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:74 |
| ACC-01.a | Laboratorio | Accesos de hoy por puesto: coordinación interna, logística, recepción, administrativa jr. y puestos gerenciales. | RAMA+SPEC+NOIMPL | origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:80; origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:128 (C-7); specs/10-nomina/spec.md:194; specs/19-plataforma/spec.md:196; production-board-v2/apps/api/src/roles-propuestos.js:11 |
| ACC-01.b | Laboratorio | Hoy los compañeros de producción no tienen acceso al sistema. | RAMA+SPEC | origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:80; origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:128 (C-7); specs/10-nomina/spec.md:194; specs/19-plataforma/spec.md:229 |
| ACC-02 | Laboratorio | No suben nada a la nube; los comprobantes de pago van por WhatsApp. | RAMA+SPEC+IMPL | origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:81; specs/16-configuracion/spec.md:164; specs/17-avisos-archivos/spec.md:186; specs/17-avisos-archivos/spec.md:203; specs/19-plataforma/spec.md:198; production-board-v2/apps/api/src/ajustes/base.js:102; docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:194 |
| ACC-04 | Laboratorio | Dos enlaces de internet de 800 Mb cada uno. | RAMA+SPEC | origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:82; specs/16-configuracion/spec.md:165; specs/16-configuracion/spec.md:191; specs/09-equipos/spec.md:198 |

#### Respuestas del laboratorio sin transcribir al repositorio (pasar a `docs/DECISIONES-RESPUESTAS-LABORATORIO-*.md` por el procedimiento de AGENTS.md) (4)

| ID | Origen | Qué contestó | Estado | Evidencia o hueco |
|---|---|---|---|---|
| COB-02b | Laboratorio | Siguen faltando los dos doctores que pagan cada semana. | ABIERTA+NOIMPL | origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:107; docs/PREGUNTAS-LABORATORIO.md:265; specs/08-dentistas/spec.md:180; búsqueda de «pago semanal» y `pago_semanal` en apps/api, migraciones y apps/web: sin resultados |
| COB-06 | Laboratorio | Duda nueva: los 8 con crédito de 15 a 30 días, ¿son aparte de los 2 de pago semanal o los incluyen? | ABIERTA+SPEC | PREGUNTAS-entregas.md:54; origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:110; origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:127 (C-6); specs/08-dentistas/spec.md:180; specs/08-dentistas/spec.md:188; specs/08-dentistas/spec.md:214; docs/PREGUNTAS-LABORATORIO.md:265 (la fila vigente de pago semanal) |
| COB-03.b | Laboratorio | Quieren segmentar a los clientes entre odontólogos y laboratorios. | RAMA+SPEC+CONTRA | Respuesta: origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:74; origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:126 (C-5). Código y decisión: production-board-v2/apps/api/migrations/002_order_customers.sql:4 (kind solo independent_dentist o clinic); production-board-v2/apps/api/migrations/231_retiro_segmentos_descuento_dentista.sql:1-4; production-board-v2/apps/api/migrations/232_retiro_cliente_tecnico.sql:1-3 (DROP COLUMN is_technician); docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:163; docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:439-445 **Decidida 2026-11-28: CX-09, manda la respuesta (docs/DECISIONES-DISCREPANCIAS-SPEC.md); se construye tras el PR #255.** |
| ACC-04b | Laboratorio | Falta cuántos equipos se conectan a la red. | ABIERTA | origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:108; specs/09-equipos/spec.md:198 |

#### Abiertas, esperan al laboratorio (no se construyen; 13)

ACC-01; ACC-04b; COB-01; COB-02; COB-02b; COB-06; COM-01; COM-02; COM-03

## Nómina y destajo

#### Contradichas por el código (presentar a David con las tres salidas) (2)

| ID | Origen | Qué contestó | Estado | Evidencia o hueco |
|---|---|---|---|---|
| PAG-01.c | Laboratorio | No hay bonos de producción. | RAMA+SPEC+CONTRA | Respuesta: origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:58; origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:124 (C-3). Código: production-board-v2/apps/api/src/semillas/050_destajo.js:56 (bono-alta 5 %); production-board-v2/apps/api/src/semillas/050_destajo.js:57 (bono-calidad, aplica_a responsable) **Decidida 2026-11-28: CX-07, manda la respuesta (docs/DECISIONES-DISCREPANCIAS-SPEC.md); se construye tras el PR #255.** |
| PAG-01.d | Laboratorio | No hay responsables por área. | RAMA+SPEC+CONTRA | Respuesta: origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:58; origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:124 (C-3). Código: production-board-v2/apps/api/src/ajustes/destajo.js:69 (rol: responsable o colaborador); production-board-v2/apps/api/src/semillas/050_destajo.js:57 **Decidida 2026-11-28: CX-08, manda la respuesta (docs/DECISIONES-DISCREPANCIAS-SPEC.md); se construye tras el PR #255.** |

#### No implementadas ni anotadas (anotar en la SPEC y construir con autorización) (12)

| ID | Origen | Qué contestó | Estado | Evidencia o hueco |
|---|---|---|---|---|
| PAG.sueldo-base | Laboratorio | Personal que inicia cobra sueldo base con fecha de fin. | NOIMPL | docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:172 |
| PAG.capacitacion | Laboratorio | Sistema de capacitación: entrega de Inovatech. | NOIMPL | docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:173 |
| PAG.colaboradores | Laboratorio | Cada técnico con uno de tres esquemas (sueldo base, destajo general, destajo con bono); el destajo nunca baja del salario de garantía. | NOIMPL | production-board-v2/apps/api/src/dominio/destajo.js:41 (marca_bono_calidad); production-board-v2/apps/api/src/semillas/050_destajo.js (bonos bono-alta 5 %, bono-calidad 8 %, porcentaje_colaborador_default); grep sin salario de garantía |
| PAG.vacaciones | Laboratorio | Una semana de vacaciones pagadas. | NOIMPL | docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:175, :336 (C9, §12) |
| PAG.turnos | Laboratorio | Dos turnos: 8:00-18:30 y 9:00-19:30, con una hora de comida (N9: turnos de 8.5 h, asignados por técnico). | NOIMPL | production-board-v2/apps/api/src/ajustes/base.js:65 (turno: texto libre por estación); production-board-v2/apps/api/src/semillas/010_base_erp.js:125-131 («Matutino», «Vespertino», «Mixto» de ejemplo) |
| PAG.compartido | Laboratorio | Pago 50/50 por enfermedad, con aval de la jefa de producción. | NOIMPL | production-board-v2/apps/api/src/ajustes/destajo.js:48 (reparto entre colaboradores por porcentaje, R-DES-05 pendiente); production-board-v2/apps/api/src/semillas/050_destajo.js (porcentaje_colaborador_default 30) |
| PAG.retrabajo-tecnico | Laboratorio | Retrabajo ligado al técnico y reporte por periodo. | NOIMPL | production-board-v2/apps/api/src/dominio/destajo.js:42 (penalizacion_retrabajo, solo marca) |
| PAG.cancelaciones | Laboratorio | Sin regla de pago por cancelación. | NOIMPL | docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:181 |
| DES-9.5.b | Laboratorio | Salario de garantía en el cálculo del periodo | NOIMPL | production-board-v2/apps/api/src/dominio/destajo.js:404 (`calcularPeriodo`, sin salario de garantía) |
| DES-9.5.c | Laboratorio | Reparto 50/50 por enfermedad | NOIMPL | production-board-v2/apps/api/migrations/025_destajo.sql:25 (`piecework_participations`) |
| DES-9.5.d | Laboratorio | Retrabajo ligado al técnico que se equivocó, y reporte | NOIMPL | production-board-v2/apps/api/migrations/023_calidad.sql:92 (`assigned_staff_id` es quien lo rehace); production-board-v2/apps/api/src/modulos/calidad.js:73; production-board-v2/apps/api/src/dominio/inteligencia-kpis.js:67; production-board-v2/apps/api/src/ajustes/destajo.js:70-74 (imputación pendiente) |
| D-DES-10 | Registro | Decidida (10-30 §6) | NOIMPL | docs/PREGUNTAS-LABORATORIO.md:165 |

#### En rama sin fusionar (transcribir o fusionar con el procedimiento de AGENTS.md) (4)

| ID | Origen | Qué contestó | Estado | Evidencia o hueco |
|---|---|---|---|---|
| PAG-01.a | Laboratorio | Todos tienen un sueldo base que se rige por horario y días laborados. | RAMA+SPEC+NOIMPL | origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:58; origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:124 (C-3); specs/10-nomina/spec.md:191; specs/10-nomina/spec.md:222; specs/11-finanzas/spec.md:266; docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:172 |
| PAG-01.b | Laboratorio | Solo producción tiene destajo; apoyo y atención cobran solo sueldo base. | RAMA+SPEC+NOIMPL | origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:58; specs/10-nomina/spec.md:191; specs/14-produccion/spec.md:229; production-board-v2/apps/api/src/dominio/destajo.js:146-147 |
| PAG-01.e | Laboratorio | Hay dos horarios de trabajo: de 8:00 a 18:30 y de 9:00 a 19:30. | RAMA+SPEC+NOIMPL | origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:58; specs/10-nomina/spec.md:191 |
| DES-20 | Laboratorio | Mandó la hoja de cobro de Diseño en una foto. | RAMA+SPEC+NOIMPL | origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:91; specs/11-finanzas/spec.md:267 |

#### Respuestas del laboratorio sin transcribir al repositorio (pasar a `docs/DECISIONES-RESPUESTAS-LABORATORIO-*.md` por el procedimiento de AGENTS.md) (2)

| ID | Origen | Qué contestó | Estado | Evidencia o hueco |
|---|---|---|---|---|
| PAG-01.c | Laboratorio | No hay bonos de producción. | RAMA+SPEC+CONTRA | Respuesta: origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:58; origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:124 (C-3). Código: production-board-v2/apps/api/src/semillas/050_destajo.js:56 (bono-alta 5 %); production-board-v2/apps/api/src/semillas/050_destajo.js:57 (bono-calidad, aplica_a responsable) **Decidida 2026-11-28: CX-07, manda la respuesta (docs/DECISIONES-DISCREPANCIAS-SPEC.md); se construye tras el PR #255.** |
| PAG-01.d | Laboratorio | No hay responsables por área. | RAMA+SPEC+CONTRA | Respuesta: origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:58; origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:124 (C-3). Código: production-board-v2/apps/api/src/ajustes/destajo.js:69 (rol: responsable o colaborador); production-board-v2/apps/api/src/semillas/050_destajo.js:57 **Decidida 2026-11-28: CX-08, manda la respuesta (docs/DECISIONES-DISCREPANCIAS-SPEC.md); se construye tras el PR #255.** |

#### Abiertas, esperan al laboratorio (no se construyen; 12)

D-DES-01; D-DES-02; D-DES-03/06/07; D-DES-04; D-DES-09; DES-02; DES-04; DES-17; PAG-01; PAG.sin-respuesta

## Plataforma y configuración

#### Contradichas por el código (presentar a David con las tres salidas) (1)

| ID | Origen | Qué contestó | Estado | Evidencia o hueco |
|---|---|---|---|---|
| PLA-05 | David | Quitar las preferencias de Mi cuenta que no hacen nada (A). | CONTRA | Regla: docs/DECISIONES-RESPUESTAS-LABORATORIO-20261030.md:31. Contra: production-board-v2/apps/web/src/components/configuracion/MiCuenta.jsx:120-126 (aviso «pendiente» y siguen Tema, Idioma, Zona horaria y Atajos) **Decidida 2026-11-28: CX-05, manda la respuesta (docs/DECISIONES-DISCREPANCIAS-SPEC.md); se construye en la rama fix/contradicciones-cx.** |

#### No implementadas ni anotadas (anotar en la SPEC y construir con autorización) (5)

| ID | Origen | Qué contestó | Estado | Evidencia o hueco |
|---|---|---|---|---|
| §1 PLA-05 | Laboratorio | A: quitar las preferencias que no hacen nada (tema, idioma, zona horaria, atajos). | NOIMPL | production-board-v2/apps/web/src/components/configuracion/MiCuenta.jsx:119-126 **Decidida 2026-11-28: CX-05, manda la respuesta (docs/DECISIONES-DISCREPANCIAS-SPEC.md); se construye en la rama fix/contradicciones-cx.** |
| §1 PLA-06 | Laboratorio | A: «Cerrar otras sesiones» cierra también la sesión del proveedor de identidad. | NOIMPL | production-board-v2/apps/api/src/modulos/cuenta.js:113-126 |
| §2 PLA-05 | Laboratorio | A: retirar las preferencias que no funcionan. | NOIMPL | production-board-v2/apps/web/src/components/configuracion/MiCuenta.jsx:119-126 **Decidida 2026-11-28: CX-05, manda la respuesta (docs/DECISIONES-DISCREPANCIAS-SPEC.md); se construye en la rama fix/contradicciones-cx.** |
| §2 PLA-06 | Laboratorio | A: cerrar también la sesión del servicio de identidad. | NOIMPL | production-board-v2/apps/api/src/modulos/cuenta.js:113-126 |
| PLA-06 | David | «Cerrar otras sesiones» cierra también la sesión del proveedor de identidad (A). | NOIMPL | production-board-v2/apps/api/src/modulos/cuenta.js:113-114 (sesión del proveedor «pendiente»), :120 (solo `UPDATE sessions SET revoked=true`) |

## Logística

#### No implementadas ni anotadas (anotar en la SPEC y construir con autorización) (1)

| ID | Origen | Qué contestó | Estado | Evidencia o hueco |
|---|---|---|---|---|
| LOG-07 | Laboratorio | Avisar si un trabajo terminado queda más de 48 horas en resguardo, sin sábados ni domingos | NOIMPL | docs/DECISIONES-DISCREPANCIAS-SPEC.md:32 (reusa el calendario hábil); sin coincidencias de «resguardo» ni «48» en production-board-v2/apps/api/src |

#### Anotadas en SPEC sin código hallado (confirmar si falta construirlas) (1)

| ID | Origen | Qué contestó | Estado | Evidencia o hueco |
|---|---|---|---|---|
| §7 LOG-03 + LOG-04 | Laboratorio | A: unir en una sola pregunta (a dónde van las devoluciones). | SPEC | docs/PREGUNTAS-LABORATORIO.md:286; docs/PREGUNTAS-LABORATORIO.md:292 |

#### Abiertas, esperan al laboratorio (no se construyen; 1)

LOG-01

## Arranque y carga inicial

#### No implementadas ni anotadas (anotar en la SPEC y construir con autorización) (3)

| ID | Origen | Qué contestó | Estado | Evidencia o hueco |
|---|---|---|---|---|
| ARR-05.b | Laboratorio | La carga inicial debe aceptar Excel. | NOIMPL | production-board-v2/apps/api/src/modulos/inventarios/carga-inicial.js:8-10, 38 (CSV con leerCsv) |
| ARR-04 | Laboratorio | Importar catálogo y precios desde Excel | NOIMPL | production-board-v2/apps/web/src/components/configuracion/Precios.jsx:227 (botón «Importar Excel» deshabilitado: «la importación de archivos Excel no está implementada»); production-board-v2/apps/web/src/components/configuracion/ImportarDentistas.jsx:18 (la importación Excel existe solo para dentistas y clientes) |
| ARR-03 | Laboratorio | Cargar órdenes en proceso | NOIMPL | docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:233 |

#### No implementadas, anotadas en SPEC (construir con autorización) (1)

| ID | Origen | Qué contestó | Estado | Evidencia o hueco |
|---|---|---|---|---|
| ARR-05 | Registro | Carga inicial del arranque. | SPEC+NOIMPL | docs/PREGUNTAS-LABORATORIO.md:407; docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:299 |

#### Parciales (completar la parte sin construir) (1)

| ID | Origen | Qué contestó | Estado | Evidencia o hueco |
|---|---|---|---|---|
| ARR-06.c | Laboratorio | Los selectores de doctor usan la lista completa de dentistas (hasta 2000), con búsqueda en servidor. | IMPL+NOIMPL | production-board-v2/apps/api/src/modulos/dentistas.js:192; production-board-v2/apps/web/src/components/dentistas/SelectorDentista.jsx:4; production-board-v2/apps/web/src/components/ordenes/OrdenesPage.jsx:163; production-board-v2/apps/web/src/components/produccion/ProduccionPage.jsx:142 |

#### Anotadas en SPEC sin código hallado (confirmar si falta construirlas) (3)

| ID | Origen | Qué contestó | Estado | Evidencia o hueco |
|---|---|---|---|---|
| ARR-02.b | Laboratorio | Lista sin IVA con pago en efectivo; más IVA con transferencia. | SPEC | docs/specs/SPEC-CAPTURA-ORDEN.md:25-27, :35-40, :5332; production-board-v2/apps/web/src/components/finanzas/Configuracion.jsx:26 (solo preferencia mostrar_iva_incluido) |
| ARR-02.c | Laboratorio | Quien manda 45 mil al mes puede pagar en cobro mensual con trabajos ingresados aunque no terminados. | SPEC | docs/specs/SPEC-CAPTURA-ORDEN.md:5428-5440 (R-253) |
| ARR-06.b | Laboratorio | El ejemplo de dentistas del artefacto «Entregas del laboratorio» pasa a una sola clínica por dentista (DP30) | SPEC | docs/specs/SPEC-CAPTURA-ORDEN.md:300,1349 (DP30) |

#### En rama sin fusionar (transcribir o fusionar con el procedimiento de AGENTS.md) (9)

| ID | Origen | Qué contestó | Estado | Evidencia o hueco |
|---|---|---|---|---|
| ARR-01 | Laboratorio | El laboratorio arranca en blanco: no se cargan los saldos y adeudos de clientes. | RAMA+SPEC+IMPL | origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:30; origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:122 (C-1); specs/11-finanzas/spec.md:248; specs/11-finanzas/spec.md:257; specs/08-dentistas/spec.md:184; docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:26; docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:156 |
| ARR-02 | Laboratorio | No se cargan saldos a favor ni anticipos previos, por la misma razón. | RAMA+SPEC+IMPL | origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:31; origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:122 (C-1); specs/11-finanzas/spec.md:257; specs/08-dentistas/spec.md:184; docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:156 |
| ARR-04 | Laboratorio | La lista de precios llegó en PDF; por producto. | RAMA+SPEC+NOIMPL | origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:32; origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:129 (C-8); specs/11-finanzas/spec.md:258; specs/16-configuracion/spec.md:169; production-board-v2/apps/web/src/components/configuracion/Precios.jsx:227; docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:29 |
| ARR-04.archivo | Laboratorio | Archivo subido: «lista de precios por producto.pdf». | RAMA | origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:32 |
| ARR-05 | Laboratorio | Las existencias se cuentan el día del arranque, no antes; la lista de artículos va en INV-03. | RAMA+SPEC+IMPL | origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:33; origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:137-138 (sin choque, falta construir); specs/15-inventarios/spec.md:289; production-board-v2/apps/api/src/modulos/inventarios/carga-inicial.js:36 (COLUMNAS); production-board-v2/apps/api/src/modulos/inventarios/carga-inicial.js:40 (MAX_FILAS = 2000) |
| ARR-06 | Laboratorio | Los dentistas se cargan día a día, por ruta, poco a poco. | RAMA+SPEC+IMPL | origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:34; origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:123 (C-2); specs/08-dentistas/spec.md:178; specs/08-dentistas/spec.md:194; production-board-v2/apps/api/src/modulos/clientes-importacion.js:173; production-board-v2/apps/api/src/modulos/dentistas-importacion.js:206; docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:31 |
| ARR-08 | Laboratorio | Los datos fiscales de los clientes están en un Excel de ASPEL. | RAMA+SPEC+NOIMPL | origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:35; specs/08-dentistas/spec.md:179; specs/11-finanzas/spec.md:246; docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:33; docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:231 |
| ARR-08.archivo | Laboratorio | Archivo subido: Excel de ASPEL con datos fiscales de clientes. | RAMA | origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:35 |
| ARR-10 | Laboratorio | Tarifa en pesos por pieza, por tipo de trabajo y variante unilateral o bilateral (26 conceptos). | RAMA+SPEC+NOIMPL | origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:37; origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:39-52; origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:125 (C-4); specs/10-nomina/spec.md:192; specs/14-produccion/spec.md:229; production-board-v2/apps/api/src/ajustes/destajo.js:49-53; production-board-v2/apps/api/src/dominio/destajo.js:146-147; docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:35; docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:176 |

#### Respuestas del laboratorio sin transcribir al repositorio (pasar a `docs/DECISIONES-RESPUESTAS-LABORATORIO-*.md` por el procedimiento de AGENTS.md) (4)

| ID | Origen | Qué contestó | Estado | Evidencia o hueco |
|---|---|---|---|---|
| ARR-04b | Laboratorio | Faltan los precios con IVA de la maquila de cromo-cobalto y de los diseños digitales. | ABIERTA | origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:106; specs/11-finanzas/spec.md:258 |
| ARR-05b | Laboratorio | Los costos de cada producto a la última compra: el texto los anuncia y no llegaron. | ABIERTA | origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:105; specs/16-configuracion/spec.md:169 |
| ARR-09 | Laboratorio | Sin respuesta: siguen faltando razón social, domicilio y contacto para el aviso de privacidad. | ABIERTA+SPEC+NOIMPL | origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:103; docs/PREGUNTAS-LABORATORIO.md:88; specs/16-configuracion/spec.md:166; specs/19-plataforma/spec.md:199; production-board-v2/apps/api/src/ajustes/base.js:14-15 (laboratorio.general: nombre, razón social, RFC, sin domicilio ni contacto); production-board-v2/apps/api/src/ajustes/base.js:110 (seguridad.privacidad solo retención) |
| ARR-10b | Laboratorio | Faltan el salario de garantía (si aún aplica), la fecha desde la que rigen las tarifas y cada cuánto se paga. | ABIERTA+SPEC+NOIMPL | origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:109; specs/10-nomina/spec.md:193; specs/10-nomina/spec.md:216; production-board-v2/apps/api/src/ajustes/destajo.js:49-53 |

#### Abiertas, esperan al laboratorio (no se construyen; 13)

ARR-01; ARR-01.b; ARR-04b; ARR-05b; ARR-07; ARR-08; ARR-09; ARR-10; ARR-10.b; ARR-10b; §7 ARR-07 / FIN-02

## Otros / transversal

#### Contradichas por el código (presentar a David con las tres salidas) (4)

| ID | Origen | Qué contestó | Estado | Evidencia o hueco |
|---|---|---|---|---|
| D-1 | Laboratorio | Choque INV-12 (d): días hábiles contra días naturales en el código | CONTRA | production-board-v2/apps/api/src/ajustes/inventarios.js:58; production-board-v2/apps/api/src/dominio/reservas.js:130 |
| D10-PRO-08 | Laboratorio | Plazos de 5/7/10 días; se ajusta la semilla | CONTRA | docs/specs/SPEC-CAPTURA-ORDEN.md:74 (5/7/10) frente a production-board-v2/apps/api/src/semillas/010_base_erp.js:122 (`dias_por_linea` fija 6, removible 8, implanto 9, otros 7) |
| DISC-1 | David | El aviso de orden aprobada sin avance cuenta días hábiles (manda el levantamiento INV-12 d). | CONTRA | Regla: docs/DECISIONES-DISCREPANCIAS-SPEC.md:32. Contra: production-board-v2/apps/api/src/dominio/reservas.js:129-130 (días naturales) |
| Segundo factor | Registro | ERP-DECISIONES-PENDIENTES.md:544 frente a PLA-09 (A: sin segundo factor). | CONTRA | docs/PREGUNTAS-LABORATORIO.md:390; docs/DECISIONES-RESPUESTAS-LABORATORIO-20261030.md:35; docs/DECISIONES-RESPUESTAS-LABORATORIO-20261030.md:67; production-board-v2/apps/api/src/oidc.js:224; production-board-v2/docs/ERP-DECISIONES-PENDIENTES.md:544 |

#### No implementadas ni anotadas (anotar en la SPEC y construir con autorización) (9)

| ID | Origen | Qué contestó | Estado | Evidencia o hueco |
|---|---|---|---|---|
| §3 D10 | Laboratorio | A: corrección de costo hacia adelante con permiso y respaldo. | NOIMPL | production-board-v2/docs/ERP-INVENTARIOS-DECISIONES-ABIERTAS.md:429-442 |
| §7 Respaldos automáticos | Laboratorio | A: autorizados. | NOIMPL | docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:199; production-board-v2/package.json:32 |
| RESP-9.4 | Laboratorio | Respaldos automáticos (AUD-17) | NOIMPL | production-board-v2/dev/erp/respaldo.mjs; production-board-v2/dev/erp/restaurar.mjs; production-board-v2/dev/erp/archivos/ensayar.mjs; production-board-v2/docs/ERP-ARCHIVOS-RECUPERACION.md; production-board-v2/docs/ERP-AWS-VALIDACION-PENDIENTE.md |
| D10-RESPALDOS | Laboratorio | Respaldos automáticos autorizados; construirlos | NOIMPL | production-board-v2/docs/ERP-PRODUCCION.md (citado por docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:111; no abierto) |
| D10 | David | Corrección de costo hacia adelante con permiso y respaldo (A). | NOIMPL | solo en docs/DECISIONES-RESPUESTAS-LABORATORIO-20261030.md:82; sin código en production-board-v2/apps/api/src ni migrations |
| D13 | David | Merma del disco se reparte entre los trabajos que lo usaron (B). | NOIMPL | solo en docs/DECISIONES-RESPUESTAS-LABORATORIO-20261030.md:84; spec brownfield specs/15-inventarios/spec.md:218,282 |
| D16 | David | «El laboratorio no maneja devoluciones a proveedores» (C), sustituida el 2026-11-10 por «sí existen; el proveedor descuenta sobre la factura y el sistema lo registra». | NOIMPL | solo en docs/DECISIONES-RESPUESTAS-LABORATORIO-20261030.md:86 y §4:107; spec brownfield specs/15-inventarios/spec.md:328 (devolución al proveedor no existe en código) |
| S2d | David | Urgencia solo Premium. | NOIMPL | docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:213; docs/DECISIONES-RESPUESTAS-LABORATORIO-20261030.md:102 |
| D13 | Registro | Merma de disco repartida | NOIMPL | docs/PREGUNTAS-LABORATORIO.md:218; docs/DECISIONES-RESPUESTAS-LABORATORIO-20261030.md:84; specs/15-inventarios/tasks.md:32 |

#### No implementadas, anotadas en SPEC (construir con autorización) (3)

| ID | Origen | Qué contestó | Estado | Evidencia o hueco |
|---|---|---|---|---|
| D10-D16 | Laboratorio | Las devoluciones a proveedor existen; el proveedor descuenta sobre la factura | NOIMPL+SPEC | SPEC (parte SPEC): specs/15-inventarios/spec.md:275-290; docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:112,353 |
| Respaldos automáticos | Registro | Autorizados (David, 2026-11-10); paso 7 o 15 de 11-09 §4. | SPEC+NOIMPL | docs/PREGUNTAS-LABORATORIO.md:315; docs/PREGUNTAS-LABORATORIO.md:388; docs/DECISIONES-RESPUESTAS-LABORATORIO-20261030.md:175; docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md (§4, paso 7 o 15); production-board-v2/docs/ERP-PRODUCCION.md:295-300; specs/19-plataforma/spec.md:191; production-board-v2/dev/erp/respaldo.mjs |
| D16 | Registro | Devoluciones a proveedor: sí existen; el proveedor descuenta sobre la factura (A, 2026-11-10). | SPEC+NOIMPL | docs/DECISIONES-RESPUESTAS-LABORATORIO-20261030.md:104; docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:112; docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:250; production-board-v2/apps/api/migrations/051_correcciones_oc_consumos.sql:10 |

#### Parciales (completar la parte sin construir) (2)

| ID | Origen | Qué contestó | Estado | Evidencia o hueco |
|---|---|---|---|---|
| 3.3-01 | Registro | Foto de etiqueta: «si caduca» es columna de la plantilla; temperatura y humedad no configuran nada (David, 2026-11-19) | IMPL+NOIMPL | production-board-v2/apps/api/src/dominio/caducidad.js:8,25; production-board-v2/apps/api/src/modulos/inventarios/carga-inicial.js:7 |
| Doble registro del efectivo del mensajero | Registro | Pregunta del doble registro del efectivo del mensajero; remite a N4/N5. | IMPL+NOIMPL | production-board-v2/apps/api/src/modulos/logistica/comandos-caja.js:22,53,71,99; production-board-v2/apps/api/src/modulos/logistica/base.js:34-38; docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:259 |

#### Anotadas en SPEC sin código hallado (confirmar si falta construirlas) (11)

| ID | Origen | Qué contestó | Estado | Evidencia o hueco |
|---|---|---|---|---|
| §3 D13 | Laboratorio | B: repartir la merma del disco entre los trabajos que lo usaron. | SPEC | specs/15-inventarios/tasks.md:32; specs/15-inventarios/spec.md:218 |
| §3 D16 | Laboratorio | C: el laboratorio no maneja devoluciones a proveedor. | SPEC | Vigente: docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:353; specs/15-inventarios/spec.md:280; specs/15-inventarios/tasks.md:30 |
| §4 D16 | Laboratorio | A: las devoluciones existen y el proveedor descuenta sobre la factura. | SPEC | specs/15-inventarios/spec.md:280; specs/15-inventarios/tasks.md:30; docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:353 |
| §4 Quién respondió PLA-01..12 | Laboratorio | Se toman como respuestas de David; punto cerrado. | SPEC | docs/DECISIONES-RESPUESTAS-LABORATORIO-20261030.md:107 |
| §7 Piloto del escáner | Laboratorio | B: el escáner se prueba al final, piloto aparte del de Diseño. | SPEC | docs/PREGUNTAS-LABORATORIO.md:312 |
| I-2 | Laboratorio | «Ingresado» = aceptado por el laboratorio; el cobro mensual se maneja por cliente desde Configuración (casilla como «Urgencia por cliente») | SPEC | docs/specs/SPEC-CAPTURA-ORDEN.md:18-25,445-446,5333,5378; docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:323 |
| SEM-11.b | Laboratorio | Reinstalar la base del portal local avisando antes qué se pierde y respaldando | SPEC | docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:310-311 |
| SEM-11.c | Laboratorio | Railway: al llevar la captura nueva se reinstala su base; requiere el OK de David | SPEC | docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:312 |
| MAIN-1 | Laboratorio | dev pasó a main (PR #138, 1a5c837); Railway espera OK aparte | SPEC | git: 1a5c837 «Merge pull request #138 from davazm3-cmd/dev» (comprobado con git log) |
| D10-ESCANER | Laboratorio | Piloto del escáner al final, aparte del piloto de Diseño (HR-5) | SPEC | docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:352 |
| D10-PLA-01..12 | Laboratorio | PLA-01..12 contestadas con rol laboratorio se toman como respuestas de David; cerrado | SPEC | docs/PREGUNTAS-LABORATORIO.md:385 |

#### Abiertas, esperan al laboratorio (no se construyen; 13)

3.3-02; D-2; D-3; D-PRO-04; D-RUT-01; D-RUT-05; D-RUT-08; D10-CFDI; D10-LOG-03/04; G-INV-02; HR-5; X8; X9
