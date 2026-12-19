# ERP · Pendientes reconciliados: qué falta y en qué orden

**Fecha:** 2026-10-03 (fase 4, solo documentación: no se cambió código, no se publicó nada ni se borró ninguna base).
**Fuentes reconciliadas:**
- `docs/ERP-MATRIZ-COBERTURA.md`;
- `docs/ERP-DECISIONES-PENDIENTES.md`;
- el código del árbol principal;
- los requisitos ya aprobados:
  - SPEC-02 §9.1 y sus actualizaciones v0.5 y v0.6, confirmadas por David;
  - ACC-01…07 y O-2 D1–D7;
  - la regla de recepción de lotes de `016`;
  - las dos decisiones de esta conversación (cargo de CxC al aprobar; portal solo interno);
  - las reglas de `AGENTS.md`.

**Ninguna decisión queda aprobada aquí.** Las recomendaciones son propuestas del análisis. *(Aclaración del 2026-10-09,
H-57: esa frase vale para la fase 4. Lo que David decidió después lo registra `ERP-DECISIONES-PENDIENTES.md` con «Decidida
por David» y su fecha; lo aceptado por su autorización previa lleva «Aceptada por autorización previa de David». §11 y
§13 de este documento resumen lo construido.)*

## 0. Cómo se clasificó

| Clase | Criterio | Qué hace falta |
|---|---|---|
| **Defecto** | El código contradice un requisito aprobado, una regla del repositorio o una regla que el propio sistema ya define (p. ej., el permiso que exige una acción) | Corregir |
| **Requerida sin implementar** | La pide un requisito aprobado o una función del prototipo, y su comportamiento está definido (en el requisito o en el propio control) | Implementar |
| **Decisión indispensable** | Ninguna fuente define el comportamiento y la respuesta cambia negocio, seguridad o modelo de datos | Su respuesta |
| **Configuración con valores de ejemplo** | La función existe y se edita en Configuración; faltan los valores reales o confirmar el actual | Cargar o confirmar valores |
| **Opcional o alcance por confirmar** | Mejora sin requisito, o exclusión sin acuerdo documentado | Confirmar si entra |

Dos reglas aplicadas en todo el documento:

1. **Una marca «pendiente» no cuenta como función hecha.** Si un ajuste no tiene efecto, la función que ese ajuste controla se clasifica por lo que falta.
2. **«Requiere decisión» no aplaza lo que ya está definido.** Por eso varias fichas de `ERP-DECISIONES-PENDIENTES.md` pasan aquí a defecto o a implementación (sección 1.2).

## 1. Cuánto falta realmente

### 1.1 Resumen

| Clase | Cuántos | Materiales | Dónde |
|---|---|---|---|
| Defectos | 5; **ninguno abierto** (más los de la auditoría de Inventarios: DEF-INV-07 y 09 corregidos el 2026-10-04 con sus decisiones; quedan partes que esperan decisión, ver `ERP-AUDITORIA-INVENTARIOS-SEGUIMIENTO.md`) | DEF-01 y DEF-02, **corregidos en el bloque A**; DEF-04 y DEF-05 en el G; DEF-INV en §10.4 | §2, §6, §7 y §10 |
| Requerida sin implementar | 8; ninguna pendiente (IMP-03 se hizo el 2026-10-05 con el bloque D, §11.18) | IMP-05 en el bloque A; IMP-01, 02, 04, 06, 07 y 08 en los bloques B a G | §2, §6 y §7 |
| Decisiones indispensables | 5 decisiones prioritarias (agrupan 21 fichas) + 15 posteriores, más la parte aún abierta de ORD-02 (P7) y de FIN-01 (bloquear), la compatibilidad de rutas (bloque D, con la brecha BRE-01) quedó decidida y construida el 2026-10-05 (opción c, §11.18); el material surtido al corregir ya tiene política aprobada (INV-10, §9) y las decisiones de la autorización de construcción (§10); quedan los datos operativos por material (criterios reales y conversiones) y las DEC-INV de la auditoría | todas | §4, §2, §7, §9 y §10 |
| Configuración con valores de ejemplo | 29 fichas [C] + 13 fichas [M] que son configuración o confirmación | — | `ERP-DECISIONES-PENDIENTES.md` |
| Opcionales y alcance por confirmar | 42 fichas [O] + 7 fichas [M] + exclusiones E-01 a E-16 | — | `ERP-DECISIONES-PENDIENTES.md` §5 |

En la matriz, al separar las funciones que algunas filas agrupaban, aparecen 26 filas nuevas (175 → 201). La
reconciliación pasó dos filas verificadas a «defecto» («Participación desde el avance del tablero» y «Unidades
abiertas»). El bloque A las devolvió a verificadas y cerró el aviso de tope de crédito, y los bloques B a G cerraron las
10 filas sin implementar y los 2 defectos menores. Con los pendientes técnicos, la política de materiales y la autorización
de construcción de Inventarios (§8 a §10), hay 219 filas: 188 verificadas, 1 parcial (bloque D, detenido), 13 pendientes de
decisión y ningún defecto. El recuento completo está al inicio de `ERP-MATRIZ-COBERTURA.md`.

### 1.2 Reclasificación de las 133 fichas de decisión

| Destino | Fichas |
|---|---|
| Decisiones prioritarias (§4) | DEC-1: RUT-01, RUT-02, RUT-03, RUT-04, RUT-05 y RUT-07 · DEC-2: CLI-01 a CLI-05 · DEC-3: DES-03, DES-07, DES-08 (a) y CAL-01 · DEC-4: EQU-01 a EQU-04 · DEC-5: DES-01, INT-02 y TRV-01 (a) **Decidido por David el 2026-11-30, DV-1130-08 (docs/DECISIONES-DISCREPANCIAS-SPEC.md): un equipo bloqueado impide que entren piezas a su estación y un supervisor (`produccion.supervisar`) puede forzar el paso con un motivo en la bitácora; construido el 2026-12-01.** |
| Decisiones posteriores | TRV-03, TRV-04, TRV-05 (retención y disociación), ORD-01, ORD-02 (P7: trabajo en curso), DES-06, DES-10, INV-02, FIN-01 (bloquear o no), FIN-03, FIN-04, FIN-13, INT-17, LOG-01, LOG-03, LOG-04, DEN-03 |
| Defectos (no necesitan decisión) | DES-08 (b) → DEF-01 · INV-03 → DEF-02 · INT-20 → DEF-05 |
| Implementación con comportamiento definido | CFG-01 → IMP-04 · ORD-02 (cambios administrativos de fechas, SPEC-02 v0.6) → IMP-02 · FIN-01 (el aviso que ya define el ajuste) → IMP-05 · LOG-17 → IMP-08 |
| Configuración o confirmación del comportamiento actual | TRV-01 (asignación de roles), RUT-06, DES-02, DES-04, DES-05, DES-09, INV-01, FIN-02, FIN-09, FIN-16, INT-03, LOG-02, DEN-02 y las 29 fichas [C] |
| Opcionales o alcance por confirmar | TRV-02, INV-04, FIN-05, FIN-11, FIN-14, FIN-15, DEN-01 y las demás fichas [O] |
| Captura de orden (DEC-CAP, 112 fichas, `ERP-DECISIONES-PENDIENTES.md` §4.12) | Todas resueltas por David (2026-10-04 y 2026-10-05); nada que responder primero. DEN-01 y E-04 quedan resueltas para la captura (DEC-CAP-40) y E-01 entra (DEC-CAP-44). Lo que la captura pide a otros módulos está en `docs/specs/SPEC-CAPTURA-ORDEN.md` §14.12; siguen abiertas fuera de la captura CLI-03, CLI-04, CLI-05 y TRV-05, ORD-02, DEC-1, DEC-3, TRV-04 y E-11, D1 y D2; el esquema nuevo del evento de la demanda (DEC-CAP-88) es un pedido a Inventarios |

Pendientes que **no estaban** en el documento de decisiones y salen de esta reconciliación con el código:
- IMP-01 (corregir y reenviar órdenes devueltas);
- IMP-03 (ajustar línea o ruta por trabajo);
- IMP-06 (aviso «Saldo vencido» sin planificador);
- IMP-07 (efectos de configuración definidos);
- DEF-03 (marca inexacta del aviso de crédito);
- DEF-04 (inicio de semana ignorado en Producción).

## 2. Tabla resumida de pendientes materiales

Orden: defectos, después funcionalidad requerida y al final decisiones. La evidencia se cita con rutas relativas a
`production-board-v2/`.

| ID | Clase | Función afectada (fila de la matriz) | Comportamiento actual | Consecuencia | Evidencia | Siguiente acción |
|---|---|---|---|---|---|---|
| DEF-01 | Defecto | «Participación desde el avance del tablero» | El comando de avance acepta `participacion` con solo `produccion.operar`. Registrar la misma participación en Destajo exige `destajo.registrar` | Quien opera el flujo puede declarar una participación pagable por la API sin el permiso de destajo | `apps/api/src/modulos/produccion.js:285` (`permissions: OPERAR`); `apps/api/migrations/025_destajo.sql:293-335`; prueba `destajo.test.js` «registro posterior de una visita sin participación: validaciones, idempotencia y permisos» | Exigir `destajo.registrar` cuando el avance trae `participacion` (403, nada escrito). Regla aprobada: ACC-07, permiso explícito por acción. **Hecho en el bloque A (§6)** |
| DEF-02 | Defecto | «Unidades abiertas (atribución por piezas, remanente como merma)» | Cerrar una unidad abierta registra el remanente como merma con `inventario.surtir` o `produccion.operar`. Registrar una merma exige `inventario.ajustar` | Un técnico puede dar de baja existencias (y valor) sin el permiso de ajuste | `apps/api/src/modulos/inventarios/operaciones.js:16-17,197,658`; interfaz `apps/web/src/components/inventarios/UnidadesRendimiento.jsx:166,272`; la prueba «unidad abierta: …remanente como merma al cerrar» cierra con Almacén, sin cubrir al técnico | Remanente > 0 exige `inventario.ajustar` (403); sin remanente basta el permiso actual. **Hecho en el bloque A (§6)** |
| IMP-01 | Requerida | «Revisar: requiere corrección» (la devolución funciona; nueva fila «Corregir y reenviar…») | La orden devuelta no tiene salida: no hay comando para corregir la captura ni para reenviarla, y nada la regresa a revisión | Órdenes atascadas; se corrigen fuera del sistema o se duplican (la original queda en «requiere corrección») | `apps/api/src/orders.js:12,83,105` (solo crear y leer); `apps/api/src/modulos/tablero-ordenes.js:165-180`; SPEC-02 §9.5 (3) y §9.5.2 «Correcciones de trabajos» | Implementar la corrección por trabajo (aumenta su revisión, invalida solo su conformidad, exige nueva revisión) con permiso de captura (ACC-01). **Hecho en el bloque B (§7)** |
| IMP-02 | Requerida | Nueva fila «Cambio controlado de fecha solicitada, de recepción e instrucciones comunes (SPEC-02 v0.6)» | Solo se cambian prioridad, fecha compromiso y sede. La fecha solicitada, la de recepción y las instrucciones comunes no se pueden cambiar | No se cumple lo confirmado en SPEC-02 v0.6 («se permiten cambios controlados de fechas e instrucciones con trazabilidad y evaluación de impacto») | `apps/api/src/modulos/tablero-ordenes.js:291-294`; SPEC-02 v0.6 y §9.5.2 «Fechas e instrucciones comprendidas» | Implementar ya los cambios administrativos de fechas. Los que alteran fabricación necesitan DEC-2 (el laboratorio no ve instrucciones) y P7 (trabajo en curso). **Fechas: hecho en el bloque C (§7)** |
| IMP-03 | Requerida | Nueva fila «Ajustar línea o ruta de un trabajo al revisar o incorporar» | La API acepta `rutas` por trabajo al aprobar o incorporar (con `ordenes.revisar`); la interfaz no lo ofrece y solo avisa «sin ruta» | La persona autorizada no puede ajustar la ruta propuesta por el catálogo, como confirma SPEC-02 §9.1 | `apps/api/src/modulos/tablero-ordenes.js:188,244-262`; prueba `rutas.test.js` «rutas: alta con borrador, edición de nodos, validación, publicación y versionado» | Selector de ruta publicada por trabajo en el diálogo de revisión. **Detenido en el bloque D (§7): SPEC-02 §9.4 exige validar compatibilidad variante–línea–ruta y no hay catálogo que la defina.** **Hecho el 2026-10-05 (opción c, §11.18): selector por trabajo con las alternas que declara el laboratorio y motivo** |
| BRE-01 | Brecha (pendiente de decisión) | Nueva fila «Validar compatibilidad variante–línea–ruta y exigir motivo al aprobar o incorporar con `rutas` (API)» | La API de aprobación e incorporación acepta cualquier ruta publicada y activa en `rutas`, sin validar que sea compatible con la variante y la línea, sin motivo y sin auditar la asignación original y la efectiva | Con `ordenes.revisar` se puede mandar a fabricar un trabajo por una ruta que no le corresponde, sin rastro de por qué | `apps/api/src/modulos/tablero-ordenes.js` (función `incorporar`); `apps/api/src/dominio/flujo.js` (`incorporarTrabajos`); SPEC-02 §9.4 «Ajuste autorizado» | Definir qué rutas son compatibles (pregunta del bloque D, §7); con esa definición, validar, exigir motivo, auditar y ofrecer el selector (IMP-03). **Cerrada el 2026-10-05 (opción c, §11.18)** |
| VAL-MAT | Validación operativa (política aprobada) | Filas «Material entregado…» de Inventarios | Política aprobada e implementada (§9). Sin criterios de reutilización configurados: nada se conserva y todo lo devuelto queda retenido sin poder liberarse | Material útil queda detenido hasta definir criterios | `apps/api/src/ajustes/inventarios.js` (`inventario.reutilizacion`); `docs/ERP-DECISIONES-PENDIENTES.md` INV-10 | Definir criterios y métodos de medición por material o familia, designar responsables y decidir qué pasa con lo no apto (INV-10, preguntas 1 a 5) |
| IMP-04 | Requerida | «Importar precios desde Excel; eliminar precio» → nueva fila «Retirar un precio de una lista» | No se puede quitar un precio (el prototipo lo borraba en local) | Precios obsoletos siguen cotizando | `apps/api/migrations/021_clientes.sql:20-27`; `apps/api/src/dominio/ordenes.js:31-51` | Retiro lógico con motivo y auditoría (no se borra: política del repositorio). Un precio retirado se trata como faltante, con el importe manual y motivo que ya existen (antes CFG-01). **Hecho en el bloque E (§7)** |
| IMP-05 | Requerida (+ DEF-03) | Nueva fila «Aviso de tope de crédito al revisar» | El ajuste `avisar_tope_credito` dice «Avisa si una orden excede el tope de crédito»: la API de cotización ya entrega saldo, límite y política, pero el diálogo de revisión no avisa. Solo Finanzas › CxC marca «excede límite». La marca «pendiente» del ajuste afirma que ningún proceso lo aplica, y es falsa | Se aprueban órdenes de clientes sobre su límite sin que el revisor lo vea | `apps/api/src/modulos/tablero-ordenes.js:135-160`; `apps/api/src/modulos/finanzas.js:196-197`; `apps/web/src/components/configuracion/estructura.js:662` | Aviso no bloqueante en la revisión, solo para quien tiene economía (convención actual) y corrección de la marca. Bloquear sigue siendo decisión (FIN-01). **Hecho en el bloque A (§6)** |
| IMP-06 | Requerida | «Reglas de aviso y auditoría» → nueva fila «Aviso de saldo vencido (regla «Saldo vencido»)» | La regla «Saldo vencido» se configura, pero nadie la emite | Cobranza no se entera por el panel | Semilla `apps/api/src/semillas/010_base_erp.js:106`; `tests/configuracion-formularios.test.mjs` «avisos: las reglas configurables que ningún código…» | Evaluación bajo demanda, como Logística («Evaluar y avisar») y Equipos (al abrir Alertas). El vencimiento ya está acordado (fecha del cargo + días de crédito). Un planificador automático es TRV-03. **Hecho en el bloque F (§7)** |
| DEC-1 | Decisión | «Tipos de nodo opcional/condicional/paralelo/decisión» | Todos se recorren en secuencia | Pasos no realizados que quedan pagables; consumo ofrecido de material no usado; fechas sobrestimadas | §4 | Decidir (§4) |
| DEC-2 | Decisión | «Detalle clínico» | Nadie del laboratorio lo ve; el CSV con nombre de paciente lo descarga cualquiera con `ordenes.leer` | Fabricación sin datos en el sistema y exposición masiva de nombres | §4 | Decidir (§4) |
| DEC-3 | Decisión | «Participación desde el avance…», «Detalle por UP…», «No conformidades» | Las repeticiones se pagan completas (regla inactiva de ejemplo) y la imputabilidad es manual | Se puede pagar dos veces un error propio | §4 | Decidir (§4) |
| DEC-4 | Decisión **construida (2026-12-01, rama feat/dec4-bloqueo-forzar)** | «Bloqueo que impide avanzar UP en el tablero» | Antes el bloqueo solo informaba; ahora impide la entrada (409 `ESTACION_BLOQUEADA`) en las estaciones configuradas como «Detiene» (ajuste por estación, migración 239; DV-1201-02) y `produccion.supervisar` fuerza con motivo | Se trabaja con un equipo fuera de servicio sin aviso | §4 | Decidir (§4) **Decidido por David el 2026-11-30, DV-1130-08 (docs/DECISIONES-DISCREPANCIAS-SPEC.md): un equipo bloqueado impide que entren piezas a su estación y un supervisor (`produccion.supervisar`) puede forzar el paso con un motivo en la bitácora; construido el 2026-12-01.** |
| DEC-5 | Decisión | «Vista «mis participaciones» del técnico», «Productividad por estación y por empleado» | Decidida y construida el 2026-10-05 (§11.23): rol «Pagos y costos», de fábrica solo en Recepción; el administrador lo asigna por usuario —**Cambió el 2026-12-08 (David):** ya no viene en Recepción; de fábrica nadie lo tiene y el administrador lo asigna por usuario (`docs/DECISIONES-DISCREPANCIAS-SPEC.md`).  | — | §4, §11.23 | Hecho; sigue abierta la vista del técnico (DES-01) |
| TRV-05 | Decisión posterior | «Exportar» (retención y disociación) | Los ajustes de privacidad no se aplican (rotulados como pendientes) | Riesgo legal con datos reales | `apps/api/src/ajustes/base.js:80` | Criterio legal. La exportación con nombre de paciente entra en DEC-2 |
| INV-02 | Decisión posterior | «Números de serie y artículos sin caducidad» (fila separada) | Todo lote exige vencimiento conocido (decisión confirmada 2026-09-27) | Si hay artículos no perecederos, habría que inventar fechas al recibirlos | `apps/api/migrations/016_material_reception.sql:2-5,36-43` | Preguntar si existen esos artículos; si existen, tipo «sin caducidad» explícito |
| ORD-02 (P7) | Decisión posterior | Nueva fila de cambios controlados (parte productiva) | No hay cambios de instrucciones | Un cambio de indicaciones con la UP en curso no tiene camino | SPEC-02 §9.5.2 «Límite operativo pendiente P7» | Decidir P7 después de DEC-2 |
| TRV-03 | Decisión posterior | Alertas de Logística y Equipos; aviso de saldo vencido | Todo se evalúa a mano o al abrir pantallas | Avisos que dependen de que alguien revise | `apps/api/src/dispatcher.js:78-81`; AGENTS.md | Autorizar o no un planificador interno. **Construido por AUD-100 (2026-10-08, §13.14.1):** planificador interno apagado de fábrica; el laboratorio lo enciende y fija la frecuencia en Configuración |
| TRV-04 | Decisión posterior | Nueva fila «Crear la cuenta del invitado en el proveedor de identidad» | La invitación registra la intención; la cuenta se crea a mano en Keycloak | Altas lentas; sin segundo factor | `apps/api/migrations/020_administracion_accesos.sql:10-11` | Quién opera Keycloak; 2FA por rol |
| LOG-04 | Decisión posterior | «Recepción · salida: acuses» | Un bulto devuelto regresa el envío a «abierta»; no hay vínculo con Calidad | Un rechazo clínico no genera NC ni regreso de la UP | Informe Logística 2 §6 | Destino de cada motivo de devolución |
| LOG-01 | Decisión posterior | «Mensajero…», «Caja» | El mensajero declara lo recibido; Finanzas confirma con segregación | Sin importe a cobrar fijado por Finanzas | Informe Logística §6 | Quién fija el cobro y qué ve el mensajero |
| DEN-03 | Decisión posterior | «Fichas y edición» de clientes | Crédito, límite y lista de precios se editan en Dentistas con permiso de economía | Condiciones comerciales editables fuera de Finanzas | `apps/api/src/modulos/dentistas.js:700-701` | Dueño de las condiciones comerciales |
| FIN-01 (bloqueo) | Decisión posterior | «Revisar: aprobar» | No bloquea por límite de crédito | — (IMP-05 cubre el aviso) | `apps/api/src/modulos/tablero-ordenes.js:204-212` | Decidir solo si se quiere bloquear o pedir autorización |
| ORD-01 | Decisión posterior | «Revisar: aprobar» | Se aprueba sin mínimos por variante | Órdenes incompletas pasan a producción | SPEC-03 §12 | Requiere criterios clínicos del laboratorio (AGENTS.md) |
| DES-06, DES-10, FIN-03, FIN-04, FIN-13, INT-17, LOG-03 | Decisiones posteriores | Nómina, cobranza, rentabilidad, eficiencia, mensajeros | Ver cada ficha | Menor urgencia: hoy no producen datos incorrectos | `ERP-DECISIONES-PENDIENTES.md` | Decidir cuando se aborde cada función |

Pendientes menores (no materiales):
- **DEF-03:** la marca «pendiente» de `avisar_tope_credito` es inexacta (se corrige con IMP-05).
- **DEF-04 (corregido en el bloque G, §7):** Producción calculaba la utilización semanal de lunes a domingo (`apps/web/src/lib/operacion.js:196-200`) e ignora `laboratorio.operacion.dia_inicio_semana`, que Inteligencia sí aplica.
- **DEF-05 (antes INT-20; corregido en el bloque G, §7):** valores supuestos en código cuando falta configuración: riesgo de entrega 18 h e incumplimiento 6 h (`apps/web/src/lib/flow.js:137,544`), 5 días hábiles, pesos y umbrales de saturación, y el factor ½ del costo de retraso. Contradice AGENTS.md («no crear reglas … comerciales … sin información confirmada»); lo coherente es «configuración pendiente».
- **IMP-07 (hecho en el bloque G, §7):** efectos de configuración definidos sin implementar. Comportamiento definido por el propio control:
  - nombre del laboratorio en la cabecera (`apps/web/src/components/layout/ContextualSidebar.jsx:69` muestra «LAB INOVATECH» fijo);
  - colores y tipografía de la marca (prioridad baja);
  - «Mostrar entregadas en el tablero»;
  - «Ventana de entrega preferida» como sugerencia al consolidar;
  - «Aceptar doctores sin clínica» en el alta de dentistas.
- **IMP-08 (antes LOG-17; hecho en el bloque G, §7):** si la configuración no permite entregas parciales, el diálogo debe impedir desmarcar bultos (hoy lo rechaza el servidor con 409).

## 3. Filas de la matriz que agrupaban funciones incompletas

| Fila (texto) | Funciones que contenía | Estado real tras separar |
|---|---|---|
| «Revisar: requiere corrección» | Devolver con observaciones · corregir y reenviar | Verificado · **verificado en el bloque B** (IMP-01) |
| «Revisar: aprobar» | Aprobar con cargo · ajustar ruta por trabajo · aviso de tope de crédito | Verificado · verificado el 2026-10-05 con el bloque D, opción c (IMP-03, §11.18; antes parcial) · verificado en el bloque A (IMP-05) |
| «Cambiar datos con motivo» | Prioridad, fecha compromiso y sede · fechas solicitada y de recepción e instrucciones (SPEC-02 v0.6) | Verificado · fechas **verificadas en el bloque C** (IMP-02); instrucciones y parte productiva, en DEC-2 y P7 |
| «Participación desde el avance del tablero» | Materializar la participación · permiso para declararla | Funciona · **defecto** (DEF-01); capturarla en la interfaz es DEC-3 |
| «Unidades abiertas» | Abrir y atribuir · cerrar con remanente como merma | Verificado · **defecto** de permiso (DEF-02) |
| «Ámbitos de configuración» | El mecanismo (formulario, versiones, restaurar) · el efecto de cada ajuste | Mecanismo verificado · efectos reconciliados en la sección nueva «Efectos de configuración» de la matriz (18 filas) |
| «Reglas de aviso y auditoría» | Configurar reglas · emitir «Saldo vencido» | Verificado · **verificado en el bloque F** (IMP-06) |
| «Usuarios: lista, invitar/cancelar…» | Registrar la invitación · crear la cuenta en el proveedor de identidad | Verificado · **pendiente de decisión** (TRV-04) |
| «Alta de clínica (asistente) y de doctor» | Alta · respetar «Aceptar doctores sin clínica» | Verificado · **verificado en el bloque G** (IMP-07) |
| «Importar precios desde Excel; eliminar precio» (nombre anterior; hoy dos filas) | Retirar precio · importar | **Verificado en el bloque E** (IMP-04) · importar: no se construye (E-12 decidido, David, 2026-12-10) |
| «Envío de OC por correo, aviso externo de recall, números de serie» (nombre anterior; hoy dos filas) | Series y artículos sin caducidad · correo de OC y recall externo | Pendiente de decisión (INV-02) · alcance por confirmar (E-13) |
| «Detalle clínico» | Estructurado · texto libre · archivos clínicos · dónde se muestra · nombre del paciente | Pendiente de decisión: una sola decisión (DEC-2) que cubre CLI-01 a CLI-05 |
| «Tipos de nodo opcional/condicional/paralelo/decisión» | Cuatro semánticas distintas + publicación | Pendiente de decisión (DEC-1, con siete conceptos a distinguir) |
| «Bloqueo que impide avanzar UP en el tablero» | Efecto del bloqueo · alcance · quién reporta · excepción | Pendiente de decisión (DEC-4) **Decidido por David el 2026-11-30, DV-1130-08 (docs/DECISIONES-DISCREPANCIAS-SPEC.md): un equipo bloqueado impide que entren piezas a su estación y un supervisor (`produccion.supervisar`) puede forzar el paso con un motivo en la bitácora; construido el 2026-12-01.** |

## 4. Las 5 decisiones que conviene resolver primero

Prioridad: integridad de datos, permisos, fabricación y pagos. Ninguna está aprobada. Cada recomendación es del análisis.

### DEC-1 · Qué significa cada tipo de paso de una ruta (RUT-01 a RUT-05 y RUT-07)

**Pregunta:** algunos pasos de las rutas están marcados «opcional», «condicional», «paralelo» o «decisión». Hoy el sistema
los trata igual que los obligatorios: la pieza pasa por cada uno, en orden. ¿Qué debe hacer con cada tipo?

**Ejemplo operativo.** Corona de zirconio (R-FIJA-001): fresado → «Sinterizado» (paralelo, 90 min) → «Caracterización
estética» (condicional) → verificación → Calidad → Entrega.
- Para una corona monolítica sin maquillaje, el técnico tiene que «completar» la caracterización aunque no la haga. Eso
  deja una visita pagable y el sistema le ofrece consumir colorante. La alternativa es pedir a supervisión que la adelante,
  y queda registrada como excepción.
- El sinterizado suma 90 min más la espera de la estación a la fecha estimada, como si una persona estuviera ocupada.

**Conceptos que hay que separar.** El prototipo solo guardaba una lista ordenada con una etiqueta por paso: sin destinos,
condiciones ni puntos de unión (`lab-inovatech/production-board-v2/apps/web/src/data/rutas.js:1-36`). Por eso «paralelo»
no dice con qué corre a la vez.

| Concepto | Qué significa | Qué hay que definir | Hoy |
|---|---|---|---|
| Paso opcional | Una persona decide omitirlo | Quién lo omite, con qué motivo y qué pasa con el pago, el material y la fecha | Se recorre; omitir = «Adelantar» (supervisión, excepción) |
| Paso condicional | Se hace o no según un dato del trabajo (p. ej., «se pidió caracterización») | La condición exacta y el dato del que sale, que hoy el laboratorio no ve (DEC-2) | Igual que opcional |
| Bifurcación («decisión») | El camino siguiente depende de un resultado: prueba aprobada → sigue; ajuste → vuelve a fundición | Resultados posibles y destino de cada uno, quién registra el resultado, y si la prueba sale a la clínica (ACC-06) | Se completa como cualquier paso; el ajuste se registra como regreso manual |
| Ejecución paralela | La misma unidad, o partes de ella, avanzan por dos pasos a la vez en estaciones distintas | Qué ramas, qué viaja por cada una y cómo se cuentan Calidad, destajo y capacidad | No existe: una UP ocupa un paso y una estación (`apps/api/migrations/022_flujo.sql`) |
| Sincronización (unión) | El punto que espera a que terminen todas las ramas paralelas; sin ella, «paralelo» no tiene fin | Qué paso espera a cuáles | No existe |
| Tiempo desatendido | El paso dura por máquina (horno) sin ocupar a una persona; la pieza sigue en ese paso, en secuencia | Minutos de máquina frente a minutos de persona por paso | Se suma como tiempo de persona más espera |
| Lote | Varias unidades comparten un ciclo de máquina (el horno sinteriza varias coronas juntas) | Capacidad por ciclo y si una unidad espera a completar el lote | No existe; la capacidad es por unidad |

**Tiempo desatendido y lote no son ejecución paralela.** Una pieza en el horno sigue en un solo paso; lo que cambia es la
ocupación de personas y máquinas, no el camino de la ruta. La ejecución paralela, en cambio, exige que una unidad esté en
dos pasos a la vez y una sincronización para continuar. Cada interpretación de «paralelo» lleva a una implementación
distinta.

**Opciones y consecuencias:**
- **A. Secuencia, como hoy:** sin desarrollo, pero siguen las visitas falsas pagables, el consumo ofrecido de material no
  usado y las fechas sobrestimadas.
- **B. Interino:** no publicar rutas con tipos distintos de «obligatorio» hasta definirlos; las alternativas se modelan
  como rutas distintas. Elimina el riesgo sin perder datos, pero obliga a rehacer 4 de las 7 rutas de ejemplo.
- **C. Opcional y condicional como «omitir con motivo»** (por quien opera o por supervisión): evento propio, sin pago,
  libera el material del paso y no exige justificarlo en Calidad. Código y migración; no inventa reglas clínicas.
- **D. Condición automática:** requiere reglas clínicas confirmadas y la lectura del detalle (DEC-2). Es el mayor riesgo de
  inventar reglas.
- **E. Bifurcación con resultados definidos por paso:** código y migración; requiere que el laboratorio liste los
  resultados.
- **F. Paralelo real con sincronización:** cambia el modelo de la UP, el tablero, Calidad, destajo y capacidad. Es la
  opción más costosa.
- **G. Tiempo de máquina como atributo del paso:** cambia capacidad y fecha estimada, no el flujo. Código y probablemente
  una columna nueva en el nodo.
- **H. Capacidad por lote:** código y migración.

**Recomendación (no aprobada):**
- Ahora, B.
- Levantar con el laboratorio, ruta por ruta, qué significa cada etiqueta y qué pasos no siempre aplican (RUT-06).
- Después, según las respuestas:
  - C para pasos que una persona decide omitir;
  - E solo con la lista de resultados;
  - G si «paralelo» resulta ser tiempo de horno;
  - H si el horno se carga por lotes;
  - F solo si una variante fabrica partes a la vez y luego las une.
- RUT-07: no publicar rutas con trabajo entre Calidad y Entrega, o exigir una nueva inspección.
- **Razón:** B elimina ya los pagos, consumos y excepciones por pasos que no ocurren, y las demás opciones se eligen con
  datos del laboratorio, sin inventar reglas.

**Qué desbloquea:**
- la regla de publicación (RUT-05);
- la omisión controlada (evento, destajo, material, Calidad y fecha estimada);
- los resultados de prueba y su ciclo con Logística;
- el paralelismo con sincronización;
- el tiempo de máquina y los lotes en capacidad y fechas;
- la regla de pago de pasos no realizados (DEC-3).

### DEC-2 · Datos del paciente: quién del laboratorio ve el detalle clínico, los archivos clínicos y el nombre en exportaciones (CLI-01 a CLI-05 y la exportación de TRV-05)

**Pregunta:** ¿el técnico que fabrica una corona debe ver en el sistema qué diente, qué color y qué indicaciones pidió el
dentista? ¿Quién puede descargar listados con el nombre del paciente?

**Ejemplo operativo.** Un ceramista recibe «UP-1 · Corona de zirconio» del Dr. Camacho.
- El sistema no le muestra diente ni color: los consulta en papel o por mensaje, sin control.
- Ese mismo técnico puede descargar el CSV de hasta 20 000 órdenes con el nombre de cada paciente.
- También puede abrir los escaneos o fotos que se hayan subido como «operacional».

**Hoy:**
- Solo el dentista solicitante lee el detalle (O-2 D1–D7; D5 negó la lectura interna «en este corte»). El ERP responde
  `pending_read_policy`.
- Las instrucciones se excluyen de toda proyección (SPEC-02 §9.1.1).
- Los archivos no tienen una clase «clínica».
- El CSV lleva el nombre del paciente para cualquiera con `ordenes.leer`.

**Opciones y consecuencias:**
- **A. Sin lectura interna, como hoy:** máxima privacidad, pero la fabricación depende de canales paralelos sin control ni
  bitácora.
- **B. Lectura con permiso explícito para quienes fabrican o inspeccionan** (técnico, coordinación y calidad):
  - solo los campos estructurados ya aprobados para el dentista (D4);
  - en el detalle de orden o de UP y en la inspección, nunca en listados ni CSV;
  - con bitácora de lecturas.
  Código y migración; reutiliza la proyección aprobada.
- **C. B más las instrucciones de texto libre**, una vez clasificadas (separar lo técnico de importes y datos personales).
- **D. Solo quien tiene la UP en su estación:** mínimo privilegio estricto; requiere un modelo de asignación.
- **Exportación:**
  - (i) nombre para todos, como hoy;
  - (ii) sin nombre salvo permiso explícito;
  - (iii) solo folio.
- **Archivos:** una clase «clínica» con la misma regla que el detalle, o no subir archivos clínicos al ERP.

**Recomendación (no aprobada):**
- B, con bitácora de lecturas y la clase «clínica» para archivos.
- El nombre del paciente fuera del CSV salvo permiso explícito.
- C en una segunda etapa.
- **Razón:** mínimo privilegio y reutiliza lo aprobado (D4) sin tocar D1–D7. Además, cierra la exposición masiva del CSV.

**Qué desbloquea:**
- lectura interna del detalle y bitácora (CLI-01 y CLI-04);
- clase de archivo clínica (CLI-03);
- permiso de exportación;
- condiciones automáticas de ruta (DEC-1 D);
- la evaluación de cambios de instrucciones por el laboratorio (parte productiva de IMP-02 y P7);
- los mínimos por variante (ORD-01).

### DEC-3 · Qué visitas de destajo se pagan y quién las declara (DES-03, DES-07, DES-08 (a) y CAL-01)

> **D27 (David, 2026-10-05):** el destajo de los pasos ya hechos de una unidad cancelada se paga normal (§11.22). Sigue
> abierta la parte de las visitas repetidas.

**Pregunta:** cuando una pieza vuelve a pasar por el mismo paso (por regreso, retrabajo o prueba no aprobada), ¿la segunda
visita se paga completa, se paga menos, no se paga o se descuenta? ¿La participación se declara al completar el paso o
después en Destajo?

**Ejemplo operativo.** UP-12 sale de Cerámica; Calidad la rechaza por color y la regresa a Cerámica, y el mismo ceramista
la rehace.
- La regla «repetición» está inactiva (es un valor de ejemplo), así que la segunda visita se paga completa aunque el
  defecto haya sido suyo.
- Las marcas «retrabajo imputable» se ponen a mano.
- Calidad no registra en qué estación se originó el defecto, solo dónde se detectó.

**Opciones y consecuencias:**
- **Repeticiones:**
  - (a) pagar completas, como hoy: se paga dos veces un error propio;
  - (b) no pagar la repetición imputable al mismo responsable y pagar la no imputable: requiere saber el origen;
  - (c) pagar un porcentaje;
  - (d) descontar.
- **Imputabilidad:**
  - (i) marca manual, como hoy;
  - (ii) con un dato de Calidad: la estación de origen de la no conformidad (CAL-01), con regla automática (DES-07).
- **Captura:**
  - (1) después en Destajo, como hoy;
  - (2) al completar en el tablero, pero pagable solo tras revisión de quien tenga `destajo.registrar`;
  - (3) al completar y pagable directo: exige ampliar permisos de quien opera.

**Recomendación (no aprobada):**
- Repeticiones (b).
- Estación de origen como campo opcional de Calidad; marca manual mientras tanto.
- Captura (2).
- **Razón:** no paga dos veces un error propio, no castiga regresos ajenos y mantiene la segregación entre declarar y
  pagar.
- Sin esperar esta decisión, DEF-01 alinea la vía del tablero con el permiso que el sistema ya exige para registrar
  participaciones.

**Qué desbloquea:**
- la regla de repeticiones (configuración e imputabilidad);
- el origen de la no conformidad;
- penalizaciones y bonos automáticos;
- el diálogo de participación al completar una estación.

### DEC-4 · Qué hace un equipo bloqueado (EQU-01 a EQU-04)

**Decidida por David el 2026-11-30 (DV-1130-08):** un equipo bloqueado impide que entren piezas a su estación, y un supervisor (`produccion.supervisar`) puede forzar el paso con un motivo que queda en la bitácora. Por construir.

**Pregunta:** si una fresadora tiene una falla crítica y queda bloqueada, ¿el sistema impide que entren piezas a su
estación, solo avisa o reduce la capacidad? ¿Quién reporta la falla y quién puede forzar o liberar?

**Ejemplo operativo.** La estación «Producción» agrupa cuatro equipos de dos sedes: EQ-01 Fresadora Norte, EQ-03 Fresadora
industrial Sur (con bloqueo vigente), EQ-04 Horno Norte y EQ-07 Sinterizador Sur.
- Todas las rutas de ejemplo pasan por esa estación.
- Hoy el bloqueo solo informa: las piezas entran, se inician y salen sin aviso en el tablero.
- Un bloqueo duro por estación pararía toda la producción por una sola fresadora de una sede.
- El técnico que detecta la falla no puede registrarla (403).

**Opciones y consecuencias:**
- **A. Informativo, como hoy:** no impide nada y el bloqueo pierde utilidad.
- **A+. Aviso en la tarjeta y confirmación al completar hacia una estación bloqueada:** no impide, pero se ve.
- **B. Bloqueo duro por estación:** sobrebloquea estaciones con varias máquinas o sedes.
- **B+. Bloqueo duro con «forzar» de supervisión y motivo:** puede volverse una excepción frecuente.
- **C. Por requisito de equipo:** cada paso declara el tipo de equipo; solo se bloquea si no queda ninguno disponible,
  opcionalmente por sede. Requiere el catálogo equipo ↔ paso.
- **D. Reducir capacidad:** afecta la fecha estimada, pero no impide usar el equipo dañado.

**Recomendación (no aprobada):**
- A+ ahora.
- C cuando el laboratorio confirme cómo agrupa sus equipos (B+ si una estación equivale a un equipo).
- Un permiso nuevo «reportar falla» para el técnico, sin poder liberar.
- Forzar con `produccion.supervisar` y motivo; liberar quien gestione Equipos.
- Revisar el bloqueo automático por falla crítica (EQU-05) antes de cualquier bloqueo duro.
- **Razón:** evita parar una estación entera por una máquina y da visibilidad inmediata.

**Qué desbloquea:**
- la validación al entrar a una estación (avance, adelanto y regreso);
- el aviso en el tablero;
- el permiso de reporte;
- el catálogo equipo ↔ paso;
- los bloqueos en capacidad y fechas.

### DEC-5 · Quién ve remuneración y costos internos (DES-01, INT-02 y TRV-01 (a); ACC-03 los dejó «sin definir»)

> **Decidida por David y construida el 2026-10-05 (§11.23):** rol «Pagos y costos», de fábrica solo en Recepción; el
> administrador lo da o lo quita por usuario. Lo que sigue describe el estado anterior.
> **Cambió el 2026-12-08 (David):** ya no viene en Recepción; de fábrica nadie lo tiene y el administrador lo asigna por usuario (`docs/DECISIONES-DISCREPANCIAS-SPEC.md`).

**Pregunta:** ¿quién puede ver cuánto gana cada técnico por destajo y los costos internos? ¿Cada técnico puede ver sus
propias participaciones?

**Ejemplo operativo.** Hoy Administración, Coordinación, Finanzas y Dirección leen el destajo de todos (`destajo.leer`).
- El técnico no ve ni lo suyo (403), así que no puede comprobar lo que se le pagará.
- Darle `destajo.leer` le mostraría la remuneración de todos, porque las lecturas no filtran por persona
  (`apps/api/src/modulos/destajo.js:167,196,227`).
- La productividad por persona en Inteligencia la ve quien tenga `destajo.leer` o `nomina.leer`.

**Opciones y consecuencias:**
- **Remuneración de todos:**
  - (a) solo Administración y Finanzas;
  - (b) además Dirección;
  - (c) además Coordinación, como hoy, porque registra las participaciones.
- **Técnico:**
  - (i) nada, como hoy;
  - (ii) sus visitas y unidades;
  - (iii) además la estimación;
  - (iv) además los montos del periodo.
  Desde (ii) hace falta un permiso nuevo filtrado por la cuenta vinculada (`staff_members.user_id`).
- **Productividad por persona:** solo quien administra la nómina, o también Coordinación. Mostrar rankings expone a las
  personas.

**Recomendación (no aprobada):**
- Técnico (ii) o (iii), con un permiso nuevo «mis participaciones»; nunca `destajo.leer`.
- Montos solo cuando DES-02 a DES-05 dejen de ser valores de ejemplo.
- Productividad por persona solo para quien administra la nómina, sin rankings.
- Revisar en Configuración → Roles quién tiene `destajo.leer`, `nomina.leer`, `ordenes.economia` e `inventario.costos`.
- **Razón:** transparencia para quien cobra, sin exponer la remuneración de los demás.

**Qué desbloquea:**
- la vista «mis participaciones»;
- las lecturas de destajo filtradas por persona;
- la revisión de la matriz de roles (TRV-01);
- los indicadores por persona.

## 5. Trabajo técnico que puede continuar sin nuevas decisiones

| Orden | Bloque | Contenido | Tamaño | Depende de |
|---|---|---|---|---|
| 1 | **A · Permisos de pagos e inventario, y aviso de crédito** | DEF-01, DEF-02, IMP-05 + DEF-03 | **Hecho (2026-10-03, §6)** | — |
| 2 | B · Corregir y reenviar órdenes devueltas | IMP-01 (corrección por trabajo y nueva revisión) | **Hecho (2026-10-03, §7)** | — |
| 3 | C · Cambios administrativos de fechas | IMP-02 (fecha solicitada y de recepción, con motivo, impacto y trazabilidad) | **Hecho (2026-10-03, §7)** | — (instrucciones: DEC-2 y P7) |
| 4 | D · Ruta por trabajo en la revisión | IMP-03 (la API ya existe) | **Detenido (2026-10-03, §7); hecho el 2026-10-05 con la opción (c) (§11.18)** | Compatibilidad variante–línea–ruta (pregunta en §7) |
| 5 | E · Retirar precio | IMP-04 (retiro lógico con motivo) | **Hecho (2026-10-03, §7)** | — |
| 6 | F · Aviso de saldo vencido bajo demanda | IMP-06 | **Hecho (2026-10-03, §7)** | — (el automático, TRV-03) |
| 7 | G · Efectos de configuración y coherencia | IMP-07, DEF-04, DEF-05, IMP-08 | **Hecho (2026-10-03, §7)** | — |

### Bloque propuesto: A · Permisos de pagos e inventario, y aviso de crédito

1. **DEF-01 · Participación con permiso de destajo.**
   - Cambio: en `POST /api/v1/produccion/unidades/:id/avance`, si el cuerpo trae `participacion` y el usuario no tiene
     `destajo.registrar`, responder 403 sin escribir nada. Sin participación, el avance sigue igual. No hay cambio de
     interfaz: el tablero no envía participación.
   - Prueba de API: el técnico con participación recibe 403 y no se escribe evento ni participación; sin participación
     recibe 200.
   - Las pruebas actuales siguen pasando porque usan Coordinación, que tiene `destajo.registrar`.
2. **DEF-02 · Merma solo con permiso de ajuste.**
   - Cambio: cerrar una unidad abierta con remanente mayor que cero exige `inventario.ajustar` (403); sin remanente basta
     el permiso actual.
   - Interfaz: en «Unidades abiertas», cerrar con remanente solo para quien puede ajustar.
   - Pruebas:
     - API: el técnico que cierra con remanente recibe 403 y las existencias no cambian; Almacén cierra, como hoy;
     - navegador: el técnico no ve «cerrar con merma».
3. **IMP-05 + DEF-03 · Aviso de tope de crédito en la revisión.**
   - Cambio: con `avisar_tope_credito` activo, el diálogo de revisión avisa, sin bloquear, cuando el saldo más el importe
     de la orden supera el límite.
     - Solo lo ven usuarios con economía: la API ya entrega saldo y límite solo con ese permiso.
     - Además se corrige la marca del ajuste para que diga dónde se aplica.
   - Pruebas:
     - navegador: Finanzas o Administración ven el aviso con un cliente de límite bajo; Coordinación, sin economía, no ve
       importes;
     - formularios: la marca corregida.

**Criterio de cierre del bloque:**
- las suites completas pasan dos veces con el arnés;
- las filas «Participación desde el avance del tablero», «Unidades abiertas» y «Aviso de tope de crédito al revisar»
  pasan a verificadas con su evidencia.

**Por qué este bloque primero:** cierra dos vías que hoy permiten mover dinero o existencias sin el permiso que el propio
sistema define, y da al revisor un dato de crédito que ya existe. No necesita migraciones ni decisiones y no cambia datos
existentes.

> **Autorización (2026-10-03):** el usuario autorizó los bloques B a G con comportamiento definido y la corrección de
> DEF-04 y DEF-05 conforme a los requisitos existentes. Si una parte depende de alguna de las 5 decisiones, queda
> pendiente solo esa parte. Se mantienen el criterio actual de anticipos y la clasificación actual de los datos de
> crédito hasta resolver DEC-5.

## 6. Bloque A: resultado (2026-10-03)

Autorizado y terminado. No aprueba ninguna de las 5 decisiones ni los bloques siguientes.

**Cambios:**
- **DEF-01:** `apps/api/src/modulos/produccion.js` (comando de avance). Si el avance trae `participacion`, exige
  `destajo.registrar` además de `produccion.operar`. La comprobación va en `authorize`, antes de reservar la operación:
  el 403 no avanza la UP ni escribe participación, cuarentena, eventos, auditoría ni registro de operación. El avance sin
  participación no cambia.
- **DEF-02:** `apps/api/src/modulos/inventarios/operaciones.js` (cierre de unidad abierta).
  - Si el remanente genera merma, exige `inventario.ajustar`. Se comprueba en `authorize`, sin escrituras, y se repite en
    `execute` como defensa; sin remanente basta el permiso de consumir.
  - Interfaz (`apps/web/src/components/inventarios/UnidadesRendimiento.jsx`): con remanente, «Cerrar» solo aparece a
    quien puede ajustar; los demás ven «Cerrar con merma: requiere ajustar inventario». El diálogo ya no anuncia una merma
    cuando no hay remanente.
- **IMP-05 y DEF-03:**
  - `apps/web/src/lib/credito.js` (regla pura, en centavos exactos).
  - `apps/web/src/components/ordenes/AccionesOrden.jsx`: aviso informativo en la revisión, que no bloquea ni cambia
    ningún cálculo, solo para quien tiene permiso de economía.
  - `apps/web/src/components/configuracion/estructura.js`: la marca del ajuste ahora dice dónde se aplica.

**Pruebas nuevas o ajustadas:**
- API: `destajo.test.js` «permiso: declarar la participación desde el avance exige destajo.registrar; sin él, 403 y ningún
  efecto». El ayudante `avanzar` declara las participaciones con Coordinación: antes lo hacía el técnico, es decir, la
  prueba codificaba el defecto.
- API: `inventarios.test.js` «unidad abierta: cerrar con remanente registra merma y exige inventario.ajustar (403 sin
  efectos); sin remanente basta consumir».
- API: `flujo.test.js` «revisión: saldo, límite e importes solo con permiso de economía; el tope de crédito informa sin
  bloquear la aprobación».
- Unidad: `tests/credito.test.mjs` (6).
- Navegador: `tests/erp-bloque-a.e2e.mjs` (A1, A2, A3).

**Observaciones (sin cambio en este bloque):**
- El saldo del aviso es el mismo que usa Finanzas › Cuentas por cobrar: no descuenta anticipos sin aplicar, que la
  aprobación aplica al crear el cargo. Por eso el aviso puede adelantarse cuando el cliente tiene anticipos.
- Quien revisa sin permiso de economía sigue recibiendo, como antes, datos sin importes:
  - días de crédito;
  - número de cargos vencidos (necesario para explicar el bloqueo por vencidos);
  - la política de crédito.
  Si esos datos deben considerarse económicos, es parte de DEC-5 y TRV-01.

## 7. Bloques B a G: resultado (2026-10-03)

Autorizados juntos (sección 5) y terminados, salvo el bloque D, que quedó detenido por una contradicción con los
requisitos. Ninguna de las 5 decisiones queda aprobada por esto. Se mantienen el criterio actual de anticipos y la
clasificación actual de los datos de crédito.

**B · Corregir y reenviar una orden devuelta (IMP-01).**
- API: `PATCH /api/v1/orders/:id` (`corregirOrden`, el nombre de SPEC-03), módulo `apps/api/src/modulos/correccion-ordenes.js`.
  - Autoridad: la de captura (ACC-01) en el contexto comercial del cliente, sobre la cabecera resultante, y la lectura
    del objeto. Se comprueba antes de reservar la operación, así que un rechazo no escribe nada.
  - Solo procede con la orden en «requiere corrección». Exige la revisión esperada y un motivo.
  - Cada trabajo corregido conserva su id y su posición y recibe una versión nueva (`work_revision` + 1); la anterior
    queda intacta. Paciente, solicitante y origen, si cambian, generan una versión nueva de cabecera.
  - La orden vuelve a «en revisión». Se registran evento, auditoría y aviso a quien revisa.
  - Si cambian producto o cantidad, se reemplaza la demanda de material del trabajo: sus reservas vigentes se cancelan
    con su acción registrada y un evento `orden_enviada` nuevo congela la demanda corregida, que el despachador reserva
    como en la captura.
  - No se cambia nada (409) si la demanda anterior aún no se procesa (`DEMANDA_PENDIENTE`). El bloqueo por material ya
    surtido (`MATERIAL_SURTIDO`) lo sustituyó el 2026-10-04 la política aprobada de §9.
- Migración `035_correccion_ordenes.sql`: el runtime solo puede subir esas revisiones, nunca en un trabajo con UP (lo
  impiden disparadores), y la unicidad trabajo + artículo se limita a las reservas no canceladas.
- `GET /inventario/consumo-up/:id` usa ahora la demanda del último evento que incluye el trabajo, no la de cada artículo por
  separado: un artículo que el trabajo ya no lleva desaparece.
- Interfaz:
  - «Corregir y reenviar» en la hoja de la orden, con permiso de captura.
  - Modo de corrección en la página de captura (`/ordenes?corregir=…`): muestra las observaciones y se eligen los trabajos
    a corregir. Lo que no se captura de nuevo se conserva, porque Recepción no puede leer los datos dentales.
- No incluye las altas ni los retiros de trabajos, que SPEC-03 sí define dentro de `corregirOrden`: no forman parte de
  IMP-01 (ver «Pendientes técnicos»).

**C · Cambio administrativo de fechas (IMP-02).**
- API: `POST /api/v1/tablero/ordenes/:id/cabecera` (`registrarCambioCabecera`), con los mismos permisos que «Cambiar
  datos».
  - Cubre la fecha de recepción declarada y la fecha solicitada, también su retirada a nulo, antes o después de incorporar.
    Una orden entregada no se cambia.
  - Exige motivo y que cada trabajo vigente quede cubierto como «no afectado», con su justificación.
  - Un trabajo declarado afectado no se aplica (409 `CAMBIO_PRODUCTIVO_PENDIENTE`): es la parte que depende de DEC-2 y P7.
- Migración `036_cambios_cabecera.sql`: registro inmutable con valores anteriores y nuevos exactos, motivo, actor,
  revisión esperada, versión base y cobertura con la revisión de cada trabajo. La base exige la cobertura completa.
- Interfaz: «Cambiar fechas» en la hoja de la orden, que ahora muestra la fecha solicitada y la de recepción.
- Pendiente de decisión: las instrucciones comunes y los cambios que alteran la fabricación (DEC-2 y P7).

**D · Ruta por trabajo en la revisión (IMP-03): detenido.** *Actualización del 2026-10-05: David eligió la opción (c) y se construyó (§11.18).*
- Contradicción con los requisitos: SPEC-02 §9.4 («Ajuste autorizado») exige que el servidor valide la compatibilidad
  variante–línea–ruta, con motivo y auditoría de la asignación original y la efectiva. También dice que «la facultad de
  ajustar no permite inventar compatibilidad».
- En el ERP no existe ese catálogo:
  - `catalog_item_routing` asigna una sola ruta por variante;
  - `production_routes.variant` es texto libre;
  - la API actual de aprobación e incorporación acepta cualquier ruta publicada, sin motivo
    (`apps/api/src/modulos/tablero-ordenes.js`, función `incorporar`).
- Ofrecer un selector obligaría a inventar qué rutas son compatibles. Queda pendiente con la pregunta de abajo, sin
  cambios de código.

**E · Retirar un precio de una lista (IMP-04).**
- API: `POST /api/v1/configuracion/precios/retiro` (`retirarPrecio`), con los mismos permisos que cambiar importes
  (gestionar la configuración y ver economía).
- Migración `037_retiro_precios.sql`: la fila se conserva, con su importe y con quién, cuándo, por qué y con qué
  operación se retiró.
- Efecto: la cotización lo trata como faltante, así que se aprueba con importe manual y motivo. Capturar de nuevo un
  importe lo reactiva (como volver a agregarlo), con su auditoría.
- Interfaz: el botón de retiro de la matriz de precios (antes deshabilitado) abre el diálogo; la celda retirada se marca.

**F · Aviso de saldo vencido bajo demanda (IMP-06).**
- API: `POST /api/v1/finanzas/avisos-vencidos/evaluacion` (`evaluarSaldosVencidos`, con `finanzas.cobranza`); migración
  `038_avisos_vencidos.sql`.
- Se emite un aviso por cliente y día del laboratorio para la audiencia de la regla «Saldo vencido», y ninguno si la regla
  o el canal están apagados. Vencido es un cargo con saldo y vencimiento anterior a hoy.
- El aviso no lleva importes, porque la audiencia de la regla se puede configurar.
- Interfaz: «Evaluar y avisar vencidos» en Finanzas › Cuentas por cobrar. La regla ya no lleva la advertencia «sin
  emisor».
- La evaluación periódica automática sigue en TRV-03.

**G · Efectos de configuración y coherencia (IMP-07, DEF-04, DEF-05, IMP-08).**
- Nombre del laboratorio e identidad visual: la sesión los entrega a toda la interfaz.
  - El nombre aparece en la cabecera y en la orden impresa.
  - El color primario se aplica a botones y acentos; el secundario, a los encabezados; la tipografía, al panel. Solo en
    el tema claro: el tema personal sigue pendiente.
  - Al guardarlos, la sesión se recarga.
- «Mostrar entregadas en el tablero»: las UP entregadas de los últimos 30 días quedan al final de su estación, solo para
  consulta.
- «Ventana de entrega preferida»: al crear un envío se propone la primera franja de la mañana (Matutina) o de la tarde
  (Vespertina, desde las 12:00); Flexible no propone ninguna.
- «Aceptar doctores sin clínica»: apagado, el alta exige al menos una clínica (409 `DOCTOR_SIN_CLINICA`) y no crea cuentas
  independientes, como ya hacía.
- DEF-04: el mapa de calor semanal de Producción usa `laboratorio.operacion.dia_inicio_semana`. Sin ese ajuste, muestra
  «configuración pendiente».
- DEF-05: sin `produccion.plazos` o `produccion.restricciones` ya no se suponen 18 h, 6 h, 8 h, 5 días hábiles ni pesos o
  umbrales de saturación. Los valores quedan nulos y la interfaz muestra «configuración pendiente» o «—».
- DEF-05, cambio visible: se retira el factor ½ del costo de retraso por UP en riesgo. Las estimaciones de costo de
  Restricciones ya no suman esas UP.
- IMP-08: sin entrega parcial permitida, el diálogo de entrega deja todos los bultos marcados y deshabilitados.

**Pruebas nuevas:**
- API: `correccion.test.js` (3), `cabecera.test.js` (1), `retiro-precios.test.js` (1), `avisos-vencidos.test.js` (1) y
  `efectos-configuracion.test.js` (2).
- Unidad: `tests/ventanas.test.mjs` y `tests/marca.test.mjs`.
- Navegador: `tests/erp-bloques.e2e.mjs` (9: B, C, E, F y 5 de G).

**Pruebas ajustadas** (cada una fijaba el comportamiento que ahora se corrige o se implementa):
- `dentistas.test.js`: se amplía con «doctor sin clínica».
- `tests/configuracion-browser/f3-inventarios.mjs`: ya no queda ninguna regla «sin emisor».
- `tests/logistica-cierre-browser.mjs`, paso 3: comprueba que, sin entrega parcial, no se puede desmarcar ningún bulto, y
  después restaura la configuración.

**Verificación** (arnés aislado `inovatech-erp-dev`, con una base nueva por suite; evidencia en
`_analisis/verificacion-bloques-bg/`):
- Pruebas específicas: API 3 + 1 + 1 + 1 + 2 y dentistas ampliada; navegador 9/9. Las fallas intermedias fueron de las
  propias pruebas (selectores, tiempos y avisos de ejemplo de la semilla); el código no cambió por ellas.
- Regresión completa:
  - API 151/151;
  - Configuración 18/18;
  - núcleo 13/13, Finanzas 9/9 y cierre 10/10;
  - Logística: recorrido y acciones, y el cierre con el paso nuevo de IMP-08;
  - Inteligencia (24 pasos), Rutas (28 pasos), Dentistas y Estimaciones (13 pasos);
  - barrido de 9 usuarios sin errores;
  - bloque A 3/3 y bloques B a G 9/9.
- Suite heredada h021 aislada, porque las migraciones son comunes: 261 pruebas, 259 aprobadas, 0 fallos y 2 omitidas.
- `npm test`: 73 pruebas, 48 aprobadas, 0 fallos y 25 opcionales omitidas. Lint y build correctos.

**Pendientes que necesitan respuesta del usuario:**
1. **Ruta por trabajo (bloque D).** ¿Qué rutas puede elegir quien revisa para un trabajo, aparte de la que asigna el
   catálogo? **Respondida por David el 2026-10-05: (c). Construida en §11.18.**
   - (a) Ninguna: la ruta se cambia en el catálogo (Producción › Rutas) y la revisión solo la muestra.
   - (b) Cualquier ruta publicada de la misma línea.
   - (c) Solo las alternativas que el laboratorio declare por variante en el catálogo. Es un dato nuevo en Rutas y es el
     modelo de SPEC-03.

   Mientras tanto, la API de aprobación e incorporación acepta cualquier ruta publicada sin motivo; con la respuesta se
   restringe y se añade el selector con motivo y auditoría.
2. **Material ya surtido al corregir (bloque B).** **Resuelta:** David aprobó el 2026-10-04 una política general (INV-10),
   implementada en §9. Pregunta original, para el registro: si el trabajo de una orden devuelta ya tiene material
   surtido y la corrección cambia su producto o su cantidad, ¿qué se hace con ese material?
   - (a) Registrar antes su devolución al almacén. Hoy se rechaza la corrección con 409, aunque lo demás sí se puede
     corregir.
   - (b) Conservarlo como consumo del trabajo corregido.
   - (c) Otra.

   Es un caso poco frecuente: el surtido suele ocurrir después de aprobar.
3. **Cambios que alteran la fabricación e instrucciones comunes (bloque C).** Dependen de DEC-2 y de P7, que ya están entre
   las 5 decisiones.

**Pendientes técnicos (sin decisión):** resueltos el 2026-10-04 (§8).
- Altas y retiros de trabajos en la corrección: los define SPEC-03 (`corregirOrden`), pero no entraban en IMP-01.
- Coordinación veía «Corregir y reenviar» porque tiene `ordenes.crear`, sin un contexto de captura del cliente.

## 8. Pendientes técnicos: resultado (2026-10-04)

Autorizados por el usuario y hechos. No aprueban ninguna decisión: siguen abiertas las 5 decisiones, la compatibilidad de
rutas y el material surtido al corregir.

**1. Agregar y retirar trabajos al corregir (SPEC-03 `corregirOrden`: altas, correcciones y retiros de pendientes).**
- API: el mismo `PATCH /api/v1/orders/:id` admite `added_works` (con el contrato de un trabajo de la captura) y
  `withdrawn_work_ids`, junto a las correcciones y en la misma operación.
- Altas:
  - se agregan con la siguiente posición libre (las posiciones no se reutilizan), su versión 1 y sin revisión;
  - su demanda de material se congela en el evento nuevo, que el despachador reserva.
- Retiros (migración `039_altas_retiros_trabajos.sql`):
  - el trabajo deja de ser vigente pero conserva su fila y sus versiones, con quién, cuándo, por qué y con qué operación
    se retiró;
  - sus reservas vigentes se cancelan con su acción registrada.
- Los disparadores impiden:
  - deshacer o corregir un retiro;
  - retirar un trabajo con UP;
  - dejar la orden sin trabajos vigentes (la API responde 422 `ORDEN_SIN_TRABAJOS`);
  - incorporar un trabajo retirado.
- La cobertura de un cambio de cabecera (036) es solo la de los trabajos vigentes.
- Se respetaba el bloqueo vigente: no se retiraba un trabajo con material surtido (409 `MATERIAL_SURTIDO`) ni uno con la
  demanda aún sin procesar (409 `DEMANDA_PENDIENTE`). El mismo día, la política aprobada de §9 sustituyó el bloqueo por
  material surtido; el de demanda sin procesar sigue.
- Vistas y cálculos solo ven los trabajos vigentes: tablero, cotización, incorporación, cambios de cabecera, proyección
  de la captura, tarjetas «por incorporar» de Producción, resúmenes de Dentistas e Inteligencia, y los trabajos por orden
  de Logística. La historia del retirado se consulta en la bitácora y la auditoría de la orden.
- Interfaz de corrección: «Retirar el trabajo N», que excluye corregirlo, y «Agregar trabajo», con el mismo editor de la
  captura. No deja enviar si la orden quedaría sin trabajos.

**2. Acceso coherente a la captura (ACC-01).**
- Lo documentado: capturan el dentista o Recepción autorizados, en un contexto de captura por cliente (ACC-01 y la
  semilla: «Recepción del laboratorio: un contexto de captura por cliente»).
- Coordinación tiene el permiso de laboratorio `ordenes.crear`, pero ningún contexto de captura. No está documentada como
  capturista, así que no se le creó contexto: se oculta la acción.
- «Corregir y reenviar», «Duplicar» y «Nueva orden» se ofrecen solo con un contexto de captura: alta y lectura del cliente
  de la orden, o alguna alta para «Nueva orden» (`apps/web/src/lib/contextosCaptura.js`). El servidor ya rechazaba
  (403) a quien no tiene ese contexto.
- Mismo criterio para «Duplicar» y «Nueva orden»: tenían la misma incoherencia. Hoy, de los usuarios sembrados, solo
  Recepción los ve; Administración tampoco, porque su contexto no tiene alta.

**3. Brecha de rutas registrada.** Fila nueva en la matriz y BRE-01 en la tabla de la sección 2. La API sigue aceptando
cualquier ruta publicada sin validar compatibilidad ni pedir motivo. Corregirlo depende de definir qué rutas son
compatibles (pregunta del bloque D).

**Otros pendientes técnicos ya definidos:** no queda ninguno. Lo que resta en la matriz son decisiones, alcance por
confirmar, opcionales (que piden decidir si se retiran o se definen) y la estimación por diseño.

**Pruebas:**
- API: `correccion.test.js` suma 2 pruebas.
  - Altas y retiros: rechazos sin escrituras; historia del retirado; reservas canceladas y nuevas; vistas solo con
    vigentes; cobertura de cabecera; retiro irreversible y orden nunca vacía, también por la base; incorporación solo de
    vigentes, también por la base.
  - Bloqueos del retiro: demanda sin procesar y material surtido.
- Navegador: `tests/erp-bloques.e2e.mjs` suma 2 pruebas.
  - «B · agregar y retirar trabajos al corregir».
  - «B · solo quien captura para el cliente ve…»: Coordinación no ve las tres acciones y Recepción sí.

**Verificación** (arnés aislado, con una base nueva por suite; evidencia en `_analisis/verificacion-pendientes-tecnicos/`):
- Específicas: API de corrección y de cabecera 6/6, y navegador del bloque B 3/3.
- Regresión elegida por lo que cambió:
  - API completa 153/153: las consultas de trabajos vigentes tocan varios módulos;
  - bloques B a G 11/11;
  - núcleo 13/13: tablero y acciones de Órdenes;
  - barrido sin errores con admin-lab, coordinador, recepcion y tecnico: el hook de contextos corre en la página de
    inicio;
  - suite heredada h021 aislada (migración y `orders.js` compartidos): 261 pruebas, 259 aprobadas, 0 fallos y 2 omitidas.
- `npm test`: 73 pruebas, 48 aprobadas, 0 fallos y 25 opcionales omitidas. Lint y build correctos.
- No se repitieron las demás suites de navegador porque esos módulos no cambiaron en la interfaz.

## 9. Política de correcciones y materiales (2026-10-04)

Tres estados distintos:
- **Política general: aprobada por David** (2026-10-04; ficha INV-10 de `ERP-DECISIONES-PENDIENTES.md`).
- **Implementación: hecha y verificada**, con la evidencia que sigue.
- **Validación operativa por material o familia: pendiente.** Los criterios y métodos reales no están definidos (INV-10,
  preguntas 1 a 5).

Siguen separadas y sin aprobar: BRE-01 y las rutas compatibles (bloque D), las cinco decisiones prioritarias y las
decisiones y defectos abiertos de `ERP-AUDITORIA-INVENTARIOS.md` que este flujo no toca.

### 9.1 Qué hace hoy

**Corregir o retirar un trabajo con material entregado** (`PATCH /api/v1/orders/:id`; sustituye `MATERIAL_SURTIDO`):
- Todo lo entregado que sigue con el trabajo pasa a **por resolver**, por entrega (movimiento `surtido`) y por cantidad.
  También si el trabajo se retira: la obligación sigue visible aunque el trabajo deje de estar vigente.
- **Reservas** (regla 1):
  - las pendientes del trabajo se cancelan con su acción registrada;
  - la demanda corregida se reserva **menos** el material por resolver que aún cubre (cobertura provisional por trabajo y
    artículo);
  - la reserva surtida queda como historia de lo entregado. Por eso la unicidad trabajo + artículo se limita a las
    reservas pendientes (040; antes, a las no canceladas).
- Nada se consume, restituye ni cobra por corregir: la corrección no crea movimientos de inventario.
- Siguen las restricciones independientes: no se retira ni corrige un trabajo en producción, la orden no queda sin
  trabajos y un retirado no se reactiva. Sigue también el 409 `DEMANDA_PENDIENTE`.

**Resolver** (Inventarios → «Material entregado»; `POST /inventario/material-entregado/:id/resolucion`,
`resolverMaterialEntregado`, permiso `inventario.surtir`, el mismo de la devolución existente):
- Por cantidad y en una sola operación (reglas 2, 5 y 6):
  - **conservar**: exige un trabajo vigente, que la demanda corregida lo pida (hasta la cobertura provisional), criterio
    aplicable y la confirmación expresa de cantidad y compatibilidad;
  - **consumido**;
  - **perdido**, con motivo del catálogo `motivos_merma`;
  - **devolución**.
- Lo no resuelto sigue pendiente (regla 6).
- Consumido y perdido **no** son movimientos: la salida ya ocurrió con la entrega. Quedan clasificados en la bitácora, sin
  restituir existencias ni generar cargos al cliente o descuentos al técnico (regla 5).
- Si lo que cubría la demanda corregida no se conserva, lo que falta se reserva **por la vía normal**: se cancela la
  reserva pendiente y un evento `orden_enviada` nuevo congela la parte pendiente más lo adicional, que el despachador
  reserva (regla 7).
- No hay reasignación automática a otro trabajo.

**Recibir** (`POST …/devoluciones/:id/recepcion`, `recibirDevolucion`, permiso `inventario.recibir`):
- Almacén confirma la cantidad (≤ la registrada) y la recepción física (regla 3).
- Antes de eso, lo devuelto sigue en custodia de producción y no existe en Almacén.
- Al recibir:
  - **con criterio que no exige evaluación**: entra disponible al almacén elegido (por omisión, el de la entrega);
  - **si exige evaluación o no hay criterio**: entra a un almacén de **tipo cuarentena** con una retención de lote y
    queda fuera del disponible (regla 4).
- Lo que no llegó vuelve a «por resolver».

**Liberar** (`POST …/devoluciones/:id/liberacion`, `liberarDevolucion`, permiso nuevo `calidad.liberar_material`):
- Exige criterio aplicable, dictamen escrito y cantidad (≤ lo retenido sin liberar; admite liberaciones parciales).
- Traspasa de cuarentena al almacén destino y registra quién, cuándo, el dictamen y el criterio aplicado.
- Al liberar todo, cierra la retención.
- Sin criterio o sin nadie con el permiso, permanece retenido.
- La semilla da el permiso solo al rol Calidad: Administración ya no lo recibe con «todos». Un responsable técnico se
  designa concediéndoselo en Configuración → Usuarios, roles y permisos.

**Costos** (regla 5; SPEC de inventarios: «return · hereda su costo»):
- La entrada de una devolución recibida toma el costo unitario de **su entrega**, también con promedio ponderado (antes
  entraba al promedio vigente).
- La corrección y la resolución no cambian el costo de la entrega.
- El costo de material de la orden queda en lo entregado menos lo devuelto, a ese costo.
- El costo congelado por movimiento (DEF-INV-05) sigue abierto.

### 9.2 Persistencia y defensas (migración `040_material_correcciones.sql`)

> **Consolidado el 2026-10-04 (§11.0).** Las migraciones 040–048 de estas fases se reescribieron como 040–044, sin
> compatibilidad con modelos descartados, y las bases se recrean desde cero. Ya no existen la retención por devolución
> (`retained`, `released`, `hold_id`, `inventory_return_releases`, `liberarDevolucion`) ni el origen de la custodia. Esta
> sección conserva lo que se hizo en su momento; el modelo vigente está en §11.

Tablas:
- `inventory_delivery_custody`: estados por entrega que siempre suman lo entregado (asignado, por resolver, en devolución,
  devuelto, consumido y perdido).
- `inventory_custody_entries`: bitácora inmutable.
- `inventory_delivery_returns`: devoluciones con su recepción y lo retenido o liberado.
- `inventory_return_releases`: liberaciones inmutables.
- `inventory_work_material_coverage`: cobertura provisional.

En la base:
- **Sin operaciones parciales.** Al confirmar, cada estado debe coincidir con su bitácora y con sus devoluciones, lo
  liberado con las liberaciones y la cobertura no puede superar lo pendiente (disparadores diferidos).
- **Sin doble recepción ni doble liberación.** Las transiciones son únicas: registrada → recibida una vez, y lo liberado
  solo avanza hasta lo retenido.
- **Sin salidas sobre material retenido.** Ningún surtido, consumo, traspaso, merma o ajuste deja la posición por debajo
  de lo retenido (disparador por cantidad).
- **Retención solo por el comando.** La retención de una devolución solo se libera con `liberarDevolucion`. La liberación
  genérica de lotes responde 409.
- **Concurrencia.** Orden de bloqueo común: trabajo → custodias → cobertura → claves de inventario → reservas.
- **Reintentos.** Clave idempotente en el servidor; los formularios nuevos conservan la clave mientras se reintenta el
  mismo contenido (DEF-INV-02, solo en este flujo).
- **DEF-INV-01 corregido.** La devolución por UP (heredada) bloquea el trabajo antes de calcular el neto: dos devoluciones
  simultáneas a almacenes distintos ya no superan lo entregado. Además, no toma material por resolver, en devolución,
  consumido ni perdido.
- **Lecturas.** El evento de la corrección lleva aparte, en `material_coverage`, la parte de la demanda que cubre el
  material por resolver; el despachador no la reserva.
  - El material por UP (`GET /inventario/consumo-up/:id`) toma la demanda del último evento completo del trabajo: lo
    reservado más esa cobertura. Ignora el evento de material adicional, que solo vuelve a reservar parte de esa demanda.
  - El material por UP y el detalle de UP de Rutas suman las reservas vigentes por artículo: la surtida anterior convive
    con la pendiente.

### 9.3 Criterios de reutilización y medición: qué admite la configuración y qué requiere lógica adicional

Ámbito `inventario.reutilizacion` (Configuración → Inventarios y almacenes → «Reutilización de material entregado o
devuelto»):
- cada criterio aplica a una familia (categoría) o a un artículo, y el del artículo manda;
- tiene el texto a verificar, si lo devuelto exige evaluación y el método de medición;
- el código no trae criterios; las pruebas usan criterios SINTÉTICOS.

| Necesidad | Hoy | Requiere |
|---|---|---|
| Criterio por familia o artículo | Admitido (texto + exige evaluación) | Definir el contenido real (INV-10, pregunta 1) |
| Medir en la unidad de existencia del artículo (disco, g, ml, frasco…), hasta 4 decimales | Admitido | — |
| Caducidad del lote al reutilizar | Admitido (el lote conserva su vencimiento; surtir y consumir lo exigen vigente) | — |
| Pesar y convertir a unidades (polvos, aleaciones) | No | Lógica adicional: factor o tara por artículo |
| Fracción de un disco por piezas o rendimiento | No | Lógica adicional ligada a unidades abiertas (DEC-INV-4 de la auditoría) |
| Volumen de líquidos abiertos, vida útil tras la apertura | No | Lógica adicional y datos por artículo (DEC-INV-11) |
| Evaluación con resultado «no apto» y su baja | No: permanece retenido | Decisión (INV-10, pregunta 4) |

### 9.4 Verificación

**API** (`apps/api/test-erp/material-correcciones.test.js`, 10 pruebas):
- se reserva solo lo que falta, sin duplicar;
- resolución mixta con rechazos que no escriben;
- permisos denegados;
- recepción con faltante;
- retención sin criterio;
- merma, traspaso y liberación genérica rechazadas;
- liberación parcial y total con dictamen;
- criterio sin evaluación (el del artículo manda);
- recepciones y resoluciones simultáneas: una sola aplica;
- reserva adicional por la vía normal y `DEMANDA_PENDIENTE`;
- retiro con devolución pendiente visible para Almacén;
- costo histórico: la devolución hereda el costo aunque una compra a otro precio movió el promedio;
- devolución por UP: 20 carreras sin exceso y sin tomar lo pendiente;
- defensas directas en la base.

En `correccion.test.js`, las dos pruebas que exigían `MATERIAL_SURTIDO` ahora verifican el tratamiento nuevo.

**Navegador** (`tests/erp-material.e2e.mjs`, 2 pruebas, Keycloak real):
- Recepción corrige desde el tablero.
- Almacén resuelve por cantidad (sin criterio, la pantalla no deja conservar) y recibe 0.8 de 1: entra retenido a
  cuarentena.
- Almacén no ve «Liberar» y la API le responde 403 sin registrar la operación.
- Calidad no puede liberar sin criterio. Con el criterio sintético, libera con dictamen: queda quién, cuándo y por qué.
- Almacén conserva confirmando la compatibilidad.
- Retiro desde la interfaz: Almacén ve el trabajo retirado, no puede conservar y registra la devolución.

**Regresión** (arnés aislado, con una base nueva por suite; evidencia en `_analisis/verificacion-material-correcciones/`):
- API completa 163/163 (153 + 10 nuevas).
- Navegador:
  - material 2/2;
  - bloques B a G 11/11;
  - núcleo 13/13;
  - cierre 10/10;
  - bloque A 3/3;
  - Configuración 18 recorridos.
- Barrido sin errores con admin-lab, coordinador, recepcion, tecnico, almacen y calidad.
- Suite heredada h021 aislada (migración y costeo compartidos): 261 pruebas, 259 aprobadas, 0 fallos y 2 omitidas.
- `npm test`: 73 pruebas, 48 aprobadas, 0 fallos y 25 opcionales omitidas. Incluye la ida y vuelta formulario ↔ esquema
  del ámbito nuevo.
- Lint y build correctos.
- Tras el último ajuste (evento de la corrección y lecturas de material por UP y de Rutas) se repitieron API, material,
  bloques, núcleo y cierre: todo en verde.


## 10. Inventarios: evaluación de material, cuarentena, baja y hallazgos de la auditoría (2026-10-04)

Autorización de construcción de David (2026-10-04), solo para el entorno de desarrollo: completar un módulo de inventarios
coherente, trazable y confiable, con cinco decisiones tomadas (cuarentena, liberación técnica, criterios, medición y material
no apto) y la corrección de los hallazgos de la auditoría cuyo comportamiento ya está definido.

**No aprueba por inferencia:** las rutas compatibles (bloque D, BRE-01), las propiedades reales de los materiales ni las cinco
decisiones prioritarias (§4). Lo que falta en cada una está en §10.7.

### 10.1 Las cinco decisiones y cómo quedaron

| Decisión | Implementación | Verificación |
|---|---|---|
| **Cuarentena.** Crear y configurar el almacén de cuarentena sin duplicar uno equivalente | Toda entrada a un almacén de tipo `cuarentena` abre un registro en evaluación (folio CU) con su origen: devolución, recepción o traspaso. Queda fuera de la existencia utilizable, también dentro del propio almacén, y ninguna salida lo toma (surtido, consumo, traspaso, merma o baja) hasta que Calidad lo evalúa. En la base de trabajo, el almacén se creó con el comando `guardarAlmacen` mediante `dev/erp/configurar-evaluacion.mjs`, que antes busca uno equivalente por tipo, código o nombre | API: recepción directa, traspaso y devolución a cuarentena; salidas rechazadas con `MATERIAL_EN_EVALUACION`. Navegador: traspaso desde Movimientos y devolución recibida |
| **Liberación técnica.** `calidad.liberar_material` para el rol Calidad; un administrador puede asignarlo después a otro responsable | Semilla y base de trabajo: el rol Calidad lo tiene, y Administración no lo recibe con «todos». Un administrador de accesos (`configuracion.usuarios`) puede crear un rol con el permiso y asignarlo; el permiso no está protegido. Cada evaluación registra quién evalúa, la cantidad medida y su conversión, el resultado, la justificación y la fecha | API: un administrador asigna el permiso a un técnico, que evalúa; al retirárselo, 403. Navegador: Almacén y Calidad solo ven sus acciones |
| **Criterios de reutilización.** Por material o familia; sin criterio, evaluación manual explícita | Ámbito `inventario.reutilizacion`: el criterio del artículo manda sobre el de su familia. Sin criterio, Calidad evalúa manualmente con resultado y justificación obligatorios. Nada se libera solo y el software no decide la aptitud. **«Nada se conserva» quedó revisado:** lo entregado que Calidad evalúa apto sigue asignado al trabajo corregido, hasta lo que pide su demanda, sin devolución ni salida ficticias. Lo que no se confirma sigue pendiente de evaluación y no disponible | API y navegador: conservación manual medida en la presentación de compra, sin movimientos ni reservas nuevas |
| **Medición.** Unidad de existencia y conversiones fijas; cantidad, unidad, método y responsable | Se mide en la unidad de existencia o en la presentación de compra, con el factor del catálogo, por conteo, pesaje o volumen, e indicando quién midió. Otra unidad responde `UNIDAD_SIN_CONVERSION`: no se inventa cantidad. Un material con método aún no soportado (criterio `no_soportado`) se recibe **sin cuantificar**: identificado, sin existencia ni disponible, hasta cuantificarlo; tampoco se evalúa. **Discos:** el rendimiento es una estimación y lo atribuido se calcula por piezas; el remanente contable no es una medición. Las piezas no son una unidad de medición del disco | API: conversiones, sin cuantificar → cuantificar. Interfaz: avisos de rendimiento y de remanente contable |
| **Material no apto.** Calidad dictamina; Almacén da de baja una sola vez | Evaluación `no_apto` (Calidad). Mientras no se da de baja, queda identificado, retenido y fuera del disponible: en cuarentena conserva su existencia; si es material entregado, queda en el estado «no apto». La baja la registra quien tiene `inventario.ajustar`, con cantidad, motivo del catálogo y referencia a la evaluación (folio BJ), una sola vez y sin exceder lo dictaminado. En cuarentena es la única salida (merma «baja» ligada); lo entregado ya había salido con la entrega, así que la baja solo lo clasifica, sin otra salida | API: bajas simultáneas → 201 y 409; la base rechaza una baja excesiva. Navegador: reintento tras perder la respuesta → una sola baja |

### 10.2 Modelo y persistencia (migración `041_evaluacion_material_costos.sql`)

> **Consolidado el 2026-10-04 (§11.0).** Hoy es `041_cuarentena_evaluacion.sql` (cuarentena, evaluación y baja) y
> `042_costos_congelados.sql` (costo congelado y cargos). La devolución por UP ya no crea un registro de consumo: liga su
> movimiento a la custodia (§11.3). No hay costos «reconstruidos»: en una instalación nueva cada movimiento congela su costo
> al confirmarse.

- **`inventory_quarantine_items`**: registros en evaluación con su movimiento de entrada. Sus estados siempre suman lo
  ingresado: en evaluación, liberado, no apto por dar de baja y dado de baja. La retención es por cantidad: un disparador
  impide que la posición quede por debajo de lo que sigue en evaluación o pendiente de baja.
- **`inventory_material_evaluations`** (inmutable): sujeto (entrega o cuarentena), resultado, cantidad, medición (cantidad,
  unidad, factor, método y responsable), criterio aplicado (vacío = manual), justificación, quién y cuándo. Si es apto en
  cuarentena, guarda también el traspaso de liberación.
- **`inventory_material_disposals`** (inmutable): baja por evaluación, con motivo y nota. En cuarentena, además, la merma
  ligada.
- **Custodia por entrega**: agrega los estados no apto y dado de baja; la bitácora agrega «conservado», «no apto» y «baja»,
  con referencia a la evaluación o a la baja.
- **Devoluciones**: estado nuevo `sin_cuantificar`, con la medición y quién cuantifica.
- **Coherencia al confirmar** (disparadores diferidos):
  - custodia = bitácora;
  - evaluaciones aptas = conservado;
  - no aptos = bajas + pendiente;
  - registros = evaluaciones y bajas;
  - devoluciones en curso = devoluciones registradas o sin cuantificar.
- **Costo congelado (DEF-INV-05):** `inventory_movement_cost_snapshots` guarda, al confirmar cada movimiento, su costo con
  los tres métodos y su fuente. El promedio móvil por artículo se guarda en `inventory_cost_running`.
  `inventory_movement_costs` e `inventory_lot_costs` leen esos valores: editar el costo de referencia ya no cambia lo
  registrado.
- **Devolución por UP sobre material en custodia (migración `042_devolucion_up_custodia.sql`).** Un trabajo corregido
  puede aprobarse e incorporarse después; entonces la devolución por UP heredada vuelve a aplicarle:
  - nunca toma lo pendiente de evaluación, en devolución, consumido, perdido, no apto ni dado de baja. Antes de 042 tomaba
    lo no apto y lo dado de baja, porque la exclusión solo contaba los estados de 040;
  - lo conservado puede volver como sobrante. Pasa de asignado a devuelto con una entrada `devuelto_up` ligada al registro
    de esa devolución, verificada por la base;
  - antes de incorporar no hay UP, así que no hay devoluciones por UP previas que reinterpretar al crear la custodia.
- **Estructuras de 040 retiradas sin borrarlas.** El contrato de privilegios es aditivo, así que permanecen pero no se usan:
  - columnas `retained`, `released` y `hold_id`, obligadas a 0 o nulo por `sin_retencion_040`;
  - `inventory_return_releases`;
  - el comando `liberarDevolucion` (retirado).
  La base de trabajo no tenía devoluciones ni custodias de 040, así que no hubo nada que reinterpretar.

### 10.3 Recorridos en la interfaz

- **Inventarios → «Material entregado»** («Material entregado y en evaluación»). Indicadores y cuatro secciones:
  - entregas a trabajos corregidos o retirados;
  - devoluciones;
  - cuarentena;
  - no apto pendiente de baja.
- **Acciones por permiso:**
  - Resolver (`inventario.surtir`): consumido, perdido o devolución;
  - Evaluar (`calidad.liberar_material`): resultado, medición, responsable y justificación; si es apto en cuarentena,
    también el almacén destino;
  - Recibir y Cuantificar (`inventario.recibir`): con medición o sin cuantificar;
  - Dar de baja (`inventario.ajustar`).
  La historia muestra la bitácora, las evaluaciones y las bajas.
- **Movimientos.** Al traspasar a un almacén de cuarentena se avisa que el material queda en evaluación. La «Cuarentena» de
  lote es una retención del lote completo donde está: sigue siendo un mecanismo distinto y conserva su regla de liberación.
- **Unidades y rendimiento:** rendimiento estimado, atribuido (estimado) y remanente contable (no medido).
- **Conteos:** con un conteo ciego abierto, la lista muestra «—».
- **Corrección de órdenes:** el aviso dice que lo entregado queda pendiente de evaluación y no disponible.
- **Reintentos (DEF-INV-02):** todos los comandos del módulo conservan la clave de operación del mismo contenido hasta tener
  una respuesta definitiva.

### 10.4 Hallazgos de la auditoría (`ERP-AUDITORIA-INVENTARIOS.md`)

| Hallazgo | Estado | Evidencia o lo que falta |
|---|---|---|
| DEF-INV-01 · devolución concurrente | Corregido y verificado (cierre de la auditoría) | 20 carreras de dos devoluciones a almacenes distintos: siempre una aplica y la otra `DEVOLUCION_EXCEDE`; neto 0, sin excesos |
| DEF-INV-02 · clave al reintentar | Corregido y verificado (cierre de la auditoría) | Navegador: respuesta perdida en la red y reintento con la misma clave → un solo traspaso (un par de movimientos) y una sola baja |
| DEF-INV-03 · reservas al entregar | Corregido y verificado | Al entregar la última UP del trabajo, sus reservas abiertas se cancelan con la acción «Entrega del trabajo N…» y C baja. Las órdenes que nunca se aprueban dependen de DEC-INV-2 |
| DEF-INV-04 · conteo ciego | Corregido en la lista | Con el conteo abierto, sin diferencias ni esperado; tras enviarlo, sí. Ocultar Existencias a quien cuenta es DEC-INV-12 |
| DEF-INV-05 · costo histórico | Corregido y verificado | Editar la referencia no cambia el costo de lo registrado; lo nuevo toma la vigente. Reconstrucción en la base de trabajo idéntica al cálculo anterior (§10.5) |
| DEF-INV-06 · unidades abiertas | Corregido y verificado | 3 piezas de rendimiento 3 → 0.3333 + 0.3334 + 0.3333 = 1; se cierra sin merma. La fracción atribuida no vuelve como existencia (`DEVOLUCION_EXCEDE`). Qué hacer con el remanente es DEC-INV-4 (b) |
| DEF-INV-07 · controles de compra | **Pendiente de decisión** | ¿Se permite la OC manual cuando `requiere_aprobacion`? ¿Quién compra puede editar su política? ¿Aprobar exige otro permiso? (DEC-INV-12). Se probó rechazar la OC manual y se revirtió: era elegir una opción de negocio |
| DEF-INV-08 · rendimiento y reserva | Corrección mínima hecha y verificada | La compuerta de Calidad reconoce la reserva atendida por una unidad abierta. Al entregar, su pendiente se libera con acción registrada. Expresar la demanda en fracción es DEC-INV-4 (a) |
| DEF-INV-09 · la devolución no reabre la demanda | **Pendiente de decisión** (DEC-INV-6 (c)) | Ya no bloquea las correcciones: el material entregado tiene su flujo propio (§9 y §10) |
| DEF-INV-10 · reorden | Corregido y verificado | Las OC en borrador cuentan como «en pedido»; los faltantes se descuentan de la posición; el aviso usa el mismo cálculo. El tiempo de entrega y la cobertura multialmacén no estaban en la corrección mínima |
| DEF-INV-11 · surtido a trabajo entregado | Corregido y verificado | 409 `RESERVA_NO_SURTIBLE` |
| DEF-INV-12 · menores | Corregidos y verificados | Reportes declaran «existencia al {fecha}»; kardex por almacén; no se desactiva un artículo con una compra en proceso (`ARTICULO_EN_COMPRA`); la OC desde solicitudes rechaza artículos inactivos |
| §4.5 «Baja» solo para no apto | Corregido y verificado | La API exige estado caducado, dañado o bloqueado (`BAJA_NO_APLICA`); la baja por evaluación es la vía de lo no apto |
| §4.5 condición de la devolución por UP | **Pendiente de decisión** (DEC-INV-6 (b)) | Mientras tanto, quien devuelve puede elegir el almacén de cuarentena como destino y entonces Calidad lo evalúa |

### 10.5 Datos y configuraciones reemplazados

> **Sustituido el 2026-10-04 (§11.0 y §11.8).** Los datos de desarrollo se descartaron: la base de trabajo se recreó desde
> cero con la semilla nueva. Lo que sigue describe el tratamiento que se aplicó entonces.

- **Base de trabajo:**
  - respaldo previo `_respaldos/innovatech_erp_local-20261004-150035.dump`
    (sha256 `f8f082fd017f3d55395a984f5a5e25966ceac672349031ff670835063a2d1332`);
  - migración 041 aplicada;
  - después, `dev/erp/configurar-evaluacion.mjs`, con los comandos reales y la sesión de admin-lab: creó CUARENTENA y agregó
    el permiso al rol Calidad. Repetirlo no cambia nada.
  - después, un segundo respaldo, `_respaldos/innovatech_erp_local-20261004-152936.dump`
    (sha256 `415712a82d398154a641a50d0b823645a00642f6756aa51abd80b0c728a67453`), y la migración 042;
  - la API de trabajo (3120) se reinició con el código nuevo.
- **Costos de los 44 movimientos existentes:** se reconstruyeron una vez, con origen `reconstruccion`, en orden de registro y
  con la referencia vigente en cada fecha según la auditoría de ediciones.
  - La base de trabajo no tenía ediciones del costo de referencia, así que la reconstrucción es exacta.
  - Se comprobó restaurando el respaldo en una base de prueba: los 132 costos por movimiento (44 × 3 métodos) y los 54
    costos por lote son idénticos antes y después.
  - En otra base con ediciones anteriores a la auditoría del valor previo, ese costo **no puede recuperarse**: se usaría la
    referencia vigente al migrar. No se inventa otra.
- **Configuración:** el ámbito `inventario.reutilizacion` cambió el método de medición. El único valor de 040,
  `unidad_existencia`, se sustituyó por `conteo`, `pesaje`, `volumen` y `no_soportado`. Ninguna base tenía versiones
  guardadas de ese ámbito: la de trabajo, 0. Las pruebas usan bases nuevas.
- **Semilla:** el almacén CUARENTENA se describe como cuarentena general («material en evaluación de Calidad»).
- **Datos de prueba:** cada suite usa una base de prueba nueva con datos sintéticos.

### 10.6 Verificación

**Criterios de terminación de la autorización:**

| Recorrido | API | Navegador (Keycloak real; consulta a la base después de cada acción) |
|---|---|---|
| 1. Conservar lo compatible al corregir, sin doble descuento | «Calidad conserva lo compatible…» | E2E 1: Recepción corrige desde el tablero. Calidad evalúa apto 0.2 caja (= 1 disco), manual. La entrega sigue asignada; ni movimientos ni reservas nuevas; cobertura 0 |
| 2. Devolver parcialmente, recibir en cuarentena, evaluar y liberar | «devolver parcialmente…», «trasladar a cuarentena…», «recibir directamente en cuarentena…» | E2E 2: devolución 1.5. Se reciben 1 en CUARENTENA y faltan 0.5, que vuelven a pendiente. Calidad libera 0.6 al almacén de origen con traspaso y dictamen. E2E 3: traslado a cuarentena desde Movimientos y liberación por volumen |
| 3. Evaluar no apto y dar de baja una sola vez | «evaluar no apto y dar de baja una sola vez…» | E2E 2: no apto entregado (0.5) y en cuarentena (0.4). Cada uno tiene una sola baja: lo entregado sin otra salida; la cuarentena con una merma «baja» ligada |
| 4. Corregir con material ya consumido conservando su historial | «corregir con material ya consumido…» | E2E 1: tras otra corrección, lo consumido sigue con su entrada y su costo congelado; lo conservado vuelve a evaluación |
| 5. Reintentos y concurrencia sin duplicar | reintentos con la misma clave → mismo acuse; resoluciones, recepciones, evaluaciones y bajas simultáneas → una aplica; 20 carreras de devolución por UP sin exceso | E2E 2 y 3: respuesta perdida en la red y reintento → una baja, un traspaso y un par de movimientos. Bajas simultáneas de Almacén y Administración → 201 y 409 |
| 6. Sin permiso no se libera ni se da de baja | 403 sin operación registrada: evaluar (Almacén, Administración, Coordinación, Técnico y Recepción) y dar de baja (Calidad, Coordinación y Técnico). Delegación por un administrador y retiro del permiso | E2E: Almacén no ve «Evaluar» y Calidad no ve «Dar de baja» ni «Resolver»; las llamadas directas responden 403 sin operación |

**Suites** (arnés aislado, una base nueva por suite; evidencia en `_analisis/verificacion-evaluacion-material/`):
- **API completa: 177/177**, con 14 pruebas nuevas:
  - `material-correcciones.test.js` pasa de 10 a 15 pruebas (las 10 anteriores se reescribieron para 041);
  - `inventarios.test.js` pasa de 18 a 27, con 9 pruebas de la auditoría y la del kardex por almacén ajustada.
- **Navegador:**
  - material 4/4;
  - bloques B a G 11/11;
  - núcleo 13/13;
  - cierre 10/10;
  - bloque A 3/3;
  - Configuración 18/18. En la corrida con 041, «f3-inventarios» falló una vez: Escape no cerró el menú de acciones del
    almacén. Al repetirla y en la regresión final con 042 pasó: es intermitente, no se corrigió y queda anotada.
- **Barrido sin errores:**
  - pila de prueba: admin-lab, coordinador, recepcion, tecnico, almacen y calidad;
  - pila de trabajo: con 041, los mismos seis perfiles; con 042, admin-lab, almacen y calidad.
- **Suite heredada h021 aislada** (migraciones y costeo compartidos): 261 pruebas, 259 aprobadas, 0 fallos y 2 omitidas.
- **`npm test`:** 73 pruebas, 48 aprobadas, 0 fallos y 25 opcionales omitidas.
- **Lint y build:** correctos.
- **Base de trabajo:**
  - migraciones 041 y 042 aplicadas;
  - costos reconstruidos idénticos (§10.5);
  - `configurar-evaluacion.mjs` ejecutado dos veces: la segunda no cambió nada.

### 10.7 Pendientes reales

**Hechos operativos que no puedo comprobar** (no bloquean el código):
1. Criterios reales por material o familia: qué verifica Calidad y si lo devuelto exige evaluación. Hoy no hay ninguno y
   todo se evalúa manualmente.
2. Qué materiales se miden por pesaje o volumen y con qué factor por unidad. Hoy no hay conversiones de peso ni de volumen
   a la unidad de existencia: solo la presentación de compra.
3. Si existe físicamente un área de cuarentena separada que corresponda al almacén CUARENTENA.
4. Quién más debe recibir `calidad.liberar_material`. Hoy solo el rol Calidad, con un miembro en la base de trabajo.

**Decisiones de negocio con resultados distintos** (preguntas concretas en `ERP-AUDITORIA-INVENTARIOS.md` §6):
- **DEC-INV-12 y DEF-INV-07**:
  - ¿se permite la OC manual sin aprobación?;
  - ¿quien compra puede editar la política de compras?;
  - ¿aprobar exige otro permiso?;
  - ¿Coordinación traspasa y devuelve?;
  - ¿conteo ciego real?
- **DEC-INV-6:**
  - (a) reversión de recepciones, mermas y traspasos;
  - (b) condición de la devolución por UP;
  - (c) ¿devolver reabre la demanda? (DEF-INV-09);
  - (d) devolución a proveedor.
- **DEC-INV-4:**
  - (a) demanda de discos en fracción o piezas;
  - (b) remanente reutilizable como estado de la unidad abierta, en lugar de merma;
  - (c) identidad del disco;
  - (d) quién mantiene las recetas.
- **DEC-INV-2:** cuándo nace la reserva, qué pasa con las órdenes nunca aprobadas y qué hacer cuando E < C.
- **DEC-INV-1:** surtir frente a consumir (hoy se acepta un consumo adicional sin motivo).
- **DEC-INV-5:**
  - (c) cierre mensual;
  - (d) a quién se imputa la merma del remanente;
  - (e) fletes.
- DEC-INV-3, 7, 8, 9, 10 y 11, e INV-01 a INV-09 (valores de configuración reales).

**Sin cambios y separadas:**
- **Rutas compatibles (bloque D, BRE-01).** *Decididas y construidas el 2026-10-05 (opción c, §11.18).* Falta el catálogo de compatibilidad variante–línea–ruta, es decir, qué rutas
  admite cada producto o familia. También falta decidir si el cambio exige motivo y quién puede hacerlo. Hasta entonces, la
  API acepta cualquier ruta publicada (brecha registrada) y la interfaz no ofrece el selector.
- **Las cinco decisiones prioritarias (§4):**
  - DEC-1: qué hace el motor con los pasos opcional, condicional, paralelo y decisión;
  - DEC-2: quién ve el detalle clínico y los archivos;
  - DEC-3: qué visitas de destajo se pagan;
  - DEC-4: qué bloquea un equipo en falla; **Decidido por David el 2026-11-30, DV-1130-08 (docs/DECISIONES-DISCREPANCIAS-SPEC.md): un equipo bloqueado impide que entren piezas a su estación y un supervisor (`produccion.supervisar`) puede forzar el paso con un motivo en la bitácora; construido el 2026-12-01.**
  - DEC-5: quién ve la remuneración y los costos.
  Ninguna se tocó.

## 11. Inventarios: compras con aprobación, custodia de producción, demanda vigente y cierre técnico (2026-10-04)

Ejecuta la autorización consolidada de David del 2026-10-04: cerrar las brechas técnicas, completar los flujos autorizados y
presentar solo las decisiones que sigan abiertas. Abarca:
- el modelo consolidado en las migraciones 040–044 (§11.0);
- API, interfaz, permisos y pruebas;
- la instalación desde cero con una semilla nueva de Inventarios y su auditoría de consistencia;
- 35 bases de prueba antiguas eliminadas.

Las decisiones de Inventarios están en `ERP-INVENTARIOS-DECISIONES-ABIERTAS.md`. Al 2026-12-03 ninguna queda abierta: D4, D19 y D23 se quedan como hoy; D6 está construida (CX-02); D10, D12 y D22 están decididas y por construir (D13 se construyó el 2026-12-16, migración 273) (David, 2026-10-30; respuestas del 2026-12-16 en `docs/DECISIONES-DISCREPANCIAS-SPEC.md`); D5, D16, D21 y D25 ya están construidas, y D14 se cerró el 2026-12-16 porque el laboratorio no paga fletes ni importa (David, 2026-10-30 y, D16, 2026-11-10; `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261030.md` §3 y §4). D20 está aprobada y construida en §11.12 y §11.13; D24, cerrada en §11.14; las aprobadas el 2026-10-04, en §11.15. El estado de cada hallazgo de la
auditoría está en `ERP-AUDITORIA-INVENTARIOS-SEGUIMIENTO.md`.

### 11.0 Corrección de alcance: datos descartables, modelo limpio e instalación desde cero
Instrucción de David del 2026-10-04: «Estamos construyendo el sistema y los datos actuales son descartables. No necesitamos
migrar, reconstruir, conciliar ni preservar órdenes, movimientos, reservas, costos o configuraciones de prueba anteriores».
Sustituye las instrucciones que exigían conservar esos datos. La trazabilidad y la protección del historial siguen siendo
requisitos para las operaciones nuevas.
- **Eliminado:**
  - las nueve migraciones incrementales de estas fases (040–048), sustituidas por cinco consolidadas;
  - la compatibilidad con modelos descartados:
    - la custodia «de corrección» y su `origin`;
    - los surtidos con significado de salida cargada y su cargo `surtido_historico`;
    - los consumos sin versión del trabajo y los registros de consumo de tipo «devolución» (`inventory_consumptions.kind`);
    - la devolución por UP de material consumido directamente;
    - la retención por devolución (`retained`, `released`, `hold_id`, `inventory_return_releases`, `liberarDevolucion`);
    - los costos «reconstruidos» y el origen del costo congelado; el código `P0I03`;
  - las transiciones de datos: reparto de permisos de compra por rol, relleno de aprobaciones de solicitudes y OC,
    reconstrucción de costos y cambio de la regla de aviso;
  - la capacidad `retira` del contrato de privilegios y la creación de custodias al corregir (`custodiaDeTrabajos`): ninguna
    hace falta en una instalación nueva;
  - la semilla anterior de Inventarios: consumos directos sin reservas ni surtido para las órdenes entregadas, traspasos
    «surtido a fresado», mermas en producción ligadas a una UP y eventos marcados «omitidos» por Inventarios;
  - la base de trabajo anterior (§11.8).
- **Reconstruido:**
  - `040_custodia_produccion`: custodia por entrega, consumos, devoluciones (registradas, sin cuantificar, parciales y por
    UP), bitácora, cobertura, inutilización, demanda satisfecha y sus defensas;
  - `041_cuarentena_evaluacion`: cuarentena general, evaluación de Calidad y baja de lo no apto;
  - `042_costos_congelados`: costo por movimiento, promedio corriente, cargos de material y valor en custodia;
  - `043_compras_aprobacion`: el mismo modelo de aprobación, sin transición de datos;
  - `044_existencia_inicial_fechada`: la existencia inicial sintética admite la fecha de su carga;
  - sus contratos de privilegios (`src/privilegios/040…043`);
  - la devolución por UP (§11.3) y las lecturas, reportes e interfaz que distinguían modelos anteriores;
  - la semilla de Inventarios (§11.8) y la auditoría de consistencia (`src/dominio/consistencia-inventario.js`,
    `npm run erp:auditar-inventario`), que la semilla ejecuta al terminar.
- **Copias de referencia** de las migraciones y contratos sustituidos: en el área temporal de la sesión (no forman parte del
  proyecto ni se aplican).

### 11.1 Compras con aprobación y permisos separados (043)
- **Permisos:**
  - comprar (`inventario.comprar`): crear y editar borradores, enviar y recibir;
  - aprobar (`inventario.aprobar_compras`);
  - administrar la política (`inventario.politica_compras`, ajuste `inventario.compras`).
  - Comprar no da acceso a la política: Almacén la ve en solo lectura.
  - Se conceden por rol (Configuración → Roles y permisos). En la semilla los tiene Administración, que recibe todos los
    permisos salvo los dos que se asignan aparte.
- **Regla:**
  - con `requiere_aprobacion=true` (también sin ajuste guardado), toda OC, incluida la manual, se aprueba antes de enviarse o
    recibirse;
  - el borrador se crea y edita libremente;
  - con `aprobador_distinto`, quien crea o quien edita la OC no puede aprobarla (`APROBADOR_DISTINTO`).
- **Qué invalida una aprobación:** la huella de la OC cubre proveedor, almacén y líneas (artículo, cantidad y costo unitario).
  - Editar cualquiera de ellos vuelve la aprobación a pendiente y registra quién y cuándo editó.
  - Enviar con la huella cambiada da `APROBACION_VENCIDA`.
  - La nota o la fecha esperada no la invalidan.
- **Defensas en la base:**
  - solo la transición borrador→enviada exige la aprobación vigente y guarda la política aplicada (`send_policy`);
  - las líneas solo se editan en borrador;
  - después, solo acumula lo recibido.
- **Solicitudes:** la aprobación explícita se distingue de la automática (`approval_kind`). La OC creada desde solicitudes
  hereda la aprobación solo si todas fueron explícitas y, con aprobador distinto, ninguna la aprobó quien crea la OC.
- **Aviso:** «Solicitud u orden de compra por aprobar» se dirige a quien aprueba (regla de la semilla).
- **Interfaz (Compras → Órdenes de compra):**
  - insignia de aprobación;
  - Aprobar (con comentario) y Editar;
  - el envío queda bloqueado con el motivo visible;
  - en Solicitudes, sin permiso de aprobar se muestra «en espera de aprobación».

### 11.2 Surtir entrega a la custodia de producción; consumir descarga (040)
- **Significado único del surtido:**
  - sale del almacén y deja el material en la custodia de producción del trabajo: una custodia lógica por entrega, sin un
    almacén por trabajo. La base exige que la custodia refleje su movimiento y nazca asignada;
  - sigue siendo inventario valorado al costo de su salida (`inventory_custody_value`; «En custodia de producción» en Valor
    inventario y en la valuación de Finanzas);
  - no está disponible para otros trabajos;
  - no es costo de la orden.
- **Consumo** (siempre consumo; no hay otro tipo de registro):
  - desde lo entregado: un registro de consumo sin movimiento de almacén, ligado a su entrega, que descuenta la custodia y
    carga el costo de la entrega una sola vez;
  - directo de un almacén: salida y consumo en un paso.
  - La base exige que cada consumo desde custodia coincida con su entrada «consumido» y su custodia.
- **Costo de material de una orden** (`inventory_material_charges`) = consumos directos y desde custodia, más pérdidas y bajas
  de lo entregado. Lo usan Inventarios (Consumo por UP, reportes), Finanzas (rentabilidad) e Inteligencia.
- **Estado de materiales y compuerta de Calidad:** «consumido» exige que el consumo que satisface la demanda vigente la cubra
  y que no quede material entregado por resolver; «surtido» se muestra como «Material entregado».
- **Versión del trabajo:** cada consumo guarda la versión del trabajo con que se registró (la fija la base); lo consumido en
  una versión anterior conserva su costo, pero no cubre la demanda corregida.
- **Flujos que usan la custodia:** panel de surtido (contrato H1 intacto; en h021 nada cambia), corrección y retiro de
  trabajos, devolución por UP, resolución y evaluación de lo asignado, trazabilidad de Producción, «Surtido y consumo» (con
  totales de consumido, entregado y devuelto), detalle del lote y entrega de unidades (avisa del sobrante asignado). El
  reorden sigue midiendo las salidas del almacén.
- **Usos del lote y recall:** por orden, «salido a la orden» con lo consumido (directo o desde lo entregado) y lo que sigue en
  custodia; las estaciones son las de sus consumos. Antes solo contaba como consumo la salida directa.
- **Interfaz:**
  - hoja de consumo con origen «Entregado al trabajo (custodia)» o «Directo de un almacén», que precarga lo que falta por
    consumir;
  - etiquetas «Material entregado» y «por consumir»;
  - en «Material entregado»: filtro «En custodia de producción», acciones sobre lo asignado (resolver; no apto) y sobrante
    asignado de trabajos entregados.

### 11.3 Devoluciones según la demanda vigente (040)
- **Solo vuelve lo entregado y aún asignado.** La devolución por UP sale de la custodia del trabajo, por orden de entrega:
  cada entrega devuelve con su propio movimiento `devolucion`, al costo de esa entrega, y una entrada `devuelto_up` ligada a
  ese movimiento. Lo consumido (directo o desde la custodia), lo perdido y lo que está por resolver, en devolución o no apto no
  vuelven (`DEVOLUCION_EXCEDE`). La base exige que toda devolución al almacén venga de exactamente una entrega.
- **La devolución nunca reabre demanda por sí sola:**
  - excedente: sin necesidad;
  - sustitución: lo que el trabajo necesita se reserva por la vía normal (`reservarAdicional`);
  - reducción o retiro: rige la demanda corregida.
- **Necesidad:** demanda vigente − consumo que la satisface (menos lo inutilizado) − asignado − cobertura provisional −
  reservas abiertas, sin doble conteo. Una unidad abierta que atendió el artículo lo cubre.
- **Pérdida o no apto de lo asignado:** conserva su costo y repone la necesidad.
- **Consumo inutilizado** (Calidad o la supervisión de Producción, `inutilizarConsumo`): conserva historia y costo, deja de
  satisfacer la demanda y la necesidad se repone. La base impide inutilizar más de lo consumido en la versión vigente.
- **Interfaz:** en Movimientos → «Devolución de UP a almacén», primero la UP y después solo los lotes que tiene entregados sin
  consumir, con su cantidad.

### 11.4 Evaluación manual sin omitir restricciones (040–041)
- **«Apto» exige que el lote no tenga una restricción vigente:**
  - `LOTE_RETENIDO`: retención de cuarentena, bloqueo, dañado o recall;
  - `LOTE_VENCIDO`;
  - `INFORMACION_INSUFICIENTE`: sin fecha de caducidad registrada.
  - «No apto» siempre se admite.
  - Lo mismo rige el consumo desde lo entregado y la resolución «consumido» de lo asignado.
  - La interfaz muestra la restricción y deshabilita «Apto».
- **Sin criterio automatizado** (sin criterio configurado): Calidad evalúa a mano, con resultado explícito, medición,
  justificación y fecha.
- **Sin información para evaluar** (método no soportado, unidad sin conversión, lote sin caducidad): el material sigue
  retenido y nada se supone.
- **Evidencia que exige el sistema:**
  - cantidad medida, unidad, método, conversión aplicada y responsable;
  - resultado y justificación;
  - el criterio aplicable, si existe.
- **Lo devuelto por UP a cuarentena** queda en evaluación con su entrega de origen a la vista (folio de la entrada y orden).
- **Límites:** el sistema no verifica físicamente el material. Solo registra la evidencia y aplica las restricciones que
  conoce.

### 11.5 Recepciones sin cuantificar y cuantificación parcial (040)
- Lo recibido sin cuantificar sigue a la vista sin sumar existencias:
  - en Material entregado;
  - en el Resumen;
  - en el detalle del lote («Fuera de existencias, a la vista»), junto con lo que el lote tiene en custodia de producción.
- **Cuantificación parcial:**
  - lo medido entra a existencias una sola vez, con su movimiento, medición y factor;
  - el resto pasa a una devolución hija sin cuantificar, con la misma recepción física;
  - la última cuantificación deja como faltante lo que no apareció.
  - La base exige que el resto refleje a su madre y que madre más restos sumen exactamente lo registrado.
  - Se verificaron reintentos y concurrencia.
- **Discos:** se distinguen el rendimiento estimado, lo atribuido (estimado), el remanente contable (1 − atribuido) y lo
  aprovechable («sin medir»). La merma al cerrar la unidad dice «calculado, no medido».

### 11.6 Costos y procedencia (042)
- Cada movimiento congela su costo por método al confirmarse, en el orden en que se registra; cambiar la referencia no altera
  lo registrado y lo desconocido no vale cero.
- Una devolución vuelve al costo de su entrega; si la entrega no tenía costo, queda «sin costo» (no toma el promedio del
  momento).
- «Procedencia de los costos» en Valor inventario (`/inventario/costos/procedencia`):
  - **base del movimiento:** documento de compra, referencia congelada, promedio al registrar, heredado de la entrega o
    desconocido;
  - **fuente del costo de la existencia actual;**
  - **movimientos sin costo.**
- Las correcciones posteriores de valor no tienen todavía una vía: su política es una decisión abierta (D10).

### 11.7 Cierre técnico
- **Menú de Configuración intermitente:**
  - **Causa:** Radix arma su manejador de Escape después de que el menú toma el foco. Un Escape en esa ventana no cerraba el
    menú.
  - **Reproducción determinista** (`tests/configuracion-browser/estres-menu-escape.mjs`): 20/20 fallos antes.
  - **Corrección:** cierre controlado de respaldo en el `DropdownMenu` compartido. Después, 0/30, y 0/40 con la CPU ×6.
- **Pruebas omitidas:**
  - **25 de `npm test`:** recorridos de navegador y OIDC de los perfiles h021 y h022 (recepción, surtido, cuarentena,
    concesiones, lectura clínica).
    - Se activan por variable de entorno y exigen la pila y la base `_regression` del perfil h021 en 55435, que es la pila
      del otro proyecto y no se usa.
    - Impacto: el surtido heredado cambió en esta fase. Se sustituyó con la E2E de custodia, que surte desde el mismo panel
      heredado (`erp-custodia.e2e.mjs`), y con la E2E de cierre (retención en el panel).
  - **2 de h021 aislada (197 y 200):** exigen crear una base desechable con privilegios de superusuario y esperan 18
    migraciones del perfil h021. Están obsoletas para ese perfil.
- **DEF-INV-08:**
  - **Qué resolvió la corrección mínima:** la compuerta de Calidad acepta la reserva atendida por una unidad abierta, y el
    resto se libera con acción registrada al entregar.
  - **Qué falta:** la reserva sigue en discos enteros. Expresarla en fracción es D7.
- **Perfil h021:** la custodia y el bloqueo del trabajo en `surtido.js` corren solo en el perfil erp; h021 conserva su
  contrato tal cual. Las migraciones consolidadas también se aplican a h021 (sin datos de Inventarios erp).
- **Recall:** el cierre con baja bloquea la clave del artículo en todos los almacenes antes de leer saldos. Era la observación
  no confirmada de la auditoría; falta una prueba de la carrera.
- **Pruebas que dependían de estados inconsistentes:** una reserva de prueba (DEF-INV-10) se insertaba sobre un evento sin
  procesar y hacía fallar al despachador cuando una prueba posterior lo procesaba; ahora se procesa antes, como en las demás.
- **Bases de prueba:**
  - se eliminaron 35 bases antiguas `innovatech_erp_local_test_*` de la pila `inovatech-erp-dev`, con migraciones 024–034, sin
    marca del arnés, sin conexiones y creadas por subagentes de esta sesión;
  - se conservaron `innovatech_erp_local` de esa pila y todo lo demás;
  - evidencia en `_analisis/verificacion-fase11-inventarios/limpieza/`.

### 11.8 Instalación desde cero y datos sintéticos nuevos
- **Semilla de Inventarios** (`src/semillas/055_inventarios.js`): una línea de tiempo de ~210 días. Cada hecho se escribe en
  su instante y en orden, como lo escribirían los comandos y el despachador; así el saldo, la disponibilidad que decide cada
  reserva y el costo congelado de cada movimiento son los de ese momento. La existencia inicial (LOTE-SINTETICO-001) es el
  primer hecho (044).
- **Recorridos completos:** toda la demanda congelada de las órdenes se reserva al despacharse; el surtido entrega a la
  custodia cuando la unidad llega al primer nodo con material; el consumo descarga la custodia al pasar por el nodo de cada
  material. Las órdenes entregadas cerraron su demanda por consumo; las activas conservan reservas o material asignado según
  su avance.
- **Excepciones sembradas** (para probarlas desde la interfaz):
  - unidad abierta: OT-0036 fresa su corona del disco abierto y devuelve el disco entregado (costo heredado); OT-0024 se
    entregó con su disco aún asignado (sobrante por resolver, con aviso a Almacén);
  - sustitución: el tornillo de OT-0027 llegó con el blíster abierto, volvió a cuarentena (en evaluación) y se surtió otro;
  - pérdida: OT-0014 perdió 2 g de resina por un error de mezclado; su reserva adicional espera surtido;
  - retrabajo: OT-0020 inutilizó su colorante; el reemplazo está entregado y espera consumo;
  - recall: el lote ZR-2026-0790 entró en recall; sus usos quedan trazados y OT-0009 registró la devolución de sus discos
    para sustituirlos (por recibir) y volvió a reservar;
  - faltantes de tornillos (OT-0003, OT-0007, OT-0011) por un lote bloqueado, con la OC-00002 enviada;
  - lote vencido con existencia (CD-2025-0220), lote por vencer, retención de inspección (PO-2026-0950), mermas de almacén,
    conteo aprobado, conteo en revisión y conteo móvil;
  - compras en comparación, en aprobación y convertidas; OC-00001 recibida con costo de compra (la usa Finanzas CxP).
- **Consistencia:** la semilla termina con la auditoría (`auditarInventario`); cualquier falla aborta la instalación. La
  misma auditoría se ejecuta con `npm run erp:auditar-inventario` sobre cualquier base.
- **Base de trabajo `innovatech_erp_local`:** recreada desde cero (migraciones 001–044 y semilla nueva) en lugar de migrarse.
  - Respaldo previo: `_respaldos/innovatech_erp_local-20261004-195607.dump` (sha256 `41d9e68e…`); tenía 48 migraciones.
  - API de trabajo detenida por su PID y relanzada; las sesiones abiertas en el navegador deben iniciarse de nuevo.
  - Auditoría limpia (solo el aviso intencional del sobrante de OT-0024); `configurar-evaluacion.mjs` no cambia nada; barrido
    de 6 perfiles sin errores.

### 11.9 Verificación (arnés aislado, una base nueva por suite)
- **Instalación desde cero:** base nueva → migraciones 001–044 → todas las semillas → auditoría: «Inventarios consistente».
- **API:** 206/206.
  - `consistencia-inventario` (3): la historia sembrada es consistente y recorre los casos que la auditoría vigila; sigue
    limpia tras un recorrido completo con los comandos; detecta una inconsistencia introducida a propósito.
  - `semilla-recorridos` (6): desde los casos sembrados, con los comandos reales: devolución por recall recibida a cuarentena
    al costo de su entrega, sin liberarse (lote en recall), no apta y dada de baja; tornillo en cuarentena liberado al almacén
    de su entrega; sobrante de un trabajo entregado devuelto, recibido sin cuantificar y cuantificado; reserva por pérdida
    surtida y consumida (materiales consumidos); colorante del retrabajo consumido; OC de tornillos recibida y faltantes
    protegidos; auditoría limpia al final.
  - `custodia-produccion` (11), `material-correcciones` (16), `compras-aprobacion` (8) e `inventarios` (27), actualizadas al
    modelo nuevo (la devolución por UP ya no toma consumo directo; sin `origin`, `kind` ni costos reconstruidos).
- **Navegador:** custodia 1, material 4, compras 1, finanzas 9, bloques 11, núcleo 13, cierre 10, bloque A 3;
  Configuración 18 recorridos; Inteligencia 24 pasos.
  - Núcleo y cierre se ajustaron a los datos nuevos: la prueba del consumo directo elige una UP sin material entregado, y la
    de trazabilidad cuenta también los consumos desde lo entregado.
- **Barrido:** 6 perfiles sin errores, en una base de prueba y en la base de trabajo recreada.
- **Otros perfiles y herramientas:** h021 aislada 261/259/0/2; `npm test` 73/48/0/25; lint y build.
- **Evidencia:** `_analisis/verificacion-fase12-inventarios/` (ver su LEEME).

### 11.10 Pendientes reales
- **Fase 17 (§11.16):** se construyó lo aprobado el 2026-10-04: D1, D2 (a) y (b), D3, D7, D8, D9, D11, D17, D18, la prueba
  de D26, los recuadros de datos del laboratorio y las recetas de referencia investigadas.
  - Queda como pendiente técnico la parte de D15 que corrige recepciones contra OC y consumos.
- **Pendientes técnicos aprobados el 2026-10-04, sin construir (§11.15; estado antes de la fase 17):**
  - D1, D2 (a), D3, D7, D8, D9, D11 (con su nota previa a la captura), D15, D17 y D18;
  - la prueba del caso de solo descripción de D26;
  - los recuadros de aviso en las pantallas que necesitan datos del laboratorio.
- **Pendientes técnicos anteriores:** la lista quedó resuelta o pasó a decisión en la fase 13 (§11.11):
  - tiempo de entrega y cobertura multialmacén (DEF-INV-10 d–e): lo informativo, hecho; la regla de compra es D22;
  - prueba de la carrera del recall: hecha (Obs. 1); además se corrigió el interbloqueo de la recepción contra OC (Obs. 2);
  - «baja solo no apto»: el servidor ya lo exigía (la fila del seguimiento estaba desactualizada); FEFO: sugerido en
    pantalla; que sea obligatorio es D23;
  - mejoras opcionales de la auditoría (§4.3): exportaciones CSV, saldo a una fecha, FEFO sugerido, adjuntos del artículo y
    de la recepción, y conciliación en «Salud del dato», hechas. El registro de diferencias en la recepción es D21; el valor
    a una fecha depende de D11 y D12.
  - De esa lista no queda nada abierto. Siguen sin cambios mejoras P3 de la auditoría que no estaban en ella: presentaciones y conversiones de compra (C1.06, C1.07), genealogía de más de un nivel (C7.10), reconteos
    (C8.07), informe de ajustes (C11.12), rotación (C11.13) y captura móvil con escáner (C13.04).
- **Decisiones:**
  - **Abiertas (al cerrar la fase 17):** D4–D6, D10, D12–D14, D16, D19, D21–D23, D25 y D27, más DEC-INV-11 y los
    números de serie (INV-02). D2 (b) se decidió y construyó en la fase 17.
    - **Estado al 2026-12-03:** D27 está construida (2026-10-05, §11.22). D4, D19 y D23 se quedan como hoy, y D6 está
      construida (CX-02). D5, D10, D12–D14, D16, D21, D22 y D25 están decididas y por construir (David, 2026-10-30; D16,
      2026-11-10). Los números de serie no se usan (INV-22/INV-23, informativo en `docs/PREGUNTAS-LABORATORIO.md` §4).
  - **Decididas el 2026-10-04 (§11.15):** D1, D2 (a), D3, D7, D8, D9, D11, D15, D17, D18 y D26; DEC-INV-10 no aplica.
  - D20 quedó aprobada y construida en las fases 14 y 15 (§11.12, §11.13); de ella nacen D25 y D26. D24 se cerró por
    decisión de David: el laboratorio nunca custodia material de clientes (§11.14).
  - Bloquean operar con datos reales: construir D17, D18, D9 y D11 (con su nota), y que el laboratorio dé sus recetas
    reales.
  - La observación de la fase anterior (un trabajo que consume menos que su receta no queda satisfecho) quedó resuelta con
    D20: la diferencia aceptada cierra el pendiente sin consumo ficticio.
- **Datos operativos:**
  - criterios reales;
  - mediciones y factores;
  - área física de cuarentena;
  - recetas reales y rendimiento por disco y producto (D7, D9);
  - responsables de liberación;
  - requisitos técnicos, motivos de consumo superior y responsable técnico de las diferencias (D20);
  - categorías de merma;
  - si se rastrean los discos pieza por pieza (D9);
  - el archivo de la carga inicial (D17).

### 11.11 Fase 13 · propuesta D20 y pendientes técnicos (2026-10-04)

Instrucción de David del 2026-10-04: preparar la decisión D20 sin registrarla como aprobada, y continuar con los pendientes
técnicos de §11.10, distinguiendo los que tienen comportamiento definido de los que requieren una decisión. Se mantiene la
instalación desde cero con datos descartables: no hay migraciones nuevas (la base sigue en 001–044) ni compatibilidad con
datos anteriores.

#### 11.11.1 D20: propuesta, no aprobada
- Está en `ERP-INVENTARIOS-DECISIONES-ABIERTAS.md` (D20). Distingue tres conceptos de una línea de receta: la cantidad
  estimada (planificar y reservar), el consumo real y la condición técnica obligatoria (solo cuando un criterio la
  establezca).
- Compara menor consumo, consumo exacto, mayor consumo y consumo cero (no necesario, sustituido, falta registrar): qué
  registra el usuario; qué pasa con la demanda, las reservas, la custodia, las existencias y los costos; quién acepta la
  diferencia; qué comprueba la compuerta de materiales y qué corresponde a Calidad.
- Plantea cinco elecciones independientes (E1–E5) con su recomendación. Nada se construyó ni se registró como aprobado. No
  aprueba D7 ni convierte fracciones estimadas de discos en mediciones.

#### 11.11.2 Pendientes técnicos resueltos
- **Carrera del cierre de recall (Obs. 1).** Prueba determinista: una entrada del lote a otro almacén queda en curso (su
  transacción tiene la clave almacén–artículo); el cierre con baja la espera y la da de baja también. Con el bloqueo
  anterior (solo los almacenes con saldo) la prueba falla.
- **Interbloqueo en la recepción contra OC (Obs. 2).** Confirmado: los lotes nuevos se creaban en el orden del cuerpo, y dos
  recepciones con los mismos lotes en orden inverso se interbloqueaban (el reintento del comando lo ocultaba). Ahora se
  crean en orden de artículo y código, como en la recepción general. Prueba determinista: sin la corrección, 1
  interbloqueo; con ella, 0. `commands.js` cuenta los reintentos por código para poder comprobarlo.
- **FEFO sugerido (C7.08).** El consumo directo, los traspasos y la apertura de unidades ordenan las posiciones por
  vencimiento y marcan como sugerida la elegible con existencia libre que vence primero. Si se elige otra que vence
  después, la hoja lo avisa. Es una sugerencia: se registra el lote que realmente se usa (que sea obligatorio es D23).
- **«Baja solo no apto» (C12.15 b).** Ya lo exigía el servidor (409 `BAJA_NO_APLICA`, con su prueba); se corrigió la
  documentación.
- **Conciliación en «Salud del dato» (C12.11).** La auditoría de consistencia aparece en Inteligencia: una fila si todo
  cuadra; un conflicto por comprobación con diferencias, con referencias legibles (folio, trabajo, artículo, lote, almacén)
  que solo ve quien consulta Inventarios. El sobrante de trabajos entregados y la demanda sin procesar son brechas.
- **Bitácora (C12.03).** Comprobación `OPERACION_SIN_BITACORA`: cada operación confirmada de un comando de Inventarios
  tiene su entrada. Una prueba fija que la lista de comandos coincide con las rutas registradas. La historia sembrada no
  cuenta (no pasó por los comandos).
- **Integridad del esquema (C12.10).** `esquema-integridad.test.js`: todas las llaves foráneas validadas; entre tablas de un
  laboratorio incluyen `laboratory_id` en ambos lados; toda tabla de un laboratorio pertenece a él por llave foránea; la
  llave primaria incluye `laboratory_id` salvo en cuatro tablas de autenticación con llave global por diseño.
- **Exportaciones CSV (C11.15).** Existencias, kardex, valor por artículo y saldo a una fecha. Mismo formato que la
  exportación de órdenes (UTF-8 con BOM, CRLF; los textos que parecen fórmula se neutralizan, los números no). Usan los
  mismos filtros que cada pestaña. El kardex agrega un rango de días y, solo con `inventario.costos`, el costo congelado
  de cada movimiento y su importe. Nunca se truncan: más de 50 000 filas piden acotar con filtros.
- **Saldo a una fecha (C11.03).** `/inventario/saldos`: saldo por posición al cierre de un día del laboratorio, sumando el
  libro hasta la medianoche local. En Reportes → «Saldo a una fecha», con CSV. Solo cantidades.
- **Adjuntos (C1.12, C3.09).** Entidades de archivo `articulo` (ficha técnica; adjunta quien configura el inventario) y
  `recepcion` (comprobante de la recepción general; adjunta quien recibe).
- **Reorden (DEF-INV-10 d–e), solo informativo.** Cobertura del artículo en todos los almacenes (un almacén que abastece a
  otro por traspasos no consume, pero su existencia se agota), tiempo de entrega del proveedor habitual y aviso cuando la
  cobertura del artículo no lo alcanza. La sugerencia sigue siendo máximo − posición.

#### 11.11.3 Pasan a decisión (registradas, no aprobadas)
- **D21 · Diferencias en la recepción (C3.05 b):** el efecto de lo faltante y lo dañado en existencias y en la OC.
- **D22 · Reposición:** tiempo de entrega e inventario de seguridad en la regla, y abastecimiento interno (DEF-INV-10 d–e,
  C10.05).
- **D23 · FEFO obligatorio o sugerido** (C7.08, C12.15 d).
- **Valor a una fecha (C9.07):** depende del método de costeo (D11) y del cierre de periodos (D12); el saldo a una fecha ya
  existe.

#### 11.11.4 Verificación (arnés aislado, una base nueva por suite)
- **Instalación desde cero:** «Inventarios consistente», con las comprobaciones nuevas (24 de error y 3 avisos).
- **API:** 219/219 (13 pruebas nuevas). El primer intento dio 218/219: el fixture de la prueba de saldos dejaba un ajuste
  sin documento a nombre de Almacén, y la prueba del kardex exige que no haya ninguno; va a nombre de Administración y se
  repitió la suite completa.
- **Las pruebas de concurrencia fallan con el comportamiento anterior:** la recepción contra OC con lotes en el orden del
  cuerpo produce 1 interbloqueo; el cierre de recall que solo bloquea almacenes con saldo no espera la entrada simultánea.
- **Navegador:** custodia 1, material 4, compras 1, finanzas 9, bloques 11, núcleo 13 (con la aserción FEFO), cierre 10,
  bloque A 3 y consultas 1 (nueva); Configuración 18 recorridos; Inteligencia 24 pasos.
  - En la regresión, bloques dio 10/11: falló «G · Producción … inicio de semana» (el mapa de calor mostró «Lun» después de
    cambiar el inicio a domingo y recargar). Es código y prueba ajenos a esta fase; repetida sola, 11/11. Queda como prueba
    intermitente por investigar.
- **Barrido:** 6 perfiles sin errores, en una base de prueba y en la base de trabajo.
- **Otros:** h021 aislada 261/259/0/2; `npm test` 73/48/0/25; lint y build.
- **Base de trabajo:** sin cambios de esquema ni de datos; la API de trabajo se reinició por su PID (81656 → 71108) para
  cargar el código nuevo.
- **Evidencia:** `_analisis/verificacion-fase13-inventarios/` (ver su LEEME).

#### 11.11.5 Archivos
- API:
  - `src/modulos/inventarios/exportaciones.js` (nuevo);
  - `lecturas.js` (filtros y consultas de existencias, kardex y valor compartidos con las exportaciones);
  - `abastecimiento.js` (orden de creación de lotes) y `abastecimiento-sql.js` (cobertura del artículo y entrega);
  - `modulos/inventarios.js` (entidades `articulo` y `recepcion`; registro de exportaciones);
  - `dominio/consistencia-inventario.js` (referencias legibles, bitácora);
  - `dominio/inteligencia.js` (conciliación en Salud del dato);
  - `commands.js` (conteo de reintentos).
- Interfaz:
  - `PosicionSelect` (FEFO) en `ConsumoSheet`, `MovimientoSheet` y `UnidadesRendimiento`;
  - `ExportarCsv` (en `ui.jsx`) en Existencias, Movimientos (con rango de días) y Valor inventario;
  - `SaldosFecha` en Reportes;
  - evidencias en la ficha del artículo y en el comprobante de recepción;
  - cobertura y entrega en Reorden.
- Pruebas:
  - nuevas: `exportaciones-inventario.test.js`, `esquema-integridad.test.js` y `tests/erp-inventario-consultas.e2e.mjs`;
  - ampliadas: `consistencia-inventario` (bitácora), `inventarios` (recall concurrente, adjuntos, reorden),
    `compras-aprobacion` (recepciones concurrentes), `inteligencia` (conciliación) y el núcleo E2E (FEFO).

### 11.12 Fase 14 · D20 aprobada: diferencias entre lo estimado y lo consumido (2026-10-04)

> **Actualizado en la fase 15 (§11.13).** Lo que cambió respecto de lo escrito abajo:
> - el exceso vuelve a ser solo lo que supera el estimado (E5-2). El consumo posterior a una aceptación ya no es «consumo
>   superior a lo previsto»: es cobertura duplicada, que se registra con la constancia de quien consume (D25);
> - el resultado negativo de la revisión técnica se llama «no confirmada», no «devuelta»: regresa la solicitud y no mueve
>   material;
> - la custodia del material sustituto también impide aceptar una sustitución;
> - la corrección técnica sin demanda nueva reserva otra vez lo que la aceptación había liberado.
> Las frases afectadas se corrigieron aquí mismo, con la referencia a la fase 15.

> **Actualizado en la fase 16 (§11.14).** David decidió que el laboratorio nunca custodia material de clientes. La regla 3
> se retiró con todo lo que la implementaba (causa, datos, lecturas, CSV, efectos en costos, interfaz y el caso sembrado de
> OT-0022, que ahora es «no fue necesario»), y esta sección ya no la describe. Las pruebas citadas aquí y en §11.13 usan la
> numeración de su fase, que es la de su evidencia.

Instrucción de David del 2026-10-04: aprueba D20 con E1-2, E2-1, E3-2, E4-2 y E5-2 y nueve reglas, y sustituye las
propuestas anteriores. Pide implementar el recorrido completo en API, interfaz, permisos, reportes y pruebas. Se mantiene
la instalación desde cero con datos descartables, sin compatibilidad con modelos eliminados. No aprueba D7 ni las demás
decisiones. No se inventan tolerancias ni propiedades técnicas. Autoriza además investigar y corregir la prueba
intermitente del mapa de calor (§11.12.6).

#### 11.12.1 Modelo (migración 045)
- **Línea de demanda:** trabajo, versión vigente y artículo. `inventory_material_line` separa cinco cantidades:
  - **estimado:** la demanda del último evento `orden_enviada` de la versión vigente (líneas y cobertura de material), sin
    las reposiciones `material_adicional`;
  - **real:** el consumo de la versión vigente menos lo inutilizado;
  - **aceptado:** la suma de las diferencias aceptadas de la versión vigente;
  - **pendiente:** máx(0, estimado − real − aceptado). Vale 0 en una línea atendida por una unidad abierta (D7);
  - **exceso:** máx(0, real − estimado) (E5-2). Fase 15: además, aceptado vigente = mín(aceptado, máx(0, estimado −
    real)) y cobertura duplicada = aceptado − aceptado vigente (§11.13.1).
  - La demanda queda satisfecha con pendiente 0. Esa misma función usan la reposición de necesidades, el estado de materiales
    y la compuerta de Calidad.
- **`inventory_demand_differences`:** un registro por diferencia. Es inmutable salvo su revisión, que pasa una sola vez de
  «en revisión» a aceptada o no confirmada (fase 15; antes «devuelta»). Guarda:
  - la causa (menor consumo, no fue necesario o sustitución), el motivo y la cantidad;
  - el estimado, el real y el pendiente al momento de pedirla;
  - quién la pidió, la operación y la fecha;
  - las razones de revisión, y los requisitos aplicables con la revisión del ajuste que los definía;
  - la revisión: resultado, motivo de devolución, nota, requisitos confirmados, quién y cuándo. Los motivos de devolución
    son pendiente de registrar, información insuficiente, requisito no cumplido, causa incorrecta y otro (fase 15: motivos
    de no confirmación);
  - la sustitución: artículo y unidad utilizados y nota del requisito. Los consumos reales quedan ligados en
    `inventory_difference_consumptions`: son del mismo trabajo y versión, y no pueden ligarse a otra diferencia que no esté
    devuelta;
  - la diferencia anterior, cuando se reevalúa después de una corrección.
- **Defensas en la base:**
  - la cantidad no supera el pendiente;
  - el menor consumo exige real > 0; «no fue necesario» exige real 0;
  - la revisión es obligatoria cuando hay razones;
  - una sustitución necesita al menos un consumo ligado (comprobación diferida);
  - se rechazan los trabajos retirados y la aceptación en una versión que ya no es la vigente.
- **`inventory_consumptions`:** guarda `excess_quantity` y su motivo del catálogo `motivos_consumo_adicional`. Un
  exceso mayor que cero exige motivo, y viceversa. En una unidad abierta el exceso es 0.
- **Permisos:**
  - `produccion.aceptar_diferencias`: Coordinación;
  - `calidad.revisar_diferencias`: Calidad;
  - ambos se asignan por roles. Administración no los recibe por omisión.
- **Ajuste `calidad.requisitos_tecnicos`** (Configuración → Calidad → «Requisitos técnicos de material»): requisitos
  explícitos por artículo o familia, generales o de un producto. Pueden ser un mínimo por unidad del producto o una
  condición. La semilla no trae ninguno.
- **Catálogo `motivos_consumo_adicional`** (Configuración → «Motivos de consumo superior a lo estimado»): capa adicional,
  repetición, sustitución y fuera de receta. Son ejemplos sintéticos.

#### 11.12.2 Las reglas, construidas (la 3 se retiró en la fase 16)
1. **Aceptación y permisos.** `POST /inventario/diferencias` exige `produccion.aceptar_diferencias`. Quien registró el
   consumo puede aceptar su propia diferencia si tiene el permiso. Quedan registrados quién pidió y quién revisó, cada uno
   con su operación y su entrada de bitácora.
2. **Consumo cero.** Si el estimado es positivo y el real es 0, la diferencia queda en revisión. La confirma o no la confirma
   quien tiene `calidad.revisar_diferencias` (`POST /inventario/diferencias/:id/revision`); el permiso de aceptar no basta.
   «Consumo pendiente de registrar» no es una causa sino un motivo de devolución: la línea sigue pendiente hasta que se
   registra el consumo.
3. *(Retirada en la fase 16: el laboratorio nunca custodia material de clientes; §11.14.)*
4. **Devoluciones y sobrantes.** Mientras la línea tenga material asignado o por resolver en la custodia del trabajo, la
   aceptación se rechaza (409 `CUSTODIA_POR_RESOLVER`). Lo devuelto sigue las reglas vigentes de recepción, cuarentena y
   evaluación. Aceptar no libera retenciones ni pone disponible un sobrante.
5. **Consumo superior.** La parte que lleva el real por encima del estimado exige un motivo del catálogo (422
   `MOTIVO_EXCESO_REQUERIDO`), tanto en el consumo directo y desde la custodia como al resolver material entregado.
   (Fase 15: la que cubre lo aceptado pide la constancia de quien consume, no un motivo; §11.13.1.)
   - Permisos, disponibilidad, custodia y reservas de otros trabajos se validan como siempre.
   - El retrabajo sigue su vía (inutilizar y reponer), sin duplicar consumos ni cargos.
6. **Sustituciones.**
   - La diferencia liga los consumos reales del artículo utilizado, que se registran antes con su motivo de exceso.
   - Registra la cantidad sustituida, que no puede superar el pendiente, y la nota del requisito.
   - Siempre pasa por revisión técnica, que es la autorización explícita.
   - Una sustitución parcial deja el resto pendiente y lo vuelve a reservar.
   - No se calculan equivalencias.
7. **Requisitos técnicos.** La receta no es un mínimo.
   - Si aplica un requisito de mínimo, no se acepta una diferencia que deje el real por debajo (409 `REQUISITO_TECNICO`).
   - Toda línea con requisito pasa por revisión, y la revisión confirma cada uno (422 `REQUISITOS_SIN_CONFIRMAR`).
   - Si el criterio del artículo indica que no puede medirse, también hay revisión.
8. **Trazabilidad y concurrencia.**
   - Cada diferencia queda ligada al trabajo, la versión y la línea.
   - La aceptación declara la versión del trabajo y el pendiente que vio quien acepta (`expected_work_revision`,
     `expected_pending`). Una corrección que llega antes la rechaza (409 `VERSION_DISTINTA`); un consumo que llega antes
     cambia el pendiente (409 `PENDIENTE_CAMBIO` o `SIN_DIFERENCIA`).
   - Un consumo que llega después de una aceptación y la contradice exige la constancia de quien consume (fase 15: 409
     `CUBRE_DIFERENCIA_ACEPTADA` sin ella) y deja la línea con cobertura duplicada visible. Así, aceptación y consumo
     simultáneos nunca quedan en contradicción silenciosa. Las pruebas fuerzan cada orden de llegada con la corrección y con
     el consumo.
   - La fila del trabajo se bloquea en aceptación, revisión, consumo (ambas vías), surtido heredado, devolución,
     corrección e inutilización. Por eso aceptación, consumo y corrección se serializan.
   - Hay como máximo una diferencia en revisión por línea. Repetir con la misma clave devuelve el mismo acuse.
   - Una corrección deja las diferencias como historia de su versión: no se confirman en otra (409 `VERSION_DISTINTA`) ni
     se trasladan solas. Se reevalúan en la versión vigente con una diferencia nueva ligada a la anterior.
9. **Efectos del cierre.** Estimado, real y aceptado se guardan por separado.
   - La aceptación cancela la reserva abierta de la línea con su acción registrada. Si aún queda necesidad (sustitución
     parcial), la vuelve a reservar por la vía normal.
   - No crea consumo, merma, movimientos ni cargos.
   - La inspección del producto en Calidad no cambia.

#### 11.12.3 Interpretaciones aplicadas (lectura más natural; no se volvió a preguntar)
- La aceptación cierra todo el pendiente de la línea. La sustitución es la excepción: cierra solo la cantidad sustituida.
- Las líneas atendidas por una unidad abierta quedan fuera, porque D7 no está aprobada. Las atribuciones de unidad abierta no
  se evalúan como exceso.
- Hay revisión obligatoria con consumo cero, sustitución, requisito técnico aplicable o artículo cuyo criterio de
  reutilización indica que no puede medirse (`metodo_medicion = 'no_soportado'`).
- La sustitución se registra después del consumo real del material utilizado. Ese consumo lleva su motivo de exceso.
- (Sustituida en la fase 15.) El consumo que cubre lo aceptado no es consumo superior: es cobertura duplicada, con
  constancia y visible (§11.13.1). Así se cumple la regla 8 sin rechazar consumo real.
- Los requisitos técnicos viven en un ajuste de Calidad, no en la receta.
- Una misma persona con los dos permisos puede pedir y revisar. Quedan registradas ambas acciones con su responsable.

#### 11.12.4 Interfaz, reportes y avisos
- **Inventarios → «Diferencias de consumo»** (pestaña nueva):
  - lista por línea con filtros (por cerrar, en revisión, aceptadas, no confirmadas, cobertura duplicada, reevaluar, exceso,
    fuera de D20 y todas; fase 15), búsqueda y CSV;
  - detalle con estimado, real, aceptado, pendiente y exceso; aviso de custodia por resolver; requisitos, consumos y
    registro;
  - diálogo para aceptar: causa, motivo, sustitución y aviso de que irá a revisión;
  - diálogo para revisar: resultado, motivo de devolución, requisitos y nota;
  - reevaluación después de una corrección.
- **Hoja de consumo:** muestra «estimado · real · por consumir» como referencia (y lo aceptado, si lo hay), sin precargar
  la cantidad («Usar estimado»). El motivo es obligatorio cuando el consumo supera lo estimado; la constancia, cuando
  cubre lo aceptado (fase 15).
- **Material entregado:** al resolver como consumido, se elige el motivo cuando supera lo estimado; el servidor lo exige.
- **Reportes:** bloque «Diferencias entre lo estimado y lo consumido», con las solicitudes por causa y estado y el consumo
  superior por motivo.
- **Configuración:**
  - requisitos técnicos y catálogo de motivos;
  - permisos «Aceptar diferencias de material» y «Revisión técnica de diferencias de material»;
  - aviso «Diferencia de material por revisar», dirigido a quien revisa.
- **Inteligencia → Salud del dato:** brecha «diferencias en revisión».
- **Auditoría de consistencia:** comprobaciones `CONSUMO_SUPERIOR_SIN_MOTIVO`, `DIFERENCIA_EXCEDE_ESTIMADO` y
  `DIFERENCIA_RESERVA_ABIERTA`. La bitácora incluye los dos comandos nuevos.

- **Permisos de lectura en Configuración:**
  - el ámbito `calidad.requisitos_tecnicos` se lee con `calidad.leer`, como los demás ámbitos de Calidad;
  - el catálogo de motivos se lee con `produccion.leer`; la hoja de consumo recibe los motivos por `/inventario/catalogos`;
  - quien acepta o revisa ve los requisitos aplicables en la lectura de la línea;
  - la primera versión también los abría a `inventario.leer`. La regresión lo detectó: Finanzas veía la categoría
    «Calidad y checklist» y el catálogo en Producción (`f3-visibilidad` y `configuracion-formularios`).

#### 11.12.5 Semilla
- **OT-0025:** menor consumo de porcelana opaca; el sobrante de 2 g vuelve al almacén y Coordinación acepta la diferencia.
- **OT-0019:** consumo superior de 2 g de porcelana opaca, con el motivo «capa adicional».
- **OT-0022:** el tornillo de pilar «no fue necesario»; el entregado vuelve a cuarentena y Calidad confirma la diferencia
  (fase 16).
- **OT-0016:** colorante «no fue necesario», en revisión técnica.

#### 11.12.6 Defecto encontrado por la prueba de carrera con la corrección
- **Síntoma:** si una corrección del trabajo llegaba mientras una aceptación o una revisión esperaba el bloqueo del trabajo,
  la operación respondía 404 «trabajo inexistente», en lugar de detectar el cambio de versión.
- **Causa:** el bloqueo leía el trabajo con un join a `work_versions` en la misma consulta. Al soltarse el bloqueo,
  PostgreSQL (READ COMMITTED) revalida la fila nueva del trabajo (versión 2) contra la instantánea anterior de
  `work_versions` (solo la versión 1); el join no encuentra pareja y la fila desaparece del resultado.
- **Corrección:** primero se bloquea la fila del trabajo sola; después, en otra consulta, se lee su versión vigente. La
  prueba, con el orden forzado, falla con el bloqueo anterior (`pruebas-intermedias/08`: 404 en lugar de 409) y pasa con el nuevo.
- Los demás bloqueos del trabajo de Inventarios ya eran de la fila sola. Los bloqueos con join de otros módulos no se
  tocaron: solo fallan si una operación concurrente cambia la columna del join, y no hay evidencia de que ocurra.

#### 11.12.7 Prueba intermitente del mapa de calor: falla la prueba, no el producto
- **Síntoma:** en la regresión de la fase 13, «G · Producción … inicio de semana» (`erp-bloques`) mostró «Lun» después de
  cambiar el inicio de semana a domingo y recargar. Sola, pasaba.
- **Causa comprobada:**
  - `guardarConfiguracion` esperaba el aviso «Configuración guardada»;
  - el aviso del guardado anterior de la misma prueba («Mostrar entregadas», segundos antes) seguía en pantalla;
  - la espera se cumplía antes de que el guardado propio llegara al servidor, y la recarga leía la configuración anterior.
- **Reproducción determinista** (`_analisis/verificacion-fase14-inventarios/mapa-calor/`): se retiene el guardado con un
  bloqueo de su fila en `settings_current`.
  - Con la espera anterior: termina en 39 ms sin que se haya guardado nada, y la recarga muestra «Lun».
  - Con la espera corregida, que espera a que desaparezca la barra «Cambios sin guardar» (solo ocurre con la respuesta
    del servidor): sigue esperando mientras el guardado está retenido, termina 290 ms después de liberarlo, y la recarga
    muestra «Dom».
- **Producto:** sin defecto. El guardado y la lectura del inicio de semana son correctos, y la barra de cambios sin guardar
  solo desaparece cuando el servidor confirma.
- **Corrección:** la espera de `erp-bloques` y la de los recorridos de Configuración que esperaban igual (`f1-admin-1`,
  `f1-admin-2`, `f1-admin-3`, `f1-ambitos` en dos puntos y `f1-resumen`).

#### 11.12.8 Verificación
- **Instalación desde cero:** base nueva → migraciones 001–045 → todas las semillas → auditoría: «Inventarios
  consistente», incluidas las tres comprobaciones nuevas de D20.
- **API: 231/231.** La suite de D20 (`diferencias-consumo`, 12 pruebas) recorre los casos que pidió David:
  - menor consumo con sobrante resuelto, consumo exacto y mayor consumo con motivo;
  - consumo cero en sus causas;
  - sustitución total y parcial;
  - autoaceptación con permiso y rechazo sin él;
  - revisión técnica obligatoria;
  - reintentos y concurrencia con el consumo y con la corrección, en cada orden de llegada;
  - coherencia de reservas, custodia, existencias y costos.
  La primera corrida con D20 dio 215/219. Fallaron la lista de comandos de la bitácora, dos pruebas que consumían por
  encima de lo estimado sin motivo y la semilla (el tornillo de OT-0022 volvía al almacén principal y liberaba
  existencia). Se corrigieron las cuatro.
- **La prueba de carrera con la corrección falla con el bloqueo anterior:** responde 404 en lugar de 409 (§11.12.6).
- **Navegador:** custodia 1, material 4, compras 1, finanzas 9, bloques 11, núcleo 13, cierre 10, bloque A 3, consultas 1
  y diferencias 1 (nueva); Configuración 18 recorridos; Inteligencia 24 pasos; barrido de 6 perfiles sin errores.
  - La primera regresión completa detectó los permisos de lectura de Configuración (§11.12.4): fallaron `f3-visibilidad`
    y `configuracion-formularios`. Tras corregirlos, la regresión final pasó entera.
  - Bloques pasó 11/11 en las dos regresiones. La causa de la intermitencia se demostró con la reproducción determinista
    (§11.12.7), no con repeticiones.
  - Después de la regresión final, las capturas de la base de trabajo mostraron un defecto de diseño de esta fase. La hoja
    de consumo se ensanchaba más que la pantalla con etiquetas largas (lote y almacén), y el aviso de exceso quedaba
    cortado. Se corrigió en la hoja de consumo, `PosicionSelect` y `CampoSelect`: las columnas se encogen y los
    selectores recortan su texto. Se repitieron las suites de navegador que usan esos componentes (custodia, material,
    compras, núcleo, cierre, bloque A, consultas y diferencias: todas pasan) más lint y build.
- **Otros:** h021 aislada 261/259/0/2; `npm test` 73/48/0/25; lint y build.
- **Base de trabajo:**
  - recreada desde cero; respaldo previo `_respaldos/innovatech_erp_local-20261005-002654.dump` (hora UTC);
  - 45 migraciones; auditoría consistente;
  - API de trabajo reiniciada por PID, 71108 → 39167 → 42284 (la segunda vez para escribir su registro fuera del área
    temporal de la sesión);
  - capturas de solo lectura de las vistas de D20, y barrido de 6 perfiles sin errores de página, de consola ni de la API (con el diseño corregido);
  - hay que volver a iniciar sesión.
- **Evidencia:** `_analisis/verificacion-fase14-inventarios/` (ver su LEEME).

#### 11.12.9 Pendientes concretos
- **Decisiones abiertas sin cambio:** D1–D19 y D21–D23. D7 sigue sin aprobar: las líneas atendidas por una unidad
  abierta quedan fuera de D20.
- **Datos operativos del laboratorio:**
  - requisitos técnicos reales: hoy no hay ninguno, así que ninguna línea exige un mínimo;
  - motivos reales de consumo superior: los de la semilla son ejemplos;
  - quién es el responsable técnico autorizado, si no es Calidad: se asigna `calidad.revisar_diferencias` por roles;
  - métodos de medición reales: hoy deciden qué material «no puede medirse».
- **Observación fuera de D20, sin verificar:** el mismo patrón de bloqueo con join existe en
  `dominio/flujo.js` (`unidadParaActualizar`: la UP con su estación, y la estación cambia al avanzar). Dos avances
  simultáneos de la misma UP podrían responder 404 al segundo en lugar de un conflicto de revisión. No se cambió porque
  está fuera de este encargo; la corrección sería la misma que en §11.12.6.
- El módulo de Inventarios no se declara cerrado: siguen las decisiones y los datos anteriores.

#### 11.12.10 Archivos
- **Base de datos:**
  - `migrations/045_diferencias_consumo.sql` (nueva);
  - `src/privilegios/045_diferencias_consumo.js` (nuevo).
- **API:**
  - nuevos: `src/dominio/diferencias.js` y `src/modulos/inventarios/diferencias.js`;
  - `dominio/inventarios.js`: demanda satisfecha con pendiente 0;
  - `dominio/custodia.js`: exceso y motivo en el consumo desde la custodia; necesidad con la línea;
  - `modulos/inventarios/operaciones.js`: exceso y motivo en el consumo; estimado, real y aceptado por UP;
  - `modulos/inventarios/custodia.js`: motivo al resolver material entregado;
  - `modulos/inventarios/lecturas.js`: catálogos y Reportes (diferencias);
  - `modulos/inventarios.js` y `modulos/configuracion.js`: registro y catálogo;
  - `ajustes/base.js`: requisitos técnicos;
  - `dominio/consistencia-inventario.js` y `dominio/inteligencia.js`;
  - semillas `010_base_erp.js` (permisos, catálogo y ajuste) y `055_inventarios.js` (escenarios D20).
- **Interfaz:**
  - `inventarios/DiferenciasConsumo.jsx` (nuevo);
  - `ConsumoSheet.jsx`, `MaterialEntregado.jsx`, `InventariosPage.jsx` y `Reportes.jsx`;
  - `PosicionSelect.jsx` y `ui.jsx` (`CampoSelect`): ajuste de ancho con etiquetas largas;
  - `configuracion/estructura.js` y `configuracion/Ambitos.jsx`.
- **Pruebas:**
  - nuevas: `test-erp/diferencias-consumo.test.js` (12) y `tests/erp-diferencias.e2e.mjs`;
  - ajustadas: `inventarios.test.js` (motivo del exceso), `consistencia-inventario.test.js` (comandos y semilla D20) y
    `tests/configuracion-formularios.test.mjs` (ejemplo del ámbito nuevo);
  - espera de guardado en `tests/erp-bloques.e2e.mjs` y en cinco recorridos de `tests/configuracion-browser/`.
- **Después (2026-10-08, AUD-119, migración 077):** con el consumo debajo de un requisito técnico mínimo, Calidad confirma
  la diferencia solo con un motivo aparte (`below_requirement_reason`). Ese motivo es la marca «debajo del requisito
  técnico» y queda en la diferencia, en la bitácora (`below_requirement`), en el detalle de la línea y en el CSV. Sin
  motivo, 409 `REQUISITO_TECNICO` como antes; con motivo y sin quedar debajo de un mínimo, 422 (§13.15.1).

### 11.13 Fase 15 · D20 completada en siete puntos y concurrencia en Producción (2026-10-04)

Instrucción de David del 2026-10-04, con alcance delimitado:
- consumo posterior a una aceptación;
- custodia por línea;
- límites de D20;
- corrección posterior a una aceptación;
- terminología de la revisión;
- propuesta de D24 (cerrada en la fase 16 por decisión de David; §11.14);
- concurrencia de avances en Producción.

Se mantiene la instalación desde cero con datos descartables (la 045 cambió y la base se reinstala), sin compatibilidad con
modelos anteriores. No se aprueba ninguna decisión: las recomendaciones van rotuladas.

#### 11.13.1 Consumo posterior a una aceptación: aceptado vigente y cobertura duplicada
- **Lo que había (fase 14):** el consumo posterior se trataba como «consumo superior a lo previsto» con un motivo del
  catálogo. El motivo ocultaba la cobertura duplicada: en Reportes aparecía como consumo superior aunque el real no
  superara el estimado.
- **Modelo actual (045, `inventory_material_line`):**
  - exceso = máx(0, real − estimado), solo lo que supera el estimado (E5-2);
  - aceptado vigente = mín(aceptado, máx(0, estimado − real));
  - cobertura duplicada = aceptado − aceptado vigente;
  - pendiente = máx(0, estimado − real − aceptado).
  - Cada consumo guarda, sin solaparse, su exceso (con motivo) y su cobertura de lo aceptado (`covered_accepted_quantity`).
- **Constancia (regla 8):** un consumo que cubre lo aceptado se rechaza (409 `CUBRE_DIFERENCIA_ACEPTADA`) hasta que quien
  consume lo confirma (`acknowledge_accepted_difference`; casilla en la hoja de consumo). Un motivo de exceso no la
  sustituye. Si el consumo también supera el estimado, exige las dos cosas.
- **El caso pedido:** estimado 10, consumido 8, aceptado 2 y después 1 (prueba 13 de `diferencias-consumo`).

  | Momento | Estimado | Real | Aceptado | Vigente | Cobertura duplicada | Pendiente | Exceso |
  |---|---|---|---|---|---|---|---|
  | Tras aceptar | 10 | 8 | 2 | 2 | 0 | 0 | 0 |
  | Tras consumir 1 más (con constancia) | 10 | 9 | 2 | 1 | 1 | 0 | 0 |
  | Tras consumir 2 más (motivo y constancia) | 10 | 11 | 2 | 0 | 2 | 0 | 1 |

  - **Reservas:** ninguna se reabre ni se crea. El consumo sale de existencia libre y respeta las reservas de otros
    trabajos.
  - **Costos:** se carga lo real (9 g; luego 11 g); la aceptación no carga nada.
  - **Reportes:** «Cobertura duplicada vigente», con aceptado, vigente y duplicada. El consumo no aparece como superior
    salvo su parte sobre el estimado.
  - **Auditoría:** aviso `COBERTURA_DUPLICADA`; error `COBERTURA_DUPLICADA_SIN_CONSTANCIA` si faltara la constancia.
  - **Salud del dato:** brecha «cobertura duplicada».
- **La diferencia no cambia ni se borra.** Qué hacer con una aceptación contradicha lo decidió David en **D25** (revisión
  obligatoria, 2026-10-30) y se construyó el 2026-12-16 (migración 277): la línea queda «por revisar», quien aceptó recibe
  un aviso y la diferencia se ratifica o se revoca con motivo en un registro aparte; revocar reabre lo pendiente y lo reserva.
- **Semilla:** OT-0032 deja el caso sembrado (porcelana: 12 estimados, 10 consumidos, 2 aceptados y 1 posterior con
  constancia).

#### 11.13.2 Custodia por línea
- **Regla:** impide aceptar (y confirmar) la custodia asignada o por resolver del artículo de la línea en ese trabajo y, en
  una sustitución, también la del material utilizado. Puede ser consumo aún no registrado de esos materiales.
- **Lo que no bloquea:**
  - la custodia de otras líneas del trabajo;
  - lo que está en devolución o como no apto, que sigue sus propios flujos.
- **Control global intacto:** el estado de materiales del trabajo (compuerta de Calidad) y el aviso de sobrante de trabajos
  entregados no cambian por aceptar una diferencia.
- **Cambio de esta fase:** se agregó la custodia del material sustituto, que antes no se revisaba. No había bloqueos
  injustificados: la regla ya era por trabajo y artículo.
- **Evidencia:** prueba 14. Con el CoCr de la misma corona entregado sin consumir, la porcelana se acepta y la compuerta
  sigue incompleta. Con CoCr sustituto aún asignado, la sustitución recibe 409 hasta resolverlo.

#### 11.13.3 Límites de D20
- **Documentados:**
  - la aceptación ordinaria cierra todo el pendiente de la línea, sin cantidad parcial (con un pendiente esperado distinto
    responde 409 `PENDIENTE_CAMBIO`);
  - solo la sustitución cierra una parte;
  - las líneas atendidas por una unidad abierta quedan fuera de D20 mientras D7 siga sin decidir (409
    `LINEA_UNIDAD_ABIERTA`).
- **Interfaz:**
  - el diálogo de aceptar muestra esos límites antes de confirmar;
  - una línea de unidad abierta aparece como «Fuera de D20 · unidad abierta (D7)», con pendiente «no aplica», sin aceptado
    ni botón de aceptar y con el aviso en su detalle;
  - hay un filtro «Fuera de D20». Nunca figura como completa ni aceptada.
- **Evidencia:** prueba 15 y pasos 3 y 7 del recorrido de navegador.

#### 11.13.4 Corrección posterior a una aceptación confirmada
- **Hecho de partida:** solo se corrigen trabajos no incorporados a producción, así que antes de una corrección no hay
  consumo. Las aceptaciones posibles son de consumo cero, confirmadas por la revisión técnica.
- **Administrativa** (cabecera, fechas con `registrarCambioCabecera`, prioridad, sede o fecha compromiso): no crea versión
  del trabajo y lo aceptado conserva su aplicabilidad.
- **Técnica o de cantidad** (variante, cantidad, descripción, instrucciones o datos dentales): versión nueva.
  - La diferencia queda como historia de su versión: no se traslada ni se borra.
  - La línea pasa a «por reevaluar» y la reevaluación es una diferencia nueva ligada a la anterior.
- **Defecto hallado y corregido:** una corrección técnica sin demanda nueva dejaba el pendiente reabierto sin reserva,
  porque la aceptación la había liberado.
  - Ahora lo que falta se reserva como material adicional; con demanda nueva lo reserva su evento.
  - La corrección registra en su evento y en la bitácora qué diferencias quedan por reevaluar y qué se reservó
    (`differences_to_reevaluate`).
  - Sin la corrección, la prueba falla: queda sin reserva (`pruebas-intermedias/04`).
- **Concurrencia:** confirmación técnica frente a corrección, en cada orden de llegada. Si la confirmación llega primero,
  la corrección la deja como historia y reserva otra vez; si llega después, recibe 409 `VERSION_DISTINTA`. La carrera de
  la aceptación frente a la corrección ya estaba probada (prueba 10).
- **Evidencia:** prueba 16.
- **Criterio que falta:** si un cambio solo de la descripción libre puede tratarse como administrativo. Es **D26**; hoy se
  trata como técnico, la opción conservadora.

#### 11.13.5 Terminología: no confirmar una diferencia frente a devolver material
- «Consumo pendiente de registrar» era un motivo para **no confirmar** la diferencia en la revisión técnica: la solicitud
  regresa a quien la registró y la línea sigue pendiente. No es una devolución física de material.
- **Nombres:**
  - en interfaz, API y documentos: «no confirmar», «no confirmada» y «motivo de no confirmación» (estado y resultado
    `no_confirmada`, bitácora `diferencia_no_confirmada`, lectura `no_confirmation_reasons`);
  - «devolución» queda solo para el material físico.
- **Verificado:** no confirmar no crea movimientos, ni cambia custodia, reservas ni cargos, y no cierra la línea (prueba 4 y
  paso 5 del recorrido de navegador).

#### 11.13.6 D24
- Se preparó la propuesta pedida. En la fase 16 David decidió que el laboratorio nunca custodia material de clientes: la
  propuesta se retiró y D24 quedó cerrada (§11.14).

#### 11.13.7 Concurrencia de avances en Producción
- **Reproducción:** dos avances de la misma UP desde dos sesiones distintas con la misma revisión esperada. El segundo
  respondía 404 «NO_ENCONTRADO» en lugar del conflicto de revisión (`pruebas-intermedias/01b`).
- **Causa:** `unidadParaActualizar` bloqueaba la UP con un join a la estación, que cambia al avanzar. PostgreSQL revalidaba
  la fila nueva contra la estación anterior.
- **Corrección:** primero se bloquea la fila sola; luego se leen sus datos. La misma función la usan los comandos de
  Calidad sobre la UP.
- **Verificado:**
  - una operación avanza y la otra recibe 409 `REVISION_CAMBIO`, queda registrada como rechazada y no escribe nada;
  - un solo avance, una participación de destajo, un evento de la orden y ningún consumo;
  - el reintento de la misma operación (misma clave) mientras la primera espera devuelve el mismo acuse con un solo
    efecto, también un tercer envío ya terminado.
- **Observación:** dos peticiones de una misma sesión ya se ordenan antes de llegar a la UP, porque cada petición
  actualiza `last_seen_at` de su sesión. Por eso la reproducción usa dos sesiones (dos personas).

#### 11.13.8 Verificación
- **Instalación desde cero:** base nueva → migraciones 001–045 → todas las semillas → auditoría «Inventarios consistente»,
  con el aviso `COBERTURA_DUPLICADA` del caso sembrado (OT-0032).
- **API: 237/237.**
  - D20, 16 pruebas: las 13 a 16 son nuevas, y la 4 y la 9 se actualizaron.
  - Producción, 2 pruebas nuevas: avances simultáneos con dos sesiones y reintento con la misma clave.
- **Las pruebas fallan con el comportamiento anterior:**
  - avances con el bloqueo con join: 404 en lugar de 409 (`pruebas-intermedias/01b`). Con una sola sesión la carrera no
    se ejerce (`01a`);
  - corrección técnica sin la reserva nueva: el pendiente reabierto queda sin reserva (`04`).
- **Navegador:** custodia 1, material 4, finanzas 9, bloques 11, núcleo 13, cierre 10, bloque A 3, consultas 1 y
  diferencias 1 (recorrido ampliado); Inteligencia 24 pasos; barrido de 6 perfiles en una base de prueba.
- **Otros:** h021 aislada 261/259/0/2; `npm test` 73/48/0/25; lint y build.
- **Después de la regresión:** se ajustó el texto del aviso de custodia en las líneas fuera de D20. Se repitieron lint,
  build y el recorrido de D20: pasan.
- **Base de trabajo:**
  - reinstalada desde cero; respaldo previo `_respaldos/innovatech_erp_local-20261005-013843.dump` (hora UTC);
  - 45 migraciones; auditoría consistente;
  - API de trabajo en el PID 14670, con su registro en la evidencia;
  - capturas de solo lectura de las vistas nuevas, más dos tomadas en una base de prueba porque necesitaban preparar un
    estado;
  - barrido de 6 perfiles sin errores;
  - hay que volver a iniciar sesión.
- **Limitaciones:**
  - Compras y Configuración no se repitieron: no cambiaron en esta fase y conservan la evidencia de la fase 14;
  - la constancia en el consumo desde la custodia usa la misma regla que el consumo directo, pero no tiene un caso propio:
    tras aceptar no queda custodia de esa línea, porque la aceptación lo exige;
  - la custodia del sustituto se probó al aceptar; al confirmar se revisa con el mismo código, sin caso propio;
  - la concurrencia de avances se probó por API, no en el navegador.
- **Evidencia:** `_analisis/verificacion-fase15-inventarios/` (ver su LEEME).

#### 11.13.9 Decisiones
- **Nuevas:** D25 (aceptación contradicha por un consumo posterior) y D26 (correcciones del trabajo que no afectan el
  material). Abiertas al cerrar la fase: D1–D19 y D21–D26 (D24 se cerró en la fase 16); D20 sigue decidida y construida.
- **Siguiente bloque recomendado, por dependencia:**
  1. **Datos para operar en real:** carga inicial (D17), artículos sin caducidad (D18) y recetas reales (D9), junto con los
     datos que D20 espera (requisitos técnicos, motivos de consumo superior y responsable técnico). Bloquean operar con
     datos reales.
  2. **Discos:** D7 (demanda en fracción) y luego D8 (remanente). D7 también decide si las líneas de unidad abierta entran
     a D20.
  3. **Cierre de D20:** D25 y D26 (D24 se cerró en la fase 16). Son independientes de lo anterior y no bloquean.
  4. **Costos:** D11 (método de costeo) y D12 (cierre de periodos), luego D10, D13 y D14, y el valor a una fecha.
  5. **Reservas y control interno:** D1–D6, D15, D16, D19, D21–D23.

#### 11.13.10 Archivos
- **Base de datos:** `migrations/045_diferencias_consumo.sql`:
  - estado y resultado `no_confirmada`;
  - aceptado vigente y cobertura duplicada en `inventory_material_line`;
  - exceso sobre el estimado;
  - `covered_accepted_quantity` con su restricción.
- **API:**
  - `dominio/diferencias.js` (exceso y cobertura, `constanciaDeCobertura`, motivos de no confirmación);
  - `dominio/custodia.js` y `modulos/inventarios/operaciones.js` (constancia en las dos vías de consumo);
  - `modulos/inventarios/diferencias.js` (custodia del sustituto, estados y filtros, lecturas y CSV);
  - `modulos/correccion-ordenes.js` (reserva y trazabilidad al corregir);
  - `modulos/inventarios/lecturas.js` (Reportes) y `dominio/rentabilidad.js`;
  - `dominio/consistencia-inventario.js` y `dominio/inteligencia.js`;
  - `dominio/flujo.js` (bloqueo de la UP);
  - semilla `055_inventarios.js` (OT-0032).
- **Interfaz:**
  - `DiferenciasConsumo.jsx` (estados, filtros, vigente y duplicada, fuera de D20, límites, no confirmar);
  - `ConsumoSheet.jsx` (exceso y cobertura por separado, constancia);
  - `Reportes.jsx` y `MaterialEntregado.jsx`.
- **Pruebas:**
  - `test-erp/diferencias-consumo.test.js` (16; las 13 a 16 nuevas, y la 4 y la 9 actualizadas);
  - nueva: `test-erp/produccion-concurrencia.test.js` (2);
  - `consistencia-inventario.test.js` (caso sembrado);
  - `tests/erp-diferencias.e2e.mjs` (recorrido ampliado).

### 11.14 Fase 16 · El laboratorio nunca custodia material de clientes (2026-10-04)

Decisión de David del 2026-10-04: «El laboratorio nunca va a custodiar material de clientes». Pide eliminarlo del código,
las pruebas y la documentación. Es una decisión, no una recomendación: cierra D24 y la parte de clínicas de DEC-INV-10.

**Lectura aplicada** (la más natural; no se volvió a preguntar):
- todo material que consume un trabajo es del laboratorio;
- el ERP no registra material de clientes en ninguna forma: ni causa de diferencia, ni recepción, custodia, valor o
  devolución;
- la decisión rige el material de inventario. Lo que el dentista manda con el caso (impresiones, modelos, registros) no es
  material de inventario. La SPEC de Captura de orden, de otra sesión, propone registrar «lo que envía el dentista» e
  incluye aditamentos; ese es el punto que esa sesión debe alinear con esta decisión. Sus archivos no se tocaron.

Se mantiene la instalación desde cero con datos descartables: la 045 cambió y las bases se reinstalan.

#### 11.14.1 Lo que se retiró
- **Base de datos (045):**
  - la causa `aportado_cliente`: quedan menor consumo, no fue necesario y sustitución;
  - las tres columnas de identificación del material (descripción, procedencia e identificador) y su restricción;
  - su lugar en la defensa que impide editar una diferencia fuera de su revisión.
- **API:**
  - la causa en el catálogo `CAUSAS`;
  - el campo `client_material` del comando de aceptar y de la lectura;
  - cuatro columnas del CSV de diferencias;
  - en Reportes, el «costo incompleto» de la orden por esa causa;
  - en Rentabilidad, el conteo `material_cliente` y su motivo. El costo de material queda incompleto solo por consumos sin
    costo o por material en custodia.
- **Interfaz:**
  - la causa y sus tres campos en el diálogo de aceptar;
  - su línea en el detalle y en la revisión;
  - la etiqueta en Reportes.
- **Semilla:** OT-0022 es ahora un consumo cero «no fue necesario» del tornillo de pilar. El tornillo entregado vuelve a
  cuarentena y Calidad confirma la diferencia. El recorrido de la semilla depende de ese regreso a cuarentena y no cambió.
- **Pruebas:**
  - se eliminó la prueba de costos del material del cliente (la 5 de la suite de diferencias);
  - la 4 comprueba que las causas son exactamente tres y que el CSV tiene sus columnas exactas;
  - la de corrección (ahora la 10) usa «no fue necesario»;
  - consistencia: el caso sembrado que confirma la revisión técnica es un «no fue necesario»;
  - la prueba eliminada era la única de API sobre el bloque de diferencias de Reportes. Se repuso esa cobertura: la 3
    comprueba el consumo superior por motivo y artículo, y la 4 las solicitudes por causa y estado. Ambas comparan el
    reporte antes y después, así que no dependen de otros datos del periodo.
  - Numeración: la suite tiene 15 pruebas; las 6 a 16 pasaron a ser 5 a 15. §11.12 y §11.13 conservan la numeración de su
    fase, que es la de su evidencia. La matriz y el seguimiento usan la vigente.
- **Documentos:**
  - D24 cerrada por la decisión; DEC-INV-10 conserva solo consignación y fresado externo;
  - seguimiento: C6.02 y C14.09 en «No aplica», el estado que la auditoría prevé para lo condicional que no existe;
    C14.09 vuelve a ser una fila. C2.09 sigue pendiente solo por la consignación;
  - matriz: salen la fila verificada de material del cliente y la pendiente de D24. Se corrigió además una frase que la
    fase 15 había dejado desactualizada: el consumo que contradice una aceptación exige la constancia de quien consume, no
    un motivo;
  - §11.12, que hace de especificación de D20, ya no describe la regla 3: conserva su número como «retirada».
- **No se tocó:**
  - `ERP-AUDITORIA-INVENTARIOS.md`, que es de otra sesión;
  - la evidencia de las fases 14 y 15: es historia y conserva lo que entonces se probó.

#### 11.14.2 Lo que no cambia
- Las demás reglas de D20, sus estados y la revisión técnica.
- Un consumo cero se cierra como «no fue necesario», con revisión técnica, o con una sustitución autorizada.

#### 11.14.3 Verificación
- **Instalación desde cero:** base nueva → migraciones 001–045 → todas las semillas → auditoría «Inventarios consistente».
- **API: 236/236.** Eran 237: se retiró una prueba. La suite de diferencias pasa 15/15.
- **Navegador:**
  - diferencias 1: pasa por los diálogos de aceptar y revisar y por Reportes;
  - finanzas 9: Rentabilidad;
  - custodia 1;
  - Inteligencia 24 pasos;
  - Logística: es el único recorrido que usa OT-0022;
  - barrido de 6 perfiles sin errores de página, de consola ni de la API.
- **Otros:** h021 aislada 261/259/0/2; `npm test` 73/48/0/25; lint y build.
- **No se repitieron** material, bloques, núcleo, cierre, bloque A, consultas, Compras ni Configuración: no tocan lo
  cambiado. Conservan la evidencia de la fase 15; Compras y Configuración, la de la 14.
- **Sin capturas nuevas:** solo se quitaron elementos de pantalla, y el recorrido de diferencias pasa por los dos diálogos
  afectados.
- **Base de trabajo:**
  - reinstalada desde cero; respaldo previo `_respaldos/innovatech_erp_local-20261005-022712.dump` (hora UTC);
  - 45 migraciones; las columnas de material del cliente pasan de 3 a 0;
  - auditoría consistente, con los mismos dos avisos que en la fase 15: la cobertura duplicada sembrada (OT-0032) y un
    sobrante entregado;
  - diferencias sembradas:
    - menor consumo aceptado, 2;
    - «no fue necesario» aceptado, 1 (OT-0022);
    - «no fue necesario» en revisión, 1 (OT-0016);
  - API de trabajo reiniciada por PID, 14670 → 75124, con su registro en la evidencia. El guion detiene solo el proceso que
    escucha en 3120. Antes podía alcanzar también a un cliente del puerto, como el proxy de Vite; no llegó a ocurrir;
  - barrido de 6 perfiles sin errores;
  - hay que volver a iniciar sesión.
- **Evidencia:** `_analisis/verificacion-fase16-inventarios/` (ver su LEEME).

#### 11.14.4 Decisiones
- **Decidida:** material de clientes; no aplica y D24 queda cerrada.
- **Abiertas al cerrar la fase:** D1–D19, D21–D23, D25 y D26. De DEC-INV-10 quedaban abiertas la consignación y el
  fresado externo. El mismo día David decidió el bloque siguiente (§11.15).
- **Siguiente bloque recomendado, por dependencia** (recomendación, no aprobada). La explicación desde los principios se
  entregó a David en la conversación.
  1. **Operar con datos reales:**
     - decisiones: carga inicial (D17), artículos sin caducidad (D18), recetas reales (D9), método de costeo (D11) y
       reversión controlada (D15);
     - datos del laboratorio: requisitos técnicos, motivos de consumo superior, responsable técnico, criterios de
       reutilización y métodos de medición, y responsables y área de cuarentena.
     - Respecto de la fase 15, D11 y D15 suben a este bloque: fijan reglas que, cambiadas después, alterarían cifras ya
       registradas.
  2. **Exactitud del disponible:** D7, que necesita el rendimiento real por disco y producto, y luego D8; además D1, D2 y
     D3.
  3. **Cierre de D20:** D25 y D26.
  4. **Lo demás puede esperar a tener operación real:** D4–D6, D10, D12–D14, D16, D19, D21–D23, el resto de DEC-INV-10 y
     DEC-INV-11.

#### 11.14.5 Archivos
- **Base de datos:** `migrations/045_diferencias_consumo.sql`.
- **API:**
  - `dominio/diferencias.js`;
  - `modulos/inventarios/diferencias.js`;
  - `modulos/inventarios/lecturas.js` (Reportes);
  - `dominio/rentabilidad.js`;
  - semilla `055_inventarios.js` (OT-0022).
- **Interfaz:** `inventarios/DiferenciasConsumo.jsx` y `inventarios/Reportes.jsx`.
- **Pruebas:** `test-erp/diferencias-consumo.test.js` (15) y `test-erp/consistencia-inventario.test.js`.
- **Documentos:**
  - `ERP-INVENTARIOS-DECISIONES-ABIERTAS.md`;
  - `ERP-AUDITORIA-INVENTARIOS-SEGUIMIENTO.md`;
  - `ERP-MATRIZ-COBERTURA.md`;
  - `ERP-DECISIONES-PENDIENTES.md`, con un reemplazo puntual;
  - este documento.

### 11.15 Decisiones de David sobre el bloque siguiente (2026-10-04) · registro, sin construcción

David respondió el 2026-10-04 a la explicación de §11.14.4. Sus respuestas se registran como decisiones aprobadas y sus
instrucciones como requisitos. No se tocó código: construir es el paso siguiente y espera su indicación.

#### 11.15.1 Decisiones aprobadas
- **D17 · Carga inicial:** importación CSV validada, con el costo explícito o «desconocido» (nunca cero), ligada a su
  documento de origen cuando exista.
- **D18 · Artículos sin caducidad:** «no caduca» explícito por categoría configurada, distinto de «sin dato». Los números
  de serie (INV-02) no se decidieron.
- **D9 · Recetas:** editables y versionadas por Producción; Almacén las consulta; cada orden conserva la receta con la que
  se envió. El identificador por disco solo hace falta si se rastrea pieza por pieza (dato del laboratorio).
- **D11 · Método de costeo:** promedio ponderado.
  - Requisito de David: antes de que empiecen a capturar, una nota que explique cómo va a funcionar. Así, si el
    laboratorio lo pide, se cambia por otra metodología en el código antes de la primera captura.
  - El texto de la nota está en `ERP-INVENTARIOS-DECISIONES-ABIERTAS.md` (D11) y describe el cálculo vigente.
  - Lectura aplicada: el método deja de ser una elección del laboratorio en Configuración. Queda fijo, y Configuración lo
    muestra en solo lectura con la nota. **Sustituida el mismo día:** David decidió que el laboratorio sí elige el método en
    Configuración, con la nota y promedio ponderado como valor inicial (§11.16).
- **D15 · Corrección de capturas:** los errores de captura se pueden corregir después de capturados, por alguien con
  privilegios.
  - Lectura aplicada: se corrige desde el registro original con un contramovimiento ligado y la captura corregida, con
    motivo y responsable; nada se borra.
  - Solo se corrige lo que queda, con el permiso de ajuste (`inventario.ajustar`).
  - Aplica a recepciones, mermas, traspasos y consumos.
- **DEC-INV-10:** no aplica. No hay consignación ni fresado externo, y el material de clientes ya estaba excluido (§11.14).
- **D7 · Discos:** demanda en fracción (1 ÷ rendimiento por pieza). El rendimiento lo da el laboratorio y se captura en la
  receta (D9).
- **D8 · Remanente:** «remanente reutilizable» estimado en la unidad abierta; al cerrar, solo lo que no se reutiliza pasa
  a merma.
- **D1 · Reserva:** nace al aprobar la orden.
- **D2 (a) · Cancelación:** a cargo de Coordinación, con aviso inmediato y sin liberación automática. Lectura aplicada: el
  aviso sale al cancelar y va a Almacén, con las reservas liberadas y el material entregado por resolver.
- **D3 · Faltantes:** las reservas con la fecha compromiso más lejana pasan solas a «faltante», con aviso a Almacén.
- **D26 · Corrección de solo la descripción:** opción 1. Todo cambio de contenido reevalúa lo aceptado, que es el
  comportamiento actual (`modulos/correccion-ordenes.js`). Falta una prueba de ese caso con una diferencia aceptada.

#### 11.15.2 Requisito transversal: datos que solo da el laboratorio
David: «en la pantalla que se requieran datos que solo puede dar el laboratorio, debe existir un rectángulo notificando
justamente eso … para que el cliente no se saque de onda porque no hay nada allí precargado».
- Lectura aplicada: el recuadro aparece siempre en esas pantallas y dice qué dato falta y quién lo aporta. Mientras la
  pantalla esté vacía, dice también qué pasa en el sistema; por ejemplo, sin requisitos técnicos ninguna línea exige un
  mínimo.
- Pantallas (lista inicial; se completa al construir):
  - Configuración: «Requisitos técnicos de material», «Motivos de consumo superior a lo estimado», «Reutilización de
    material entregado o devuelto» (criterios y métodos de medición) y «Motivos de merma»;
  - roles y permisos: quién revisa las diferencias y quién libera material;
  - el almacén de cuarentena;
  - las pantallas nuevas: recetas y rendimientos (D9, D7), carga inicial (D17) y categorías que no caducan (D18).

#### 11.15.3 Preguntas de David
- **D2: «no entiendo por qué N días».** El plazo no era para la cancelación: era para detectar órdenes que nadie cancela.
  Abandonar una orden no es un evento que se pueda avisar en el momento; solo el tiempo sin avance lo revela.
  - El aviso de la cancelación queda inmediato.
  - **D2 (b)** quedó decidida el mismo día: «de acuerdo en que se manejen días para detectar órdenes que nadie cancela»
    (§11.16).
- **D25: «¿por qué en un registro nuevo y no en ese mismo?».**
  - La aceptación ya se usó: cerró la línea y liberó reservas, y Reportes y costos la tomaron como era.
  - La contradicción puede repetirse, y un registro solo guarda una revisión: la segunda borraría la primera.
  - Lo que ocurre una sola vez sí va en el mismo registro, como la revisión técnica de D20.
  - En pantalla se vería una sola diferencia con su historial.
  - D25 sigue abierta.

#### 11.15.4 Construcción propuesta, por dependencia (no iniciada)
1. **Arranque con datos reales:**
   - D11: método fijo y nota;
   - D18 y luego D17: la importación usa «no caduca» y los costos de la carga alimentan el promedio;
   - D15: corrección de capturas;
   - los recuadros de datos del laboratorio.
2. **Recetas y discos:** D9 (editor de recetas versionado), luego D7 (la fracción usa el rendimiento de la receta) y
   luego D8.
3. **Reservas:** D1, luego D2 (a) y D3, que actúan sobre las reservas nacidas al aprobar.
4. **D26:** la prueba del caso de solo descripción.

Cada bloque lleva sus pruebas de API y de navegador, reinstalación desde cero con datos descartables y la regresión de lo
que toque.

#### 11.15.5 Lo que sigue abierto
- **Decisiones:** D2 (b), D4–D6, D10, D12–D14, D16, D19, D21–D23 y D25; DEC-INV-11; números de serie (INV-02).
- **Datos del laboratorio:** los de §11.10.

#### 11.15.6 Archivos (solo documentos)
- `ERP-INVENTARIOS-DECISIONES-ABIERTAS.md`: estados, nota de D11 y preguntas de D2 y D25.
- `ERP-AUDITORIA-INVENTARIOS-SEGUIMIENTO.md`: 184 filas (46 corregidas, 23 pendientes técnicas, 41 pendientes de
  decisión, 3 de datos, 6 descartadas, 5 que no aplican y 60 sin hallazgo).
- `ERP-MATRIZ-COBERTURA.md`: 263 filas, 219 verificadas, 14 pendientes de decisión.
- `ERP-DECISIONES-PENDIENTES.md`, con reemplazos puntuales, y este documento.

### 11.16 Fase 17 · Construcción de los bloques 1, 2 y 3, prueba de D26 y recetas investigadas (2026-10-04)

Instrucción de David del 2026-10-04:
- construir el arranque con datos reales, las recetas y discos y las reservas;
- crear la prueba de D26;
- detectar por días las órdenes que nadie cancela;
- investigar recetas reales de fija, removible e implante y trabajar con ellas, porque no hay contacto con el laboratorio.

En el mismo mensaje corrigió D11: «nunca me dijiste que podía escoger el método en configuración; ahora que lo sé, decido que
sí pueda escoger su método».

Se mantiene la instalación desde cero con datos descartables. Hay tres migraciones nuevas, 046, 047 y 048, y la base de trabajo
se reinstala.

#### 11.16.1 Bloque 1 · arranque con datos reales (046)
- **D11, método de costeo:** el laboratorio lo elige en Configuración. La sección muestra, antes de capturar, una nota que
  explica los tres métodos con un ejemplo. Advierte que cambiarlo después de capturar cambia las cifras ya informadas. Sin
  configuración, el formulario propone promedio ponderado, y la semilla lo deja con el motivo «D11».
- **D18, «no caduca»:** el ámbito `inventario.caducidad` tiene `categorias_sin_caducidad`.
  - Un lote de esas categorías puede entrar sin fecha y queda «no caduca»: `expires_at='infinity'`, distinto de NULL («sin
    dato»).
  - Aplica en la recepción general, la recepción contra OC y la carga inicial. Las demás categorías siguen exigiendo fecha.
  - Los días a caducidad se protegen con `isfinite`, y las pantallas y el CSV muestran «No caduca».
- **D17, carga inicial por CSV:**
  - Inventarios → «Carga inicial»: plantilla, validación sin efectos y carga todo o nada.
  - Columnas: artículo, almacén, lote, caducidad, cantidad, costo unitario (vacío = desconocido, nunca cero) y documento.
  - Valida artículos y almacenes activos, formato, duplicados, lotes existentes con otra caducidad y posiciones con
    movimientos.
  - Cada línea es una recepción ligada a `inventory_initial_loads` y `inventory_initial_load_lines`. Su costo alimenta el
    promedio y el costo por lote (procedencia `carga_inicial`).
- **D15, corrección de capturas:** desde Movimientos → «Corregir», con `inventario.ajustar`.
  - Queda un contramovimiento ligado y la captura corregida (`inventory_capture_corrections`), con motivo, solo sobre lo que
    queda. Nada se borra.
  - El contramovimiento lleva el costo de lo corregido (procedencia `correccion`), y la auditoría lo comprueba.
  - Se corrigen la recepción general, la carga inicial, la merma y el traspaso.
  - **Pendiente técnico:**
    - la recepción contra OC, que alimenta cuentas por pagar y, con factura, cruza con D16 (devolución a proveedor);
    - los consumos, que tocan custodia, D20 y cargos.
- **Recuadros de datos del laboratorio** (`AvisoDatosLaboratorio`): dicen qué dato falta, quién lo da y qué pasa mientras.
  - En Configuración: requisitos técnicos, motivos de consumo superior, reutilización, motivos de merma, caducidad,
    almacenes, roles y órdenes sin avance.
  - En pantallas: carga inicial, recetas y la lista de órdenes sin avance.

#### 11.16.2 Bloque 2 · recetas y discos (047)
- **D9, recetas:** Producción → Rutas de producción → «Recetas».
  - Producción (`produccion.recetas`, que se da a Coordinación) publica versiones completas con motivo, mediante
    `publish_recipe_version`. La versión esperada evita pisar otra publicación.
  - Almacén y quien lee Producción las consultan. Cada orden conserva la receta con la que se envió.
  - Cada versión declara su origen: sintética, referencia o laboratorio. El runtime de la API solo publica «laboratorio».
- **D7, demanda en fracción:** una línea puede llevar su rendimiento (piezas por unidad, p. ej. coronas por disco).
  - La cantidad por pieza es 1 ÷ rendimiento. La demanda del trabajo es cantidad ÷ rendimiento, calculada sobre el total: 12
    coronas a 16 por disco piden 0.75 disco.
  - La capacidad de la unidad abierta sigue saliendo del perfil del artículo, y la atribución es por piezas; puede diferir del
    rendimiento de la receta.
  - D20 sigue fuera de las líneas atendidas por una unidad abierta.
- **D8, remanente reutilizable:** en Unidades y rendimiento, «Remanente».
  - Registra las piezas posibles, como estimación o medición; no es existencia.
  - Al cerrar la unidad, solo lo no usado pasa a merma, y el remanente queda como historia.

#### 11.16.3 Recetas de referencia investigadas
- **Investigación** (`_analisis/recetas-investigacion-20261004/RECETAS.md` y `recetas.json`; copia de datos en
  `apps/api/src/semillas/referencias/`):
  - productos: los 6 de fija, 5 de removible, 3 de implante y la guarda;
  - 41 materiales y 81 líneas, de las que 53 tienen cantidad y 28 no;
  - 128 fuentes; cada cifra cita su fuente;
  - confianza de las líneas con cantidad: 10 alta, 19 media y 24 baja.
- **Carga:** `node apps/api/src/cargar-recetas-referencia.js`, como dueño y en una transacción, después de la semilla.
  - Crea un artículo propio por material (« · REFERENCIA», con su vida útil y sus fuentes en las notas).
  - Agrega las unidades y categorías que faltan.
  - Publica una versión «referencia» por producto. Las líneas sin cantidad publicada no son demanda: van en las notas de la
    versión, que Recetas muestra, con el dato que debe dar el laboratorio.
- **Uso:** se cargan en la base de trabajo. Las pruebas usan las recetas sintéticas, y la de la carga las restaura al
  terminar.
- **Incertidumbres principales** (detalle en `RECETAS.md`):
  - la técnica de cada producto es inferida;
  - la aleación por pieza depende del laboratorio: 13 g con una corona por colado, unos 6.3 g con tres;
  - componentes como la Ti-base y los análogos pueden venir de la clínica;
  - ningún fabricante escribe «no caduca», y la caducidad varía por marca;
  - la búsqueda agotó su cupo antes de cerrar, entre otros, el rendimiento por espesor de disco.
- **Reemplazo:** el laboratorio sustituye una referencia publicando su versión. Las órdenes ya enviadas conservan la receta con
  la que se enviaron.

#### 11.16.4 Bloque 3 · reservas (048)
- **D1, la reserva nace al aprobar:**
  - En el perfil ERP, el consumidor del evento valida la demanda de una orden sin aprobar y la publica sin reservar
    (`pendiente_aprobacion`).
  - La aprobación reserva la demanda vigente de cada trabajo: su último evento completo, con la resolución autorizada si la
    hay, menos lo aceptado en su versión vigente (D20). El criterio es el del consumidor: «reservada» si cabe completa en lo
    libre; si no, «faltante».
  - Si Inventarios aún procesa la demanda al aprobar, el consumidor la reserva después. El candado de `order_admin`
    serializa ambos caminos, así que reserva el último en llegar.
  - En revisión, la orden muestra su demanda «Se reserva al aprobar». Los perfiles heredados, sin aprobación, reservan al
    capturar.
  - **Consecuencia:** una orden aprobada no vuelve a corrección, así que una orden nueva ya no llega a corregirse con
    material entregado. La lógica de esa corrección (040) se conserva para datos previos y para correcciones después de
    aprobar, si se deciden. Sus pruebas recrean el estado previo a D1 con el consumidor sin el corte (`PREVIO_D1`).
- **D2 (a), cancelar una orden:** Órdenes → «Cancelar orden», con `ordenes.cancelar` (Coordinación) y motivo.
  - Cancela las reservas con su acción y deja por resolver lo entregado (causa «cancelación»).
  - Si hubo efecto en inventario, avisa a Almacén en el momento. Si la orden tiene cargo, avisa a Finanzas, que decide la nota
    de crédito; el cargo no cambia.
  - Una orden cancelada ya no cambia: la base lo impide y los comandos responden `ORDEN_CANCELADA`. Sale de las listas
    abiertas de Inteligencia, Producción, Logística y CRM, y tiene su pestaña «Cancelada».
  - Solo se cancela una orden sin unidades de producción. Para una en producción falta decidir su cierre, su destajo y su
    cargo: **D27**, nueva.
- **D2 (b), órdenes sin avance:** el ámbito `inventario.reservas` (días sin avance; 15 de ejemplo en la semilla) alimenta
  Órdenes → «Sin avance».
  - La lista muestra las órdenes aprobadas, sin entregar ni cancelar, con reservas abiertas y ese plazo sin avance.
  - El último avance es lo más reciente de la bitácora (sin notas ni archivos) o de los movimientos de material de la orden.
  - «Evaluar y avisar» envía un aviso por orden y día a quien puede cancelar. No hay planificador: es el patrón de Logística
    y Finanzas.
  - Nada se libera solo.
- **D3, existencia insuficiente:** si lo protegido ya no cabe en la existencia utilizable, pasan a «faltante» las reservas de
  fecha compromiso más lejana (sin fecha, primero; a igual fecha, la más reciente).
  - Cada una queda con la acción «degradada» y su motivo, y Almacén recibe un aviso.
  - Se aplica al registrar mermas, bajas, retenciones, recalls y correcciones de captura.
  - La caducidad, que no tiene un evento propio, la detecta «Revisar reservas» (Inventarios → Reservas).

#### 11.16.5 D26
La prueba 16 de `diferencias-consumo.test.js` corrige solo la descripción de un trabajo con una diferencia aceptada:
- crea una versión nueva y lo aceptado queda como historia;
- la línea se reevalúa y la corrección lo registra;
- con D1, lo reevaluado se reserva al aprobar.

#### 11.16.6 Lecturas aplicadas (interpretaciones, sin preguntar de nuevo)
- **D11:** el laboratorio elige el método; la nota va antes de capturar y el valor inicial es promedio ponderado.
- **Recuadros:** se muestran siempre, no solo cuando la pantalla está vacía.
- **D15:** el privilegio es `inventario.ajustar`.
- **D17:**
  - una posición que ya tiene movimientos no se carga;
  - un lote vencido se acepta con aviso y queda caducado;
  - el costo es mayor que cero o queda vacío («desconocido»).
- **D18:** «no caduca» es por categoría. Los materiales investigados que no traen fecha no cambian la configuración del
  laboratorio: su vida útil va en las notas del artículo.
- **D2 (a):**
  - solo se cancelan órdenes sin unidades de producción;
  - el aviso a Almacén sale cuando la cancelación toca inventario;
  - Finanzas recibe el aviso si hay cargo, y el cargo no cambia.
- **D2 (b):** el último avance excluye notas y archivos, y el aviso sale con «Evaluar y avisar», uno por orden y día.
- **D3:** la caducidad se revisa bajo demanda; los demás disparadores son automáticos.
- **D1:** lo aceptado antes de aprobar ya no se reserva al aprobar.
- **Recetas investigadas:**
  - sus materiales son artículos propios, sin mezclar con los sintéticos, y sin existencia hasta que el laboratorio cargue su
    inventario (D17);
  - un material repetido en dos pasos (el revestimiento del esquelético) es una sola línea con la suma.

#### 11.16.7 Verificación
Evidencia en `_analisis/verificacion-fase17-inventarios/`.
- **Pruebas intermedias:**
  - API, suites nuevas: `arranque-caducidad` 3, `carga-inicial` 2, `correccion-capturas` 4, `recetas-discos` 3,
    `recetas-referencia` 2 y `reservas-aprobacion` 7;
  - la prueba 16 de diferencias;
  - navegador: `erp-arranque`, `erp-recetas` y `erp-reservas`;
  - API completa: 258/258.
- **Ajustes de pruebas existentes por D1 o por esta fase:**
  - `correccion`, `custodia-produccion`, `material-correcciones` y la prueba 15 de diferencias recrean el estado previo a
    D1;
  - el umbral de faltantes de tornillos de la semilla baja a 2, porque OT-0003, en revisión, ya no reserva;
  - la bitácora de comandos incluye los nuevos;
  - a la prueba de formularios se le agregan los ejemplos de `inventario.reservas` y de caducidad (D18).
- **Regresión completa** (`regresion.sh`; una base nueva por suite):
  - instalación consistente; API 258/258;
  - navegador: arranque, recetas, reservas, custodia, material, compras, finanzas (9), núcleo (13), bloques (11), cierre
    (10), bloque A (3), consultas, diferencias, Configuración (18), Inteligencia (24 pasos), Logística y rutas (28 pasos);
  - barrido de 6 perfiles; `npm test` 73/48/0/25, lint y build.
  - En la primera pasada fallaron cuatro recorridos que esperaban el comportamiento anterior a D1, D3 y D18 (bloques B 1 y
    B 10, cierre 6, material 1, 2 y 4, y el payload de caducidad en Configuración). Se ajustaron a las decisiones y pasan en
    la repetición.
- **h021 aislada:** dio 261/257/2/2 porque la fase había cambiado dos contratos heredados: `no_expiry` en la consulta de
  recepción y el fragmento SQL de la demanda.
  - D18 se limita al perfil ERP, y la multiplicación vuelve entre paréntesis.
  - Repetición: 261/259/0/2, como en la fase 16. Después: API 258/258, `npm test`, lint y build.
- **Base de trabajo reinstalada** (`recrear-trabajo.sh`):
  - respaldo previo: `_respaldos/innovatech_erp_local-20261005-054310.dump`;
  - 48 migraciones y auditoría consistente;
  - 0 reservas de órdenes sin aprobar;
  - 15 recetas «referencia» y 6 sintéticas, con 41 artículos de referencia;
  - API relanzada por el PID que escucha (75124 → 30483);
  - barrido de 6 perfiles sin errores.
- **Revisión de capturas** (`capturas-vistas.mjs`), que encontró tres defectos de diseño que el barrido no detecta,
  corregidos y repetidos:
  - en Recetas, las filas de la lista se salían de su columna; ahora van en dos renglones;
  - en Configuración, una lista larga de fichas (categorías que no caducan) aplastaba la etiqueta; el control tiene ancho
    máximo y salta de línea;
  - el selector de archivo de la carga inicial era el nativo del navegador (en inglés); ahora es un botón «Elegir archivo»,
    como en Archivos.
  - Tras corregirlos: Configuración (18), recetas, arranque y build pasan, y las capturas no tienen errores de página ni
    desbordes.

#### 11.16.8 Lo que queda
- **Pendiente técnico:** la corrección de recepciones contra OC y de consumos (D15). **Hecha el 2026-10-05 (§11.21).**
- **Decisiones abiertas:** D4–D6, D10, D12–D14, D16, D19, D21–D23, D25 y **D27** (cancelar una orden en producción), más
  DEC-INV-11 y los números de serie (INV-02).
- **Datos del laboratorio:**
  - sus recetas y rendimientos, que sustituyen las referencias;
  - el archivo de la carga inicial;
  - las categorías que no caducan;
  - los días sin avance;
  - el resto de §11.10.
- **Sin planificador:** los avisos de D2 (b) y la revisión de caducidades de D3 se disparan bajo demanda, como los de Logística
  y Finanzas (TRV-03).

#### 11.16.9 Archivos
- **Migraciones:** `046_arranque_datos_reales.sql`, `047_recetas_discos.sql` y `048_reservas_aprobacion.sql`, con sus
  contratos en `src/privilegios/`.
- **API:**
  - `dominio/caducidad.js`, `dominio/csv.js` y `dominio/reservas.js`;
  - `modulos/inventarios/carga-inicial.js` y `modulos/inventarios/correcciones.js`;
  - `modulos/recetas.js`;
  - `semillas/referencias/` y `cargar-recetas-referencia.js`;
  - cambios en `inventory.js` (consumidor y demanda con rendimiento), `modulos/tablero-ordenes.js` (aprobación,
    cancelación y sin avance), `modulos/inventarios/operaciones.js` (remanente, D3 y revisión de reservas), recall,
    recepción, abastecimiento, lecturas, exportaciones y semillas 010 y 055.
- **Web:**
  - `CargaInicial.jsx`, `CorregirCaptura.jsx` y `AvisoDatosLaboratorio.jsx`;
  - `rutas/RecetasCatalogo.jsx` y el remanente en `UnidadesRendimiento.jsx`;
  - `OrdenesSinAvance.jsx`, la cancelación en `AccionesOrden.jsx` y el estado «cancelada»;
  - «Revisar reservas»;
  - Configuración: nota del costeo, recuadros, órdenes sin avance y avisos.
- **Pruebas:**
  - `test-erp/arranque-caducidad`, `carga-inicial`, `correccion-capturas`, `recetas-discos`, `recetas-referencia` y
    `reservas-aprobacion`;
  - `tests/erp-arranque`, `erp-recetas` y `erp-reservas`.
- **Documentos:** este, `ERP-INVENTARIOS-DECISIONES-ABIERTAS.md` (estados y D27), `ERP-AUDITORIA-INVENTARIOS-SEGUIMIENTO.md`
  (186 filas), `ERP-MATRIZ-COBERTURA.md` (265 filas) y `ERP-DECISIONES-PENDIENTES.md` (reemplazos puntuales).

### 11.17 Respuestas de David a las discrepancias de los documentos (2026-10-05)

Al preparar el cuestionario del levantamiento con el laboratorio, una revisión de los documentos encontró:
- cinco discrepancias;
- un valor de ejemplo que parecía un error;
- la carpeta de respaldos fuera del `.gitignore`.

David respondió cada punto. Al verificarlos, dos de los hallazgos resultaron falsos (INV-01 y el umbral de Inteligencia); se
le informó.

#### 11.17.1 Escaneos de hasta 60 MB (construido)

David: «deben ser 60». Había cuatro topes de 30 MiB y los cuatro suben a 60 MiB:
- el máximo del esquema de `archivos.politica` (`apps/api/src/ajustes/base.js`) y el formulario de Configuración
  (`configuracion/estructura.js`);
- el límite del cuerpo de la subida (`apps/api/src/modulos/archivos.js`);
- la restricción `attachments_byte_size_check` de la base. La encontró la prueba nueva; migración
  `049_archivos_60mib.sql`, sin privilegios del runtime;
- la semilla: STL, PLY y DICOM en 60 MiB. Imágenes y PDF siguen en 10 MiB.

Detalles:
- Prueba nueva en `test-erp/dentistas`: con la configuración sembrada, 31 y 60 MiB se aceptan y 60 MiB + 1 byte se rechaza
  (413).
- Se mide en MiB, así que un archivo de 60 MB cabe. Cómo se mide y a qué archivos aplica sigue en DEC-CAP-61 (SPEC de
  captura).
- La base de trabajo se actualizó sin reinstalarla:
  - respaldo previo;
  - migración 049;
  - ajuste guardado con el comando real `guardarConfiguracion` y su motivo;
  - API relanzada.

#### 11.17.2 Importe manual cuando falta un precio (sin cambios de código)

David: «para efectos de prueba, que sí quede habilitado precio manual». Ya funciona así: al aprobar, si falta un precio de
lista, el revisor con permiso de economía captura el importe con motivo (`modulos/tablero-ordenes.js`, `manual_amount` y
`manual_reason`). Quedó registrado en dos lugares de `ERP-DECISIONES-PENDIENTES.md`:
- en FIN-16 (d);
- junto a DEC-CAP-86.

Antes de operar con datos reales hay que decidir si se retira.

#### 11.17.3 CLI-01 a CLI-05 sin la nota de DEC-2

David preguntó por qué. La decisión del 2026-10-04 («el laboratorio ve exactamente lo mismo que el dentista») se registró
en dos lugares:
- en la tabla de decisiones prioritarias (`ERP-DECISIONES-PENDIENTES.md`, DEC-2);
- en la SPEC de captura (R-24).

Faltó actualizar las fichas, la fila 1 de la tabla 2.1 y la fila «Detalle clínico» de la matriz. Ahora:
- **Fichas:**
  - CLI-01, CLI-02 y CLI-03: resueltas para el laboratorio;
  - CLI-04: en parte. Sigue abierto si se registra cada lectura;
  - CLI-05: abierta (nombre del paciente en exportaciones, con TRV-05).
- **Matriz:** la fila pasa a «sin implementar · definido». Se construye con la captura de orden (R-24, R-189 y R-150).
- **Cuestionario del laboratorio:** se corrigió GEN-16. Ya no pregunta qué puestos ven el detalle, porque R-24 lo resuelve:
  todo usuario con acceso a la orden.

#### 11.17.4 INV-01 (sin cambios)

David preguntó por qué no se había aplicado. Sí está aplicado:
- D11 se construyó en la fase 17 (§11.16.1);
- la ficha INV-01 lo dice en su primera línea.

La revisión la marcó porque la ficha conserva debajo la pregunta y la recomendación originales, como las demás fichas
decididas. El reporte repitió el hallazgo sin verificarlo.

#### 11.17.5 La fila «parcial» de la matriz

David preguntó cuál es y qué hay que hacer para quitarla. Es «Ajustar línea o ruta de un trabajo al revisar o incorporar»
(IMP-03, bloque D, detenido desde el 2026-10-03, §7). El cierre de la matriz decía que no quedaba ninguna fila «parcial»; se
corrigió. La decisión de §7, pregunta 1, tenía tres opciones:
- (a) sin rutas alternas;
- (b) cualquier ruta publicada de la misma línea;
- (c) solo las alternas que el laboratorio declare por producto.

**David eligió la (c) el 2026-10-05.** Se construye en §11.18.

#### 11.17.6 Advertencia de retrabajo por línea en 0 (sin cambios)

David respondió «OK» a corregirla, pero al verificarla resultó que no es un error. Es la regla del prototipo: la tasa por línea
se marca en ámbar desde que pasa de 0 y en rojo arriba de 20 % (`_analisis/inventario-sesion-previa/
Spec_Inteligencia_de_Negocios.md:1008,1046`). Sigue siendo un valor de ejemplo editable en Configuración; el real lo da el
laboratorio (cuestionario, GEN-13).

#### 11.17.7 Respaldos

`_respaldos/` se agregó al `.gitignore` de la raíz. Contenía dos tipos de archivo:
- los respaldos de la base de trabajo, uno antes de cada reinstalación, con datos sintéticos que se regeneran con migraciones
  y semilla;
- dos copias del código del 2026-10-02.

Por indicación de David («estamos en construcción y podemos tirar y volver a levantar lo que sea necesario»), se borraron
los 13 respaldos anteriores y las dos copias. Solo queda el respaldo previo a la migración 049.

#### 11.17.8 Verificación
Evidencia en `_analisis/verificacion-ajustes-20261005/`.

**Suite de Dentistas con la prueba nueva:**
- primera corrida: falló en 31 MiB, porque la base lo rechazaba (restricción de la migración 019). De ahí sale la 049;
- con la 049: 12/12.

**Regresión** (una base nueva por suite, todo con rc=0):
- instalación desde cero consistente;
- API 259/259 (258 + 1 nueva);
- Configuración en el navegador (18 recorridos);
- barrido de 6 perfiles sin errores;
- h021 261/259/0/2;
- `npm test` 73/48/0/25, lint y build.

**Base de trabajo:**
- respaldo previo `_respaldos/innovatech_erp_local-20261005-151752.dump`;
- 49 migraciones; restricción `byte_size BETWEEN 1 AND 62914560`;
- `archivos.politica` en la revisión 2, con STL, PLY y DICOM en 60;
- Inventarios consistente;
- API relanzada en el PID 60753 (401 sin sesión);
- barrido de 6 perfiles sin errores.

#### 11.17.9 Archivos

- **Migración:** `049_archivos_60mib.sql`.
- **API:** `ajustes/base.js`, `modulos/archivos.js` y `semillas/010_base_erp.js`.
- **Web:** `configuracion/estructura.js`.
- **Pruebas:** `test-erp/dentistas.test.js` (prueba nueva) y `tests/configuracion-formularios.test.mjs` (ejemplo).
- **Documentos:**
  - este;
  - `ERP-MATRIZ-COBERTURA.md`: actualización, fila de archivos, fila «Detalle clínico» y cierre;
  - `ERP-DECISIONES-PENDIENTES.md`: CLI-01 a CLI-05, fila 1 de 2.1, FIN-16, DEC-CAP-86 y CFG-06, con reemplazos puntuales;
  - `ERP-DISENO.md`: archivos.
- **Raíz:** `.gitignore`, con `_respaldos/`.

### 11.18 Bloque D · Ruta por trabajo con rutas alternas declaradas (2026-10-05) · migración 050

David eligió la opción (c) de §7, pregunta 1: quien revisa solo puede cambiar la ruta de un trabajo a una ruta alterna que el
laboratorio declaró para el producto, y el cambio exige motivo. Cumple SPEC-02 §9.4 («Ajuste autorizado»): valida la
compatibilidad sin inventarla, guarda la asignación original y la efectiva, y audita el motivo, quién y cuándo. Cierra IMP-03 y
la brecha BRE-01.

#### 11.18.1 Qué cambia

- **Producción › Rutas de producción › Ruteo del catálogo:**
  - columna «Rutas alternas» por variante: declarar con motivo y retirar con motivo;
  - recuadro de datos del laboratorio: las alternas las declara el laboratorio; mientras no haya, cada trabajo se incorpora
    por la ruta propuesta, como antes;
  - una alterna es una ruta activa con versión publicada, distinta de la propuesta. Puede ser de otra línea: el trabajo
    toma la línea de esa ruta;
  - al declararla, avisa los pasos de la receta vigente que la ruta no tiene (advertencia, como al publicar una ruta);
  - si una alterna pasa a ser la ruta propuesta, se retira sola con ese motivo.
- **Revisión de la orden:** al aprobar con «Incorporar a producción», si algún trabajo tiene alternas aparece «Ruta de cada
  trabajo». La propuesta va por omisión; al elegir una alterna se pide el motivo.
- **«Incorporar a producción»:** si algún trabajo tiene alternas, abre el mismo selector antes de incorporar. Si no, incorpora
  directo, como antes.
- **API:**
  - `GET /api/v1/tablero/ordenes/:id/rutas`: propuesta, alternas y, en lo incorporado, la UP con su ajuste;
  - `rutas[].reason` en la aprobación y en la incorporación;
  - `POST /api/v1/produccion/ruteo/:id/alternas` (`declararRutaAlterna`);
  - `POST /api/v1/produccion/ruteo/alternas/:id/retiro` (`retirarRutaAlterna`).
- **Validación al incorporar:**
  - una ruta distinta de la propuesta exige una alterna vigente de la variante (si no, 422 `RUTA_NO_COMPATIBLE`, y la
    aprobación no ocurre);
  - exige motivo (422 `MOTIVO_REQUERIDO`);
  - exige una estación inicial activa (409 `ESTACION_INICIAL_INACTIVA`).
- **Registro del ajuste:** queda en `work_route_adjustments`, con la línea y la ruta del catálogo, la línea, la ruta y la
  versión efectivas, la alterna, el motivo, quién, cuándo, la operación y la UP. También queda en la actividad de la orden
  («Ruta ajustada · trabajo N») y en la auditoría (`ruta_ajustada`).
- **Migración 050:** tablas `catalog_item_route_alternates` (solo se retira; nunca se borra) y `work_route_adjustments`
  (inmutable; al insertarse coincide con la UP y con una alterna vigente), con sus guardas. Comandos nuevos y privilegios en
  `src/privilegios/050_rutas_alternas.js`.

#### 11.18.2 Lecturas aplicadas

- **«Cualquier ruta» se pierde:** la API ya no acepta una ruta que no sea la propuesta ni una alterna declarada. Ninguna
  pantalla la usaba. Es lo que pide la decisión.
- **La alterna puede ser de otra línea:** SPEC-02 §9.4 permite cambiar la línea y la ruta. Lo que la hace compatible es que
  el laboratorio la declare, y la línea del trabajo es la de su ruta, así que nunca queda una línea incompatible.
- **Advertencia de pasos de la receta:** los pasos que la ruta no tiene son una advertencia, no un bloqueo, igual que la
  regla de publicación «materiales_en_nodos». Las recetas sintéticas ya usan pasos que no existen en algunas rutas de ejemplo.
- **Sin alternas sembradas:** son datos del laboratorio, con su recuadro y la pregunta PRO-19 del cuestionario.

#### 11.18.3 Verificación

Evidencia en `_analisis/verificacion-bloque-d-20261005/`.
- **Pruebas nuevas:**
  - `test-erp/rutas-alternas`, 4 pruebas: alta y retiro (permisos, validaciones, duplicada, advertencia de pasos y
    guardas); aprobación con ajuste (BRE-01 cerrado, motivo obligatorio, asignación original y efectiva, evento y
    auditoría); incorporación posterior (alterna retirada rechazada; con la ruta propuesta no hay ajuste); alterna que pasa
    a ser la propuesta y se retira sola;
  - `tests/erp-rutas-alternas.e2e.mjs`, recorrido completo en pantalla con Keycloak;
  - `test-erp/rutas`: su prueba de versiones ahora declara la ruta de prueba como alterna antes de aprobar con ella.
- **Capturas** de escritorio y celular. La revisión encontró un defecto: en celular, el selector de ruta ensanchaba el
  diálogo de revisión. Se corrigió y la repetición salió sin desbordes.
- **Regresión** (una base nueva por suite; las 25 entradas con rc=0):
  - instalación consistente;
  - API 263/263;
  - navegador: arranque, recetas, reservas, custodia, material, compras, finanzas, núcleo (13), rutas alternas, bloques
    (11), cierre (10), bloque A (3), consultas, diferencias, Configuración (18), Inteligencia (24 pasos), Logística, rutas
    (28 pasos) y barrido de 6 perfiles;
  - h021 261/259/0/2;
  - `npm test` 73/48/0/25, lint y build.
- **Base de trabajo:**
  - 050 aplicada sin reinstalar y sin respaldo (indicación de David): 50 migraciones;
  - Inventarios consistente;
  - 0 alternas, porque son datos del laboratorio;
  - API relanzada en el PID 65459;
  - barrido de 6 perfiles sin errores.

#### 11.18.4 Archivos

- **Migración:** `050_rutas_alternas.sql` y `src/privilegios/050_rutas_alternas.js`.
- **API:**
  - `modulos/rutas.js`: lectura del ruteo con alternas, declarar, retirar, y la propuesta que absorbe una alterna;
  - `modulos/tablero-ordenes.js`: lectura de rutas de la orden y `incorporar` con validación y registro del ajuste.
- **Web:**
  - `produccion/rutas/RuteoCatalogo.jsx`: alternas, diálogos y recuadro;
  - `ordenes/RutasTrabajos.jsx` (nuevo);
  - `ordenes/AccionesOrden.jsx`: revisión, `IncorporarOrdenDialog` y mensajes;
  - `produccion/orden/Actividad.jsx`: tono del evento.
- **Pruebas:** `test-erp/rutas-alternas.test.js` (nueva), `test-erp/rutas.test.js` y `tests/erp-rutas-alternas.e2e.mjs`
  (nueva).
- **Documentos:**
  - este;
  - `ERP-MATRIZ-COBERTURA.md`: actualización, las dos filas del bloque D, la fila nueva y el cierre;
  - cuestionario del laboratorio: PRO-19, PRO-13, recuadros y lo ya decidido.

### 11.19 Estimaciones de materiales del 2026-10-05 en las recetas de referencia

David entregó el reporte de la búsqueda acotada de los cinco huecos (H1–H5), hecha en otro servicio con estimaciones
publicadas: «aunque son de estimación, los necesitamos para probar lo que has programado; cuando hagamos la visita al
laboratorio recabamos la información fidedigna». La copia está en
`_analisis/recetas-investigacion-20261004/REPORTE-BUSQUEDA-ACOTADA-20261005.md`.

#### 11.19.1 Qué cambió en los datos

Los datos están en `datos.py`. `generar.py` produce `recetas.json` y `RECETAS.md`, y la copia del sistema es
`semillas/referencias/recetas-investigadas-20261004.json`.
- **Zirconia:** corona de zirconio a 18 coronas por disco (Upcera declara 18–22 en promedio; antes 20), es decir, 0.0556 de
  disco por pieza. El puente de zirconio y la corona sobre implante no tienen dato propio en el reporte: siguen la suposición
  documentada «igual que la corona», ahora con 18, que es más conservadora.
- **Disco de PMMA:** `PMMA-DISCO-98-20` queda como *material alterno*. Se da de alta como artículo con su rendimiento de
  referencia en las notas (1 guarda por disco), pero no entra en recetas: la guarda supone acrílico termocurable y se
  duplicaría la demanda. Lo que haga el laboratorio va en la pregunta X6.
- **Aleación NiCr:** se corrigió la presentación (VeraBond II, caja de 208 g con 40 lingotes; VeraBond, 200 g). Se agregó la
  guía de colado BEGO (alimentación de 1–2 lingotes de ≈6 g por colado).
- **Sin dato nuevo:** aleación por pieza, cerámica por capa, cartucho y yeso del flexible, y cera para fresar. Se conservan
  las estimaciones previas, y la nota de cada línea dice «Sin cifra nueva en la búsqueda acotada del 2026-10-05: se conserva
  esta estimación». Como pide el reporte, NO ENCONTRADO no se cargó como cero.
- **Corrección al reporte:** dice que los gramos de cerámica (0.26, 1.09 y 0.45 g) vienen del laboratorio. Son derivados de la
  investigación del 2026-10-04, y así quedó escrito.
- **Fuentes:** 6 nuevas (129–134), con fecha de consulta 2026-10-05.

#### 11.19.2 Cargador de referencias

`src/semillas/referencias/recetas.js` ahora se puede volver a correr:
- publica una versión nueva solo si cambian las líneas o las notas de la receta «referencia» vigente;
- nunca pisa una receta que publicó el laboratorio;
- actualiza el perfil de los artículos que creó, salvo que alguien ya haya cambiado sus notas;
- da de alta los materiales alternos sin receta.

El rótulo de las versiones pasa a «Referencia investigada (2026-10-04, con estimaciones del 2026-10-05), por confirmar con el
laboratorio». En la web, una línea con rendimiento 1 dice «1 pieza por disco», no «1 piezas».

#### 11.19.3 Verificación

Evidencia en `_analisis/verificacion-estimaciones-20261005/`.
- **`test-erp/recetas-referencia`:**
  - 18 coronas por disco;
  - demanda de 3 coronas = 0.1667 de disco;
  - el PMMA como artículo sin recetas;
  - una segunda corrida no publica nada;
  - con un dato distinto solo publica lo que cambió y no pisa la receta del laboratorio;
  - actualiza el perfil de un artículo de referencia.
- **Suites:** `recetas-discos` sigue igual; API completa 263/263; recorrido de navegador `erp-recetas`, lint y build.
- **Base de trabajo:**
  - primera carga: 15 recetas publicadas en la versión 3, porque cambió el rótulo; 41 perfiles actualizados y 1 artículo nuevo
    (PMMA);
  - segunda corrida: sin cambios;
  - ajuste de notas: solo 3 recetas republicadas en la versión 4 (metal-cerámica corona y puente, y flexible);
  - corona de zirconio: 0.0556 de disco por pieza, 18 piezas por disco.
- **Prueba para David:** P-002 en `_privado/Pruebas de funcionamiento en el portal de Inovatech.md`.

### 11.20 Barras de desplazamiento del Tablero de Flujo en Firefox (2026-10-05)

David reportó que en el tablero de Producción no se veía la barra horizontal y que la vertical era muy delgada.

**Causa:** el navegador predeterminado de la Mac es Firefox. `.board-scroll` dibuja sus barras con `::-webkit-scrollbar` (20
px al pie y 12 px a la derecha), que solo aplican en Chrome, Edge y Safari. En macOS, Firefox usa sus barras superpuestas:
delgadas y ocultas hasta desplazarse. El código del tablero no había cambiado; en Chromium las barras seguían iguales.

**Arreglo:** `components/flow/DesplazamientoTablero.jsx` envuelve el tablero.
- En navegadores sin `::-webkit-scrollbar` oculta las barras nativas del contenedor (`scrollbar-width: none`) y dibuja las
  suyas: horizontal de 20 px al pie y vertical de 12 px, con los mismos colores, siempre visibles y arrastrables. Un clic en
  la pista avanza o retrocede casi una pantalla.
- La rueda, el trackpad y el teclado siguen desplazando el contenedor nativo.
- En Chrome, Edge y Safari no cambia nada: el componente devuelve el mismo `div.board-scroll` de antes.

**Verificación** (evidencia en `_analisis/verificacion-barras-tablero-20261005/`):
- prueba nueva `tests/erp-tablero-barras.e2e.mjs`, 2/2. En Chromium, las nativas miden 20 y 12 px. Con las barras propias
  forzadas (`window.__barrasPropias`): las nativas en 0, las propias en 20 y 12 px, la horizontal al pie, el arrastre en los
  dos ejes y la paginación en la pista;
- núcleo de navegador 13/13, `npm test` 73/48/0/25, lint y build;
- capturas en esa carpeta;
- prueba para David: P-003.

### 11.21 D15 completa: corrección de recepciones contra OC y de consumos (2026-10-05)

David pidió arrancar D15 el 2026-10-05. Su decisión es del 2026-10-04: «los errores de captura deben poder corregirse por
alguien con privilegios después de que se han capturado». La fase 17 corrigió la recepción general, la carga inicial, la merma
y el traspaso; quedaban la recepción contra OC y los consumos. Migración `051_correcciones_oc_consumos.sql`.

**Reglas comunes (las de la fase 17):** nada se borra; la corrección es un registro ligado (`inventory_capture_corrections`,
folio COR) con motivo, responsable y su contramovimiento si mueve existencia; solo sobre lo que queda; privilegio
`inventario.ajustar`.

#### 11.21.1 Recepción contra OC
- **Dónde:** en Movimientos («Corregir» en la recepción) o en el detalle de la OC (Recepciones → «Corregir» en cada línea).
- **Inventario:** un contramovimiento `ajuste` saca la parte equivocada del lote, al costo con que entró, solo de lo que queda en
  la posición. Las reservas que pierdan cobertura pasan a faltante (D3) y se revisa el reorden.
- **OC:** lo recibido de la línea baja exactamente lo corregido. La OC vuelve a «parcial», o a «enviada» si ya no queda nada
  recibido. Una OC cerrada sigue cerrada. El dato correcto se recibe después contra la misma OC.
  - La base ya no dice «la OC solo acumula recepciones»: lo recibido baja solo si coincide con lo neto de sus recepciones, y una
    OC solo regresa de estado si sus líneas lo muestran.
- **Cuentas por pagar:** el valor recibido es lo neto: (recibido − corregido) × costo de la OC (vista
  `inventory_purchase_receipt_lines_net`). La factura vigente que ampara la recepción no cambia. Finanzas recibe el aviso
  `finanzas.recepcion_corregida`, y la conciliación informativa muestra la diferencia. Si el proveedor cobró de más, la
  devolución o la nota del proveedor es D16, sin decidir.
- **Costo por lote** (identificado por lote): promedia solo lo que quedó, con compras y carga inicial netas de corrección. Antes,
  una carga inicial corregida seguía contando completa.

#### 11.21.2 Consumos
- **Dónde:** en «Surtido y consumo» («Corregir» en cada consumo), en Movimientos para el consumo directo y en «Unidades y
  rendimiento» para las atribuciones de una unidad abierta.
- **Qué hace:** lo corregido deja de ser consumo. El consumo queda como se capturó y la corrección dice cuánto se quitó.
  - **Consumo directo de un almacén:** un contramovimiento `ajuste` lo regresa a ese almacén y lote, al costo del consumo.
  - **Consumo desde la custodia** (sin movimiento de almacén): la bitácora registra «consumo corregido» y la cantidad vuelve a lo
    asignado del trabajo. Si el trabajo ya no lo usará (retirado, otra versión, orden cancelada o unidad entregada), queda por
    resolver para Almacén, con aviso.
- **Cantidades netas** (vista `inventory_consumptions_net`), en:
  - el consumo real de la línea y lo que satisface la demanda (D20);
  - los cargos de material de la orden (filas de corrección con signo negativo);
  - lo usado de una unidad abierta;
  - el límite de lo inutilizable por retrabajo;
  - las lecturas por lote, por UP y de Inteligencia.

  La captura, su reserva atendida y sus anotaciones de exceso y de cobertura quedan como historia.
- **Demanda:** si el consumo directo de un trabajo en curso deja la línea con pendiente, lo que falta se reserva por la vía normal
  (material adicional). Lo que vuelve a la custodia ya cubre la demanda.
- **Trabajo ya entregado:** si la línea queda por debajo de lo estimado, Coordinación recibe un aviso
  (`inventario.consumo_corregido`) para aceptar la diferencia (menor consumo) o registrar el consumo correcto. Mientras tanto, la
  auditoría lo señala (`TRABAJO_ENTREGADO`).
- **Límites:**
  - no más de lo que sigue siendo consumo;
  - lo inutilizado por retrabajo sigue cubierto;
  - la atribución de una unidad abierta se corrige completa y solo con la unidad abierta;
  - el consumo que justifica una sustitución (D20) no se corrige completo;
  - el almacén del consumo directo debe estar activo.

#### 11.21.3 Base y auditoría
- **Guardas:**
  - la corrección corresponde a su captura (recepción contra OC, consumo directo o de custodia);
  - lo consumido de una custodia solo baja por un «consumo corregido» anotado;
  - la coherencia al confirmar incluye lo corregido;
  - lo inutilizado nunca excede el consumo neto.
- **Auditoría de inventario:** comprobaciones nuevas `OC_RECIBIDO` y `CORRECCION_CONSUMO_CUSTODIA`; `CUSTODIA_BITACORA`,
  `CONSUMO_CUSTODIA`, `CARGOS_MATERIAL`, `INUTILIZACION` y `UNIDAD_ABIERTA` cuentan lo corregido.
- **Comando nuevo:** `corregirConsumo`. Rutas `GET`/`POST /api/v1/inventario/consumos/:id/correccion`.

#### 11.21.4 Verificación
Evidencia en `_analisis/verificacion-d15-oc-consumos-20261005/`:
- API completa 269/269, con la suite nueva `correccion-oc-consumos.test.js` (6 pruebas):
  - OC con su costo por lote;
  - OC con factura;
  - consumo desde la custodia;
  - consumo directo con nueva reserva;
  - trabajo entregado hasta aceptar la diferencia;
  - unidad abierta.
- `correccion-capturas.test.js` ajustada: la recepción contra OC ya es corregible.
- `inteligencia-f2.test.js`: su consulta independiente cuenta los consumos que siguen siéndolo.
- h021 261/259/0/2 y `npm test` 73/48/0/25.
- Navegador: suite nueva `erp-correcciones-d15.e2e.mjs` con capturas.
- Regresión completa (`regresion.sh`), cada suite con su base nueva:
  - 17 suites de navegador;
  - los recorridos de configuración (18), Inteligencia (24 pasos), Logística y Rutas (28 pasos);
  - el barrido de 6 roles;
  - la instalación desde cero con su auditoría consistente;
  - lint y build.
- Base de trabajo: migrada a 51, auditoría consistente, API relanzada y barrido de 6 roles sin errores.
- Prueba para David: P-004.

#### 11.21.5 Decisiones del mismo día
- **DEC-5, decidida por David el 2026-10-05.** Ver la ficha DES-01 en `ERP-DECISIONES-PENDIENTES.md`.
  - Ver pagos y costos se habilita desde Configuración. De fábrica, solo Recepción.
   (Desde el 2026-12-08 ya no: de fábrica nadie lo tiene.)
  - El administrador del laboratorio lo quita y lo da a otro usuario de su laboratorio, incluidos supervisores de estación.
  - Construida el mismo día (§11.23).
- **D27:** David eligió la opción 1 y se construyó el mismo día (§11.22).

### 11.22 D27 · Cancelar una orden que ya está en producción (2026-10-05) · migración 052

David eligió la opción 1 el 2026-10-05 («D27, de acuerdo con 1»): cerrar y que Finanzas decida. Antes, `cancelarOrden`
respondía 409 `ORDEN_EN_PRODUCCION` si la orden tenía unidades. Migración `052_cancelacion_en_produccion.sql`.

#### 11.22.1 Qué hace
- **Quién y dónde:** Coordinación (`ordenes.cancelar`), con motivo, en la ficha de la orden → «Cancelar orden». Es el mismo
  comando `cancelarOrden` (`POST /api/v1/tablero/ordenes/:id/cancelacion`).
- **Una orden terminada NO se cancela** (decisión de David del 2026-10-05: «Una orden terminada NO se cancela»), ni una
  entregada. Terminada es la orden incorporada sin unidades en flujo: todas listas o entregadas. Ya lo decía R-192 de la
  SPEC de captura (DEC-CAP-37, aprobada el 2026-10-04).
  - D27 aplica solo mientras la orden está en producción.
  - El servidor responde 409 `ORDEN_TERMINADA` y la ficha no ofrece «Cancelar orden».
  - Las unidades listas que se cancelan son las de una orden que todavía tiene otras en flujo.
- **Unidades:** las que están en flujo o listas pasan a «cancelada» en la misma operación que la orden, con quién, cuándo,
  motivo y operación. Conservan su posición, pasos, tiempos, consumos y destajo, y su historia suma el evento `cancelada`.
  Las ya entregadas no se tocan. Una unidad cancelada ya no avanza (409 `UNIDAD_CANCELADA`).
- **Dónde dejan de aparecer:** el tablero de Producción, Calidad, Logística, las reservas, la carga por estación, Equipos, el
  costo en proceso de Inventarios y los indicadores de Inteligencia, que cuentan solo las unidades en flujo o listas. La ficha
  de la orden dice «Orden cancelada: N unidad(es) cancelada(s), con su historia».
- **Destajo:** las participaciones de los pasos hechos no cambian: se pagan normal.
- **Cargo:** no cambia. Finanzas recibe el aviso de siempre (`finanzas.orden_cancelada`), que ahora dice que la orden estaba
  en producción, y decide la nota de crédito (total, parcial o ninguna).
  - El choque con DP7 (R-194 de la SPEC de captura) lo resolvió D28, opción 3 (§11.24): en producción decide Finanzas.
- **Material:** sigue D2 (a): las reservas se cancelan, lo entregado queda por resolver y lo consumido es costo de la orden.
- **Retrabajos abiertos** (pendientes o en proceso): se cancelan con la orden y ya no cambian de estado. Calidad recibe
  `calidad.orden_cancelada` si había unidades en su estación o retrabajos.
- **Logística:**
  - una partida en un envío abierto sale del envío, con su evento de custodia `unidad_retirada`, y Logística recibe
    `logistica.orden_cancelada`;
  - si una unidad va en ruta (409 `UNIDAD_EN_RUTA`) o está en un bulto sellado (409 `BULTO_SELLADO`), no se cancela nada
    hasta que Logística la retire.
- **Diálogo:** antes de confirmar dice cuántas unidades se cancelan y qué pasa con el destajo, el material, las unidades
  entregadas y lo que va en ruta. El aviso al terminar enumera unidades, partidas retiradas y retrabajos.

#### 11.22.2 Base
- `production_units`: estado «cancelada» con `cancelled_at`, `cancelled_by`, `cancel_reason` y `cancel_operation_id` (todos o
  ninguno). La guarda solo permite cancelar desde «en flujo» o «lista», sin mover la posición; una unidad cancelada ya no
  cambia. Una comprobación diferida exige que su orden se cancele en la misma operación.
- `order_admin`: la orden se cancela solo si ya no le quedan unidades en flujo o listas.
- La regla de la orden terminada se comprueba con las unidades ya bloqueadas (`cancelarUnidadesDeOrden`), para que ninguna
  pase a lista mientras se decide.
- `reworks`: estado «cancelado» con quién, cuándo y motivo, solo para una unidad cancelada.
- Privilegios del runtime: `src/privilegios/052_cancelacion_en_produccion.js`.

#### 11.22.3 Verificación
Se verificó junto con DEC-5: ver §11.23.3. Pruebas propias:
- API: `cancelacion-produccion.test.js` (3):
  - orden con material;
  - destajo y retrabajo, con OT-0018 de la semilla; la OT-0020 queda para `semilla-recorridos`;
  - Logística, con órdenes de dos trabajos que arma la prueba (uno listo y otro en flujo): la partida sale de un envío
    abierto y un bulto sellado responde 409 `BULTO_SELLADO`;
  - órdenes terminadas de la semilla (OT-0021 y OT-0022): 409 `ORDEN_TERMINADA`, sin «Cancelar orden» en la ficha y sin
    cambios.
- `reservas-aprobacion.test.js`: cancelar con unidades ya responde 200.
- `inteligencia.test.js`: su consulta independiente de órdenes vencidas excluye las canceladas, como la alerta.
- Navegador: `erp-cancelacion-d27.e2e.mjs`, Coordinación cancela OT-0016 (UP-11); la ficha de OT-0022, terminada, no ofrece
  «Cancelar orden». Con capturas.
- Prueba para David: P-005.

### 11.23 DEC-5 · «Pagos y costos», un rol que el administrador asigna por usuario (2026-10-05)

David lo decidió el 2026-10-05: «Pagos y costos se habilita desde configuración del laboratorio. De fábrica, que quien vea
pagos y costos solo sea la recepcionista […] el administrador del laboratorio puede quitárselo y darle el permiso a otro
usuario de su laboratorio, incluidos supervisores de alguna estación». El mismo día confirmó que el permiso incluye aprobar y
pagar la nómina, y que Coordinación sigue registrando el destajo sin ver montos. No tiene migración: cambian la semilla de
roles y las lecturas.

#### 11.23.1 Qué cambia
- **Rol nuevo «Pagos y costos»:** `destajo.leer`, `nomina.leer`, `nomina.aprobar`, `nomina.pagar` e `inventario.costos`.
  - De fábrica lo tiene solo la cuenta de Recepción.
  - El administrador lo da o lo quita por usuario en Configuración → Usuarios, roles y permisos → «Gestionar roles…».
  - El cambio aplica en la siguiente solicitud, sin volver a iniciar sesión.
  - Nadie cambia sus propios roles (regla anterior): si la cuenta de Administración debe ver pagos, se lo da otro
    administrador.
- **Roles sembrados que pierden pagos y costos:** Administración (ya no los recibe con «todos»), Coordinación, Finanzas,
  Dirección y Almacén.
- **Coordinación registra el destajo sin montos:**
  - Producción → Destajo muestra un aviso, y las participaciones dicen «Genera pago: nombres» sin importes;
  - la API entrega en nulo la tarifa, los montos y el estimado (`montos_visibles: false`) en la lista, el detalle de la
    unidad y el de la participación;
  - Coordinación ya no configura las tarifas.
- **Tarifas del destajo:** las edita Administración (`destajo.configurar`); quien tiene «Pagos y costos» las consulta. Se
  derivó de «Coordinación sin ver montos» y David lo confirmó el mismo día: «Las tarifas de destajo déjalas así». Quien tiene
  `configuracion.leer` (Dirección) las sigue viendo en solo lectura, como antes.
- **Política de nómina:** de fábrica la edita Administración y, desde D6 (David, 2026-11-10 y 2026-11-27: Dirección cambia la
  política de nómina), también Dirección; la consulta Recepción. Finanzas la edita solo si tiene «Pagos y
  costos».
- **Recepción:** ve Finanzas solo con Nómina productiva y la valuación del inventario, sin cuentas, cobranza ni rentabilidad.
  El panel lateral y el subtítulo muestran solo eso.
- **Textos:** las pantallas que decían «requiere permiso de costos» o «de nómina», y la nota «Finanzas paga el resultado
  aprobado», ahora nombran «Pagos y costos».
- **Finanzas sin Destajo:** sigue nombrando las líneas en sus estimaciones. El catálogo de líneas, sin importes, se lee
  también con `finanzas.configurar`.

#### 11.23.2 Consecuencias que David debe conocer
- Finanzas ya no ve ni aprueba la nómina, ni ve la valuación, ni el material y la mano de obra de la rentabilidad.
- Almacén ya no ve costos, tampoco el costo de referencia de los artículos.
- Dirección ya no ve pagos ni costos.
- La productividad por persona de Inteligencia la ve solo quien tiene «Pagos y costos». Recepción no tiene Inteligencia de
  fábrica.
- Recepción ve los montos en Nómina, pero no en Producción → Destajo, porque no tiene el módulo Producción.
- Cualquiera de estos perfiles recupera lo suyo si el administrador le da «Pagos y costos».

#### 11.23.3 Verificación de D27 y DEC-5
Evidencia en `_analisis/verificacion-d27-dec5-20261005/` (`LEEME.md`):
- **API completa:** 275/275 con el código final.
  - Suite nueva `pagos-costos.test.js` (3): valores de fábrica; Recepción con montos y Coordinación y Administración sin
    ellos; el administrador reasigna el rol con la sesión abierta y no se lo da a sí mismo.
  - Las suites de funciones con pagos o costos dan el rol con el comando real (`pagosYCostos` en `helpers.js`) y lo quitan
    al terminar. Las que documentan permisos por rol (`destajo`, `configuracion`, `finanzas-fase2` y `rutas`) prueban los
    valores de fábrica.
  - En la primera pasada, `rutas.test.js` esperaba 403 de Finanzas en el catálogo de líneas: se actualizó (ver 11.23.1).
  - Con la regla de la orden terminada, la prueba de Logística de D27 arma sus propias órdenes, y el detalle de hechos de
    Inteligencia rebasó su tope de 200 filas. `inteligencia.test.js` ahora exige las filas del indicador o, si lo rebasa,
    el tope con el aviso de truncado. Repetición: 275/275.
- **h021** 261/259/0/2 y **`npm test`** 73/48/0/25.
- **Navegador:**
  - suites nuevas `erp-cancelacion-d27.e2e.mjs` y `erp-pagos-costos-dec5.e2e.mjs`, con capturas;
  - regresión completa (`regresion.sh`), cada suite con su base nueva: 18 suites de navegador; los recorridos de
    configuración (18), Inteligencia (24 pasos), Logística y Rutas (28 pasos); el barrido de nueve perfiles y la
    instalación desde cero con su auditoría;
  - las suites que comparan cifras de nómina o costos dan el rol al perfil que las revisa: Finanzas en `erp-finanzas` y
    `erp-custodia`; Dirección y Finanzas en `erp-cierre`; Almacén en `erp-inventario-consultas`; Dirección en
    `inteligencia-browser`;
  - `configuracion-browser` (f1-admin-2, f2-roles y f3-visibilidad) prueba los valores de fábrica y a Finanzas con el rol;
  - `erp-rutas-alternas` falló una vez bajo carga: contaba la insignia antes de que la tabla se volviera a leer. Ahora espera
    a que desaparezca y sigue exigiendo cero.
- **Lint y build:** sin errores.
- **Base de trabajo:** reinstalada desde cero, porque DEC-5 cambia los roles sembrados.
  - 52 migraciones, auditoría consistente y recetas de referencia recargadas.
  - «Pagos y costos» solo en Recepción.
  - API en el PID 66818; barrido de nueve perfiles sin errores.
- **Pruebas para David:** P-005 (D27) y P-006 (DEC-5). P-001 a P-004 vuelven a empezar desde la semilla.

### 11.24 D28 · El cargo al cancelar, según el avance (2026-10-05)

David eligió la opción 3 el 2026-10-05 («en D28 opción 3»). Reconcilia DP7 de la SPEC de captura (la orden cancelada no
deja saldo) con D27 (en producción decide Finanzas). Sin migración.

- **Sin unidades en producción y sin pagos aplicados:** al cancelar, en la misma operación, una nota de crédito «Orden …
  cancelada antes de producción» por todo el saldo deja el cargo en cero. La cuenta del cliente avanza de revisión y el
  aviso a Finanzas dice el folio de la nota.
- **Con pagos aplicados, o con unidades en producción:** el cargo no cambia y Finanzas recibe el aviso y decide la nota de
  crédito, como en D27.
- **Dónde se ve:** el aviso al cancelar dice «nota de crédito NC-…: el saldo de CAR-… queda en cero», y el diálogo lo
  explica antes de confirmar. El recibo del comando trae `credit_note` (folio e importe) o `null`.
- **Código:** `modulos/tablero-ordenes.js` (`cancelarOrden`), con los invariantes de saldo de la 024 comprobados en el
  comando (`comprobarSaldos`).
- **Pruebas:**
  - `reservas-aprobacion.test.js`: la cancelación de D2 (a) emite la nota por todo el saldo; caso nuevo con un pago
    aplicado: sin nota y con el aviso de que Finanzas decide;
  - `cancelacion-produccion.test.js`: en producción no hay nota;
  - `erp-reservas.e2e.mjs`: OT-0005 cancelada desde la interfaz, con la nota en el aviso y en la base.
- **Prueba para David:** P-007.


## 12. Limpieza antes de subir el repositorio (2026-10-05 y 2026-10-06)

David decidió el 2026-10-05 subir el proyecto a un repositorio nuevo, privado y limpio. Antes de subirlo se quita lo que
está mal o ya no sirve. Lo hecho hasta aquí, en `dev`:

- **Defectos (L4):** once defectos de la API y de la interfaz, corregidos y con su prueba:
  - destajo;
  - orden de respuestas 401 → 403 → 400 → 404;
  - archivos sin revelar su existencia;
  - mermas de una unidad abierta;
  - D20 exacto en el consumo;
  - costos de Equipos sin duplicar;
  - navegación de Inventarios, entre otros.
- **Perfiles heredados retirados (L5):** solo queda el perfil `erp`.
  - Las ~250 pruebas del núcleo heredado (alta, lectura clínica O-2, recepción, surtido, resoluciones, concurrencia y
    privilegios) se portaron a `apps/api/test-erp`.
  - El migrador y la frontera de privilegios corren en un clúster desechable (`npm run test:db-isolation`).
  - Las pruebas de navegador de Cuarentena, Recepción, Surtido, concesión de pagos y lectura clínica se reescribieron
    como `tests/erp-*.e2e.mjs`. Al reescribirlas aparecieron cuatro defectos de pantalla, ya corregidos.
- **Contratos retirados:**
  - Alta sin cliente (contrato 1 de órdenes): 400 `CONTRATO_CLIENTE_REQUERIDO`.
  - Rutas de captura sin contexto: 400 `CONTEXTO_REQUERIDO`.
  - Clave de otro comando usada para un alta: 409 `OPERACION_REUTILIZADA`.
  - Contrato 1 de resoluciones de cuarentena (decisión de David): 400 `DATOS_INVALIDOS`.
- **Maqueta retirada:** `/captura-dental-preview`, por decisión de David; el odontograma real es la fase F2 de la SPEC de
  captura. El editor dental de la captura real se queda (`components/dental`).
- **CI de verificación:** `.github/workflows/ci.yml`.
  - Corre lint, build, `npm test`, la API con el arnés, el clúster desechable, gitleaks y que ninguna migración existente
    cambie.
  - Las pruebas de navegador son manuales.
  - No despliega ni escribe en nada fuera del ejecutor.
- **Decisión nueva:** INV-11, el conteo ciego en el conteo móvil (`docs/ERP-DECISIONES-PENDIENTES.md`).
- **Verificación al cierre de L5:**
  - API 532/532 en el arnés aislado;
  - `npm test` 50/50 (ya sin omitidas: las 25 eran de los perfiles heredados);
  - lint y build;
  - navegador: cada suite reescrita y las que pasan por la captura.

**Datos reales (L2/L3, 2026-10-06).** David: que el esquema solo permitiera datos sintéticos «no puede ni debe ser».
Las migraciones se reescribieron por última vez antes de la primera subida; desde ahí quedan inmutables.

- **Esquema:**
  - sin `CHECK(synthetic)`;
  - `laboratory_context.environment` (`desarrollo` o `produccion`);
  - `synthetic` queda como marca opcional de dato de ensayo (R-59);
  - se borraron 005 y 044 y los bloques que solo sembraban o migraban datos de laboratorios sintéticos;
  - `RUTA_OPERATIVA_PENDIENTE` y `sin-detalles-v1` reemplazan los nombres «sintéticos»;
  - permisos de órdenes en 001.
- **Seguridad:**
  - sin `TEMPORARY` para el runtime y `pg_temp` al final del `search_path` de toda función (una tabla temporal podía
    suplantar a una tabla de una función privilegiada);
  - `publish_recipe_version` comprueba la autoridad en la base;
  - el rol del runtime ya no nace con una contraseña conocida;
  - los folios ya no se truncan a partir de 10 000.
- **Laboratorio y almacén predeterminado** leídos de la base (`warehouses.is_default`). Sin predeterminado, el alta es
  409 `ALMACEN_PREDETERMINADO_AUSENTE`.
- **`APP_ENV`:**
  - `desarrollo` es la pila local de siempre;
  - `produccion` toma todo de variables, exige https y pone la cookie `Secure`;
  - el entorno del laboratorio debe coincidir;
  - guía en `ERP-PRODUCCION.md`.
- **Instalación real:**
  - `npm run instalar`: laboratorio, «Administración» + 9 roles propuestos rotulados «· propuesta», primer
    administrador con su cuenta OIDC, almacén predeterminado y modo de incorporación; nada que solo da el laboratorio;
  - `npm run vincular-identidad` para recuperar el acceso de un administrador;
  - el arnés tiene `--instalar`.
- **Web:**
  - el aviso de entorno sale solo en desarrollo (`GET /api/v1/entorno`);
  - fuera los textos que afirmaban «datos sintéticos»;
  - las pruebas de navegador esperan `data-testid="aviso-entorno"`.
  Al recorrer el portal instalado apareció un defecto: Producción › Capacidad se caía sin estaciones. Corregido: ahora
  explica qué configurar (`tests/instalacion.e2e.mjs`).
- **Retiro de archivos:** quien puede leer el archivo pero no retirarlo recibe 403; quien no puede leerlo, 404 (L4 daba
  404 a todos y eso contradecía `erp-cierre`). Regla en ERP-DISENO §3.
- **Verificación al cierre de L3:**
  - API 534/534;
  - clúster desechable 37/37, 3/3 y 30/30;
  - `npm test` 55/55, lint y build;
  - navegador, cada suite con su base: las 27 `erp-*.e2e`, la instalación, Configuración (18), Logística, Inteligencia,
    Rutas, Dentistas, Estimaciones y el barrido.
  - Dos recorridos fuera de CI estaban desfasados y se corrigieron: el saldo en el lateral de Dentistas y el laboratorio
    de la semilla en Estimaciones.
- **Para la base de trabajo:** creada antes del 2026-10-06, ya no pasa el migrador. Se recrea y se vuelve a sembrar
  (`ERP-LOCAL-MAC.md` §2).
- **Para la SPEC de captura (con el OK de David):**
  - R-59 ya cumple su primer punto (`synthetic` sin `CHECK`);
  - las citas de `synthetic-v1` (`src/dental-contract.js:11`) ahora dicen `sin-detalles-v1`;
  - la 044 ya no existe.

**Primera subida (2026-10-06).** Con el OK de David:

- el repositorio privado `davazm3-cmd/inovatech-erp` tiene `main` y `dev` en el estado limpio;
- la base de trabajo se recreó desde cero;
- las citas de la SPEC se actualizaron.

La primera corrida de CI encontró dos cosas que en la Mac no se veían:

- **Prueba inestable (R3-G3):** buscaba la cantidad cruda `1e5` en la respuesta, y esos caracteres pueden salir por azar
  dentro de un UUID o del token de estado (hexadecimales). Ahora la busca como cadena JSON.
- **Lista del tablero lenta.** `inventory_estimated_quantity` recorría todos los `orden_enviada` del laboratorio por cada
  reserva. Con ~700 eventos la lista tardaba 5.4 s en la Mac y pasaba de 10 s (`statement_timeout`) en el ejecutor de
  GitHub; en producción habría crecido con el historial. La migración 053 la limita a los eventos de la orden del
  trabajo, con un índice por orden: 0.1 s con los mismos datos. La misma búsqueda en `inventarios/diferencias.js` se
  limitó igual.

**INV-11 construida (2026-10-06).** David eligió la opción 1: el conteo desde Almacén móvil sigue el ajuste «Conteo
ciego», como el de Inventarios.

- Con el ajuste activo, el conteo se guarda como ciego. La pantalla de quien puede contar no muestra la existencia del
  sistema ni su valor en la tarjeta del lote, en la lista de lotes ni en la de almacenes, ni la diferencia aproximada
  antes de enviar.
- Como el conteo móvil se envía en el mismo paso, el resultado (esperado y diferencia) se ve al registrarse. Quien solo
  consulta sigue viendo la cifra.
- Sin migración: `modulos/inventarios/conteos.js` (conteoMovil) y `components/inventarios/MovilAlmacen.jsx`.
- Pruebas:
  - `inventarios.test.js`: el conteo móvil guarda `blind` según el ajuste, y la lista le informa el ajuste a la pantalla;
  - `tests/erp-conteo-movil.e2e.mjs` (nueva): con el ajuste apagado se ve la cifra; encendido, «—», sin diferencia
    previa y el conteo queda ciego.
- La otra mitad del conteo ciego (D6 c) se construyó después, ese mismo día (abajo).

**D6 (c) construida (2026-10-06): conteo ciego real.** David eligió la recomendación de la auditoría.

- **Regla:** mientras un conteo ciego está abierto, quien lo abrió o ya capturó alguna línea no ve la existencia de esos
  artículos (`ocultosPorConteo` en `dominio/inventarios.js`).
- **Qué ve quien cuenta:**
  - Existencias, búsqueda de lotes, por caducar, kardex, saldos, reorden, valor y sus CSV omiten esos artículos y lo
    avisan, con el folio del conteo;
  - la lista de artículos y Recepción los muestran sin cantidad;
  - el detalle del lote o del artículo responde 409 `CONTEO_CIEGO_EN_CURSO` («Conteo ciego en curso»).
- **Qué no cambia:** quien no cuenta los sigue viendo; al enviar el conteo vuelven a verse.
- **Límites declarados:**
  - El selector de posiciones de las hojas de operación (merma, traspaso) usa Existencias, así que mientras cuenta no
    opera con esos artículos; lo explica el mismo selector.
  - El surtido de órdenes conserva su disponibilidad.
  - El resumen y los reportes dan totales agregados, no por artículo.
  - El conteo móvil no tiene periodo abierto: para ese hueco se recomendó al laboratorio encender «Aprobador distinto»
    (es configuración).
- **También:** los folios generados en el código (CC, DIF, HIS y `folioSql`) usan su ancho como mínimo, igual que en las
  migraciones.
- **Pruebas:** `inventarios.test.js` «D6 (c) conteo ciego real…» (quien abre, quien captura, quien no cuenta y después de
  enviar) y `tests/erp-conteo-ciego.e2e.mjs` (nueva).

Sigue:

- documentos de entrada (README) y registro consolidado de estado y decisiones;
- verificación completa;
- subida con el OK de David.

## 13. Auditoría técnica y etapa 0 (2026-10-06)

### 13.1 La auditoría

- **Qué fue:** una auditoría técnica independiente de nueve frentes sobre `dev` (`4404451`), sin modificar el
  repositorio. Los frentes fueron requisitos, datos, arquitectura, seguridad, transacciones, funcionalidad, pruebas y
  rendimiento, uso y operación.
- **Resultado:**
  - 165 hallazgos; al fusionar duplicados, **127**: ninguno crítico, 10 altos, 42 medios y 75 bajos;
  - una hoja de ruta por etapas (0 a 6), con criterios de cierre.
- **Dónde está:** el informe, los nueve informes y su evidencia están fuera del repositorio, en
  `../lab-inovatech-archivo/_analisis/auditoria-senior-20261006/`. Los identificadores H-xx citados aquí son los de ese
  informe.
- **Decisiones:** David tomó el mismo día las 20 que dejó la auditoría (`ERP-DECISIONES-PENDIENTES.md` §4.13, AUD-01 a
  AUD-20). Ninguna está construida todavía, salvo lo que diga esta sección.
- **Rendimiento:** con volumen generado por los comandos reales, se confirmó y midió que varias consultas recorren toda
  la historia:
  - H-09: Inteligencia ejecuta la auditoría de Inventarios en cada lectura;
  - H-10: las funciones de costo se recorren por cada fila;
  - H-12: lecturas sin ventana ni índice.
  - «Salud del dato» y «Surtido y consumo» pasan del límite de 10 s hacia las 2 000 órdenes. Es la etapa 1.

### 13.2 Etapa 0: base para seguir construyendo

**H-02 · la API ya no termina cuando PostgreSQL corta una conexión.**
- **Cambio:** `vigilarConexiones` (`src/conexiones.js`) escucha el evento `error` del pool (conexión inactiva) y de cada
  cliente en uso, y deja una línea JSON `pg-pool` o `pg-cliente-en-uso`. La petición en curso responde 503 y su clave se
  puede reintentar.
- **Prueba:** `test-erp/conexion-perdida.test.js` corta las conexiones en reposo y a mitad de un alta.
  - Sin el arreglo, las dos pruebas fallan con «Connection terminated unexpectedly».
  - Con él pasan, y el reintento con la misma clave deja una sola orden.
- **Servidor real:** el script de la auditoría (`a9/caida-conexion.mjs`) deja `/api/v1/entorno` en 200 después del corte.
- **Guía:** `ERP-PRODUCCION.md` §4 pide correr la API bajo un supervisor.

**H-01 · la web conserva la clave de idempotencia mientras el resultado es incierto.**
- **Cambio:** `lib/intentos.js` (lógica pura) y `useCommand`.
  - La clave se conserva por ruta y cuerpo hasta tener un 2xx o un 4xx. Con red caída o 5xx, reenviar el mismo
    formulario lleva la misma clave y el servidor reproduce el acuse.
  - Todos los comandos y las subidas de la web pasan por ahí, incluidos Logística (`useAccion`), Equipos, Producción,
    Configuración, Inteligencia, Nómina y el tablero. `useInvCommand` y `useComando` usan la misma lógica.
  - Un comando sin respuesta definitiva muestra «No se pudo confirmar si se guardó. Vuelve a intentarlo con los mismos
    datos: no se duplicará.», distinto de «sin conexión».
- **Pruebas:**
  - `tests/intentos.test.mjs`, 12 casos;
  - `tests/erp-respuesta-perdida.e2e.mjs`: en Caja, Uso real de Equipos y No conformidades, el primer POST llega al
    servidor y su respuesta se descarta, y el reintento deja un solo registro.
  - Con la retención desactivada a propósito, la E2E falla en los tres casos.
- **Fuera del mecanismo, a propósito:**
  - Dentistas (`useEnvio`) conserva su clave por diálogo;
  - las subidas automáticas tras registrar un pago o una factura se reintentan desde otro componente;
  - los POST con clave por intención (alta, recepción, surtido, corrección, cuarentena, concesiones).
- **Quedan:**
  - un comando con `expected_revision` que recarga la vista tras el error recibe 409 al reintentar: no duplica, pero
    muestra «Otro usuario la movió» (UX-02);
  - en Costos de Equipos, tras un 4xx la línea conserva su clave, y reenviarla corregida da 409 `OPERACION_REUTILIZADA`.

**H-19 · las pruebas de carrera ejercitan la carrera.**
- **Cambio:**
  - S11, S13, S14, S15, P03, P15, P17, CI05, DEF-INV-01 y las de `nucleo-recepcion` (R06/R07, R10–R13, R17) lanzan cada
    petición con su propia sesión;
  - `esperarBloqueadas` y `afirmarEsperaEn` (`helpers.js`) comprueban en qué candado espera la segunda petición, y fallan
    si espera en `sessions`.
- **Demostración (no versionada):**
  - con la misma sesión, las carreras fallan;
  - sin el candado de negocio, falla la prueba corregida.
  - La versión anterior de S13, S14, S15, P03, P17, el reintento de avance y CI05 pasaba igual: eran falsos positivos.
- **Guardas de lista no vacía (PRU-12)** en 16 archivos. La búsqueda del feed ya no pasa sin probar nada.
- **REQ-23, en parte:** el rechazo de la 049 por la política tiene su prueba (`dentistas.test.js`), y `arranque-caducidad`
  ya no tiene una aserción que siempre se cumple.

**Verificación sobre `dev` (`17483b2`):**
- API con el arnés: 538 de 538.
- Clúster desechable: privilegios 37/37, instalación 3/3 y migrador 30/30.
- `npm test` 67/67 en tres corridas, lint sin avisos y build correcto.
- `erp-respuesta-perdida` y `erp-finanzas`: 12 de 12.
- El agente de H-01 corrió en su rama las 29 suites `erp-*.e2e.mjs` (160 de 160), `configuracion-browser` (18),
  `instalacion` y los recorridos de módulo, todo correcto.
- En la primera de 15 corridas de `npm test` de esa rama falló una prueba que no se pudo identificar. No volvió a fallar.

**Lo que queda de la etapa 0:**
- H-62: datos de ejemplo con segmento con descuento, lista propia y redondeo (Sustituido por C1 (David, 2026-11-09): las semillas ya no traen segmentos con descuento);
- H-63 y H-64;
- de REQ-23, los casos límite de D27, D28, DEC-5/nómina, D3, D2 (b), D6 (c) y D17;
- concurrencias con una sola sesión fuera de la lista: `material-correcciones.test.js:381/386/627`,
  `nucleo-alta.test.js:317` y `nucleo-resoluciones.test.js:430/827`;
- FUN-23 y PRU-13.

**Siguiente:**
- la etapa 1, rendimiento con historia, empezando por un job de volumen (H-21);
- la etapa 2: H-04 ya tiene su decisión (AUD-01).

### 13.3 Etapas 1, 2 y 4 (2026-10-06)

Construidas en paralelo, cada una en su rama, por tres sesiones con archivos separados. Se fusionaron en `dev` y se
verificaron juntas. Migraciones nuevas: 054 a 059.

**Etapa 1 · lecturas con historia** (054 y 059).
- **Qué se hizo:**
  - **Funciones de costo y de demanda (H-10):** las funciones de costo (`inventory_movement_costs`, `inventory_lot_costs`,
    `inventory_material_charges`, `inventory_custody_value`, `inventory_material_line`) y las de demanda vigente de la 055
    son ahora SQL de una sola consulta y sin `SET`. El planificador las expande en la consulta que las une, sin tocar sus
    llamadas.
  - **Índices:** cuatro nuevos.
  - **Inteligencia:**
    - H-09: «Salud del dato» ya no hace recorridos cuadráticos, y Metas y la portada no corren la conciliación completa;
    - H-11: Inteligencia ya no anida conexiones del pool.
  - **Ventanas y páginas (H-12):** historial, feed, eventos, trazabilidad y CSV del tablero, que acepta `dia_desde` y
    `dia_hasta`, opcionales.
  - **Conexiones (PRU-11):** las de la aplicación van sin compilación JIT (`config.js`).
  - **Prueba de volumen (H-21):** `npm run erp:volumen` y el job manual `volumen` del CI (`workflow_dispatch`, sin cron).
    Genera unas 2 000 órdenes con los comandos reales y exige un tiempo máximo a las lecturas principales.
- **Tiempos con unas 5 400 órdenes en 3 años** (antes → después):

  | Lectura | Antes | Después |
  |---|---|---|
  | Surtido y consumo | 503 | 38 ms |
  | Historial de 365 días | 503 | 238 ms |
  | Metas | 503 | 390 ms |
  | Salud del dato | 503 | 2 187 ms |
  | Diferencias de consumo | 19,5 s | 3,2 s |
  | Ronda del tablero con 20 usuarios | 11,6 s y 78 de 112 lecturas con 503 | 1,9 s, ninguna con 503 |
  | 16 lecturas simultáneas de Inteligencia | 6 con 503 | 0,4 s, todas con 200 |

- **Queda:**
  - «Salud del dato» pasa de los 2 s de la meta: el cálculo D20 es por trabajo;
  - «Diferencias de consumo» sigue creciendo con la historia (`diferencias.js`, que también lee la demanda por su cuenta);
  - el resumen del feed cuenta toda la historia porque la web lo presenta así.

**Etapa 2 · demanda y cuarentena** (055 y 056).
- **H-04, AUD-01:**
  - la cantidad del trabajo, en la captura y la corrección, es mayor que cero, con hasta dos decimales y hasta 8 enteros:
    422 `CANTIDAD_INVALIDA`. La web valida igual;
  - la demanda congelada se redondea a 4 decimales.
- **H-13:**
  - la 055 da una sola definición de la demanda vigente (`inventory_work_demand`) y la vista `inventory_pending_demand`;
  - el estado de materiales «Demanda en proceso» lo ven el tablero, Producción y Calidad, que exige justificación;
  - el consumidor ya no reserva para trabajos entregados, cancelados o retirados;
  - el detalle de la orden y el consumo por UP leen la demanda vigente.
- **H-14:**
  - los errores pasajeros no cuentan para la cuarentena, y `statement_timeout` sí;
  - cuando un evento entra en cuarentena, se avisa;
  - un evento sin resolución de demanda se reintenta con motivo (056; contrato de cuarentena §10).
- **TRX-05 y TRX-09:**
  - la cancelación con cargo toma la cuenta antes que las claves de inventario;
  - completar un retrabajo bloquea primero la unidad.
- **Quedan:** TRX-05 (b) y (c), TRX-12 y DAT-10.

**Etapa 4 · identidad y operación** (057 y 058), con H-07 y H-25 de la etapa 3.
- **H-03, AUD-18 · alta por invitación:**
  - Administración invita desde Configuración › Usuarios y recibe un enlace de un solo uso (`/auth/invitacion#código`), que
    se muestra una vez y vence en 72 h;
  - la persona entra con su cuenta del proveedor, y la 057 la vincula una sola vez, con sus roles y en la bitácora;
  - no se guarda el código, solo su huella.
- **H-54:** `vincular-identidad` reemplaza la cuenta anterior, cierra sus sesiones y deja rastro.
- **SEG-07:**
  - el segundo factor se exigía a Administración y a quien ve dinero o costos; se retiró el 2026-10-21: nadie entra con
    segundo factor (David, punto 1 de `docs/tareas/CAPTURA-DECISIONES-CIERRE.md`);
  - el realm de desarrollo trae el bloqueo por intentos, que se aplica al recrearlo.
- **H-07:** la bitácora de auditoría oculta los importes a quien no los ve en su módulo.
- **H-25:** la política de nómina exige a Finanzas «Pagos y costos».
- **H-17:** el proveedor OIDC se descubre de forma diferida y con reintento.
- **H-18 y OPE-08:** una línea JSON por petición y por rechazo, con un `request_id` único.
- **OPE-09:** el endpoint `GET /api/v1/salud`.
- **H-28 y OPE-11:**
  - el respaldo va con su `.sha256`;
  - la restauración verifica el archivo, restaura en una base temporal y conserva los permisos.
- **H-29:** la API no arranca sin las migraciones de su código (058, `schema_migrations_applied`).
- **H-30:** el migrador envía el verificador SCRAM, no la contraseña.
- **H-32:** la subida autentica antes de leer el cuerpo.
- **H-33:** cabeceras de seguridad.
- **SEG-09:** salir revoca la sesión local.
- **Quedan:**
  - el bloqueo por intentos no está aplicado en el Keycloak compartido de desarrollo;
  - no hay prueba de navegador con OTP real;
  - los límites del proxy solo están documentados (`ERP-PRODUCCION.md`).

**Verificación sobre `dev`, con las tres etapas:**
- lint;
- `npm test`, 76/76, y build;
- clúster desechable: privilegios 37/37, instalación 4/4 y migrador 30/30.
- suite de API con el arnés: 574 de 574;
- navegador: las 33 suites `erp-*.e2e.mjs`, cada una con su base, dieron 167 aprobadas y 1 fallida (`erp-cabeceras`, por tiempo
  agotado mientras corría la suite de API; repetida sola, 2 de 2);
- `configuracion-browser`, correcto, e `instalacion` con `--instalar`, 1 de 1.

La base de trabajo de David se migró de la 053 a la 059 (con su OK) y su API se reinició con el código nuevo.

### 13.4 Etapa 3 y su revisión (2026-10-06 y 2026-10-07)

Construida en tres ramas con archivos separados y fusionada en `dev` en orden A, B, C. Migraciones 061 y 062. La 060 no
existe ni existirá (R30, abajo).

**3 A · precio y dinero** (sin migración).
- **H-05:** la lista propia del cliente gana al segmento, y en esa línea no se aplica el descuento del segmento (R-98 y
  DEC-CAP-51 b). **Sustituida por C1 (David, 2026-11-09):** sin segmentos; la lista propia gana a la predeterminada.
- **H-71 y H-73:** cada línea se redondea al centavo y el total es la suma de las líneas, sin redondearlo otra vez (DP1); el
  ingreso por UP suma el cargo.
- **H-15:** los ingresos de Inteligencia restan las notas de crédito, con el criterio del KPI «ingreso cargado».
- **H-22:** el límite de crédito admite hasta dos decimales (MONEY2) y rechaza un tercero sin redondearlo.
- **H-72:** Economía de flujo ya no resta medio día de demora a las UP en riesgo, y Cuellos de botella ya no menciona ese
  factor (DEF-05).
- **H-62:** la semilla trae el segmento Convenio (7.25 %) y dos clínicas nuevas, una con lista propia (CLN-007 y CLN-008). **Sustituida por C1 (David, 2026-11-09):** el segmento Convenio ya no existe en las semillas.

**3 B · aprobación, CSV y costos de compra** (061).
- **H-06:** el CSV de órdenes lleva la columna Paciente solo con `ordenes.exportar_pacientes`; de fábrica la tiene solo
  Administración.
- **H-24 y DAT-03:** el importe manual solo cuando falta un precio, con motivo y con dos decimales.
- **H-26:** sin `comercial.precios` ni `clientes.estados`, aprobar responde 409 `CONFIGURACION_PENDIENTE`.
- **H-74 (AUD-03):** Almacén no ve costos de compra. El precio de una OC lo captura quien tiene `inventario.costos`, y sin
  precios la OC no se aprueba ni se envía.
- **H-75:** el nombre visible propio no puede ser el de otro usuario activo.
- **H-23:** fuera de desarrollo, la captura y la corrección rechazan el catálogo dental de prueba.

**3 C · destajo y nómina** (062; H-08, H-27, H-41 y H-89).
- **H-08:** un trabajo parcial se paga por las unidades hechas que se capturan; sin unidades no se paga.
- **AUD-08:**
  - la corrección de un periodo aprobado es un ajuste en el periodo en curso;
  - un periodo abierto sin pagos se cancela, y un pago se reversa, con motivo;
  - una regla en la base impide liquidar dos veces la misma participación.
- **AUD-09:** cuatro ojos en nómina. Nadie se ajusta a sí mismo, quien aprueba un periodo con ajustes no los registró,
  quien paga no aprobó y el reverso lo autoriza otra persona. Vienen encendidas y, si se apagan, queda rastro.
- **AUD-16:** el importe a pagar va en centavos.

**Verificación sobre `dev` 81830f5:**
- API 598/598; clúster desechable 37/37, 4/4 y 30/30; lint; `npm test` 79/79; build.
- Navegador: 36 suites. Tres fallaron por las propias pruebas, no por el producto:
  - la de cuarentena mandaba siempre importe manual;
  - la de cabeceras no esperaba a que se cerrara un diálogo;
  - dos migradores chocaban en el mismo clúster. El migrador ahora reintenta, con su prueba.
  Corregidas: 18/18, 2/2 y 1/1.
- La base de trabajo de David se migró a la 062, con su OK.

**Revisión adversarial de la etapa 3** (2026-10-06). Un flujo de agentes revisó la etapa y confirmó 31 hallazgos, de R1 a
R31. Están, con su evidencia, en `../lab-inovatech-archivo/_analisis/auditoria-senior-20261006/revision-etapa3/`.
- **Corregidos el 2026-10-07**, en cuatro ramas:
  - **nómina (063):**
    - R19: una corrección de ubicación de dos nodos o más volvía a pagar destajo en los nodos intermedios;
    - R20: corregir un parcial a «completa» sin capturar unidades lo pagaba como parcial;
    - R21 y R28: el rastro de una regla apagada cita la versión que la apagó, con quién, cuándo y por qué;
    - R31: los estados nuevos de nómina tienen guarda en el alta.
  - **compras:**
    - R14: el aviso «Orden de compra con precios por capturar» llega a quien tiene el permiso de costos, y «por aprobar»
      sale solo con todos los precios;
    - R16 y R25: cambiar el proveedor de una OC deja pendientes sus precios;
    - R17: la huella de la aprobación ya no va a la bitácora.
  - **precio y textos:**
    - R2: la concentración top 5 solo cuenta clientes con neto positivo;
    - R3: el origen del precio que informa la cotización es el correcto;
    - R11: los textos «de ejemplo» salen solo en desarrollo.
  - **CI e identidad (064):**
    - R9 y R27: la prueba de H-26 corre en el CI sobre una instalación real; H-23 se prueba fuera de desarrollo; la máscara
      de la bitácora de compras se prueba por la API;
    - R10 y R29: el nombre visible se compara normalizado. Cuenta igual con espacios Unicode, formas descompuestas,
      caracteres invisibles o letras cirílicas o griegas que se dibujan como latinas, sin distinguir mayúsculas. Pide base
      UTF8 y PostgreSQL 17 o posterior (`ERP-PRODUCCION.md` §1);
    - R30: el CI rechaza una migración nueva que ordene antes de la última integrada.
- **Decididos por David:** R1, R4, R5, R6, R7, R13, R14 (en la parte de roles), R15, R22, R23 y R26. Los decidió el mismo
  día: AUD-21 a AUD-28 (`ERP-DECISIONES-PENDIENTES.md` §4.13). Se construyeron el 2026-10-07 (§13.5).
- **Interpretaciones que David confirmó el 2026-10-07 (AUD-42 y AUD-43):**
  - **R19:**
    - una visita de corrección no paga si el nodo ya tuvo una salida antes;
    - un nodo que un adelanto saltó y que se alcanza después de la corrección sí se paga;
    - una repetición después de un regreso que no es corrección se paga (DEC-3);
    - el nodo de origen de un adelanto, repetido por una corrección, nunca paga.
  - **R16:** en el mismo cambio de proveedor, el precio que manda quien tiene el permiso de costos se acepta.
- **Quedan abiertos:**
  - **R8:** Finanzas › Cuentas por cobrar muestra el nombre del paciente a quien solo tiene `finanzas.leer`, y el listado de
    órdenes por API trae hasta 3 000 órdenes con paciente a cualquier lector de órdenes;
  - **R12:** fuera de la aprobación quedan valores implícitos (`produccion.tablero`, `calidad.no_conformidades`);
  - **R18:** Finanzas › Compras y CxP muestra precios de compra sin el permiso de costos. David lo decidió el 2026-10-07
    (AUD-40): los ve quien tiene el permiso de cuentas por pagar, en CxP y en la bitácora. Construida el 2026-10-07
    (§13.6.2);
  - **R24:** «nadie se ajusta a sí mismo» depende de que la ficha esté vinculada a la cuenta, y quien gestiona Personal
    puede desvincular la suya;
  - los hallazgos menores del informe de la revisión.

**Verificación sobre `dev` 74358eb**, con las cuatro ramas de corrección:
- lint; `npm test` 99/99; build;
- instalación real con `--instalar`, 1/1;
- clúster desechable 37/37, 4/4 y 30/30;
- API 614 de 615. La que falló era la prueba nueva de R2: con la suite completa, un cliente pequeño redondea su
  participación a 0.0 %, y la prueba exigía «mayor que cero». Ahora exige que no sea negativa (cc974d0).

Las pruebas de costos de compra pasaron a `compras-costos.test.js`, separadas de la aprobación de órdenes, para que las
ramas de AUD-21 a AUD-28 no compartan archivo (1f64cde).

### 13.5 AUD-21 a AUD-28 (2026-10-07)

David decidió AUD-21 a AUD-28 el 2026-10-06, sobre R1, R4 a R7, R13, R14 (en la parte de roles), R15, R22, R23 y R26 de la
revisión de la etapa 3 (`ERP-DECISIONES-PENDIENTES.md` §4.13). Se construyeron el 2026-10-07 en cuatro ramas con archivos
separados. Cada rama tuvo su revisión adversarial, que corrigió lo que encontró, y las cuatro están fusionadas en `dev`.
Migración nueva: 065.

Lo que las ramas dejaron como pregunta lo decidió David el mismo día (AUD-29 a AUD-44). AUD-29 a AUD-40 se construyeron
el 2026-10-07 en una tanda propia (§13.6); AUD-41 a AUD-43 solo cambian documentos, y AUD-44 va en la etapa 6. Esta
sección no lo repite.

#### 13.5.1 Compras y carga inicial (AUD-21 y AUD-22)

Rama `aud/compras`, sin migración. Fusionada en 7a75d9f; su segunda revisión, en 6cc73e2; los ajustes fuera de
Inventarios, en 663d59a.

- **Quien aprueba compras ve lo que aprueba (AUD-21):**
  - con `inventario.aprobar_compras` (de fábrica, Administración) se ven precios, importes, totales y el orden por precio
    de solicitudes y OC en cualquier estado: en las listas, en el detalle y en los diálogos «Aprobar», que muestran la
    cotización elegida y el «Total de la OC»;
  - la excepción no abre la valuación, los costos de lotes, recepciones o kardex, la referencia de los artículos, la carga
    inicial ni la bitácora. Registrar cotizaciones y capturar precios siguen con `inventario.costos` (403, sin reservar la
    operación);
  - elegir la cotización exige `inventario.costos` o `inventario.aprobar_compras`. Almacén recibe 403 y no queda operación
    registrada.
- **«Pagos y costos» entra a Compras (AUD-21):**
  - el módulo Inventarios se abre con `inventario.leer` o `inventario.costos`. Sin `inventario.leer`, Compras es la única
    pestaña («Solo Compras: cotizaciones y precios»), no se pide el resumen y el panel lateral lo explica, con «Abrir
    Compras»;
  - `GET /api/v1/inventario/compras/catalogos` da proveedores, almacenes y artículos a quien entra a Compras (comprar,
    costos o aprobar compras). `/inventario/catalogos` sigue con `inventario.leer`, porque también trae personal,
    estaciones y productos;
  - Finanzas › Inventario · valuación ya no ofrece «Ver en Inventarios» sin `inventario.leer`: llevaba a una pestaña que
    ese perfil no ve;
  - la semilla registra las cotizaciones de ejemplo con Recepción, que trae «Pagos y costos».
- **Carga inicial sin costos de Almacén (AUD-22):**
  - sin `inventario.costos`, un archivo con alguna celda de `costo_unitario` recibe 403 `NO_AUTORIZADO` en la validación y
    en la carga, antes de reservar la operación. Una columna vacía o ausente se acepta, y la plantilla de Almacén no la
    trae;
  - cada línea dice de dónde sale su costo: «capturado» (con el permiso), «referencia» (el costo de referencia del
    artículo, leído al registrar y guardado en la línea, así que queda congelado) o «desconocido» (sin referencia o con
    referencia cero: el lote queda sin costo);
  - la vista previa muestra montos solo con el permiso. A Almacén le dice «De referencia» o «Desconocido», con el mismo
    aviso para una referencia en cero que para la falta de referencia;
  - la bitácora `carga_inicial` guarda `procedencia` (cuántas líneas de cada origen) y `procedencia_lineas`, sin montos.
- **Contrato:** `apps/api/src/contracts/inventory-compras.contract.md`: la matriz de permisos de Compras, las reglas de la
  carga inicial y qué lecturas responden a «Pagos y costos».
- **Pruebas:** `compras-costos.test.js` (11), `compras-aprobacion.test.js` (10) y `carga-inicial.test.js` (6); navegador
  `tests/erp-compras-costos.e2e.mjs` (3, nueva) y `tests/erp-compras.e2e.mjs` (3). En 663d59a se ajustaron
  `correccion-capturas.test.js`, `correccion-oc-consumos.test.js` y `tests/erp-arranque.e2e.mjs`, que cargaban costos
  como Almacén.
- **Corregido por la revisión:**
  - 2eb575c: el aviso de una línea sin costo ya no le revela a Almacén que la referencia es cero, y un costo de más de 10
    enteros es un error de su línea (422), no un 503;
  - e7f3c8b: pruebas de que quien aprueba ve precios pero no registra cotizaciones ni manda precios; el contrato enumera
    qué lecturas responden a «Pagos y costos»;
  - fa4aa41: las suites de compras esperan el resumen antes de pulsar una pestaña; en Firefox el clic se perdía.
- **Verificación de la rama:** lint y build correctos; `npm test` 99/99; instalación real 1/1; API 621 de 623, y las 2 que
  fallaban se ajustaron en 663d59a; `erp-compras` y `erp-compras-costos`, 6/6 en Chromium y 6/6 en Firefox, en dos
  corridas.
- **Queda abierto:** otras suites de navegador pulsan una pestaña de Inventarios recién abierto el módulo y en Firefox
  pueden perder el clic, por ejemplo `erp-correcciones-d15`, `erp-conteo-ciego`, `erp-inventario-consultas`,
  `erp-diferencias`, `erp-cierre`, `erp-bloque-a` y `erp-arranque`. El CI usa Chromium. El arreglo es el de fa4aa41:
  esperar `[data-testid^="inv-estado-"]` antes de pulsar.

#### 13.5.2 Nómina (AUD-23, migración 065)

Rama `aud/nomina`, con la migración 065. Fusionada en 8ff1f02; su segunda revisión, en f25ec90; el ajuste de las pruebas
de Configuración, en 1599bff.

- **Permiso «Política de nómina» (`nomina.politica`):**
  - apagar una de las cinco reglas de cuatro ojos lo exige: sin él, 403 `APAGAR_REGLA_NO_AUTORIZADO` y no se guarda nada.
    Encender una regla o editar otro campo, no;
  - se compara con la versión vigente, y una regla que falta en la versión guardada (una política anterior a la 065)
    cuenta como encendida;
  - la lectura del ámbito trae `apagar_exige`. En Configuración, sin el permiso, una regla encendida queda fija, con
    candado y la explicación;
  - la 065 no se lo da a ningún rol. En una instalación nueva lo trae Administración, que no ajusta, ni aprueba ni paga;
    en una existente nadie lo tiene hasta que Administración lo asigne a otra persona (`ERP-PRODUCCION.md` §4.11).
- **Cancelación con ajustes de otra persona** (regla nueva `separar_cancelacion_con_ajustes`, encendida de fábrica):
  - si el periodo tiene ajustes que registró otra persona, o ajustes en la ficha de quien cancela,
    `POST /api/v1/nomina/periodos/:id/cancelacion` deja una solicitud (`payroll_cancellation_requests`) y responde
    `cancelacion: "solicitada"`;
  - la autoriza otra persona con `nomina.aprobar` (`…/cancelacion/autorizacion`; la misma persona recibe 409
    `SEGREGACION_FUNCIONES`), y solo quien la pidió la retira (`…/cancelacion/retiro`; otra persona recibe 409
    `RETIRO_NO_PERMITIDO`);
  - mientras está pendiente, el periodo queda en pausa: no se calcula, no se ajusta, no se envía a revisión ni se pide otra
    cancelación (409 `CANCELACION_PENDIENTE`). La base repite la pausa;
  - sin esos ajustes, la cancelación es directa, como antes. Con la regla apagada también, y la auditoría deja la
    excepción.
- **Aviso dirigido:** al cancelarse, cada persona que registró ajustes descartados recibe `nomina.ajustes_descartados`,
  solo para ella y sin montos, salvo quien cancela. La 065 agrega `notifications.audience_user_id`: un aviso va a un
  permiso o a una persona, nunca a los dos. En el panel, los avisos de nómina dicen «Nómina» (antes, «Sistema») y uno
  dirigido lleva «Para ti».
- **En pantalla:** Nómina productiva ofrece «Solicitar cancelación», muestra la franja de la solicitud pendiente y da
  «Autorizar cancelación» a otra persona y «Retirar solicitud» a quien la pidió. Configuración tiene el interruptor nuevo.
- **Pruebas:** `nomina-cuatro-ojos.test.js` (8), una prueba nueva en `tests/configuracion-formularios.test.mjs` y
  `tests/erp-nomina-cuatro-ojos.e2e.mjs` (3, nueva). En 1599bff, `configuracion.test.js` y el recorrido f3 de
  Configuración pasan a editar «Quien calcula no aprueba», que no es de cuatro ojos.
- **Corregido por la revisión:**
  - 1b02fcc: prueba de una política guardada antes de la 065; el corte de un empleado decide quién autoriza con la regla
    vigente, como la lectura del periodo; el aviso de un solo ajuste va en singular;
  - e4eec50: con la regla apagada, la franja y el diálogo ya no le dicen a quien pidió la cancelación que la autoriza otra
    persona;
  - 7833144: el diálogo nombra el ajuste en la ficha propia, y en pausa el aviso de cálculo desactualizado ya no pide
    recalcular.
- **Verificación de la rama:** API 623/623 con 1599bff; instalación real 1/1; clúster desechable 37/37, 4/4 y 30/30;
  Configuración 18/18; `erp-nomina-cuatro-ojos` 3/3 y `erp-nomina-correcciones` 3/3, en Chromium y en Firefox;
  `erp-finanzas` 9/9 y `erp-pagos-costos-dec5` 1/1.
- **Queda abierto:** lo que dejó la rama lo decidió David en AUD-29 a AUD-32, construidas el 2026-10-07 (§13.6.1).

#### 13.5.3 Precio, importe manual e impresión (AUD-24, AUD-26, AUD-27 y AUD-28)

Rama `aud/precio`, sin migración. Fusionada en 704fcf5; el acuse sin importe y los textos del redondeo, en d372749.

- **Redondeo con descuento de segmento (AUD-26):** (Sustituido por C1 (David, 2026-11-09): el segmento ya no descuenta; queda el redondeo al centavo por línea)
  - `cotizar` (`dominio/ordenes.js`) redondea al centavo, mitad hacia arriba, el precio unitario con el descuento del
    segmento y lo multiplica por la cantidad. Con una cantidad con decimales (AUD-01), la línea también se redondea al
    centavo. El total es la suma de las líneas;
  - una lista de 350 al 7.25 % por 3 da 324.63 × 3 = 973.89 (antes, 973.88);
  - la cotización expone `discounted_unit_price`; `unit_price` sigue siendo el de la lista;
  - solo `cotizar` calcula el precio: la semilla lo usa y la corrección no recalcula. El oráculo no cambió y coincide
    (70/70 · 44/44 · 10/10);
  - Configuración y la semilla explican el redondeo con AUD-26 (d372749).
- **Importe manual en cero (AUD-27):**
  - si falta un precio, 0 o 0.00 con motivo aprueba la orden sin cargo: importe 0.00, fuente manual, motivo en la revisión
    y en la bitácora;
  - con todos los precios, cualquier importe manual responde 409 `IMPORTE_MANUAL_NO_PERMITIDO`;
  - negativos (también -0) y más de dos decimales: 422. Signo +, exponente, ceros a la izquierda o más de 12 enteros: 400;
  - la revisión avisa «Con importe 0 la orden se aprueba sin cargo.».
- **Importe manual en producción (AUD-28):**
  - sin rama por entorno: solo si falta un precio (409), con motivo (400), con permiso de economía (403) y en la bitácora,
    que guarda `amount`, `manual_reason` y `sin_precio`;
  - la cotización lista cada concepto sin precio (trabajo, variante y si se agregó al corregir), también a quien no ve
    importes, y la revisión lo muestra junto al importe manual: «Sin precio: variante (trabajo N)»;
  - ni el aviso ni el acuse de la aprobación traen el importe a quien no ve la economía de las órdenes (SPEC §3.3.1,
    H-07): Coordinación recibe el folio del cargo con `amount: null`.
- **Impresión del listado (AUD-24):** `htmlListado` (`apps/web/src/components/ordenes/impresion.js`) lleva la columna
  Paciente solo con `ordenes.exportar_pacientes`. Sin el permiso, la opción dice «Imprimir / PDF (filtro actual, sin
  paciente)» y el aviso «Listado sin la columna Paciente» lo explica, como en el CSV. La hoja de la orden no cambia.
- **Pruebas:** `precio-orden.test.js` y `precio-origen.test.js` (AUD-26, contra `precioPorRegla` del oráculo),
  `aprobacion-costos.test.js` (AUD-27), `precio-importe-manual.test.js` (nueva: AUD-28 con una segunda instancia de la
  API en producción), `flujo.test.js` (acuse sin importe), `tests/impresion-listado.test.mjs` (4, nueva, sin base) y
  `tests/erp-precio-aprobacion.e2e.mjs` (3, nueva).
- **Corregido por la revisión:**
  - 89eb547: el aviso «OT-… aprobada» ya no muestra el importe del cargo a quien no ve la economía de las órdenes; con
    todos los precios, un importe manual de 0 también se rechaza (409);
  - d372749: el acuse de la aprobación trae `amount: null` sin la economía.
- **Verificación de la rama** (89eb547): lint sin avisos; build; `npm test` 103/103; API 619/619; instalación real 1/1;
  en Chromium, `erp-precio-aprobacion` 3/3, `erp-bloques` 11/11, `erp-browser` 13/13, `erp-bloque-a` 3/3, `erp-cierre`
  10/10, `erp-rutas-alternas` 1/1, `erp-cuarentena` 18/18 y `erp-cabeceras` 2/2; en Firefox, `erp-precio-aprobacion`
  3/3 y `erp-bloques` 11/11.
- **Queda abierto:**
  - el paso de redondeo propio de cada segmento (centavo, peso o decena; R-96) es de la SPEC y llega con la captura nueva (Sustituido por C1 (David, 2026-11-09): R-96 se retiró; no habrá paso por segmento);
    hoy el tablero redondea al centavo;
  - si el navegador bloquea la ventana de impresión, no se imprime nada y aun así sale el aviso «Listado sin la columna
    Paciente». La hoja de una orden tampoco avisa del bloqueo;
  - `precio-orden.test.js` importa el oráculo (`tests/oraculo/calc-spec.mjs`), que al cargarse lee `process.argv[2]` y
    `[3]`. Funciona con `node --test`, que corre cada archivo en su propio proceso, como el CI; con
    `--test-isolation=none` o con argumentos de más, la importación fallaría a la vista.

#### 13.5.4 Ingreso neto (AUD-25)

Rama `aud/ingreso`, sin migración. Fusionada en 12fd4df. En bf8407e la suite de navegador pasó a
`tests/erp-ingreso-neto.e2e.mjs`, para que la recojan el CI y el bucle local, y el panel de Dentistas explica la
facturación del año con las canceladas aparte.

- **Un solo cálculo:** `apps/api/src/dominio/ingreso-neto.js` (`movimientosIngreso`, `netoPorCliente`,
  `ordenesCanceladas` y `resumenCanceladas`). Cada cargo cuenta en su fecha de emisión y cada nota de crédito en la fecha
  del laboratorio en que se registró. La orden cancelada no cuenta en ningún periodo, ni su cargo ni sus notas. *(AUD-37
  lo precisó el 2026-10-07: solo la cancelada antes de producción; la cancelada en producción cuenta como venta, §13.6.3.)*
- **Inteligencia:** KPI «ingreso cargado» y su comparador, ingreso por sede y por línea, concentración top 5, top de
  clientes, DSO, cargado mensual, histórico de inactivos y sus hechos. En el comparador, cargos y notas cuentan por día
  completo del laboratorio.
- **Finanzas › Rentabilidad:**
  - cada orden va en el periodo de su cargo, con las notas de ese periodo;
  - las notas posteriores sobre órdenes de periodos anteriores y las notas de cargo son ajustes del periodo en que se
    registran; órdenes + ajustes = ingreso neto, el de Inteligencia y Dentistas;
  - el desglose de una orden acepta el periodo (`desde`, `hasta`), informa `notas_fuera_del_periodo` y responde 409
    `ORDEN_CANCELADA` en una cancelada;
  - con una búsqueda, la respuesta trae `busqueda` y la pantalla dice «Ingreso neto de lo buscado».
- **Dentistas:** facturado del año e histórico, «cargos del mes» (ficha, estado de cuenta y vista previa del portal), por
  cliente y por doctor, y Estadísticas.
- **«Canceladas»:** órdenes canceladas con cargo, en el periodo de su cancelación, con cuántas son y el importe de su
  cargo. Salen en `canceladas` de `/inteligencia/rentabilidad` y de `/finanzas/rentabilidad/ordenes`, en
  `economia.canceladas` de `/dentistas/estadisticas` y en `canceladas_anio` del resumen, la ficha de la clínica y los
  estados de cuenta de Dentistas.
- **No cambian:** saldos por cobrar, antigüedad de saldos y estados de cuenta, que siguen con todos los cargos y notas.
  Tampoco Finanzas › Resumen, «Tendencia mensual», que es la evolución de la cuenta por cobrar.
- **Pruebas:** `ingreso-neto-periodos.test.js` (6, nueva): aprobar en un periodo y cancelar en el siguiente; nota en un
  periodo posterior, con los tres módulos iguales contra un oráculo SQL; fecha de la nota en la zona del laboratorio;
  cancelada en producción; por doctor; sin economía. `inteligencia-ingreso-neto.test.js` e
  `inteligencia-concentracion.test.js` se actualizaron. Navegador: `tests/erp-ingreso-neto.e2e.mjs` (nueva;
  `INGRESO_CAPTURAS=<carpeta>` guarda capturas).
- **Corregido por la revisión:**
  - 9ef1666: la prueba fija la fecha de la nota en la zona del laboratorio (23:30 y 00:10) y las series por mes; los
    textos que lee el personal ya no citan «R-194»;
  - b6fa703: con una búsqueda, Rentabilidad ya no llama a su total «el mismo de Inteligencia y Dentistas»;
  - 86f672d: las pruebas toman el importe del cargo de la base, no del acuse de Coordinación, que desde d372749 no lo
    trae.
- **Verificación de la rama:** API 621/621 en la rama y 641/641 fusionada con `dev` d372749; la suite del ingreso neto en
  Chromium y en Firefox; `erp-finanzas` 9/9; `dentistas-recorrido` A–F.
- **Queda abierto:**
  - descancelar (R-197) no está construido. Al construirlo hay que decidir cómo vuelve el ingreso de la orden: si regresa
    a los periodos de su cargo, reexpresa periodos ya informados;
  - la prueba de volumen no se ha corrido con el cálculo único. Varias lecturas recorren todos los cargos y notas, sin
    índice por `issued_on`: `/dentistas/doctores`, `/dentistas/estadisticas`, `/dentistas/estado-cuenta`,
    `/inteligencia/rentabilidad`, `/inteligencia/clientes`, `/inteligencia/finanzas` y `/finanzas/rentabilidad/ordenes`.
    Conviene correrla antes de pasar a `main`.

#### 13.5.5 Preguntas para David

**Decididas por David el 2026-10-07** (`ERP-DECISIONES-PENDIENTES.md` §4.13). Las que piden código se construyeron el
mismo día (§13.7); AUD-49 y AUD-60 no cambian nada:
- lecturas de valuación: AUD-49;
- aviso de solicitud por cotizar: AUD-50;
- página de inicio de «Pagos y costos»: AUD-53;
- enlaces a pestañas ocultas: AUD-54;
- «Aprobar orden» sin economía: AUD-55;
- «Cargos del mes» del portal: AUD-56;
- cancelada antes de producción con pago aplicado: AUD-59;
- interpretaciones: AUD-60.

«Inventarios con comprar o aprobar compras, sin leer» se queda como está, porque ningún rol de fábrica está en ese caso.
Superada por AUD-76 (2026-10-08): con cualquiera de los permisos de la pestaña Compras se ve Inventarios con solo esa
pestaña (§13.9).

Preguntas nuevas, todavía sin decisión:

- **Compras y valuación:**
  - **Lecturas de valuación.** `/inventario/valor`, `/inventario/valor.csv` y `/inventario/costos/procedencia` exigen solo
    `inventario.costos`, desde DEC-5. Por eso responden a «Pagos y costos» aunque no lea el inventario: el valor y la
    existencia por artículo y, en la procedencia, los movimientos sin costo con artículo, lote y cantidad. En la web ese
    perfil solo ve Compras y, en Finanzas, la valuación. ¿Se cierran a quien no tiene `inventario.leer`, o se quedan como
    las dejó DEC-5?
  - **Aviso de una solicitud por cotizar.** Almacén pide y «Pagos y costos» cotiza y elige, pero crear una solicitud de
    compra no avisa a nadie: ese perfil tiene que revisar Compras por su cuenta. ¿Se le avisa?
  - **Página de inicio de «Pagos y costos».** Quien solo tiene ese rol entra ahora por Inventarios › Compras y ya no por
    Finanzas › Nómina, porque Inventarios va antes en la barra. Reordenar la barra cambia el orden para todos. ¿Se queda
    así?
  - **Enlaces hacia pestañas que «Pagos y costos» no ve.** Algunos botones de otros módulos llevan a pestañas de
    Inventarios que ese perfil no tiene; por ejemplo, desde los materiales del detalle de una orden se pide «Consumo por
    UP». El usuario cae en Compras sin explicación; no se expone ningún dato. ¿Se ocultan esos botones sin
    `inventario.leer`, o Inventarios avisa que la pestaña no está disponible?
  - **Inventarios con comprar o aprobar compras, sin leer.** El módulo se abre con `inventario.leer` o
    `inventario.costos`; quien tuviera solo `inventario.comprar` o `inventario.aprobar_compras` no lo vería. Ningún rol
    de fábrica está en ese caso. ¿Se abre también con esos permisos?
- **Órdenes:** quien no ve la economía de las órdenes (Coordinación) tiene «Aprobar orden» habilitado aunque falte un
  precio. El diálogo le avisa que será rechazada, y el rechazo `PRECIOS_PENDIENTES` le sugiere «indica un importe manual
  con motivo», que AUD-28 reserva a quien tiene la economía. Ya pasaba antes. ¿Se deshabilita el botón, o el texto cambia
  según el permiso?
- **Ingreso y cartera:**
  - **«Cargos del mes» en la vista previa del portal.** En «Estado de cuenta (resumen)», «Cargos del mes» es ahora el
    ingreso neto del mes: sin canceladas, con las notas en su mes, y puede salir negativo. ¿La clínica debe ver eso, o su
    cuenta: los cargos del mes con sus notas? *(Decidida en AUD-56 y construida el 2026-10-07, §13.7.2: la clínica ve su
    cuenta.)*
  - **Cancelada antes de producción con un pago aplicado por una persona.** D28 deja su cargo sin cambio hasta que
    Finanzas decide (el anticipo que aplicó el sistema vuelve a ser saldo a favor con AUD-07, construida el 2026-10-08,
    §13.12.2). Hoy la orden sale del ingreso (AUD-25), pero su cargo sigue en la cuenta por cobrar, en la antigüedad de
    saldos y en el numerador del DSO. AUD-37 habla de la cancelada antes de producción «cuyo cargo queda en cero», que no es este caso. ¿Esta orden
    queda fuera del ingreso? ¿La antigüedad de saldos la excluye? *(Decidida en AUD-59 y construida el 2026-10-07,
    §13.7.2: sigue fuera de ventas, va aparte en la antigüedad y no entra al DSO.)*
- **Interpretaciones por confirmar:**
  - las lecturas de Compras no se abrieron a `inventario.leer`: abrirlas daría Compras a Técnico, Calidad, Coordinación,
    Finanzas y Dirección;
  - en la carga inicial, una línea sin costo toma la referencia también cuando la carga quien tiene el permiso de costos;
  - en el comparador de Inteligencia, las notas cuentan por día completo del laboratorio, como los cargos; antes contaban
    por instante, hasta la misma hora del último día;
  - «canceladas» va en el periodo de la fecha de cancelación y solo cuenta órdenes con cargo;
  - en Dentistas › Estadísticas, el promedio por orden es el neto de las órdenes del periodo entre los cargos de orden
    emitidos en el periodo.

#### 13.5.6 Verificación conjunta

Sobre `dev` bf8407e, con las cuatro ramas fusionadas y los ajustes de pruebas y pantalla que pidieron sus verificadores:
- lint; `npm test`, 104/104; build;
- suite de API con el arnés: 641/641;
- instalación real con `--instalar` (`instalacion-aprobacion`): 1/1;
- clúster desechable: privilegios 37/37, instalación 4/4 y migrador 30/30;
- navegador, en tres carriles, cada suite con su base, su API y su web: 41 corridas sin fallas. Son las 39 suites
  `erp-*.e2e.mjs` (185/185 pruebas), `instalacion.e2e.mjs` con `--instalar` y los 18 recorridos de
  `configuracion-browser`;
- volumen (`npm run erp:volumen`, en el clúster de prueba):
  - **primera corrida, no válida:** la Mac se durmió al cerrar la tapa, entre las 13:22 y las 14:26; las sesiones de la
    prueba vencieron y solo se generaron 549 órdenes;
  - **segunda corrida, completa:** 2 000 órdenes generadas (2 036 con la semilla) y 1 954 cargos, repartidos en un año.
    Todas las lecturas quedaron dentro de su presupuesto:
    - las que usan el ingreso neto: Finanzas › Rentabilidad por orden 194 ms, Inteligencia › Rentabilidad 61 ms,
      Clientes 19 ms, Finanzas 29 ms, Dentistas › Estadísticas 53 ms y la vista previa del portal 28 ms;
    - la ronda del tablero con 20 usuarios, 2,3 s, contra 8 s de presupuesto;
    - 16 lecturas simultáneas de Inteligencia, 0,3 s;
  - una de las 1 920 aprobaciones respondió 400 por el generador, no por el producto: manda la fecha comprometida que
    sugiere la cotización, y en una orden venía vacía.

La base de trabajo de David no tenía datos propios después de la semilla del 2026-10-06. Se recreó desde cero el
2026-10-07: base nueva, migraciones hasta la 065 y semilla. Su API se reinició. Ahora Administración trae «Política de
nómina» y existen las clínicas de ejemplo CLN-007 y CLN-008.

### 13.6 AUD-29 a AUD-40 (2026-10-07)

David decidió AUD-29 a AUD-44 el 2026-10-07, sobre lo que dejaron las ramas de AUD-21 a AUD-28 y sus verificadores
(`ERP-DECISIONES-PENDIENTES.md` §4.13). AUD-29 a AUD-40 se construyeron el mismo día en tres ramas con archivos separados.
Cada rama tuvo su revisión adversarial, que corrigió lo que encontró. Las tres están fusionadas en `dev`, en este orden:
`aud2/nomina2` (19380aa), `aud2/compras2` (df60e06) y `aud2/ingreso2` (134e21f). Así la 066 entró antes que la 067, como
exige el migrador. Migraciones nuevas: 066 y 067. Después, 5c175de completó AUD-40 en Inteligencia › Finanzas y puso las
canceladas en producción en el panel lateral de Dentistas.

AUD-41 a AUD-43 solo cambian documentos, y AUD-44 va en la etapa 6. Las preguntas que dejaron esta tanda y la anterior
las decidió David el mismo día (AUD-45 a AUD-60); lo que pedía código se construyó en otra tanda (§13.7).

#### 13.6.1 Nómina (AUD-29 a AUD-32, migración 066)

Rama `aud2/nomina2`: la 066 en 127dad3 y el código en ac9ed99; su revisión, en f430a71 y 2fa5700. Fusionada en 19380aa.

- **Rechazo de la solicitud de cancelación (AUD-29):**
  - `POST /api/v1/nomina/periodos/:id/cancelacion/rechazo` (`rechazarCancelacionNomina`), con `expected_revision` y
    motivo obligatorio (falta o en blanco: 400). Lo hace otra persona con `nomina.aprobar`;
  - quien la pidió recibe 409 `RECHAZO_NO_PERMITIDO`: no la rechaza, la retira. Sin solicitud pendiente, 409
    `SIN_SOLICITUD`;
  - la solicitud queda «rechazada», con su motivo en `resolution_reason`. El periodo sube de revisión, sale de la pausa y
    sigue abierto. Se puede volver a pedir la cancelación, como tras un retiro;
  - la bitácora deja `cancelacion_rechazada`, con la solicitud, los dos motivos y quién la pidió;
  - quien la pidió recibe el aviso dirigido `nomina.cancelacion_rechazada`, sin montos ni el motivo, que es texto libre.
    El aviso remite a Finanzas › Nómina productiva;
  - la 066 repite la regla en la base: la solicitud nace pendiente y sin motivo de rechazo, se resuelve una sola vez, no
    la rechaza quien la pidió y el motivo va solo en una rechazada, y siempre en ella.
- **Quién autoriza (AUD-30):**
  - no la autoriza quien tiene ajustes del periodo en su propia ficha, aunque no la haya pedido: 409
    `SEGREGACION_FUNCIONES`, con la explicación («usted sí puede rechazarla»);
  - se mide al autorizar, con el mismo vínculo que «Nadie registra un ajuste a su propia ficha» (la ficha vinculada hoy a
    su cuenta), los haya registrado quien sea. Quien solo registró ajustes de otras personas la autoriza;
  - con la regla apagada autoriza, y la auditoría deja una sola excepción aunque concurran las dos causas (la pidió y tiene
    ajustes en su ficha);
  - la lectura del periodo y la del corte de un empleado deciden `acciones.autorizar_cancelacion` con esta regla. La del
    periodo trae `cancelacion.autorizacion_bloqueada` cuando quien consulta la puede rechazar, pero no autorizar.
- **Aviso al pedir la cancelación (AUD-31):**
  - `nomina.cancelacion_solicitada`, con severidad «advertencia», a quienes tienen `nomina.aprobar`, menos a quien la
    pidió. Dice quién la pidió y el periodo, sin montos ni el motivo. Le llega también a quien tiene ajustes en su ficha,
    porque puede rechazarla;
  - la 066 agrega `notifications.audience_except_user_id`, y `notify` acepta `exceptUserId`, solo en avisos por permiso.
    `modulos/avisos.js` deja fuera a esa persona de la lista, de los contadores y de «marcar leído», por id y «todos». La
    exclusión se mantiene si Avisos cambia el destinatario de la regla;
  - la semilla de desarrollo siembra la regla (`semillas/050_destajo.js`: panel encendido, correo apagado, destinatario
    `nomina.aprobar`), que se cambia en Configuración › Avisos;
  - etiquetas en Avisos: «Cancelación de nómina por autorizar» y «Cancelación de nómina rechazada (aviso dirigido a quien
    la pidió)». El aviso del rechazo va con severidad «info» y sin regla sembrada, como el aviso dirigido de AUD-23.
- **«Quien calcula no aprueba» protegida (AUD-32):**
  - entra a las reglas que solo se apagan con «Política de nómina» (`PROTEGIDAS_AL_APAGAR`, `ajustes/destajo.js`). Sin el
    permiso, apagarla responde 403 `APAGAR_REGLA_NO_AUTORIZADO` y no escribe, también junto con otro cambio permitido.
    Encenderla, 200;
  - la lectura del ámbito la incluye en `apagar_exige`: en Configuración queda fija, con candado y la explicación;
  - sigue sin valor de fábrica (`sinValorDeFabrica`; `reglasQueApaga`, función pura de `modulos/ajustes.js`): sin versión
    guardada cuenta como apagada, igual que en el formulario;
  - no es de cuatro ojos en lo demás: la aprobación (solo con `true`), el aviso «Reglas de cuatro ojos apagadas» y su
    auditoría no cambian.
- **En pantalla (Nómina productiva):**
  - «Rechazar solicitud», con un diálogo de motivo obligatorio, para quien puede;
  - una franja con quién rechazó, cuándo, su motivo y la solicitud rechazada, mientras el periodo está abierto o en
    revisión y la última solicitud es la rechazada;
  - «Autorizar cancelación» deshabilitado para quien tiene ajustes en su ficha, con la explicación a la vista y en
    `aria-describedby`: en Firefox, un botón deshabilitado puede no mostrar su `title`;
  - en pausa, el aviso de cálculo desactualizado ya no pide recalcular, y el corte de un empleado ya no pide calcular.
- **Pruebas:**
  - `nomina-cuatro-ojos.test.js`, 15 (7 nuevas): AUD-29; AUD-30 con la regla encendida, apagada y con las dos causas a la
    vez; AUD-31; AUD-32; y la base de la 066;
  - `tests/configuracion-formularios.test.mjs`, 12 (3 nuevas): AUD-32 en servidor y formulario, las etiquetas de los
    avisos y la explicación de la regla de cancelación;
  - `configuracion.test.js`: la prueba de REQ-10 cambia los métodos de pago y los restaura;
  - recorrido `f3-visibilidad` de `tests/configuracion-browser`: enciende «Quien calcula no aprueba» y comprueba que queda
    fija. Exige una base recién creada;
  - `tests/erp-nomina-cuatro-ojos.e2e.mjs`, 4: la nueva «AUD-29 a AUD-31 en pantalla», y la de Configuración comprueba el
    candado de la regla.
- **Corregido por la revisión:**
  - f430a71: la prueba de navegador no comprobaba que quien pidió la cancelación no recibe su aviso. Contaba sobre la lista
    que el panel ya tenía, y seguía en verde con la exclusión quitada a propósito de `modulos/avisos.js`. Ahora espera la
    lectura nueva de `/api/v1/avisos`, comprueba esa respuesta y cuenta en pantalla cuando el panel pinta su total;
  - f430a71: la explicación de la regla de cancelación en Configuración decía que el periodo queda en pausa «hasta que
    otra persona la autorice». Ahora incluye el rechazo, quién no autoriza y los avisos, y una prueba de
    `configuracion-formularios` la fija;
  - 2fa5700: la prueba de AUD-30 con la regla apagada decía «una sola» excepción, pero ejercitaba una causa, y su expresión
    aceptaba dos excepciones unidas. Se agregó el caso con las dos causas a la vez, que exige una sola.
- **Verificación de la rama:** API 648/648; `npm test` 107/107; lint y build; instalación real 1/1;
  `erp-nomina-cuatro-ojos` 4/4 en Chromium y en Firefox; Configuración 18/18; `erp-nomina-correcciones` 3/3,
  `erp-pagos-costos-dec5` 1/1 y `erp-finanzas` 9/9. No se corrió el clúster desechable: su proyecto de compose es
  compartido.
- **Queda abierto:**
  - `apps/api/src/contracts/payroll.contract.md` sigue diciendo «no implementado»; ya estaba desactualizado;
  - las preguntas de nómina de §13.6.4.

#### 13.6.2 Compras, costo de referencia y precios en CxP (AUD-33 a AUD-36 y AUD-40, migración 067)

Rama `aud2/compras2`: la 067 en bddd612; su revisión, en deadb51, be9bdaa y ebcf2c6. Fusionada en df60e06, después de la
066. AUD-40 en Inteligencia › Finanzas, en 5c175de.

- **Quien eligió la cotización no aprueba (AUD-33):**
  - la 067 agrega `inventory_purchase_requests.selected_by`. La guarda de la solicitud (la de la 043 y tres reglas más)
    exige quién eligió al elegir una cotización, lo borra con la cotización y no deja cambiarlo por separado;
  - las solicitudes que ya esperaban aprobación toman de la bitácora a quien eligió su cotización. La historia sembrada sin
    esa entrada queda sin el dato;
  - `seleccionarCotizacion` guarda `selected_by`; devolver la solicitud a cotización lo borra; rechazar y cancelar lo
    conservan;
  - con «aprobador distinto», `decidirSolicitudCompra` responde 409 `APROBADOR_DISTINTO` a quien pidió la solicitud, como
    antes, y a quien eligió la cotización, con su propio mensaje. Devolver y rechazar no cambian. Con la política apagada,
    todo sigue igual;
  - `GET /api/v1/inventario/compras/solicitudes` trae `selected_by`, `selected_by_id` y `approval_blocked`
    (`solicitante`, `eligio_cotizacion` o nulo), calculado en el servidor;
  - en Inventarios › Compras, «Aprobar» queda deshabilitado con un recuadro ámbar que explica por qué. La ficha dice
    «Cotización elegida por», y «Reglas vigentes» nombra a quien eligió;
  - la semilla 055 registra a Recepción como quien eligió las cotizaciones de ejemplo.
- **Totales de Inteligencia con costos (AUD-34):** `inventarioOrdenes` (`dominio/inteligencia-modulos.js`) deja
  `total: null` y `prices_visible: false` a quien no tiene `inventario.costos`. En Inteligencia › Inventario la columna
  Total dice «Restringido». En Compras, quien aprueba los sigue viendo, y el conteo de OC abiertas no cambia.
- **Costo de referencia por «Pagos y costos» (AUD-35):**
  - comando propio `fijarCostoReferencia`: `POST /api/v1/inventario/articulos/:id/costo-referencia`, con
    `inventario.costos` y sin configurar. Cuerpo estricto `{expected_revision, reference_cost}`;
  - la revisión es la del perfil, la misma de `guardarArticulo`: una edición simultánea responde 409 `REVISION_CAMBIO`.
    Un artículo sin perfil tiene la revisión 0, y el comando crea el perfil solo con la referencia;
  - solo escribe la referencia. `null` la quita, y 0 cuenta como sin referencia (AUD-36). Editar el resto del artículo
    sigue en `guardarArticulo`, con `inventario.configurar`;
  - bitácora `costo_referencia_fijado`, con el antes y el después en claves de costo: solo los ve quien tiene el permiso
    de costos. El acuse no lleva el monto;
  - la 067 registra el comando, que también entra en la lista de comandos de la auditoría de Inventarios;
  - `GET /api/v1/inventario/compras/catalogos` trae `reference_cost` y `profile_revision` solo con el permiso de costos
    (`costs_visible`);
  - en la web: vista nueva Inventarios › Compras › «Costos de referencia», solo con el permiso de costos. Tiene búsqueda,
    el filtro «Solo sin referencia», el recuadro de datos que da el laboratorio y «Cambiar». También hay «Cambiar» en el
    catálogo y en el detalle del artículo, sin configurar.
- **Referencia cero en la valuación (AUD-36):**
  - la 067 cambia `inventory_freeze_movement_cost` (cuerpo de la 051) e `inventory_lot_costs` (cuerpo de la 054): una
    referencia cero es «sin referencia» en el costo congelado de cada movimiento y en el costo de cada lote, con los tres
    métodos. Los cargos de material y el valor en custodia salen del costo congelado;
  - lo congelado antes de la 067 no se reescribe. Un costo de compra o de carga en cero sigue siendo un costo conocido: la
    regla es solo de la referencia;
  - el detalle del lote trae el aviso `sin_costo`, solo a quien ve costos y con el porqué según el método, y su valor
    queda nulo. El del artículo trae `totals.sin_costo`, y un valor nulo si ninguna posición con existencia tiene costo;
  - lo sin costo no suma y se cuenta aparte (`posiciones_sin_costo`) en Inventarios, Finanzas › valuación y `valor.csv`,
    con el valor vacío y «Sin costo»;
  - la web dice «Sin costo» en Existencias, Por caducar, el lote y el artículo. El diálogo del costo de referencia y el
    formulario del artículo dicen que vacío o en cero es «sin referencia».
- **Precios de compra en CxP (AUD-40):**
  - `modulos/finanzas-cxp.js` da los precios de compra solo con `finanzas.cxp` o `inventario.costos`;
  - sin ellos: `/cxp/compras` deja vacíos el valor pedido y el recibido; `/cxp/compras/:id`, el costo y el importe de cada
    línea y el valor y el costo de cada recepción; `/cxp/facturas`, el valor recibido, la diferencia y la conciliación;
    `/cxp/resumen`, comprometido, recibido sin factura y por conciliar. Las tres primeras traen `precios_visibles`;
  - en 5c175de, `/inteligencia/finanzas` deja nulos esos tres campos del bloque de cuentas por pagar a quien solo lee
    Finanzas, y la pantalla dice «Restringido»;
  - facturas, pagos, saldos y antigüedad siguen con `finanzas.leer`;
  - la bitácora muestra los precios de las solicitudes y OC de Inventarios también con `finanzas.cxp`. La referencia, la
    carga inicial, los lotes, la valuación y el kardex siguen solo con `inventario.costos`;
  - Finanzas › Compras y CxP muestra a quien solo lee Finanzas un recuadro que explica quién ve los precios, y
    «Restringido» en lo que sale de ellos.
- **Contrato:** `apps/api/src/contracts/inventory-compras.contract.md`, al día con AUD-33 a AUD-36 y AUD-40.
- **Pruebas:**
  - nuevas, con roles reales y un caso positivo y uno negativo por punto: `compras-eleccion.test.js` (5),
    `costo-referencia.test.js` (5) y `cxp-precios.test.js` (4);
  - ajustadas: `compras-costos.test.js` y `auditoria-importes.test.js` (Administración, con cuentas por pagar, ve en la
    bitácora los precios de compra), `carga-inicial.test.js` (la línea con referencia cero queda sin costo en la
    valuación) y `lecturas-historia.test.js` (la fórmula con `nullif`);
  - en 5c175de, `inteligencia-finanzas.test.js` («cuentas por pagar…») prueba con un lector de Finanzas;
  - navegador: `tests/erp-compras-costos.e2e.mjs`, 7 (4 nuevas).
- **Corregido por la revisión:**
  - deadb51: la prueba de AUD-35 «solo ese dato» comparaba 5 campos de un artículo que solo traía categoría. Seguía en
    verde aunque el comando borrara la presentación, el proveedor o las notas. Ahora el artículo nace con todo su perfil y
    se compara entero. También se agregó la prueba del artículo sin perfil, que no tenía ninguna;
  - ebcf2c6: el contrato lo dice;
  - be9bdaa: el campo «Costo de referencia» del formulario del artículo no avisaba que vacío o en cero es «sin
    referencia». Ahora lo dice, como el diálogo, y la suite de navegador lo comprueba.
- **Verificación de la rama:** lint; `npm test` 104/104; build; oráculo 70/70 · 44/44 · 10/10; API completa 655/655;
  instalación real 1/1; `erp-compras-costos` 7/7 en Chromium y en Firefox; regresión en Chromium: `erp-compras` 3/3,
  `erp-finanzas` 9/9, `erp-pagos-costos-dec5` 1/1, `erp-inventario-consultas` 1/1, `erp-inventarios-navegacion` 2/2,
  `erp-recepcion` 14/14, `erp-conteo-ciego` 1/1, `erp-correcciones-d15` 1/1 e `inteligencia-browser` (24 pasos). El
  cambio de Inteligencia › Finanzas, antes de aplicarse en 5c175de, pasó `inteligencia-finanzas`, `inteligencia` y
  `cxp-precios` (20/20) en un worktree temporal. No se corrió el clúster desechable.
- **Queda abierto:**
  - si una referencia cero ya dejó en 0 el promedio de un artículo antes de la 067, sigue así hasta otra entrada con
    costo. En una instalación nueva no ocurre;
  - las preguntas de compras de §13.6.4.

#### 13.6.3 Ingreso, costo de canceladas y portal (AUD-37 a AUD-39)

Rama `aud2/ingreso2`, sin migración: 1496309 (AUD-37 y AUD-38), b9348b6 (AUD-39) y fe8310e (navegador); su revisión, en
4342571, 827512d y fdf2c8a. Fusionada en 134e21f. El panel lateral de Dentistas, en 5c175de.

- **Canceladas antes y en producción (AUD-37):**
  - lo decide si la orden tiene unidades de producción, de cualquier estado (`llegoAProduccion`,
    `dominio/ingreso-neto.js`): el mismo dato con que `cancelarOrden` decide la nota automática de D28. No cambia después
    de cancelar: el runtime no borra unidades y una orden cancelada no incorpora más. Por eso no hace falta migración;
  - la cancelada antes de producción sigue fuera de ventas, rentabilidad e indicadores en todos los periodos, con su cargo
    y todas sus notas (`cuentaEnVentas`, antes `ordenVigente`);
  - la cancelada en producción (D27) cuenta como venta en todo lo que usa el cálculo único: su cargo en su fecha y cada
    nota de crédito en la suya. Eso cubre Inteligencia, Dentistas y Finanzas › Rentabilidad. Ventas, saldo y DSO cuentan
    el mismo cargo;
  - además se informa aparte como «canceladas en producción» (cuántas, cargos, notas a la fecha y neto), en el periodo de
    su cancelación: `canceladas_en_produccion` en `/inteligencia/rentabilidad`, en `/finanzas/rentabilidad/ordenes` (con
    lista y la misma búsqueda) y en `/dentistas/estadisticas`; `canceladas_en_produccion_anio` en el resumen, la cuenta
    del cliente y los estados de cuenta de Dentistas;
  - «Canceladas» conserva su forma y en pantalla pasa a «Canceladas antes de producción»;
  - en Finanzas › Rentabilidad, la cancelada en producción es una fila con `cancelada_el` y la marca ámbar «cancelada en
    producción el AAAA-MM-DD», y su desglose responde. El de una cancelada antes de producción sigue con 409
    `ORDEN_CANCELADA`, con un mensaje que remite al costo de las canceladas;
  - la nota del indicador «Ingreso cargado» y la de sus hechos nombran las dos partes. Las definiciones de los indicadores
    y la de «facturado» de Dentistas dicen «canceladas antes de producción»;
  - en 5c175de, el panel lateral de Dentistas (Facturación del año) dice «fuera: N cancelada(s) antes de producción» y
    «dentro: M cancelada(s) en producción, $X neto».
- **Costo de órdenes canceladas (AUD-38):**
  - `costo_canceladas` (`costoCanceladas`, `dominio/rentabilidad.js`) en `/finanzas/rentabilidad/ordenes` y en `costos`
    de `/inteligencia/rentabilidad`, en el periodo de la fecha de cancelación, en la zona del laboratorio;
  - suma el material cargado a la orden (consumido, perdido o dado de baja, con el método de costeo vigente: la regla de la
    columna Material) y el destajo (la corrida que cuenta: la regla de la columna Mano de obra);
  - avisa el material aún en custodia («el costo puede crecer»), los movimientos sin costo y las participaciones sin
    cálculo, que no suman;
  - entran las canceladas que no son filas: las de antes de producción y las canceladas en producción sin cargo (importe
    manual 0, AUD-27). La cancelada en producción con cargo lleva su costo en su fila, en el periodo de su cargo;
  - cada parte con su permiso (DEC-5): el material, con «Pagos y costos» y método de costeo; el destajo, con nómina; el
    total, con los dos. Sin ninguno, `{visible: false}`. No entra al costo directo ni al margen;
  - en la web: recuadro «Costo de órdenes canceladas» en Finanzas › Rentabilidad y una línea bajo «Costo directo y margen
    por orden» en Inteligencia.
- **Portal sin canceladas (AUD-39):** «Tipos de trabajo» de la vista previa del portal deja fuera toda orden cancelada,
  antes o en producción: sus trabajos, sus órdenes y su importe de lista. Las no aprobadas vigentes siguen contando, y la
  pestaña dice «Sin las órdenes canceladas». La lista de órdenes del portal y «Trabajos por categoría» de Dentistas no
  cambian.
- **Pruebas:**
  - nuevas: `ingreso-canceladas.test.js` (3) y `dentistas-portal-tipos.test.js` (1);
  - `ingreso-neto-periodos.test.js` (6): la de D27, reescrita a AUD-37. Cuenta como venta en el periodo de su cargo, sale
    aparte en el de su cancelación, la nota posterior resta en su fecha y el DSO cuadra;
  - en `inteligencia-ingreso-neto.test.js` e `inteligencia-concentracion.test.js`, los oráculos dejan fuera solo las
    canceladas antes de producción;
  - navegador: `tests/erp-ingreso-neto.e2e.mjs`, 2: las canceladas antes y en producción y el costo de canceladas en las
    tres vistas, y el portal sin canceladas.
- **Corregido por la revisión:**
  - 4342571: la nota del «Ingreso cargado» decía «Dentro del ingreso: N orden(es) cancelada(s) en producción en el
    periodo». Era falso cuando el cargo es de un periodo y la cancelación de otro. Ahora dice que cuentan como venta, con
    su cargo en su fecha y cada nota en la suya, y `ingreso-neto-periodos.test.js` lo exige;
  - 4342571: Inteligencia no avisaba, como Finanzas, el destajo sin cálculo ni los movimientos sin costo del costo de
    canceladas. Ahora sí, y la suite de navegador lo comprueba con una orden en producción sin cargo y su destajo
    pendiente;
  - 827512d: la prueba del cuadre de ventas, saldo y DSO deja el cargo en el mismo periodo que la cancelación.
- **Verificación de la rama:** lint; `npm test` 104/104; build; archivos del área 68/68; API completa 645/645;
  instalación real 1/1; `erp-ingreso-neto` 2/2 en Chromium y en Firefox; `erp-finanzas` 9/9; `dentistas-recorrido` A–F;
  `inteligencia-browser` (24 pasos). No se corrió el clúster desechable: no hay migraciones ni privilegios nuevos.
- **Queda abierto:**
  - ninguna prueba comprueba el monto del destajo en el costo de canceladas con una corrida de nómina calculada. El
    cálculo reutiliza el de la columna Mano de obra, que `finanzas-fase2` prueba;
  - en Dentistas, las etiquetas cortas del año para las canceladas en producción son imprecisas en el cruce de año
    (cancelada en enero con el cargo de diciembre): «dentro: … neto» en Resumen y Estado de cuenta; «neto dentro» y «neto
    en el facturado» en el detalle y la ficha de la clínica. Es redacción; los recuadros de Estadísticas lo explican bien;
  - en la tabla «menor margen» de Inteligencia › Rentabilidad, una cancelada en producción sale sin marca; en Finanzas ›
    Rentabilidad sí la lleva. Mejora opcional;
  - las preguntas de ingreso de §13.6.4.

#### 13.6.4 Preguntas para David

**Decididas por David el 2026-10-07** (`ERP-DECISIONES-PENDIENTES.md` §4.13). Las que piden código se construyeron el
mismo día (§13.7); AUD-45, AUD-52 y AUD-58 no cambian nada:
- valor de fábrica de «Quien calcula no aprueba»: AUD-45;
- su excepción en la auditoría: AUD-46;
- reglas de aviso en una instalación real: AUD-47;
- aviso de una solicitud resuelta: AUD-48;
- importe de la factura del proveedor: AUD-52;
- aviso «por aprobar» a quien eligió: AUD-51;
- destajo en el costo de canceladas: AUD-58;
- costo registrado después de la cancelación: AUD-57;
- cancelada con pago aplicado: AUD-59.

El texto de incidencias en pausa es solo de redacción y se corrigió con esa tanda (§13.7.1).

Preguntas nuevas, todavía sin decisión:

- **Nómina:**
  - **Valor de fábrica de «Quien calcula no aprueba».** ¿Debe venir encendida de fábrica, como las otras cinco? Hoy no
    tiene valor de fábrica: la semilla la trae apagada y la primera configuración la puede guardar apagada sin «Política
    de nómina».
  - **La excepción con «Quien calcula no aprueba» apagada.** Si quien calculó el periodo lo aprueba, la auditoría no deja
    la excepción, y Nómina productiva no la lista entre las reglas de cuatro ojos apagadas. ¿Deben hacerlo, como con las
    otras cinco?
  - **Reglas de aviso en una instalación real.** `npm run instalar` no crea reglas de aviso (`notification_rules`) para
    ningún tipo; solo las crea la semilla de desarrollo. El código emite igual el aviso de AUD-31 a `nomina.aprobar`, pero
    Configuración › Avisos no puede ajustarlo, ni a ningún otro, hasta que exista su regla. ¿La instalación debe crear las
    reglas de los avisos que emite el código?
  - **El aviso de una solicitud ya resuelta.** «Cancelación de la nómina … solicitada» se queda en los paneles cuando la
    solicitud se autoriza, se rechaza o se retira, y sigue diciendo que el periodo queda en pausa. Los avisos no se editan;
    la pantalla del periodo sí muestra el estado real. ¿Se marca resuelto, se avisa la resolución a quienes lo recibieron
    o se deja así?
  - **Texto de incidencias en pausa.** La franja de incidencias de Nómina productiva pide «(configura la tarifa faltante y
    recalcula, o anula la participación)», aunque en pausa no se puede recalcular. El texto es anterior a esta tanda. ¿Se
    ajusta también, como «recalcula antes de aprobar»?
- **Compras:**
  - **Importe de la factura del proveedor.** ¿Cuenta como «precio de compra»? Con una OC de una sola línea, importe ÷
    cantidad se acerca al precio. Hoy el importe, los saldos, los pagos y la antigüedad siguen visibles con
    `finanzas.leer`, porque es el documento de cuentas por pagar. Ocultarlo obligaría a ocultar también saldos, pagos y
    antigüedad.
  - **Aviso «por aprobar» a quien eligió la cotización.** Con «aprobador distinto», «Solicitud … por aprobar» avisa
    también a quien eligió la cotización, que ya no puede aprobarla; al abrirla ve «Aprobar» deshabilitado, con la
    explicación. AUD-31 ya permite dejar a una persona fuera de un aviso por permiso. ¿Se le deja fuera?
- **Ingreso:**
  - **«Destajo pagado» en el costo de canceladas.** Hoy suma el destajo con la regla de la columna Mano de obra: la corrida
    liquidada en un periodo aprobado o pagado o, si no, la última calculada; las participaciones sin cálculo no suman y se
    avisan. ¿Debe contar solo el destajo de periodos ya pagados?
  - **Costo registrado después de la cancelación.** Una pérdida de lo entregado que se registra al mes siguiente se suma
    al periodo de la cancelación, como dice AUD-38, y cambia una cifra ya informada. ¿Se queda ahí o cuenta en su propia
    fecha, como las notas de crédito?
  - La cancelada antes de producción con un pago aplicado por una persona (§13.5.5) la decidió AUD-59, construida el
    2026-10-07 (§13.7.2).

#### 13.6.5 Verificación conjunta

Sobre `dev` 5c175de, con las tres ramas fusionadas y la parte de AUD-40 que faltaba en Inteligencia › Finanzas:
- lint; `npm test`, 107/107; build;
- suite de API con el arnés: 666/666;
- instalación real con `--instalar` (`instalacion-aprobacion`): 1/1;
- clúster desechable: privilegios 37/37, instalación 4/4 y migrador 30/30;
- navegador, en tres carriles: 41 corridas, 190 de 191 pruebas aprobadas.
  - La que falló fue la G de `erp-bloques`: leía el estado de «Registrar doctor» antes de que la pantalla lo deshabilitara.
    El servidor ya había respondido 409.
  - Sola dio 11/11. La prueba ahora espera ese estado (cd91f08).
  - El script de los carriles anotaba mal el código de salida; el arnés sí lo devuelve, y el CI depende de eso.
- volumen: 2 000 órdenes generadas (2 036 con la semilla) y 1 955 cargos, repartidos en un año. Todas las lecturas quedaron
  dentro de su presupuesto:
  - Finanzas › Rentabilidad por orden 202 ms, Inteligencia › Rentabilidad 65 ms, Inteligencia › Finanzas 28 ms, Dentistas ›
    Estadísticas 48 ms y la vista previa del portal 31 ms;
  - la ronda del tablero con 20 usuarios, 1,8 s;
  - 16 lecturas simultáneas de Inteligencia, 0,3 s;
  - ninguna aprobación falló, y el generador ya registra si una cotización falla (de9162d).

La base de trabajo de David se recreó otra vez el 2026-10-07 por la tarde, con migraciones hasta la 067 y la semilla al día,
para que traiga las reglas de los avisos nuevos. No tenía datos propios. Su API se reinició.

### 13.7 AUD-45 a AUD-60 (2026-10-07, tarde)

David decidió AUD-45 a AUD-60 el 2026-10-07, sobre las preguntas de §13.5.5 y §13.6.4 (`ERP-DECISIONES-PENDIENTES.md`
§4.13). AUD-45, AUD-49, AUD-52, AUD-58 y AUD-60 no cambian nada: confirman lo que hay. Las otras once se construyeron el
mismo día en tres ramas con archivos separados. Cada rama tuvo su revisión adversarial, que corrigió lo que encontró. Las
tres están fusionadas en `dev`, en este orden: `aud3/avisos` (2f35177), `aud3/cartera` (0e19853) y `aud3/pantallas`
(10c00eb). Migración nueva: 068.

Las ramas dejaron listos cambios para archivos fuera de su lista. Entraron en `dev` después de la fusión de cada una:
- 14630c9, tras `aud3/avisos`: el ajuste de `destajo-correcciones.test.js`, el paso nuevo del CI y el comentario de
  `ajustes/destajo.js`;
- 29c5fac, tras `aud3/cartera`: los textos del costo de canceladas en Rentabilidad de Finanzas e Inteligencia, y la
  fórmula y los hechos del DSO.

Las preguntas que dejó esta tanda las decidió David esa misma noche (AUD-61 a AUD-70); lo que pedía código se construyó el
2026-10-08 en otra tanda (§13.8).

#### 13.7.1 Avisos y nómina (AUD-46 a AUD-48, AUD-50 y AUD-51, migración 068)

Rama `aud3/avisos`: a05f81e (AUD-47, AUD-48, AUD-50 y AUD-51, con la 068) y d82c38b (AUD-46 y el texto en pausa); su
revisión, en a8b3299 y a1d5abf. Fusionada en 2f35177; lo de otros archivos, en 14630c9.

- **Catálogo de avisos y reglas de fábrica (AUD-47):**
  - `apps/api/src/avisos-catalogo.js` declara los 55 tipos que emite el código, cada uno con su audiencia de fábrica: la
    misma que pasa `notify()`. Hay tres casos especiales: los dirigidos a una persona (`nomina.ajustes_descartados` y
    `nomina.cancelacion_rechazada`); `inventario.compra`, que el código manda a dos permisos; y `destajo.cuarentena`, que
    escribe el disparador de la 025;
  - `crearReglasDeFabrica` crea una regla por tipo: panel encendido, correo apagado y la audiencia de fábrica. Los
    dirigidos e `inventario.compra` quedan sin audiencia: cada aviso sigue yendo a la suya. La regla de
    `destajo.cuarentena` guarda `destajo.registrar`, pero ese destinatario lo fija la base: la regla solo lo enciende o lo
    apaga. Una regla que ya existe no se toca;
  - `npm run instalar` crea las reglas. Su salida y la entrada «laboratorio_instalado» de la bitácora dicen cuántas;
  - las semillas usan el mismo catálogo. `010_base_erp.js` crea todas las reglas y conserva 5 correos de EJEMPLO; `050`,
    `055`, `060` y `065` ya no crean reglas. Antes las semillas creaban 27 y fijaban `inventario.compra` en quien aprueba
    compras, así que «OC aprobada» también le llegaba a quien aprueba. Ahora desarrollo se comporta como la instalación
    real;
  - Configuración › Notificaciones («Eventos que generan aviso») da nombre a los 55 tipos: 20 etiquetas nuevas, dos de
    ellas de los tipos nuevos de AUD-48 y AUD-50. «Orden aprobada con material reservado y sin avance» pasó a «Orden sin
    avance con material reservado», para que ningún nombre contenga a otro. Los dirigidos y `destajo.cuarentena` muestran su destinatario fijo en lugar del selector, e
    `inventario.compra` lleva una nota con sus dos audiencias.
- **Rastro de «Quien calcula no aprueba» apagada (AUD-46):**
  - `dominio/destajo.js` lista y audita las reglas de `PROTEGIDAS_AL_APAGAR`: las cinco de cuatro ojos y «Quien calcula
    no aprueba». Esta sigue sin valor de fábrica (AUD-45): solo cuenta como encendida si está en `true`;
  - con la regla apagada, aprobar lo que uno calculó o envió a revisión deja `excepciones_cuatro_ojos` en la auditoría de
    «periodo_aprobado»: la regla y la versión de la política que la apagó, con quién, cuándo y motivo. Encendida, sigue el
    409 `SEGREGACION_FUNCIONES`;
  - Nómina productiva la nombra en «Reglas de cuatro ojos apagadas», con quién, cuándo, por qué y en qué versión
    (`cuatro_ojos.apagadas`). Sin política guardada no se lista;
  - Configuración › Nómina por destajo lo explica en la nota de la política y en la regla.
- **Solicitud de cancelación resuelta (AUD-48):**
  - al autorizar, rechazar o retirar la solicitud, los avisos «… solicitada» del periodo quedan leídos para quienes hoy
    los reciben (`marcarLeidoParaTodos`, `comun.js`). Son marcas de lectura por persona, sin tabla nueva: cada quien puede
    volver a dejarlo «no leído»;
  - sale `nomina.cancelacion_resuelta`: «La cancelación de NOM-… se autorizó / se rechazó / se retiró». Va a
    `nomina.aprobar`, sin quien pidió la solicitud ni quien la resolvió, y sin montos ni motivos. El cuerpo dice quién y en
    qué quedó el periodo. Tiene su regla y su nombre en Configuración;
  - el aviso dirigido del rechazo (AUD-29) sigue saliendo.
- **Avisos de compras (AUD-50 y AUD-51):**
  - crear una solicitud de compra, a mano o con «Sugerir compra» desde el reorden, avisa a `inventario.costos`: «SOL-…
    espera cotizaciones» (`inventario.solicitud_por_cotizar`). Nombra el artículo y dónde se cotiza, sin precios ni
    cantidades;
  - con «aprobador distinto», «Solicitud … por aprobar» deja fuera a quien la pidió y a quien eligió la cotización; si es
    la misma persona, queda fuera una. Con la política apagada llega a todos los que aprueban compras. Los avisos «por
    aprobar» de las órdenes de compra no cambian.
- **Dos personas fuera de un aviso (068):** `notifications.audience_except_user_id_2`, con su llave foránea; va junto con
  la primera y es distinta de ella. `notify()` acepta `exceptUserIds` (hasta dos; una tercera es un error del código) y
  conserva `exceptUserId`. El panel deja fuera a las dos (`modulos/avisos.js`). No concede privilegios nuevos.
- **Texto en pausa:** con la cancelación pendiente, la franja de incidencias de Nómina productiva ya no pide recalcular.
  Dice: «(configura la tarifa faltante o anula la participación). Mientras la cancelación está pendiente no se recalcula.
  Si la solicitud se rechaza o se retira, habrá que recalcular antes de aprobar.» Fuera de la pausa no cambia.
- **CI (14630c9):** el job de la suite de API corre también `tests/instalacion-avisos.e2e.mjs` sobre una instalación real
  (`--instalar`), con su propia base.
- **Pruebas:**
  - nuevas: `tests/avisos-catalogo.test.mjs` (3, sin base, en `npm test`), `avisos-reglas.test.js` (2),
    `avisos-compras.test.js` (5) y `tests/instalacion-avisos.e2e.mjs` (2, instalación real);
  - `nomina-cuatro-ojos.test.js`, 20 (5 nuevas: tres de AUD-48 y dos de AUD-46);
  - `tests/configuracion-formularios.test.mjs`, 14 (2 nuevas: AUD-47 y AUD-46);
  - navegador: `tests/erp-nomina-cuatro-ojos.e2e.mjs`, 5 (la nueva de AUD-46; el paso 4 bis de AUD-48 y la franja en
    pausa, en las que ya había) y `tests/instalacion.e2e.mjs`, 2 (la nueva de AUD-47);
  - ajustadas: `compras-aprobacion.test.js`, `destajo-correcciones.test.js` (14630c9) y
    `tests/erp-nomina-correcciones.e2e.mjs`.
- **Corregido por la revisión:**
  - a8b3299: la nota de `inventario.compra` en Configuración no avisaba que, al elegir un destinatario, los dos avisos van
    a ese permiso. Además llamaba «orden aprobada» a la orden de compra, como el aviso de producción de la misma tabla.
    Ahora dice: «De fábrica, «… por aprobar» llega a quien aprueba compras y «orden de compra aprobada», a quien compra. Si
    eliges un destinatario, los dos avisos van a ese permiso.»;
  - a8b3299: el destinatario fijo de la cuarentena decía «lo emite la base de datos al registrar la salida». Ahora dice
    «Destajo · Registrar (lo genera el sistema al registrar una salida en el tablero)»;
  - a1d5abf: ninguna prueba fijaba que, con la regla apagada, aprobar lo que uno solo envió a revisión (calculó otra
    persona) también deja la excepción. `nomina-cuatro-ojos.test.js` lo prueba ahora; con la mutación (excepción solo para
    quien calculó), falla.
- **Verificación de la rama:**
  - lint sin avisos; build; `npm test` 112/112;
  - `tests/avisos-catalogo.test.mjs` falla, en una copia aparte del código, con un tipo nuevo sin catálogo y con una
    audiencia distinta;
  - `nomina-cuatro-ojos` 20/20; API completa 678/678 con el ajuste de `destajo-correcciones.test.js`. Sin él fallan 3:
    «H-41 / AUD-09 y AUD-08…», «R21 / R28 (AUD-09)…» y «AUD-08: un periodo abierto se cancela…»;
  - instalación real: `instalacion-avisos` e `instalacion-aprobacion`, 3/3;
  - navegador: `instalacion` con `--instalar` 2/2, `erp-nomina-cuatro-ojos` 5/5, `erp-nomina-correcciones` 3/3,
    `erp-compras-costos` 7/7, `erp-compras` 3/3 y Configuración 18/18;
  - no se corrió el clúster desechable: su proyecto de compose es compartido. La 068 solo agrega una columna, sin
    privilegios nuevos, y la frontera de privilegios pasó en cada migración, semilla e instalación del arnés.
- **Queda abierto:**
  - la API de reglas acepta guardar una audiencia en los dirigidos y en `destajo.cuarentena`, aunque no tenga efecto. La
    pantalla no ofrece el selector para esos tipos (`modulos/configuracion.js`, de otro grupo);
  - con una sola regla apagada, la franja de Nómina productiva dice «Las apagó … Cada operación que las usa…», en plural.
    El texto viene de R21, pero con AUD-46 se ve en cada periodo de la base de desarrollo, porque la semilla trae apagada
    «Quien calcula no aprueba» *(corregido el 2026-10-08: con una sola regla, en singular, §13.8.1)*;
  - los contratos `apps/api/src/contracts/payroll.contract.md` e `inventory-compras.contract.md` todavía no recogen
    AUD-46, AUD-48, AUD-50 ni AUD-51 (el de nómina ya estaba desactualizado, §13.6.1);
  - las preguntas de avisos de §13.7.4.

#### 13.7.2 Cartera e ingreso (AUD-56, AUD-57 y AUD-59)

Rama `aud3/cartera`, sin migración: e1b6dca (AUD-56), 62b0ef2 y 8c5474c (AUD-57), 25503e4 (AUD-59) y 59ac38a
(navegador); su revisión, en c964b36. Fusionada en 0e19853; los textos de otros archivos, en 29c5fac.

- **«Cargos del mes» del portal (AUD-56):**
  - `cuentaDeCliente` (`modulos/dentistas.js`) da `cargos_mes`, los cargos emitidos al cliente del 1 del mes a hoy (fecha
    de emisión; órdenes y notas de cargo, con los de órdenes canceladas y sin restar notas), y `notas_credito_mes`, las
    notas de crédito registradas en ese rango (fecha del laboratorio). Ya no usa el ingreso neto para el mes: nunca hay un
    neto negativo;
  - la vista previa del portal, en «Estado de cuenta (resumen)», muestra cuatro recuadros: Cargos del mes, Notas de
    crédito del mes (aparte, en verde), Saldo pendiente con el laboratorio y Límite de crédito;
  - el detalle del estado de cuenta de Dentistas usa la misma cuenta: «Cargos del mes» con el significado nuevo y «Notas
    de crédito del mes», con las mismas cifras que el portal;
  - siguen con el ingreso neto (AUD-25) la facturación del año y la histórica, las canceladas del año, la facturación por
    doctor, el Resumen, los directorios y Estadísticas de Dentistas.
- **Costo registrado después de la cancelación (AUD-57):**
  - `costoCanceladas` (`dominio/rentabilidad.js`) cuenta cada costo en la fecha en que se registra: el material, en la de
    su consumo, corrección, pérdida o baja (`inventory_material_charges.at`); el destajo, en la del registro de la
    participación, con la regla de Mano de obra (AUD-58);
  - lo registrado antes de la cancelación cuenta en la fecha de la cancelación: la fecha efectiva es la mayor de las dos.
    Así un periodo ya informado no cambia, y lo posterior sale en el periodo de su registro. Una corrección registrada
    después resta en su periodo, como una nota de crédito;
  - datos nuevos: `cancelada_antes_del_periodo` en cada fila y `canceladas_antes_del_periodo` (órdenes, material, mano de
    obra y total) en el resumen, cada parte con su permiso (DEC-5);
  - el aviso de material en custodia se queda en el periodo de la cancelación y refleja el estado vigente;
  - el rechazo del desglose de una cancelada antes de producción dice dónde está su costo;
  - lo muestran Finanzas › Rentabilidad e Inteligencia › Rentabilidad, que lo explican desde 29c5fac.
- **Cancelada antes de producción con un pago aplicado (AUD-59):**
  - `canceladaAntesDeProduccion` (`dominio/ingreso-neto.js`) marca el cargo de una orden cancelada antes de producción, con
    el mismo dato de D28 y AUD-37. Con saldo mayor que cero está «por decidir». Sigue fuera de ventas;
  - `GET /api/v1/finanzas/aging` saca esos saldos de los tramos y los lista en `por_decidir`: etiqueta, monto, cargos,
    clientes y la lista con orden, cliente, saldo, vencimiento y fecha de cancelación. Cada cliente trae su
    `por_decidir`, su total = tramos + por decidir y su vencido, que es el de sus tramos. `/finanzas/contadores` y
    `/finanzas/resumen` traen `aging_por_decidir`;
  - en Finanzas: recuadro ámbar «Orden cancelada · por decidir», columna «Por decidir» por cliente y un total que cuadra
    en Aging por vencimiento; línea aparte en el Resumen y en el panel lateral;
  - en Inteligencia › Finanzas, `aging` pasa a `{tramos, por_decidir}`, con los porcentajes sobre el saldo al corte, y la
    pantalla muestra «Orden cancelada · por decidir» bajo los rangos;
  - el DSO deja fuera del numerador lo por decidir, evaluado a cada corte: la orden ya cancelada y el saldo de ese
    instante. El denominador ya lo excluía. Su fórmula y sus hechos lo dicen (29c5fac);
  - sale de «por decidir» cuando su saldo llega a cero, por nota de crédito o pago, y vuelve si un reverso de pago le
    devuelve saldo. El saldo por cobrar y el vencido la siguen contando.
- **Pruebas:**
  - nuevas, sobre PostgreSQL real y con caso positivo y negativo: `dentistas-portal-cuenta.test.js` (2),
    `ingreso-costo-registro.test.js` (2) e `ingreso-por-decidir.test.js` (2);
  - al día: `ingreso-neto-periodos`, `ingreso-canceladas`, `finanzas` e `inteligencia`;
  - navegador: `tests/erp-ingreso-cartera.e2e.mjs` (3, nueva), también en Firefox con `NAVEGADOR=firefox`.
- **Corregido en la rama:** 8c5474c: la prueba de AUD-57 llevaba al pasado también la cancelación de las unidades y
  rompía el historial de Producción (H-12) en la suite completa.
- **Corregido por la revisión (c964b36):** el oráculo del DSO de `ingreso-canceladas.test.js` restaba lo por decidir que
  da el propio servidor. Si el servidor contaba por error la cancelada en producción como «por decidir», la prueba seguía
  en verde. Ahora exige que lo por decidir de Inteligencia no cambie y que, en `/finanzas/aging`, ese cargo siga en su
  tramo y fuera de la lista aparte. Con la mutación (sin «NOT llegoAProduccion»), falla.
- **Verificación de la rama** (c964b36):
  - lint sin avisos; `npm test` 107/107; build; archivos del área 98/98 (en 8c5474c; la prueba reforzada, 3/3);
    API completa 672/672;
  - las tres suites nuevas contra `dev` 845c549: fallan 5 de sus 6 pruebas; pasa la de permisos;
  - instalación real con `--instalar`: `instalacion-aprobacion` 1/1 e `instalacion` 1/1;
  - navegador: `erp-ingreso-cartera` 3/3 en Chromium y en Firefox, `erp-ingreso-neto` 2/2, `erp-finanzas` 9/9,
    `inteligencia-browser` (24 pasos) y `dentistas-recorrido` A–F;
  - volumen, con 2 036 órdenes, 67 canceladas y 1 955 cargos; todo dentro de presupuesto (entre paréntesis, §13.6.5):
    Finanzas › aging 21 ms y resumen 31 ms; Finanzas › Rentabilidad por orden 241 ms (202 ms); Inteligencia › Rentabilidad
    121 ms (65 ms); Inteligencia › Finanzas 32 ms (28 ms); la vista previa del portal 33 ms (31 ms); la ronda del tablero
    1,5 s;
  - los textos de 29c5fac se probaron antes en un worktree temporal: lint, build, `npm test` 107/107, 8 archivos de API
    38/38 y, en el navegador, `erp-ingreso-cartera` y `erp-ingreso-neto` 5/5;
  - no se corrió el clúster desechable: no hay migraciones ni privilegios nuevos.
- **Queda abierto:**
  - dos lecturas subieron frente a §13.6.5: Inteligencia › Rentabilidad y Finanzas › Rentabilidad. La causa probable es la
    subconsulta de `costoCanceladas`, que ahora recorre todas las canceladas hasta el fin de la ventana. Es una sola
    medición, muy por debajo del presupuesto (1 500 ms); conviene repetir el volumen antes de pasar a `main`;
  - una cancelada que en el periodo de su cancelación solo tenía material en custodia, resuelto en un periodo posterior,
    deja de listarse en el periodo de la cancelación: su «N orden(es)» baja y el aviso de custodia desaparece, aunque
    ningún importe cambia. Fijarlo exigiría reconstruir la custodia al cierre de cada periodo *(sigue abierto: pregunta en
    §13.8.4)*;
  - las preguntas de cartera de §13.7.4.

#### 13.7.3 Pantallas y órdenes (AUD-53 a AUD-55)

Rama `aud3/pantallas`, sin migración: 47d4bf1 (AUD-53), bd8f99d (AUD-54), a0f2e68 (AUD-55) y 2fbdfa0 (navegador); su
revisión, en 7ea0bd6. Fusionada en 10c00eb.

- **Pantalla de inicio de «Pagos y costos» (AUD-53):**
  - `pantallaInicio` (`apps/web/src/lib/orderConfig.js`) decide la entrada con los permisos de la sesión, no con el
    nombre del rol. Si el primer módulo visible es Inventarios solo por `inventario.costos` (sin `inventario.leer`,
    Inventarios muestra solo Compras, AUD-21) y la sesión tiene `nomina.leer`, abre Finanzas › Nómina productiva. Si no,
    abre el primer módulo visible, como antes. La barra no cambia de orden;
  - «Pagos y costos» junto con módulos que van después de Finanzas (Inteligencia, Dentistas o Configuración) también abre
    en Nómina. Con un módulo antes de Inventarios, con `inventario.leer` o sin `nomina.leer`, la entrada no cambia;
  - es también adonde se vuelve si el módulo pedido no es visible: «Mi cuenta › Volver» y los botones «← Órdenes».
- **Botones hacia pestañas de Inventarios (AUD-54):** sin `inventario.leer` no se muestran (`mostrarEnlaceInventarios`):
  - «Inventarios» en los materiales del detalle de una orden (Órdenes › Detalle completo y Producción › Detalle de orden)
    y «Ver kardex y lotes en Inventarios» en el detalle de partida (Producción › Rutas de producción). Los tres llevan a
    Consumo por UP, y `DashboardPage` ya no les pasa `onOpenInventarios`;
  - en Inteligencia › Inventario/Compras: «Ver en Inventarios» (Valor), «Ver reorden» y «Ver proveedores»;
  - en Inteligencia › Hoy: «Ir a Inventarios» de las alertas de materiales faltantes (Reservas) y de SKU bajo reorden.

  No cambian los botones hacia Compras («Compras en Inventarios» de Finanzas y «Ver compras» de Inteligencia), la barra, el
  panel lateral de Inventarios ni la etiqueta «Inventarios» de los ajustes de Configuración, que abre el módulo en su
  pestaña de inicio. Finanzas › Inventario · valuación ya exigía `inventario.leer` (AUD-21). La campana de avisos y
  «Solicitar repuesto» de Equipos no navegan. La revisión buscó en todo `apps/web/src` cada navegación hacia Inventarios y
  confirmó que la lista está completa.
- **«Aprobar orden» con un precio faltante, sin la economía (AUD-55):**
  - «sin la economía» es sin `ordenes.economia` ni `finanzas.leer`: el mismo criterio que ya oculta los importes
    (`verEconomia` en el servidor y `pricing.visible` de la cotización en la web);
  - en la revisión, el botón se deshabilita y, justo encima, a la vista y en `aria-describedby`, dice «Falta el precio de
    <concepto> (trabajo N): lo aprueba quien ve la economía (importe manual) o se agrega a la lista». Si faltan varios, se
    nombran todos con su trabajo, como en AUD-28. Reemplaza «Sin precio: … La aprobación será rechazada hasta
    capturarlos.», y «Requiere corrección» sigue disponible;
  - el rechazo `PRECIOS_PENDIENTES` dice lo mismo a quien no ve la economía; quien la ve conserva «sin precio de lista
    para: …». Sin la economía, el aviso del rechazo ya no sugiere el importe manual. Con la economía, nada cambia.
- **Pruebas:**
  - `orden-aprobar-sin-economia.test.js` (2, nueva): sin la economía (Coordinación y un rol que solo revisa) y con ella
    (Administración y roles con `ordenes.economia` o con `finanzas.leer`); varios conceptos; la misma clave repite el
    rechazo; nada se aprueba;
  - `tests/erp-pantallas-aud53-55.e2e.mjs` (4, nueva): los roles se asignan con `asignarRol` y `definirRol`, y vuelven a
    los de fábrica al terminar;
  - en `tests/erp-precio-aprobacion.e2e.mjs` cambió el texto que se espera de Coordinación, y la prueba comprueba el botón
    deshabilitado.
- **Corregido por la revisión (7ea0bd6):** si el precio se retiraba mientras Coordinación tenía abierta la revisión, el
  servidor rechazaba con el texto de AUD-55, pero el diálogo seguía con la cotización vieja: «Aprobar orden» habilitado y
  sin la explicación hasta cerrarlo y abrirlo. Ahora, sin la economía, el rechazo `PRECIOS_PENDIENTES` vuelve a leer la
  cotización, y el botón queda deshabilitado con la explicación en el mismo diálogo. Lo fija `erp-pantallas-aud53-55`
  (prueba de AUD-55, paso 2): sin el arreglo, 0/1.
- **Verificación de la rama:**
  - lint sin avisos; `npm test` 107/107; build; oráculo 70/70 · 44/44 · 10/10;
  - `orden-aprobar-sin-economia` 2/2; API completa 668/668; instalación real 1/1;
  - `erp-pantallas-aud53-55` 4/4 y `erp-precio-aprobacion` 3/3, en Chromium y en Firefox 155;
  - regresión en Chromium: `erp-browser` 13/13, `erp-cierre` 10/10, `erp-bloque-a` 3/3, `erp-bloques` 11/11,
    `erp-rutas-alternas` 1/1, `erp-pagos-costos-dec5` 1/1, `erp-compras-costos` 7/7, `erp-finanzas` 9/9,
    `erp-inventarios-navegacion` 2/2 e `inteligencia-browser` (24 pasos);
  - sin fugas: el texto nuevo solo nombra conceptos que la cotización ya da a quien no ve importes;
  - no se corrió el clúster desechable: no hay migraciones ni privilegios nuevos.
- **Queda abierto:**
  - el botón «← Órdenes» de cada módulo se ve también sin acceso a Órdenes y lleva a la pantalla de inicio. Para quien
    solo tiene «Pagos y costos», en Finanzas no hace nada y en Inventarios lleva a Finanzas. Ya era engañoso antes de la
    rama; ocultarlo o renombrarlo toca las páginas de todos los módulos *(decidido en AUD-66 y construido el 2026-10-08,
    §13.8.2: «← Inicio»)*;
  - al construir AUD-44 (etapa 6), un aviso que abra una pestaña de Inventarios distinta de Compras debe seguir AUD-54
    *(desde AUD-65, la regla general es `puedeAbrir`, §13.8.2)*;
  - en el detalle de partida sigue a la vista «Lotes, consumo y devoluciones se consultan en Inventarios», también para
    quien no los consulta. Es texto, no botón;
  - la pregunta de los enlaces de §13.7.4.

#### 13.7.4 Preguntas para David

**Decididas por David el 2026-10-07** (`ERP-DECISIONES-PENDIENTES.md` §4.13). Las que piden código se construyeron el
2026-10-08 (§13.8); AUD-63 no cambia nada:
- «OC-… por aprobar»: AUD-62;
- dos avisos en una regla: AUD-61;
- destinatario de cuarentena: AUD-63;
- reglas de una instalación anterior: AUD-64 (cada actualización crea las que falten);
- DSO de cortes pasados: AUD-67;
- vencidos: AUD-68;
- «decidido, se cobra»: AUD-69;
- destajo calculado después y cancelada en producción con cargo: AUD-70;
- enlaces hacia pestañas: AUD-65;
- botón «← Órdenes»: AUD-66.

Quedan abiertas, como menores, la audiencia del aviso de resolución y el estado «leído» para destinatarios futuros. La
devolución de dinero sigue en FIN-04.

Preguntas nuevas, todavía sin decisión:

- **Avisos y nómina:**
  - **«OC-… por aprobar» con «aprobador distinto».** AUD-51 solo cubre la solicitud. Los avisos «por aprobar» de una
    orden de compra siguen llegando a quien la creó o la editó, aunque con esa política no puede aprobarla. ¿Se le deja
    fuera también? *(Decidida en AUD-62 y construida el 2026-10-08, §13.8.1: también quedan fuera.)*
  - **Dos avisos en una regla.** `inventario.compra` controla «… por aprobar», que va a quien aprueba compras, y «OC
    aprobada», que va a quien compra. Si se elige un destinatario, los dos avisos van a ese permiso; la pantalla ya lo
    advierte. ¿Se separan en dos tipos, para configurarlos por separado? *(Decidida en AUD-61 y construida el
    2026-10-08, §13.8.1: dos tipos, cada uno con su regla.)*
  - **Destinatario del aviso de cuarentena del destajo.** `destajo.cuarentena` lo escribe la base (025) para
    `destajo.registrar`. Su regla lo enciende o lo apaga, pero no cambia su destinatario, y la pantalla lo muestra fijo.
    ¿Debe poder cambiarse? Haría falta una migración que reemplace `destajo_materializar`. *(Decidida en AUD-63: sigue
    fijo, sin cambios.)*
  - **Reglas de una instalación anterior a AUD-47.** `instalar` corre una sola vez, así que una instalación hecha antes no
    recibe las reglas de fábrica: sus avisos salen igual, pero Configuración no los lista ni los deja ajustar. Hoy no hay
    ninguna instalación real. ¿Se agrega un comando del dueño que cree las reglas que falten, sin tocar las existentes?
    *(Decidida en AUD-64 y construida el 2026-10-08, §13.8.1: cada `npm run migrar` crea las que falten.)*
  - **La resolución y el destinatario de la solicitud.** `nomina.cancelacion_resuelta` tiene su propia regla, que de
    fábrica va al mismo permiso que la de la solicitud. Si el laboratorio cambia el destinatario de una y no el de la
    otra, la resolución llega a otra audiencia. ¿Debe seguir siempre al destinatario de la solicitud, o basta con su
    propia regla?
  - **«Leído» para quien reciba el permiso después.** La solicitud resuelta queda leída para quienes hoy reciben su aviso.
    Quien reciba después el permiso de aprobar nómina la verá sin leer. ¿Hace falta un estado «resuelto» que valga
    también para los destinatarios futuros? Pediría una migración y otra forma de calcular «leído».
- **Cartera e ingreso:**
  - **DSO de cortes pasados (AUD-59 con R-194).** En el comparador («vs. corte del …») y en un periodo pasado, el
    numerador cuenta el saldo de las órdenes que se cancelaron antes de producción después de ese corte. Mientras tanto,
    su venta ya salió del denominador de ese periodo (R-194). En un sondeo con una sola orden, el comparador pasó de 96.9 a
    107.9 días. Ya pasaba antes, también con las canceladas con nota automática (D28), y ninguna prueba lo cubre. ¿El
    numerador de un corte pasado debe dejar fuera las órdenes hoy canceladas antes de producción, como el denominador, o
    solo las que siguen por decidir? Cada lectura cambia de forma distinta cifras ya informadas. *(Decidida en AUD-67 y
    construida el 2026-10-08, §13.8.3: fuera del saldo en cualquier corte.)*
  - **Vencidos y alerta «Cartera vencida» con lo por decidir.** El KPI «Saldo vencido», los vencidos de Finanzas
    (contadores, Resumen, Cuentas por cobrar y la insignia de Aging por vencimiento) y la alerta «Cartera vencida» de
    Inteligencia, con su hoja «Antigüedad de mora», lo siguen contando. Por eso una misma orden sale aparte en
    Inteligencia › Finanzas y dentro de un rango de mora en la hoja de la alerta. ¿Lo dejan fuera, como la antigüedad?
    *(Decidida en AUD-68 y construida el 2026-10-08, §13.8.3: sale de todos los vencidos y se muestra aparte.)*
  - **«Decidido, se cobra».** Si cobranza decide cobrar parte o todo el cargo de una cancelada antes de producción (por
    ejemplo, una cuota de cancelación), no hay forma de registrarlo: el saldo sigue «por decidir» y fuera del DSO hasta que
    se paga. ¿Se agrega una resolución explícita, con quién, cuándo y por qué, o lo cobrable se emite como nota de cargo
    aparte y el cargo de la orden se acredita? *(Decidida en AUD-69 y construida el 2026-10-08, §13.8.3: «se cobra» o «se
    acredita», con motivo.)*
  - **Pago aplicado y devolución.** Si cobranza acredita el resto, el pago que aplicó la persona queda aplicado a una orden
    cancelada. Devolver el dinero sigue sin definirse (FIN-04).
  - **Destajo calculado después (AUD-57 con AUD-58).** Un destajo ya registrado cuyo monto se conoce al calcular la
    nómina, después de informado el periodo de la cancelación, cambia ese periodo de «sin cálculo» a un monto. ¿Basta el
    aviso actual (las participaciones sin cálculo de nómina no suman), o debe contar en la fecha del cálculo? *(Decidida
    en AUD-70 y construida el 2026-10-08, §13.8.3: cuenta en la fecha del cálculo.)*
  - **Cancelada en producción con cargo (AUD-57).** AUD-57 cubre el «costo de órdenes canceladas». La cancelada en
    producción con cargo es una fila (AUD-37): lo que se le registra después de cancelarla, por ejemplo lo entregado que se
    pierde al mes siguiente, suma a su fila en el periodo de su cargo, aunque ya esté informado. Lo mismo pasa con
    cualquier orden. ¿La fila de una cancelada también debe contar cada costo en su fecha? *(Decidida en AUD-70 y
    construida el 2026-10-08, §13.8.3: lo de después va al costo posterior del periodo en que se conoce.)*
- **Pantallas:**
  - **Enlaces hacia una pestaña que la sesión no ve.** AUD-54 trata solo a quien no tiene `inventario.leer`. Hoy «Compras
    en Inventarios» (Finanzas › Compras y CxP) y «Ver compras» (Inteligencia) se ofrecen a quien lee el inventario sin ver
    Compras, y «Ver en Inventarios» (Valor) a quien no tiene el permiso de costos. En los tres casos Inventarios abre en
    Resumen, sin explicación. A quien lee Inteligencia sin ningún acceso a Inventarios, «Ver compras» lo deja en su
    pantalla de inicio. ¿Un enlace hacia una pestaña de Inventarios debe seguir también los permisos de esa pestaña? El
    verificador sugiere mostrarlo solo si la sesión ve la pestaña de destino. *(Decidida en AUD-65 y construida el
    2026-10-08, §13.8.2: un botón solo se muestra si la sesión puede abrir su destino.)*

#### 13.7.5 Verificación conjunta

Sobre `dev` 10c00eb, con las tres ramas fusionadas y los ajustes que pidieron sus verificadores:
- lint; `npm test`, 112/112; build;
- suite de API con el arnés: 686/686;
- instalación real con `--instalar`: `instalacion-aprobacion` 1/1 e `instalacion-avisos` 2/2;
- clúster desechable: privilegios 37/37, instalación 4/4 y migrador 30/30;
- navegador, en tres carriles: 41 corridas, 199 de 200 pruebas aprobadas. La que falló fue la 6 de `erp-browser`:
  esperaba un aviso emergente, «UP-4 regresada», que con la máquina cargada se fue antes de tiempo. Sola dio 13/13;
- volumen: 2 000 órdenes generadas (2 036 con la semilla) y 1 955 cargos, repartidos en un año. Todas las lecturas quedaron
  dentro de su presupuesto:
  - Finanzas › Rentabilidad por orden 241 ms, Inteligencia › Rentabilidad 111 ms, Inteligencia › Finanzas 41 ms, Inteligencia
    › Hoy 209 ms, Antigüedad de Finanzas 20 ms y la vista previa del portal 31 ms;
  - la ronda del tablero con 20 usuarios, 1,6 s.

La base de trabajo de David se recreó otra vez el 2026-10-07 por la noche, con migraciones hasta la 068 y la semilla al día,
que crea las 55 reglas de aviso del catálogo. No tenía datos propios. Su API se reinició.

### 13.8 AUD-61 a AUD-70 (2026-10-08)

David decidió AUD-61 a AUD-70 el 2026-10-07 por la noche, sobre las preguntas de §13.7.4 (`ERP-DECISIONES-PENDIENTES.md`
§4.13). AUD-63 no cambia nada: el aviso de cuarentena del destajo sigue fijo en «Destajo · Registrar». Las otras nueve se
construyeron el 2026-10-08 en tres ramas con archivos separados. Cada rama tuvo su revisión adversarial, que corrigió lo que
encontró. Las tres están fusionadas en `dev`, en este orden: `aud4/avisos2` (b791071), `aud4/cartera2` (73979d8) y
`aud4/pantallas2` (f67bd4b). Migración nueva: 069.

Las ramas dejaron listos cambios para archivos fuera de su lista. Entraron en `dev` después de la fusión de cada una:
- 9186894, tras `aud4/avisos2`: las pruebas de Configuración sin la nota de las dos audiencias, y el recorrido
  `f3-inventarios` con las etiquetas nuevas. Sin ellas, `npm test` fallaba 1 de 112 y `f3-inventarios` se detenía;
- da46d98, tras `aud4/cartera2`: la decisión de cobranza pasa de la 070 a la 069, porque no había 069 y el migrador exige
  que lo aplicado sea el principio de la lista de archivos; y el panel lateral de Finanzas, Cobranza y Estados de cuenta
  muestran «por decidir» aparte del vencido;
- 7ee20e9, tras `aud4/pantallas2`: «Abrir Finanzas · Rentabilidad» y «Abrir Finanzas · Compras y CxP» de Inteligencia
  solo si la sesión puede abrir esa pestaña; se quita `verCompras`, que ya no se usaba; la guía de módulos describe
  `puedeAbrir` y el botón de volver; y el recorrido manual de navegador del CI corre `erp-invitacion` con `--instalar`.

Dos cambios quedaron listos y sin aplicar, porque esperan decisión de David: los vencidos de Dentistas (`dominio/crm.js` y
`modulos/dentistas.js`) y la política «Bloquear aprobación con saldo vencido» al aprobar (`modulos/tablero-ordenes.js`).
Están en §13.8.3 y §13.8.4.

#### 13.8.1 Avisos de compras y reglas que faltan (AUD-61, AUD-62 y AUD-64)

Rama `aud4/avisos2`, sin migración: f98cc95 (AUD-61 y AUD-62), 031f78e (AUD-64) y 5639fdb (la franja de Nómina productiva
en singular); su revisión, en e92e9f3. Fusionada en b791071; las pruebas de Configuración, en 9186894.

- **Dos avisos de compras, cada uno con su regla (AUD-61):**
  - «Compra por aprobar» conserva el código `inventario.compra`: la solicitud y la orden de compra por aprobar. Su
    audiencia de fábrica es `inventario.aprobar_compras`. Conserva el código porque cuatro de las cinco llamadas eran «por
    aprobar»: así, una regla de `inventario.compra` que el laboratorio ya ajustó sigue valiendo para él;
  - «OC aprobada» es el tipo nuevo `inventario.oc_aprobada`, para `inventario.comprar`;
  - el catálogo (`apps/api/src/avisos-catalogo.js`) tiene ahora 56 tipos, y ninguno usa la forma `audiencias`.
    `abastecimiento.js` usa las constantes `AVISO_POR_APROBAR` y `AVISO_OC_APROBADA`;
  - Configuración › Notificaciones los nombra «Compra por aprobar (solicitud u orden de compra)» y «OC aprobada, lista para
    enviarse al proveedor»: ninguno contiene a otro ni se confunde con «Orden aprobada». Ya no hay nota de las dos
    audiencias (`AVISOS_NOTA` queda vacío);
  - la regla de `inventario.compra` de una base anterior, sin destinatario («Predeterminado del módulo»), sigue mandando
    «Compra por aprobar» solo a quien aprueba compras, que es la audiencia del código;
  - los avisos «OC-… aprobada» ya emitidos conservan el tipo `inventario.compra`: los avisos no se editan.
- **«OC-… por aprobar» sin quien la creó o la editó (AUD-62):**
  - los tres avisos «OC-… por aprobar» salen de una sola función, `avisarOcPorAprobar`: al crear la OC con precios, al
    editarla con un cambio relevante y al completar sus precios;
  - con «aprobador distinto», dejan fuera a quien creó la OC y a quien hizo su último cambio relevante (`edited_by`). Son
    las mismas personas que `aprobarOrdenCompra` rechaza con 409 `APROBADOR_DISTINTO`. Al crearla, solo queda fuera quien
    la crea. Usa las dos personas fuera de la 068 (`exceptUserIds`, AUD-51); `notify()` no cambió;
  - con la política apagada llega, como antes, a todos los que aprueban compras. Los avisos anteriores de la misma OC no
    cambian.
- **Reglas de aviso que faltan al actualizar (AUD-64):**
  - `migrate.js` (`npm run migrar` y `npm run erp:migrate`) tiene un paso nuevo. Corre en la misma transacción, después de
    aplicar las migraciones y de comprobar los privilegios. Crea con `crearReglasDeFabrica` (`ON CONFLICT DO NOTHING`) las
    reglas que le falten al laboratorio de la base, con el comportamiento de fábrica, y nunca toca las que existen,
    ajustadas o no. Es idempotente;
  - una base sin laboratorio no recibe nada: las reglas las crean `npm run instalar` o la semilla;
  - si crea alguna, lo dice en su salida y deja «reglas_aviso_creadas» en la bitácora (módulo `configuracion`, entidad
    `regla_aviso`): los tipos y cuántos son, la herramienta «migrar», el dueño de la base como ejecutor y el entorno. La
    entrada se atribuye al primer administrador, el de «laboratorio_instalado»; en una base sembrada, a quien tiene la
    concesión directa de administrar accesos. Si no hay ninguno, la actualización falla con un mensaje claro y no aplica
    nada;
  - una regla nueva no hereda los ajustes de otra: si un laboratorio había apagado `inventario.compra` antes de AUD-61, «OC
    aprobada» llega con el panel encendido al actualizar y sale para quien compra hasta que la apague. Hoy no hay
    instalaciones reales;
  - `crearReglasDeFabrica` devuelve ahora los tipos que creó, e `instalar` cuenta cuántos. Sin migración ni privilegios
    nuevos.
- **Franja de Nómina productiva:** con una sola regla de cuatro ojos apagada dice «Regla de cuatro ojos apagada: X. La
  apagó … Cada operación que la usa queda en la bitácora.». Con dos o más sigue en plural. Es una corrección de redacción,
  sin decisión (§13.7.1).
- **Pruebas:**
  - `avisos-compras.test.js`, 10 (5 nuevas: tres de AUD-61, una de ellas «en una base anterior», y dos de AUD-62, con la
    política encendida y apagada);
  - `avisos-reglas.test.js`, 3 (la nueva de AUD-64, sobre la base sembrada), y `tests/instalacion-avisos.e2e.mjs`, 3 (la
    nueva, «AUD-64 en una instalación real…», con el migrador real). Simulan una base anterior borrando reglas como dueño;
  - ajustadas: `compras-aprobacion.test.js` («AUD-61…»), `tests/avisos-catalogo.test.mjs` (el migrador usa el catálogo;
    la cota de llamadas leídas baja de 60 a 55, porque los tres avisos de la OC salen de una llamada),
    `tests/instalacion.e2e.mjs`, `tests/configuracion-formularios.test.mjs` y
    `tests/configuracion-browser/f3-inventarios.mjs`;
  - navegador: `tests/erp-nomina-cuatro-ojos.e2e.mjs`, 5 («AUD-46…» compara el singular y, desde la revisión, el plural).
- **Corregido por la revisión (e92e9f3):**
  - faltaba la prueba del camino de actualización de AUD-61: la rama quitó la única prueba de la regla de
    `inventario.compra` sin destinatario, que es la de fábrica de AUD-47 y la que conservan las bases anteriores. La nueva,
    «AUD-61 en una base anterior…», comprueba que con esa regla «Compra por aprobar» de la solicitud y de la OC llega solo
    a quien aprueba compras, que Almacén no lo ve y que «OC aprobada» sale con su propia regla, para quien compra;
  - la prueba de la franja solo cubría el singular: una condición mal escrita (por ejemplo, `>= 1`) seguía en verde. Ahora
    `erp-nomina-cuatro-ojos` apaga dos reglas en la misma versión y exige el plural, sin el singular; al terminar deja la
    política como estaba. Con esa mutación, la prueba falla.
- **Verificación de la rama** (e92e9f3):
  - lint sin avisos; build; `npm test` 111/112: la que fallaba, «AUD-47: una etiqueta por cada tipo…», pasa con el ajuste
    de 9186894 (112/112);
  - API del área (`avisos-compras`, `avisos-reglas`, `compras-aprobacion` y `compras-costos`) 33/33; `avisos-compras` con
    la prueba de la revisión, 10/10; API completa 692/692;
  - instalación real con `--instalar`: `instalacion-avisos` 3/3, con el migrador real, e `instalacion-aprobacion` 1/1;
  - navegador, en Chromium: `instalacion` con `--instalar` 2/2, `erp-nomina-cuatro-ojos` 5/5, `erp-nomina-correcciones`
    3/3, `erp-compras` 3/3 y `erp-compras-costos` 7/7 al repetirla (6/7 la primera vez, por la intermitencia de «AUD-35…»,
    §13.8.2); el recorrido `f3-inventarios` con el ajuste de 9186894, correcto;
  - en Firefox 155: la franja en singular y Configuración › Notificaciones con las dos etiquetas y sus destinatarios, sin
    errores de página;
  - clúster desechable: privilegios 37/37, instalación 4/4 y migrador 30/30.
- **Queda abierto:**
  - el contrato `apps/api/src/contracts/inventory-compras.contract.md` tampoco recoge AUD-61 ni AUD-62 (ya estaba
    atrasado, §13.7.1);
  - el paso del CI «Instalación real, reglas de aviso de fábrica y su ajuste (AUD-47)» también prueba AUD-64, pero su
    nombre no lo dice. No hace falta para que pase;
  - las preguntas de avisos de §13.8.4.

#### 13.8.2 Pantallas (AUD-65 y AUD-66)

Rama `aud4/pantallas2`, sin migración: 39bd45f (AUD-65 y AUD-66), d98fb8f (pruebas) y 773d206 (la barra de módulos y la
pantalla de inicio usan `canSeeModule`); su revisión, en e73692d. Fusionada en f67bd4b; lo de otros archivos, en 7ee20e9.

- **Regla central de pestañas (AUD-65):**
  - en `apps/web/src/lib/orderConfig.js`: `canSeeModule(módulo, can)` (la lectura de `MODULES`); `BASE_PESTANAS` y
    `PERMISO_PESTANA`, con las reglas que cada página tenía copiadas; `pestanaVisible(módulo, pestaña, can)`; y
    `puedeAbrir(módulo, pestaña, can)`, que exige además ver el módulo. Sustituye a `mostrarEnlaceInventarios` (AUD-54);
  - las reglas son las de antes. En Inventarios, sin `inventario.leer` solo Compras (AUD-21); Valor exige
    `inventario.costos` (AUD-03); Recepción, Carga inicial, Compras y Equipos, su permiso. En Finanzas, `finanzas.leer`,
    salvo Nómina productiva (`nomina.leer`) y la valuación (`inventario.costos`), por DEC-5; Activos exige además
    `equipos.leer`. En Producción, Destajo con `destajo.leer` o `destajo.registrar`. En Logística, Caja con
    `logistica.caja` o `finanzas.leer`, el mismo criterio del servidor;
  - las barras de Inventarios, Finanzas, Producción y Logística se filtran con `pestanaVisible`, sin copias de la regla; la
    barra de módulos y `pantallaInicio`, con `canSeeModule`. Logística ya no espera a sus opciones para decidir si muestra
    Caja;
  - `navegarA` (`DashboardPage`) no abre un destino que la sesión no puede abrir: si un botón se escapara, no lleva a otra
    pantalla.
- **Botones que ya no se muestran a quien no puede abrir su destino (AUD-65):**
  - Inteligencia: «Ver compras» y «Ver en Inventarios» (Valor) de Inventario/Compras; «Ver despacho», «Ver seguimiento»,
    «Ver alertas en Equipos» y «Ver bloqueos» de Logística/Activos; el «Ir a …» de las alertas de Hoy; y, desde 7ee20e9,
    «Abrir Finanzas · Rentabilidad» y «Abrir Finanzas · Compras y CxP»;
  - Finanzas: «Compras en Inventarios» de Compras y CxP (Dirección y Finanzas caían en Resumen); «Ver en Inventarios» de la
    valuación; «Ir a Caja de Logística»; los enlaces a Equipos de Activos; y las siete métricas de la barra lateral
    («Activos a reponer» exige ahora `finanzas.leer`, como su pestaña);
  - Órdenes: «Ver tablero de producción» y, en el menú ⋮ de cada orden (vista de teléfono), «Ver en producción». Atención
    a clientes ya no los ve;
  - Equipos: «Ir a Finanzas · Activos y reposición». Configuración: «Abrir Producción» de Estaciones;
  - dentro de cada módulo, los que llevan a una pestaña con permiso propio: Valor, Compras, Recepción y Caja, también
    desde las barras laterales de Inventarios y Logística;
  - los indicadores de la barra ejecutiva y la etiqueta del módulo afectado en cada ajuste de Configuración: el dato sigue
    a la vista, pero sin enlace.
- **Sin cambio a la vista (AUD-65):**
  - Dentistas: sus enlaces hacia Órdenes, Producción y Finanzas (fichas, historial, estado de cuenta y portal) usan ahora
    `puedeAbrir`, con el mismo resultado. «Ir a Finanzas» y «Estado de cuenta» se condicionan con poder abrir Finanzas ›
    Estados de cuenta, no Finanzas a secas: quien solo tiene «Pagos y costos» caería en Nómina productiva;
  - los botones hacia una pestaña que se abre con el mismo permiso que la de origen no cambian. La revisión rehízo el
    inventario de botones que navegan en todo `apps/web/src` y lo confirmó completo.
- **Botón de volver (AUD-66):**
  - `botonVolver(módulo, pestaña, can)` (`orderConfig.js`) y la prop `volver(pestaña)` en Producción, Inventarios,
    Finanzas, Logística, Inteligencia, Equipos, Dentistas, Configuración y el módulo en preparación. Los botones llevan
    `data-testid="modulo-volver"`;
  - quien ve Órdenes sigue viendo «← Órdenes», con el mismo destino;
  - quien no la ve tiene «← Inicio», hacia su pantalla de inicio (`pantallaInicio`: Finanzas › Nómina productiva para
    quien solo tiene «Pagos y costos», AUD-53; si no, el primer módulo de su barra). En ella el botón no aparece. Si la
    pantalla de inicio es una pestaña, desde otra pestaña del mismo módulo el botón lleva a ella; si es un módulo, no
    aparece en ninguna de sus pestañas;
  - en Configuración, el botón respeta el aviso de cambios sin guardar. «Mi cuenta › Volver» abre la pantalla de inicio y
    no aparece si la sesión no ve ningún módulo;
  - las páginas locales fuera del tablero (`/inventario/cuarentena` y `/inventario/recepcion`) no cambian: su enlace
    «Órdenes» abre la captura local.
- **Pruebas:**
  - `tests/navegacion-pestanas.test.mjs` (8, nueva, sin pilas, en `npm test`): Administración con los permisos de las
    migraciones; `puedeAbrir` por perfil, con positivo y negativo por cada pestaña con regla; ver el módulo es
    `MODULES.read`; la barra de cada página, dibujada en el servidor con la sesión de cada perfil, es la que dice
    `puedeAbrir`; los destinos de los botones existen; el «Ir a …» de Hoy lleva a todos a la misma pantalla;
    `botonVolver`; y el botón dibujado en los ocho módulos;
  - `tests/erp-pantallas-aud65-66.e2e.mjs` (4, nueva, también con `NAVEGADOR=firefox`): tres de AUD-65 y una de AUD-66.
    Los roles se asignan con los comandos reales y vuelven a los de fábrica al terminar;
  - `tests/erp-pantallas-aud53-55.e2e.mjs`: su caso de Inteligencia («AUD-54 y AUD-65 · Inteligencia…») espera lo que
    decide AUD-65.
- **Corregido por la revisión (e73692d):**
  - en Inteligencia › Hoy, «Ir a Finanzas» de la hoja «Cartera vencida» se mostraba con solo ver el módulo Finanzas. Quien
    ve la cartera con la economía de órdenes y entra a Finanzas solo por «Pagos y costos» caía en Nómina productiva, no en
    la cobranza. Ahora la hoja lleva a Finanzas › Resumen, y el botón exige poder abrirlo (`inteligencia/Hoy.jsx`). Lo
    fijan una prueba de `navegacion-pestanas` y otra de `erp-pantallas-aud65-66`, en Chromium y en Firefox; sin el
    arreglo, las dos fallan;
  - nada comprobaba que cada módulo dibuja el botón de volver con su pestaña actual: el navegador solo cubría Finanzas,
    Inventarios y Equipos. La prueba nueva de `navegacion-pestanas` dibuja los ocho módulos con la sesión real; falla si
    Finanzas pasa `null` en vez de su pestaña o si Logística no dibuja el botón.
- **Verificación de la rama** (e73692d):
  - lint sin avisos; `npm test` 120/120, con `navegacion-pestanas` 8/8; build; API completa 686/686;
  - navegador: `erp-pantallas-aud65-66` 4/4 en Chromium y en Firefox, y `erp-pantallas-aud53-55` 4/4. Relacionadas:
    `erp-finanzas` 9/9, `erp-inventarios-navegacion` 2/2, `erp-pagos-costos-dec5` 1/1, `erp-compras` 3/3,
    `erp-equipos-costos` 1/1, `erp-browser` 13/13, `erp-respuesta-perdida` 3/3, `erp-ingreso-cartera` 3/3 y
    `erp-compras-costos` 6/7, por la intermitencia de abajo;
  - las otras 31 suites `tests/erp-*.e2e.mjs`: 28 a la primera; `erp-material` 4/4 y `erp-nombre-visible` 1/1 al
    repetirlas (la primera vez, tiempos de espera con la máquina cargada), y `erp-invitacion` 2/2 con `--instalar`;
  - recorridos: `inteligencia-browser` (24 pasos), los tres de Logística, `dentistas-recorrido`, Configuración 18/18,
    `estimaciones-browser` (13 pasos) y `rutas-browser` (28 pasos). Instalación real: `instalacion-aprobacion` 1/1,
    `instalacion-avisos` 2/2 e `instalacion` 2/2;
  - barrido de solo lectura con nueve perfiles, sin errores; el número de pestañas de cada perfil coincide con las reglas;
  - no se corrió el clúster desechable ni el volumen: la rama no cambia la base ni las lecturas del servidor.
- **Queda abierto:**
  - `erp-compras-costos`, «AUD-35…»: a veces el primer Escape no cierra «Editar ART-…», abierto sobre el detalle del
    artículo (Inventarios › Catálogo); el segundo sí. Falla igual en `dev` (fadca99): en la rama, 3 de 14 corridas; en
    `dev`, 2 de 13. Es un diálogo anidado de Inventarios, anterior a esta tanda;
  - quien tiene solo `inventario.aprobar_compras` no veía Inventarios. Desde AUD-76 (`aud5/pantallas3`, §13.9), quien
    tiene solo aprobar compras, o solo comprar, ve Inventarios con solo Compras;
  - el destino de «Estado de cuenta» en la ficha de doctor: decidido en AUD-75 y construido en `aud5/pantallas3`
    (§13.9).

#### 13.8.3 Cartera e ingreso (AUD-67 a AUD-70, migración 069)

Rama `aud4/cartera2`: 2b2bf75 (AUD-67 a AUD-69 en la API, con la migración), 0ef5ae2 (AUD-70 en la API), b7084b2
(pantallas y navegador) y 7575eb8 (prueba de AUD-70); su revisión, en 645b382. Fusionada en 73979d8; la renumeración a 069
y el «por decidir» del panel lateral, Cobranza y Estados de cuenta, en da46d98.

- **DSO en cualquier corte (AUD-67):**
  - `fueraDelDso` (`dominio/ingreso-neto.js`) saca del saldo de cada corte, el de hoy y el del comparador, los cargos de
    las órdenes que hoy están canceladas antes de producción, aunque se cancelaran después de ese corte. Su venta ya salía
    del denominador en todos los periodos (R-194, AUD-25);
  - vuelven al saldo en los cortes desde que cobranza decide «se cobra» (AUD-69). En el corte de hoy, lo que el DSO deja
    fuera coincide con lo por decidir;
  - `saldoAl` (`dominio/inteligencia.js`) da `fuera_dso`, y el DSO lo usa en el numerador, ahora y en el comparador. La
    fórmula, los hechos y la cobertura del indicador dicen cuánto quedó fuera.
- **Vencidos sin lo por decidir (AUD-68):**
  - en Finanzas (`modulos/finanzas.js`), `SD_CTE` marca cada cargo como `por_decidir` o no, y lo por decidir sale de
    todos los vencidos: contadores (`cuentas_vencidas`, `vencido_total`), Resumen, Cuentas por cobrar, estado de cuenta «A
    hoy» (`a_hoy.vencido` y `a_hoy.por_decidir`), cobranza (`vencido` y `por_decidir` por cliente) y el aviso «Saldo
    vencido», que ya no avisa por él. Su parte vencida se informa aparte en `vencido_por_decidir`;
  - en Cuentas por cobrar, el cargo tiene el estado `por_decidir`: el filtro «Vencidos» ya no lo trae y hay uno nuevo,
    «Orden cancelada · por decidir». Cada cuenta y cada dentista dicen «por decidir $…»;
  - en Inteligencia, el indicador «Saldo vencido», la alerta «Cartera vencida» con su hoja «Antigüedad de mora», el saldo
    vencido del top de clientes, los hechos y la fórmula ya no lo cuentan, y lo informan aparte;
  - en pantalla, la tarjeta «Saldo vencido» del Resumen dice «aparte, orden cancelada · por decidir: $… vencido», y Aging e
    Inteligencia › Finanzas explican que eso no es vencido. Desde da46d98, también el panel lateral de Finanzas, Cobranza
    y Estados de cuenta lo muestran aparte;
  - las cifras cuadran, en la API y en el navegador: el vencido de antes es el vencido de ahora más la parte vencida por
    decidir. Lo por decidir completo, vencido o no, sigue aparte en la antigüedad (AUD-59).
- **Decisión de cobranza (AUD-69, migración 069):**
  - tabla `collection_decisions`, con llaves compuestas con `laboratory_id` y motivo obligatorio. Nada se edita ni se
    borra (`immutable_record`), y un índice único admite un solo «se cobra» por cargo;
  - la guarda `guard_collection_decision` repite en la base las reglas del comando: solo escribe
    `registrarDecisionCobranza`; solo sobre el cargo de una orden cancelada antes de producción; «se cobra», por todo el
    saldo vigente; «se acredita», solo si el cargo sigue por decidir y con su nota de crédito de la misma operación, que
    deja el saldo en cero. El instante lo pone la base;
  - el runtime tiene SELECT e INSERT, declarados en `src/privilegios/069_decision_cobranza_por_decidir.js`. No trae datos;
  - comando `POST /api/v1/finanzas/cargos/:id/decision` (`registrarDecisionCobranza`), con `decision` (`se_cobra` o
    `se_acredita`), `reason` y `expected_account_revision`. Exige `finanzas.cobranza` y es idempotente con la clave de la
    operación. Responde 409 `SALDO_CAMBIO` si la cuenta cambió, y 409 `NO_POR_DECIDIR` si el cargo no está por decidir o
    ya se decidió cobrarlo;
  - «se cobra»: el cargo sale de «por decidir» y vuelve a su tramo, a los vencidos y al DSO desde ese instante. El cargo
    y su vencimiento no cambian, y la venta sigue fuera;
  - «se acredita»: nota de crédito por todo el saldo, con el mecanismo de las notas (`charge_credits`, folio NC-…). Basta
    `finanzas.cobranza`. La devolución del pago sigue fuera (FIN-04). Si después se reversa un pago, el saldo vuelve a
    quedar por decidir y hace falta otra decisión;
  - la bitácora registra `por_decidir_se_cobra` o `por_decidir_se_acredita` (y, con la nota, `nota_credito_registrada`),
    con quién, cuándo y el motivo. No sale aviso: el catálogo no tiene ese tipo;
  - en pantalla, «Decidir» está en Finanzas › Aging por vencimiento (línea «Orden cancelada · por decidir») y en el cargo
    marcado de Cuentas por cobrar, solo para quien gestiona la cobranza. De los roles propuestos, lo tienen Finanzas y
    Administración; Dirección ve lo por decidir sin el botón. Abre «Decisión de cobranza»: «Se cobra» o «Se acredita», el
    saldo vigente traído del servidor, motivo obligatorio y «Registrar decisión». Un cargo decidido dice «orden cancelada:
    cobranza decidió cobrarla el …».
- **Costos que se conocen después (AUD-70):**
  - el destajo de una cancelada que no es fila (va al «costo de órdenes canceladas») cuenta cuando se conoce su monto, es
    decir, cuando se calcula la nómina (`payroll_runs.calculated_at`). Un recálculo cuenta su diferencia en su propio
    periodo. El periodo de la cancelación sigue mostrando la participación como pendiente (`destajoAl` y
    `destajoVentanaCte`, `dominio/rentabilidad.js`);
  - la cancelada en producción con cargo: su fila, en el periodo de su cargo, lleva el costo que se conocía al cancelarse
    (el material hasta la cancelación, el que seguía en custodia en ese instante y el destajo ya calculado) y ya no cambia;
  - lo que se registra o se conoce después (una pérdida, una baja, el destajo calculado o recalculado) va a «Costo
    posterior de órdenes canceladas en producción» del periodo en que se conoce (`costoPosteriorCanceladas`):
    `costo_posterior_canceladas_en_produccion` en Finanzas › Rentabilidad y `costo_posterior_canceladas` en Inteligencia ›
    Rentabilidad. Lo registrado después de cancelar va ahí aunque sea el mismo día;
  - el desglose marca lo posterior (`posterior_a_cancelacion`, «después de cancelar · costo posterior») y lo que se
    conocía del destajo al cancelarse (`monto_al_cancelar` y `estado_al_cancelar`, «al cancelarse: …»);
  - en pantalla, Finanzas › Rentabilidad por orden tiene el recuadro «Costo posterior de órdenes canceladas en
    producción», con cada orden, la fecha de su cargo y la de su cancelación; Inteligencia › Rentabilidad muestra la misma
    línea. Los textos del costo de canceladas dicen «en la fecha en que se conoce».
- **Pruebas:**
  - nuevas, sobre PostgreSQL real y con caso positivo y negativo: `finanzas-decision-cobranza.test.js` (4),
    `finanzas-vencidos-por-decidir.test.js` (2), `ingreso-dso-cortes.test.js` (2) e `ingreso-costo-posterior.test.js` (2,
    que lleva instantes a periodos anteriores con SQL de dueño en la base del arnés);
  - al día: `inteligencia.test.js`, cuyo oráculo del vencido ya no cuenta lo por decidir;
  - navegador: `tests/erp-cartera-decision.e2e.mjs` (3) y `tests/erp-ingreso-posterior.e2e.mjs` (1), nuevas, también en
    Firefox con `NAVEGADOR=firefox`. Con `CARTERA_CAPTURAS=<carpeta>` o `INGRESO_CAPTURAS=<carpeta>` guardan una captura de
    cada vista.
- **Corregido en la rama:** 7575eb8: la prueba del destajo calculado después dependía de otras pruebas, porque la corrida
  de nómina incluye todas las participaciones pendientes. Ahora descuenta las órdenes canceladas ajenas cuya historia
  reescribe al llevar la corrida a P1. En la suite completa había fallado 1 de 696.
- **Corregido por la revisión (645b382):** la base aceptaba una decisión «se acredita» insertada directamente en dos casos
  que el comando no permite: sobre un cargo que cobranza ya había decidido cobrar, y con una nota de crédito de otra
  operación (por ejemplo, una nota normal por todo el saldo). La guarda los rechaza ahora con `NO_POR_DECIDIR` y
  `DECISION_INVALIDA`; el comando ya cumplía las dos reglas. La migración todavía no estaba en `dev`, así que se corrigió
  en su lugar. La prueba 4 de `finanzas-decision-cobranza.test.js` lo fija, con control negativo: con la guarda anterior
  falla «se acredita después de se cobra», y sin la regla de la misma operación falla la de la nota de otra operación.
- **Verificación de la rama** (645b382):
  - lint sin avisos; `npm test` 112/112; build;
  - API del área antes de corregir (13 archivos) 50/50; `finanzas-decision-cobranza` 4/4 después de corregir, y 3/4 en
    cada control negativo; API completa 696/696, con las auditorías del esquema y la prueba de deriva de privilegios;
  - instalación real con `--instalar`: `instalacion-aprobacion` 1/1, `instalacion-avisos` 2/2 e `instalacion` 2/2;
  - navegador: `erp-cartera-decision` y `erp-ingreso-posterior`, 4/4 en Chromium y 4/4 en Firefox, antes y después de
    corregir. Antes de corregir, en Chromium: `erp-ingreso-cartera` 3/3, `erp-ingreso-neto` 2/2, `erp-finanzas` 9/9 y
    `erp-bloques` 11/11;
  - los cambios para archivos fuera de la lista aplican sin conflicto (`git apply --check`);
  - no se corrió el clúster desechable, porque su proyecto de compose es compartido: la frontera de privilegios la cubren
    el migrador de cada arnés y la prueba de deriva. Tampoco el volumen.
- **Queda abierto:**
  - **Dentistas contaba lo por decidir como vencido** (la economía por clínica, la alerta «Saldo vencido con el
    laboratorio», el estado de cobro y el estado de cuenta). Construido en la tanda de AUD-71 a AUD-81: AUD-73, rama
    `aud5/vencidos` (§13.9);
  - **«Bloquear aprobación con saldo vencido»** y el contador `overdue_charges` de la cotización contaban lo por decidir.
    Construido en la tanda de AUD-71 a AUD-81: AUD-72, rama `aud5/vencidos` (§13.9);
  - en Finanzas › Pagos, «Distribuir automáticamente» propone aplicar un pago nuevo primero al saldo por decidir cuando es
    el más antiguo, y esa tabla lo muestra «N d vencido». Ya pasaba desde AUD-59;
  - las líneas del costo de canceladas nombran las órdenes con material entregado sin resolver según el estado vigente
    (AUD-57): al resolverse, una orden puede dejar de aparecer en la lista de un periodo pasado. Los importes no cambian;
  - el diálogo «Decisión de cobranza» se vacía durante la animación de cierre (unos 0,2 s). Es cosmético y sigue el patrón
    de los demás diálogos de Finanzas;
  - las preguntas de cartera de §13.8.4.

#### 13.8.4 Preguntas para David

**Decididas por David el 2026-10-08** (`ERP-DECISIONES-PENDIENTES.md` §4.13, AUD-71 a AUD-82):
- «se cobra» y la venta: AUD-71;
- «Bloquear con vencido»: AUD-72;
- Dentistas: AUD-73;
- quién acredita: AUD-74;
- estado de cuenta del doctor: AUD-75;
- solo aprobar compras: AUD-76;
- avisos viejos de la OC: AUD-77;
- destinatarios de la resolución: AUD-78;
- «leído» para destinatarios futuros: AUD-79;
- aviso de la decisión de cobranza: AUD-80;
- revertir una decisión: AUD-81;
- aviso de material sin resolver: AUD-82.

Los diffs de Dentistas y de «Bloquear con vencido» se construyeron y probaron en la tanda de AUD-71 a AUD-81 (§13.9).

Preguntas que dejó la tanda (las decididas el 2026-10-08 llevan arriba su número; siguen sin decisión «“Por aprobar” sin
aprobación obligatoria», «Texto de “aprobador distinto”» y «“Distribuir automáticamente” y lo por decidir»):

- **Avisos de compras:**
  - **Avisos «por aprobar» anteriores de una OC.** Los avisos no se editan. Si alguien recibió «OC-… por aprobar» y
    después edita la OC, con «aprobador distinto» ya no puede aprobarla, pero sigue viendo ese aviso; el nuevo ya no le
    llega. ¿Se marcan como leídos los anteriores al emitir uno nuevo, como en AUD-48, o basta así?
  - **«Por aprobar» sin aprobación obligatoria.** Editar una OC con un cambio relevante, o completar sus precios, manda
    «OC-… por aprobar» aunque «Aprobar solicitudes de compra» (`requiere_aprobacion`) esté apagada. Al crear la OC sí se
    revisa esa política. Ya pasaba antes de esta tanda. ¿Deja de salir el aviso al editar o completar precios cuando la
    aprobación no se exige?
  - **Texto de «aprobador distinto».** En Configuración › Inventarios › Compras, «Quien aprueba no puede haber solicitado»
    («Lo aplica Inventarios al aprobar») no dice que también vale para la orden de compra ni que quien no puede aprobar ya
    no recibe el aviso «por aprobar» (AUD-51 y AUD-62). El verificador propone agregar: «También vale para la orden de
    compra: quien la creó o la modificó no la aprueba, y quien no puede aprobar no recibe el aviso “por aprobar”». ¿Se
    cambia?
- **Pantallas:**
  - **«Estado de cuenta» de la ficha de doctor.** El botón del pie lleva a Finanzas en su primera pestaña (Resumen), no a
    Estados de cuenta ni a un cliente. AUD-65 trata de permisos, así que el destino no cambió. ¿Debe abrir el estado de
    cuenta? ¿De qué cliente, si el doctor trabaja con varias clínicas?
- **Cartera e ingreso:**
  - **«Se cobra» y la venta.** Desde «se cobra», el saldo vuelve al numerador del DSO, pero la venta de esa orden sigue
    fuera del denominador en todos los periodos (R-194, AUD-25): el DSO cuenta un saldo sin su venta, al revés de la
    simetría de AUD-67. Devolver la venta cambiaría ventas e ingreso neto. ¿Vuelve también la venta desde ese día?
  - **Lo por decidir al aprobar.** «Bloquear aprobación con saldo vencido» y el contador de cargos vencidos de la
    cotización lo siguen contando: un cliente cuyo único vencido es una orden cancelada por decidir no recibe
    aprobaciones. El cambio está listo, sin aplicar. ¿Lo por decidir sale también de ahí?
  - **Lo por decidir en Dentistas y en el portal.** Dentistas lo sigue contando como vencido (economía por clínica,
    alerta «Saldo vencido con el laboratorio», estado de cobro y estado de cuenta). El cambio está listo, sin aplicar; con
    él, en el estado de cuenta interno ese cargo tendría el estado «por_decidir». ¿Sale también de los vencidos de
    Dentistas? ¿Y cómo lo ve la clínica en el portal?
  - **Permiso de «se acredita».** Hoy basta `finanzas.cobranza`, porque la nota de crédito es consecuencia de la decisión
    de cobranza. ¿Debe exigir además `finanzas.facturar`, que es quien emite notas de crédito?
  - **Corregir un «se cobra» por error.** Las decisiones no se editan; hoy solo queda emitir una nota de crédito normal
    (`finanzas.facturar`). ¿Hace falta un comando de corrección?
  - **Aviso al decidir.** Registrar la decisión de cobranza no avisa a nadie; haría falta un tipo nuevo en el catálogo de
    avisos. ¿Se quiere?
  - **«Distribuir automáticamente» y lo por decidir.** En Finanzas › Pagos, la propuesta por vencimiento aplica un pago
    nuevo primero al saldo por decidir cuando es el más antiguo. ¿Se lo salta?
  - **Material en custodia en un periodo pasado.** Las líneas del costo de canceladas nombran las órdenes con material
    entregado sin resolver según el estado vigente: al resolverse, una orden puede dejar de aparecer en la lista de un
    periodo pasado, aunque ningún importe cambia. ¿Se congela ese aviso al cierre del periodo?

No se repreguntan: la devolución de dinero sigue en FIN-04. La audiencia del aviso de resolución de la nómina y el
«leído» para destinatarios futuros (§13.7.4) los decidieron AUD-78 y AUD-79, sin cambios.

#### 13.8.5 Verificación conjunta

Sobre `dev`, con las tres ramas fusionadas y los cambios de 9186894, da46d98 y 7ee20e9:

Sobre `dev` 7ee20e9, con las tres ramas fusionadas, la migración renumerada a 069 y los ajustes que pidieron sus verificadores:
- lint; `npm test`, 120/120; build;
- suite de API con el arnés: 702/702;
- instalación real con `--instalar`: `instalacion-aprobacion` 1/1 e `instalacion-avisos` 3/3;
- clúster desechable: privilegios 37/37, instalación 4/4 y migrador 30/30, este con la 069 renumerada;
- navegador, en tres carriles: 46 corridas, 208/208 pruebas, sin fallas;
- volumen: 2 000 órdenes generadas (2 036 con la semilla) y 1 955 cargos en un año, en una base temporal que el arnés borra
  al terminar. Todas las lecturas quedaron dentro de su presupuesto:
  - Finanzas › Rentabilidad por orden 286 ms, Inteligencia › Rentabilidad 251 ms, Inteligencia › Hoy 258 ms, Inteligencia ›
    Finanzas 36 ms y Antigüedad de Finanzas 16 ms;
  - la ronda del tablero con 20 usuarios, 2,0 s;
  - Rentabilidad sube en cada tanda: 111 → 251 ms en Inteligencia y 241 → 286 ms en Finanzas. Está lejos del presupuesto
    de 1 500 ms, pero hay que vigilarla.

La base de trabajo de David se recreó en la 069 con la semilla al día (56 reglas de aviso). Se borraron dos bases de prueba
viejas de su clúster, `…_test_api` y `…_test_navegador`, que estaban en la migración 034 y nada usaba (pedido de David,
2026-10-08).

### 13.9 AUD-71 a AUD-81 (2026-10-08)

David decidió AUD-71 a AUD-82 el 2026-10-08, sobre las preguntas de §13.8.4 (`ERP-DECISIONES-PENDIENTES.md` §4.13).
AUD-78, AUD-79, AUD-80 y AUD-82 no cambian nada. Las otras ocho se construyeron el mismo día en tres ramas con archivos
separados. Cada rama tuvo su revisión adversarial. Las tres están fusionadas en `dev`, en este orden: `aud5/cobranza`
(cc40188), `aud5/vencidos` (5438659) y `aud5/pantallas3` (a2e0595). Migración nueva: 070.

Las ramas dejaron listos cambios para archivos fuera de su lista. Entraron en `dev` en dba65ee, después de las tres
fusiones:
- `modulos/dentistas.js` y `dentistas/Estadisticas.jsx` (AUD-71): Estadísticas muestra aparte lo decidido «se cobra»
  (`canceladas_se_cobra`, recuadro `dent-canceladas-se-cobra`), la definición del facturado lo incluye y el promedio por
  orden de la ficha ya no lo cuenta;
- los oráculos de `inteligencia.test.js` e `inteligencia-concentracion.test.js` cuentan las decisiones y sus reversiones
  (AUD-71 y AUD-81);
- la tarjeta lateral «Solo Compras» (`InventariosSummary.jsx`) menciona la captura de precios solo con `inventario.costos`
  (AUD-76);
- Configuración › Finanzas › Política de crédito: «No cuenta el saldo de una orden cancelada que cobranza aún no decide»
  (AUD-72).

#### 13.9.1 Cobranza (AUD-71, AUD-74 y AUD-81, migración 070)

Rama `aud5/cobranza`: cac8a4c (servidor y migración) y 3c1f8a5 (web y navegador); su revisión, en 10a73bc y 8664165.
Fusionada en cc40188.

- **«Se cobra» es venta desde ese día (AUD-71):**
  - `movimientosIngreso` (`dominio/ingreso-neto.js`) suma lo decidido (el saldo al decidir) en la fecha de la decisión y
    resta cada reversión en la suya. Ningún periodo anterior cambia. El cargo y las notas de la cancelada siguen fuera de
    ventas (R-194);
  - va aparte, como «Cancelada · se cobra (decisión de cobranza)»: en Finanzas › Rentabilidad (en el ingreso neto), en
    Inteligencia › Rentabilidad (recuadro y renglón por sede) y, desde dba65ee, en Dentistas › Estadísticas;
  - el DSO cuenta saldo y venta juntos desde la decisión, y deja los dos fuera desde la reversión.
- **«Se acredita» pide facturar (AUD-74):**
  - el comando de la decisión responde 403 a «se acredita» sin `finanzas.facturar`, antes de reservar la clave: no
    escribe nada. «Se cobra» sigue solo con `finanzas.cobranza`;
  - `GET /finanzas/aging` da `puede_acreditar`. En el diálogo, «Se acredita» queda deshabilitada con la explicación a la
    vista.
- **«Revertir decisión» (AUD-81, migración 070):**
  - comando `POST /api/v1/finanzas/decisiones-cobranza/:id/reversion` (`revertirDecisionCobranza`): `finanzas.cobranza`,
    motivo obligatorio y `expected_account_revision`. Responde 409 `NO_REVERSIBLE` a una «se acredita» y 409
    `YA_REVERTIDA` a una decisión ya revertida;
  - el saldo vuelve a «por decidir»: sale otra vez de los tramos, de los vencidos y del DSO, y cobranza decide de nuevo;
  - la 070 crea `collection_decision_reversals`, solo de alta, con la guarda `guard_collection_decision_reversal`. Agrega
    `collection_decisions.decision_round` y cambia el índice a una «se cobra» por cargo y ronda. Reemplaza
    `guard_collection_decision`: con una «se cobra» vigente no admite otra decisión;
  - la bitácora guarda la decisión (`por_decidir_se_cobra`) y la reversión (`decision_cobranza_revertida`);
  - «Revertir decisión» está en Finanzas › Aging por vencimiento (recuadro «Cancelada · se cobra») y en el cargo de
    Cuentas por cobrar, para quien gestiona la cobranza. Un cargo revertido dice «“se cobra” revertida el …».
- **Pruebas:**
  - nuevas, sobre PostgreSQL real: `finanzas-decision-acreditar.test.js` (2), `finanzas-decision-reversion.test.js` (4) e
    `ingreso-se-cobra.test.js` (2);
  - al día: `finanzas-decision-cobranza`, `finanzas-vencidos-por-decidir`, `finanzas`, `ingreso-dso-cortes` e
    `ingreso-neto-periodos`. Las pruebas que deciden «se cobra» la revierten al terminar, para que su venta quede en cero;
  - navegador: `tests/erp-cartera-reversion.e2e.mjs` (4, nueva, también con `NAVEGADOR=firefox`); `erp-cartera-decision`
    espera el aviso nuevo de «se cobra».
- **Corregido por la revisión:**
  - 10a73bc: los hechos del ingreso y del DSO dan a «se cobra» su propio tipo («Decisión «se cobra»» y «Reversión de «se
    cobra»», no «Nota de crédito»); Finanzas › Rentabilidad lo muestra en el ingreso neto; el DSO lo suma en la misma
    pasada;
  - 8664165: la frescura de la fuente «finanzas» de Inteligencia no contaba las decisiones ni sus reversiones. Ahora sí.
    `ingreso-se-cobra.test.js` lo fija; sin el cambio, falla.
- **Verificación de la rama:**
  - lint sin avisos; `npm test` 120/120; build;
  - API del área (8 archivos) 30/30; Inteligencia (5 archivos) 26/26; API completa 710/710, antes y después de la
    corrección;
  - instalación real con `--instalar`: `instalacion-aprobacion` 1/1;
  - navegador: `erp-cartera-reversion` y `erp-cartera-decision` 7/7 en Chromium y 7/7 en Firefox; `erp-ingreso-cartera`,
    `erp-ingreso-neto` y `erp-ingreso-posterior` 6/6 en Chromium (`erp-ingreso-neto` no lee `NAVEGADOR`);
  - no se corrió el clúster desechable.
- **Queda abierto:**
  - si en un periodo solo hay reversiones, la cobertura y los hechos del DSO dicen «incluye $-X de cancelada · se
    cobra…», con un monto negativo. Es redacción; las cifras están bien;
  - las dos preguntas de cobranza de §13.9.4.

#### 13.9.2 Vencidos y por decidir (AUD-72 y AUD-73)

Rama `aud5/vencidos`, sin migración: a31d4be (AUD-72), 9c20f3d (AUD-73 en la API) y 9c9e179 (AUD-73 en pantallas); su
revisión, en dd8cad9. Fusionada en 5438659; el texto de la política de crédito, en dba65ee.

- **Aprobación (AUD-72):**
  - «Bloquear aprobación con saldo vencido» (409 `CLIENTE_CON_VENCIDO`) y `overdue_charges` de
    `GET /api/v1/tablero/ordenes/:id/cotizacion` ya no cuentan lo por decidir. Usan `porDecidir`, el criterio de Finanzas
    (`modulos/tablero-ordenes.js`);
  - cualquier otro cargo vencido sigue contando y bloqueando: una nota de cargo, una orden cancelada en producción o un
    cargo normal junto a lo por decidir. Con «se cobra», el cargo vuelve a contar desde la decisión.
- **Dentistas (AUD-73):**
  - `CARGOS_SQL` (`dominio/crm.js`) marca `por_decidir`. Ficha, directorio y estado de cuenta de cada clínica dan el
    vencido, los cargos vencidos y el estado de cobro sin lo por decidir, y lo informan aparte (`por_decidir`,
    `cargos_por_decidir`). Un saldo que solo es por decidir queda «Pendiente»;
  - Resumen, panel lateral y estado de cuenta del laboratorio: su parte vencida va en `vencido_por_decidir`. Vencido +
    vencido por decidir = el vencido de antes;
  - el cargo tiene su propio estado, «Por decidir»;
  - vista previa del portal: `saldo_en_revision` y `cargos_en_revision`. «Incluye $… en revisión» en el saldo y en la
    alerta «Saldo pendiente con el laboratorio», y «en revisión» bajo el saldo de la orden cancelada. La alerta «Saldo
    vencido con el laboratorio» ya no sale por eso. Solo con permiso de economía y la vista «Estado de cuenta»;
  - con «se cobra», el cargo vuelve a los vencidos de Dentistas y a la alerta «Saldo vencido».
- **Pruebas:**
  - nuevas, sobre PostgreSQL real: `vencidos-aprobacion.test.js` (3) y `vencidos-dentistas.test.js` (2). Cada una da de
    alta su propia clínica con el comando real (`apps/api/test-erp/vencidos-comun.js`);
  - navegador: `tests/erp-vencidos-dentistas.e2e.mjs` (2, nueva, también con `NAVEGADOR=firefox`; capturas con
    `VENCIDOS_CAPTURAS=<carpeta>`).
- **Corregido en la rama:** la primera corrida de la API completa dio 704/706. Las pruebas nuevas elegían una clínica de la
  semilla y, al final de la suite, todas tenían vencidos o anticipos de otras pruebas. Ahora cada una da de alta la suya.
- **Corregido por la revisión (dd8cad9):**
  - tres cambios incorrectos de Dentistas pasaban las pruebas, porque solo usaban cargos por decidir ya vencidos. La
    prueba 2 de `vencidos-dentistas` cubre ahora lo por decidir que aún no vence, cuadra todas las vistas con un oráculo
    independiente y exige el estado «por_decidir». Cada uno de los tres cambios la hace fallar;
  - AUD-72 no tenía caso negativo para una orden cancelada en producción. La prueba 3 de `vencidos-aprobacion` lo cubre:
    sigue contando y bloqueando.
- **Verificación de la rama:**
  - lint sin avisos; `npm test` 120/120; build; oráculo de dinero del CI 70/70 · 44/44 · 10/10, sin diferencias;
  - API del área (16 archivos) 104/104; API completa 707/707; controles negativos con el código de `dev`: fallan las tres
    pruebas del cambio;
  - instalación real con `--instalar`: `instalacion-aprobacion` 1/1;
  - navegador: `erp-vencidos-dentistas` 2/2 en Chromium y en Firefox; `erp-ingreso-cartera` 3/3 y
    `erp-precio-aprobacion` 3/3. `erp-cartera-decision` 2/3, tres veces (ver «Queda abierto»);
  - no se corrieron el clúster desechable ni el volumen.
- **Queda abierto:**
  - `tests/erp-cartera-decision.e2e.mjs`, prueba 3 («Aging: cobranza decide…»), falló en Chromium en «el saldo vigente
    del servidor» en esta rama y también con el código de `dev` 23b6497. Posible causa: lee el saldo del diálogo mientras
    aún dice «…». En `aud5/cobranza` pasó en Chromium y en Firefox. Hay que revisarla;
  - en la pestaña «Por doctor» del portal, el saldo de cada doctor incluye lo por decidir sin la etiqueta «en revisión».
    No se muestra como vencido (interpretación: la decisión habla del saldo de la clínica);
  - las preguntas de vencidos de §13.9.4.

#### 13.9.3 Pantallas y avisos de compras (AUD-75 a AUD-77)

Rama `aud5/pantallas3`, sin migración: 16e0140 (AUD-75), 96fe97d (AUD-76), 3ca7d68 (AUD-77) y 0698b38 (navegador). Su
revisión no corrigió nada. Fusionada en a2e0595; la tarjeta «Solo Compras», en dba65ee.

- **«Estado de cuenta» de la ficha del doctor (AUD-75):**
  - el botón del pie (`FichaDoctor.jsx`) abre Finanzas › Estados de cuenta con el cliente ya seleccionado: su vínculo
    activo (la clínica o, si es independiente, su cuenta propia);
  - con varios vínculos activos aparece primero la lista («Elige la clínica», o «Elige la clínica o la cuenta propia»),
    cada cuenta marcada «Clínica» o «Cuenta propia». Finanzas no se abre hasta elegir;
  - sin vínculo activo el botón no aparece; sin permiso para esa pestaña, tampoco (AUD-65);
  - `EstadosCuenta.jsx` muestra en su selector un cliente recibido sin movimientos, y lo conserva;
  - «Ir a Finanzas» de la sección «Estado de cuenta (resumen)» no cambia: sigue abriendo el Resumen.
- **Solo «aprobar compras» (AUD-76):**
  - `MODULES.read` de Inventarios incluye `inventario.comprar`, `inventario.costos` e `inventario.aprobar_compras`, los
    permisos de la pestaña Compras. Con solo uno de ellos, Inventarios aparece con solo Compras y es su pantalla de inicio.
    Las demás pestañas siguen exigiendo `inventario.leer`. Ningún rol de fábrica cambia;
  - el encabezado dice «Solo Compras: cotizaciones y precios» a quien ve los precios de compra, y «Solo Compras» a quien
    solo compra (AUD-03);
  - `pantallaInicio` (AUD-53) vale también para quien entra a Inventarios por cualquier permiso de Compras y ve Nómina
    productiva.
- **Avisos «OC-… por aprobar» anteriores (AUD-77):**
  - `avisarOcPorAprobar` (`abastecimiento.js`) llama a `marcarLeidoParaTodos` antes de cada aviso nuevo: al crear la OC
    con precios, al editarla con un cambio relevante y al completar sus precios;
  - los anteriores de esa OC quedan leídos para sus destinatarios de hoy, cada uno con su marca. El nuevo nace sin leer.
    Como en AUD-48, también si la regla «Compra por aprobar» no registra el nuevo;
  - sin migración ni privilegios nuevos: el runtime ya escribía en `notification_reads`.
- **Pruebas:**
  - `tests/navegacion-aud76.test.mjs` (5, nueva, sin pilas, en `npm test`): exige que quien abre una pestaña vea el
    módulo, y que quien ve el módulo abra alguna;
  - `avisos-oc-anteriores.test.js` (5, nueva, sobre PostgreSQL real);
  - navegador: `tests/erp-pantallas-aud75-76.e2e.mjs` (4, nueva: 3 de AUD-75 y 1 de AUD-76; también con
    `NAVEGADOR=firefox`).
- **Corregido en la rama:** la prueba de navegador buscaba la pestaña «Doctores» por nombre exacto, y lleva contador
  («Doctores 13»). Se corrigió la prueba, no el código.
- **Verificación de la rama** (0698b38):
  - lint sin avisos; `npm test` 125/125; build;
  - API del área (7 archivos) 59/59; API completa 707/707;
  - instalación real con `--instalar`: `instalacion-aprobacion` 1/1 e `instalacion-avisos` 3/3;
  - navegador: `erp-pantallas-aud75-76` 4/4 en Chromium y en Firefox. Relacionadas, en Chromium, 38/38:
    `erp-pantallas-aud65-66`, `erp-inventarios-navegacion`, `erp-compras-costos`, `erp-finanzas`, `erp-cuarentena-acceso`,
    `erp-ingreso-cartera`, `erp-pagos-costos-dec5`, `erp-pantallas-aud53-55`, `erp-compras` y `erp-precio-aprobacion`;
  - contrapruebas con el código de `dev`: `navegacion-aud76` falla 3 de 5 (las otras dos no dependen de `orderConfig.js`);
    `avisos-oc-anteriores` falla 5 de 5; las tres pruebas de navegador de AUD-75 fallan;
  - no se corrió el clúster desechable: no hay migraciones ni privilegios nuevos.
- **Queda abierto:**
  - Finanzas › Estados de cuenta muestra el identificador interno de un cliente sin código bajo su nombre. Ya pasaba;
    con AUD-75 se llega más a menudo a cuentas propias sin código;
  - las preguntas de pantallas y avisos de §13.9.4.

#### 13.9.4 Preguntas para David

> **Decididas por David el 2026-10-08:** aceptó las 12 sugerencias (fichas AUD-83 a AUD-94 en
> `ERP-DECISIONES-PENDIENTES.md` §4.13), incluidas las tres de §13.8.4 que seguían abiertas (AUD-92, AUD-93 y AUD-94).
> La cuenta propia y «comprar» en AUD-76 se confirman (AUD-91). Las que piden código se construyeron el mismo día
> (§13.10). Las preguntas quedan abajo como estaban.

- **Cobranza (severidad media):**
  - **Nota de crédito o reverso después de «se cobra».** Una nota de crédito normal, o un reverso de pago, registrada
    después de una «se cobra» cambia el saldo del cargo, pero no la venta decidida: queda fija en el importe de la
    decisión. El numerador del DSO baja y el denominador no. ¿Debe cambiar también la venta decidida?
  - **Revertir sin saldo.** «Revertir decisión» no exige saldo. Si el cargo ya se pagó o se acreditó con una nota normal,
    la reversión resta toda la venta decidida y no deja nada por decidir; el cargo no se puede volver a decidir. ¿Se
    permite revertir una «se cobra» cuando el cargo ya no tiene saldo?
- **Vencidos (severidad baja):**
  - **Lo por decidir en Órdenes.** El listado de órdenes, su panel lateral (contador de vencidas) y el detalle marcan
    «Vencido» el cobro de una orden cancelada antes de producción con saldo por decidir (`estadoCobro` de
    `dominio/ordenes.js`). ¿Sale también de ahí, como en Finanzas, Dentistas y la aprobación?
  - **Revisión de la orden.** Ya no cuenta lo por decidir en «N cargo(s) vencido(s)», pero tampoco dice que el cliente
    tiene saldo por decidir. ¿Lo dice aparte?
  - **«En revisión» en el portal.** Ya era el estado de una orden pendiente de aprobación; ahora también nombra el saldo de
    una orden cancelada, solo junto a importes. ¿Se queda así o se prefiere «saldo en revisión»?
- **Pantallas y avisos de compras (severidad baja):**
  - **Cuenta propia en «Estado de cuenta».** La lista del doctor incluye su cuenta propia junto a sus clínicas, y un
    doctor independiente abre directo la suya. Sin vínculo activo, el botón ya no aparece (antes llevaba al Resumen).
    ¿Se confirma?
  - **«Ir a Finanzas» de la ficha del doctor.** El enlace de la sección «Estado de cuenta (resumen)» sigue abriendo el
    Resumen de Finanzas. ¿Debe llevar también a Estados de cuenta, como el botón?
  - **«Comprar» en AUD-76.** Además de aprobar compras, quien solo compra ve Inventarios con solo Compras, porque la
    regla aprobada es «si la persona puede abrir la pestaña Compras». ¿Se confirma?
  - **Evidencias de la OC para quien solo aprueba.** La lectura de adjuntos de la orden de compra
    (`modulos/inventarios.js`) admite comprar, costos y recibir, no aprobar compras. Un rol de solo aprobar compras ve
    «Sin permiso para ver evidencias». ¿Debe verlas?
  - **«Por aprobar» cuando la edición deja precios pendientes.** Si una edición deja precios por capturar (p. ej.,
    cambio de proveedor), sale «precios por capturar», no «por aprobar», y el «por aprobar» anterior sigue sin leer
    aunque nadie pueda aprobar todavía (`PRECIOS_INCOMPLETOS`). ¿Se marca leído también en ese momento?
  - **Último «por aprobar» al aprobar o cancelar.** Después de aprobar o cancelar la OC, su último «por aprobar» sigue
    sin leer para los demás aprobadores, que ya no pueden aprobarla. ¿Se marca leído también entonces?

Siguen sin decisión, de §13.8.4: «“Por aprobar” sin aprobación obligatoria», «Texto de “aprobador distinto”» y
«“Distribuir automáticamente” y lo por decidir».

#### 13.9.5 Verificación conjunta

Sobre `dev` dba65ee, con las tres ramas fusionadas y los cambios fuera de ellas:
- lint; `npm test`, 125/125; build;
- suite de API con el arnés: 720/720;
- instalación real con `--instalar`: `instalacion-aprobacion` 1/1 e `instalacion-avisos` 3/3;
- clúster desechable: privilegios 37/37, instalación 4/4 y migrador 30/30, este con la 070;
- navegador, en tres carriles: 49 corridas, 218 aprobadas y 3 fallidas. Ninguna de las tres fallas venía de esta tanda:
  - `erp-cartera-decision` (prueba 3) leía el saldo del diálogo mientras aún decía «…». Ahora espera el saldo del servidor
    antes de leerlo;
  - `erp-compras-costos` (prueba 5): con carga, el Escape llegaba antes de que el panel tomara el foco. Si no cierra, ahora
    se cierra con su botón;
  - `erp-material` (prueba 2) fallaba también sola y en el `dev` anterior (23b6497): abría la segunda evaluación antes de
    que la fila recargara, con la revisión vieja, y el servidor respondía 409 `REVISION_CAMBIO`. Ahora espera a que la fila
    muestre lo que queda en evaluación;
  - corridas solas después de los ajustes: `erp-cartera-decision` 3/3 (Chromium y Firefox), `erp-compras-costos` 7/7 y
    `erp-material` 4/4 (Chromium y Firefox);
- volumen: 2 036 órdenes y 1 955 cargos en un año, en una base temporal que el arnés borra al terminar. Todas las lecturas
  quedaron dentro de su presupuesto:
  - Finanzas › Rentabilidad por orden 297 ms, Inteligencia › Rentabilidad 241 ms, Inteligencia › Hoy 288 ms, Inteligencia ›
    Finanzas 37 ms y Antigüedad de Finanzas 32 ms;
  - la ronda del tablero con 20 usuarios, 3,4 s (presupuesto 8 s);
  - Finanzas › Rentabilidad sigue subiendo poco a poco (286 → 297 ms), lejos de su presupuesto de 1 500 ms.

### 13.10 AUD-83 a AUD-94 (2026-10-08)

David decidió AUD-83 a AUD-94 el 2026-10-08, sobre las preguntas de §13.9.4 y las tres que seguían abiertas de §13.8.4
(`ERP-DECISIONES-PENDIENTES.md` §4.13). AUD-91 confirma lo construido y no cambia nada. Las otras once se construyeron el
mismo día en tres ramas con archivos separados. Cada rama tuvo su revisión adversarial. Las tres están fusionadas en
`dev`, en este orden: `aud6/cobranza2` (a8a57ce), `aud6/pordecidir` (22d5abb) y `aud6/compras3` (9760df6). Sin
migración nueva: la última sigue siendo la 070.

Las ramas dejaron listos cambios para archivos fuera de su lista. Entraron en `dev` en dcc16e9, después de las tres
fusiones:
- `dominio/rentabilidad.js` (AUD-83): en `ajustesIngreso`, los conteos de `ajustes.se_cobra` se cuentan por subtipo, no
  por el signo del importe. Antes, un reverso de pago posterior contaba como «decisión» y una nota posterior como
  «reversión». Agrega `notas_credito` y `reversos_pago`. El importe ya era correcto;
- `dentistas/Estadisticas.jsx` (AUD-83): el recuadro «Cancelada · se cobra» sale con cualquier movimiento del periodo
  (`canceladas_se_cobra.movimientos`), también si solo hay una nota o un reverso posteriores, y lo explica;
- oráculos: `ingreso-se-cobra.test.js` espera los conteos nuevos; `NETOS` de `inteligencia-concentracion.test.js` suma
  las notas y los reversos posteriores a «se cobra» (AUD-83);
- `tests/configuracion-formularios.test.mjs`: la prueba «AUD-93…» del texto de «aprobador distinto»;
- `tests/erp-finanzas.e2e.mjs`: el oráculo de «Cuentas vencidas» de la prueba de Dirección no descontaba lo por decidir
  (AUD-68) y fallaba si la suite corría en la misma base después de las `erp-cartera-*`. Ahora usa `porDecidir`.

#### 13.10.1 Cobranza (AUD-83, AUD-84 y AUD-94)

Rama `aud6/cobranza2`, sin migración: 4c6b4f8 (AUD-83), bf575d3 (AUD-84), 8e9c10e (AUD-94) y 9a6f215 (prueba de AUD-69);
su revisión, en 300ebf3. Fusionada en a8a57ce.

- **Notas y reversos después de «se cobra» (AUD-83):**
  - `movimientosSeCobra` (`dominio/ingreso-neto.js`) es la única definición de la decisión (+ lo decidido en su fecha),
    la reversión (− lo decidido en la suya) y, con la decisión vigente, cada nota de crédito sobre el cargo (− en su
    fecha) y cada reverso de pago (+ en la suya). La usan `movimientosIngreso` y `decisionesSeCobra`;
  - el reverso suma lo que ese pago había aplicado al cargo antes de la decisión. Un pago aplicado después ya era venta:
    aplicarlo no mueve la venta y reversarlo tampoco la suma. «Después» se mide con los instantes (`created_at` contra
    `decided_at`);
  - lo que pasa después de una reversión no cuenta: el cargo vuelve a estar por decidir. Los periodos anteriores no
    cambian;
  - `movimientosIngreso` trae la columna `subtipo` (`decision`, `reversion`, `nota_credito` o `reverso_pago`), y
    `canceladas_se_cobra`, los conteos `notas_credito`, `reversos_pago` y `movimientos`;
  - se ve dentro de «Cancelada · se cobra» en Inteligencia (KPI, sede, línea, cobertura y DSO), Dentistas (facturado) y
    Finanzas › Rentabilidad. Los hechos lo nombran «Nota de crédito posterior a «se cobra»» y «Reverso de pago
    posterior a «se cobra»».
- **«Revertir decisión» solo sin movimientos posteriores (AUD-84):**
  - `revertirDecisionCobranza` responde 409 `MOVIMIENTOS_POSTERIORES` («<folio>: Ya tiene pagos o notas después de la
    decisión; corrígelos primero») si después de la decisión hay aplicaciones de pago de cualquier signo o notas de
    crédito sobre el cargo. No escribe reversión, bitácora ni revisión;
  - la comprobación va después de bloquear la cuenta del cliente. Pagos, reversos y notas bloquean esa misma cuenta, así
    que no hay carrera. La base no la repite (sin migración 071);
  - los movimientos anteriores a la decisión no bloquean. Una decisión nueva, tras revertir la anterior, se mide desde su
    propio instante;
  - `GET /finanzas/aging`, `/finanzas/cargos` y `/finanzas/cuentas/:customerId` dan `revertible`, con la misma condición
    (`MOVIMIENTOS_POSTERIORES_SQL`);
  - `BotonRevertirDecision` (`Aging.jsx`, también en `CuentasPorCobrar.jsx`) se deshabilita y muestra el texto a la vista
    y como `title`. El diálogo también se bloquea si el servidor responde 409.
- **«Distribuir automáticamente» (AUD-94):**
  - `distribuirFifo` (`finanzas/dinero.js`) salta los cargos con `por_decidir === true`. El dato ya lo daba
    `/finanzas/cuentas/:customerId` (AUD-68): no hay campo nuevo;
  - en `Pagos.jsx` el cargo sigue en la lista con la insignia «por decidir» y un aviso; se le aplica a mano. Tras «se
    cobra», el servidor deja de marcarlo y entra a la propuesta por su vencimiento.
- **Pruebas:**
  - nuevas: `ingreso-se-cobra-posterior.test.js` (3), `finanzas-decision-movimientos.test.js` (4: tres de AUD-84 y una de
    AUD-94) y `tests/dinero-distribuir.test.mjs` (3, sin pilas, en `npm test`);
  - navegador: `tests/erp-pagos-por-decidir.e2e.mjs` (3, nueva: AUD-94, AUD-84 y AUD-83; también con
    `NAVEGADOR=firefox`);
  - al día por lo decidido: `finanzas-decision-reversion.test.js` («AUD-84: sin saldo por una nota de crédito normal…»
    espera el 409); el cierre de «AUD-69: la base repite las reglas…» (`finanzas-decision-cobranza.test.js`) comprueba el
    409 y archiva el cargo; los oráculos de `ingreso-se-cobra` e `ingreso-neto-periodos` suman las filas de AUD-83.
- **Corregido en la rama:** la primera corrida de la API completa dio 726/727. Falló «AUD-69: la base repite las
  reglas…», cuyo cierre revertía una «se cobra» con una nota posterior. Se corrigió la prueba (9a6f215).
- **Corregido por la revisión (300ebf3):**
  - Inteligencia › Rentabilidad: el renglón «cancelada · se cobra» por sede decía solo «menos lo revertido». Ahora
    nombra también lo acreditado y los pagos revertidos después. Lo fija una aserción nueva del caso AUD-83 de
    `erp-pagos-por-decidir`;
  - Aging: la explicación decía que los pagos posteriores a la decisión «cuentan en la venta en su fecha». Era falso.
    Ahora dice que la reversión solo procede sin pagos ni notas posteriores.
- **Verificación de la rama:**
  - lint sin avisos; `npm test` 128/128; build;
  - API del área (6 archivos) 23/23; API completa 727/727;
  - instalación real con `--instalar`: `instalacion-aprobacion` 1/1;
  - navegador: `erp-pagos-por-decidir`, `erp-cartera-reversion` y `erp-cartera-decision` 10/10 en Chromium y 10/10 en
    Firefox; `erp-finanzas` y `erp-ingreso-cartera` 12/12 en Chromium;
  - no se corrió el clúster desechable.
- **Queda abierto:**
  - la pregunta de cobranza y la nota técnica sobre AUD-84 en la base, de §13.10.5.

#### 13.10.2 Lo por decidir en Órdenes y el portal (AUD-87 a AUD-90)

Rama `aud6/pordecidir`, sin migración: 2e7900a (AUD-90) y dc2df45 (AUD-87 a AUD-89). Su revisión no corrigió nada.
Fusionada en 22d5abb.

- **Órdenes (AUD-87):**
  - `POR_DECIDIR_SQL` (`dominio/ordenes.js`) aplica al cargo de la orden la regla `porDecidir`. `estadoCobro` da
    `por-decidir` antes de mirar el vencimiento: esa orden ya no sale «vencido» ni «pendiente». Tras «se cobra» vuelve a
    «vencido» o «pendiente»;
  - `economy.payment_status` vale `sin-cargo`, `pagado`, `por-decidir`, `vencido` o `pendiente`. La marca no sale del
    servidor; sin economía, `{visible:false}` como antes. El CSV dice `por-decidir` en Cobranza;
  - «Por decidir» en ámbar (`orderConfig.ESTADOS_ADMIN`), con su opción en el filtro de cobranza; el saldo también va en
    ámbar. El filtro «Vencido» y el contador de vencidas del panel lateral no la cuentan. El detalle dice «Por decidir ·
    folio del cargo · vence fecha».
- **Revisión de la orden (AUD-88):** `GET /api/v1/tablero/ordenes/:id/cotizacion` da `customer.por_decidir`, todo el
  saldo por decidir del cliente, solo con economía. En `AccionesOrden.jsx` sale en gris «· saldo por decidir $Y (orden
  cancelada; no bloquea)» si es mayor que 0. `overdue_charges` y la política de crédito no cambian.
- **Portal (AUD-89):**
  - «incluye $Y de saldo en revisión» en el indicador, el saldo pendiente, el estado de cuenta, la alerta y cada tarjeta
    de «Por doctor» que lo tenga. La fila de la orden dice «saldo en revisión», y la explicación empieza con «Saldo en
    revisión». El estado de orden «En revisión» no cambia;
  - la vista previa (`modulos/dentistas.js`) da `saldos_en_revision_por_doctor`, solo con la cuenta visible.
    `saldos_por_doctor` no cambia. La marca por orden usa `POR_DECIDIR_SQL`.
- **«Ver estado de cuenta» (AUD-90):** en `FichaDoctor.jsx`, el enlace del resumen y el botón del pie comparten
  `AccesoEstadoCuenta`. Sin permiso de la pestaña (AUD-65) o sin vínculo activo, no aparece; antes «Ir a Finanzas» sí
  aparecía sin vínculo.
- **Pruebas:**
  - nueva, sobre PostgreSQL real: `ordenes-por-decidir.test.js` (5: tres de AUD-87, una de AUD-88 y una de AUD-89);
  - navegador: `tests/erp-por-decidir-ordenes.e2e.mjs` (4, nueva: Órdenes y revisión, sin economía, portal y portal sin
    economía); los textos de AUD-89 en `erp-vencidos-dentistas`; «AUD-90…» en `erp-pantallas-aud75-76`. Todas también con
    `NAVEGADOR=firefox`;
  - atributos para las pruebas: `aria-label` «Filtros adicionales» y «Cobranza» en Órdenes; `data-testid`
    `orden-cobranza`, `ordenes-summary-vencidas`, `aprobacion-cliente`, `aprobacion-cliente-por-decidir`,
    `portal-doctor-<id>` y `portal-doctor-revision-<id>`.
- **Verificación de la rama:**
  - lint sin avisos; `npm test` 125/125; build;
  - API del área (6 archivos) 28/28; API completa 725/725;
  - instalación real con `--instalar`: `instalacion-aprobacion` 1/1;
  - navegador: `erp-por-decidir-ordenes`, `erp-vencidos-dentistas` y `erp-pantallas-aud75-76` 11/11 en Chromium y 11/11
    en Firefox;
  - no se corrió el clúster desechable.
- **Queda abierto:**
  - las preguntas de Órdenes de §13.10.5;
  - en Chromium, después de cerrar el detalle de una orden con su botón Close, el siguiente clic en otra fila no abrió
    su detalle. La suite recarga la página para esquivarlo. No lo causa esta rama ni se reprodujo contra `dev`.

#### 13.10.3 Avisos y evidencias de compras (AUD-85, AUD-86, AUD-92 y AUD-93)

Rama `aud6/compras3`, sin migración: fb6fb4f (AUD-85 y AUD-92), a4b0ef1 (AUD-86) y 01bf5a9 (AUD-93). Su revisión no
corrigió nada. Fusionada en 9760df6.

- **«Por aprobar» que ya no sirven (AUD-85):** `leidosPorAprobarOc` (`modulos/inventarios/abastecimiento.js`) usa
  `marcarLeidoParaTodos` (AUD-48 y AUD-77). Se llama cuando una edición relevante deja la OC con precios pendientes
  (antes de «precios por capturar»), al aprobarla y al cancelarla. Una aprobación o cancelación rechazada no marca nada,
  porque la transacción se revierte. Una edición sin cambio relevante no toca los avisos.
- **Política apagada (AUD-92):** `avisarOcPorAprobarSiExige` lee `requiere_aprobacion`. Con la política apagada, ni la
  edición relevante ni completar precios mandan «OC-… por aprobar», pero dejan leídos los anteriores de esa OC
  (interpretación: hoy ya lo hacían al emitir uno nuevo). Encendida, todo sigue como antes. La creación ya revisaba la
  política.
- **Evidencias de la OC (AUD-86):** en `modulos/inventarios.js`, leer adjuntos de `orden_compra` admite
  `inventario.aprobar_compras`. Subir sigue con comprar o recibir; retirar, con comprar. La pantalla no cambió: quien
  solo aprueba ve ahora la lista, sin «Adjuntar», en lugar de «Sin permiso para ver evidencias.».
- **Texto de «aprobador distinto» (AUD-93):** Configuración › Inventarios › Compras, bajo «Quien aprueba no puede haber
  solicitado»: «También vale para la orden de compra: quien la creó o la modificó no la aprueba, y quien no puede aprobar
  no recibe el aviso «por aprobar».» La etiqueta y el comportamiento no cambian.
- **Pruebas:**
  - nuevas, sobre PostgreSQL real: `avisos-oc-por-aprobar.test.js` (6: tres de AUD-85 y tres de AUD-92) y
    `compras-evidencias.test.js` (2: quien solo aprueba lista y descarga, y recibe 403 al subir y al retirar; sin
    permisos de Compras, 403 al listar y 404 al descargar);
  - al día: `avisos-oc-anteriores.test.js`, donde «sin aviso nuevo, el anterior no se toca» pasó a «queda leído»;
  - navegador: `tests/erp-compras-evidencias.e2e.mjs` (1, nueva; también con `NAVEGADOR=firefox`). Al terminar, Dirección
    vuelve a su rol de fábrica;
  - AUD-93: `tests/configuracion-formularios.test.mjs` («AUD-93…»), aplicada fuera de la rama.
- **Verificación de la rama:**
  - lint sin avisos; `npm test` 125/125; build;
  - API del área (9 archivos) 83/83; API completa 728/728;
  - control por mutación: sin `leidosPorAprobarOc` al aprobar y al cancelar, `avisos-oc-por-aprobar` falla en esos dos
    casos;
  - instalación real con `--instalar`: `instalacion-aprobacion` 1/1;
  - navegador: `erp-compras-evidencias`, `erp-compras` y `erp-compras-costos` 11/11 en Firefox; `erp-compras-evidencias`
    1/1 en Chromium (el constructor corrió `erp-compras` y `erp-compras-costos` en Chromium, 10/10);
  - no se corrió el clúster desechable.
- **Queda abierto:**
  - las preguntas de compras de §13.10.5.

#### 13.10.4 Lo que quedó fuera

- **`npm test` intermitente:** en las tres ramas, la primera corrida dio una falla que no se repitió en las siguientes.
  Nadie guardó la salida y no se sabe qué prueba fue. Las corridas de los revisores salieron completas.
- **Redacción del DSO** con solo reversiones en un periodo (§13.9.1) y el identificador interno en Estados de cuenta
  (§13.9.3): siguen como estaban.

#### 13.10.5 Preguntas para David

> **Decididas por David el 2026-10-08:** aceptó las 5 sugerencias (fichas AUD-95 a AUD-99 en
> `ERP-DECISIONES-PENDIENTES.md` §4.13), construidas en la séptima tanda (§13.11). El clic tras cerrar el detalle en
> Chromium y la regla de AUD-84 en la base son técnicos y no se le preguntaron. Las preguntas quedan abajo como estaban.

- **Cobranza (severidad baja):**
  - **Pago aplicado después de «se cobra» y luego revertido.** Un pago aplicado antes de la decisión y revertido después
    suma a la venta en la fecha del reverso. Uno aplicado después de la decisión y luego revertido no suma, porque lo
    pagado ya estaba dentro de lo decidido; sumarlo lo contaría dos veces. ¿Se confirma?
- **Órdenes (severidad baja):**
  - **Por decidir de más de 60 días.** Órdenes solo trae lo abierto y lo entregado o cancelado en los últimos 60 días
    (`dias_historial=60`). Una orden por decidir cancelada hace más de 60 días ya no sale en Órdenes ni en su filtro;
    sigue en Finanzas y en Dentistas. Ya pasaba antes, también con las vencidas canceladas. ¿Debe verse sin importar la
    antigüedad?
  - **Ámbar parecido a «Por cobrar».** El ámbar de «Por decidir» se parece mucho al de «Por cobrar»; los distingue la
    etiqueta. ¿Se quiere más contraste?
- **Compras (severidad baja):**
  - **Enviar una OC con la política apagada.** Con «Aprobar solicitudes de compra» apagada, enviar una OC sin aprobarla
    no deja leídos los «OC-… por aprobar» que quedaron de cuando la política estaba encendida. AUD-85 solo nombra la
    edición, la aprobación y la cancelación. ¿El envío los marca también?
  - **Quien recibe después el permiso de aprobar compras.** `marcarLeidoParaTodos` marca para quien tiene el permiso en
    ese momento. Quien lo reciba después verá sin leer el «OC-… por aprobar» de una OC ya aprobada o cancelada. Es el
    mecanismo que pidió AUD-85 (como AUD-79 en nómina). ¿Se queda así?
- **Técnico, para revisar (no es de negocio):**
  - **Clic tras cerrar el detalle en Chromium.** En Órdenes, después de cerrar el detalle con su botón Close, el
    siguiente clic en otra fila no abre su detalle (§13.10.2). Conviene revisarlo aparte.
  - **AUD-84 en la base.** Hoy solo lo comprueba el comando con la cuenta bloqueada. Si se quiere que la base también lo
    repita, haría falta una migración nueva que reemplace `guard_collection_decision_reversal`.

#### 13.10.6 Verificación conjunta

Sobre `dev` dcc16e9, con las tres ramas fusionadas y los cambios fuera de ellas:
- lint; `npm test`, 129/129; build;
- suite de API con el arnés: 740/740;
- instalación real con `--instalar`: `instalacion-aprobacion` 1/1 e `instalacion-avisos` 3/3;
- clúster desechable: privilegios 37/37, instalación 4/4 y migrador 30/30;
- navegador, en tres carriles: 52 corridas, 230/230 pruebas, sin fallas;
- volumen: 2 036 órdenes en un año, en una base temporal que el arnés borra al terminar. Todas las lecturas quedaron dentro
  de su presupuesto: Finanzas › Rentabilidad por orden 239 ms, Inteligencia › Rentabilidad 212 ms, Inteligencia › Hoy 267
  ms, Antigüedad de Finanzas 28 ms y la ronda del tablero con 20 usuarios 2,2 s.

### 13.11 AUD-95 a AUD-99 (2026-10-08)

David decidió AUD-95 a AUD-99 el 2026-10-08, sobre las preguntas de §13.10.5 (`ERP-DECISIONES-PENDIENTES.md` §4.13).
AUD-97 confirma lo construido en AUD-83 y no cambia nada. Las otras cuatro se construyeron el mismo día en dos ramas con
archivos separados. Cada rama tuvo su revisión adversarial. Las dos están fusionadas en `dev`, en este orden:
`aud7/avisos3` (95af27f) y `aud7/ordenes4` (0b435ff). Migración nueva: 071.

Fuera de las ramas entró en `dev` un cambio, en 908d7f0, después de las dos fusiones:
- `tests/erp-cierre.e2e.mjs` (AUD-96): el oráculo de la insignia de la campana cuenta como leídos los avisos resueltos
  sin «no leído» de la persona (`notification_resolutions` sin `notification_unread_marks`), como la API. Antes pasaba
  solo porque Recepción no recibe avisos resueltos.

No se aplicó el refuerzo opcional que propuso el constructor de `aud7/avisos3` para `finanzas-fase2.test.js`: su oráculo
de mano de obra suma también las líneas de periodos de nómina cancelados, que la API no cuenta (§13.11.3).

#### 13.11.1 Avisos resueltos (AUD-95 y AUD-96, migración 071)

Rama `aud7/avisos3`: acd168f (AUD-95 y AUD-96) y 1601c7f (prueba de nómina); su revisión, en ad4661d. Fusionada en
95af27f.

- **Enviar la OC con la aprobación apagada (AUD-95):**
  - `enviarOrdenCompra` (`modulos/inventarios/abastecimiento.js`) llama a `leidosPorAprobarOc` (`marcarLeidoParaTodos`,
    el mecanismo de AUD-85) solo si la política vigente tiene `requiere_aprobacion` apagada;
  - encendida, el envío no toca los avisos. Sin aprobación vigente sigue fallando con 409 `APROBACION_REQUERIDA`, y una
    OC aprobada ya los dejó leídos al aprobarse. Así el envío no deshace el «no leído» que alguien dejó después.
- **Avisos resueltos para quien recibe el permiso después (AUD-96):**
  - la 071 crea `notification_resolutions` (`laboratory_id`, `notification_id`), solo de alta. `immutable_record` impide
    UPDATE y DELETE, y la guarda `guard_notification_resolution` pone `resolved_at` con el reloj de la base. Los avisos
    siguen inmutables (019) y ninguno se borra;
  - `marcarLeidoParaTodos` (`comun.js`) hace ahora tres cosas: inserta la resolución de cada aviso del tipo y la entidad
    (`ON CONFLICT DO NOTHING`), retira las marcas «no leído» de esos avisos y sigue insertando las marcas de lectura por
    persona. Sus dos usos no cambiaron su llamada: `abastecimiento.js` (AUD-77, AUD-85, AUD-92 y AUD-95) y `destajo.js`
    en `nomina.cancelacion_solicitada` (AUD-48);
  - «resuelto» se registra cuando actúa el comando, no se calcula al listar. Por eso un «por aprobar» reemplazado por uno
    nuevo de la misma OC (AUD-77) también queda resuelto, aunque la OC siga por aprobar; el nuevo nace sin leer;
  - `GET /api/v1/avisos` cuenta un aviso como leído si la persona tiene su marca de lectura, o si está resuelto y ella no
    lo dejó «no leído». Vale para `read`, `solo_no_leidos`, `no_leidos` y `criticos`. La campana
    (`NotificationsPanel.jsx`) usa esa misma ruta: la web no cambió;
  - «no leído» en un aviso resuelto: la 071 crea `notification_unread_marks` (`laboratory_id`, `notification_id`,
    `user_id`). Su llave foránea a `notification_resolutions` impide marcar un aviso sin resolver.
    `POST /api/v1/avisos/lectura` borra la lectura de la persona y, si el aviso está resuelto, registra su marca;
    marcarlo leído la retira. Una resolución nueva del mismo aviso también la retira. Los ids que la persona no ve se siguen ignorando;
  - la 071 marca los avisos anteriores ya resueltos, según el estado actual de su OC o de su periodo (`ERP-PRODUCCION.md`
    §4.20). En una instalación nueva no inserta nada;
  - contrato de privilegios: `src/privilegios/071_avisos_resueltos.js`. La auditoría del arnés pasó en todas las
    corridas.
- **Pruebas:** `avisos-resueltos.test.js` (6, sobre PostgreSQL real y con los comandos reales):
  - AUD-95 con la política apagada: el aviso de cuando estaba encendida queda leído para todos al enviar; un envío con
    revisión vieja no lo toca;
  - AUD-95 con la política encendida: sin aprobar, 409 `APROBACION_REQUERIDA`; el envío de una OC aprobada no toca
    lecturas, marcas ni resoluciones;
  - AUD-96 en compras: quien recibe `inventario.aprobar_compras` después (rol y asignación con los comandos de
    Administración) ve leídos los avisos de la OC aprobada, cancelada, enviada, en precios por capturar, enviada con la
    política apagada y el reemplazado, y sin leer el pendiente; también `solo_no_leidos` y los tres contadores;
  - «no leído» y vuelta a leído en un aviso resuelto; una resolución nueva lo deja leído otra vez; quien no ve el aviso
    no puede marcarlo;
  - AUD-96 en nómina: quien recibe `nomina.aprobar` después ve leída la solicitud retirada y sin leer la pendiente;
  - la marca de avisos anteriores de la 071 resuelve exactamente lo mismo que los comandos. Además, la resolución no se
    edita ni se borra, y no hay «no leído» en un aviso sin resolver.
- **Corregido en la rama:** la primera corrida de la API completa dio 745/746. Falló `finanzas-fase2` «rentabilidad por
  orden»: la prueba nueva de nómina cancelaba el periodo sembrado, que ya tenía su cálculo, y el oráculo de
  `finanzas-fase2` suma también las líneas de periodos cancelados. La prueba pasó a usar el periodo abierto: pide la
  cancelación, la retira y lo deja abierto (1601c7f).
- **Corregido por la revisión (ad4661d):** la prueba de quien recibe el permiso después no cubría la OC en precios por
  capturar ni la enviada con la política apagada, que la decisión nombra. Se agregaron a la prueba 3. Control por
  mutación: sin la línea de AUD-95 en `enviarOrdenCompra`, fallan 4 de las 6 pruebas.
- **Verificación de la rama:**
  - lint sin avisos; `npm test` 129/129; build;
  - API del área: 82/82 (constructor) y 69/69 (revisión); API completa 746/746;
  - instalación real con `--instalar`: `instalacion-aprobacion` e `instalacion-avisos`, 4/4;
  - navegador: `erp-cierre`, `erp-compras` y `erp-nomina-cuatro-ojos`, 18/18;
  - no se corrió el clúster desechable.

#### 13.11.2 «Por decidir» en Órdenes (AUD-98 y AUD-99)

Rama `aud7/ordenes4`, sin migración: acfaf93 (AUD-98, servidor) y e585639 (AUD-98 y AUD-99, web). Su revisión no corrigió
nada. Fusionada en 0b435ff.

- **Por decidir de más de 60 días (AUD-98):**
  - `GET /api/v1/tablero/ordenes` acepta `cobranza`, cuyo único valor es `por-decidir`. Con él la respuesta trae todas
    las órdenes canceladas del laboratorio que siguen por decidir (`POR_DECIDIR_SQL`, AUD-87), sin ventana de días y sin
    tomar en cuenta `dias_historial`. Mismo filtro por `laboratory_id`, misma proyección y mismo tope de 3000;
  - sin `ordenes.economia` ni `finanzas.leer`, 403 `NO_AUTORIZADO` y el filtro no se aplica: la lista nunca dice qué
    órdenes están por decidir. Otro valor, vacío o repetido, 400. Sin el parámetro, la consulta no cambia;
  - `OrdenesPage.jsx` lo pide solo al elegir Cobranza › Por decidir, si la sesión ve importes, y lo suma sin repetir a la
    lista de 60 días. Con la lista combinada se calculan el filtrado, los contadores de pestañas, la orden seleccionada y
    el detalle. El encabezado dice «· todas las por decidir, también las canceladas hace más de 60 días». Sin el filtro
    no pide nada;
  - el resumen lateral (`OrdenesSummary`) no cambia: sigue con la lista de 60 días.
- **Color de «Por decidir» (AUD-99):**
  - ámbar con borde punteado de 2 px y el icono de pausa (`Pause` de lucide) en lugar del punto
    (`ESTADOS_ADMIN['por-decidir']`, `orderConfig.js`). A 1 px el punteado casi no se distingue;
  - el componente nuevo `ChipCobranza` (`OrdenesPage.jsx`) lo pone en la tabla, la lista de teléfono, la opción del
    filtro (y el selector cuando está elegida) y el chip del detalle. La fila «Cobranza» del detalle sigue en texto;
  - «Por cobrar» y los demás estados no cambian. La vista de tarjetas no muestra la cobranza y no se le agregó.
- **Pruebas:**
  - nueva, sobre PostgreSQL real: `ordenes-por-decidir-sin-ventana.test.js` (2). Una por decidir cancelada hace 90 días
    llega con el filtro (Administración y Finanzas) y no en la lista de 60 días; el conjunto coincide con un oráculo SQL;
    no entran la cancelada sin saldo, la cancelada en producción ni la abierta; «se cobra» la saca. Coordinación y
    Recepción reciben 403; un valor desconocido, 400;
  - navegador: la quinta prueba de `tests/erp-por-decidir-ordenes.e2e.mjs`, también con `NAVEGADOR=firefox`. Una sola
    petición al elegir el filtro y ninguna sin él; el aviso del encabezado; el estilo calculado de «Por decidir» (borde
    dotted de 2 px, icono y sin punto) en los cinco lugares y el de «Por cobrar» (solid de 1 px y punto); sin economía,
    403 y ninguna petición. Las capturas de Firefox se revisaron.
- **Verificación de la rama:**
  - lint sin avisos; `npm test` 129/129; build;
  - API del área (4 archivos) 12/12; API completa 742/742;
  - instalación real con `--instalar`: `instalacion-aprobacion` 1/1;
  - navegador: `erp-por-decidir-ordenes` 5/5 en Chromium y 5/5 en Firefox;
  - no se corrió el clúster desechable.

#### 13.11.3 Lo que quedó abierto

Todo de severidad baja. Ninguno expone datos ni rompe un comando.
- **Filtros de Dentista y Clínica con «Por decidir»** (`OrdenesPage.jsx`): sus opciones siguen saliendo de la lista de
  60 días. Si una clínica o un doctor solo tiene órdenes por decidir de más de 60 días, sus órdenes aparecen, pero no se
  puede elegir esa clínica o ese doctor. Además, con el filtro, el contador «Todas» de la página no coincide con el
  resumen lateral. Arreglarlo es mover el cálculo de las opciones a la lista combinada y definir qué pasa con una
  clínica ya elegida al quitar el filtro.
- **`criticos` sin prueba real:** el contador aplica la misma regla de leído que `no_leidos`, pero los dos tipos de aviso
  que se resuelven son de severidad info y advertencia. Si la fórmula de `criticos` olvidara la resolución, las pruebas
  seguirían en verde. Hoy ningún aviso crítico usa `marcarLeidoParaTodos`.
- **La 071 con avisos anteriores a AUD-92:** marca lo resuelto según el estado actual. No puede saber lo que AUD-92 dejó
  leído al editar con la política apagada: una OC en borrador, sin aprobar, con todos sus precios y sin un aviso más
  nuevo queda sin resolver hasta que se apruebe, se cancele o se envíe. Solo afecta a bases con avisos anteriores a la
  071; hoy no hay instalaciones reales.
- **`changed=1` sin cambio visible:** marcar leído un aviso resuelto que la persona ya veía leído (sin su propia marca)
  responde `changed=1`, aunque en pantalla no cambia nada. La web no usa ese valor.
- **Oráculo de `finanzas-fase2`:** su mano de obra suma las líneas de periodos cancelados, que la API no cuenta.
  Cualquier prueba anterior que cancele un periodo ya calculado lo descuadra. Hay un cambio propuesto, sin aplicar ni
  verificar.
- Siguen como estaban el clic tras cerrar el detalle en Chromium (§13.10.2) y AUD-84 en la base (§13.10.5).

#### 13.11.4 Preguntas para David

No hay preguntas de negocio. Lo abierto de §13.11.3 es técnico o de comodidad y se puede corregir sin decisión nueva.

#### 13.11.5 Verificación conjunta

Sobre `dev` 908d7f0, con las dos ramas fusionadas y el oráculo de la campana:
- lint; `npm test`, 129/129; build;
- suite de API con el arnés: 748/748;
- instalación real con `--instalar`: `instalacion-aprobacion` 1/1 e `instalacion-avisos` 3/3;
- clúster desechable: privilegios 37/37, instalación 4/4 y migrador 30/30, este con la 071;
- navegador, en tres carriles: 52 corridas, 230 aprobadas y 1 fallida, la prueba 6 de `erp-browser` («UP-4 regresada» no
  apareció a tiempo con la máquina cargada). Corrida sola dos veces: 13/13 y 13/13. Ya había fallado así antes, siempre con
  carga;
- volumen: todas las lecturas dentro de su presupuesto: Finanzas › Rentabilidad por orden 248 ms, Inteligencia ›
  Rentabilidad 213 ms, Inteligencia › Hoy 272 ms y la ronda del tablero con 20 usuarios 1,6 s.

### 13.12 Etapa 5 de la auditoría (2026-10-08)

David decidió la etapa 5 el 2026-10-06 (`ERP-DECISIONES-PENDIENTES.md` §4.13: AUD-02, AUD-04 a AUD-07, AUD-09 a AUD-11 y
AUD-14 a AUD-16). El triage del 2026-10-08 la repartió en hallazgos (H-16, H-34 a H-38, H-42, H-43, H-55, H-56, H-88,
H-90 a H-93, H-95, H-96, H-98 a H-102 y H-105). Se construyó el mismo día en tres ramas con archivos separados. Cada rama
tuvo su revisión adversarial. Las tres están fusionadas en `dev`, en este orden:
- `aud8/ordenes5` (780262b), migración 072;
- `aud8/dinero5` (eb113ef), migración 073;
- `aud8/inventario5` (c17fba9), migración 074.

Los cambios que cada rama dejó fuera de su lista entraron juntos en ed22093 (§13.12.5). Sin ellos, el CI de `dev` quedaba
en rojo. La instalación existente necesita asignar dos permisos nuevos a mano (`ERP-PRODUCCION.md` §4.21).

#### 13.12.1 Estados de la orden (AUD-04 a AUD-06; H-34, H-43, H-55, H-92, H-93 y H-105; migración 072)

Rama `aud8/ordenes5`: 900df1d (API) y 2eab584 (pantalla); su revisión, en 078fb23. Fusionada en 780262b.

- **Orden que llegó a Terminada (AUD-04, H-35):**
  - la 072 crea `order_terminations`, una fila por orden, solo de alta. La escribe un disparador `SECURITY DEFINER` de
    `production_units` cuando una unidad pasa a lista o entregada y la orden incorporada queda terminada. Dos unidades
    que terminan a la vez se ordenan con un bloqueo consultivo por orden;
  - se eligió una tabla aparte, y no una columna de `order_admin`, para no interbloquear: el avance de una unidad la
    bloquea antes que la orden, y la cancelación y la entrega bloquean la orden antes que sus unidades;
  - la guarda `guard_order_terminated_cancel` rechaza fijar `cancelled_at` con marca. `cancelarOrden` responde 409
    `ORDEN_TERMINADA` aunque la orden haya vuelto a producción;
  - el tablero expone `terminated_at`; la ficha oculta «Cancelar orden» con `terminatedAt` (`lib/operacion.js`, en
    ed22093). Las órdenes anteriores a la 072 se marcan según su estado actual;
  - regresar una unidad lista exige `produccion.supervisar` (403 `NO_AUTORIZADO`), desde el tablero y desde el retrabajo
    de Calidad. El motivo es la causa, que ya era obligatoria.
- **Unidad empacada o en ruta (AUD-05, H-36):** no se regresa desde un bulto sellado (409 `BULTO_SELLADO`) ni desde un
  envío en ruta (409 `UNIDAD_EN_RUTA`). Desde un bulto abierto se regresa y se queda en el bulto. La comprobación es común
  con la cancelación (`bloquearEnviosDe`, `partidasConBloqueo` y `rechazarSiLogistica`, `dominio/flujo.js`).
- **Orden devuelta (AUD-06, H-37):**
  - `revisarOrden` y `aprobarOrden` solo actúan desde «En revisión»; si no, 409 `TRANSICION_INVALIDA`;
  - T19 «Regresar a revisión»: `POST /api/v1/tablero/ordenes/:id/regreso-revision` (`regresarRevisionOrden`), con el
    permiso nuevo `ordenes.administrar`, motivo de 1 a 500 caracteres y revisión esperada. Deja el evento
    `estado_corregido` y la bitácora `orden_regresada_a_revision`. No agrega fila en `order_reviews` ni manda aviso;
  - Administración lo recibe en una instalación nueva (todos los permisos no protegidos). En una existente, no.
- **Cancelar sin carreras con Logística (H-43):** `cancelarOrden` bloquea primero los envíos de las partidas de la orden,
  después la orden y después sus unidades. Partidas, envíos y bultos se leen ya bloqueados. Si aparece una partida en un
  envío nuevo, ese envío también se bloquea y se vuelve a leer.
- **Estado real para la clínica (H-34):** `GET /api/v1/orders` y `GET /api/v1/orders/:id` calculan `aggregate_state` como
  el tablero y lo traducen con `ESTADO_EXTERNO`, igual que Dentistas. `AltaLocalPage.jsx` muestra la etiqueta («En
  producción»…). Una aprobada sin incorporar y una devuelta se ven «En revisión» (AUD-106 lo cambia).
- **Orden cerrada (H-55, R-185):** en una orden entregada o cancelada, crear, editar o cambiar de estado una nota y subir
  o retirar un archivo da 409 `ORDEN_CERRADA` (`ordenAbierta`, que lee la orden `FOR SHARE`). Leer sigue permitido. La
  pantalla oculta esos controles (ed22093).
- **Fechas (H-92, V-050 y V-051):** en el alta y en el cambio de cabecera, una fecha deseada anterior a hoy da 422
  `FECHA_DESEADA_PASADA` y una recepción posterior a hoy, 422 `FECHA_FUTURA`, por día en la zona del laboratorio. Desde
  un contexto que no es del laboratorio, mandar `received_at` da 422 `CAMPO_NO_PERMITIDO`.
- **Corrección con catálogo cambiado (H-93, R-59):** un trabajo que conserva su variante y su versión se valida contra esa
  versión guardada (categoría, unidad y esquema), aunque ya no sea la vigente ni esté activa.
- **Motivo de cancelación (H-105):** hasta 400 caracteres (`MOTIVO_CANCELACION_MAX`); 401 da 400. Con su prefijo cabe
  entero en cada registro de 500. Se quitaron los recortes silenciosos de `flujo.js` y, en ed22093, el de `reservas.js`.
  La pantalla limita el campo y muestra el contador.
- **Pruebas:**
  - nueva, sobre PostgreSQL real: `ordenes-estados.test.js` (12, con tres carreras reales: regreso contra sellado,
    cancelación contra sellado y cancelación contra consolidación). Con el código anterior fallan 9 de 12, entre ellas
    las tres carreras;
  - al día: `flujo.test.js` («revisión con observaciones…», AUD-06 y T19) y `correccion.test.js` (usa T19);
  - navegador: `tests/erp-ordenes-estados.e2e.mjs` (3: H-34, AUD-06 y H-105; también con `NAVEGADOR=firefox`).
- **Verificación de la rama (con la revisión):**
  - lint sin avisos; `npm test` 129/129; build;
  - API del área 25/25; API completa 759/760. La falla era `diferencias-consumo.test.js` (D26 devolvía dos veces), que
    pasa con su ajuste de ed22093;
  - instalación real con `--instalar`: `instalacion-aprobacion` 1/1, con `ordenes.administrar` en Administración;
  - navegador: `erp-ordenes-estados` 3/3 en Chromium y en Firefox; las suites de órdenes existentes en Chromium, en
    verde salvo `erp-bloques` 10/11, que pasa con su ajuste de ed22093;
  - no se corrió el clúster desechable.

#### 13.12.2 Dinero y cobranza (AUD-02, AUD-07, AUD-09 facultades y AUD-15 notas; H-16, H-38, H-56, H-88, H-100 y H-101; migración 073)

Rama `aud8/dinero5`: cdbed86 (AUD-02 y la 073), df65aac (AUD-07), a68f5da (AUD-15 y H-88), 9e0c2eb (AUD-09) y 47c084f
(navegador); su revisión, en 6ea8ddb. Fusionada en eb113ef. La 073 trata cuatro temas porque al grupo se le reservó un
solo número; cada uno va en su sección comentada.

- **Efectivo conciliado y reverso (AUD-02, H-16):**
  - mientras el efectivo esté conciliado, `reversarPago` responde 409 `EFECTIVO_CONCILIADO` con el folio del efectivo y
    la indicación de reabrir primero. La base lo repite (`guard_payment_cash_reconciled`, sobre `payments.reversed_at`);
  - «Reabrir conciliación»: `POST /api/v1/logistica/caja/:id/reapertura` (`reabrirConciliacionEfectivo`), con
    `finanzas.cobranza` (el permiso de conciliar), motivo de 1 a 500 caracteres, revisión esperada e idempotencia;
  - registra el evento `conciliacion_reabierta` con el pago desvinculado (columna nueva
    `logistics_cash_events.payment_id`) y su entrada en la bitácora. La custodia vuelve a «recibido», o a «diferencia» si
    el conteo difirió;
  - la 073 reemplaza `guard_logistics_cash`: solo sale de «conciliado» con esa reapertura, del pago vinculado y hecha por
    su comando. Conciliar exige un pago en efectivo vigente del mismo cliente; el reversado nunca (422 y rechazo en la
    base);
  - conciliar y reabrir bloquean primero `customer_account_state` (`bloquearCuenta`) y después la custodia. No avanzan
    la revisión de la cuenta, para no invalidar las pantallas de cobranza abiertas;
  - pantalla: Caja ofrece «Reabrir conciliación» y muestra la última reapertura («pago vigente» o «pago reversado»,
    motivo, quién y cuándo). En Pagos, el diálogo de reverso avisa y deshabilita el botón; el detalle también lo dice.
- **Anticipo de una orden cancelada antes de producción (AUD-07, H-38):** al cancelar una orden sin unidades, lo que
  siga aplicado de las aplicaciones automáticas del cargo (misma operación y persona que lo crearon) se anula con
  aplicaciones negativas. Si no queda nada aplicado, sale la nota de D28 por el saldo. Lo aplicado por una persona no se
  toca: no sale nota y la orden queda por decidir. En producción no se desaplica nada (D27). Devolver dinero sigue fuera
  (FIN-04).
- **Notas de crédito «NCR-» (AUD-15, H-56):** `credit_folio` pasa a «NCR-»; las emitidas conservan «NC-», que queda para
  Calidad. La ayuda de Notas de crédito y cargo y el código explican que los folios internos (CAR-, NCA-, NCR-, PAG-)
  pueden tener huecos porque no son fiscales.
- **Coherencia de CxC en la base (H-88):** la 073 reemplaza `check_application_balances`. Rechaza con `SALDO_INVALIDO`
  que el pago y el cargo sean de clientes distintos, y que un pago reversado conserve aplicaciones netas distintas de
  cero. El reverso normal, con sus contramovimientos, sigue pasando.
- **Facultad de pago manual (AUD-09, H-101):** la delegación responde 403 `AUTOCONCESION_NO_PERMITIDA` al concederse o
  retirarse la facultad propia, después de la repetición idempotente y antes de escribir. La base lo repite
  (`guard_manual_grant_self`). La regla es la configuración versionada `facultades.pago_manual`, encendida sin versión
  guardada, que se cambia en `GET` y `POST /api/v1/configuracion/facultades/pago-manual` (`guardarReglaAutoconcesionPago`,
  `configuracion.gestionar`, motivo y bitácora). Apagada, el cambio propio queda como excepción
  (`autoconcesion_con_regla_apagada`). El ámbito no está registrado en `src/ajustes/`: tiene sus propios endpoints y se
  maneja desde Configuración › Usuarios, roles y permisos › Concesión de pagos manuales.
- **H-100:** sin código. Con DEC-CAP-36 (cargo al pasar a producción, F3 de la captura), la rama automática de D28 y la
  desaplicación de AUD-07 dejan de tener caso antes de producción. La aplicación de anticipos pasará al comando que
  congela y crea el cargo. Queda como nota para el plan de la captura (F3 y F10).
- **Pruebas:**
  - nuevas, sobre PostgreSQL real: `finanzas-efectivo-conciliado.test.js` (5, con una carrera real de la cuenta),
    `finanzas-anticipo-cancelacion.test.js` (5), `finanzas-folios-aplicaciones.test.js` (3) y
    `finanzas-facultad-autoconcesion.test.js` (3);
  - navegador: `tests/erp-caja-dinero.e2e.mjs` (3: AUD-02, AUD-15 y AUD-09; también con `NAVEGADOR=firefox`) y
    `tests/erp-concesiones-pago.e2e.mjs` al día (solo Chromium).
- **Verificación de la rama (con la revisión):**
  - lint sin avisos; `npm test` 129/129; build;
  - API del área 46/46; API completa 763/764. La falla era `reservas-aprobacion.test.js` (folio NC- y el importe de la
    nota en el acuse de Coordinación), que pasa con su ajuste de ed22093;
  - instalación real con `--instalar`: `instalacion-aprobacion` 1/1;
  - navegador: `erp-caja-dinero`, `erp-concesiones-pago`, `erp-finanzas` y `erp-cartera-decision` 24/24 en Chromium;
    `erp-caja-dinero` y `erp-cartera-decision` en Firefox, con una falla intermitente (§13.12.6);
  - no se corrió el clúster desechable.

#### 13.12.3 Inventarios, compras, CxP y Calidad (AUD-09 conteos, AUD-10, AUD-14, AUD-15 Calidad y AUD-16; H-42, H-90, H-91, H-95, H-96, H-98 y H-102; migración 074)

Rama `aud8/inventario5`: 4b51179 (la 074), 4857d3a (conteos), c1fbbbf y 8e99013 (Calidad), 0f6c03c (excedente devuelto),
cb73996 (factura a tres vías), 07da125 (rendimiento) y 665a8da (navegador); su revisión, en 187baa1. Fusionada en
c17fba9.

- **Política de conteos (AUD-09, H-42):** `inventario.conteos` se escribe solo con el permiso nuevo
  `inventario.politica_conteos` («Política de conteos»). Ningún rol propuesto lo trae; Administración lo recibe al
  instalar y en la semilla. Almacén, quien configura el inventario y quien gestiona Configuración la ven en solo lectura.
  «Aprueba otra persona» viene encendida (sin la clave cuenta como encendida): quien contó o envió recibe 409
  `APROBADOR_DISTINTO`. Apagarla pide el motivo de la versión, y aprobar el conteo propio con la regla apagada deja
  `excepcion_cuatro_ojos` en la auditoría.
- **Folios de Calidad (AUD-15, H-90):** `NC-AAAA-NNN` y `RT-AAAA-NNN`, con el año en la zona del laboratorio. Un contador
  por laboratorio, tipo y año (`quality_folio_counters`, bloqueo de fila) que solo escriben los disparadores. El de cada
  año arranca después del mayor folio ya emitido. La API fija la zona (`innovatech.zona_laboratorio`) en `calidad.js` y,
  desde ed22093, en cada comando (`commands.js`); sin ella se usaría la de la sesión.
- **No conformidades de una orden cancelada (AUD-10, H-98):** un disparador sobre `order_admin.cancelled_at` (cubre D2 a
  y D27) cierra las abiertas o en revisión con «Orden cancelada», quien cancela y el instante de la cancelación, con
  evento en la orden y bitácora. `reabrirNoConformidad` (`POST /api/v1/calidad/no-conformidades/:id/reapertura`,
  `calidad.gestionar`, motivo) la devuelve a abierta. `guard_nonconformity` solo admite cerrada → abierta como
  reapertura. Pantalla: `components/produccion/NoConformidades.jsx`.
- **Excedente devuelto (AUD-14 a, H-95):** devolver como excedente, por la UP o al resolver lo asignado, registra una
  diferencia D20 aceptada «no fue necesario» por lo devuelto, hasta el pendiente de la línea. Se liga a la entrada de
  custodia (`inventory_demand_differences.return_entry_id`). La pérdida siguiente repone lo que falta, no de más.
- **Factura a tres vías (AUD-14 b, H-96):** la factura guarda su comparación (columnas nuevas de `supplier_invoices`).
  Lo excedente no se paga sin la autorización de otra persona con `finanzas.cxp` y motivo
  (`autorizarExcedenteFactura`, `supplier_invoice_excess_authorizations`). 409 `EXCEDENTE_SIN_AUTORIZACION` en el pago, y
  la base lo repite con un disparador diferido; 409 `AUTORIZA_OTRA_PERSONA` para quien registró. La tolerancia es
  `finanzas.cxp.tolerancia_factura_pct`, vacía de fábrica (campo en Configuración desde ed22093). El excedente se fija al
  registrar; las facturas anteriores a la 074 no tienen comparación.
- **OC con factura (AUD-14 b, H-102):** `cancelarOrdenCompra` responde 409 `OC_CON_FACTURA` con factura vigente, y un
  disparador lo repite. La factura lee la OC `FOR SHARE`.
- **Rendimiento (AUD-16, H-91):** la ficha del artículo avisa, sin bloquear, las recetas vigentes con otro rendimiento.
  Desde ed22093, Recetas sugiere el de la ficha y avisa al publicar. La capacidad y el costo de la unidad abierta no
  cambian (AUD-113).
- **H-99 (AUD-11):** no se construyó; va con la captura (F4).
- **Pruebas:**
  - nuevas, sobre PostgreSQL real: `conteos-politica.test.js` (4), `calidad-folios-cancelacion.test.js` (5),
    `custodia-excedente.test.js` (3), `cxp-tres-vias.test.js` (5) e `inventarios-rendimiento.test.js` (2);
  - navegador: `tests/erp-compras-calidad-etapa5.e2e.mjs` (3: AUD-14 b, AUD-10 y AUD-16; también con
    `NAVEGADOR=firefox`);
  - al día en ed22093: `configuracion.test.js`, `diferencias-consumo.test.js`, `finanzas-fase2.test.js`,
    `tests/configuracion-browser/f3-visibilidad.mjs` y `tests/erp-finanzas.e2e.mjs`.
- **Verificación de la rama (con la revisión):**
  - lint sin avisos; `npm test` 129/129; build;
  - API del área 23/23; API completa 767/767 con los cambios de fuera aplicados en temporal (764/767 sin el ajuste de
    `puro-commands-retry.test.js`, §13.12.5);
  - instalación real con `--instalar`: `instalacion-aprobacion` 1/1 e `instalacion.e2e` 2/2;
  - navegador: `erp-compras-calidad-etapa5` 3/3 en Chromium y en Firefox; las suites de inventarios, compras y finanzas
    en Chromium, en verde salvo una intermitente (§13.12.6);
  - no se corrió el clúster desechable.

#### 13.12.4 Corregido por las revisiones

- **Fuga DEC-5 en el acuse de `cancelarOrden` (6ea8ddb, `aud8/dinero5`):** Coordinación cancela (`ordenes.cancelar`) sin
  ver la economía de las órdenes, pero el acuse le devolvía el importe de la nota automática de D28. AUD-07 la hace salir
  más seguido. Ahora el importe va en nulo para quien no tiene `ordenes.economia` ni `finanzas.leer`, como en el acuse de
  la aprobación; el folio sí va. Prueba: `finanzas-anticipo-cancelacion.test.js` «DEC-5: Coordinación cancela sin ver el
  importe…», que falla con el código anterior. También la repetición idempotente.
- **Fuga DEC-5 en la bitácora de la factura de proveedor (187baa1, `aud8/inventario5`):** `factura_proveedor_registrada`
  guardaba el total de la OC, lo recibido, lo ya facturado y el excedente, y `excedente_factura_autorizado`, el
  excedente. Dirección (con `auditoria.leer` y `finanzas.leer`, sin `finanzas.cxp` ni `inventario.costos`) los leía en
  Configuración › Auditoría (AUD-03, AUD-40). Ahora la bitácora anota solo `requires_authorization` y `tolerance_pct`; la
  comparación sigue en la factura. Prueba: `cxp-tres-vias.test.js` («el excedente lo autoriza otra persona…») lee la
  bitácora como Dirección; falla con el código anterior (4/5).
- **Diálogo «Regresar a revisión» (078fb23, `aud8/ordenes5`):** si otra sesión ya había regresado la orden, el segundo
  intento daba 409 `TRANSICION_INVALIDA` y la pantalla decía «La orden ya no está en revisión», al revés del servidor, con
  el diálogo abierto. Ahora dice «La orden ya no está devuelta: se recargó con su estado actual.», cierra el diálogo y
  recarga. Prueba: `erp-ordenes-estados.e2e.mjs` (AUD-06, con la carrera real), en Chromium y en Firefox.
- **Fecha de la regla de facultades (6ea8ddb):** «Último cambio» mostraba la fecha ISO cruda; ahora sale en formato local.

#### 13.12.5 Integración (ed22093)

Después de las tres fusiones entró en `dev`, en un solo commit, lo que cada rama dejó fuera de su lista:
- **Producto:**
  - `lib/operacion.js` expone `terminatedAt`: la ficha oculta «Cancelar orden» en una orden que llegó a Terminada
    (AUD-04);
  - H-55 en pantalla: `OrdenDetalle.jsx`, `NotasInternas.jsx` y `Archivos.jsx` ocultan escribir, subir y retirar en una
    orden cerrada;
  - `dominio/reservas.js` sin el recorte silencioso del motivo (H-105);
  - `commands.js` fija la zona del laboratorio en cada comando, para el año de los retrabajos (AUD-15). Sin esto, un
    retrabajo del 31 de diciembre por la tarde salía con el año siguiente;
  - tolerancia de la factura de proveedor en `ajustes/finanzas.js` y su campo en Configuración (AUD-14 b);
  - Recetas sugiere el rendimiento de la ficha y avisa al publicar (AUD-16);
  - comentario del orden de bloqueo cuenta → efectivo en `logistica/base.js` (AUD-02).
- **Pruebas ajustadas al comportamiento decidido:** `diferencias-consumo.test.js` (D26 sin la segunda devolución, AUD-06;
  excedente con diferencia aceptada, AUD-14 a), `reservas-aprobacion.test.js` (NCR- y acuse sin importe, DEC-5),
  `configuracion.test.js` y `f3-visibilidad.mjs` (conteos fuera de Almacén), `finanzas-fase2.test.js` y
  `erp-finanzas.e2e.mjs` (autorización del excedente), `erp-bloques.e2e.mjs` (una devuelta no ofrece «Revisar»),
  `puro-commands-retry.test.js` (la consulta de la zona en `commands.js`) y `configuracion-formularios.test.mjs` (el campo
  de tolerancia).
- **Verificación del integrador:** API completa 795/795 con el arnés.

#### 13.12.6 Lo que quedó abierto

- **Decidido y por construir:** AUD-103 a AUD-111 (§13.12.7). AUD-112 y AUD-113 solo se documentan. *(Construidas el
  2026-10-08: §13.13.)*
- **Navegador, intermitentes (severidad baja):**
  - `erp-caja-dinero` en Firefox, prueba AUD-02: a veces la fila de Caja no aparece a los 20 s después de recargar.
    Falló 1 vez en unas 14 corridas. No se encontró la causa ni indicio de un error del producto;
  - `erp-cartera-decision` «Aging: cobranza decide… (AUD-69)» en Chromium: falló una vez en una corrida combinada y
    pasa sola. Es anterior a la etapa 5.
- **Orden de bloqueo en un caso raro (H-43, severidad baja):** si durante la cancelación aparece una partida en un envío
  nuevo después de bloquear las unidades, ese envío se bloquea después de la unidad. Un interbloqueo lo reintenta el
  ejecutor de comandos (40P01); no deja datos mal.
- **Sin prueba de API:** el año de un retrabajo (el disparador se prueba directo) y el lado de Recetas de AUD-16.
- **`erp-concesiones-pago`** no tiene variante de Firefox.
- **H-34, fuera de las fichas:** en `/orders/:id`, la proyección de cada trabajo (revisión, incorporación, elegibilidad) y
  el texto «Revisión del laboratorio: pendiente…» de `AltaLocalPage.jsx` siguen fijos.
- **Caja no se recarga sola** cuando otro módulo cambia el pago: «pago reversado» aparece al volver a abrirla.
- **Facultad de delegar:** solo la cuenta de Administración tiene `payments.manual.delegate` y no hay pantalla para darla
  a otra persona. AUD-107 lo deja en manos del propietario; su construcción (§13.13) no lo cambió.
- **Semilla de ejemplo:** `inventario.conteos` sigue con `aprobador_distinto` en `false` (dato de ejemplo de
  `semillas/055_inventarios.js`). Una instalación nueva la tiene encendida.
- **`npm test` intermitente:** en `aud8/ordenes5`, una primera corrida dio 128/129 sin identificar la prueba; las tres
  siguientes, 129/129.
- **Notas para la SPEC y el plan de la captura** (fuera de este árbol de documentos): R-185 ya rige para notas y archivos
  (409 `ORDEN_CERRADA`); T19 existe con `ordenes.administrar`; V-050 y V-051 se validan en el alta y en la cabecera;
  H-100 para F3 y F10 (§13.12.2). *(Agregadas el 2026-10-09 en la SPEC (R-185, T19, V-050 y V-051) y en el plan (F3 y
  F10).)*
- **La 073 y la 074** definen las dos `credit_folio` con el mismo «NCR-». No cambia nada.

#### 13.12.7 Preguntas para David

> **Decididas por David el 2026-10-08:** aceptó las 11 sugerencias (fichas AUD-103 a AUD-113 en
> `ERP-DECISIONES-PENDIENTES.md` §4.13). Las preguntas quedan abajo como estaban.

- **Órdenes:**
  - **Rehacer una unidad lista desde Calidad.** Hoy el retrabajo de Calidad también exige `produccion.supervisar`, que
    Calidad no tiene. ¿Calidad rehace sin supervisión? *(AUD-103)*
  - **Unidad regresada desde un bulto abierto.** Hoy se queda en el bulto y en el envío. ¿Sale con su motivo, como en la
    cancelación? *(AUD-104)*
  - **Aviso de «Regresar a revisión».** Hoy solo quedan el evento y la bitácora. ¿A quién se avisa? *(AUD-105)*
  - **Estados de la clínica.** «Devuelta» y «Aceptada» salen como «En revisión». ¿Se separan como en R-188? *(AUD-106)*
- **Dinero:**
  - **Quién apaga la regla de la facultad de pago manual.** Hoy, quien tiene `configuracion.gestionar`, que puede ser la
    persona sujeta a la regla. ¿Permiso propio, como en nómina? *(AUD-107)*
  - **Aviso al reabrir una conciliación.** Hoy solo queda en la bitácora. ¿Se avisa? *(AUD-108)*
  - **Prefijo de las notas de crédito.** ¿Se confirma «NCR-»? *(AUD-112)*
- **Inventarios y CxP:**
  - **Excedente sin consumo.** Hoy se acepta y puede cerrar la línea sin la revisión técnica de D20. ¿Va a revisión?
    *(AUD-109)*
  - **Tolerancia de la factura.** ¿Porcentaje o importe? ¿Se recalcula si llegan recepciones? ¿Se puede apagar «lo
    autoriza otra persona» con una sola persona en CxP? *(AUD-110)*
  - **Administración con los dos lados en conteos.** Tiene la política y el ajuste. ¿Se bloquea? *(AUD-111)*
  - **Disco compartido por recetas con rendimientos distintos.** ¿Qué rendimiento usan la capacidad y el costo?
    *(AUD-113)*

#### 13.12.8 Verificación conjunta

Sobre `dev` ed22093, con las tres ramas fusionadas y la integración:
- lint; `npm test`, 129/129; build;
- suite de API con el arnés: 795/795;
- instalación real con `--instalar`: `instalacion-aprobacion` 1/1 e `instalacion-avisos` 3/3;
- clúster desechable: privilegios 37/37, instalación 4/4 y migrador 30/30, este con las 072, 073 y 074;
- navegador, en tres carriles: 55 corridas, 240/240 pruebas, sin fallas;
- volumen: todas las lecturas dentro de su presupuesto: Finanzas › Rentabilidad por orden 243 ms, Inteligencia ›
  Rentabilidad 229 ms, Inteligencia › Hoy 272 ms y la ronda del tablero con 20 usuarios 1,9 s.

### 13.13 AUD-103 a AUD-111 (2026-10-08)

David decidió AUD-103 a AUD-113 el 2026-10-08, al construir la etapa 5 (§13.12.7; `ERP-DECISIONES-PENDIENTES.md` §4.13).
Las nueve que piden código se construyeron el mismo día en tres ramas con archivos separados. Cada rama tuvo su revisión
adversarial. Las tres están fusionadas en `dev`, en este orden:
- `aud9/dinero6` (be581b2), migración 075;
- `aud9/ordenes6` (fdcb255), sin migración;
- `aud9/inventario6` (762b18a), sin migración.

Los cambios que cada rama dejó fuera de su lista entraron juntos en fadd5f6 (§13.13.5). Sin ellos, `npm test` quedaba en
rojo. La instalación existente necesita asignar a mano el permiso nuevo (`ERP-PRODUCCION.md` §4.22).

#### 13.13.1 Órdenes, Producción y la clínica (AUD-103 a AUD-106; sin migración)

Rama `aud9/ordenes6`: 1598e6d (AUD-103 y AUD-104), 86e641f (AUD-105), c4b2f06 (AUD-106) y ffba2e4 (pruebas); su
revisión, en 01079b1. Fusionada en fdcb255.

- **Rehacer una unidad lista desde Calidad (AUD-103):**
  - `regresarUnidad` (`dominio/flujo.js`) no pide `produccion.supervisar` al retrabajo de Calidad que trae su
    `nonconformity_id`, de la misma unidad, y su motivo;
  - desde el tablero, y en el retrabajo sin no conformidad (origen inspección o solicitud de la clínica), sigue el 403
    `NO_AUTORIZADO`, con un texto que dice qué falta;
  - la marca de Terminada (072) no cambia: la orden sigue sin cancelarse (409 `ORDEN_TERMINADA`);
  - la bitácora del retrabajo guarda `nonconformity_id`. En una unidad lista sin no conformidad, el diálogo «Crear
    retrabajo» avisa que se rehace desde su no conformidad y no deja enviar a quien no supervisa.
- **Unidad regresada desde un envío abierto (AUD-104):**
  - la parte de la cancelación que saca partidas de envíos quedó como función común, `retirarDeEnvios`
    (`dominio/flujo.js`). La cancelación (D27) se comporta igual;
  - al regresar una unidad que está en un envío abierto, con o sin bulto, desde el tablero o desde el retrabajo de
    Calidad, su partida sale con la causa del regreso (`remove_reason`);
  - el bulto abierto registra `unidad_retirada` en su custodia («UP · regresada a <estación>: <causa>», acotado a 500
    caracteres), el envío sube de revisión y la orden anota `logistica_retirada`;
  - los acuses de `regresarUnidad` y `crearRetrabajo` traen `shipments: [{unit, shipment, package}]`. El diálogo de
    Calidad dice «sale del envío …»;
  - en un bulto sellado o un envío en ruta sigue el 409 y no cambia nada. Una vez lista otra vez, Logística puede volver
    a consolidar la unidad.
- **Aviso de «Regresar a revisión» (AUD-105):**
  - T19 emite `orden.regresada_revision`, «Orden <folio> regresada a revisión», con severidad informativa, el motivo
    completo y la audiencia `ordenes.revisar`. También le llega a quien hizo el regreso, como `orden.corregida`;
  - su entrada va primero en el bloque de Órdenes del catálogo de avisos: panel encendido, correo apagado. La crean la
    instalación, la semilla y el migrador (AUD-64). Nada va a la clínica.
- **Estados que ve la clínica (AUD-106, R-188):**
  - `ESTADO_EXTERNO` da «aceptada» para una orden aprobada sin producción;
  - `estadoParaClinica(estado_general, review_status)` (`dominio/crm.js`) separa «devuelta» dentro del «en-revision» del
    tablero. Una devuelta que se cancela sale «cancelada». Un estado general desconocido es un error;
  - la usan `GET /api/v1/orders` (lista y detalle de la captura, `AltaLocalPage.jsx`) y la vista previa del portal de
    Dentistas, donde «Devuelta» y «Aceptada» cuentan como activas y tienen su mosaico. `orders.js` sobrescribe
    `aggregate_state` después de `storedOrderProjection`;
  - el tablero no cambia: su `ESTADO_GENERAL_SQL` sigue agrupando devuelta y en revisión.
- **Pruebas:**
  - nueva, sobre PostgreSQL real: `ordenes-seguimiento-etapa5.test.js` (9: dos de AUD-103, tres de AUD-104, dos de
    AUD-105 y dos de AUD-106);
  - al día: `ordenes-estados.test.js` (H-34 con «aceptada»; AUD-05 con la salida del bulto abierto);
  - navegador: `tests/erp-seguimiento-etapa5.e2e.mjs` (5: AUD-103 y AUD-104 juntas, AUD-103 negativo, AUD-105 y dos de
    AUD-106; también con `NAVEGADOR=firefox`).
- **Verificación de la rama (con la revisión):**
  - lint sin avisos; build; `npm test` 128/129 con la rama sola y 129/129 con los cambios de fadd5f6 aplicados en
    temporal (falla «AUD-47: una etiqueta por cada tipo…» sin la etiqueta del aviso nuevo);
  - API del área 66/66; API completa 804/804;
  - navegador: `erp-seguimiento-etapa5` y `erp-ordenes-estados` 8/8 en Chromium y en Firefox;
    `erp-por-decidir-ordenes` y `erp-cancelacion-d27` en verde en Chromium;
  - instalación real con `--instalar`: `instalacion-avisos` 3/3 e `instalacion-aprobacion` 1/1, cada una en su propia
    instalación (§13.13.6);
  - no se corrió el clúster desechable.

#### 13.13.2 Pagos manuales, Caja y CxP (AUD-107, AUD-108 y AUD-110; migración 075)

Rama `aud9/dinero6`: 381fb88 (las tres y la 075) y f55357d (pruebas sin remanentes); su revisión, en 5ba250c. Fusionada
en be581b2. La 075 trata dos temas porque al grupo se le reservó un solo número; cada uno va en su sección comentada.

- **Quién apaga la regla de la facultad de pago manual (AUD-107):**
  - la 075 crea el permiso `finanzas.politica_pagos_manuales` («Política de pagos manuales (apagar la regla de
    autoconcesión)», en el grupo Finanzas de Roles) y no lo da a ningún rol, como `nomina.politica` en la 065;
  - en una base nueva o sembrada lo recibe solo Administración (`permisosAdministracion`). En una existente, nadie, hasta
    que Administración lo asigne;
  - apagar la regla (`guardarReglaAutoconcesionPago`) lo exige además de `configuracion.gestionar`: sin él, 403
    `APAGAR_REGLA_NO_AUTORIZADO`, con el nombre del permiso. Encenderla, o guardarla apagada si ya lo estaba, sigue con
    `configuracion.gestionar`, como en AUD-23. Sigue con motivo, versión de `facultades.pago_manual` y bitácora;
  - `GET /api/v1/configuracion/facultades/pago-manual` informa `apagar_exige` (`permiso`, `etiqueta`, `puede`). Sin el
    permiso, Concesión de pagos manuales no ofrece «Apagar regla» y dice qué permiso falta;
  - la facultad de delegar (`payments.manual.delegate`) no cambió: el permiso nuevo no abre la concesión.
- **Aviso al reabrir una conciliación de efectivo (AUD-108):**
  - tipo nuevo `logistica.conciliacion_reabierta` en el catálogo, para `finanzas.cobranza`, con su regla de fábrica
    («Conciliación de efectivo reabierta»). Lo crean la instalación, la semilla y el migrador: no necesita migración;
  - `reabrirConciliacionEfectivo` avisa «Conciliación de CJ-… reabierta», en el módulo Finanzas, con severidad de
    advertencia. El cuerpo dice quién la reabrió, el motivo, el pago desvinculado y el estado al que volvió el efectivo.
    Sin montos para nadie, así que no hay que distinguir lectores;
  - no le llega a quien la reabrió (`exceptUserId`). Con la regla apagada no se registra el aviso. La bitácora no cambia.
- **Tolerancia y excedente de la factura de proveedor (AUD-110):**
  - la tolerancia sigue siendo un porcentaje vacío de fábrica;
  - «Amparar recepciones»: `POST /api/v1/finanzas/cxp/facturas/:id/recepciones` (`ampararRecepcionesFactura`,
    `finanzas.cxp`, revisión esperada del proveedor). Ampara en una factura vigente las recepciones de su OC que llegaron
    después. Rechaza las de otra OC (422 `RECEPCION_AJENA`), las amparadas en otra factura vigente (409
    `RECEPCION_YA_FACTURADA`) y las facturas anuladas (409 `YA_ANULADA`);
  - al amparar, el excedente se recalcula con todo lo recibido que ampara, neto de correcciones. Usa el total de la OC,
    lo facturado antes y la tolerancia guardados al registrar, y toma el menor entre el excedente anterior y el nuevo: no
    sube. Puede quedar en cero y dejar de pedir autorización. Las facturas anteriores a la 074 solo amparan;
  - la base lo repite: la 075 redefine `guard_supplier_invoice`, que solo deja cambiar `received_value` y `excess` de una
    factura vigente con comparación, con los valores exactos. La anulación ya no puede cambiar la comparación. El
    runtime recibe `UPDATE(received_value, excess)`, con su contrato de privilegios;
  - la bitácora del amparo anota si la factura pedía autorización y si la sigue pidiendo, sin importes (AUD-40);
  - interruptor nuevo «El excedente lo autoriza otra persona» (`finanzas.cxp.excedente_autoriza_otra_persona`). Viene
    encendido: sin la clave cuenta como encendido, y al guardar sin ella se guarda encendido. Se apaga en Configuración
    › Finanzas y cobranza › Cuentas por pagar, con el motivo de la versión y su `configuracion_guardada`;
  - apagado, quien registró la factura también autoriza su excedente y queda la excepción
    `excedente_autorizado_con_regla_apagada`, con la revisión de la regla y el motivo, sin importes. La base lo repite
    (`guard_supplier_invoice_excess_authorization` lee la versión vigente);
  - pantalla: Facturas de proveedor ofrece «Amparar recepciones» cuando la OC tiene recepciones sin factura
    (`recepciones_sin_factura`); la hoja dice cuánto bajó el excedente y si aún pide autorización. «Autorizar
    excedente» se habilita para quien registró la factura con la regla apagada, y el diálogo avisa de la excepción;
  - Finanzas › Configuración ya no borra la tolerancia ni el interruptor al guardar `finanzas.cxp` desde esa pestaña.
- **Pruebas:**
  - nuevas, sobre PostgreSQL real: `avisos-conciliacion-reabierta.test.js` (4) y `cxp-excedente-recalculo.test.js` (5);
    `finanzas-facultad-autoconcesion.test.js` suma tres de AUD-107 (6 en total);
  - navegador: `tests/erp-caja-dinero.e2e.mjs` suma «AUD-107…» y «AUD-108…» (5) y
    `tests/erp-compras-calidad-etapa5.e2e.mjs`, dos «AUD-110…» (5); las dos también con `NAVEGADOR=firefox`.
- **Verificación de la rama (con la revisión):**
  - lint sin avisos; build; `npm test` 128/129 con la rama sola y 129/129 con el ejemplo de `finanzas.cxp` de fadd5f6
    aplicado en temporal;
  - API del área 29/29; API completa 807/807;
  - navegador: `erp-caja-dinero` y `erp-compras-calidad-etapa5` 10/10 en Chromium y en Firefox; `erp-concesiones-pago`
    y `erp-finanzas` 18/18 en Chromium; recorridos de Configuración 18/18 (en la construcción);
  - instalación real con `--instalar`: `instalacion-aprobacion` 1/1, `instalacion-avisos` 3/3 (por separado) e
    `instalacion.e2e` 2/2;
  - no se corrió el clúster desechable.

#### 13.13.3 Inventarios y Configuración (AUD-109 y AUD-111; sin migración)

Rama `aud9/inventario6`: 1da97c5 (AUD-109), 0990f23 (AUD-111), a9d1c57 (navegador) y 667814a (la matriz de fábrica de la
prueba solo mira los roles de fábrica). La revisión no encontró nada que corregir sin decidir política. Fusionada en
762b18a.

- **Excedente sin consumo frente a D20 (AUD-109):**
  - «consumo» es lo consumido en la línea (trabajo, versión vigente y artículo), el mismo `consumed` que usa D20.
    Requisito técnico y material no medible se deciden con las reglas de `aceptarDiferencia`;
  - con consumo mayor que cero, la devolución por excedente (por la UP o al resolver lo asignado) se acepta y cierra lo
    devuelto, como en AUD-14 (a);
  - con consumo cero y un requisito técnico del artículo y el producto (`calidad.requisitos_tecnicos`), o un material que
    el criterio de reutilización marca «no_soportado», la diferencia «no fue necesario» queda en revisión técnica:
    `review_reasons` = `consumo_cero` más `requisito_tecnico` o `no_medible`, aviso `inventario.diferencia_revision` para
    `calidad.revisar_diferencias` y bitácora `diferencia_en_revision` con origen `devolucion_excedente`;
  - Calidad la confirma (cierra) o no (la línea sigue pendiente) con `revisarDiferencia`, que no cambia. La solicita quien
    devuelve (Almacén);
  - con consumo cero sin eso, se acepta. Un requisito o criterio de otro artículo no cuenta;
  - lo hace `diferenciaPorExcedente` (`dominio/custodia.js`), con las funciones nuevas `razonesRevisionExcedente` y
    `revisionPorExcedente`;
  - el acuse trae `difference.status` (`aceptada` o `en_revision`). En revisión, Inventarios › Movimientos y Material
    entregado agregan «· DIF-… «no fue necesario» en revisión técnica antes de cerrar». Los textos de ayuda lo explican;
  - límite de la 074: `inventory_demand_differences_excedente` solo liga a la devolución una diferencia aceptada sin
    razones de revisión. La de revisión no lleva `return_entry_id` (la devolución consta en el motivo y en la bitácora) y
    cubre todo el pendiente de la línea. Si lo devuelto es menor, o la línea ya tiene otra diferencia en revisión, no se
    registra ninguna (AUD-118).
- **Administración con los dos lados en conteos (AUD-111):**
  - Configuración › Usuarios, roles y permisos avisa, sin bloquear, a quien reúne «Política de conteos» y «Ajustar
    inventario»;
  - en «Roles y permisos», un recuadro ámbar lista a cada persona con el rol, o la concesión directa, de donde le viene
    cada permiso. En «Usuarios del laboratorio», su fila dice «Reúne política de conteos y ajustar inventario», con el
    origen en el texto emergente;
  - «Gestionar roles…» avisa en vivo con los roles marcados, sin desactivar «Aplicar». «Miembros…» de un rol no avisa en
    el diálogo; el recuadro se actualiza al aplicar;
  - el cálculo vive en `components/configuracion/conteosDosLados.js`, sin imports. Usa los roles y sus miembros de
    `GET /api/v1/configuracion/roles` y las concesiones directas que esa lectura informa en `directos` desde fadd5f6;
  - la matriz por rol de fábrica está en la ficha AUD-111 (`ERP-DECISIONES-PENDIENTES.md` §4.13). De fábrica,
    Administración reúne los dos lados.
- **Pruebas:**
  - nuevas: `custodia-excedente-revision.test.js` (5, sobre PostgreSQL real), `configuracion-conteos-dos-lados.test.js`
    (3; la cuarta, de la concesión directa, entró en fadd5f6) y `tests/conteos-dos-lados.test.mjs` (5, en `npm test`);
  - navegador: `tests/erp-excedente-conteos-aud109-111.e2e.mjs` (2: AUD-109 y AUD-111; también con
    `NAVEGADOR=firefox`). `tests/configuracion-browser/run.mjs` sigue en verde con el aviso.
- **Verificación de la rama (con la revisión):**
  - lint sin avisos; build; `npm test` 134/134;
  - API del área 38/38; API completa 803/803 en la revisión, después del ajuste 667814a;
  - navegador: `erp-excedente-conteos-aud109-111` 2/2 en Chromium y en Firefox; recorridos de Configuración 18/18;
    `erp-custodia`, `erp-material`, `erp-pagos-costos-dec5` y `erp-diferencias` en verde en Chromium; `erp-invitacion`
    2/2 con `--instalar`;
  - instalación real con `--instalar`: `instalacion-aprobacion` 1/1;
  - no se corrió el clúster desechable.

#### 13.13.4 Corregido por las revisiones

- **Ruta del aviso de «Crear retrabajo» (01079b1, `aud9/ordenes6`):** el recuadro de AUD-103 mandaba a «Calidad › No
  conformidades › Crear retrabajo», una ruta que no existe en el menú. Ahora dice «se rehace desde su no conformidad
  (Producción › No conformidades › Acciones › Crear retrabajo…; si aún no la tiene, regístrela ahí)». Prueba:
  `erp-seguimiento-etapa5.e2e.mjs` exige la ruta real, en Chromium y en Firefox. El comentario H-34 de
  `AltaLocalPage.jsx` cita AUD-106.
- **Idempotencia del aviso de reapertura y del amparo (5ba250c, `aud9/dinero6`):** el código ya era idempotente; faltaban
  las pruebas que lo fijan. `avisos-conciliacion-reabierta.test.js` repite la reapertura con la misma clave: mismo acuse
  y un solo aviso. `cxp-excedente-recalculo.test.js` repite el amparo: mismo acuse, una sola entrada
  `factura_proveedor_recepciones_amparadas` y sin filas duplicadas en `supplier_invoice_receipts`. Los conteos de casos
  no cambian.
- **Remanentes de las pruebas nuevas (f55357d, `aud9/dinero6`):** la primera corrida completa dio 3 fallas en
  `cxp-precios`, `cxp-tres-vias` y `finanzas`, por datos que dejaban las pruebas nuevas en la base compartida. Ahora usan
  precios propios, restauran la versión exacta de `finanzas.cxp` y retiran el rol de cobranza.
- **Matriz de fábrica (667814a, `aud9/inventario6`):** la prueba veía roles que crean otras pruebas de la suite; ahora mira
  solo los de fábrica.

#### 13.13.5 Integración (fadd5f6)

Después de las tres fusiones entró en `dev`, en un solo commit, lo que cada rama dejó fuera de su lista:
- etiqueta del aviso `orden.regresada_revision` en `AVISOS` (`configuracion/estructura.js`). Sin ella falla «AUD-47: una
  etiqueta por cada tipo…» (AUD-105);
- «Devuelta» y «Aceptada» en `PORTAL_ORDEN_ESTADO` (`dentistas/catalogos.js`). Sin ellas, el portal dejaba la celda vacía
  y la captura mostraba el código (AUD-106);
- el acuse del tablero al regresar una unidad dice de qué envío salió (`DashboardPage.jsx`, AUD-104);
- el ejemplo de `finanzas.cxp` en `tests/configuracion-formularios.test.mjs` con `excedente_autoriza_otra_persona`. Sin él
  falla «ida y vuelta exacta» (AUD-110);
- `GET /api/v1/configuracion/roles` informa `directos`: las concesiones directas de alcance laboratorio por persona,
  filtradas por laboratorio y con la clave compuesta con `users`. Con ellas, el aviso de AUD-111 también cuenta una
  concesión directa. Prueba nueva en `configuracion-conteos-dos-lados.test.js`;
- comentario H-34 de `order-projections.js` con «aceptada» y «devuelta».

#### 13.13.6 Lo que quedó abierto

- **Decidido y por construir:** AUD-114 a AUD-119 (§13.13.7). AUD-120 confirma lo construido.
  *(Construidas el 2026-10-08: §13.15.)*
- **Instalación real:** `instalacion-aprobacion` e `instalacion-avisos` fallan si corren juntas en el mismo caso
  `--instalar`: la segunda exige un laboratorio recién instalado. Por separado pasan las dos. No lo causa esta tanda.
- **Suites de inventarios en Firefox:** `erp-custodia`, `erp-material`, `erp-diferencias` y `erp-pagos-costos-dec5` no
  leen `NAVEGADOR` y solo corren en Chromium.
- **AUD-104, texto de la custodia:** con una causa de casi 500 caracteres, el texto de la custodia («UP · regresada a
  <estación>: <causa>») puede quedar recortado; la partida guarda la causa completa.
- **AUD-109, quién vuelve a solicitar:** si Calidad no confirma la diferencia, la solicitud regresa a Almacén, que no tiene
  `produccion.aceptar_diferencias`. La línea sí aparece «por cerrar» para Coordinación. Es el comportamiento de D20 de
  siempre.
- **AUD-110, sin decidir:** si una corrección de Inventarios baja lo recibido de una factura ya registrada, el excedente
  queda fijo. AUD-117 decide que el recálculo use lo vigente y pueda subir.
- **`npm test` intermitente:** en `aud9/inventario6`, una primera corrida dio 133/134 sin identificar la prueba; las cinco
  siguientes, 134/134.
- **Facultad de delegar:** sigue sin pantalla para darla a otra persona (§13.12.6).

#### 13.13.7 Preguntas para David

> **Decididas por David el 2026-10-08:** aceptó las 7 sugerencias (fichas AUD-114 a AUD-120 en
> `ERP-DECISIONES-PENDIENTES.md` §4.13). Las preguntas quedan abajo como estaban.

- **Órdenes:**
  - **Qué no conformidad exime de supervisión.** Hoy, por API, sirve cualquiera de la misma unidad, aunque esté cerrada o
    ya tenga retrabajo. ¿Solo una abierta y sin retrabajo? *(AUD-114)*
  - **Retrabajo de Calidad sin no conformidad.** Hoy sigue pidiendo `produccion.supervisar`. ¿Se confirma? *(AUD-120)*
- **Avisos:**
  - **Avisos que quedan resueltos.** «Orden … regresada a revisión» y «Conciliación de CJ-… reabierta» quedan sin leer
    hasta que cada quien los abre. ¿Se resuelven al aprobar o devolver la orden, y al volver a conciliar? *(AUD-115)*
- **CxP:**
  - **Quién apaga «El excedente lo autoriza otra persona».** Hoy, quien escribe `finanzas.cxp`, que puede ser quien
    registró la factura. ¿Permiso propio, como «Política de pagos manuales»? *(AUD-116)*
  - **Recálculo del excedente.** Hoy usa la tolerancia y lo facturado antes que se guardaron al registrar, y nunca sube.
    ¿Lo facturado vigente? ¿Puede subir? ¿Se confirma «Amparar recepciones» como comando explícito? *(AUD-117)*
- **Inventarios:**
  - **Devolución parcial sin consumo con requisito o no medible.** Hoy no registra nada. ¿Entra sola a revisión por lo
    devuelto? *(AUD-118)*
  - **Requisito técnico «mínimo» con consumo cero.** Hoy Calidad solo puede no confirmar la diferencia. ¿Cómo la
    confirma? *(AUD-119)*

#### 13.13.8 Verificación conjunta

Sobre `dev` fadd5f6, con las tres ramas fusionadas y la integración:
- lint; `npm test`, 134/134; build;
- suite de API con el arnés: 825/825;
- instalación real con `--instalar`: `instalacion-aprobacion` 1/1 e `instalacion-avisos` 3/3;
- clúster desechable: privilegios 37/37, instalación 4/4 y migrador 30/30, este con la 075;
- navegador, en tres carriles: 251/251 pruebas, sin fallas;
- volumen: todas las lecturas dentro de su presupuesto: Finanzas › Rentabilidad por orden 244 ms, Inteligencia ›
  Rentabilidad 213 ms, Inteligencia › Hoy 268 ms y la ronda del tablero con 20 usuarios 1,6 s.

### 13.14 Etapa 6 de la auditoría (2026-10-08)

La etapa 6 de la hoja de ruta (navegación, formularios, recuadros de datos del laboratorio, teléfono, Firefox y el
planificador de AUD-100) se construyó el 2026-10-08 en tres ramas con archivos separados. Cada rama tuvo su revisión
adversarial. Las tres están fusionadas en `dev`, en este orden:
- `aud10/plandatos` (2b49403), migración 076;
- `aud10/uxnav` (2c52f90), sin migración;
- `aud10/uxforms` (01e4bcc), sin migración.

Los cambios que cada rama dejó fuera de su lista entraron juntos en 14ecafd (§13.14.5). Sin ellos, cuatro suites de
navegador quedaban en rojo. La instalación existente migra a la 076 sin pasos a mano: el planificador queda apagado
(`ERP-PRODUCCION.md` §4.23).

#### 13.14.1 Planificador, recuadros, teléfono y Firefox (AUD-100, H-48, H-114 y H-117; migración 076)

Rama `aud10/plandatos`: 7339fd6 (AUD-100), e9841d2 (AUD-100 y H-48) y 37ee531 (H-114 y H-117); su revisión, en a2f6f43
y f05050c. Fusionada en 2b49403.

- **Planificador de avisos (AUD-100, TRV-03):**
  - corre dentro de la API, sin cron ni servicios externos: un temporizador del propio proceso (`createPlanificador`,
    `apps/api/src/planificador.js`). `server.js` lo arranca junto al despachador y la API lo detiene al cerrar. Revisa
    cada minuto si le toca correr;
  - apagado de fábrica: sin ninguna versión en `scheduler_settings_versions` (076) no corre. Se enciende en
    Configuración › Notificaciones › Planificador de avisos, con una frecuencia en minutos sin valor de fábrica. Los
    límites, de 5 a 10080, son técnicos. Encendido sin frecuencia, tampoco corre;
  - se guarda con `POST /api/v1/configuracion/planificador` (`guardarPlanificador`): exige `configuracion.gestionar`,
    revisión esperada y motivo, y queda en la bitácora como `planificador_guardado`. La lectura del mismo camino
    (`configuracion.leer`) devuelve el estado, las tareas y las últimas 20 ejecuciones;
  - corre lo que hoy hace «Evaluar y avisar»: `evaluarSaldosVencidos`, `notificarAlertasEquipos` y
    `evaluarAlertasLogistica`. Cada módulo registra su tarea con la misma función de su comando: mismo cálculo, misma
    deduplicación y la misma auditoría, con `origen: planificador`. Cada tarea crea su operación en `operations`;
  - cada ejecución queda en `scheduler_runs`, solo de alta: ventana, frecuencia, revisión del ajuste, actor, inicio, fin,
    estado (`completa`, `con_omisiones` o `con_errores`) y el resultado de cada tarea. Una tarea que el comando rechaza
    (p. ej., `CONFIGURACION_PENDIENTE`) queda «omitida», sin avisos ni auditoría. Un error inesperado revierte solo esa
    tarea;
  - una ejecución por ventana: cada intento toma un bloqueo consultivo sin esperar y la ventana es clave única
    `(laboratory_id, window_start)`. La ventana se calcula con `date_bin` desde la medianoche del laboratorio;
  - corre a nombre de quien guardó la revisión vigente: la bitácora exige un usuario real y el runtime no crea usuarios.
    Si esa persona se desactiva, el planificador se detiene (estado «Detenido») hasta que alguien activo lo guarde. AUD-121
    decide un usuario «Sistema (planificador)».
- **Recuadros de datos del laboratorio (H-48, AUD-19):**
  - el recuadro de siempre, `AvisoDatosLaboratorio`, en 19 secciones más de Configuración (`datosLaboratorio` en
    `estructura.js`): sedes, personal, segmentos (retirados por C1, David 2026-11-09), listas de precios, estaciones, líneas, checklist y 12 catálogos técnicos;
  - en `Ambitos.jsx`, el aviso genérico «aún no ha configurado» se reemplazó por el recuadro en todo ámbito sin versión
    guardada, sin repetirlo si la sección ya trae el suyo;
  - recuadro en los directorios vacíos de Clínicas, Doctores, Catálogo de artículos y Proveedores, y en el planificador (la
    frecuencia). El catálogo de Equipos lo recibió en la integración;
  - el Catálogo de artículos vacío y sin filtros dice «Sin artículos en el catálogo», no «Ningún artículo coincide con los
    filtros».
- **Teléfono (H-114):**
  - Almacén móvil: la captura del código va arriba. El marco de cámara se cambió por una línea compacta. Los campos usan
    el tamaño de fábrica del `Input` (16 px en el teléfono, sin zoom al tocarlos) y los botones miden 40 px. Al encontrar
    un lote, la pantalla baja sola al resultado;
  - Cuentas por cobrar: «Excede límite» va bajo el nombre y las acciones en su propio renglón. Desde `sm`, una sola línea.
- **Firefox (H-117):**
  - `index.css` pinta una sombra de «hay más contenido» en los bordes, solo con fondos estándar. Va siempre en
    `.no-scrollbar`, y en `.tabs-scroll` y en el contenedor de tablas solo donde no existe `::-webkit-scrollbar`, es decir,
    en Firefox;
  - `-moz-osx-font-smoothing` junto a `-webkit-font-smoothing`;
  - las suites nuevas aceptan `NAVEGADOR=firefox`.
- **Pruebas:**
  - nueva, sobre PostgreSQL real: `planificador.test.js` (7: estado derivado, apagado de fábrica y permisos, sin
    frecuencia y límites, dos ejecuciones a la vez sin duplicar avisos, una por ventana, quien lo encendió inactivo y
    apagado);
  - navegador: `tests/erp-etapa6-plandatos.e2e.mjs` (5: H-114 y H-117, base sembrada) y
    `tests/erp-instalacion-datos-laboratorio.e2e.mjs` (2, con `--instalar`: recuadros en cada sección y en los
    directorios, y el planificador con sus tareas omitidas); las dos también con `NAVEGADOR=firefox`.
- **Verificación de la rama (con la revisión):**
  - lint sin avisos; build; `npm test` 134/134;
  - `planificador.test.js` 7/7; API completa 832/832;
  - navegador: `erp-etapa6-plandatos` 5/5 en Chromium y en Firefox (tres corridas seguidas en Firefox tras el arreglo);
    `erp-instalacion-datos-laboratorio` 2/2 en los dos; recorridos de Configuración 18/18; `erp-conteo-movil` y
    `erp-inventarios-navegacion` 3/3;
  - instalación real con `--instalar`: `instalacion-aprobacion` 1/1; en la construcción, además, `instalacion-avisos` e
    `instalacion.e2e`;
  - no se corrió el clúster desechable.

#### 13.14.2 Navegación (H-44, H-45, H-47, H-49, H-108, H-113 y AUD-101; sin migración)

Rama `aud10/uxnav`: b9a0a78 (H-44), 6574257 (lo demás) y 354f5eb (la prueba de instalación nueva); su revisión, en
10d7cac. Fusionada en 2c52f90.

- **Pestañas que no caben (H-44):**
  - componente nuevo `BarraDesplazable` (`components/ui/barra-desplazable.jsx`). Envuelve la barra que ya existe sin tocar
    sus pestañas;
  - flechas con «+N» elementos fuera de vista y degradado en el borde, solo cuando hay más. Las flechas llevan
    `aria-hidden` y quedan fuera del tabulador;
  - la rueda vertical desplaza en horizontal, también en Firefox (convierte `deltaMode` 1 y 2 a píxeles). `TabsScroller`
    de Producción también la convierte;
  - la pestaña activa se trae a la vista y se mantiene ahí cuando los contadores ensanchan la barra;
  - en Inventarios, Finanzas, Inteligencia, Dentistas, la sub-barra de Nómina productiva, los indicadores de Compras y
    CxP y la barra ejecutiva; Equipos y Logística, desde la integración.
- **El lugar en la dirección (H-45):**
  - el módulo y la pestaña viven en la dirección: `/?modulo=…&pestana=…` (`lib/navegacion.js`);
  - la dirección se valida con `canSeeModule`, `puedeAbrir` y una lista blanca de pestañas por módulo (`PESTANAS`). Lo que
    no pasa cae en la pantalla de inicio, o en el módulo sin pestaña, y la dirección se corrige;
  - cambiar de módulo agrega una entrada al historial; cambiar de pestaña reemplaza la actual. Las páginas no cambiaron:
    la pestaña se anota desde `volver(pestaña)`, que cada una ya llama (AUD-66);
  - Recargar conserva el lugar; Atrás regresa al módulo anterior sin salir del sistema; un enlace abre la pantalla también
    después de entrar por OIDC;
  - Producción restaura 8 de sus 13 pestañas (§13.14.6).
- **Entrada del dentista (H-47):**
  - una sesión sin módulos y con contexto de captura (`puedeCapturar`) va a `/ordenes`; sin contexto, su inicio sigue siendo
    «Mi cuenta»;
  - `/?modulo=cuenta` abre «Mi cuenta», y su «Volver» lleva a la captura (`destinoSinModulos`, corregido en la revisión);
  - el panel de avisos solo se monta con permisos del laboratorio: ya no hay 403 de `/avisos`;
  - el rótulo de la cuenta dice el puesto o los roles, «Dentista» o «Sin permisos del laboratorio».
- **Aviso de ajustes pendientes (H-49):**
  - `configuracionPendiente()` (`lib/operacion.js`) da el nombre de cada ajuste y su categoría como los dice
    Configuración;
  - `AvisoConfiguracion` (`components/layout/AvisoConfiguracion.jsx`) agrupa por categoría, con un enlace a la categoría
    solo para lo que la sesión puede guardar;
  - a los demás: «Faltan ajustes del laboratorio; pídalos a la administración…», sin nombres técnicos.
- **Accesibilidad (H-108):**
  - `<main id="contenido">` envuelve el módulo. El primer Tab es «Saltar al contenido», un botón visible al recibir el
    foco;
  - el módulo activo lleva `aria-current="page"` y el panel lateral, la etiqueta «Resumen del laboratorio»;
  - Órdenes y Producción tienen un `h1` para lectores de pantalla.
- **Órdenes vacía (H-113, AUD-19):** `estadoVacioOrdenes()` (`lib/estadosVacios.js`) distingue tres casos:
  - sin órdenes: «Todavía no hay órdenes», el recuadro de datos del laboratorio, «Nueva orden» si hay contexto de captura
    e «Ir a Configuración» si la sesión la ve;
  - sin coincidencias: el aviso y «Limpiar filtros» de siempre;
  - sin órdenes en un estado: «No hay órdenes en «…»» con «Ver todas».
- **Barra ejecutiva (AUD-101):**
  - completa en Producción y Órdenes; en Producción se compacta al bajar, como antes (AUD-124 lo confirma);
  - en los demás módulos, compacta de fábrica con el botón «Desplegar/Compactar»;
  - la preferencia se guarda por persona en su navegador, con `try/catch`: sin almacenamiento, compacta;
  - flechas y degradado de `BarraDesplazable` cuando hay indicadores fuera de vista.
- **Pruebas:**
  - sin pilas: `tests/navegacion-etapa6.test.mjs` (17, en `npm test`; la lista de pestañas se compara con los `TABS` de
    cada página);
  - navegador: `tests/erp-navegacion-etapa6.e2e.mjs` (15 en la rama, 17 desde la integración; a 1366×768, también con
    `NAVEGADOR=firefox`) y `tests/instalacion-navegacion.e2e.mjs` (1, con `--instalar`; también en Firefox).
- **Verificación de la rama (con la revisión):**
  - lint sin avisos; build; `npm test` 151/151;
  - API completa 825/825;
  - navegador: `erp-navegacion-etapa6` 15/15 en Chromium y en Firefox; `erp-ordenes-estados`, `erp-lectura-clinica`,
    `erp-seguimiento-etapa5`, `erp-pantallas-aud75-76` y `erp-pantallas-aud65-66` en verde con la corrección;
  - instalación real con `--instalar`: `instalacion-navegacion` 1/1 en Chromium y en Firefox; `instalacion.e2e` 2/2;
  - sin los cambios de la integración, `erp-compras`, `erp-compras-costos`, `erp-compras-calidad-etapa5` y `erp-bloques`
    fallan; con ellos, 3/3, 7/7, 5/5 y 11/11;
  - no se corrió el clúster desechable.

#### 13.14.3 Formularios, diálogos y mensajes (H-50, H-51, H-52, H-103, H-104, H-107, H-110, H-111, H-112 y H-116; sin migración)

Rama `aud10/uxforms`: bce3309 (H-107), d06ce80 (H-52), 08a3b55 (H-50, H-51 y H-111), 68a42aa (H-116), 6facf30 (H-112),
d66db2d (H-103, H-104 y H-110), dcb0429 (pruebas) y 61f216d (pruebas de Finanzas); su revisión, en 2baf26b, dbd2ed0,
59f06e6 y 66330c9. Fusionada en 01e4bcc.

- **Etiquetas conectadas (H-50):**
  - los `Campo` de Inventarios, Logística y Equipos usan `useControlAsociado` (`components/ui/campo.jsx`): la etiqueta se
    conecta con el primer control, incluido el `SelectTrigger` de Radix;
  - los filtros y selectores sueltos de Inventarios y Logística llevan `aria-label`;
  - Registrar no conformidad, desde la integración.
- **Formularios que dicen qué falta (H-51):**
  - obligatorios con asterisco por CSS y `aria-required`; el error va bajo el control, con `aria-invalid` y
    `aria-describedby`;
  - Caja, Nuevo artículo, Registrar movimiento o merma y Solicitar repuesto dicen junto al botón apagado «Para continuar
    falta …» (`Faltan`), en plural cuando son varios;
  - un importe de Logística con comas se rechaza junto al campo;
  - en Equipos, cada campo dice su error y el foco va al primero; ya no sale un aviso flotante;
  - el 400 `DATOS_INVALIDOS` nombra el campo y un motivo en español (`contracts.js`), sin copiar valores ni el mensaje de
    Zod.
- **Cajones con teclado (H-52):** FichaDoctor, FichaClinica, el estado de cuenta, PortalClinica y el drill-down de
  Inteligencia pasan a `Cajon` (`components/ui/cajon.jsx`): Escape los cierra, el foco entra y no se escapa, y al cerrar
  vuelve al botón que los abrió. Cerrado, no queda montado.
- **Foco al cerrar (H-107):** Dialog, Sheet y AlertDialog devuelven el foco al botón que los abrió (`useRetornoFoco`,
  `components/ui/foco.js`). La X se anuncia «Cerrar».
- **«Solicitar» refacción (H-103):** abre «Solicitar repuesto» con el mismo comando y el mismo permiso
  (`inventario.comprar`) que la ficha técnica. Sin el permiso, el botón queda apagado y dice qué falta. Ya no dice «no
  integrado».
- **Restos del prototipo (H-104):** «Cancelada con su orden» en la línea de tiempo; `data/nomina.js` solo conserva lo que
  se usa; Finanzas ya no pasa `sim`.
- **Mensajes (H-110):** «Entrega a Finanzas», «Detalle», «Antigüedad de saldos», «servidor» e «INOVATECH». Sin «(409
  SALDO_CAMBIO)» ni el código en la descripción de los avisos.
- **409 de Equipos sin perder lo escrito (H-111):** la ficha conserva lo tecleado y toma la revisión vigente. Los campos
  que la persona no tocó toman el valor nuevo y lo dicen; los que sí tocó se conservan.
- **Sesión vencida (H-112):**
  - un 401 abre «Tu sesión expiró». «Iniciar sesión» abre otra pestaña; la pantalla no se recarga y el formulario conserva
    lo capturado;
  - «Ya inicié sesión» relee la sesión; si aún no hay, lo dice;
  - Recepción y Surtido reintentan con el token CSRF de la sesión nueva (`csrfVigente` de `lib/api.js`, corregido en la
    revisión).
- **Confirmaciones (H-116):** `useConfirmar` (`components/ui/confirmar.jsx`) antes de publicar o cerrar una ruta, cerrar
  un acuse, descartar un bulto vacío y cancelar o archivar una nota interna. «Volver» no hace nada.
- **Pruebas:**
  - sin pilas: `tests/ux-etapa6.test.mjs` (15, en `npm test`);
  - navegador: `tests/erp-formularios-etapa6.e2e.mjs` (9, también con `NAVEGADOR=firefox`) y `tests/logistica-browser.mjs`
    («Volver» en Publicar ruta);
  - al día: las pruebas que buscaban «Close», «Aging por vencimiento», «Innovatech» o «servidor local».
- **Verificación de la rama (con la revisión):**
  - lint sin avisos; build; `npm test` 149/149;
  - API completa 825/825;
  - navegador: `erp-formularios-etapa6` 9/9 en Chromium (dos corridas) y en Firefox (tres corridas seguidas); 14 suites
    del área en verde en Chromium; recorridos de Logística, Inteligencia y Dentistas; en la construcción, las 55
    `erp-*.e2e.mjs` en Chromium;
  - instalación real con `--instalar`: `instalacion-aprobacion` 1/1;
  - no se corrió el clúster desechable.

#### 13.14.4 Corregido por las revisiones

- **Prueba del planificador que pasaba en vacío (a2f6f43 y f05050c, `aud10/plandatos`):** en la suite completa, otros
  archivos ya avisaban todo lo de la semilla, y «dos ejecuciones a la vez» comparaba 0 con 0. Ahora crea su propio equipo
  con un plan vencido y exige un solo aviso tras dos ejecuciones simultáneas.
- **Quien lo encendió, inactivo (a2f6f43):** caso nuevo sobre la base real: no corre ni registra; al reactivarlo, vuelve.
  En ese estado, la pantalla deja guardar sin cambios.
- **Textos del planificador (a2f6f43):** una tarea omitida dice «omitida (falta su configuración en este módulo)», con el
  código en el título emergente. «Corre dentro de la API» pasó a «Corre dentro del propio sistema, sin servicios
  externos».
- **Cuentas por cobrar en Firefox (`aud10/plandatos`):** el clic en la pestaña llegaba antes de cargar Finanzas. La prueba
  espera y repite el clic hasta ver la pestaña elegida.
- **El dentista perdía «Mi cuenta» (10d7cac, `aud10/uxnav`):** toda sesión sin módulos y con captura se desviaba a
  `/ordenes`, también con `/?modulo=cuenta`. Ahora la respeta; y un enlace a un módulo del laboratorio lo lleva a su
  captura. Dos casos nuevos en `erp-navegacion-etapa6`.
- **Reintento de Recepción y Surtido (2baf26b, `aud10/uxforms`):** tras volver a entrar, mandaban el token CSRF de la sesión
  vencida y el servidor respondía 403. Ahora usan `csrfVigente`. Prueba en `ux-etapa6.test.mjs` y en
  `erp-formularios-etapa6` («H-112 en Recepción»), que falla sin el cambio.
- **«Volver» en Publicar ruta (dbd2ed0):** `logistica-browser.mjs` comprueba que la ruta sigue en borrador.
- **H-103 con prueba de comportamiento (59f06e6):** Técnico ve el botón apagado; Almacén crea la solicitud real.
- **Plural y suite inestable (66330c9):** «Para continuar faltan …» con varios datos. En Firefox, el clic en una pestaña
  caía en otra mientras la barra se reacomodaba: la suite usa `irAPestana`, que repite el clic hasta ver el contenido.

#### 13.14.5 Integración (14ecafd)

Después de las tres fusiones entró en `dev`, en un solo commit, lo que cada rama dejó fuera de su lista:
- `erp-compras`, `erp-compras-costos`, `erp-compras-calidad-etapa5` y `erp-bloques` vuelven a la raíz en lugar de recargar,
  porque Recargar conserva el módulo (H-45). `erp-bloques` lee el aviso de ajustes con los nombres de Configuración (H-49);
- `BarraDesplazable` en las pestañas de Equipos y Logística (H-44);
- Registrar no conformidad, con cada etiqueta conectada (H-50);
- «Antigüedad de saldos» en el resumen de Finanzas y en la nota de Inteligencia; «INOVATECH» en Concesión de pagos
  manuales (H-110);
- el recuadro de datos del laboratorio en el catálogo vacío de Equipos, con su paso en
  `erp-instalacion-datos-laboratorio` (H-48);
- `erp-conteo-movil` e `instalacion.e2e` aceptan `NAVEGADOR=firefox` (H-117);
- en la captura, el dentista ve «Mi cuenta» en lugar de «Tablero del laboratorio» (H-47), con dos casos nuevos en
  `erp-navegacion-etapa6`;
- el job manual de navegador del CI suma el paso de `instalacion-navegacion` y corre `erp-instalacion-datos-laboratorio`
  con `--instalar` dentro del bucle.

Se descartó el cambio opcional de las pestañas de Producción (H-45): va a la undécima tanda.

#### 13.14.6 Lo que quedó abierto

- **Decidido y por construir:** AUD-121, AUD-122, AUD-123 y AUD-125 (§13.14.7). AUD-124 confirma lo construido.
  *(Construidas el 2026-10-08: §13.15.)*
- **Para la undécima tanda:** *(construido el 2026-10-08, con el clic en Firefox y el aviso doble: §13.15)*
  - **H-111 en Configuración:** Almacenes, Precios y Estaciones siguen pidiendo «Cierra y vuelve a abrir» tras un 409. Se
    puede aplicar el patrón de la ficha de Equipos;
  - **H-51 en tres formularios:** Nota de crédito, Nuevo doctor y Nuevo segmento (este ya no existe, C1 David 2026-11-09) siguen con el botón apagado sin decir qué
    falta. Pueden usar `Faltan` y `useControlAsociado`;
  - **H-104:** retirar `ModulePlaceholder`, `DefaultSummary` e `identidad.contacto`, después de confirmarlo con knip;
  - **H-114 en el teléfono:** la barra ejecutiva sigue visible fuera de Producción, y Mensajero y Despacho siguen con partes
    cortadas y botones pequeños;
  - **H-45 en Producción:** Inspección, No conformidades, Retrabajos, Historial y Detalle de orden se recargan en el módulo
    sin pestaña;
  - **H-113 en el tablero:** el estado vacío del tablero de Producción no se revisó. Además, Órdenes muestra «Todavía no
    hay órdenes» a un laboratorio con historial y sin movimiento en 60 días; distinguirlo pide un dato del servidor;
  - **El clic en Firefox:** al entrar a un módulo, el primer clic en una pestaña a veces cae en otra mientras la barra se
    reacomoda. Las suites lo compensan; una persona puede verlo con un clic rápido. Causa no confirmada.
- **Otros:**
  - **Aviso doble posible:** si alguien pulsa «Evaluar y avisar» de Finanzas o de Logística justo cuando corre el
    planificador, el mismo aviso puede salir dos veces ese día. Esos dos comandos no toman bloqueo; Equipos sí. Ya pasaba
    con dos personas;
  - **Límites de la sombra de H-117:** se tapa con el color de tarjeta, así que en otro fondo se nota una franja en los
    bordes, y no se ve detrás de celdas opacas. `components/ui/table.jsx` usa `:has()`: en Firefox anterior a 121 solo se
    pierde el relleno de las celdas con casilla;
  - **`erp-por-decidir-ordenes`:** la prueba 5 (Escape que no cierra el detalle) falló dos veces en la construcción de
    `aud10/uxnav` y después pasó cinco;
  - **Carriles de navegador:** el script que reparte las suites en tres carriles no da `--instalar` a
    `erp-instalacion-datos-laboratorio` (§13.14.8).

#### 13.14.7 Preguntas para David

> **Decididas por David el 2026-10-08:** aceptó las 5 sugerencias (fichas AUD-121 a AUD-125 en
> `ERP-DECISIONES-PENDIENTES.md` §4.13). Las preguntas quedan abajo como estaban.

- **Planificador:**
  - **A nombre de quién corre.** Hoy, de quien lo encendió; si esa persona se desactiva, se detiene. ¿Un usuario «Sistema»
    dedicado? *(AUD-121)*
  - **Qué más corre.** Hoy, saldos vencidos y alertas de Equipos y Logística. ¿Entran «Órdenes sin avance» y el pronóstico
    semanal? *(AUD-122)*
- **Mensajes:**
  - **Códigos técnicos a la vista.** Hoy se ven «PRECIOS_PENDIENTES: …» y nombres de campo en inglés. ¿Se quitan de la
    vista? *(AUD-123)*
- **Barra ejecutiva:**
  - **Producción al desplazarse.** Hoy se compacta al bajar. ¿Se confirma? *(AUD-124)*
- **Órdenes:**
  - **Columnas en laptops.** La tabla no prioriza columnas (segunda parte de H-115). ¿Cuáles quedan siempre a la vista?
    *(AUD-125)*

#### 13.14.8 Verificación conjunta

Sobre `dev` 14ecafd, con las tres ramas fusionadas y la integración:
- lint; `npm test`, 166/166; build;
- suite de API con el arnés: 832/832;
- instalación real con `--instalar`: `instalacion-aprobacion` 1/1 e `instalacion-avisos` 3/3;
- clúster desechable: privilegios 37/37, instalación 4/4 y migrador 30/30, este con la 076;
- navegador, en tres carriles: 282 aprobadas y 2 fallidas. Las dos son de `erp-instalacion-datos-laboratorio`, que exige
  `--instalar`, y el script de carriles no se lo daba. Corrida aparte con `--instalar`: 2/2 en Chromium y 2/2 en Firefox;
- volumen: todas las lecturas dentro de su presupuesto: Finanzas › Rentabilidad por orden 241 ms, Inteligencia ›
  Rentabilidad 212 ms, Inteligencia › Hoy 264 ms y la ronda del tablero con 20 usuarios 1,8 s;
- gitleaks sobre todo el historial: sin hallazgos (§13.14.9).

#### 13.14.9 Incidente de gitleaks (2026-10-08)

- **Qué pasó:** las abreviaturas de prueba de la matriz de cobertura que empiezan con «API:» seguidas de un nombre con
  guiones (las de órdenes, del commit 14152b5) dieron 5 falsos positivos de la regla `generic-api-key`. Son nombres de
  archivos de prueba, no claves.
- **Qué se hizo:** se registraron por su huella en `.gitleaksignore` (5e7a171). La verificación local corre gitleaks
  antes de subir.
- **Para los documentos:** no escribir abreviaturas nuevas de ese tipo. Se cita el archivo de prueba por su nombre (p.
  ej., `planificador.test.js`).

### 13.15 Undécima tanda y cierre de la auditoría (2026-10-08/09)

La undécima y última tanda construyó AUD-114 a AUD-125, H-109 (contraste) y lo que la etapa 6 dejó a medias (§13.14.6).
Se hizo en tres ramas con archivos separados, cada una con su revisión adversarial. Las tres están fusionadas en `dev`,
en este orden:
- `aud11/calidad7` (626cd6b), migración 077;
- `aud11/avisoscxp` (11bd50c), migración 078;
- `aud11/uxresto` (8cc0486), sin migración.

La 077 entró antes que la 078, como exige el migrador posicional. El cierre, en `dev`, aplicó lo que las ramas dejaron
fuera de su lista y construyó AUD-126 a AUD-130 (§13.15.5). La instalación existente migra a la 079 sin pasos a mano
(`ERP-PRODUCCION.md` §4.24).

#### 13.15.1 Calidad e Inventarios (AUD-114, AUD-118 y AUD-119; migración 077)

Rama `aud11/calidad7`: 4a0fa9b (AUD-114) y aa681a9 (AUD-118 y AUD-119); su revisión, en 156cdf9. Fusionada en 626cd6b.

- **Qué no conformidad exime de supervisar (AUD-114):**
  - `crearRetrabajo` (`modulos/calidad.js`) bloquea la no conformidad (`FOR UPDATE`) y exige que sea de la misma unidad
    (422), no cerrada (409 `NC_CERRADA`) y sin retrabajo (409 `NC_CON_RETRABAJO`);
  - cada 409 dice qué hacer: reabrirla (AUD-10), registrar una nueva o crear el retrabajo sin ella, con supervisión;
  - el 409 vale también para quien supervisa producción. Sin no conformidad, sigue el 403 (AUD-120, sin código).
- **Devolución parcial sin consumo (AUD-118):**
  - la 077 cambia `inventory_demand_differences_excedente`: una diferencia ligada a una devolución puede ir a revisión
    técnica, siempre con consumo cero, `consumo_cero` y `requisito_tecnico` o `no_medible`;
  - `revisionPorExcedente` (`dominio/custodia.js`): si lo devuelto no cubre todo el pendiente, registra la diferencia «no
    fue necesario» por lo devuelto, ligada a la devolución (`return_entry_id`), en revisión, con aviso a Calidad y
    `partial: true` en la bitácora. La devolución total sigue como en AUD-109;
  - al confirmarla, `revisarDiferencia` no exige el resto de la custodia y solo libera la reserva si cubre todo el
    pendiente. Lo pendiente se cierra por D20.
- **Confirmar debajo del mínimo (AUD-119):**
  - columna `below_requirement_reason`, que es la marca. Su restricción `inventory_demand_differences_debajo_requisito`
    exige de 1 a 1000 caracteres, confirmada, causa distinta de sustitución y requisitos. `GRANT UPDATE` de la columna,
    con su contrato de privilegios;
  - sin motivo, 409 `REQUISITO_TECNICO`; con motivo y sin quedar debajo de un mínimo, 422. La bitácora lleva
    `below_requirement`, `below_requirement_codes` y `below_requirement_reason`;
  - el detalle de la línea expone la marca y `from_return`; el CSV agrega «Debajo del requisito técnico (motivo)»;
  - pantalla: recuadro ámbar en Inventarios › Diferencias › Revisión técnica; «Confirmar» espera el motivo.
- **Pruebas:** `ordenes-seguimiento-etapa5.test.js` (11, dos de AUD-114); `custodia-excedente-revision.test.js` (11: cuatro
  de AUD-118, dos de AUD-119 y el límite de AUD-109 reescrito); `diferencias-consumo.test.js` (cabecera del CSV);
  `tests/erp-excedente-conteos-aud109-111.e2e.mjs` (3, en Chromium y Firefox).
- **Verificación de la rama (con la revisión):** lint sin avisos; build; `npm test` 166/166; API completa 840/840;
  navegador del área 8/8 en Chromium y en Firefox; `erp-diferencias` 1/1 en Chromium (no tiene Firefox); instalación
  real con `--instalar`, `instalacion-aprobacion` 1/1; no se corrió el clúster desechable.

#### 13.15.2 Avisos, CxP y planificador (AUD-115, AUD-116, AUD-117, AUD-121 y AUD-122; migración 078)

Rama `aud11/avisoscxp`: a64c8e5 (API), 79ec6a1 (web) y fced664 (pruebas); su revisión, en a1a5ab4 y 947538e. Fusionada en
11bd50c.

- **Avisos que quedan resueltos (AUD-115):** «Orden … regresada a revisión» al aprobar o devolver otra vez, y «Conciliación
  de CJ-… reabierta» al volver a conciliar ese efectivo, con `marcarLeidoParaTodos`. No se borra nada.
- **Quién apaga la regla del excedente (AUD-116):** `apagarExige` con «Política de pagos manuales»; sin el permiso, 403
  `APAGAR_REGLA_NO_AUTORIZADO`. Encenderla, con el permiso de escritura de CxP (AUD-129 lo confirma).
- **Recálculo con lo vigente (AUD-117):**
  - `recalcularExcedentes` (`finanzas-cxp.js`), al amparar, al anular otra factura de la OC y al corregir una recepción;
    sube o baja; bitácora `excedente_factura_recalculado` sin importes;
  - cada autorización guarda `authorized_excess`; lo nuevo por encima vuelve a pedir autorización;
  - la 078 reescribe las tres guardas de CxP, cambia la llave de las autorizaciones y rellena las anteriores con el
    excedente que tenía la factura.
- **Cuenta «Sistema (planificador)» (AUD-121):** `users.system_kind`, inactiva, con las guardas de la 078. La crean
  `npm run instalar`, la semilla 010 y el migrador (`completarUsuarioSistema`). Fuera de Usuarios y de Personal; 409
  `USUARIO_SISTEMA`. El planificador corre a su nombre; se quitó `actor_inactivo` y existe `sin_usuario_sistema`.
- **Tareas del planificador (AUD-122):** «Órdenes sin avance» y «Pronóstico semanal» se suman; cinco tareas, cada una con
  su interruptor apagado de fábrica (`scheduler_settings_versions.tasks`). Encendido sin tareas: `sin_tareas`.
- **Etapa 6, aviso doble:** «Evaluar y avisar» de Finanzas, Logística, Órdenes sin avance y el pronóstico toman
  `pg_advisory_xact_lock`, como Equipos.
- **Pruebas:** `avisos-resueltos-etapa6.test.js` (3), `cxp-excedente-vigente.test.js` (5), `cxp-excedente-recalculo.test.js`
  (5), `cuenta-sistema-planificador.test.js` (4), `planificador.test.js` (11); navegador `tests/erp-avisos-cxp-planificador.e2e.mjs`
  (3) y `tests/instalacion-usuario-sistema.e2e.mjs` (2, con `--instalar`); se ajustaron cinco suites de instalación que
  contaban todos los usuarios.
- **Verificación de la rama (con la revisión):** lint; build; `npm test` 166/166; API completa 848/848; instalación real
  con `--instalar` en verde (aprobación, usuario del sistema, avisos, instalación, navegación y datos del laboratorio);
  navegador del área en Chromium y Firefox, cada suite en su base; no se corrió el clúster desechable.

#### 13.15.3 Pantallas y restos de la etapa 6 (AUD-123, AUD-125, H-109, H-45, H-51, H-104, H-111, H-113, H-114 y el clic en Firefox; sin migración)

Rama `aud11/uxresto`: a2faccd (H-113), 91270d2 (H-109), 8f8b0f5 (AUD-123), 48fde22 (H-111, H-51 y H-104), 04f19fe
(AUD-125, H-45, H-113, H-114 y el clic) y c700360 (prueba de AUD-98); su revisión, en 43c4377 y 0cadf3a. Fusionada en
8cc0486.

- **Errores sin códigos (AUD-123):** `lib/mensajesError.js`; el código sigue en `ApiError.code`; el 400 `DATOS_INVALIDOS`
  nombra el campo con `NOMBRES_CAMPO` o dice «un dato del formulario».
- **Columnas de Órdenes (AUD-125):** debajo de 1440 px, siempre Folio, Trabajo, Clínica, Estado, Compromiso (nueva),
  Ingreso y, con economía, Cobranza; las demás con «Columnas», recordado por persona (`components/ordenes/columnas.js`).
- **Contraste (H-109):** `--muted-foreground` al 38 % y 66 %; letra mínima de 10 px; colores de bajo contraste subidos de
  tono; Identidad visual avisa si el color de la marca no llega a 4.5:1, sin impedir guardar.
- **Restos de la etapa 6:**
  - H-111: 409 sin perder lo escrito en Almacenes, ubicaciones, segmentos (retirados por C1, David 2026-11-09), precios, estaciones y líneas;
  - H-51: Nota de crédito y de cargo, Nuevo doctor y Nuevo segmento dicen qué falta;
  - H-104: se retiraron `ModulePlaceholder` y `DefaultSummary` (y en el cierre, `identidad.contacto`);
  - H-45: Producción restaura sus 13 pestañas desde la dirección;
  - H-113: el servidor devuelve `hay_ordenes`; Órdenes y el Tablero de Flujo distinguen sus casos vacíos;
  - H-114: barra plegable oculta por debajo de 640 px fuera de Producción y Órdenes; Mensajero y Despacho caben;
  - clic en Firefox: `BarraDesplazable` abre la pestaña que se apretó.
- **Pruebas:** `tests/ux-resto-etapa6.test.mjs` (13, en `npm test`) y `tests/erp-uxresto-etapa6.e2e.mjs` (10, a 1366×768 y
  390×844, en Chromium y Firefox); ajustadas `navegacion-etapa6`, `marca`, `erp-pantallas-aud53-55` y
  `logistica-cierre-browser`.
- **Verificación de la rama (con la revisión):** lint; build; `npm test` 180/180; API completa 832/832; nueve suites de
  navegador juntas 54/54 en Chromium; `erp-uxresto-etapa6` y `erp-navegacion-etapa6` 27/27 en Firefox; instalación real
  1/1; no se corrieron el clúster desechable ni las suites viejas `logistica-*-browser`.

#### 13.15.4 Corregido por las revisiones

- **Prueba débil de AUD-119 (156cdf9):** la aserción final chocaba con la guarda de la 045 y nunca ejercía la restricción
  nueva. Ahora un `UPDATE` como dueño sobre una diferencia en revisión choca con
  `inventory_demand_differences_debajo_requisito`, que la prueba identifica por su nombre.
- **Aviso de recepción corregida (a1a5ab4):** decía que una factura anterior a la 074 «se recalculó». Ahora solo lo dice
  si se recalculó; si no, «La factura … no cambia». Prueba en `cxp-excedente-vigente.test.js`, que falla sin el cambio.
- **Prueba del migrador de AUD-121 (947538e):** dependía del orden de la suite; ahora comprueba que la bitácora queda a
  nombre de una persona activa con la concesión de administrar accesos.
- **Clic en las pestañas (43c4377):** el navegador manda el clic a la barra, no a la otra pestaña; la corrección no
  actuaba. Ahora sí, y la prueba usa el ratón real (falla sin la corrección).
- **«+N» de «Columnas» (43c4377):** contaba Monto y Saldo sin economía. Ahora cuenta solo lo visible; prueba negativa.
- **H-113 contra el servidor real (0cadf3a):** la consulta `EXISTS` solo se probaba con respuestas simuladas.
- **AUD-127 (c8e43b2):** la lista decía «ya se autorizó después» aunque nadie hubiera autorizado. Ahora exige una
  autorización posterior a la marca; si no, `ya_no_se_requiere`.

#### 13.15.5 Integración y cierre (e728c5c a d53f047)

- **e728c5c:** la bitácora de Equipos lleva `encendido_por`, `encendido_por_id` y `revision_planificador` (AUD-121); H-113
  con `hay_ordenes` positivo en `flujo.test.js` y negativo en `tests/instalacion-navegacion.e2e.mjs`.
- **7585d54:** AUD-126 (aviso `finanzas.excedente_subio`), AUD-127 (migración 079, `supplier_invoice_overpayment_marks`) y
  la guarda AUD-40 en `ampararRecepcionesFactura`.
- **da830e2 y dd9153d:** AUD-128 (barra compacta por debajo de 768 px en todos los módulos; la barra sigue el ancho por sí
  misma) y la suite `tests/erp-cierre-tanda11.e2e.mjs`; la instalación real comprueba la regla del aviso nuevo
  (`tests/instalacion-avisos.e2e.mjs`).
- **5210271:** se retiró `identidad.contacto` (H-104); la categoría se llama «Identidad visual».
- **c8e43b2:** revisión del cierre (§13.15.4).
- **d53f047:** AUD-130 (sin aviso para una factura pagada y sin saldo con la regla apagada) y la guarda AUD-40 en
  `registrarFacturaProveedor`, que también vacía la diferencia.
- **Pruebas nuevas del cierre:** `cxp-excedente-pagada.test.js` (10: AUD-126, AUD-127, AUD-130 y AUD-40),
  `tests/erp-cierre-tanda11.e2e.mjs` (2, en Chromium y Firefox), AUD-128 en `tests/navegacion-etapa6.test.mjs` y H-104 en
  `tests/ux-resto-etapa6.test.mjs`.
- **Documentos (2026-10-09):** H-20 (leyenda de «E2E:tN» y dos citas sin archivo en la matriz), H-40 (notas en la SPEC),
  H-57 (fila P7, §0 de este documento e identificadores repetidos) y H-106 (los cuatro contratos de
  `apps/api/src/contracts/`); notas de §13.12.6 en la SPEC y el plan de la captura.

#### 13.15.6 Lo que quedó abierto

- **Pendientes técnicos (severidad baja):**
  - AUD-118: si la diferencia ligada a una devolución parcial cubre al confirmarse todo el pendiente, se aplica el cierre
    sin exigir la custodia. No se encontró una ruta real para llegar ahí; mismo criterio que AUD-14 (a);
  - H-111: el diálogo de activar o desactivar un almacén calcula la acción con el estado al abrir; tras un 409, el
    servidor decide. No se pierde nada;
  - AUD-40: en `ampararRecepcionesFactura` y `registrarFacturaProveedor`, la rama sin precios no se alcanza hoy (el
    comando exige `finanzas.cxp`); la prueba no cubre el vaciado;
  - H-104: una versión vieja de `identidad.contacto` quedaría sin lector en `settings_versions`. No hay instalaciones
    reales;
  - AUD-128: `modoBarra({telefono})` solo lo usa la prueba unitaria;
  - P7 en el código (H-57): el 409 `CAMBIO_PRODUCTIVO_PENDIENTE` y su comentario (`modulos/tablero-ordenes.js`) aún dicen
    «pendiente de decisión: P7 y DEC-2». P7 está decidida; corregir el texto es un cambio de código.
- **Pruebas:**
  - `erp-por-decidir-ordenes`: la prueba de AUD-87 falló una vez en una corrida combinada, sin diagnóstico; no se repitió;
  - `erp-etapa6-plandatos` supone una base propia y tuvo una falla intermitente de H-114 en Firefox;
  - `erp-diferencias` no tiene variante de Firefox;
  - no se corrieron en Firefox después del cierre `erp-avisos-cxp-planificador` y `erp-compras-calidad-etapa5` (sí en su
    rama); no se corrieron las suites viejas `logistica-*-browser` ni el clúster desechable en las ramas.
- **Documentos y CI:**
  - H-20: los recorridos de navegador del CI siguen solo a mano (`workflow_dispatch`); correrlos en cada pull request a
    `main` es un cambio de CI. Las citas «E2E:tN» quedan, con su correspondencia en la leyenda;
  - H-40: la SPEC conserva los párrafos que dicen «ya creadas»; llevan una nota. Reescribirlos lo decide David;
  - H-106: de los contratos no se comprobaron, en surtido, §2, §4, §5 y §6; en cuarentena, las cotas de bytes, los
    cursores, el token y los campos de cada ruta; en recepción, la recepción contra OC y la carga inicial con D18; en
    nómina, los cuerpos de cada ruta, la fórmula de `calcularPeriodo` y los avisos.
- **Laboratorio:** el color de la marca de las semillas (#1a73e8) no llega a 4.5:1 como enlace sobre gris; Identidad
  visual lo avisa y el laboratorio decide.

#### 13.15.7 Decisiones aceptadas por autorización previa (David debe revisarlas)

> David no respondió estas cinco. Antes de dormir autorizó aceptar todas las recomendaciones que surgieran. Se aceptó la
> sugerencia recomendada; él debe revisarlas y revertir lo que no le guste (fichas en `ERP-DECISIONES-PENDIENTES.md`
> §4.13).

- **AUD-126:** aviso propio «Excedente de FP-… subió» a quien autoriza excedentes, sin importes. Construida.
- **AUD-127:** no se revierte ningún pago; marca «pagada por encima de lo autorizado» y autorización posterior de otra
  persona de CxP (con la regla apagada, solo la marca). Construida (079). Interpretación: «otra persona» es distinta de
  quien registró la factura; no se excluye a quien aplicó el pago.
- **AUD-128:** en el teléfono (menos de 768 px), barra compacta en todos los módulos. Construida.
- **AUD-129:** encender la regla del excedente no pide «Política de pagos manuales»; apagarla sí. Sin código.
- **AUD-130:** sin aviso para una factura pagada y sin saldo con la regla apagada; la marca queda. Construida.
- **Por confirmar también:** en AUD-125 se leyó «Ingreso» como la fecha de ingreso. Si quería decir un importe, sobra como
  columna fija.

#### 13.15.8 Verificación conjunta

*Sobre `dev` d53f047 y 95886c8:
- lint; `npm test`, 181/181; build;
- suite de API con el arnés: 866/866;
- instalación real con `--instalar`: `instalacion-aprobacion` 1/1 e `instalacion-avisos` 3/3;
- clúster desechable: privilegios 37/37, instalación 4/4 y migrador 30/30, este con la 077, la 078 y la 079;
- navegador, en tres carriles sobre 95886c8: 64 corridas, 297/297 pruebas, sin fallas;
- volumen: todas las lecturas dentro de su presupuesto: Finanzas › Rentabilidad por orden 298 ms, Inteligencia ›
  Rentabilidad 237 ms, Inteligencia › Hoy 277 ms y la ronda del tablero con 20 usuarios 3,0 s;
- gitleaks sobre todo el historial: sin hallazgos.

La primera corrida de navegador (sobre d53f047) tuvo 23 fallas: la Mac entró en sueño varias veces esa noche por
«emergencia térmica» y por mantenimiento, aunque estaba conectada. Al repetirlas solas pasaron 11 de las 14 suites. Las otras
tres, y la instalación del clúster desechable, eran pruebas desactualizadas, no defectos del código:
- AUD-123: los mensajes ya no llevan el código técnico (`erp-cierre`, `erp-surtido` y `erp-nombre-visible`);
- AUD-121: la instalación crea la cuenta «Sistema (planificador)» (`test-aislado/instalar.test.js`).

Se corrigieron en 95886c8 sin rebajar ninguna comprobación.*

Última referencia antes de d53f047, sobre `dev` c8e43b2: lint; `npm test` 181/181; build; API completa 863/863;
instalación real con `--instalar` (aprobación 1/1, avisos 3/3, usuario del sistema 2/2 y navegación 1/1); navegador en
Chromium y Firefox de las suites del cierre. d53f047 agregó tres pruebas a `cxp-excedente-pagada.test.js`.

### 13.16 Estado final de la auditoría

- **Construido y fusionado en `dev`:** las etapas 0 a 6 de la hoja de ruta, con lo que quedó abierto en cada una (§13.2 a
  §13.15), y las decisiones AUD-01 a AUD-130 que piden código. Las demás confirman lo que hay. Migraciones hasta la 079.
- **Fuera de la auditoría:**
  - AUD-11 y AUD-41, que siguen con la captura de orden (F4 y F3);
  - lo que depende del laboratorio: las preguntas del cuestionario de levantamiento (datos, políticas y los ajustes sin
    valor de fábrica);
  - el pull request de `dev` a `main`, con el OK de David y los cinco jobs del CI en verde;
  - el despliegue, que requiere su autorización explícita (`ERP-PRODUCCION.md` §5).
- **Por revisar David:** AUD-126 a AUD-130 (§13.15.7).

### 13.17 Volumen en CI: pool lleno en la ronda del tablero (2026-10-09)

- **Qué pasó:** la primera ejecución manual del job de volumen en CI (37910148226, sobre 06a87f8) falló: «tablero con 20
  usuarios: estados {"200":91,"503":21}», ronda de 5 741 ms y p50 de 3 635 ms. Los 503 eran «timeout exceeded when trying
  to connect»: la espera de una conexión del pool (10 conexiones, 5 s de espera) pasó de 5 s. **Corrección del
  seguimiento:** no es cierto que «el mismo job pasó el 2026-10-06 (ce4c257)». Esa ejecución (37464864910) no tenía job de
  volumen, porque se agregó en 12bd567, que no es ancestro de ce4c257. Esta es la primera medición en CI.
- **Causa (medida, no un retroceso de la última tanda):** la ronda dura más o menos lo que las peticiones retienen sus
  conexiones, dividido entre 10. El 80 % lo ponían GET /tablero/ordenes y GET /produccion/unidades, por el estado de
  materiales: `inventory_material_line` llamaba a tres funciones escalares por reserva surtida (1 793 y 885 líneas). Además,
  el gancho onRequest autenticaba por el pool: siete tomas de conexión por petición. Se descartó con datos que la causa
  fueran `hay_ordenes`, una conexión anidada (había una sola toma dentro de la transacción), el planificador, el trigger de
  sesiones de la 078 o el tamaño del pool, que no cambió.
- **Corrección (sin cambiar presupuestos, pool.max ni connectionTimeoutMillis):**
  - 14324f3: el refresco de la sesión valida y mueve la inactividad en una sola sentencia (`refrescarSesion`, con la misma
    condición que `authFor`). Cada lectura toma 2 conexiones y no 7. Lo fija `lectura-conexiones.test.js`;
  - a819917: la **080** lleva en línea los componentes de la línea de material. Pasa de 0,043 a 0,020 ms por línea y
    devuelve lo mismo (`linea-material.test.js`, comparada contra la definición de la 054);
  - d15d2db: Producción › Unidades ya no calcula dos veces el inicio de cada visita.
- **Medidas en la Mac (base de volumen de 2 036 órdenes):**
  - ronda instrumentada con 20 usuarios: de 1 160-1 218 ms a 875-971 ms; retención total de 10,7 s a 7,6-9,0 s;
  - con 100 usuarios: de 5 437 ms y 21 respuestas 503 a 4 352 ms, todas 200;
  - `correr.mjs` completo: ronda de 1 296 ms con p50 de 741 ms, todas 200 (en vol11 fueron 3 011 ms y 1 355 ms);
    `tablero/ordenes?dias_historial=60` 79 ms (antes 142) y `produccion/unidades` 97 ms (antes 134). Todas las lecturas
    dentro de su presupuesto.
- **Verificación:** lint; `npm test` 181/181; API completa 869/869, en la segunda corrida. En la primera fallaron H2c y H2d
  de `nucleo-surtido-intenciones` (`next_attempt_at > new Date()`, que compara el reloj de la base con el de Node). Solas
  pasaron 29/29 y en la segunda corrida completa pasaron todas. Volumen completo dentro de presupuesto.
- **Pendiente:** volver a ejecutar el job manual de volumen en CI sobre `dev`.
- **Revisión adversarial (2026-10-09): la corrección no basta para el ejecutor de CI.**
  - **Cómo se acercó la Mac al ejecutor de CI:** PostgreSQL de prueba (`inovatech-erp-dev`) limitado a 1,5 CPU con
    `docker update`, sobre una base de volumen de 2 036 órdenes. Con el código de 06a87f8 y la línea de material de la 054,
    la ronda de `medir.mjs` midió entre 5 558 y 5 680 ms, con entre 32 y 33 respuestas 503 «timeout exceeded when trying to
    connect». Es el mismo fallo de CI (5 741 ms y 21 respuestas 503), así que la emulación es representativa, algo más dura.
  - **Con 14324f3, a819917 y d15d2db:** entre 4 938 y 5 411 ms en 7 rondas; una de ellas dio 4 respuestas 503.
  - **Con 7338408 además** («por reservar» sin el conjunto con hash, que recorría todos los eventos en cada lectura; CPU de
    PostgreSQL de GET /tablero/ordenes de 60 a 54 ms): la ronda de `medir.mjs` midió entre 4 922 y 5 223 ms, todas 200,
    y la ronda repetida en caliente entre 4 289 y 5 052 ms. Queda pegada a los 5 s de espera del pool. Sin límite de CPU,
    la prueba completa (`correr.mjs`, caso rv2_vol) pasa: ronda de 1 749 ms, todas 200.
  - **Dónde está el costo:** por usuario de la ronda, PostgreSQL gasta unos 145 ms de CPU; 54 ms en `tablero/ordenes` y
    unos 72 ms en `produccion/unidades`. El estado de materiales todavía cuesta unos 35 ms y 22 ms: es la búsqueda del
    evento y del JSON de la demanda en cada línea (`inventory_work_demand_event`, 059). La planificación de unidades cuesta
    unos 13,6 ms con la conexión caliente; una sentencia preparada no la baja. Una conexión nueva cuesta unos 130 ms más en
    esas dos consultas, y la ronda abre 8 o 9 conexiones nuevas, porque la fase anterior usa una sola.
  - **Por decidir:** cómo bajar de verdad ese costo, con el resultado del job en CI a la vista. Opciones sin tocar
    presupuestos, `pool.max` ni `connectionTimeoutMillis`:
    - guardar la demanda por trabajo cuando se procesa el evento, y no leer el JSON en cada lectura. Es un cambio de
      diseño en D20;
    - no calcular el estado de materiales de las órdenes y UP ya entregadas. Necesita la confirmación de David, porque las
      correcciones de consumo posteriores a la entrega podrían cambiarlo;
    - mantener calientes las conexiones del pool.
- **Decidido y construido (2026-10-09): AUD-131 y conexiones calientes.** De las tres opciones, se construyeron la segunda
  (AUD-131, `ERP-DECISIONES-PENDIENTES.md` §4.13) y la tercera (ajuste técnico, sin decisión). La primera, guardar la
  demanda por trabajo (D20), no hizo falta. Nada cambia en presupuestos, `pool.max` ni `connectionTimeoutMillis`.
  - **AUD-131** (aceptada por autorización previa de David, 2026-10-08, noche): GET /tablero/ordenes y GET
    /produccion/unidades ya no calculan el estado de materiales de lo entregado o cancelado. Lo dan como
    `materials_status: null` («no aplica»):
    - la orden, si tiene `delivered_at` o `cancelled_at` (`baseSql({materiales: 'abiertas'})`, también con el filtro Por
      decidir); la UP, si está `entregada` o `cancelada`;
    - el detalle de la orden (GET /tablero/ordenes/:id) lo sigue calculando, con las correcciones posteriores. Lo mismo
      Inventarios › Consumo por UP (lista y detalle). Lo abierto no cambia;
    - en la web, la columna Materiales de Órdenes muestra «—», con la explicación en el `title`, en lugar de «Sin
      material». Las tarjetas de Órdenes y la tarjeta de la UP entregada dejan de mostrar el chip de materiales (sin
      estado no pintan nada). En Producción, Calidad y los bloqueos por material ya dejaban fuera las UP entregadas. No hay filtros por estado de materiales en
      Órdenes ni en Producción, así que ningún contador cambia para lo abierto;
    - pruebas: `materiales-listas.test.js` (abierta con estado en la lista igual al del detalle; entregada y cancelada
      con `null` en la lista y, en el detalle, el mismo estado que da `estadoMaterialesSql`).
  - **Conexiones calientes** (`conexiones.js`, `calentarConexiones`): con la opción `calentarConexiones` de `createApp`
    (la usan `server.js` y `medir.mjs`; las pruebas no), el pool se crea con `min` = `max` y `keepAlive`. Al arrancar, antes
    del despachador y del planificador, abre sus 10 conexiones y ejecuta en cada una, en una transacción de solo lectura,
    las listas que registran los módulos con `app.calentarConexion`: Órdenes (60 días) y Producción › Unidades (30 días).
    PostgreSQL 18 guarda por conexión los planes de las funciones SQL. Es de mejor esfuerzo: un fallo se registra
    (`pg-calentar`) y la conexión se descarta. El registro deja `conexiones_calientes` con su duración. `medir.mjs
    --sin-calentar` mide sin calentar. Pruebas: `conexiones-calientes.test.js` (10 conexiones abiertas y conservadas
    después de los 10 s de inactividad, ninguna al cerrar; sin la opción no se calienta; un fallo no deja nada tomado).
  - **Medidas** (base de volumen de 2 036 órdenes, generada por la prueba completa del caso m131_vol, corrida con
    `--conservar` para medir después sobre la misma base; `medir.mjs` directo sobre ella, como en la revisión anterior):
    - prueba de volumen completa sin límite de CPU (`correr.mjs`): todas las lecturas dentro de su presupuesto. Ronda del
      tablero de 1 030 ms, p50 de 431 ms, todas 200 (en rv2_vol fueron 1 749 ms y 852 ms).
      `tablero/ordenes?dias_historial=60` 63 ms (antes 79) y `produccion/unidades` 99 ms;
    - con PostgreSQL limitado a 1,5 CPU, 12 rondas seguidas de la carga de `medir.mjs` sobre esa base (`--filtro carga`):
      mínimo 2 755 ms, mediana 3 096 ms, máximo 3 504 ms. Ninguna respuesta 503;
    - otras 8 rondas, alternadas con 8 sin calentar: con conexiones calientes, mínimo 2 331 ms, mediana 2 603 ms, máximo
      3 866 ms; sin calentar, mínimo 2 613 ms, mediana 2 940 ms, máximo 3 150 ms. Ninguna respuesta 503. Calentar baja la
      mediana un 10 %; el ruido de la Mac pesa casi lo mismo;
    - el código anterior (71e0b3e), sobre la misma base y con el mismo límite: 6 rondas entre 4 999 y 5 495 ms, y 3 de ellas
      con respuestas 503 (3, 6 y 7);
    - meta alcanzada en la emulación: las 20 rondas, por debajo de 4 s y sin respuestas 503. El límite de CPU se restauró
      (10 CPU, el valor que tenía; comprobado con `docker inspect`). La base conservada del caso m131_vol se eliminó al
      terminar.
  - **Verificación:** lint; `npm test` 181/181; build; API completa 875/875 (las 869 de antes y las 6 nuevas), en la
    primera corrida. Navegador, cada suite en su caso con `--web 3021 --api 3121`: erp-browser 13/13, erp-bloques 11/11,
    erp-material 4/4, erp-surtido 14/14, erp-ordenes-estados 3/3 y erp-por-decidir-ordenes 5/5. La primera corrida de
    erp-material falló 1 prueba: la pila Docker se detuvo unos 15 minutos y la corrección (PATCH) tardó 917 s. En esos
    minutos tampoco avanzó la generación de volumen, que corría en paralelo. Repetida, pasó 1/1 sola y 4/4 completa.
- **Revisión de AUD-131 (2026-10-09, verificación adversarial):**
  - diff: lo abierto no cambia (la lista y el detalle calculan lo mismo); el detalle de la orden y Consumo por UP siguen
    calculando; los filtros por `laboratory_id` siguen en todas las consultas y `materials_status` no es dato económico
    (DEC-5). En la web no hay filtros ni contadores por estado de materiales; la tarjeta de Órdenes y la de la UP
    entregada dejan de mostrar el chip (corregido arriba: el informe decía que ya no lo mostraban);
  - `calentarConexiones` contaba como calientes también las conexiones cuyo calentamiento falló: ahora devuelve solo las
    que quedaron calientes, y la prueba exige las `max` (un fallo silencioso ya no pasa);
  - medida repetida (base de volumen propia, caso v131_vol, con `--conservar`; `medir.mjs --filtro carga
    --sin-meta-salud` directo sobre ella, PostgreSQL limitado a 1,5 CPU): con el código revisado (41df8ef), 30 rondas
    entre 3 100 y 4 972 ms, mediana 3 620 ms; **4 por encima de 4 s**, ninguna con 503. La meta no se cumplía con margen;
  - dónde estaba el costo: en la ronda, PostgreSQL gasta unos 5,3 s de CPU (el doble que las mismas lecturas en serie:
    reparto en los núcleos de la Mac) y es el cuello de botella. Por petición en serie, `produccion/unidades` cuesta unos
    63 ms y `tablero/ordenes` unos 28 ms. De los 63 ms, unos 15 ms son planificación en cada petición (40 ms en frío): en
    modo `auto` PostgreSQL elige siempre un plan a la medida;
  - ajuste técnico sin decisión (`produccion.js`, `listaUnidades`): sentencia preparada con nombre y `SET LOCAL
    plan_cache_mode = force_generic_plan` solo para ella, devuelto a su valor enseguida. Cada conexión la planifica una vez
    (al calentarse) y la reutiliza; el plan genérico ejecuta en el mismo tiempo (38 ms) y da las mismas filas. Prueba en
    `conexiones-calientes.test.js` (plan genérico reutilizado, mismas filas que la consulta sin preparar y
    `plan_cache_mode` de vuelta en `auto`). Nada cambia en presupuestos, `pool.max` ni `connectionTimeoutMillis`;
  - medidas con el ajuste: `produccion/unidades` baja a 53 ms de CPU por petición. Seis pares alternados con el código
    anterior: 3 332 a 3 937 ms antes, 2 629 a 3 438 ms después. En total, 30 rondas con el ajuste entre 2 314 y 3 438 ms,
    mediana 2 755 ms, todas 200: **meta cumplida** en la emulación. Sin límite de CPU: la prueba completa (`correr.mjs`,
    caso v131_vol, con el código revisado) pasó con todas las lecturas en presupuesto (ronda de 2 049 ms con las suites de
    navegador corriendo a la vez); `medir.mjs` completo sobre esa base con el ajuste, todo en presupuesto, ronda de 702 ms,
    `tablero/ordenes?dias_historial=60` 44 ms y `produccion/unidades?dias_entregadas=30` 58 ms. Límite de CPU restaurado
    (NanoCpus 10000000000, comprobado con `docker inspect`); base v131_vol eliminada;
  - verificación: lint; `npm test` 181/181; build; API completa 876/876 (en el caso v131_api, antes del ajuste 875/875);
    navegador, cada suite en su caso con `--web 3021 --api 3121`, antes y después del ajuste: erp-browser 13/13,
    erp-bloques 11/11, erp-material 4/4, erp-surtido 14/14, erp-ordenes-estados 3/3 y erp-por-decidir-ordenes 5/5.
  - **Pendiente:** volver a ejecutar el job manual de volumen en CI sobre `dev`.

#### Verificación conjunta final (dev 214bcac, 2026-10-09)

- lint; `npm test`, 181/181; build;
- suite de API con el arnés: 876/876;
- instalación real con `--instalar`: `instalacion-aprobacion` 1/1 e `instalacion-avisos` 3/3;
- clúster desechable: privilegios 37/37, instalación 4/4 y migrador 30/30, este con la 080;
- navegador, en tres carriles: 299 aprobadas y 1 fallida, en `erp-lectura-clinica` (prueba 13). Repetida cuatro veces sola,
  dio 14/14, 4/14, 14/14 y 14/14. En la corrida de 4/14, el inicio de sesión del proveedor de identidad local no se
  completó: la API solo rechazó sesiones (401) y ninguna petición falló por código. Se registra como intermitencia del
  entorno;
- volumen en la Mac: todas las lecturas dentro de su presupuesto, y la ronda del tablero con 20 usuarios bajó a 884 ms (antes
  entre 1,6 y 3,0 s);
- gitleaks sobre todo el historial: sin hallazgos.

#### Demanda vigente guardada por trabajo: la 081 (2026-10-09)

- **Por qué:** el job de volumen en CI siguió fallando sobre 559c23e. La ronda del tablero con 20 usuarios tardó 5 703 ms,
  con `{"200":104,"503":8}`: el pool se llena y la espera pasa de 5 s. Era la primera de las tres opciones de la revisión
  anterior: guardar la demanda por trabajo cuando cambia, en lugar de que cada línea de material busque el evento y lea su
  JSON. Es un cambio técnico: las reglas no cambian y el resultado es el mismo.
- **Qué se hizo** (`081_demanda_vigente_por_trabajo.sql`, contrato `src/privilegios/081_demanda_vigente_por_trabajo.js`):
  - **Tablas:**
    - `inventory_work_demand_current`: una fila por trabajo, con su evento vigente (o ninguno), la versión de la
      resolución seleccionada y si la resolución sustituyó sus líneas;
    - `inventory_work_demand_current_lines`: las líneas en orden, `linea` y `cobertura`, con los mismos textos validados
      que la 059.
    - Claves `(laboratory_id, work_id[, position])`, con llaves foráneas a `works`, `business_events` y la cabecera.
  - **Quién escribe:** disparadores AFTER, en la misma transacción del cambio. Llaman a `inventory_work_demand_refresh`,
    que reutiliza `inventory_work_demand_event` y el cuerpo de la 059:
    - alta de trabajo;
    - alta de evento `orden_enviada`: captura, corrección, material adicional y semilla;
    - cambio de `selected_resolution_version`, que solo hace `authorize_and_resume`;
    - alta de `event_resolutions`.
    - Son los únicos cambios posibles: `business_events` no se borra y su contenido no cambia (`publish_event_only`), y
      la orden de un trabajo tampoco (`protect_work_parent`).
    - Publicar o poner en cuarentena un evento (el despachador) no cambia la demanda: `published` y `quarantined` se siguen
      leyendo del evento.
    - Con disparadores, ningún camino se salta la escritura: código, semilla y funciones de la base. Antes de leer los
      eventos, el recálculo bloquea la fila del trabajo, así que dos transacciones sobre el mismo trabajo se ordenan.
  - **Guardas:**
    - el runtime solo tiene `SELECT`. Los disparadores escriben como dueño (`SECURITY DEFINER`);
    - `guard_inventory_work_demand_current` rechaza cualquier otra escritura, también la del dueño y `TRUNCATE`. Solo deja
      pasar la marca local de transacción que pone y quita el recálculo. El contrato la declara en `guardedBy`;
    - las filas se reemplazan cuando cambia la demanda, así que no es `immutable_record`.
  - **Lecturas:**
    - `inventory_work_demand` lee la tabla, con el mismo resultado y en el orden de las líneas;
    - `inventory_estimated_quantity` y el estimado de `inventory_material_line` suman las líneas del artículo;
    - `inventory_work_demand_event` no cambia.
    - Relleno inicial en la misma migración: en la base de volumen de 10 070 trabajos, 1,3 s con PostgreSQL limitado a
      1 CPU.
  - **Pruebas** (`test-erp/vigente-demanda-por-trabajo.test.js`, al final de la suite):
    - **Equivalencia** con la definición de la 059 copiada en la prueba, sin pasar por las funciones, para todos los
      trabajos de la base: filas, evento, versión y si se reemplazó. La prueba exige que la base tenga trabajos corregidos,
      material adicional, resoluciones autorizadas y cobertura;
    - **Estimado:** la línea de material e `inventory_estimated_quantity` dan la suma de la 059, por artículo;
    - **Transacción:** el runtime inserta un evento nuevo sobre una orden recién capturada por la API. Dentro de la
      transacción, la tabla ya tiene la demanda nueva, igual a la 059; otra conexión ve la anterior. Con `ROLLBACK`, o con
      `ROLLBACK TO SAVEPOINT` y `COMMIT`, la tabla queda como estaba;
    - **Privilegios:** el runtime no escribe (42501) ni ejecuta el recálculo; la guarda rechaza al dueño (UPDATE, DELETE,
      TRUNCATE); el recálculo explícito deja lo mismo y quita su marca.
    - **Mutación:** con una cantidad guardada alterada a mano, fallan la prueba de equivalencia y la del estimado.
- **Medidas** (base de volumen propia, caso dm_vol, conservada con `--conservar`):
  - **Prueba de volumen completa, sin límite de CPU** (`correr.mjs`): todas las lecturas dentro de su presupuesto. Ronda
    del tablero de 887 ms, p50 de 502 ms, todas 200. `tablero/ordenes?dias_historial=60` 38 ms (antes 44);
    `produccion/unidades?dias_entregadas=30` 56 ms (antes 58).
  - **Costo de la línea de material en la base** (1 CPU, en caliente):
    - el estimado de las 10 553 reservas pasa de 152 ms a 9 ms, unas 17 veces menos;
    - la línea completa sobre todas las reservas (conciliación, Salud del dato, Diferencias) pasa de 452 ms a 71 ms;
    - sobre las 389 reservas de órdenes abiertas, que desde AUD-131 son las únicas que calculan las listas, pasa de
      8,5 ms a 2,7 ms.
  - **Lecturas en serie, 1 CPU, mediana de 15:** `tablero/ordenes?dias_historial=60` de 35 a 31 ms y
    `produccion/unidades?dias_entregadas=30` de 64 a 57 ms.
  - **Ronda de `medir.mjs --filtro carga --sin-meta-salud`, 1 CPU, sobre la misma base.** Para medir el código de 559c23e,
    la base se devolvió al esquema de la 080: funciones de la 059 y la 080, sin las tablas ni los disparadores, y sin la
    081 en `schema_migrations`. Después se volvió a migrar.

    | Código | Rondas | Mínimo | Mediana | Máximo | Respuestas 503 | Rondas con 503 |
    |---|---|---|---|---|---|---|
    | 081, primer bloque | 15 | 4 357 ms | 5 259 ms | 5 533 ms | 56 (máx. 25 en una ronda) | 7 |
    | 559c23e | 15 | 4 633 ms | 5 448 ms | 5 833 ms | 181 (máx. 30 en una ronda) | 12 |
    | 081, segundo bloque | 15 | 4 685 ms | 5 067 ms | 5 671 ms | 24 (máx. 8 en una ronda) | 4 |

    En los dos bloques de la 081 juntos (30 rondas): mínimo 4 357 ms, mediana 5 144 ms, máximo 5 671 ms y 80 respuestas
    503, en 11 rondas.
  - **Lectura:** la 081 baja las respuestas 503 a un tercio y la mediana unos 200-400 ms, pero **no resuelve la emulación
    con 1 CPU**. Ese límite es más duro que el de 1,5 CPU de las revisiones anteriores, que ya emulaba algo por encima del
    ejecutor de CI. Desde AUD-131, el estado de materiales de las listas solo calcula lo abierto (389 reservas, unos 8 ms
    antes y 3 ms ahora). El grueso del costo de la ronda ya no está en la demanda: el ahorro grande de la 081 está en las
    lecturas que recorren toda la historia (conciliación, Salud del dato, Diferencias).
  - **Equivalencia en volumen:** la comparación con la 059 no encontró ninguna diferencia en los 10 070 trabajos de la base
    de volumen, ni en el estimado por artículo. Aquí, la tabla venía del relleno de la migración. Las aserciones de
    cobertura de la prueba no aplican a esta base: el generador no corrige órdenes ni resuelve cuarentenas.
  - El límite de CPU se restauró a su valor original (NanoCpus 10000000000, CpuQuota -1, CpuPeriod 0; comprobado con
    `docker inspect`). La base conservada dm_vol se eliminó al terminar.
- **Verificación:**
  - lint; `npm test` 181/181; build;
  - API completa (caso dm_api): 880/880, las 876 de antes y las 4 nuevas. La primera corrida falló 1, la prueba del
    estimado de esta misma tanda: su consulta no protegía un evento con `demand` fuera de contrato. En la segunda, la
    consulta pasó de los 10 s de `statement_timeout`; se reescribió por trabajo y la tercera corrida pasó completa;
  - instalación real con `--instalar`: `instalacion-aprobacion` 1/1 e `instalacion-avisos` 3/3;
  - clúster desechable (`npm run test:db-isolation`): privilegios 37/37, instalación 4/4 y migrador 30/30, este con la 081;
  - **no ejecutadas en esta tanda:** las suites de navegador, porque no hay cambios de web ni de JS de la API.
- **Pendiente:**
  - volver a ejecutar el job manual de volumen en CI sobre `dev` con la 081;
  - si sigue fallando, buscar el resto del costo de la ronda fuera de la demanda: planificación de `produccion/unidades`,
    las conexiones nuevas y las lecturas de Producción e Inteligencia de la ronda.

#### Revisión de la demanda por trabajo (081): verificación independiente (2026-10-09)

- **Equivalencia exacta** (estado de materiales de TODAS las órdenes y UP, como lo calculan `tablero-ordenes.js` y
  `produccion.js` sin el corte de AUD-131; línea de material y estimado de todos los pares trabajo-artículo con reserva,
  diferencia o consumo; `inventory_work_demand` de todos los trabajos). Se comparó con las lecturas de la 059 y la 080
  puestas en una transacción que siempre termina en `ROLLBACK`:
  - **actualización con datos:** base de volumen de 2 036 órdenes generada y repartida con el código de 559c23e (hasta la
    080), foto con ese código, migración a la 081 (relleno en menos de 1 s, 10 086 trabajos) y foto con HEAD: 0 diferencias
    en 2 036 órdenes, 9 734 UP, 10 672 líneas y 10 086 demandas;
  - **eventos posteriores:** sobre esa base, 40 órdenes más con el generador y diez suites de la API de demanda
    (corrección, captura, cuarentena, resoluciones, material adicional, diferencias, custodia, cancelación D27, línea de
    material, listas): 53 órdenes corregidas, 16 eventos de material adicional, 19 trabajos con resolución que sustituye,
    35 diferencias y cobertura. 0 diferencias en 2 197 órdenes, 9 942 UP, 10 959 líneas y 10 399 demandas. Las 22 pruebas
    que fallan en esa base de volumen fallan igual con 559c23e sobre la copia de la 080 (existencias consumidas por el
    volumen), no por la 081;
  - **suite API completa:** al terminar sus 880 pruebas en la misma base, 0 diferencias (569 órdenes, 220 UP, 510 líneas,
    875 trabajos, 69 órdenes corregidas, 237 con resolución que sustituye, 87 canceladas).
- **Concurrencia** (dos conexiones del runtime insertando eventos `orden_enviada`): con dos eventos del mismo trabajo a la
  vez, la segunda espera el candado de la fila y gana el de mayor secuencia; si la primera hace `ROLLBACK` queda la
  segunda; un interbloqueo cruzado entre dos órdenes da 40P01 a una, que se reintenta, y la tabla queda bien; en
  REPEATABLE READ con una instantánea anterior a un evento confirmado, el recálculo da 40001 en vez de escribir una
  demanda vieja. Después de cada caso, la tabla es igual a la reconstrucción desde los eventos. El despachador no escribe
  la demanda (solo `published`, intentos y cuarentena, que se leen del evento). Ningún comando escribe eventos
  `orden_enviada` de dos órdenes en la misma transacción, así que el interbloqueo cruzado es solo de la prueba.
- **Respaldo y restauración:** `pg_dump -Fc` y `pg_restore --single-transaction` en una base nueva restauran las dos
  tablas: los disparadores y la guarda se crean después de los datos.
- **Verificación:** lint; `npm test` 181/181; build; API 880/880 (mismo orden de archivos que `erp:test`, en tres tramos
  sobre una base conservada); `test:db-isolation` 37/37, 4/4 y 30/30; `instalacion-aprobacion` 1/1 e
  `instalacion-avisos` 3/3 con `--instalar`; `auditar-inventario` consistente sobre la semilla; navegador (web 3021, API
  3121, Chromium): erp-browser 13/13, erp-bloques 11/11, erp-material 4/4, erp-surtido 14/14, erp-custodia 1/1,
  erp-diferencias 1/1, erp-correcciones-d15 1/1, erp-ordenes-estados 3/3 y erp-por-decidir-ordenes 5/5.
- **Medidas** (copias limpias de la base de volumen recién repartida: una en la 080 con el código de 559c23e y otra
  migrada a la 081 con HEAD):
  - **sin límite de CPU, volumen completo** (`correr.mjs --solo-medir`): todo dentro de presupuesto con las dos.
    `inventario/diferencias` 748 → 497 ms, `inteligencia/salud` 610 → 503 ms, `inteligencia/inventario` 103 → 73 ms;
    `tablero/ordenes?dias_historial=60` 42 → 44 ms y `produccion/unidades?dias_entregadas=30` 58 → 61 ms (ruido);
  - **PostgreSQL limitado a 1 CPU, 15 rondas** (`medir.mjs --filtro carga --sin-meta-salud`):

    | Código | Mínimo | Mediana | Máximo | Respuestas 503 | Rondas con 503 | Rondas bajo 4 s |
    |---|---|---|---|---|---|---|
    | 559c23e | 3 476 ms | 5 407 ms | 5 664 ms | 116 (máx. 22 en una ronda) | 10 | 1 |
    | 081 | 3 940 ms | 4 862 ms | 5 200 ms | 0 | 0 | 1 |

  - **La meta de la ronda a 1 CPU (menos de 4 s en todas) no se alcanza.** Diagnóstico con la CPU del contenedor (cgroup)
    durante la ronda: las 112 peticiones gastan 1,8 s de CPU de PostgreSQL en serie y 4,0-5,2 s a la vez, con 1 CPU y
    también sin límite (3,5-4,3 s). La ronda queda limitada por esa CPU. El mayor consumo es `produccion/unidades`: 20
    peticiones gastan 0,9 s en serie y 3,1-4,0 s a la vez. El efecto se repite sin Node: la misma consulta (`listaUnidades`)
    en 10 conexiones gasta de 2,5 a 3,7 veces la CPU que en serie. Unos 60 000 accesos a búfer por ejecución, repartidos
    en las subconsultas por UP (750 filas: medición de flujo sobre `production_unit_events`, último evento, inspección,
    conteos). El estado de materiales ya pesa poco: unos 4 ms de los 35-45 ms de la consulta (315 UP abiertas).
- **Pendiente:** bajar la CPU de la lista de unidades (las subconsultas por UP sobre `production_unit_events`) y de
  `tablero/ordenes`. Esto ya no es la demanda. Después, volver a correr el job manual de volumen en CI sobre `dev`.

#### Conexiones del pool (AUD-132, 2026-10-09)

Con la 081, el job de volumen de GitHub sobre b25f397 todavía dio 5 respuestas 503 (ronda de 5 665 ms). En la rama temporal
`exp/pool20`, con 20 conexiones, pasó completo: 112/112 sin error, ronda de 5 616 ms y todas las lecturas dentro de su
presupuesto. David decidió 20 conexiones por defecto (AUD-132); la espera máxima por conexión sigue en 5 s.

#### Imágenes de contenedor sin Docker Hub (2026-10-09)

La corrida manual 37990055734 del CI falló en gitleaks, la API, el migrador y navegador por el límite de descargas
anónimas de Docker Hub («toomanyrequests»), no por el código; el reintento chocó con el mismo límite. Con el OK de David,
las tres imágenes que venían de Docker Hub se descargan ahora de espejos públicos sin cuenta, fijadas por su huella, que
es idéntica a la de Docker Hub (comprobada con `docker buildx imagetools inspect`):
- PostgreSQL 18.6 y Node 22.23.3: `mirror.gcr.io/library/…@sha256:…` (`dev/compose.erp.yml` y `dev/compose.erp-aislado.yml`);
- gitleaks v8.30.1: `ghcr.io/gitleaks/gitleaks:v8.30.1@sha256:…` (`.github/workflows/ci.yml`).

Keycloak ya venía de `quay.io`. Con las imágenes del espejo, `npm run test:db-isolation` pasa 37/37, 4/4 y 30/30.

#### Intermitencia de `erp-lectura-clinica` al iniciar sesión: era la prueba (2026-10-09)

La «intermitencia del entorno» de la verificación conjunta (y la corrida manual de navegador 37996409979, donde la suite
falló completa) no venía de la API ni del proveedor de identidad: la sesión sí quedaba abierta. Los 401 del registro eran
las lecturas de `/api/v1/session` previas al inicio de sesión; en la corrida fallida de la Mac (r12_lect2) la segunda
cuenta, dentista-b, ya tenía `/api/v1/session` 200 y `/api/v1/order-contexts` 200, y después no hubo nada en 30 s.
- **Causa:** el `login()` de la suite esperaba el aviso del tablero (`[data-testid="aviso-entorno"]`) también para los
  dentistas. Desde la etapa 6 (H-47, 6574257) el dentista sin módulos del laboratorio sale del tablero a su captura
  (`/ordenes`), que no tiene ese aviso. El aviso solo vivía mientras llegaban sus contextos: una sonda con
  MutationObserver lo midió entre 13 y 34 ms antes de la redirección. La prueba pasaba solo si Playwright lo veía en esa
  ventana. Con 14324f3 (el refresco de la sesión en una sola sentencia) y las conexiones calientes, la primera
  `order-contexts` del dentista bajó de 30–117 ms a 5–15 ms. La ventana se achicó, y por eso la falla empezó a salir
  más seguido, sin que hubiera un defecto en la API.
- **Reproducción:** la prueba 1 original, con PostgreSQL limitado a 1,5 CPU, falló 2 de 6 veces con la misma traza.
- **Corrección (solo en la prueba):** el dentista (dentista-a y dentista-b) debe llegar a `/ordenes` y ver el selector
  «Cliente y contexto autorizado», que solo aparece con la sesión leída. Las demás cuentas siguen esperando el aviso del
  tablero. Ninguna aserción se quitó; ahora se exige además el destino H-47. Las otras suites que inician sesión como
  dentista no esperaban el aviso (`erp-navegacion-etapa6` ya esperaba `/ordenes`).
- **Verificación:** lint; `npm test` 181/181; suite de API con el arnés 880/880; `erp-lectura-clinica` 10 veces seguidas,
  14/14 en cada una (5 solas y 5 con PostgreSQL a 1,5 CPU y `erp-browser` en paralelo, este 13/13 en cada una);
  `erp-cabeceras` 2/2 (con build), `erp-navegacion-etapa6` 17/17, `erp-nombre-visible` 1/1, `erp-browser` 13/13 e
  `erp-invitacion` con `--instalar` 2/2.
- **Observación sin decidir:** `/ordenes` no muestra el aviso «Entorno de desarrollo · datos de ejemplo» del tablero. Hoy el
  dentista, en desarrollo, no ve ese aviso en su captura.

### Captura de orden · corte operativo 2026-10-12

La implementación de Captura está en el worktree `feat/captura-f1-validacion`, sin integrar todavía en `dev` ni `main`. El estado comprobable y los registros de cada corrida están en `../../docs/tareas/CAPTURA-ACTIVA.md`; la conciliación de 244 criterios está en `../../docs/specs/CONCILIACION-CAPTURA-ORDEN.md` y sigue siendo inventario, no certificado de cierre.

**Actualización vigente a70:** migraciones hasta 160; subgrupos configurables de Ortodoncia (CA-087), Servicios clasificados con origen de trabajo (CA-089), matriz contextual focal (CA-016), devolución granular de dos trabajos (CA-169), aviso dirigido de aceptación (CA-170) y detalle de faltantes (CA-171) tienen pruebas focales. La regresión posterior a esos cambios pasó API **1442/1442**, unitarias **463/463**, build/lint, aislamiento de BD **37/37 + 4/4 + 30/30** e instalación sin semillas **1/1**, sin fallidas/omitidas/canceladas. Este corte sustituye los conteos históricos de a66/a67 que siguen abajo. Persisten las siete fuentes clínicas CA-000, R-143 físico, contratos de Inventarios DEC-CAP-88 y material en UP, cancelación individual con UP R-195, exocad real, CA-027/161 y la aceptación parcial de §11. R-195 tiene regla aprobada y necesita implementación; no espera una decisión comercial nueva. Detalle y límites: `../../docs/tareas/CAPTURA-ACTIVA.md`.

- CA-002 filtra borradores privados en las lecturas vecinas; CA-145 devuelve 413 con límite/extensión para tamaño absoluto y 409 si un tipo admitido carece de límite; CA-146 presenta foto limpia en miniatura, visor, impresión y descarga. Pruebas focales con arnés desechable: paginación 7/7, archivos 15/15, foto en navegador 1/1. Build y lint aprobados; unitarias 438/438. La suite API integral con esas correcciones está en curso al registrar este corte; no inferir verde global de los focales.
- ORD-02 (R-172/R-175) sigue en stage aislado con migración candidata 155. Una revisión detectó revisión de UP sin incremento y falta de lectura de contenido en estación; corregir y volver a probar antes de integrar. El cambio de material de una UP en curso requiere contrato con Inventarios para reserva, surtido/consumo y cargos. No abrir edición material por suposición.
- R-143: Captura registra pruebas y su respuesta; Producción exige motivo al terminar o entregar con pruebas abiertas. DEC-1/RUT-04 aún no define salida/regreso físico y exclusión del tiempo del dentista de la estación.
- R-195: cancelación completa de orden en producción existe; cancelación de un trabajo individual con UP requiere vigencia, UP, Inventarios, cotización y descancelación coordinadas. R-178 conserva demanda del esquema 2 hasta que Inventarios acuerde el nuevo contrato DEC-CAP-88.
- CA-000: 63 comparaciones clínicas completas y siete pruebas negativas, pendientes de siete fuentes clínicas aprobadas para acreditar 70/70. Exocad exige prueba con instalación real de DentalDB/WorkParams sin usar datos de LABDEN.

Antes de cerrar la fase: convertir cada CA en aceptación comprobable, repetir API completa, aislamiento de BD, instalación sin semillas y navegador pertinente sobre el estado final, y conciliar los 70 casos, 44 sondas y 10 K según `docs/specs/PLAN-CONSTRUCCION-CAPTURA-ORDEN.md` §1.4. Las dependencias anteriores requieren datos o decisiones del laboratorio/Inventarios/Producción; no se sustituyen con valores sintéticos de fábrica.

### Captura de orden · actualización operativa 2026-10-12

ORD-02 ya está integrado en el worktree `feat/captura-f1-validacion`: versiones clínicas y de cabecera con paso efectivo, revisión de UP, lectura y aviso en estación, panel de aprobación del laboratorio y edición clínica del odontograma. API focal 7/7 y navegador Captura→estación 1/1 con cambio de marca clínica; el material en curso conserva el bloqueo `CAMBIO_MATERIAL_PENDIENTE`. Migración 155 registra sus tres tablas en Salud; focal 14/14. La discrepancia V-142/K-06 se corrigió a `MATERIAL_INCLUIDO` para un concepto que incluye material, con API 11/11. Las referencias detalladas y los intentos fallidos reparados están en `../../docs/tareas/CAPTURA-ACTIVA.md`.

Verificaciones integradas: `npm ci`, build y lint aprobados; unitarias **456/456**; aislamiento de BD 37/37 + 4/4 + 30/30; instalación sin semillas 1/1. API completa final con CA-180 aislada **1423/1423**, cero fallidas/omitidas/canceladas. Navegador: núcleo 5/5, fotos/exocad sintético/portal 3/3, ORD-02 1/1, duplicación/restauración 2/2 y motivos Unicode 2/2 tras corregir un oráculo antiguo. Las bases fueron creadas y eliminadas por el arnés.

Para declarar la SPEC terminada todavía faltan: fuentes clínicas aprobadas de siete casos CA-000 y sus estados finales CA-180; comparación integral de la implementación con todos los campos de las 44 sondas, diez K y cada uno de los 244 CA; prueba física R-143 con regla DEC-1/RUT-04; contrato Inventarios DEC-CAP-88/R-178 y política de material en curso R-172/R-175; cancelación granular R-195; prueba exocad con instalación DentalDB/WorkParams real. Los 63 casos con fuente completa llegaron a su estado final por comandos reales y se leyeron en laboratorio/portal; el material de reposición de las prótesis parciales se cotejó por diente. La suite API final pasó 1423/1423 en cuatro bases separadas (`cap_api_final_a66.log`), cero fallidas/omitidas/canceladas. Se añadieron siete pruebas financieras K 7/7 (`cap_k_fin_a1.log`), puras parciales S/K, y subcasos exactos CA-145 DICOM 61 MiB y STL 40/45 MiB 15/15 (`cap_ca145_exact_a2.log`). El calculador independiente supera 70/44/10, pero no acredita por sí solo el comportamiento del ERP. Los huecos de verificación no prueban un defecto funcional; los contratos externos y datos faltantes requieren decisión o evidencia del laboratorio y de los módulos dueños.

**Corte posterior a67:** la auditoría estática individual de los 244 CA está en `../../docs/tareas/CAPTURA-TRAZABILIDAD-CA-001.md` a `003.md`; muchas filas conservan evidencia parcial. CA-206 corrigió NC posterior a entrega y vínculo de NC/retrabajo al trabajo original de una repetición, con migración 156; CA-016/022 cerró una lectura de catálogo sin concesión contextual; K-10 ahora tiene prueba HTTP/BD de 1,250. CA-137 verifica cancelación por evento de una prueba enviada y CA-161 verifica rollback tardío, pero CA-161 sigue sin contrato para la lista de archivos del comando. CA-027 conserva compatibilidad de `capture_duty` implícito de contextos antiguos, pendiente de conciliar con DEC-CAP-66. Regresión final: build/lint salida 0, unitarias 456/456, API **1427/1427**, aislamiento de BD 37/37 + 4/4 + 30/30 e instalación sin semillas 1/1, cero fallidas/omitidas/canceladas en esas corridas. Registros en `inovatech-captura-evidencia`; detalles y límites en `../../docs/tareas/CAPTURA-ACTIVA.md`.

### Logística · solo ruta propia (Paso 7, migración 201) · decidido por David el 2026-10-22

David decidió el 2026-10-22 «solo ruta propia»: este laboratorio no usa paquetería externa, tiene sus propios mensajeros. Se quitaron los comandos de método, salida a paquetería y entrega externa, el ajuste `logistica.paqueterias` y la UI de envío externo. Se conserva el manifiesto del día por clínica (JSON y CSV, salida `loaded_at`) y el botón «Manifiesto del día» en Despacho. Las columnas y la guarda de la migración 201 quedan en la base sin uso (`delivery_method` siempre `ruta`); los comandos de 201 siguen registrados en `commands` sin manejador. Cierra HR-2 y HR-3 de `../../docs/DECISIONES-HOJA-RUTA-20261021.md`.

### Logística · material que deja el dentista (HR-1, migración 202) · decidido por David el 2026-10-22

David decidió: «Recepción debe dar clic en check "lo que deja" y Logística debe habilitar que se regresa; si no, no lo deja capturar su envío». Por cada pieza de `order_sent_items` de la revisión vigente de la orden, Logística registra «se regresa» o «va en el trabajo» (`logistics_sent_item_outcomes`, `POST /logistica/envios/:id/material-regreso`). Sin ese registro, cargar y entregar el envío responden 409 `MATERIAL_REGRESO_PENDIENTE`. Es solo constancia: sin custodia, inventario, valor ni consumo (la decisión del 2026-10-04 sigue vigente). El registro original es inmutable. **Corrección (HR-1b, migración 208, David 2026-10-22):** la hace cualquiera con `logistica.operar` (el mismo permiso que registra), solo mientras el envío en que se registró la pieza siga abierto (cargado en la ruta, queda fijo) y con motivo obligatorio de 1 a 500 caracteres. Cada corrección es una fila nueva (`logistics_sent_item_outcome_corrections`, append-only: quién, cuándo, valor anterior, nuevo y motivo; nada se borra ni se sobrescribe) y el resultado vigente es el de la corrección de mayor número. `POST /logistica/envios/:id/material-regreso/correccion`; las lecturas traen `corregido` por pieza y Despacho muestra «Corregir» y «corregido». Una revisión nueva de la cabecera copia las piezas y vuelven a quedar sin registrar.

**Entrega directa con material del dentista (David, 2026-10-22).** Si la orden tiene piezas en `order_sent_items` de su revisión vigente, `POST /tablero/ordenes/:id/entrega` (tablero y Órdenes) responde 409 `MATERIAL_DEL_DENTISTA_REQUIERE_ENVIO`: «Esta orden trae material del dentista: se entrega por Logística (envío) para registrar si se regresa o va en el trabajo.». La regla vive en el manejador del tablero, no en `entregarUnidades`, porque Logística ya valida con `exigirMaterialRegistrado`. Las órdenes sin piezas se entregan igual que antes.

### Puesta en marcha · días de las alertas (HR-4, David, 2026-10-22)

Al poner en marcha, capturar en Configuración › Captura de órdenes «Días en Por aceptar antes de avisar» = 1 y en Inteligencia «Órdenes por vencer» = 2 días. La instalación real no siembra ajustes; las semillas de ejemplo ya traen estos valores.

### Deuda · suite de navegador en Firefox (David, 2026-10-27)

David decidió el 2026-10-27: «lo importante es Chromium; si no queda Firefox, documéntalo como deuda, pero no nos vamos a detener por Firefox». Corrida completa sobre dev 65353c0 + PR #101 (33aa7b2), Mac recién reiniciada, 2 carriles: **Chromium 140/140 archivos (389 pruebas) y configuracion-browser 18/18**. Firefox se detuvo con 97 de 140 archivos ejecutados y 2 fallos estables (también fallaron igual el mismo día con otra corrida):

- `captura-ca227-ayuda` (prueba 1, `consultarSinFiltracion`, línea 26): al consultar el asistente se cuela `GET /api/v1/captura/ordenes/<id>/reporte-clinico`. No lo pide el asistente: es la recarga del reporte clínico de `CapturaOrdenPage.jsx:231` tras guardar el borrador, que en Firefox llega después de `networkidle`. Arreglo probable en la prueba: esperar esa respuesta antes de consultar.
- `erp-browser` prueba 6 «coordinación: iniciar, regresar como retrabajo y adelantar» (línea 223): «Más acciones para UP-1» queda tapado por el encabezado fijo (`sticky`) de la columna y por la tarjeta vecina al desplazarse; Firefox no lo puede pulsar. Arreglo probable: `scroll-margin-top` en las tarjetas del tablero (también evita que el foco por teclado quede bajo el encabezado).

No ejecutados en Firefox (43): `erp-cuarentena-resolucion`, `erp-cuarentena`, `erp-custodia`, `erp-diferencias`, `erp-equipos-costos`, `erp-etapa6-plandatos`, `erp-excedente-conteos-aud109-111`, `erp-finanzas`, `erp-formularios-etapa6`, `erp-ingreso-cartera`, `erp-ingreso-neto`, `erp-ingreso-posterior`, `erp-instalacion-datos-laboratorio`, `erp-inventario-consultas`, `erp-inventarios-navegacion`, `erp-invitacion`, `erp-lectura-clinica`, `erp-material-por-faltar`, `erp-material`, `erp-navegacion-etapa6`, `erp-nombre-visible`, `erp-nomina-correcciones`, `erp-nomina-cuatro-ojos`, `erp-recepcion`, `erp-recetas`, `erp-reservas`, `erp-respuesta-perdida`, `erp-rutas-alternas`, `erp-seguimiento-etapa5`, `erp-surtido`, `erp-tablero-barras`, `erp-tiempos`, `erp-uxresto-etapa6`, `erp-vencidos-dentistas`, `estacion`, `etiqueta-unidad`, `instalacion-aprobacion`, `instalacion-avisos`, `instalacion-navegacion`, `instalacion-usuario-sistema`, `instalacion`, `ordenes-lista-portal`, `ordenes-resumen-material`. Evidencia: `lab-inovatech-archivo/_analisis/verif-nav-20261027c/`.

### Portal por partes · límites conocidos de la recarga segura (David, 2026-11-21)

David decidió el 2026-11-21 no cambiar el código del detector («hay algo que perder», `apps/web/src/lib/recargaSegura.js`,
`motivoParaNoRecargar()`) y dejar anotados sus límites. La regla decide dos cosas: si el portal se recarga solo cuando
falla la descarga de una parte (`710a6b1`) y si, al cambiar de módulo, la pantalla anterior se sostiene o se desmonta
(`e2d4294`, B03). Detalle y evidencia en `ERP-TANDA1-INFORME.md` §2, tarea 4.

1. **Un buscador tecleado sostiene la pantalla hasta salir del módulo.** El texto escrito cuenta cualquier evento `input`
   o `change` hecho por el usuario en la página, incluidos buscadores, `<select>`, casillas y fechas nativas. Solo se
   olvida al terminar de montarse otro módulo; guardar o cambiar de pestaña no lo apaga. Con una búsqueda en Órdenes, al
   cambiar de módulo la pantalla se sostiene y vuelve a salir `POST /tablero/ordenes/consultas`.
2. **Una consulta de lista en vuelo cuenta como escritura en curso.** Las listas consultan con `command`
   (`POST …/consultas`), así que salir de una lista mientras consulta sostiene la pantalla aunque no se haya escrito nada.
3. **Los controles de Radix (Select, Checkbox, Switch) no activan el detector:** disparan sus eventos por código, no
   del usuario. Un formulario completado solo con ellos cuenta como «nada que perder»: al cambiar de módulo se desmonta y,
   si falla una descarga, el portal se recarga solo. Casi todos esos formularios son ventanas modales (Inventarios,
   Equipos, Finanzas, Logística, Dentistas; lista en la respuesta a David del 2026-11-21).
4. **Logística › Almacén de salida › Ubicar** (`components/logistica/AlmacenSalida.jsx`, alrededor de la línea 91) es el
   único formulario de ese tipo que no es modal: bulto y celda se eligen con Select de Radix en la propia pantalla, y
   se puede cambiar de módulo con la elección hecha sin que nada lo detecte.
5. **No hay detección de versión nueva tras un despliegue.** El portal no consulta su versión, no tiene service worker
   ni temporizador. Una pestaña abierta sigue con el código anterior hasta que falla la descarga de una parte (archivo que
   ya no existe tras el despliegue, error de red o sin conexión) o hasta que el usuario recarga. Esa falla es el único
   disparador de la recarga automática: una vez si no hay nada que perder, con aviso si se repite en 2 minutos o si hay
   algo que perder. Un 401 no recarga: avisa que la sesión venció.

### Web · regla única de cambios sin guardar (David, 2026-11-22)

Toda pantalla con marca propia (`useCambiosSinGuardar`, `apps/web/src/lib/recargaSegura.js`) cumple lo mismo:
(a) cambiar de módulo pregunta con un solo diálogo genérico, «Cambios sin guardar» (`components/layout/ConfirmarSalida.jsx`,
guarda en `lib/guardaSalida.js`), que nombra lo que se descartaría; (b) cerrar o recargar la pestaña pregunta
(`beforeunload` global, solo con marcas propias, nunca por texto tecleado en buscadores o filtros); (c) si falta una
parte del portal, no se recarga sola. Hoy la tienen Configuración (secciones versionadas, Tiempos, Checklist, Precios),
Mi cuenta (perfil y preferencias) y el editor de rutas de Producción. Cambiar de categoría en Configuración y cerrar el
editor de rutas sin salir de Producción (← Rutas, subpestañas de Rutas, pestañas de Producción) preguntan con el mismo
diálogo. Una pantalla que se desmonta sin guardar ni descartar borra su marca sola. Prueba:
`tests/cambios-sin-guardar-regla.e2e.mjs`.

1. **Captura es la única excepción** (`FUERA_DE_LA_REGLA` en `recargaSegura.js`): conserva su propio flujo de salida y
   sus avisos al cerrar la pestaña; su marca solo impide la recarga automática. Ninguna otra pantalla se agrega a esa
   excepción.
2. **Atrás y Adelante del navegador no pasan por la guarda.** Cambian la dirección sin preguntar; la pantalla con marca
   se desmonta (y su borrador se pierde) o, si la parte del módulo destino falta, se sostiene bajo el aviso sin recargar.
   En ese aviso, «Seguir aquí» hace Atrás: si se llegó con Atrás, retrocede una entrada más en vez de volver a la pantalla.
3. **Sin cubrir: navegación dentro de Producción desde fuera del editor.** Con el editor de rutas abierto, un indicador
   o acceso rápido del tablero general que lleve a otra pestaña de Producción cambia la dirección antes de cualquier
   guarda y `ProduccionPage` cambia de pestaña en su efecto de acceso rápido. Cubrirlo requiere lógica nueva (una guarda
   en `irA` del tablero para el mismo módulo, o en ese efecto), no solo una llamada; queda para decisión de David.

### Web · sin barrera de errores y modales que se cierran sin preguntar (David, 2026-11-21)

Anotado sin cambiar código; evidencia de una prueba en navegador con `admin-lab` y datos de ejemplo (copia temporal,
borrada), en el arnés aislado.

1. **La web no tiene barrera de errores.** Cualquier fallo al dibujar una pantalla tumba el portal completo: se ve la
   pantalla genérica de React Router «Unexpected Application Error», en inglés, y hay que recargar. Caso encontrado:
   Dentistas › «Permisos del portal de la clínica» (`PortalConfigDialog`, `components/dentistas/Dialogos.jsx`) al
   cerrarse con clic fuera, Esc o Cancelar, desde la ficha de la clínica y desde «Vista previa del portal»; se corrige
   en la rama `fix/permisos-portal-cerrar`. **Resuelto el 2026-11-22** (rama `feat/barrera-errores-modulo`): cada módulo del
   tablero tiene su barrera (`components/layout/BarreraErrores.jsx`, en `DashboardPage`) y las páginas fuera del tablero
   (Captura, estación, bandeja, recepción, cuarentena) una a pantalla completa (`App.jsx`). Un fallo al dibujar muestra
   «No se pudo mostrar …» en español con «Reintentar»; en el tablero la barra de módulos sigue funcionando. No atrapa
   fallos de un clic ni de una consulta (cada pantalla los avisa) ni la descarga fallida de una parte (`lazySegura`).
   Prueba: `tests/barrera-errores.e2e.mjs`.
2. **Los modales se cierran con un clic fuera sin preguntar y se pierde lo elegido.** Los `Dialog`/`Sheet` de Radix
   (y sus envolturas) no interceptan el clic fuera. Con un modal abierto y datos elegidos, el primer clic en la barra de
   módulos cierra el modal sin aviso y no cambia de módulo; el segundo clic cambia de módulo. Probados:
   - Un clic cierra, el segundo cambia de módulo: Inventarios › Conteos › Iniciar conteo cíclico; Unidades › Abrir
     unidad física; Por caducar › Dar de baja; Proveedores › Editar; Equipos › Vida útil › Planificar reposición;
     Finanzas › Cobranza › Caso; Logística › Consolidador › Crear envío; Despacho › Nueva ruta; Recepción › Editar
     recolección; Recepción › Vincular orden.
   - Modal dentro de otro modal (tres clics: cierra el interior, luego el exterior, luego cambia de módulo):
     Inventarios › Existencias › Asignar ubicación (dentro del lote); Inventarios › Catálogo › Editar artículo (dentro
     del artículo); Dentistas › Editar contacto (dentro de la ficha).
   - Se cierra y tumba el portal: Dentistas › Permisos del portal (punto 1).
   - No ejecutados: Material entregado › Dar de baja (no apto), Nómina › Marcar como pagado y Caja › Conciliar (los datos
     de ejemplo no traen el caso que habilita el botón); Reorden › Punto de reorden (no se encontró el botón que lo abre).

### Captura · CA-065 con CASO-033 omitido en `test:api` (David, 2026-11-21)

`apps/api/test-erp/captura-s25-cotizacion-tipos.test.js:76` omite el caso «CA-065 CASO-033 (Convenio, 350 − 250 = 100)»
porque depende del segmento Convenio y del descuento de línea, y la SPEC ya retiró los dos: los segmentos por C1 y el
descuento por línea por C5 (R-104), decisiones de David del 2026-11-09. Es una de las 5 omisiones de `test:api`. Queda
por decidir si CASO-033 se rehace sin segmento ni descuento de línea o se retira de CA-065 y de los 70 casos del oráculo;
mientras, la omisión se conserva.

### Oráculo de dinero · pronto pago y grupos de pago (David, 2026-11-21)

David eligió la opción 1 de `ERP-TANDA1-INFORME.md` §5 (a): el oráculo (`tests/oraculo/`) queda como está desde `2152714`,
con los esperados a precio de lista y los segmentos como dato informativo, y hoy **no cubre el pronto pago**. El pronto
pago (R-251) y los grupos de pago «Volumen» y «Pago semanal» se modelan en `tests/oraculo/calc-spec.mjs`, con casos que
los cumplan, al construir R-253 (C11, 2026-11-19). **Es condición para dar R-253 por terminada.**

### Configuración · el botón Atrás del navegador no pregunta por los borradores (David, 2026-11-21)

Desde `fix/configuracion-barra-guarda`, con borradores sin guardar en Configuración preguntan antes de salir sus propios
botones, la barra de módulos (también a ancho de teléfono) y el panel lateral, que dentro de Configuración solo lleva a
sus categorías (`lib/guardaSalida.js`, `tests/configuracion-barra-guarda.e2e.mjs`). **Falta el botón Atrás del
navegador** (y Adelante): cambia la dirección y desmonta Configuración sin preguntar; los borradores se pierden sin aviso.
Cubrirlo exige interceptar la navegación del historial (bloqueador del enrutador), un cambio aparte del cascarón.

### Pruebas de navegador · las suites que entran con el mismo usuario no pueden correr en paralelo (David, 2026-11-21)

El Keycloak de pruebas tiene el bloqueo por intentos (`dev/erp/preparar.mjs`: `bruteForceProtected`, `quickLoginCheckMilliSeconds`
1000, `minimumQuickLoginWaitSeconds` 60). Cuando varias suites inician sesión a la vez con el mismo usuario, Keycloak lo
deshabilita temporalmente (`LOGIN_ERROR` con `user_temporarily_disabled`) y las suites siguientes se quedan en
`login-actions/authenticate` hasta vencer `waitForURL`. Se vio el 2026-11-21 con `erp-cambio-modulo`,
`configuracion-barra-guarda`, `configuracion-barra-detector` y `ordenes-lista-portal` en un mismo `node --test`: 56 fallas
en 20 corridas, todas de inicio de sesión de `admin-lab` y ninguna de las aserciones. **Regla:** las suites que entran con el
mismo usuario corren en serie (`--test-concurrency=1` o en carriles distintos con usuarios distintos); en paralelo solo
suites con usuarios distintos. No se relaja el bloqueo de Keycloak para obtener verde: es la referencia para producción.

### Pruebas de navegador · `erp-cartera-decision` esconde su tiempo agotado (David, 2026-11-22)

En `tests/erp-cartera-decision.e2e.mjs` (caso «Aging: cobranza decide…», hacia la línea 186), la espera del saldo vigente en el
diálogo de cobranza (`fin-decision-saldo`, 20 s) termina en `.catch(() => {})`: si un día se agota, la prueba sigue y falla en
la aserción siguiente con «el saldo vigente del servidor» (`expected: true, actual: false`), sin decir que esperó ni qué mostraba
el diálogo.

**Causa de la falla intermitente vista el 2026-11-21/22, que no es ese tiempo agotado.** En las tres fallas medidas (2 en la rama
del PR #182, 1 en `dev` d9765c2; 40 corridas alternadas dieron 20/20 en el PR y 19/20 en `dev`), el caso duró unos 1 s, y
`GET /api/v1/finanzas/cuentas/…` salió después de abrirse el diálogo y respondió en 11 ms. En `components/finanzas/Aging.jsx`,
`useApiQuery` nace con el diálogo cerrado (`loading: false`); el primer dibujo del diálogo abierto todavía no está cargando y
muestra el saldo de la lista (`cargo.balance`, el mismo importe), y la espera de la prueba se cumple ahí. Al empezar la petición
el recuadro pasa a «…» y la aserción lee «…». **Decisión de David (2026-11-22):** se corrige la pantalla, solo en ese diálogo
(no mostrar el saldo de la lista como «vigente» antes de pedirlo), en rama propia después del PR #182. En ese mismo cambio la
prueba pierde su `.catch` vacío.
**Corregido en `fix/dialogo-saldo-cobranza` (2026-11-22):** solo en ese diálogo, `fin-decision-saldo` muestra «…» hasta tener la
cuenta leída (y «—» si la lectura falla), nunca el saldo de la línea como vigente; la prueba pierde el `.catch` vacío. Con base
nueva por corrida, `erp-cartera-decision` 20/20 y `erp-finanzas` 10/10.

### Configuración · los indicadores de arriba y los atajos que llaman a `irA` salen sin preguntar (hueco del PR #203, 2026-11-22)

La guarda de salida de Configuración (`lib/guardaSalida.js`) solo se consulta en la barra de módulos, el menú de cuenta y el panel
lateral (`DashboardPage.jsx`, `onModuleChange` y `onOpenCuenta` con `salirConGuarda`). Los indicadores de la barra de arriba
(`ExecutiveBar` → `handleExecutiveNav`, p. ej. «Producción diaria» → Producción) y cualquier atajo que llame a `irA` o a
`setActiveModule` directamente (`handleQuickNav`, `navegarA`, `abrir`, `handleSummaryFilter`…) salen de Configuración sin
preguntar y los borradores se pierden sin aviso. Se comprobó el 2026-11-22 en el navegador: con un borrador en Configuración,
el clic en «Producción diaria» llevó a Producción sin la confirmación. **Arreglo previsto (David, 2026-11-22):** la guarda dentro
de `irA`, en rama propia después del PR #182. El caso b) de `tests/erp-recarga-parte.e2e.mjs` usa hoy ese indicador para salir
de Configuración con el borrador; se revisa con ese arreglo.
**Corregido en `fix/guarda-salida-ira` (2026-11-22):** `irA` consulta la guarda al salir del módulo; lo que solo vale si se sale
(filtro o pestaña del destino) va en un `alIr` que no se aplica si se cancela. Configuración ya no envuelve «← Órdenes» ni los
enlaces de sus secciones (al confirmar se habría preguntado dos veces). Nuevo caso en `configuracion-barra-guarda`: el
indicador y «← Órdenes» preguntan, una sola vez. `erp-recarga-parte` b) pasa a Mi cuenta por la barra; la confirmación al
cerrar la pestaña con un borrador de Configuración queda como caso e). Siguen sin guarda Tiempos, Checklist y Precios (ver
«Cerrar la pestaña con un borrador…»).

### Mi cuenta no se sostiene al cambiar de módulo (2026-11-22)

Con un borrador en Mi cuenta y la parte del módulo de destino sin llegar, el aviso aparece pero el formulario ya se desmontó:
el borrador se pierde y el aviso dice «Escribiste en un campo…» en vez de «Hay cambios sin guardar» (su marca se fue con él).
**Causa confirmada en el código:** `DashboardPage.jsx` elige el contenedor de `#contenido` según el módulo
(`const Region = activeModule === 'cuenta' ? 'div' : 'main'`, porque Mi cuenta dibuja su propio `<main>`). Al salir de Mi cuenta
el tipo de elemento pasa de `div` a `main` y React desmonta todo lo que cuelga de él, `Suspense` incluido, así que la pantalla
anterior no puede sostenerse. Se corrige en la rama de la guarda dentro de `irA` (David, 2026-11-22).
**Corregido en `fix/guarda-salida-ira` (2026-11-22):** `#contenido` es siempre el mismo `<main>` y Mi cuenta ya no dibuja el suyo
(sigue habiendo una sola región principal). Lo comprueba `erp-recarga-parte` b).

### Cerrar la pestaña con un borrador solo pide confirmación en Configuración y en Captura (2026-11-22) · RESUELTO en #209

Pantallas con marca propia (`useCambiosSinGuardar`) cuyo borrador **no** pide confirmación al cerrar o recargar la pestaña
(`beforeunload`):
- Mi cuenta: perfil (`mi-cuenta-perfil`) y preferencias (`mi-cuenta-preferencias`), `components/configuracion/MiCuenta.jsx`.
- Editor de rutas de Producción (`editor-ruta`), `components/produccion/rutas/EditorRuta.jsx`.
- Dentro de Configuración, Tiempos (`tiempos`), Checklist (`checklist`) y Precios (`precios`): tienen marca propia, pero no
  avisan a Configuración de sus borradores (solo las secciones de `Ambitos.jsx` llaman a `borradores.marcar`). Por eso no
  piden confirmación al cerrar la pestaña, y tampoco la guarda de salida del #203 las protege, que solo mira esos borradores.
Sí la piden: Configuración (secciones de `Ambitos.jsx`) y Captura (`CapturaOrdenPage.jsx` y sus paneles). Sin decisión todavía.
**Resuelto en el PR #209 (`fb25ce2`, 2026-11-22):** regla única de cambios sin guardar. Toda pantalla con marca propia
(Configuración, Tiempos, Checklist, Precios, Mi cuenta y el editor de rutas) pide confirmación al cerrar la pestaña y al cambiar
de módulo con el diálogo «Cambios sin guardar»; Captura conserva el suyo. Siguen abiertos Atrás/Adelante del navegador y la
navegación dentro de Producción (anotados por el #209).

### Git · el gancho pre-push escribió en el repositorio real (incidente del 2026-11-22, corregido en el PR #205)
- **Qué pasó.** El primer push con el gancho `.githooks/pre-push` activo (tras la fusión del #182) dejó `core.bare=true` y un usuario «Recuperación de prueba» en `.git/config`, y añadió commits «fixture» a las dos ramas que se subían (`fix/guarda-salida-ira` y `fix/dialogo-saldo-cobranza`), cuyos índices quedaron con el árbol de prueba. El gancho falló y nada llegó a GitHub.
- **Causa.** Git exporta al gancho variables como `GIT_DIR` e `GIT_INDEX_FILE`. El gancho corre `npm test` con ese entorno, y `tests/erp-recuperacion-codigo-cleanup.test.mjs` ejecutaba `git init`, `git config`, `git add` y `git commit` en un directorio temporal heredándolas, así que operaban sobre el repositorio real. Se reprodujo en un clon desechable.
- **Reparación.** Se restauró la configuración y las ramas volvieron a sus commits con un reset mixto, sin tocar archivos. `git fsck` salió sin errores, ningún «fixture» quedó alcanzable desde una referencia y los worktrees de la otra sesión no cambiaron.
- **Arreglo (PR #205, en dev 2ab6e56).**
  - El gancho hace `unset $(git rev-parse --local-env-vars)` antes de verificar.
  - La prueba quita esas variables de su entorno.
  - `tests/git-entorno-aislado.test.mjs` corre la suite con `GIT_DIR` apuntando a un repositorio desechable y comprueba que queda intacto.
  - De los otros 14 archivos que ejecutan git, solo `tests/migraciones-integradas.test.mjs` escribe, y arma su entorno desde cero. Los demás solo leen.
- **Regla (David, 2026-11-22).** Ninguna rama creada después de la fusión del #182 se sube sin integrar antes `dev` con el #205.
  - El gancho que corre es el `.githooks/pre-push` del worktree desde el que se hace push, porque `core.hooksPath=.githooks` es relativo. Antes de subir, ese archivo debe contener `local-env-vars`.
  - Las ramas cuyo árbol no tiene `.githooks/` no corren ningún gancho: no dañan, pero tampoco verifican.

### Despliegue a «production» del 2026-11-22 sin el CI completo con navegador (excepción de David)
- **Excepción.** El 2026-11-22 David autorizó dos pasos con la verificación local completa en lugar del CI completo:
  - pasar `dev` a `main` (PR #215, main `5772528`);
  - desplegar «production».

  La verificación local se hizo sobre `6621908`. Hasta `bd346b8` no cambió el código de la API, la web, las migraciones
  ni `shared`.

  Motivo:
  - los datos de Railway son de prueba;
  - GitHub no arrancó los jobs por la facturación de Actions («recent account payments have failed or your spending limit
    needs to be increased»).
- **Punto de retorno.**
  - Antes: main `7bcbf00`, despliegues `api` 76a1d4b2 y `portal` 5f17feb0 (2026-11-20).
  - Después: `api` 46842cf7 y `portal` 4c162427, una réplica cada uno.
  - «rendimiento» no se tocó.
- **Comprobado en Railway tras desplegar.**
  - La API está en la huella de main y la base en 229.
  - El inicio de sesión funciona.
  - Los nueve módulos abren sin barrera de error.
  - Un PDF de prueba se sube a un cliente y se descarga idéntico.
  - «Duplicar» abre la Captura con la copia de la orden y su contexto. Con un solo contexto, la Captura no muestra el
    selector «Contexto de captura»; es así por diseño desde `a4237e7`.
- **Pendiente (ya hecho, ver abajo): el CI completo con navegador.**
  - La corrida manual 45068733838 sobre `bd346b8` pasó base, API y migrador.
  - El job de navegador se detuvo en la 5.ª suite de 72.
  - Ni sus reintentos ni la corrida 45075514379 arrancaron, por la facturación.
  - Desde el PR #216 el job corre las 72 suites, las reporta y sube trazas y capturas de las que fallen.
  - Falta lanzarlo cuando la facturación lo permita.
- **Hecho (2026-11-22 y 2026-11-23).** El CI completo con navegador corrió en 45107069590 (72 suites; las dos que fallaron se
  corrigieron en #219 y #221) y en 45220444315 sobre `dev` `0119229`, antes del PR #224 a main: navegador, migrador y job barato
  en verde; la API, 1654/1 por la intermitente de `corte-version` (causa y arreglo en «Versiones viejas: 40001 en los cortes
  simultáneos»).

### «Duplicar» en `erp-browser`: la prueba nunca duplicó (2026-11-22) · RESUELTO en #218 y #219
- **Qué falló.** En el CI falló `erp-browser.e2e.mjs` («recepción: «Duplicar» del tablero abre la Captura…»), esperando
  el selector «Contexto de captura». En local se reproducía con el procesador 12× más lento (1 de cada 3 corridas).
- **Causa.**
  - La semilla de esa suite no tiene órdenes de la Captura: sus 37 órdenes de contrato 2 son de demostración, sin
    `capture_schema` (`semillas/040_ordenes_demo.js`).
  - Para esas órdenes, `GET /api/v1/captura/ordenes/:id/duplicacion` responde 403 `NO_AUTORIZADO`. La lectura de la
    orden da 404 y la duplicación lo convierte en 403.
  - La Captura abría entonces vacía, con «No tienes permiso para esta acción».
  - La prueba pasaba porque el selector se ve un instante mientras cargan los contextos. Al terminar desaparece, porque
    recepción tiene un solo contexto.
- **Prueba (#218, aprobada por David el 2026-11-22).**
  - Antes de duplicar, registra una orden por la Captura con la sesión de recepción.
  - Espera el estado final: «Captura nueva precargada», el paciente copiado y ningún error de permiso.
  - Ya no espera el selector.
  - Verificación: 10/10 con el procesador limitado 12× y 10/10 con la suite completa.
- **Portal (#219, decisión de David del 2026-11-22).**
  - «Duplicar» se ofrece solo si `captureSchema === 'captura-v1'` y además hay permiso de capturar para el cliente
    (`OrdenesPage.jsx`, `puedeDuplicar`). Es la misma condición con la que la API acepta duplicar.
  - Se aplica en el menú de la tarjeta y en el detalle.
  - Prueba nueva en `erp-browser`: comprueba una orden de cada tipo.

### «Imprimir / PDF» de Órdenes no responde mientras carga la lista (2026-11-22)
- **Qué pasa.** Si la lista todavía carga, `handleExport('PDF')` (`components/ordenes/OrdenesPage.jsx`) sale sin hacer
  nada: el clic no abre la ventana ni avisa.
- **Cómo se vio.** Lo destapó `erp-cabeceras`, que se corrigió en el PR #214 para que espere la lista.
- **Sin decisión.** Opciones: avisar que la lista aún carga, deshabilitar la opción o imprimir al terminar.

### Versiones viejas: 40001 en los cortes simultáneos (2026-11-23) · RESUELTO
- **Qué falló.** En el CI (corridas de #223 y 45220444315), `corte-version` «20 cortes simultáneos…» terminó con 19 reintentos
  40001; en el arnés pasaba 10/10.
- **Causa (reproducida).** Cada corte de Producción y de Órdenes borraba las versiones de más de seis minutos dentro de su
  transacción REPEATABLE READ. Con versiones viejas en la base (el CI corre la suite completa, que dura más de seis minutos), los
  cortes simultáneos borraban las mismas filas y todos menos uno chocaban (40001) y se repetían completos. Con cinco versiones
  viejas sembradas la prueba falla 3/3 en el arnés; sin ellas pasa. Órdenes tenía el mismo defecto.
- **Arreglo.** La limpieza corre después del COMMIT del corte, fuera de su transacción, una a la vez por tabla en el proceso
  (`limpiarTrasConfirmar` en `dominio/version-tablero.js`); si falla, la repite el siguiente corte. `corte-version` y
  `corte-ordenes-version` siembran versiones viejas y comprueban además que la limpieza las borra; sin el arreglo ambas fallan.
- **`refrescador-tablero` «dos comandos con marca solapados» (9/10).** El ayudante `capturarOrden` escribía `orden_enviada`
  directo en la base tras el alta: esa escritura deja marca de Unidades sin aviso al refrescador y, si el refresco ya había tomado
  su instantánea, el primer lector producía. La prueba usa `emitirEvento:false`, como las dos anteriores (decisión 35); sus
  aserciones no cambian. 12/12 tras el cambio (antes 5/6).

### `ruta-metal-220` b), c) y d) fallan si el primer cliente tiene sucursal (intermitente previa, 2026-11-23) · RESUELTO
- **Qué pasa.** En la suite completa de API (grupo común) fallaron 1 de 2 veces con `409 SUCURSAL_PENDIENTE`; sobre `dev`
  `0119229` el mismo grupo pasó.
- **Causa (reproducida sobre `dev`).** `prepararContextoSondas` (`captura-paridad-clinica-builder.mjs`) usa el primer cliente
  con dentista activo (`ORDER BY customer_id`). `captura-usuarios-portal` CA-028 da de alta una sucursal activa en la primera
  clínica con dentista, también por id. Cuando ambas coinciden (depende de los clientes con id aleatorio que crearon las pruebas
  anteriores), el dentista de la sonda no tiene sucursal y la Captura exige una (respuesta 26). Sembrar una sucursal activa en
  ese cliente reproduce las tres fallas.
- **Arreglo (David, 2026-11-23: «si arregla ruta-metal-220»).** `prepararContextoSondas` vincula a su dentista con una sucursal
  activa si el cliente la tiene y a él le falta, como `capturarOrden` en `helpers.js`. No cambia ninguna aserción.

### `erp-recarga-parte` b) comparaba el botón «Cuenta» y no el campo «Puesto» (CI 2026-11-24) · RESUELTO
- **Qué pasó.** En el CI completo sobre `dev` `4f587cc` (corrida 45451983481) el caso b) falló con `valor: ''` en vez de
  «Borrador sin guardar»; aislado en el Mac pasó 3 de 3.
- **Causa (reproducida con la CPU de Chromium a ×6: 1 de 3).** La prueba tomaba el campo con `document.activeElement`
  después de escribir. Al cerrarse, el menú «Cuenta» devuelve el foco a su botón 30–60 ms después; con el ejecutor lento eso
  ocurría antes de leer el foco y se comparaba el botón (conectado, valor vacío). El campo conservaba lo escrito: no es un
  defecto del portal.
- **Arreglo.** El caso b), y por igual el c), toma el campo del localizador. Con CPU ×6 pasó 8 de 8. No cambia ninguna aserción.

### `refrescador-lecturas` «Salud: el refrescador renueva la foto por temporizador…» falló una vez en el CI (2026-11-24) · RESUELTO
- **Qué pasó.** En la corrida 45451983481 (`dev` `4f587cc`) falló «el temporizador recalculó la foto tras la captura»; no
  hubo refrescos fallidos y la prueba duró 1,79 s, lo normal en el CI (1,80 s cuando pasa). En las corridas 45489622910 y
  45504533514 pasó. (La falla del 2026-11-23, corrida 45107069590, era de `refrescador-tablero` y la resolvió #225.)
- **Causa (reproducida 3 de 3 adelantando 5 ms el temporizador de frontera en una copia temporal).** Si el temporizador
  llega cuando la foto aún no cuenta como vencida (reloj de la base por detrás del de Node), el refrescador no la rehace y
  reintenta a los 500 ms, como está previsto. La prueba dejaba de esperar en el primer disparo y comprobaba antes del
  reintento. No es un defecto del refrescador. No se reprodujo con la CPU cargada (15 de 15) ni en las pruebas anteriores
  (auditoría 150 ms antes que Salud, fronteras adelantadas 40 ms).
- **Arreglo.** La prueba espera la foto nueva (hasta 5 s) y conserva las mismas aserciones. Con el adelanto de 5 ms pasó
  3 de 3 y sin él 2 de 2.

### `erp-recepcion` R11 salía del bucle de «Cargar más lotes» antes de la última página (CI 2026-11-24) · RESUELTO
- **Qué pasó.** En la corrida 45489622910 (`dev` `c94c495`, parte 2 de 4) la lista de lotes mostrada terminó 18 ids antes
  de la esperada; aislada en el Mac pasó 2 de 2 y no falló con la CPU de Chromium a ×6 ni ×20.
- **Causa (reproducida 2 de 2 retrasando 500 ms en la página el procesamiento de cada página de lotes).** El bucle esperaba
  la respuesta de red y en seguida contaba el botón; mientras la página se procesa el botón dice «Cargando lotes…», así que
  el bucle no lo encontraba y salía. No es un defecto del portal.
- **Arreglo.** Tras la respuesta, el bucle espera a que aparezcan las filas nuevas. Con el mismo retraso pasó 3 de 3 y la
  suite 14 de 14 (tres veces). `todoElHistorial` («Cargar movimientos anteriores», misma suite) tenía el mismo bucle y
  recibió el mismo arreglo; no había fallado.

### `erp-bloques` G «Mostrar entregadas» esperaba la página del tablero cuando ya había llegado (CI 2026-11-24) · RESUELTO
- **Qué pasó.** En la misma corrida (parte 4 de 4) `buscarUP` agotó 30 s en `waitForResponse`; aislada pasó 2 de 2.
- **Causa (reproducida con una pausa de 1 s entre leer el corte y empezar a esperar la página: mismo error).** El portal pide
  la página en cuanto llega el corte; la prueba empezaba a esperarla después de leer el JSON del corte y, con el ejecutor
  lento, la respuesta ya había pasado.
- **Arreglo.** `buscarUP` escucha las páginas desde antes de escribir la búsqueda y toma la del `consulta_id` del corte. Con
  la misma pausa pasó 2 de 2 y la suite 11 de 11. No cambia ninguna aserción.

### `captura-portal-cotizacion` agotó 30 s al «Agregar enlace de escaneo» en GitHub (2026-11-24) · RESUELTO
- **Qué pasó.** Es la primera vez que la suite corre en GitHub, con la entrada manual `suites` del CI. En la corrida 45540608990,
  `action` → `scan` (línea 72) esperó 30 s el POST `/captura/ordenes/:id/escaneos` y no llegó. Pasó aislada en el Mac 1 de 1
  y en GitHub 1 de 1 (corrida 45542134350).
- **Causa (traza del CI y reproducción).** Era un defecto del portal, no de la prueba. Al guardar una orden nueva, el comando
  pone `?orden=<id>` en la URL y lee la orden él mismo. El router aplica la URL como transición, así que el efecto de carga por
  id podía llegar después: vaciaba `saved`, desmontaba el panel de archivos y perdía lo escrito y el clic en «Agregar enlace de
  escaneo». La traza muestra el campo con el enlace al hacer clic y, en seguida, el panel vacío y desmontado. Con la CPU de
  Chromium a ×6 falló 2 de 3 en la misma línea.
- **Arreglo.** `CapturaOrdenPage` marca la orden que el propio guardado ya leyó, y el efecto de carga no la vuelve a vaciar ni a
  pedir. Las demás navegaciones no cambian. Con la misma CPU a ×6 pasó 5 de 5. La prueba no cambia.
- **Efecto secundario aceptado.** Si después del alta falla la lectura que hace el propio comando, ya no hay una segunda lectura que
  recupere la orden «por suerte». Queda el aviso con «Recuperar la orden registrada», que ya existía para ese caso.
- **Observación.** Hay que confirmarlo en las próximas corridas del CI: la muestra de la reproducción es chica.

### Arnés de carga · `arrancar.sh` no comprueba que `PG_INTERNO` sea la base de «rendimiento» (David, 2026-11-26) · PENDIENTE
- **Qué falta.** `dev/erp/railway-carga/arrancar.sh` abre el túnel hacia el `PG_INTERNO` que reciba, sin comprobar que sea el
  PostgreSQL del entorno «rendimiento». Si la variable apuntara a otra base, la jornada escribiría ahí.
- **Regla de David (PR #247).** Antes de la próxima jornada, `arrancar.sh` debe comprobar que `PG_INTERNO` es la base de
  «rendimiento»: por ejemplo, abortar si `RAILWAY_ENVIRONMENT_NAME` no es `rendimiento` o si `PG_INTERNO` no está en una lista
  permitida. No se construye todavía.

### Inventario · el aviso de orden aprobada sin avance cuenta días hábiles (D-1, David, 2026-11-26) · HECHO (2026-12-03)
- **Hecho (rama `feat/inv12-dias-habiles`).** `diasSinAvance` (`apps/api/src/dominio/reservas.js`) cuenta los días hábiles
  del calendario del laboratorio con `leerCalendarioPlazos`, que no lanza error: sin calendario válido conserva los días
  naturales, como el atraso de las órdenes, y la respuesta lo dice (`dias_habiles`); el calendario lunes a viernes
  viene de fábrica y el laboratorio agrega sus feriados en Configuración (David, 2026-12-03). La lista, el aviso y la ficha de
  Configuración dicen «días hábiles». Pruebas: `tests/reservas-dias-sin-avance.test.mjs` (sin base),
  `test-erp/reservas-dias-habiles.test.js` (base propia en `dev/erp/test-api.mjs`, porque instala versiones del calendario)
  y la D2 (b) de `test-erp/reservas-aprobacion.test.js`, que calcula lo esperado con el calendario que haya. El 1 día hábil del laboratorio se carga con el plan de carga, no de fábrica.
  LOG-07 sigue aparte.
- **Qué faltaba.** El aviso de INV-12 (d), «Después de 1 día habil», contaba días naturales:
  `inventario.reservas.dias_sin_avance` (`apps/api/src/ajustes/inventarios.js:58`) contra la fecha del laboratorio menos la
  del último avance (`apps/api/src/dominio/reservas.js:130`).
- **Regla de David.** Manda la respuesta del laboratorio (AGENTS.md): el aviso cuenta días hábiles, reusando el calendario
  hábil que ya existe en Captura (`leerCalendarioCaptura`, `apps/api/src/dominio/captura-fechas.js`). En el mismo archivo
  está `leerCalendarioPlazos`, que lee ese calendario sin lanzar error y ya se usa para contar atrasos en días hábiles; al
  construir se elige cuál de las dos conviene. El aviso de LOG-07 (48 horas sin sábados ni domingos) usará el mismo
  calendario.
- **Cuándo.** Se construye en su propio PR cuando David lo diga. Fila en `docs/DECISIONES-DISCREPANCIAS-SPEC.md`
  («manda el levantamiento»); respuesta en `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261123.md` §1 y §3 (D-1).

### Producción · rediseño de SPEC-PRODUCCION v1.0 (David, 2026-11-28) · PENDIENTE de verificar en el arnés
- **Qué cambió (partes 1 a 5 de `feat/ui-produccion-v2`):**
  - cuatro vistas y «Más»; se retiraron Restricciones (pasa a Capacidad), Detalle de orden, Eventos de flujo (pasa a
    Historial), Supervisión de rutas, Estaciones y líneas (solo en Configuración › Estaciones y rutas) y Detalle de partida
    (pasa al detalle de la unidad). Esto deja sin efecto las «13 pestañas» de H-45 y §13.14.6;
  - «Restricción» como estación que frena se llama «cuello de botella» en Producción, Configuración, Inteligencia,
    Finanzas, la barra ejecutiva y las recomendaciones. Las claves internas no cambian. Inventarios conserva «Restricción
    vigente» de lotes (D-P10);
  - la barra ejecutiva ya no tiene «Desplegar/Compactar» ni preferencia guardada (D-P14). Esto sustituye lo plegable de
    AUD-101; en el teléfono sigue compacta (AUD-128);
  - se retiraron `validateModel` y `model.validacion` (D-P14), la tendencia del cuello de botella de Inteligencia ›
    Operacional (D-P13) y sus notas con fórmulas (D-P7). Por decisión de David (2026-11-28) D-P7 se extendió a Finanzas ›
    Economía de flujo: sin la nota final ni las fórmulas de sus subtítulos; el cálculo no cambia.
- **Pendiente:**
  - las suites de navegador y de API ajustadas no se han corrido en el arnés: `rutas-browser`, `erp-browser`,
    `erp-pantallas-aud53-55`, `erp-cierre`, `erp-lis30-listas`, `erp-uxresto-etapa6`, `erp-navegacion-etapa6`,
    `erp-cierre-tanda11`, `erp-bloques`, `estimaciones-browser`, `instalacion`, `configuracion-browser` (f1-ambitos,
    f2-estaciones, f2-roles, f2-equipos) y `apps/api/test-erp/rutas.test.js`. Las corre `verificador-navegador` antes
    de fusionar en `dev`;
  - las sondas de volumen P6 `dev/erp/volumen/p6-production-summary-after-write-probe.mjs` y
    `p6-production-station-summary-probe.mjs` siguen llamando a `motor.validateModel` y comparando `model.validacion`.
    No corren en el CI ni en ninguna suite; si se vuelven a usar, hay que quitarles esa comparación;
  - RP-24 (puente de capacidad) espera PRO-67 del laboratorio.

### Barras (PRO-04): mapa de lo construido y lo que espera respuesta (David, 2026-11-27) · EN CURSO
Barras es el 4.º tipo de trabajo desde la 226 (categoría, especialidad, alcance de segmentos y «Días hábiles por tipo» sin
valor de fábrica). Respuestas del laboratorio en `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261123.md` §1 (BAR-01 a BAR-12).

**Construido (rama `feat/barras-conceptos`):**
- **Línea «Barras» en la instalación real (PRO-04).** `npm run instalar` la crea y una instalación existente la recibe al
  actualizar (`apps/api/src/lineas-fabrica.js`, llamada desde `instalar.js` y `migrate.js`), una sola vez y sin reescribir una
  línea «barras» que el laboratorio ya tenga, renombrada o desactivada. Sin rutas. Prueba: `tests/instalacion-lineas.e2e.mjs`.
- **Conceptos All on X en Barras, en el catálogo real (fuera de Git, `_privado/portal-local/catalogo-base.mjs`).** La
  categoría de un concepto no cambia (218), así que cada barra de Implante se sustituye por su concepto en Barras y el de
  Implante se apaga (las órdenes que ya lo usan conservan su versión). Lo hace el script `ajustar-barras-20261127.mjs`, que
  hoy solo corre en ensayo; se aplica con `--aplicar` y el OK de David. Lo que fijan:
  - nombres por recorrido con metálico = titanio (BAR-02): «zirconio», «zirconio con refuerzo de titanio», «titanio con
    acrílico» y «titanio con aditamentos de semiprecisión» (el resto del nombre es el de la lista de precios del 2026-10-30,
    que decía «Barra metálica con aditamentos de semiprecisión y removible»; BAR-02 la describe como titanio + cromo +
    acrílico);
  - PF1 y PF2/PF3 como conceptos que elige el dentista al capturar (BAR-03);
  - el provisional como opción con precio: cada barra de zirconio va en «provisional PMMA» o «provisional de resina impresa»
    (donde la lista decía «Nylon»), cada una con el precio de la lista general (BAR-04);
  - por concepto, marca y conexión de cada implante con política «aviso», y «Altura del pilar del implante» y «Diámetro del
    pilar del implante» para las medidas del pilar (BAR-11). El laboratorio precisó el 2026-11-27 que se piden altura y
    diámetro, así que el campo es «Diámetro» y ya no «ancho» (`docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127.md`).

**Espera respuesta (no se construye):**
- **Rutas de Barras: SUP-23** (y BAR-13 para la prueba de CI). Cada paso de una ruta exige estación (`route_nodes.station_id`
  NOT NULL) y publicar lo valida; no se les pone un área provisional (David, 2026-11-27). Hasta entonces, un concepto de Barras
  sin ruta no se puede producir; por eso el script que apaga los de Implante sigue en ensayo.
- **Las 8 áreas del laboratorio (SUP-10) no se cargan todavía:** esperan a que el laboratorio diga en qué área va cada paso
  (SUP-23). Siguen las 10 cargadas de sus flujos (David, 2026-11-27).
- **Plazo: BAR-16.** «Días hábiles por tipo» de Barras sigue sin valor de fábrica; los 2 + 2 + 3 días de BAR-10 se cargan
  cuando el laboratorio diga si valen para todos los tipos de barra.
- **Datos de la orden de una barra (BAR-11): CONSTRUIDO el 2026-12-06** (rama `feat/barras-datos-orden`, migración 256;
  propuesta aprobada por David). Lo que sigue es el texto anterior, como antecedente. El
  laboratorio pide marca y conexión, pilar obligatorio con altura y diámetro (código de referencia «de ser posible»), color
  y tipo de barra; el nombre del paciente se queda. Hoy marca, conexión y medidas del pilar quedan como «aviso». Falta la
  validación al enviar, el código de referencia y el botón de dudas del dentista; David pidió la propuesta antes de
  construir (2026-11-27).
- **Cuándo se entrega el provisional: BAR-17.** El provisional va dentro del precio; no hay paso propio en ninguna ruta.
- **Puente o barra con 4 implantes: BAR-15.** Hoy lo decide quien captura al elegir Implante o Barras.
- **Pruebas sugeridas por concepto: BAR-07 y BAR-13.** La regla de BAR-07 (acrílico → prueba de dientes; zirconia →
  prueba de resina) se liga a las rutas; el acabado con acrílico y zirconia a la vez no tiene respuesta.
- **Material y componentes: REC-13** (recetas de consumo por producto).

### API · nada avisa si el límite de 60 s por transacción no se aplicó (A3, David, 2026-11-28) · PENDIENTE
- **Qué pasa hoy.** Cada conexión de la API pide `transaction_timeout` de 60 s al conectarse
  (`apps/api/src/conexiones.js`).
  - Si la petición falla, la API solo escribe la línea `pg-limite-transaccion` en su registro y sigue funcionando sin el
    límite. Lo hace a propósito, para no tumbar todas las conexiones.
  - Con una base anterior a PostgreSQL 17 lo omite sin aviso.
  - Ninguna alerta lo señala. Es el detalle 5 de `revisor-seguridad` en el PR #260.
- **Mientras tanto.** En cada pase a `main` se revisa el registro de la API en Railway: comprobación 11 de
  `ERP-PRODUCCION.md`.
- **Cuándo.** Con las alertas del registro de la API, o antes si David lo pide. No se construye todavía.

### Rendimiento con volumen tras el RLS completo · PENDIENTE (David, 2026-12-03)
- **Qué falta.** Medir los tiempos de respuesta con volumen ahora que el RLS está completo: políticas de base por
  laboratorio en las 297 tablas (migraciones 243 a 249) y sus correcciones de funciones (250 y 251). No hay medición
  posterior a ese cambio.
- **Disparador cuadrático.** Revisar `inventory_work_demand_on_event`: es cuadrático y tardó unos 5 s con 200 trabajos
  × 60 en la preparación de R3-G1/G2 (`apps/api/test-erp/nucleo-piloto-r3.test.js`, PR #289, que le dio
  un límite de sentencia propio).
- **Contexto.** Las órdenes reales llevan como máximo 9 o 10 trabajos (David, 2026-12-02, en la sesión del pase #290), así que es poco probable que
  se note. Aun así no está medido.
- **Restricción.** No tocar el entorno Railway «rendimiento» sin coordinar con la sesión de carga.

### Roles · «Por aceptar» y aceptar órdenes solo para Producción en los roles de fábrica (David, 2026-12-09) · PENDIENTE
- **Decisión.** David, 2026-12-09: «Por aceptar y aceptar una orden que está en revisión debe ser tarea solo de
  Producción». Solo «Coordinación de producción» lleva `ordenes.revisar` (aceptar, devolver, pasar a producción, la
  pestaña «Por aceptar» y responder solicitudes del dentista).
- **Hecho.** Solo en datos, el 2026-12-09: en Railway (`inovatech_erp_pruebas`) y en el portal local se quitó
  `ordenes.revisar` a «Administración del laboratorio» y a «Dirección · propuesta» (sesiones renovadas con `auth_revision`).
- **Falta.** El código de fábrica: `apps/api/src/roles-propuestos.js` sigue dando `ordenes.revisar` a Administración
  (`permisos: null`) y, por herencia, a Dirección. Una instalación nueva (`npm run instalar`) o la semilla de desarrollo lo
  traen todavía. Hay que excluirlo en `permisosAdministracion` y pasar a «coordinador» las pruebas que hoy aceptan o pasan a
  producción como `admin` (unos 202 archivos tocan esas rutas). David eligió dejarlo para después (opción 3).
