# Auditoría de trazabilidad CA-161–CA-244 (SPEC §11)

Lectura: **E** = aserción ejecutable comprueba el núcleo del criterio; **P** = solo parte; **N** = no encontré aserción directa; **X** = requiere contrato o fuente externa además del código. Este es un corte de evidencia estática, no una certificación de que corrieron las pruebas. Rutas relativas a `production-board-v2/`; `api/` = `apps/api/test-erp/`, `unit/` = `tests/`. Revisé aserciones y no inferí cobertura por el título de una prueba. La SPEC fuente es `docs/specs/SPEC-CAPTURA-ORDEN.md:9985-10087`.

| CA | Veredicto | Aserciones concretas y límite |
|---|---|---|
| 161 | P | `api/captura-ordenes.test.js:18,32` comprueba alta y envío; `api/captura-validacion-agregada.test.js:21` comprueba cero escrituras tras error. No encontré caso de dos trabajos con archivo faltante y plan/elementos comprobados en cero. |
| 162 | P | `api/captura-ordenes.test.js:32` comprueba folio y evento; `api/captura-aprobacion-avisos.test.js:32` prueba destinatario contextual. Falta aserción conjunta de `orden_registrada`, canal y lectura por DOC-01. |
| 163 | E | `api/captura-ciclo.test.js:30,40,51`, `api/captura-ordenes.test.js:45` verifican sin folio ni demanda, privacidad y descartado/restaurado; `api/captura-duplicados.test.js:35` cubre ventana. |
| 164 | P | `api/captura-revision.test.js:51,63` verifica aceptación y faltantes; `api/captura-ciclo.test.js:30` privacidad. Falta aserción de bandeja conjunta y habilitación de botón. |
| 165 | P | `api/captura-presupuestos.test.js:51,69,73` verifica vigencia, autoridad, mismo folio, ausencia de demanda/cargo; `unit/captura-ciclo.test.mjs:14` verifica transición. Falta cotejar acceso de clínica por política en este escenario. |
| 166 | P | `api/captura-presupuestos.test.js:55,59,73` comprueba CAS, reconversión, canal/confirmante; `api/captura-duplicados.test.js:41` concurrencia. Falta prueba única de todos los rechazos 403/409 y conversión telefónica. |
| 167 | E | `api/captura-conversion-cambios.test.js:85,98` prueba precio 1100 visto, edición y personal sin economía; `api/captura-edicion-portal.test.js:39,51` compara precio final y sesión. |
| 231 | P | `unit/captura-ciclo.test.mjs:21` prueba designado; `api/captura-presupuesto-policy.test.js` y `api/captura-portal-cotizacion.test.js:51` prueban política y personal sin economía. Falta matriz integral de las dos clínicas + independiente con conversión. |
| 168 | P | `api/captura-revision.test.js:51,63` comprueba cotización y aceptación; no encontré aserción de vista única con origen de cada precio, faltantes, fecha y situación comercial. |
| 169 | P | `api/captura-correccion-motivo.test.js:6` límite 500; `api/captura-edicion-noop-position.test.js:37` conserva identidad de trabajos; `api/captura-plan-publico.test.js:44` revierte plan ajeno. Falta aserción de `order_review_works` y V-316 para dos trabajos. |
| 170 | P | `api/captura-revision.test.js:43,51,63` comprueba permiso, revisiones y aceptación; `api/captura-aprobacion-avisos.test.js:32` avisos. Falta comprobar una sola notificación de dos trabajos y cada fecha/respuesta. |
| 171 | P | `api/captura-revision.test.js:51` exige cotización/revisiones; `api/captura-aceptacion-actualizacion.test.js:39` fechas. Falta una prueba que reúna y aserte la lista completa de faltantes del caso compuesto, incluida exclusión de recepción. |
| 172 | P | `api/captura-ordenes.test.js:24`, `api/captura-edicion-noop-position.test.js:32`, `api/captura-cambio-productivo.test.js:38,64,89,141,152` prueban CAS, no-op, cambio productivo y precio congelado. Falta el caso integrado con todos los rechazos de CA-172. |
| 173 | P | `api/captura-edicion-portal.test.js:39,51`, `api/captura-conversion-cambios.test.js:98`, `api/captura-edicion-noop-position.test.js:37` verifican precio según autoridad y retiro/alta; no hallé una prueba que exija aviso de diferencias por edición del laboratorio. |
| 174 | E | `api/captura-solicitudes-cambio.test.js:19,27,33` prueba solicitud/retiro/rechazo; `api/captura-aceptacion-actualizacion.test.js:48` comprueba aplicación, versión, historia y aceptación; `api/captura-plan-publico.test.js:47` acopla plan. |
| 175 | P/X | `api/captura-cambio-productivo.test.js:38,64,89,103,117,141,152` cubre instrucciones, datos clínicos, siguiente paso y precio; material en curso depende de Inventarios y faltan aserciones de fecha/paciente/dentista en misma matriz. |
| 176 | P | `api/captura-revision.test.js:51`, `api/captura-incorporacion-circuito.test.js` y `unit/captura-estado-formulario.test.mjs:5` comprueban condiciones de incorporación; falta prueba integrada de cuatro rechazos con cero UP/cargo. |
| 177 | P | `api/captura-incorporacion-circuito.test.js` prueba UP y rutas; no hallé el caso combinado guarda+ortodoncia+implante+servicio ni atomicidad por concepto sin ruta. |
| 178 | P/X | `api/captura-ciclo.test.js:51`, `api/captura-revision.test.js:63`, `api/captura-cancelacion-500.test.js:52` prueban demanda al aceptar y liberación; receta de línea/reemisión tras cantidad nueva aún ligada a DEC-CAP-88. |
| 179 | P | `unit/captura-estados.test.mjs:3` deriva estados; `api/captura-cancelacion.test.js:25` prueba cancelación. No encontré escaneo automatizado de todas las columnas/comandos de estado. |
| 180 | P | `api/captura-estados.test.js:14`, `api/captura-estados-circuito.test.js:36,42`, `unit/captura-ayuda-estados.test.mjs:2-3` comprueban vocabulario. `api/captura-paridad-clinica-api-70-casos.mjs` y `api/captura-paridad-siete-circuito.test.js` realizan recorridos, pero siete fuentes clínicas incompletas impiden afirmar 70 estados finales por casos reales. |
| 181 | P | `api/captura-ciclo.test.js:58` prueba base contra envío parcial/vuelta/historia inválida. Falta inserción directa de cancelación en entregada y transición no declarada con efectos de todas las válidas. |
| 182 | E | `unit/captura-estados.test.mjs:3` aserta precedencia de todas las fases; `api/captura-estados-circuito.test.js:37` prueba producción parcial real. |
| 183 | E | `api/captura-indicadores.test.js:36,41` aserta entrega parcial y prueba enviada sin cambio de estado/revisión, y retirada al regreso. |
| 184 | E | `api/captura-estados-circuito.test.js:36-37`, `unit/captura-estados.test.mjs:4` asertan estado y compromiso de cada trabajo sin ocultar el restante. |
| 185 | P | `api/captura-mensajes.test.js:73` prueba cierre de chat; `api/captura-repeticion.test.js:71` repetición de entregada. No hallé matriz de todos los comandos prohibidos (archivo/nota/prueba/fecha/exportación) y permitidos. |
| 186 | P | `api/captura-cancelacion-integrada.test.js:70` cubre terminada; `api/captura-estados-circuito.test.js:37` etapas; no hay evidencia de T01–T21 completos con dinero, producción e inventario. |
| 187 | P | `api/captura-estado-ui.test.js:11-12`, `unit/captura-estado-formulario.test.mjs:3-6` prueban capacidades de varias acciones. Falta matriz por cada estado y actor de §9.6. |
| 188 | P | `api/captura-estados-circuito.test.js:42`, `api/captura-duplicados.test.js:55`, `api/captura-mensajes.test.js:49` prueban filtros por contexto; falta matriz de §9.7 completa. |
| 189 | P | `api/captura-impresion.test.js:8-10` verifica registro solo al imprimir, identidad y ausencia de dinero; `unit/captura-hoja-produccion.test.mjs:4-5` dos hojas, urgencia y texto. Falta aserción exhaustiva de cada dato requerido/nombre congelado/avisos y caso en documento. |
| 190 | P | `api/captura-impresion.test.js:10` prueba documento clínica sin sección comercial y ledger inmutable; no encontré aserción de presupuesto con cotización, leyenda fiscal ni políticas de ambos usuarios. |
| 191 | P | `api/captura-cancelacion.test.js:25,27`, `unit/captura-estado-formulario.test.mjs:4` prueban catálogo/relación e historia; falta confirmar en UI el texto completo de consecuencias y supervivencia del otro trabajo. |
| 192 | P | `api/captura-cancelacion-integrada.test.js:37,48,56,70,73`, `api/captura-aceptacion-actualizacion.test.js:39` prueban cancelación de orden y varios bloqueos. Cancelación/retiro granular en producción y restauración de trabajo no están cubiertos íntegramente. |
| 193 | P | `api/captura-cancelacion-500.test.js:52`, `api/captura-cancelacion-avisos.test.js:41-44` prueban reserva cancelada y aviso; no encontré prueba conjunta de prueba enviada cerrada y sin saldo. |
| 194 | P | `api/captura-paridad-siete-circuito.test.js:114`, `api/captura-cancelacion-integrada.test.js:37` prueban 1300 histórico y economía sin importe/saldo; falta pago aplicado/aviso a Cobranza y descancelación. |
| 195 | P/X | `api/cancelacion-produccion.test.js:64,124,199`, `api/captura-cancelacion-integrada.test.js:37,48` cubren cancelación completa de orden con UP, reserva, destajo y logística. Trabajo individual con UP queda pendiente de contrato/coord. Inventarios (INV-10). |
| 196 | P | `api/captura-cancelacion.test.js:27` comprueba relación obligatoria; no encontré aserción de otra clínica rechazada y vínculo visible en ambas órdenes. |
| 197 | P | `api/captura-cancelacion.test.js:26`, `api/captura-cancelacion-integrada.test.js:70` prueban autoridad y terminada; falta rol delegado y reapertura en producción. |
| 198 | E | `api/captura-cancelacion.test.js:26` aserta filas cancelación+descancelación y estado restaurado, con ledger append-only. |
| 199 | P | `api/captura-catalogos-config.test.js:7-10`, `api/captura-repeticion.test.js:55` prueban catálogo/versiones y política; falta aserción exacta de estructura de los tres motivos y 409 de descancelación sin catálogo. |
| 200 | P | `api/captura-casos.test.js:8-9` verifica archivo por persona, estado intacto e historia; falta aviso posterior y ocultación de archivo de historia clínica en el mismo caso. |
| 201 | P | `api/captura-casos.test.js:8-9` aserta archivo/restauración; no hallé prueba de matriz clínica/independiente y rechazo tras aceptación. |
| 202 | P | `api/captura-repeticion.test.js:51,55,71` prueba autoridad, catálogo, nueva orden y original intacta; no hallé el escenario explícito de clínica 403 y laboratorio sin autoridad de captura del cliente. |
| 203 | P | `api/captura-repeticion.test.js:55,71`, `api/captura-paridad-siete-circuito.test.js:136`, `api/captura-paridad-k-financiera.test.js:78` prueban política/precio; faltan 0/1100/550 y 1150 por línea completos con leyenda. |
| 204 | P | `api/captura-repeticion.test.js:71`, `unit/captura-repeticion-formulario.test.mjs` prueban precarga y referencia; faltan fecha de llegada física y cambio de dentista misma/otra clínica asertados juntos. |
| 205 | P | `api/captura-repeticion.test.js:71` prueba orden nueva; `api/captura-paridad-siete-circuito.test.js:136` bloqueo sin catálogo. Falta Calidad: retrabajo vs repetición separados y cancelada excluida. |
| 206 | N | No encontré una prueba que cree no conformidad *después* de entrega, la enlace al trabajo original y luego la guarde en la repetición. Hay incumplimiento funcional: `apps/api/src/modulos/calidad.js:269` llama `unidadParaActualizar`, que rechaza `entregada` en `apps/api/src/dominio/flujo.js:33`. |
| 207 | P | `api/captura-estados-circuito.test.js:36-37` aserta dos trabajos y compromiso distinto; falta prueba conjunta de un comando único con desglose, pruebas, UP y fechas deseadas por trabajo. |
| 208 | P | `api/captura-casos.test.js` prueba archivo y agrupación; `unit/captura-casos.test.mjs` casos puros. Falta escenario completo con total 4900 visible según economía y cuatro rechazos/aceptaciones. |
| 209 | P | `api/captura-duplicados.test.js:41,51` prueba concurrencia, replay y dientes; no hallé 70 cero bloqueos, 71/73 h y días hábiles con zona horaria en un circuito. |
| 210 | P | `api/captura-duplicados.test.js:55`, `api/captura-duplicados-contexto-mixto.test.js:39,43` prueban no filtración y alcance; falta aserción completa de proyección lab/portal y marca visible solo lab. |
| 211 | P | `api/captura-duplicados.test.js:35` prueba ventana ausente; faltan juntas cancelada, borrador, presupuesto y archivada. |
| 212 | E | `api/captura-duplicados.test.js:41`, `api/captura-ordenes.test.js:32` asertan replay sin evento/aviso duplicado y misma orden. |
| 212b | P | `api/captura-duplicacion.test.js:37,48`, `api/captura-duplicacion-restante.test.js:48,54`, `unit/captura-duplicacion.test.mjs:3` comprueban proyección omitida, acceso, precio nuevo y duplicado; falta paridad completa de click desde ambos actores con todos los campos omitidos. |
| 213 | P | `api/captura-ordenes.test.js:24`, `api/captura-repeticion.test.js:62` prueban CAS y append-only de algunas tablas; falta UPDATE/DELETE de *todas* las familias enumeradas. |
| 214 | P | `api/captura-cancelacion-integrada.test.js:48` fuerza error y verifica rollback de UP/importe/historia/cargo; no encontré inyección de error *en auditoría* ni prueba de aviso poscommit para edición. |
| 215 | P | `api/captura-impresion.test.js:8-10`, `api/captura-casos.test.js:9`, `api/captura-aprobacion-historia.test.js:32,42` prueban historia y privacidad; falta matriz de eventos de §9.8 y legado `orden_enviada`. |
| 216 | P | `api/captura-aprobacion-avisos.test.js:32-43` prueba destinatarios y revocación; falta aserción de un solo aviso que liste dos trabajos y apagado por regla, sin canales externos. |
| 238 | P | `api/captura-mensajes.test.js:16,23,49,73,82` prueba hilo/contexto/cierre/borrador. Falta escenario simultáneo de cuatro actores con lectura cruzada y sin salida externa. |
| 239 | E | `api/captura-mensajes.test.js:10,23,43` aserta 2000/2001, espacios, idempotencia y autor; base append-only de mensajes se comprueba en el mismo módulo/migración. |
| 240 | P | `api/captura-mensajes.test.js:35,49` prueba lectura por persona y aviso contextual; `unit/captura-ayuda.test.mjs:21` explica lectura. Falta aserción de payload de aviso/evento sin texto para el escenario de dos por lado. |
| 217 | P | `api/captura-validacion-agregada.test.js:21`, `unit/captura-odontograma.test.mjs` prueban regla; falta prueba que compare *mismo texto* UI y API para puente sin pilar. |
| 218 | E | `api/captura-validacion-agregada.test.js:21,24,28` aserta tres errores simultáneos y cero escritura/replay. |
| 219 | E | `api/captura-motivos-r219.test.js:8-13` aserta lista V-107/V-109/V-108, aviso persistido/replay e imposibilidad de descartar silenciosamente. |
| 220 | P | `api/captura-cancelacion-500.test.js:42,51`, `api/captura-correccion-motivo.test.js:6`, `api/captura-ordenes.test.js:58`, `unit/captura-limites-500-restantes.test.mjs`, `tests/captura-motivos-longitud.e2e.mjs` comprueban varias longitudes, astrales y no truncar. Falta matriz automatizada máxima/+1 de *todos* los campos DP25 + texto clínico con pantalla/API/DB. |
| 221 | P | `api/captura-validacion-agregada.test.js:21` vacío; `unit/captura-textos.test.mjs` trim de bordes. Falta test API que aserte preservación de doble espacio interno exacto. |
| 222 | P | `api/captura-precios.test.js`, `unit/captura-cobro.test.mjs` prueban porcentajes/montos; falta prueba integrada del triple 1.5/30.12345/10.005 y ausencia de floats por contrato completo. |
| 223 | P | `api/captura-duplicados.test.js:55`, `api/captura-duplicados-contexto-mixto.test.js:43` prueban duplicado sin filtración; falta aserción de mensaje sin ventana según actor. |
| 224 | P | `unit/captura-deducciones.test.mjs` y UI `unit/captura-odontograma-ui.test.mjs` prueban varias deducciones; falta prueba DOM de *todos* los campos enumerados como no editables y origen visible. |
| 225 | P | `unit/captura-navegacion.test.mjs`, `tests/captura-salida-spa.e2e.mjs` prueban advertencia al salir; faltan Enter, Cancelar, Volver, cierre de pestaña y oferta de guardar borrador en un circuito real. |
| 226 | P | `unit/captura-acuse-envio.test.mjs`, `tests/captura-acuse-envio.e2e.mjs` comprueban acuse/folio; falta escenario de archivo fallido antes de mostrar éxito. |
| 227 | E | `unit/captura-ayuda.test.mjs:9-16` aserta tres mutaciones que deben fallar y referencias de guías; `unit/captura-ayuda-estados.test.mjs:2-3` verifica vocabulario. |
| 228 | E | `unit/captura-ayuda.test.mjs:26,32`, `unit/captura-ayuda-estados.test.mjs:4` asertan corpus publicado, sin eco del prompt ni contexto personal, y apagado del asistente. |

## Huecos implementables prioritarios

1. **CA-206**: faltan circuito y aserciones de no conformidad posterior a entrega vinculada a repetición. Es el hueco más nítido sin prueba directa.
2. **CA-169/170/171/207**: falta circuito de dos trabajos que conecte devolución granular, lista completa de faltantes, aceptación con fechas por trabajo y aviso único; la implementación tiene piezas dispersas.
3. **CA-161**: agregar rollback de alta de dos trabajos con archivo listado inexistente y aserciones de cero cabecera/trabajos/plan/elementos.
4. **CA-185/187/188/186**: matriz de estados y actores con comandos reales; hoy predominan pruebas de caminos individuales.
5. **CA-190/215/216/240**: documentos, historia y avisos tienen evidencia fragmentada; falta comprobar payload exacto y no filtración en escenarios completos.

## Dependencias ajenas al test

- **CA-175/178/195**: cambio material en curso, esquema de demanda de Inventarios (DEC-CAP-88) y cancelación de trabajo individual con UP exigen decisión/contrato intermodular; no declarar completos por pruebas de cancelación de orden.
- **CA-180**: el recorrido de 70 estados finales depende de siete fuentes clínicas aún incompletas; las pruebas existentes verifican 63 casos completos y siete rechazos honestos.
- **CA-143**, fuera de este rango, requiere circuito físico de salida y retorno de prueba; afecta la entrega total de la SPEC.
