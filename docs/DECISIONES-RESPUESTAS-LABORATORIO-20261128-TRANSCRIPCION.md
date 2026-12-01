# Respuestas del laboratorio que no estaban en el repositorio · transcripción del 2026-11-28

Pasa al repositorio las respuestas del artefacto «Pruebas por trabajo»
(https://claude.ai/artifact/16ohDi5vcc1icMSB17WSWL) que el laboratorio guardó el 2026-10-30 y que ningún archivo de
decisiones recogía (solo las nombraba, sin la respuesta, `docs/specs/PLAN-CAPTURA-SIMPLIFICADA.md` §E4). Salen de la
auditoría de trazabilidad (§7) y se releyeron una por una en el volcado del artefacto: 27 respondidas de 28 preguntas
(i3 solo trae comentario) y un comentario libre final. Responde el rol laboratorio.

## Regla de aplicación

- Rige la misma regla que `DECISIONES-RESPUESTAS-LABORATORIO-20261109.md` y `…-20261123.md`: estas respuestas
  prevalecen sobre la SPEC, el código, las semillas y las pruebas que las contradigan.
- Las respuestas van tal como las escribió el laboratorio, con sus errores de dedo, entre comillas. La letra elegida va
  traducida con el texto de la opción que ofrecía el cuestionario. En las preguntas con letra C el laboratorio escribió
  su propia propuesta.
- Lo escrito en el comentario o en la propuesta propia manda sobre la letra (David, 2026-11-26). Cuando lo escrito no
  contesta lo que se preguntó, la fila dice «espera respuesta» y no se resuelve aquí; esas dudas están en §2.
- Personal por puesto: la respuesta g3 e i4 nombra a una persona del puesto verificador (analiza y verifica los
  trabajos); aquí va como «[verificador]».
- Este documento no cambia SPEC ni código. Los estados son solo lo que consta en el repositorio al 2026-11-28.

## 1. Respuestas de «Pruebas por trabajo» (2026-10-30)

Fecha de todas: 2026-10-30 (envío del artefacto). «Incluidas en el precio» o con cargo viene dicho en la opción que el
laboratorio eligió; donde la pregunta pedía confirmarlo y no lo dijo, la duda está en §2.

### Generales

| Punto | Letra elegida | Respuesta y comentario del laboratorio | Qué implica | Estado |
|---|---|---|---|---|
| g1 · ¿El máximo de 3 pruebas aplica a todos los trabajos? | **A** | «Sí, máximo 3 pruebas en todos los trabajos.» | El tope de 3 es del laboratorio (`ordenes.pruebas.maximo_por_trabajo`, nunca de fábrica; mínimo 2 por CAP-02 del 2026-11-09). | Ya constaba (`docs/specs/PLAN-CAPTURA-SIMPLIFICADA.md:97`); se repite aquí para completar el artefacto |
| g2 · Si una prueba regresa varias veces antes del terminado, ¿cuenta como prueba nueva? | **C** propuesta propia | «si es repeticion si cuenta como nueva, si es modificacion no» | Una repetición cuenta como prueba nueva; una modificación no. Regla comercial de conteo. | Sin programar (el PLAN solo dice «conteo de repetición», `PLAN-CAPTURA-SIMPLIFICADA.md:103`); qué distingue una repetición de una modificación espera respuesta (§2, DUDA-PPT-1) |
| g3 · ¿La prueba de resina cuesta $100 en todos los trabajos donde se ofrece? | **C** propuesta propia | «la prueba de resina se solicita por el dr mayormente y los trabajos verificados y analizados por [verificador] que requieren prueba de resina pueden ser ingresados sin costo» | Quien suele pedir la prueba de resina es el dentista. Los trabajos verificados y analizados por el puesto verificador que necesiten prueba de resina pueden ingresarse sin costo. No confirma ni niega que el precio sea $100 en todos; ese dato está en f1, f2 y f6. | Dispensa sin programar (`PLAN-CAPTURA-SIMPLIFICADA.md:103`); el precio uniforme espera respuesta (§2, DUDA-PPT-2) |

### Implante

| Punto | Letra elegida | Respuesta y comentario del laboratorio | Qué implica | Estado |
|---|---|---|---|---|
| i1 · Barras de zirconio sobre implantes | **C** propuesta propia | «pf1 / pf2, pf3» (escrito en renglones separados: «pf1», dos líneas en blanco, «pf2, pf3») | Distingue pf1 de pf2/pf3. No dice qué pruebas lleva cada uno ni si van incluidas o con cargo. BAR-03 (2026-11-23) fija que PF1 es P1 y PF2/PF3 es P2-P3; BAR-01 y BAR-07 (2026-11-23) dicen qué prueba lleva la barra según el acabado. | Parcial por BAR-01, BAR-03 y BAR-07; lo que no cubren espera respuesta (§2, DUDA-PPT-3) |
| i2 · Barra metálica con acrílico (all on x) | **C** propuesta propia | «barra de titanio con acrílico» | Nombra el material de la barra: titanio con acrílico. BAR-02 (2026-11-23) confirma «metálico = titanio». No dice qué pruebas lleva ni si van incluidas. | Material ya consta (BAR-02); las pruebas esperan respuesta (§2, DUDA-PPT-3) |
| i3 · Barra metálica con aditamentos de semiprecisión y removible | sin letra; solo comentario | «barra metalica de primera fase con aditamentos de semiprecision mas remobible de segunda fase» | Describe el trabajo: primera fase, barra metálica con aditamentos de semiprecisión; segunda fase, removible. No contesta qué es la «prueba de CI» ni qué pruebas lleva; la propia pregunta pedía aclarar «CI». | Espera respuesta: «prueba de CI» es BAR-13, abierta; el resto en §2, DUDA-PPT-3 |
| i4 · Corona sobre implantes (zirconio y metal porcelana) | **C** propuesta propia | «en caso de tener una indicacion de [verificador] de que se va a adquirir aqui el aditamento, solamente se hace el cargo en el estado de cuenta ,solo aplica en casos especiales autorizados, si no no» | El aditamento se cobra en el estado de cuenta solo cuando el puesto verificador indica que lo adquiere el laboratorio, y solo en casos especiales autorizados. En cualquier otro caso no se cobra. No contesta qué pruebas lleva la corona sobre implante. | Cobro de aditamento comprado sin programar (`PLAN-CAPTURA-SIMPLIFICADA.md:103`; relacionado con REC-13, 2026-11-19); las pruebas esperan respuesta (§2, DUDA-PPT-4) |

### Fija

| Punto | Letra elegida | Respuesta y comentario del laboratorio | Qué implica | Estado |
|---|---|---|---|---|
| f1 · Zirconio: unidad monolítica, unidad estratificada y carillas | **A** | «Las tres igual: sin pruebas, prueba de resina opcional $100.» | Las tres sin pruebas; prueba de resina opcional con cargo de $100. | Parcial: mecanismo y carga del portal local (`PLAN-CAPTURA-SIMPLIFICADA.md:87-99`, migración 216) |
| f2 · Disilicato: unidad monolítica, unidad estratificada y carillas | **A** | «Las tres igual: sin pruebas, prueba de resina opcional $100.» | Igual que f1. | Parcial: igual que f1 |
| f3 · Metal porcelana · unidad | **A** | «Metal y color. Incluidas en el precio.» | Dos pruebas, metal y color, incluidas en el precio. | Parcial: por material; el valor vive en el portal local, no versionado (`PLAN-CAPTURA-SIMPLIFICADA.md:98-99`) |
| f4 · Metal porcelana · carillas / resta | **C** propuesta propia | «no realizamos carillas de metal porcelana». Comentario: «laboratorio no realiza este trabajo» | El laboratorio no hace carillas de metal porcelana. La pregunta sobre qué es «resta» queda sin objeto para este trabajo. Letra y texto coinciden. | Ya consta en lo esencial (`DECISIONES-RESPUESTAS-LABORATORIO-20261030.md:136`, PRO-01 omite «carillas MP/resta») |
| f5 · Inyección cerómero | **A** | «Sin pruebas.» | Sin pruebas. | Parcial: igual que f3 |
| f6 · MXP (3 dientes): incrustaciones, coronas, 3/4 piezas | **B** | «Prueba de resina opcional $100.» | Prueba de resina opcional de $100. | Sin efecto: David retiró el MXP («nadie sabe qué es»; `PLAN-CAPTURA-SIMPLIFICADA.md:102`); la respuesta se conserva como dato |
| f7 · Encerado para prótesis | **A** | «Sin pruebas (el encerado ya es la propuesta).» | Sin pruebas. | Parcial: igual que f3 |
| f8 · Diseño diagnóstico | **B** | «Una revisión del diseño. Incluidas en el precio.» | Una revisión del diseño, incluida en el precio. | Parcial: igual que f3; ver DUDA-PPT-6 sobre su ruta |
| f9 · Provisionales: impreso en resina, prótesis de resina gris y PMMA | **A** | «Sin pruebas.» Comentario: «puede regresar a ajustes y modificaciones» | Sin pruebas. Manda el comentario: el trabajo puede regresar a ajustes y modificaciones. Lo escrito no dice si ese regreso se registra como una prueba ni si se cobra. | Parcial: igual que f3; si el regreso cuenta como prueba espera respuesta (§2, DUDA-PPT-5) |

### Removible

| Punto | Letra elegida | Respuesta y comentario del laboratorio | Qué implica | Estado |
|---|---|---|---|---|
| r1 · Removible metal cromo y metal flexible (unilateral y bilateral) | **A** | «Metal, rodillos y dientes. Incluidas en el precio.» | Tres pruebas, metal, rodillos y dientes, incluidas en el precio. | Parcial: igual que f3 |
| r2 · Placas unilateral y bilateral | **A** | «Rodillos y dientes. Incluidas en el precio.» | Dos pruebas, rodillos y dientes, incluidas en el precio. | Parcial: igual que f3 |
| r3 · Placa total y placa total caracterizada | **C** propuesta propia | «el caracterizado tiene un costo adicional». Comentario: «caracterizacion es costo extra» | La placa total caracterizada cuesta más que la placa total. Letra y comentario coinciden. No dice qué pruebas llevan la placa total ni la caracterizada. | El costo extra consta aquí; las pruebas esperan respuesta (§2, DUDA-PPT-4; el PLAN ya las lista como pendientes, `PLAN-CAPTURA-SIMPLIFICADA.md:102`) |
| r4 · Placas provisionales, unilateral y bilateral | **B** | «Prueba de dientes en cera. Incluidas en el precio.» Comentario: «tambien existe la posibilidad de prueba de rodillos segun lo solicite el dr» | Prueba de dientes en cera incluida en el precio. Manda el comentario, que agrega: también puede haber prueba de rodillos cuando el dentista la solicite. No dice si la de rodillos va incluida. | Parcial: igual que f3; la de rodillos queda como opcional a petición del dentista, sin precio dicho (§2, DUDA-PPT-5) |
| r5 · Flexible, unilateral y bilateral | **B** | «Rodillos y dientes. Incluidas en el precio.» | Dos pruebas, rodillos y dientes, incluidas en el precio. | Parcial: igual que f3 |
| r6 · Carillas oclusales | **C** propuesta propia | «carillas oclusales no, unicamente incrustaciones» | El laboratorio no hace carillas oclusales; solo incrustaciones. | Ya consta en lo esencial (`DECISIONES-RESPUESTAS-LABORATORIO-20261030.md:136`, PRO-01 omite carillas oclusales) |
| r7 · Guarda acetato (rígida / blanda) y guarda termomolde | **A** | «Sin pruebas.» | Sin pruebas. | Sin efecto aparente: PRO-33 (2026-10-31) dice que el laboratorio no maneja guardas (`…-20261030.md:140`); ver DUDA-PPT-6 |
| r8 · Estampados individuales | **C** propuesta propia | «no lo manejamos» | El laboratorio no maneja estampados individuales. | Ya consta en lo esencial (`…-20261030.md:136`); contradice en parte o3, ver DUDA-PPT-6 |
| r9 · Modelos impresos: bilateral, unilateral, modelo y mini modelo | **A** | «Sin pruebas.» | Sin pruebas. | Parcial: igual que f3 |

### Precio y rutas

| Punto | Letra elegida | Respuesta y comentario del laboratorio | Qué implica | Estado |
|---|---|---|---|---|
| o1 · Precio del provisional PMMA por unidad | **B** | «Precio propio (anotar cuánto en el comentario).» Comentario: «$600» | El provisional PMMA por unidad cuesta $600. | Ya consta el precio en la lista pegada en PRO-01 («PMMA P/U $600», `…-20261030.md:163`) |
| o2 · ¿Qué ruta siguen MXP, encerado, diseño diagnóstico y modelos impresos? | **B** | «Ruta corta: recepción, diseño, impresión y entrega.» | Esos cuatro trabajos siguen la ruta corta: recepción, diseño, impresión y entrega. | Sin transcribir antes; por construir con las rutas de Fija/Removible; ver DUDA-PPT-6 |
| o3 · Placas, flexibles, guardas y estampados: ¿siguen la ruta de Removible? | **A** | «Sí, la de Removible pero sin el paso de impresión de metal.» | Siguen la ruta de Removible sin el paso de impresión de metal. | Sin transcribir antes; ver DUDA-PPT-6 |

### Comentario libre final

| Punto | Respuesta del laboratorio | Qué implica | Estado |
|---|---|---|---|
| Adicional | «Si mi petición es correcta, valida que 27 y 28 no se contrapongan con todas las demás o que estén en consonancia con ellas» | Pide comprobar que o2 y o3 (preguntas 27 y 28) no choquen con las demás respuestas. No es una regla del laboratorio, es una petición de revisión. | Hecha la comprobación documental: DUDA-PPT-6 enumera los puntos que no están en consonancia; no se resuelven aquí |

## 2. Dudas reales detectadas (espera respuesta)

Solo las contesta el laboratorio (David, 2026-11-26). Ninguna se resuelve ni se toma la opción «propuesta» como
respuesta. Lo que depende de ellas no se construye. Ya tienen fila en `docs/PREGUNTAS-LABORATORIO.md` (§2 Captura,
PPT-1 a PPT-6); las filas propuestas están en §5.

| Duda | Qué falta | Respuestas relacionadas |
|---|---|---|
| DUDA-PPT-1 | Qué distingue una «repetición» (cuenta como prueba nueva) de una «modificación» (no cuenta), para poder registrarlo | g2 |
| DUDA-PPT-2 | Si la prueba de resina cuesta $100 en todos los trabajos donde se ofrece, y cuáles son los «trabajos verificados y analizados» que la reciben sin costo | g3, f1, f2, f6 |
| DUDA-PPT-3 | Qué pruebas lleva cada barra (zirconio PF1 y PF2/PF3, titanio con acrílico, semiprecisión con removible) y si van incluidas o con cargo, más allá de BAR-01, BAR-07 y la «prueba de CI» (BAR-13) | i1, i2, i3 |
| DUDA-PPT-4 | Qué pruebas lleva la corona sobre implante y la placa total (y la caracterizada), y si van incluidas | i4, r3 |
| DUDA-PPT-5 | Si el regreso de un provisional «a ajustes y modificaciones» y la prueba de rodillos de las placas provisionales cuentan para el tope de 3 y si se cobran | f9, r4 |
| DUDA-PPT-6 | Consonancia con o2 y o3 (lo que pidió el comentario final): (a) o3 manda guardas y estampados por la ruta de Removible, pero r8 dice que no manejan estampados y PRO-33 (2026-10-31) dice que no manejan guardas; r7 da pruebas de guarda. (b) o2 incluye MXP, que David retiró. (c) f8 da una revisión del diseño al diseño diagnóstico, pero la ruta corta de o2 no nombra un paso de revisión. ¿Qué trabajos siguen cada ruta? | o2, o3, r7, r8, f6, f8, PRO-33 |

## 3. Lo que ya estaba y no se duplica

- El artefacto «Barras»: BAR-11 (2026-11-27) y sus incisos e a j están en `origin/feat/barras-conceptos`
  (`docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127.md`, PR #253). No se transcriben aquí.
- El artefacto «Entregas del laboratorio» (ARR, PAG, COM, COB, ACC, TIE-01, PRO-09, SUP-03, DES-20, INV-03): están en
  `origin/docs/entregas-laboratorio-1127` (`docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md`, PR #255).
  No se transcriben aquí.
- Cuenta: de las 80 respuestas del laboratorio que la auditoría marcó como no transcritas, 29 son las de §1 de este
  documento (28 respuestas más el comentario final; g1 ya constaba y se repite para completar) y 51 ya están en esos
  dos PR.

## 4. Decisiones de David de Captura: conteo (sin filas nuevas en `DECISIONES-DISCREPANCIAS-SPEC.md`)

La auditoría marcó 42 «decisiones de David de Captura sin registro». Releídas contra el artefacto «Decisiones de
Captura de orden» (https://claude.ai/artifact/4VZ6g6bbqBeaxtiYgqg9L9) y contra el repositorio, ninguna falta:

- **DEC-CAP-86** (precio manual por línea, aprobada por David el 2026-10-04): sí está registrada. Ficha en
  `production-board-v2/docs/ERP-DECISIONES-PENDIENTES.md:2548` y cruce con el tablero en las líneas 1315 y 2285. La
  auditoría la dio por «no localizada» por error; sigue siendo una discrepancia con el tablero heredado, que conserva el
  importe manual hasta migrar la aprobación (AUD-41), ya anotada ahí.
- **41 fichas D-CAP** (D-CAP-03, 06, 07, 10, 13 a 17, 19 a 23, 33, 35 a 37, 42, 43, 45, 50, 51, 54 a 56, 58, 59, 65,
  78, 82 a 84, 89 a 94, 96 y 98): son fichas abiertas de `docs/tareas/CAPTURA-DECISIONES-S24-S46.md`, sin respuesta de
  David. No están en el artefacto, que solo trae DEC-CAP. No hay nada que transcribir; siguen abiertas en su archivo.
- **Las 70 respuestas del artefacto** (DEC-CAP-38 a DEC-CAP-112, que David resolvió el 2026-10-05) aparecen todas en el
  repositorio (`production-board-v2/docs/ERP-DECISIONES-PENDIENTES.md`, `docs/specs/SPEC-CAPTURA-ORDEN.md`).
- Resultado: 0 filas agregadas a `docs/DECISIONES-DISCREPANCIAS-SPEC.md`. Ese archivo no se tocó.

## 5. Filas de PREGUNTAS-LABORATORIO por actualizar tras #253/#255

`docs/PREGUNTAS-LABORATORIO.md` no se editó en esta rama (lo tocan esos dos PR). Hay que hacer, después de fusionarlos:

| ID | Estado a poner | Referencia |
|---|---|---|
| PPT-1 (nueva, P2) | Abierta: qué distingue repetición de modificación en el conteo de pruebas | DUDA-PPT-1 de este archivo (g2) |
| PPT-2 (nueva, P2) | Abierta: precio uniforme de la prueba de resina y cuáles trabajos entran sin costo | DUDA-PPT-2 (g3, f1, f2, f6) |
| PPT-3 (nueva, P1) | Abierta: pruebas de las barras fuera de BAR-01, BAR-07 y BAR-13 | DUDA-PPT-3 (i1, i2, i3); relacionada con BAR-01, BAR-03, BAR-07, BAR-13 |
| PPT-4 (nueva, P1) | Abierta: pruebas de la corona sobre implante y de la placa total | DUDA-PPT-4 (i4, r3); el PLAN ya las daba como pendientes (`PLAN-CAPTURA-SIMPLIFICADA.md:102`) |
| PPT-5 (nueva, P2) | Abierta: regreso del provisional y prueba de rodillos de la placa provisional frente al tope | DUDA-PPT-5 (f9, r4) |
| PPT-6 (nueva, P1) | Abierta: rutas de MXP, encerado, diseño diagnóstico, modelos, placas, flexibles, guardas y estampados | DUDA-PPT-6 (o2, o3, r7, r8, f6, f8); relacionada con PRO-33 |
| BAR-11 | Ya resuelto (2026-11-27), con su referencia a `DECISIONES-RESPUESTAS-LABORATORIO-20261127.md` | Ya lo trae el PR #253; comprobar al fusionar que no quede abierta |
| COB-06 | Abierta, P1 (nueva) | Ya la trae el PR #255; comprobar que el conteo de abiertas coincide (27, 13 en P1) |
| PRO-33 | Anotar que PPT o3, r7 y r8 chocan con ella | DUDA-PPT-6; la fila abierta sigue pendiente del laboratorio |

Los IDs PPT-1 a PPT-6 son propuestos y los confirma quien edite el registro; la prioridad también.
