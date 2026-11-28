# Huecos del cotejo de Captura de orden (tasks)

Estado `migrated`. Cada tarea es de verificación o de decisión; ninguna es de código aquí. Identificadores propios `CC-NN`. Informe: `specs/20-captura-cotejo/cotejo.md` (contra `origin/dev` b52b470, 2026-11-27). La tabla con las tres salidas está en la §8 del informe (DS-01 a DS-56); este archivo no elige ninguna.

## Para David (elige una de las tres salidas por fila de la §8: prevalece la SPEC; prevalece el código y se actualiza la SPEC; manda el levantamiento)
- [ ] CC-01 DS-01 a DS-18 (R-22, R-165/167/231, R-191, R-196, R-197, R-18 y R-30, R-57, R-49 y R-61, R-51, R-159, R-150, R-24, R-71, R-06, R-08, R-122, R-227 y R-228, R-216 y R-239): choques sin decisión anotada, o con decisión sin cotejar su texto.
- [ ] CC-02 DS-19 a DS-30: la SPEC está desfasada frente a decisiones ya anotadas. Confirmar que se limpia la SPEC (la decisión del laboratorio manda) en un PR posterior:
  - PRO-33 y migración 218 (`docs/DECISIONES-RESPUESTAS-LABORATORIO-20261030.md:140`): R-06, R-40, R-42, R-47, R-61, R-63, R-65 y R-177.
  - PRO-04 (`docs/DECISIONES-RESPUESTAS-LABORATORIO-20261030.md:138`): R-60.
  - C5 (`docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:70`) y D1 (`:445`, migración 231): R-05, R-20, R-90, R-108, R-111, R-114, R-120 y R-236.
  - C5 y C2 (`:70` y `:67`): R-106.
  - CAP-01 (`:345`): R-126, R-127 y R-128. CAP-10 (`:348`): R-128 y R-130.
  - D2 (`:446`): R-251.
  - Respuesta 26 (consta en la SPEC, líneas 1544 y 3463): R-33.
  - Cierre 1 (`docs/tareas/CAPTURA-DECISIONES-CIERRE.md:73`, reconfirmada en `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261030.md:35`): R-17 y R-28. Verificar el texto antes de citar.
  - Captura simplificada (migración 217, `docs/specs/PLAN-CAPTURA-SIMPLIFICADA.md:61-77`): R-132.
  - CAP-12 (`docs/DECISIONES-RESPUESTAS-LABORATORIO-20261030.md:48`): R-216, R-230 y R-239.
  - Clase `operacional` retirada por la migración 229.
  - Fuera de esta lista (siguen en CC-01): R-08, R-122, R-22 y R-57.
- [ ] CC-03 DS-31 a DS-56: discrepancias halladas al leer §5, §9 y §12 directamente (nombres de columnas y comandos, eventos, estados, avisos, conteos de la SPEC).
- [ ] CC-04 `who_approves_charges` (DS-34): la SPEC lo da por retirado y la migración 104, la política del portal, `021_clientes.js:16` y la semilla lo siguen usando.
- [ ] CC-05 Confirmar con David si `dp.classification AS segmento` / `segmentos_doctor` (`production-board-v2/apps/api/src/modulos/dentistas.js:229,269,467-518,1024`) es la clasificación del doctor y no un segmento de precio.

## Verificación pendiente (sin decisión)
- [ ] CC-06 Filas «inferido» de la §7: D5-001, D5-012, D5-013, D5-014, D5-018, D5-172, D5-173 y D5-179. Leer su código línea a línea.
- [ ] CC-07 Estados «parcial» sin nota de falta (94 reglas de §2 y filas D de §7): leer lo que quedó sin comprobar. Ya se citaron con línea las pruebas de T06 (R-186) y T21 (R-177) y las de R-180 y R-181.
- [ ] CC-08 En §9, las 3 filas «no construida» y las 50 «parcial»: confirmar con el código de la ruta heredada si la brecha es de diseño (DS-45 a DS-54) o solo falta de prueba.
- [ ] CC-09 Cuando `docs/entregas-laboratorio-1127` (PR #255) se fusione en dev (`feat/barras-conceptos` ya está, PR #253), volver a marcar cada fila de la §4 (ya no «aún no en dev»). Por construir de BAR-11: validación al enviar, código de referencia del pilar, color, tipo.
- [ ] CC-10 R-253 (no construida): depende de COB-02, C-6 y C11 (crédito de 15 a 30 días, pago semanal).

## Brechas de código (no son choques con la SPEC)
- [ ] CC-11 R-142 y R-143: la SPEC ya dice CAP-01 (las pruebas recorren la fecha compromiso) y el código no lo construye.
- [ ] CC-12 R-218 y V-005: el comentario de `production-board-v2/apps/api/src/contracts.js:24` dice que la captura nueva «aún no está construida»; el formato `field_errors` / `work_errors` sí existe.

## Para un PR posterior de limpieza (solo con permiso; la constitución prohíbe editar la SPEC desde el brownfield)
- [ ] CC-13 Limpiar en la SPEC los restos de segmento, descuento del dentista y técnico (líneas en la §5.1 y la §5.4 del informe). Reflejar D1, D2 y C5.
- [ ] CC-14 Limpiar en el código «Inactivo» por «Baja» (`FichaDoctor.jsx:65`, `FichaClinica.jsx:121`, `DirectorioDoctores.jsx:108`, `catalogos.js:24` y las demás de la §5.2), `segmento:null` de `AltaRapidaDentista.jsx:62`, el título «cliente técnico» de `captura-c2-pago-anticipado.test.js:48`, `AccionesOrden.jsx:233-237`, los privilegios y semillas históricos, y los `line_discount_*` que aún se escriben (DS-38).

## Sin pregunta al laboratorio
No se propone ninguna fila para `docs/PREGUNTAS-LABORATORIO.md`: la columna C de la §8 dice que, si David elige «manda el levantamiento» y el levantamiento no responde, la fila va ahí, y la abre quien lo decida.

## Pendientes de construir (trazabilidad 2026-11-28)
- [ ] PEND-20-001: regla de conteo de pruebas, repetición cuenta y modificación no (PPT-g2; espera respuesta del laboratorio sobre cómo se marca; requiere autorización de David; no se construye sin ella)
- [ ] PEND-20-002: dispensa de pruebas de resina en trabajos verificados y analizados (PPT-g3.a, PPT-g3.b; espera respuesta del laboratorio sobre cómo se marca «verificado y analizado»; requiere autorización de David; no se construye sin ella)
- [ ] PEND-20-003: pruebas de implante pf1/pf2/pf3 y barra de titanio con acrílico (PPT-i1, PPT-i2; espera respuesta del laboratorio sobre el significado de pf1/pf2/pf3; requiere autorización de David; no se construye sin ella)
- [ ] PEND-20-004: barra metálica de primera fase más removible de segunda fase (PPT-i3; espera respuesta del laboratorio sobre ruta, pruebas y cobro; requiere autorización de David; no se construye sin ella)
- [ ] PEND-20-005: cobro de aditamento solo con autorización del puesto verificador (PPT-i4; espera respuesta del laboratorio sobre el registro y el concepto; requiere autorización de David; no se construye sin ella)
- [ ] PEND-20-006: prueba de resina opcional de $100 por material (PPT-f1, PPT-f2, PPT-f6; requiere autorización de David; no se construye sin ella)
- [ ] PEND-20-007: materiales «sin pruebas» (PPT-f5, PPT-f7, PPT-f9, PPT-r9; requiere autorización de David; no se construye sin ella)
- [ ] PEND-20-008: pruebas incluidas en el precio por material (PPT-f3, PPT-f8, PPT-r1, PPT-r2, PPT-r4, PPT-r5; requiere autorización de David; no se construye sin ella)
- [ ] PEND-20-009: costo extra de la prueba caracterizada (PPT-r3; espera respuesta del laboratorio sobre el importe; requiere autorización de David; no se construye sin ella)
- [ ] PEND-20-010: precio propio del provisional PMMA por unidad (PPT-o1; requiere autorización de David; no se construye sin ella)
- [ ] PEND-20-011: ruta corta para encerado, diseño diagnóstico y modelos impresos (PPT-o2; espera respuesta del laboratorio, PRO-33; requiere autorización de David; no se construye sin ella)
- [ ] PEND-20-012: ruta de Removible sin el paso de impresión de metal para placas y flexibles (PPT-o3; espera respuesta del laboratorio, PRO-33; requiere autorización de David; no se construye sin ella)
- [ ] PEND-20-013: agente de dictado con IA después del arranque (CAP-09; requiere autorización de David; no se construye sin ella)
- [ ] PEND-20-014: dejar de usar el folio externo `origin_reference` en la captura (DEC-CAP-81; requiere autorización de David; no se construye sin ella)
- [ ] PEND-20-015: pedir orden y trabajo originales o descripción del aparato en servicio sobre trabajo existente (DEC-CAP-105; requiere autorización de David; no se construye sin ella)
