# Registro único de preguntas al laboratorio

Última actualización: 2026-11-19 (INV-49, material surtido de un trabajo entregado; C11, grupos de pago; antes 2026-11-10, con las 15 decisiones de David de ese día). Fuente: los 14 informes de auditoría del 2026-11-10 contra la rama `dev`.

## Qué es

Este archivo es la única lista de lo que falta preguntarle al laboratorio Inovatech para el ERP. Cada pregunta tiene una fila con su redacción corregida y lo que hoy hace el sistema, verificado contra `dev`.

**Regla de oro:** ninguna pregunta llega al laboratorio sin fila aquí. Los cuestionarios web se generan desde este archivo. Los artefactos viejos se retiraron el 2026-11-10 (ver el último apartado).

## Cómo se actualiza

1. Cuando llegan respuestas, la fila pasa de «Abiertas para el laboratorio» a «Ya resuelto» con la fecha.
2. La decisión se anota en `docs/DECISIONES-RESPUESTAS-LABORATORIO-<fecha>.md`. Ese documento prevalece; el del 11-09 prevalece sobre el del 10-30.
   Si la fila era un pendiente de una discrepancia SPEC–código, el cierre también agrega su fila en `docs/DECISIONES-DISCREPANCIAS-SPEC.md` y ajusta la SPEC y el código en un PR (ese archivo, §Cierre).
3. Los ids originales se conservan. Si un id choca con otro del repo, aparece como «id de cuestionario» con la aclaración.
4. Las preguntas se redactan en español sencillo y a las personas se les nombra por su puesto (director 1, director 2, asistente de dirección, jefa de producción, mensajero), nunca por nombre.
5. Cada pregunta abierta lleva prioridad: **P1** necesaria para arrancar el ERP (captura de órdenes, producción diaria, cobro o inventario mínimo), **P2** mejora después del arranque, **P3** deseable. Una pregunta por fila; si varias piden lo mismo se fusionan y los ids fusionados quedan en «Relacionadas». No va al laboratorio lo ya decidido, lo técnico ni lo que llega mejor en archivo (eso va a «Decide David», a «Ya resuelto» o a las entregas de Arranque). Poda del 2026-11-10 aplicada a Producción, Inventario, Finanzas, Logística y Operación.

## Cuestionarios web vigentes

| Área | Estado | Nota |
|---|---|---|
| Arranque | Sin cuestionario: se borró el 2026-11-10 por orden de David (sus 3 preguntas ya están contestadas). Lo que el laboratorio debe mandar está en «Entregas del laboratorio», https://claude.ai/artifact/RAJdLA2uRqwVMrUL8n5MYT | 2026-11-10 |
| Captura | sin cuestionario (nada abierto para el laboratorio) | |
| Producción | https://claude.ai/artifact/PpfJ2138kTs9q7azifWX66 (15 abiertas) | Revisado el 2026-11-19 |
| Inventario | https://claude.ai/artifact/AGjb3vfE7YjJHJCgmLccWM (9) | Revisado el 2026-11-19 |
| Finanzas | sin cuestionario (nada abierto para el laboratorio) | |
| Logística | https://claude.ai/artifact/Cojf1sAbJHAx3wKfikdP1U (1) | Revisado el 2026-11-19 |
| Operación | sin cuestionario (nada abierto; el de SJN314JyJvt99iisQzCwAA se retira, David, 2026-11-19) | |
| Plataforma | sin cuestionario (nada abierto para el laboratorio) | |
| Barras | https://claude.ai/artifact/WkLgVoQM5HwrYcyBzFPu4P (11) | Revisado el 2026-11-19 |

### Cómo se regeneran los cuestionarios

Los JSON y el generador viven en `tools/cuestionarios/` (ver `tools/cuestionarios/README.md`). `node tools/cuestionarios/parse.js` lee este registro y produce los JSON; `node tools/cuestionarios/build.js` produce los HTML en `tools/cuestionarios/html/`. Se publican con la herramienta Artifact en la MISMA url de cada área (nunca crear una nueva). Las respuestas se leen de la colección `respuestas` (documentos `ID--laboratorio`, entregas `ENT-<id>--laboratorio`).

Cada enlace se arma en `https://claude.ai/artifact/<id>`.

## Conteo de abiertas para el laboratorio

Ver el último apartado («Conteo final»).

---

## 1. Arranque

### Abiertas para el laboratorio

| id | Prioridad | Pregunta | Hoy (verificado contra dev) | Opciones | Relacionadas | Origen |
|---|---|---|---|---|---|---|

**Entregas pendientes del laboratorio (archivos y datos, no son preguntas)**

Se piden en el artefacto «Entregas del laboratorio» (https://claude.ai/artifact/RAJdLA2uRqwVMrUL8n5MYT), revisado contra esta tabla el 2026-11-10: tiene todas las de la tabla, con su texto en lenguaje llano. Ese día David pidió quitar de ahí los clientes con saldo a favor o anticipos (ARR-02) y pedir apoyo a LABDEN solo para los datos del aviso de privacidad (ARR-09).

| id | Qué debe mandar el laboratorio | Dónde consta |
|---|---|---|
| ARR-01 | Saldos 2026 | 11-09 §1 |
| ARR-04 | Lista de precios (lista única, C1) | 11-09 §1 |
| ARR-05 | Existencias con lote, caducidad y costo (N3) | 11-09 §1 |
| ARR-08 | Datos fiscales en Excel | 11-09 §1 |
| ARR-10 (+DES-02, D-DES-09) | Desglose integral de pago, con la fecha desde la que rigen las tarifas actuales (DES-02) y cada cuánto se paga: semanal, quincenal o mensual (D-DES-09) | 11-09 §7; PL·DES-02; PD·D-DES-09 |
| ACC-01, ACC-02, ACC-04 | Datos de accesos y de los enlaces de red | 11-09 §8 |
| COB-01, COB-03 | Datos de cobros | 11-09 §6 |
| COB-02 | Nombres de los 2 doctores que pagan cada semana (irán al grupo de pago «Pago semanal», C11) | 11-09 §6 |
| COM-01 (+INV-10), COM-02, COM-03 | Datos de compras. En el Excel de proveedores (COM-01) agregar, por proveedor, los días de entrega, el crédito y la lista de precios si la hay (INV-10) | 11-09 §5; Laboratorio · INV-10 |
| PAG-01 (+DES-04) | Datos de pago a técnicos: esquema y turno de cada uno y las áreas en que puede ser responsable (DES-04) | 11-09 §7; PL·DES-04 |
| TIE-01 a TIE-08 y TIE-10 (+PRO-46) | Tiempos por paso (mínimo y máximo; «Depende» con explicación) de cada ruta, una hoja por ruta: zirconio, disilicato, metal-porcelana (impreso y colado), resina o provisional, cerómero, placas, removible (esquelético) e implantes (TIE-07: revisar los del memo y completar). Con el turno de 9.5 h con 8.5 h efectivas (N9). Para implantes, anotar si el mismo técnico hace todas las vueltas de Ajuste (PRO-46). Hay referencias de la visita en Producción para precargar | PL·TIE-01 a TIE-10; PL·PRO-46 |
| PRO-09 (+CAL-05) | Por área: personas (puesto), turno, casos por día y minutos por caso (se afinan en el piloto); en Diseño, trabajos por diseñador al día; en Calidad, quién inspecciona y quién suplente | PL·PRO-09; PL·CAL-05; 10-30 §6 (PRO-03) |
| DES-20 | Una hoja de cobro de Diseño de muestra (columnas y quién la revisa) | PL·DES-20 |
| INV-03 (+INV-04, INV-06, INV-07, INV-08, INV-13, INV-20, INV-21, INV-31, SUP-11, SUP-15, 3.3-02, X9) | Lista de artículos en una sola plantilla de Excel, un renglón por artículo y por variante (tono, translucidez, espesor; polímero, monómero, acrílico claro, nylon y composite por separado; los de uso general como fresas, abrasivos, separadores y agua destilada solo si quieren controlarlos). Columnas: nombre y marca; familia; unidad de uso; presentación de compra y cuántas unidades de uso trae (caja de 5 discos, bolsa de 1 kg); proveedor principal y alternos; último costo de factura con fecha; si caduca; si Calidad lo revisa al recibirlo; si siempre se usa como pieza entera; si no puede faltar nunca. Las facturas recientes sirven en lugar de las marcas | Laboratorio · INV-03 y las demás; 10-30 §3 (D5, D22) |
| SUP-3, SUP-4, SUP-12 (+REC-01 a REC-14, X8) | Consumo medido por producto, de una o varias órdenes reales pesadas en el piloto: gramos o mililitros de maquillaje, glaseado, cemento, primer, aleación, cera con bebederos, polímero, monómero, dientes, yeso; piezas por cilindro de colado, por disco de zirconia según espesor y tipo de trabajo, y por disco de PMMA, cera o CoCr presinterizado; gramos por capa de cerámica. Mientras tanto el sistema usa las referencias | Laboratorio · REC-01 a REC-14; SUP-3; SUP-4; SUP-12; X8 |

### Ya resuelto

| id | Qué se decidió | Dónde consta | Estado |
|---|---|---|---|
| 3.3-01 | Foto de la etiqueta: «si caduca» ya es columna de la plantilla de artículos; temperatura y humedad no configuran nada (David, 2026-11-19). | David, 2026-11-19 | no aplica |
| ARR-02, ARR-03, ARR-06 | Respondidas el 11-09 | 11-09 §1 | hecho |
| ARR-07 | Proveedor de CFDI: David, 2026-11-10: «Después; aún no decide» | 11-09 §1 | pendiente (después) |
| COB-04 | Laboratorio, 2026-11-10: el pago anticipado cubre la orden completa. «Sin adeudo» = sin ningún saldo pendiente, vencido o no (C10; David, 2026-11-10: «No debe deber NADA») | 11-09 §3 (C10) y §12 (respuestas del 2026-11-10) | por construir con C2 |
| COB-05 | David, 2026-11-19: grupos de pago asignados en Configuración por Dirección o Administración. «Volumen» (las dos clínicas de cobro mensual de C4): cobro mensual y descuento fijo aunque tengan adeudo, con el mismo % del pronto pago. «Pago semanal» (los dos doctores de COB-02): sin descuento fijo. Sin grupo: la regla general (lista; descuento solo con pronto pago). Un solo grupo a la vez; nunca dos descuentos. Excepción a ARR-02 y C10 para «Volumen»; completa C4 y COB-02 | 11-09 §3 (C11) | por construir |
| ACC-05 | Laboratorio, 2026-11-10: opción A. Director 2 = Dirección; asistente de dirección = Finanzas + Atención a clientes; jefa de producción = Coordinación de producción; mensajero = Logística, solo sus envíos | 11-09 §12 (respuestas del 2026-11-10) | por construir |
| FIN-06 | Costo por minuto y gastos fijos: David, 2026-11-10: no se pide por ahora (el laboratorio no lo sabe; no hace falta para arrancar porque la nómina es solo destajo) | registro, 2026-11-10 | pendiente (después) |
| ARR-09 | Laboratorio, 2026-11-09: Inovatech redacta el aviso conforme a la ley mexicana. Los datos (razón social, domicilio y contacto) se piden en «Entregas del laboratorio» | 11-09 §1 | por redactar; espera los datos |
| C1 a C9 | Lista única de precios; 10 % de pago anticipado como única promoción; retrabajo 30 % al trabajador que lo causó; Calidad decide el retrabajo sobre el monto de la orden; una semana de vacaciones | 11-09 §3 | por construir |
| N1, N3, N5 a N9 | Urgencia solo por casilla «Urgencia por cliente»; sin lote genérico; roles nuevos; turno de 9.5 h (8.5 efectivas) | 11-09 §12 | por construir |

### Decide David (no va al laboratorio)

Ver la lista completa al final del documento.

---

## 2. Captura

### Abiertas para el laboratorio

_Ninguna abierta para el laboratorio._

### Ya resuelto

| id | Qué se decidió | Dónde consta | Estado |
|---|---|---|---|
| CAP-02 | Decidido | 11-09 §1; PR #141 | hecho |
| CAP-05 | Decidido | 11-09 §1; PR #139 | hecho |
| CAP-11 | Nada que construir (también DEC-CAP-46) | 11-09 §1 | hecho |
| CAP-12 | Decidido | 11-09 §1; PR #146, migración 222, PR #147 | hecho |
| CAP-04 | Falta que `instalar.js` cargue los valores iniciales | 10-30 §3 | por construir |
| CAP-06 | Construir (DEC-CAP-88) | 10-30 | por construir |
| CAP-08, CAP-09 | CAP-09 después del arranque | 10-30 | por construir |
| CAP-07, CAP-10 | David, 2026-11-10: CAP-07 Dirección cambia la política de nómina; CAP-10 basta la casilla de urgencia (N1) | 10-30 §4; 11-10 | por construir |

Decide David, resuelto el 2026-11-10 (detalle al final): ✔ CAP-01: la fecha compromiso se recorre los días en prueba; ✔ CAP-03: siempre la orden completa; ✔ CAP-07: Dirección cambia la política de nómina; ✔ CAP-10: basta la casilla de urgencia.

---

## 3. Producción

_Nota: los tiempos TIE-* se piden con el turno nuevo de 9.5 h con 8.5 h efectivas (N9), no con una jornada de 8:00 a 20:00._

Poda del 2026-11-10: de 77 a 20 abiertas (8 P1, 11 P2, 1 P3); con la decisión de David sobre los plazos (solo el inciso a de PRO-08; los incisos b a d siguen abiertos como P2) quedan 20 (7 P1, 12 P2, 1 P3). Se movieron 12 a «Ya resuelto» como informativas (hoy el sistema ya trae un valor y se avisa si no sirve), 13 a «Decide David» (decisiones técnicas o de diseño) y 15 a las entregas de Arranque (datos que llegan mejor en archivo: los tiempos por paso, la capacidad por área, las hojas de cobro). Se fusionaron 17 en otras: PRO-59 en PRO-33; PRO-61 en PRO-02; PRO-24 en PRO-08; PRO-63 en PRO-17; PRO-66 y PRO-64 en PRO-19; PRO-31 en PRO-65; PRO-18 y CAL-13 en PRO-34; CAL-07, CAL-08 y PRO-50 en CAL-06; CAL-04 en INV-18 (Inventario); D-DES-08 en ESC-A1; ESC-F2 en D-DES-02; ESC-B2, ESC-B4 en PRO-38 (y PRO-39 queda como informativa). Los ids fusionados se conservan en «Relacionadas».

### Abiertas para el laboratorio

Prioridad: **P1** necesaria para arrancar el ERP (captura de órdenes, producción diaria, cobro o inventario mínimo); **P2** mejora después del arranque; **P3** deseable. Ordenadas por prioridad y, dentro, por tema.

| id | Prioridad | Pregunta | Hoy (verificado contra dev) | Opciones | Relacionadas | Origen |
|---|---|---|---|---|---|---|
| PRO-33 | P1 | **Productos y rutas.** Ya tenemos sus hojas de zirconio y disilicato, metal-porcelana, metal-cerámico y NPG, cerómero, sobre implante, removibles y placas. Falta confirmar: (a) ¿La carilla de porcelana sigue el flujo de disilicato? (b) ¿El inlay de cerámica o de resina sigue el de disilicato? (c) ¿Las prótesis totales y parciales siguen el de «Placas»? (d) ¿Qué flujo siguen las prótesis flexibles y los rebases? (e) ¿El encerado y el diseño diagnóstico tienen flujo propio o van dentro del trabajo principal, como los modelos? | Las hojas del laboratorio del 2026-11-03 («Flujos de producción del laboratorio») ya dan los flujos de zirconio y disilicato, metal-porcelana, metal-cerámico y NPG (incrustaciones y coronas de metal), cerómero, sobre implante, removibles y placas; la lista de precios llama «placa total» a la prótesis total. No dicen nada de la carilla, el inlay de cerámica o resina, las flexibles, los rebases, el encerado ni el diseño diagnóstico. No manejan guardas ni ortodoncia y los modelos van dentro de cada línea. | **A** Sí, como dicen las preguntas (propuesta); **B** No, les explicamos cómo (escríbalo en el comentario) | PRO-06, PRO-05, PRO-59 | PL·PRO-33; PL·PRO-06; PL·PRO-59; hojas del 2026-11-03 |
| PRO-02 | P1 | **Áreas.** ¿Qué áreas de trabajo tienen y en qué orden pasa un caso por ellas? ¿Coordinación es un área? Sus hojas nombran un «Área de cerámica» y un «Área de ajuste, maquillaje y pulido»: ¿son dos áreas con personas distintas, o la cerámica (maquillaje y estratificado de zirconio y disilicato, y montaje de porcelana sobre metal) se hace en el mismo lugar que el ajuste? | Hoy el portal tiene 11 estaciones (10 más Cerámica); Colado quedó desactivada. El colado y la recuperación del metal ya quedaron en Ajuste, porque la técnica de Ajuste hace todo el colado. En la visita, el ajuste y maquillaje de zirconio lo hacían las técnicas de cerámica. Falta el orden real. | **A** Dejar las 10 áreas actuales y Cerámica aparte (propuesta); **B** Agregar áreas propias (Coordinación, Metal, Porcelana); **C** Cerámica es la misma área que Ajuste | PRO-03, PRO-30, PRO-61 | PL·PRO-02; PL·PRO-61; reescrita 2026-11-19 (solo lo que configura algo): sale el responsable de Cerámica (se asigna en Configuración) |
| PRO-20 | P1 | **Captura de la orden.** Para aprobar una orden, ¿qué datos deben venir sí o sí en cada tipo de trabajo: Fija, Removible, Implante y Barras (color en coronas, arcada en totales, plataforma en implantes…)? Los de las barras se piden aparte en BAR-11. | Verificado: no hay validación de datos obligatorios por producto; la orden se aprueba sin comprobarlos. | **A** Pedir un conjunto mínimo para todos; **B** Lista de datos obligatorios por producto (propuesta) | PRO-05, PRO-33, PRO-04, BAR-11 | PL·PRO-20 |
| PRO-17 | P1 | **Pruebas del dentista.** Cuando una prueba regresa del dentista, ¿a qué paso vuelve el trabajo si viene aprobada, si viene con cambios y si viene rechazada? | La prueba sale por Logística como una entrega normal y, al regresar, pasa por Recepción. Sus hojas ya dicen: sin cambios, sigue al área siguiente (Cerámica o Placas); con cambios, vuelve a Diseño y se reimprime (metal). Falta a dónde va una prueba rechazada. Los días que el dentista tiene la prueba recorren la fecha de entrega (ya decidido). | **A** Regreso fijo por resultado (propuesta); **B** El responsable elige el paso de regreso cada vez; **C** Sale y regresa de otra forma (indíquela) | PRO-31, PRO-56, PRO-45, DEC-CAP-47 | PL·PRO-17; PD·D-RUT-04; DG·CAP-01; PL·PRO-63; reescrita 2026-11-19 (solo lo que configura algo): salen quién anota (rol), dentistas sin portal (se marca al dar de alta la clínica) y días en prueba (no configura nada) |
| PRO-08 | P2 | **Plazos y calendario (lo que falta).** (a) ¿Cuántas horas antes de la fecha de entrega quieren que el trabajo se marque «en riesgo»? (b) ¿Los sábados y los días feriados cuentan para la fecha de entrega? | La jornada es de lunes a viernes con los feriados de la ley laboral (turno de 9.5 h con 8.5 h efectivas). Las horas de «en riesgo» son un ajuste sin valor del laboratorio. Los plazos por línea ya están decididos (5/7/10 días). | **A** Lunes a viernes y feriados de ley, como hoy (propuesta); **B** Otro calendario (indíquelo) | PRO-24, PRO-10, PRO-15; plazos ya decididos 5/7/10 (Ya resuelto) | PL·PRO-08; PL·PRO-24; reescrita 2026-11-19 (solo lo que configura algo): sale el registro de pausas |
| ESC-A1 | P1 | **Quién registra el paso.** ¿Quién escanea en cada estación: el técnico que hace el paso o una persona por área? ¿Se anota quién hizo cada paso al completarlo o después en Destajo? | El escáner identifica al técnico por gafete. El sistema puede anotar quién participó al completar un paso, pero hoy ni el tablero ni el escáner lo piden; hoy se registra después en Destajo (Coordinación). | **A** El técnico escanea su paso y se anota al completar (propuesta); **B** Una persona por área escanea; **C** Se anota después en Destajo, como hoy | D-DES-08, DES-13, DES-04 | Estaciones con escáner · A1; PD·D-DES-08; PL·DES-13; reescrita 2026-11-19 (solo lo que configura algo): sale quién revisa antes de pagar (rol) |
| CAL-06 | P1 | **Rechazos y regresos de Calidad.** (a) ¿Cómo clasifican los rechazos (categorías)? (b) ¿Por qué regresa un trabajo a un paso anterior? Lista de causas por paso (al menos Diseño y Fresado). (c) ¿Por qué se gasta más material de lo previsto? | Datos de ejemplo, no del laboratorio: 4 causas de regreso (ya hay respuesta parcial: regresos por fractura e indicación no respetada; falta la lista completa), cinco categorías de rechazo (ajuste, oclusión, estética, material e identificación) y cuatro motivos de consumo extra; sin elegir un motivo no se registra el consumo extra. | **A** Listas cortas generales; **B** Listas por paso (propuesta) | CAL-07, CAL-08, PRO-50, CAL-09, PRO-49 | PL·CAL-06; PL·CAL-07; PL·CAL-08; PL·PRO-50; reescrita 2026-11-19 (solo lo que configura algo): salen quién registra, a quién avisa y cuántas veces a la semana; el registro de repetición del modelo es decisión de David |
| PRO-19 | P2 | **Rutas alternas.** Para cada producto, ¿hay otras formas válidas de fabricarlo? (a) Metal: su hoja 3 dice que la corona de metal cerámico se imprime y que la incrustación de metal cerámico y el NPG se cuelan. ¿Alguna vez cuelan una corona de metal cerámico? ¿Alguna vez imprimen NPG? (b) Si llega un archivo STL en lugar de modelos de yeso, pasa de Recepción a Escaneo y se imprimen modelos de resina: ¿se saltan la Delimitación y los Dados? (c) En cada caso, ¿qué dice la orden para saber qué camino toma? | Hoy cada producto tiene una sola ruta; la de metal se deduce del producto. El caso de yeso o STL quedó como nota en cada ruta, no como paso, porque el tablero obliga a pasar por todos los pasos. | **A** Una sola ruta por producto y lo demás como nota (raro); **B** Declarar rutas alternas o pasos donde existan (propuesta) | PRO-14, PRO-57, PRO-43 | PL·PRO-19; PL·PRO-66; PL·PRO-64; reescrita 2026-11-19 (solo lo que configura algo): salen «de cada 10, cuántos» y quién imprime |
| PRO-65 | P2 | **Removibles y Placas.** En Removibles y Placas el trabajo se procesa según la prueba: esqueleto y rodillos, dientes, terminado. (a) ¿En qué orden pasan las órdenes por Placas? (b) ¿Cada una de esas pruebas sale al dentista y regresa (varias idas y vueltas en la misma orden), o se entregan juntas? | La ruta de Removible tiene una sola salida a prueba (esqueleto) y después Placas con todo lo demás. Ya se sabe por sus hojas: dos etapas separadas, las pruebas van y vuelven de la clínica y «tadillo» es «rodillos». | **A** Varias idas y vueltas, cada prueba un paso separado (propuesta); **B** Una sola salida a prueba y un solo paso por bloque | PRO-31, PRO-63, PRO-34, PRO-17, PRO-30 | PL·PRO-65; PL·PRO-31; reescrita 2026-11-19 (solo lo que configura algo): salen quién recibe y si los dos diseños los hace la misma persona |
| PRO-56 | P2 | **Prueba del diseño.** Después del diseño hay dos caminos: si el dentista pide ver el diseño va a la clínica y si no va a Fresado. ¿Cómo se sabe en la orden que pidió verlo y quién lo envía y recibe la respuesta? | Hoy, si el dentista pide ver el diseño, aplica la mecánica de pruebas; no está definido si cuenta como una prueba. | **A** Contar como prueba (propuesta); **B** Revisión aparte sin detener la fecha | PRO-17 | PL·PRO-56 |
| PRO-60 | P2 | **Provisionales.** Las hojas del 31 de octubre no traen provisionales. ¿Siguen estos pasos: Recepción, Escaneo, Diseño, Dados, Fresado o impresión, Ajuste y pulido, Control de calidad, Logística y entrega? Si no, anote los pasos en orden. ¿Lleva Delimitación de modelos como las coronas? | El portal tiene la ruta Resina / Provi de 8 pasos de su lámina del 16 de octubre; sus hojas del 31 de octubre no la traen y Notion confirma que hacen provisionales. | **A** Los pasos están bien (propuesta); **B** Los pasos cambiaron (anótelos en orden) | PRO-33, TIE-04 | PL·PRO-60 |
| PRO-47 | P2 | **Articulado.** Cuando no se puede revisar la mordida con los modelos, piden «un día de articulado». ¿Ese día se cobra aparte? | Administración puede cambiar la fecha con motivo y se avisa a la clínica; no existe el motivo «día de articulado» ni un concepto de cobro para él. | **A** Motivo propio de cambio de fecha, sin cobro (propuesta); **B** Motivo propio y se cobra (precio en el comentario); **C** Usar un motivo genérico | PRO-08 | PL·PRO-47; reescrita 2026-11-19 (solo lo que configura algo): sale quién decide y cuándo se pide |
| PRO-40 | P2 | **Trabajos detenidos.** ¿Por qué motivos detienen un trabajo (falta material, espera de la clínica, avería, otro)? ¿Después de cuántas horas detenido quieren un aviso? | Hoy la espera existe, pero el motivo se escribe en texto libre, sin lista fija y sin plazo máximo antes de avisar. | **A** Lista de motivos y plazo (propuesta); **B** Texto libre como hoy | PRO-45 | PL·PRO-40; reescrita 2026-11-19 (solo lo que configura algo): sale quién detiene y quién libera (roles) |
| PRO-34 | P2 | **Revisiones de Calidad.** Además de la inspección final: (a) la lámina de Removible dice «control de calidad en cada etapa»: ¿cada técnico revisa su propio paso al terminarlo, o hay inspecciones registradas por etapa? (b) ¿Hacen algún trabajo a la pieza después de la inspección final y se vuelve a inspeccionar? (c) La verificación de la «caja completa» de Coordinación, ¿es un paso formal? ¿Quién firma qué y qué pasa si falta un sello? | Solo se registra la inspección del área de Control de calidad. Sus hojas del 3 de noviembre dicen que Removibles tiene un Control de calidad por etapa (al terminar la prueba de esqueleto y al final). El sistema permite trabajar la pieza después de la inspección sin volver a inspeccionar, y la verificación de caja completa no existe como paso. | **A** Todo informal como hoy: autorrevisión, sin reinspección ni paso de caja completa; **B** Inspección registrada por etapa y reinspección obligatoria tras cualquier retoque; **C** B más paso formal de caja completa | PRO-18, CAL-13, CAL-01 | PL·PRO-34; PL·PRO-18; PD·D-RUT-07; PL·CAL-13 |
| D-DES-02 | P2 | **Pago al ayudante.** (a) ¿El ayudante cobra un porcentaje de lo que vale el paso o su propia tarifa? ¿Qué porcentaje? (b) Si dos técnicos hacen el mismo paso, ¿cómo se reparte el pago? | Se reparte por porcentaje (30 % de ejemplo); el responsable recibe el resto. Existe una tarifa de ayudante, pero no se usa en el cálculo. «Trabajo compartido» 50/50 solo por enfermedad, con avance confirmado por la jefa de producción (ya respondido por ustedes). | **A** Porcentaje del monto del paso (propuesta); **B** Tarifa propia de ayudante; **C** 50/50 entre los dos técnicos; **D** El responsable decide el reparto | DES-03, DES-06, ESC-F2 | PD·D-DES-02; PL·DES-03; Estaciones con escáner · F2 |

**Referencias de la visita para precargar la hoja de tiempos (entrega TIE-01 a TIE-10 en Arranque).** Se ofrecen para confirmar o corregir, no son datos del laboratorio ya validados. Fresado: zirconio unos 20 min por unidad, puente de 3 unidades 30 min, de 6 unidades 1 h a 1 h 30; horno de sinterizado de 7 a 7.5 h; cera de metal colado unos 8 min. Metal: el horno de la impresora de metal tarda unas 2 h; revestimiento fragua 25 min; horno y colado unas 2 h 30 min; el cubilete se enfría 1 h antes de recuperar el metal. Cerámica: montaje de cerámica alrededor de 1 h 30 min. Ajuste: peinado del metal unas 2 h. El tiempo con el dentista no se anota. Si el trabajo no sale a prueba de metal se saltan los dos pasos de la prueba. En Implantes ya hay tiempos del memo; Fresado y el ajuste del paso 10 dependen del material (zirconio, disilicato, titanio).

### Ya resuelto

| id | Qué se decidió | Dónde consta | Estado |
|---|---|---|---|
| PRO-35 | Quién empaca y quién entrega: no se pregunta, se asigna con los roles de Configuración. Ya se sabe que todas las líneas pasan por la misma Área de logística (David, 2026-11-19). | David, 2026-11-19 | no aplica |
| PRO-38 | Tablets, gafetes y wifi: no se pregunta, es compra e instalación del piloto. El sistema funciona con lector, cámara o tecleando el código y no tiene ajuste para esto (David, 2026-11-19). | David, 2026-11-19 | no aplica |
| PRO-45 | Pantalla del tablero: no se pregunta, el tablero ya existe y no hay nada que configurar (David, 2026-11-19). | David, 2026-11-19 | no aplica |
| PRO-15 | Hornos: la respuesta ya se tiene (sinterizado de 7 a 7.5 h, el horno trabaja solo de noche); contarlo como tiempo de máquina queda en «Decide David» (David, 2026-11-19). | David, 2026-11-19 | no aplica |
| CAL-12 | Reclamos: construir el registro de reclamos es diseño del producto; pasa a «Decide David» (David, 2026-11-19). | David, 2026-11-19 | no aplica |
| PRO-T3 | Decidido (HR-4) | ERP-DECISIONES-PENDIENTES.md | hecho |
| PRO-08 (inciso a, plazos) | Plazos de 5/7/10 días por línea (David, 2026-11-10); los incisos b a d siguen abiertos arriba; se ajusta la semilla `010_base_erp.js:121` (hoy 6/8/9) | David, 2026-11-10 | por construir |
| PRO-01 / PRO-33 · Guardas | Se quitan «Guarda acetato» (rígida/blanda y termomolde) del catálogo (David, 2026-11-10); «Encerado para prótesis» y «Diseño diagnóstico» siguen | David, 2026-11-10 | por construir |
| PRO-01 | Lista de precios hecha; sin las guardas de acetato (David, 2026-11-10, ver la nota de Guardas) | 10-31, 10-30 §6 | hecho |
| PRO-28 | Hecho en rutas; faltan variantes | 10-30 §6 | hecho |
| PRO-37, PRO-53, PRO-21, D-DES-10 | Decididas | 10-30 §6 | hecho |
| PRO-57 | Metal-porcelana ya está en dev (PR #142, migración 220, commits 2014786 y 0e1b265) | 10-30 §6 | hecho |
| PRO-03 | Tabla de área y puesto | 10-30 §6 | por construir |
| PRO-04 | Barras como línea propia | 10-30 §6 | por construir |
| PRO-T4 | Se aplica el turno de 9.5 h (N9) | 11-09 §12 | por construir |
| PRO-T5 | Sin hora de corte; cerrada | 11-09 | hecho |
| PRO-36 | Decidida (ver `ActualizadoHace.jsx`; el valor de 15 minutos del informe no se encontró en el código, parcial) | 10-30 | hecho |
| D-DES-05 | Se paga por la cantidad del trabajo | 10-30 | hecho |
| G-PRO-08, G-PRO-09 | No son del ERP (levantamiento en Notion) | — | no aplica |
| PRO-23 | Informativo: hoy el sistema rechaza las fechas compromiso que ya pasaron. Avísenos si necesitan registrarlas (por ejemplo, al regularizar órdenes viejas). | PL·PRO-23 | informativo |
| PRO-25 | Informativo: el KPI «Entregas a tiempo» cuenta como a tiempo una entrega antes de la fecha prometida. Avísenos si la quieren aparte como «antes». | PL·PRO-25 | informativo |
| PRO-27 | Informativo: el margen sobre el tiempo estándar para marcar un paso como lento es 10 % (fijo hoy). Avísenos si quieren otro. | PL·PRO-27; PD·D-RUT-10 | informativo |
| D-PRO-03 | Informativo: el tablero trae meta de 95 % de entregas a tiempo, saturación en 60, 85 y 100 % y pesos 45/25/15/15 (valores de ejemplo). Avísenos si la meta es otra. | PD·D-PRO-03; PL·PRO-10 | informativo |
| PRO-07 | Informativo: al aprobar Calidad el caso avanza solo, se puede regresar a un área anterior y lo entregado no se muestra en el tablero. Avísenos si quieren confirmación o ver lo entregado unas horas. | PL·PRO-07; DG·PRO-02; PL·CAL-02; PD·PRO-T2 | informativo |
| PRO-39 | Informativo: el PIN (4 a 8 dígitos) se pide solo cuando el código del gafete se teclea a mano; con lector o cámara basta el gafete. Lo de compartir tablet va en PRO-38. | PL·PRO-39 | informativo |
| PRO-52 | Informativo: las corridas de modelos siguen en la lista en papel; el sistema registra los pasos de cada orden, no las corridas. Avísenos si quieren registrarlas. | PL·PRO-52 | informativo |
| PRO-49, CAL-01, CAL-03 | Informativo: la lista de revisión de Calidad de ejemplo es ajuste, oclusión (mordida), color, acabado, identificación y observaciones, igual para todos los productos; el STL se revisa antes de Diseño sin lista formal; no hay condiciones técnicas por material registradas. Avísenos si la lista cambia por producto o si existen reglas escritas (mándelas). | PL·PRO-49; PL·CAL-01; PL·CAL-03 | informativo |
| CAL-10 | Informativo: al mandar a rehacer, el sistema pide elegir el área a la que regresa la pieza (la elige Calidad). Avísenos si debe volver siempre al área de origen. | PL·CAL-10 | informativo |
| DES-16 | Informativo: los indicadores de productividad por persona solo los ve quien tiene el permiso «Pagos y costos» y el sistema pide un mínimo de 5 trabajos. Avísenos si quieren otro mínimo. | PL·DES-16 | informativo |

---

## 4. Inventario

Poda del 2026-11-10: de 80 a 16 abiertas (5 P1, 9 P2, 2 P3). Se movieron 11 a «Ya resuelto» como informativas, 3 a «Decide David» (INV-09, INV-40, SUP-13) y 18 a las entregas de Arranque (lista de artículos en una sola plantilla, proveedores, fotos de etiquetas, consumos medidos por producto). Se fusionaron 32 en otras: INV-02 e INV-26 en INV-01; INV-15 en INV-25 y INV-28; INV-14 e INV-17 en INV-12; INV-41 en INV-39; SUP-17 y SUP-19 en SUP-18; SUP-22 en SUP-10; SUP-7 y SUP-21 en SUP-14; REC-02, REC-05, REC-06, SUP-6 y X4 en REC-01; REC-04, X7 y X8 en REC-03; REC-08, REC-09, REC-10, REC-11, X3, X5 y SUP-8 en REC-07; REC-12, REC-14, X2, SUP-2, SUP-5 y SUP-9 en REC-13. Los ids fusionados se conservan en «Relacionadas». Las REC-* de este apartado son las recetas de consumo por producto (no la recepción de compras, que la cubre D21 ya decidida).

### Abiertas para el laboratorio

Prioridad: **P1** necesaria para arrancar el ERP (captura de órdenes, producción diaria, cobro o inventario mínimo); **P2** mejora después del arranque; **P3** deseable. Ordenadas por prioridad y, dentro, por tema. Las cantidades en gramos, mililitros y piezas por disco no son preguntas: se piden como entrega de consumos medidos (ver Arranque).

| id | Prioridad | Pregunta | Hoy (verificado contra dev) | Opciones | Relacionadas | Origen |
|---|---|---|---|---|---|---|
| INV-11 | P2 | **Cómo calcular lo que vale el material.** ¿Cuál de estas tres formas prefieren? Si su contador ya usa una, elijan esa. **Para entenderla:** Un mismo material se compra varias veces y no siempre al mismo precio. Por ejemplo: en enero compran un disco de zirconia a $1,000 y en marzo otro igual a $1,200. Cuando usan uno en una corona, ¿cuánto costó el material de esa corona? Hay tres formas de calcularlo: ¶ **Precio promedio:** se promedian las compras y cada disco cuenta $1,100, sin importar cuál se usó. El sistema hace la cuenta solo cada vez que entra una compra. ¶ **Precio de cada compra:** cuenta lo que costó el disco que de verdad se usó: $1,000 si salió de la compra de enero y $1,200 si salió de la de marzo. El sistema ya anota de qué compra sale cada material, así que no da trabajo extra. ¶ **Precio fijo:** ustedes ponen un precio a cada material, por ejemplo $1,100, y se usa siempre, aunque la compra haya salido más cara o más barata. Hay que revisar y actualizar esos precios de vez en cuando. ¶ Esto solo sirve para saber cuánto material lleva cada trabajo (y cuánto les deja) y cuánto vale lo que tienen guardado. No cambia lo que pagan al proveedor ni lo que cobran a sus clientes. | No tiene ninguna forma elegida. Mientras no se elija, sí registra compras y consumos, pero no muestra cuánto vale el material guardado ni cuánto material costó cada trabajo. Guarda el precio de cada movimiento con las tres formas a la vez, así que se puede cambiar de forma después sin perder nada. | **A** Precio promedio (propuesta); **B** Precio de cada compra; **C** Precio fijo que nosotros ponemos; **D** No sabemos: lo consultamos con nuestro contador | INV-06 | Laboratorio · INV-11; DG·FIN-07; reescrita 2026-11-19 con explicación para quien no maneja inventarios |
| REC-01 | P1 | **Cómo dan color a las coronas de zirconio.** ¿Los discos de zirconia que usan ya vienen de color, o son blancos y los pintan con un líquido colorante antes de meterlos al horno? **Para entenderla:** Cuando se hace un trabajo, el sistema descuenta del almacén los materiales que lleva, para saber cuánto queda y avisar antes de que falte. Las cantidades se medirán en el piloto y las marcas van en la lista de artículos; aquí solo necesitamos saber si se usa un material más. | No tiene recetas: no sabe qué materiales lleva cada trabajo. | **A** Ya vienen de color; **B** Son blancos y se pintan con líquido; **C** Usamos de los dos | REC-02, REC-05, REC-06, SUP-6, X1, X4, SUP-16 | Laboratorio · REC-01; REC-02; REC-05; REC-06; SUP-6; X4; reescrita 2026-11-19: carilla, inlay, puentes, marcas y espesores salen (lista de precios, hojas de flujo, plantilla de artículos y consumos medidos) |
| REC-03 | P1 | **Qué metal usan en metal-porcelana.** ¿Usan un solo metal para todo, o níquel-cromo para unos trabajos y cromo-cobalto para otros? Si usan dos, anoten en el comentario cuál va en cada trabajo. **Para entenderla:** Igual que con la zirconia, el sistema descuenta del almacén el metal de cada trabajo. Si usan dos metales, cada trabajo debe descontar el suyo. Las cantidades se medirán en el piloto y las marcas van en la lista de artículos. | No tiene recetas: no sabe qué metal descuenta cada trabajo. | **A** Un solo metal para todo; **B** Dos metales (cuál en cada trabajo, en el comentario) | REC-04, X7, X8, SUP-3, X3 | Laboratorio · REC-03; REC-04; X7; X8; reescrita 2026-11-19 (solo lo que configura algo): salen marcas, sistema cerámico, capas, revestimiento y pesos (lista de artículos y consumos medidos) |
| INV-49 | P1 | **Material surtido de un trabajo que ya se entregó.** Cuando se entrega un trabajo y en producción quedó material surtido que nadie registró como usado: (a) ¿normalmente se usó todo o sobra y se regresa? (b) ¿quién lo aclara y en cuánto tiempo? (c) ¿se puede entregar el trabajo antes de aclararlo? | La entrega cancela solo lo que estaba por surtir. Lo surtido queda en Inventarios › Material entregado con aviso a Almacén, que lo declara usado, perdido (con motivo) o devuelto. Mientras no lo aclare, la auditoría lo marca. | **A** Se entrega y Almacén lo aclara después, como hoy (propuesta); **B** No se entrega hasta aclararlo; **C** Al entregar, lo surtido se da por usado | INV-18, INV-25 | Jornada 26k 2026-11-19 §12.8 |
| INV-12 | P2 | **Cuándo avisar.** (a) ¿Cuántos días antes de que caduque un material quieren el primer aviso, y desde cuántos días es urgente? (b) Para saber cuánto gastan al día, ¿cuántos días hacia atrás contamos? (c) Cuando la existencia baja del mínimo, ¿desde qué parte del mínimo es urgente (por ejemplo, la mitad)? (d) Si una orden aprobada no avanza, ¿después de cuántos días quieren un aviso? **Para entenderla:** El sistema avisa solo, sin que nadie revise listas, cuando algo está por caducar, cuando un material se está acabando o cuando una orden se quedó parada. Para eso necesita estos números.¶**Ejemplo:** con 90 y 30 días, un frasco que caduca el 30 de junio aparece en la lista desde el 1 de abril y se marca urgente desde el 31 de mayo. | No hay valores: sin ellos estos avisos no aparecen. | **A** 90 y 30 días; 30 días; la mitad; 15 días (propuesta); **B** 60 y 15 días; 15 días; un tercio; 7 días | INV-14, INV-17, INV-13, INV-18, INV-08, X12 | Laboratorio · INV-12; INV-14; INV-17; reescrita 2026-11-19 desde cero, con ejemplo |
| INV-19 | P2 | **Por qué se pierde material.** Cuando un material se tira o se echa a perder, quien lo registra elige el motivo de una lista. ¿Les sirven estos siete motivos o agregarían otros? **Para entenderla:** Con el motivo se sabe después cuánto material se pierde y por qué, para corregirlo. | Trae: manipulación, caducidad, contaminación, error de mezclado, falla de equipo, rechazo de calidad y sobrante de un envase abierto. | **A** Los 7 motivos (propuesta); **B** Agregar motivos propios (en el comentario) | INV-25 | Laboratorio · INV-19; reescrita 2026-11-19 desde cero |
| INV-28 | P2 | **Conteos.** (a) Al contar, ¿qué diferencia aceptan sin que nadie la revise? (b) ¿Quien cuenta ve cuánto dice el sistema que hay, o cuenta sin verlo? **Para entenderla:** Cada cierto tiempo alguien cuenta lo que hay en el almacén y lo compara con lo que dice el sistema.¶**Ejemplo:** con 2 % de diferencia aceptada, si el sistema dice 100 g y cuentan 98 g, se corrige sola; si cuentan 90 g, alguien con el rol de Almacén que no haya contado revisa y aprueba.¶Contar sin ver la cantidad del sistema evita anotar lo esperado sin contar de verdad. | Hoy toda diferencia se revisa (0 %) y quien cuenta ve la cantidad del sistema. | **A** Aceptan una diferencia pequeña (el %, en el comentario) y cuentan sin ver (propuesta); **B** Toda diferencia se revisa y quien cuenta ve la cantidad | INV-15, INV-25, INV-09, INV-35 | Laboratorio · INV-28; Laboratorio · INV-15; reescrita 2026-11-19 (solo lo que configura algo): sale la frecuencia (el sistema no tiene calendario de conteos) |
| SUP-10 | P2 | **Pasos sin área.** ¿En qué área se hacen estos pasos: inyección, estratificado, duplicado, retenedores, cementado y modelos? **Para entenderla:** Cada paso de una ruta pertenece a un área, y de ahí sale qué material se descuenta y quién lo ve en su tablero. | Hay 10 áreas cargadas (Recepción, Ajuste, Dados, Escaneo, Diseño, Fresado e impresión, Terminado y maquillaje, Placas, Control de calidad, Logística y entrega); faltan ubicar estos pasos. | **A** En áreas que ya existen (cuál, en el comentario); **B** En un área propia (cuál, en el comentario) | SUP-22, SUP-11, PRO-02 | Laboratorio · SUP-10; Laboratorio · SUP-22; reescrita 2026-11-19 (solo lo que configura algo): salen los materiales por paso (consumos medidos) |
| REC-07 | P2 | **Materiales de los removibles.** (a) Retenedores: ¿los doblan ustedes con alambre o los compran ya hechos? (b) Rebases: ¿usan acrílico que se cuece en mufla o acrílico que endurece solo? (c) Para duplicar el modelo del esquelético, ¿usan silicona o agar? **Para entenderla:** Cada respuesta es un material distinto en el almacén. El sistema necesita saber cuál descontar en cada trabajo. Las cantidades se medirán en el piloto. | No tiene recetas. Ustedes ya dijeron que todo se hace dentro y nada se manda a otro taller. | — | REC-08, REC-09, REC-10, REC-11, X3, X5, SUP-8 | Laboratorio · REC-07; REC-08; REC-09; REC-10; REC-11; X3; X5; SUP-8; reescrita 2026-11-19 (solo lo que configura algo): salen técnicas, marcas, cartuchos, dientes por tablilla y pesos |
| REC-13 | P2 | **Componentes de implantes.** (a) Los tornillos, análogos, pilares, scan bodies y clips, ¿los compra el laboratorio o los manda la clínica con el trabajo? (b) ¿En la orden se anota cuántos implantes lleva el trabajo? **Para entenderla:** Si los compra el laboratorio, el sistema los descuenta del almacén en cada trabajo; si los manda la clínica, no se descuentan. Si la orden dice cuántos implantes lleva, el sistema puede calcular cuántos tornillos y análogos gasta cada trabajo. | No tiene recetas y la orden no pide el número de implantes. El laboratorio no guarda material de clientes. | **A** Los compra el laboratorio; **B** Los manda la clínica; **C** De las dos formas (cuáles, en el comentario) | REC-12, REC-14, X2, SUP-2, SUP-5, SUP-9, SUP-20, INV-23 | Laboratorio · REC-12; REC-13; REC-14; X2; SUP-2; SUP-5; SUP-9; SUP-20; reescrita 2026-11-19 (solo lo que configura algo): salen técnica de barra e híbrida (Barras, BAR-08), modelos y pesos |

### Ya resuelto

| id | Qué se decidió | Dónde consta | Estado |
|---|---|---|---|
| INV-01 | Dónde guardan el material: en una sola bodega (lo dijo el laboratorio; David, 2026-11-19). La instalación crea el almacén «Bodega»; el material en revisión se aparta con la retención por lote (cuarentena). | David, 2026-11-19 | resuelta en código |
| INV-18 | Material devuelto o sobrante: espera retenido por lote en la bodega (INV-01); quién decide se asigna con roles (David, 2026-11-19). | David, 2026-11-19 | no aplica |
| SUP-1 | Unidad de cobro: la da su lista de precios (por pieza, por arcada, unilateral y bilateral) (David, 2026-11-19). | David, 2026-11-19 | no aplica |
| SUP-14 | Pesar y medir: la equivalencia va en la plantilla de artículos; báscula y anotar a mano no configuran nada (David, 2026-11-19). | David, 2026-11-19 | no aplica |
| INV-39 | Códigos y anaquel: pide funciones que no existen; el material está en una sola bodega (INV-01) (David, 2026-11-19). | David, 2026-11-19 | no aplica |
| SUP-18 | Materiales especiales: pide funciones que no existen (vida útil de fresas, caducidad al abrir, material por máquina) (David, 2026-11-19). | David, 2026-11-19 | no aplica |
| D4 | A: «Solo cancelar, como hoy» | 10-30 §3 | hecho |
| D5 | Cómo se marcan los artículos | 10-30 §3 | por construir |
| D6 | Depende de N5 | 10-30 §3; 11-09 §12 | por construir |
| D10, D12, D13, D14, D21, D22, D25 | Decididas (D10, D12, D13 y D14 sustituyen a los FIN-13 a FIN-16 viejos del cuestionario) | 10-30 §3 | por construir |
| D19, D23 | Como hoy | 10-30 §3 | hecho |
| INV-24 | Construido (D8) | 10-30 §3 | hecho |
| REC-15, REC-16, REC-17, X6, X11 | No aplican (migración 218) | 10-30 §3 | no aplica |
| INV-16 | Informativo: las compras se aprueban por los directores (sin suplentes, 11-09 §5), el aprobador de otra persona ya está decidido y la tolerancia de recepción es 0 %, un solo porcentaje general. Avísenos si aceptan un pequeño excedente o si solo las compras grandes se aprueban (el criterio sale del archivo COM-03). | Laboratorio · INV-16; 11-09 §5 | informativo |
| INV-22, INV-23 | Informativo: hoy el material se rastrea solo por lote (sin disco por disco ni número de serie; D5 ya definió piezas enteras) y la atribución de unidades abiertas ya está construida (INV-24). Avísenos si necesitan identificar disco por disco o algún artículo con número de serie. | Laboratorio · INV-22; INV-23 | informativo |
| INV-25 | Quién hace qué en el almacén: no se pregunta (David, 2026-11-19). Lo asigna el administrador del laboratorio con los roles de Configuración; el rol «Almacén» ya recibe, ajusta, surte y resuelve, y quien contó no aprueba su propio conteo. Relacionadas: INV-15, INV-36, INV-28 | David, 2026-11-19 | no aplica |
| INV-26 (traslado) | Informativo: el traspaso entre almacenes es instantáneo. El laboratorio trabaja en un solo local: la pregunta de sedes no aplica (2026-11-19). | Laboratorio · INV-26 | informativo |
| INV-36 | Informativo: con sobrante, solo quien ajusta el inventario (Almacén) puede cerrar un disco o frasco abierto (D6). Avísenos si también el técnico debe poder cerrarlo. | Laboratorio · INV-36 | informativo |
| INV-37 | Informativo: ante el retiro de un lote por el fabricante (recall), el sistema calcula a quién afecta; el aviso a las clínicas es manual, con constancia. Avísenos si lo quieren desde el sistema. | Laboratorio · INV-37 | informativo |
| INV-42 | Informativo: no hay almacenes restringidos; el traspaso es solo de Almacén (D6). Avísenos si algún almacén debe ser de uso restringido. | Laboratorio · INV-42 | informativo |
| INV-43 | Informativo: se asume que no se guardan piezas fabricadas (modelos, aditamentos) como existencia. Avísenos si sí. | Laboratorio · INV-43 | informativo |
| INV-45, INV-48 | Informativo: la calificación de proveedores es manual A/B/C, sin evaluación por criterios; el flujo de solicitud, cotizaciones, selección y orden no exige un mínimo de cotizaciones. Las compras se piden y se siguen por WhatsApp y las hacen el director 1 (ordinarias) y la asistente de dirección (extraordinarias). Avísenos si quieren evaluación por criterios o un mínimo de cotizaciones. | Laboratorio · INV-45; INV-48; 11-09 §5 | informativo |
| INV-46 | Informativo: todo es en pesos (MXN). Avísenos si compran en dólares u otra moneda (se relaciona con D14, fletes). | Laboratorio · INV-46 | informativo |
| SUP-16 | Informativo: el sistema no tiene atributos técnicos; cada variante (tono, translucidez, espesor, cubos HT o LT) es un artículo distinto. En la plantilla de artículos, anótelas como renglones separados y diga cómo las nombran. | Laboratorio · SUP-16; DG·INV-03 | informativo |
| INV-08 (mínimos) | Mínimo y máximo por artículo: ya decidido en D22 (mínimo calculado = consumo diario × tiempo de entrega + días de seguridad; Almacén acepta o ajusta). Del laboratorio solo se pide cuáles no pueden faltar nunca, en la plantilla de artículos. | Laboratorio · INV-08; 10-30 §3 | hecho |

Nota de ids: los FIN-13 a FIN-16 del cuestionario viejo de Inventario chocan con los FIN-13 a FIN-16 del repo (mermas por orden, precio de reposición, cargo de la orden). Se usan D10, D12, D13 y D14.

---

## 5. Finanzas

Revisión del 2026-11-10: de 3 a 0 abiertas. COB-02 ya está en las entregas de Arranque (estaba repetida); FIN-06 pasa a las entregas (el contador o el laboratorio dan el costo por minuto y los gastos fijos); FIN-05 pasa a «Ya resuelto» como informativa.

### Abiertas para el laboratorio

_Ninguna abierta para el laboratorio._

### Ya resuelto

| id | Qué se decidió | Dónde consta | Estado |
|---|---|---|---|
| FIN-01 | Construir; depende del proveedor de CFDI (ARR-07) y de los datos fiscales (ARR-08) | 11-09 | por construir |
| FIN-03 | Anulada por C3, C4 y C5 | 11-09 §3 | hecho |
| FIN-04 | Resuelta (`ajustes/base.js:46`) | dev | hecho |
| FIN-07 | El costeo ya lo hace el sistema | dev | hecho |
| FIN-05 | Informativo: el pronóstico promedia las unidades entregadas por semana (`semanas_base_pronostico`, configurable) y no usa temporadas; parte de las órdenes nuevas desde el arranque (ARR-03). Si quieren temporadas desde el primer día, manden 12 meses de órdenes entregadas en Excel. | DG·FIN-05; `dominio/inteligencia.js:1404` | informativo |
| FIN-06, COB-02 | Pasan a las entregas de Arranque (costo por minuto y gastos fijos; nombres de los 2 doctores que pagan cada semana). | DG·FIN-06; 11-09 §6 | entrega |

FIN-02 (renombrar el permiso `finanzas.facturar` a notas internas) lo decide David.

---

## 6. Logística

_Los ids LOG-xx de este apartado son ids de cuestionario; no confundir con los LOG-01 a LOG-12 de `ERP-DECISIONES-PENDIENTES.md` (otro significado)._

Revisión del 2026-11-10: de 5 a 2 abiertas, todas P2 (3 el mismo día, y 2 tras unir LOG-03 y LOG-04). LOG-05 pasa a Operación (se une con ESC-C4, mismos colores por día); LOG-01 pasa a «Decide David» (ya estaba ahí como «Envío en ruta»: quién corrige un envío en ruta). LOG-03 y LOG-04 se unieron en una sola fila el 2026-11-10 por decisión de David («a dónde van las devoluciones»); los dos ids se conservan en «Relacionadas».

### Abiertas para el laboratorio

| id | Prioridad | Pregunta | Hoy (verificado contra dev) | Opciones | Relacionadas | Origen |
|---|---|---|---|---|---|---|
| LOG-07 (id de cuestionario; no confundir con LOG-07 del repo) | P2 | **Aviso de paquete sin salir.** ¿Cuántas horas puede estar un paquete sellado sin salir antes de avisar? | Hoy no hay aviso para un paquete sellado que no sale. | **A** Avisar después de un número de horas (anótelo en el comentario) (propuesta); **B** No avisar por ahora | — | DG·LOG-07 |

### Ya resuelto

| id | Qué se decidió | Dónde consta | Estado |
|---|---|---|---|
| LOG-03 + LOG-04 (ids de cuestionario; no confundir con LOG-03 y LOG-04 del repo) | Devoluciones: crear el estado «Resguardo» y ligar el rechazo con Calidad es diseño del producto; pasa a «Decide David» (David, 2026-11-19). | David, 2026-11-19 | no aplica |
| LOG-02 | Decidido (HR-3) | ERP-DECISIONES-PENDIENTES.md | hecho |
| LOG-06 | Reabrir la conciliación de efectivo (`reabrirConciliacionEfectivo`, `comandos-caja.js`, con pruebas) | dev | hecho |
| Doble registro del efectivo del mensajero | N4/N5 | 11-09 §6, §12 | por construir |
| LOG-01 | Quién corrige un envío en ruta lo decide David (ver «Decide David»); no va al laboratorio | DG·LOG-01 | por decidir |
| LOG-05 | Se une con ESC-C4 en Operación | DG·LOG-05 | fusionada |
| LOG-03, LOG-04 | Unidas en una sola pregunta, «a dónde van las devoluciones» (David, 2026-11-10); fila abierta arriba | David, 2026-11-10 | fusionada |

Son 2 abiertas (LOG-03 + LOG-04 y LOG-07). Quién corrige un envío en ruta (LOG-01) lo decide David y sigue sin respuesta.

---

## 7. Operación

Revisión del 2026-11-10: de 7 a 3 abiertas (1 P1, 1 P2, 1 P3); con la decisión de David sobre el piloto (ESC-G1 a «Ya resuelto») quedan 2 (0 P1, 1 P2, 1 P3). El 2026-11-19 ESC-C4 pasa a «Ya resuelto»: el laboratorio ya había dado los colores y su calendario de zonas, y David decidió construirlo; queda 1 (P2). El mismo día ESC-C1 también sale (no aplica): quedan 0. ESC-G2 y ESC-G3 se fusionan en ESC-G1; ESC-C2 y ESC-C3 en ESC-C1; LOG-05 se une a ESC-C4. Los ids fusionados se conservan en «Relacionadas».

### Abiertas para el laboratorio

| id | Prioridad | Pregunta | Hoy (verificado contra dev) | Opciones | Relacionadas | Origen |
|---|---|---|---|---|---|---|

### Ya resuelto

| id | Qué se decidió | Dónde consta | Estado |
|---|---|---|---|
| ESC-G1 | El escáner se prueba al final, cuando ya pasaron todas las demás pruebas; es un piloto aparte del de Diseño (HR-5) (David, 2026-11-10). Técnico, acompañante y fecha se fijan cuando llegue ese momento. Relacionadas: ESC-G2, ESC-G3 | David, 2026-11-10 | por construir |
| ESC-C4 | Colores por día y por ruta: ya los dio el laboratorio (Notion A1–A4, 2026-10-19, y foto de su calendario de reparto, `_privado/Calendario de zonas y colores de reparto (laboratorio, foto 2026-11-19).png`). Días: lunes naranja, martes rosa, miércoles azul cielo, jueves verde, viernes morado. Zonas por día: lunes Atlacomulco/Ixtlahuaca, Jilotepec, Metepec, CDMX, Ixtapan y Centro; martes Santiago, Lerma, Metepec, Centro, Valle y Zina; miércoles Atlacomulco/Ixtlahuaca, Jilotepec, Metepec, CDMX, Tenancingo, Centro y Zumpango; jueves Santiago, Lerma, Metepec, Centro, Xona y Zina; viernes Atlacomulco/Ixtlahuaca, Jilotepec, Metepec, CDMX, Tenancingo y Centro. Color por zona: Atlacomulco/Ixtlahuaca y Jilotepec rojo; Santiago y Lerma naranja; Metepec morado; CDMX rosa; Centro verde; Ixtapan y Tenancingo azul marino; Valle, Xona y Zumpango amarillo; Zina gris. Se construye el color por día y la etiqueta por ruta (David, 2026-11-19: «Constrúyelo»). Construido el 2026-11-19: las 13 zonas con su color y sus días quedan de fábrica (editables en Configuración › Zonas de entrega) y Empaque imprime la etiqueta del bulto con el color del día y el de la zona. Dónde y en qué se imprime no lo configura el sistema (como ESC-C1). La última fila, cortada en la foto, es Zumpango (solo miércoles; David, 2026-11-19); su color se toma de la franja amarilla visible y se cambia en Configuración si no es. Relacionadas: LOG-05, LOG-21, ESC-C1 | Notion A1–A4 (2026-10-19); foto 2026-11-19; David, 2026-11-19 | construido |
| ESC-C1 | Etiquetas: no se pregunta (David, 2026-11-19). La impresora la maneja el sistema operativo de cada equipo y el sistema solo arma la etiqueta e imprime con el cuadro del navegador; impresora, papel y lugar donde se pega no cambian nada que el sistema configure. El laboratorio tiene impresora de tickets y de inyección a color. Relacionadas: ESC-C2, ESC-C3, LOG-05 | David, 2026-11-19 | no aplica |
| Respaldos automáticos | Autorizados (David, 2026-11-10); `docs/ERP-PRODUCCION.md:229-233` los exige; paso 15 de 11-09 §4 | David, 2026-11-10 | por construir |

---

## 8. Plataforma

### Abiertas para el laboratorio

_Ninguna abierta para el laboratorio._

### Ya resuelto

| id | Qué se decidió | Dónde consta | Estado |
|---|---|---|---|
| PLA-01 | Tope de 70 MiB (la SPEC aún dice 60 MiB en 26 lugares) | 10-30 | hecho |
| PLA-02 | Anulada por C5. El PR #135 está fusionado; el código sigue en `ajustes/captura.js:16`; David, 2026-11-10: se retira | 11-09 §1; 11-10 | por construir |
| PLA-03 | Anulada por C1 y hecha (PR #144) | 11-09 §3 | hecho |
| PLA-04 | Decidida | 10-30 | hecho |
| PLA-05 | Por construir en `components/configuracion/MiCuenta.jsx` | 10-30 | por construir |
| PLA-06 | Por construir en `cuenta.js:114` | 10-30 | por construir |
| PLA-07 | Decidida, más N5; David, 2026-11-10: el alta de usuarios es solo del director 1 | 10-30; 11-09; 11-10 | por construir |
| PLA-08 | Conservar todo, sin anonimizar (David, 2026-10-30). El aviso de privacidad debe decirlo | 10-30 §1 | por construir |
| PLA-09 | Sin segundo factor (la línea 544 de `ERP-DECISIONES-PENDIENTES.md` lo contradice) | 10-30 | por decidir |
| PLA-10, PLA-12 | Decididas (PLA-12: 72 h) | 10-30 | hecho |
| PLA-11 | PR #143, migraciones 213 y 221 | dev | hecho |

---

## 9. Barras

_Dudas que deja el apartado Barras del artefacto «Flujos de producción del laboratorio» frente a la lista de precios del 2026-10-30 y la respuesta a PRO-04 (Barras como línea propia). Su cuestionario es «Dudas sobre el apartado de Barras»._

### Abiertas para el laboratorio

| id | Prioridad | Pregunta | Hoy (verificado contra dev) | Opciones | Relacionadas | Origen |
|---|---|---|---|---|---|---|
| BAR-01 | P1 | **Barra removible y prueba de rodillo.** Su flujo de la barra removible (titanio + cromo + acrílico) dice «sin prueba de rodillo», pero su lista de precios dice «Barra metálica con aditamentos de semiprecisión y removible (incluida la prueba de CI, resina, rodillos)». ¿Cuál es la correcta? Si lleva prueba de CI, díganos qué es. | Su flujo y su lista de precios no coinciden. | **A** No lleva prueba de rodillo, como dice el flujo (propuesta); **B** Sí lleva prueba de rodillo, como dice la lista de precios | PRO-04 | Revisado el 2026-11-10 contra el flujo de Barras |
| BAR-02 | P1 | **Nombres de las barras.** La lista de precios dice «refuerzo metálico», «barra metálica con acrílico» y «barra metálica con semiprecisión»; el flujo dice «zirconia + titanio», «titanio + acrílico» y «titanio + cromo + acrílico». ¿Cada nombre de la lista es el del flujo, en ese orden? | Cada barra debe llevar a un precio de la lista y a un recorrido del flujo. | **A** Sí, metálico quiere decir titanio y van en ese orden (propuesta); **B** No, les explicamos cómo casan | PRO-04 | Revisado el 2026-11-10 contra el flujo de Barras |
| BAR-03 | P1 | **PF1 y PF2/PF3.** ¿«P1» y «P2-P3» de la lista de precios son «PF1, sin encía» y «PF2/PF3, con encía» del flujo? ¿Quién decide cuál es: el dentista en la orden o el laboratorio después de la prueba de rodillo? | Cambia el precio y la segunda prueba. | **A** Son lo mismo y lo indica el dentista en la orden (propuesta); **B** Son lo mismo, pero lo decide el laboratorio después del rodillo | PRO-04 | Revisado el 2026-11-10 contra el flujo de Barras |
| BAR-04 | P1 | **Provisional de PMMA o de nylon.** Todos los precios de la barra de zirconia cambian según el provisional, pero el flujo no lo menciona. ¿El provisional va dentro de la barra o es un trabajo aparte con su propio recorrido? ¿Cuándo se entrega? | El flujo no tiene ningún paso del provisional. | **A** Va dentro de la barra: es una opción que cambia el precio (propuesta); **B** Es un trabajo aparte, con su propio recorrido | PRO-04 | Revisado el 2026-11-10 contra el flujo de Barras |
| BAR-06 | P2 | **Pasos repetidos en la removible.** El terminado de la barra removible repite escaneo, diseño, fresado y ajuste dos veces. ¿La primera vuelta es la barra de titanio y la segunda la estructura de cromo? | Cada vuelta debe decir qué pieza se hace, para que el escáner de la estación no la confunda. | **A** Sí: primero la barra de titanio, después la estructura de cromo (propuesta); **B** No, les explicamos qué es cada vuelta | PRO-04 | Revisado el 2026-11-10 contra el flujo de Barras |
| BAR-07 | P2 | **Segunda prueba en PF2/PF3.** ¿Con titanio + acrílico siempre va la prueba de dientes, y con zirconia siempre la de resina? ¿Puede un caso llevar las dos o repetir una? | El sistema admite hasta 3 pruebas por trabajo. | **A** Sí, el material decide la prueba y es una sola (propuesta); **B** No siempre; les explicamos los casos | PRO-04 | Revisado el 2026-11-10 contra el flujo de Barras |
| BAR-08 | P2 | **Fresado de titanio.** ¿El titanio se fresa en el laboratorio o se manda fuera? Si va fuera, ¿cuántos días suele tardar? | El flujo tiene un solo paso de «Fresado». | **A** Se fresa en el laboratorio (propuesta); **B** Se manda fuera; los días van en el comentario | PRO-04 | Revisado el 2026-11-10 contra el flujo de Barras |
| BAR-09 | P1 | **Barra o sobre implante.** ¿Cuándo un trabajo sobre implantes es barra (All on X) y cuándo es «Sobre implante»? Por ejemplo, un puente atornillado de 3 o 4 piezas sobre 2 implantes. | Hay dos grupos de implantes en el flujo, sin una regla para elegir. | **A** Es barra solo cuando es All on X, arcada completa (propuesta); **B** Otra regla; escríbala en el comentario | PRO-04; PRO-33 | Revisado el 2026-11-10 contra el flujo de Barras |
| BAR-10 | P1 | **Plazo de una barra.** ¿Cuántos días hábiles tarda una barra de la recepción a la entrega, sin contar los días en prueba con el dentista? Si puede, ponga en el comentario el tiempo aproximado de cada paso. | Hoy los plazos de fábrica por línea son de 5, 7 y 10 días; Barras no tiene plazo. | **A** Más de 10 días hábiles: el número va en el comentario (propuesta); **B** 10 días hábiles o menos: el número va en el comentario | PRO-04; PRO-08 | Revisado el 2026-11-10 contra el flujo de Barras |
| BAR-11 | P1 | **Datos obligatorios de una barra.** Para aceptar la orden de una barra, ¿qué debe venir sí o sí? Por ejemplo: arcada, número de implantes, marca y plataforma, multiunit, PF1 o PF2/PF3, material, color de dientes y de encía, tipo de provisional, escaneo o modelo. | No hay validación de datos obligatorios por producto. | **A** Todos los del ejemplo (propuesta); **B** Solo algunos o hay otros: escríbalos en el comentario | PRO-20; PRO-04 | Revisado el 2026-11-10 contra el flujo de Barras |
| BAR-12 | P2 | **Estación de Cerámica en la zirconia.** En el terminado de zirconia, ¿qué hace Cerámica: maquillaje y glaseado o estratificado? ¿La encía rosa de PF2/PF3 se hace ahí? | El flujo no dice qué hace Cerámica en la barra. | **A** Maquillaje y glaseado, y ahí se hace la encía (propuesta); **B** Depende del caso; les explicamos en el comentario | PRO-04 | Revisado el 2026-11-10 contra el flujo de Barras |

### Ya resuelto

| id | Qué se decidió | Dónde consta | Estado |
|---|---|---|---|
| BAR-05 | Barra metálica con acrílico: la pregunta BAR-02 ya pide cómo casa cada nombre de la lista con el flujo (David, 2026-11-19). | David, 2026-11-19 | no aplica |

## Decide David (no va al laboratorio)

| id | Tema | Posiciones | Respuesta |
|---|---|---|---|
| CAP-01 | La fecha de entrega durante la prueba | Laboratorio B (la fecha se recorre) frente a SPEC `docs/specs/SPEC-CAPTURA-ORDEN.md:5916`, 364, 2209 y C15 |  ✔ 2026-11-10: B, la fecha compromiso se recorre los días en prueba (cambiar SPEC y código) |
| CAP-03 (incluye PRO-13) | Aceptar siempre la orden completa o por trabajo (PRO-13 preguntaba lo mismo: ¿todos los trabajos pasan juntos o uno por uno?) | A del 10-30 (siempre completa) frente a la casilla por trabajo del 2026-10-21; la pantalla `RevisionOrdenPanel.jsx` aún trae «Por trabajos» |  ✔ 2026-11-10: A, siempre la orden completa |
| CAP-07 | Quién cambia la política de nómina | B (Dirección) frente a AUD-23 y `roles-propuestos.js:30-36`; N5 rehace los roles |  ✔ 2026-11-10: A, Dirección la cambia desde el sistema (AUD-23 deja de aplicar) |
| CAP-10 | Días de la entrega | B (N días fijos, N sin definir) frente a DEC-CAP-84 y N1 |  ✔ 2026-11-10: A, basta la casilla de urgencia (N1); la fecha no se adelanta |
| PRO-01 motor de rutas | Motor de rutas (B) | Frente a PRO-57 (ya hecho) |  ✔ 2026-11-10: A, rutas alternas (PRO-57); no se cambia el motor |
| D16 | Devoluciones a proveedor | David 10-30 «no maneja devoluciones» frente al laboratorio 11-09 «el proveedor descuenta sobre la factura»; prevalece 11-09 y D21 depende |  ✔ 2026-11-10: A, sí existen; el proveedor descuenta sobre la factura (manda 11-09 §5) |
| PLA-02 / PLA-03 | Estado de las anuladas | Anuladas por C5 y C1; confirmar |  ✔ 2026-11-10: A, se retira el código |
| PRO-01 lista de precios / PRO-33 guardas | Choque de guardas y Encerado/Diseño diagnóstico | Lista de precios frente a guardas |  ✔ 2026-11-10: A, se quitan las guardas de acetato del catálogo |
| PLA-01..12 | Quién respondió con el rol de laboratorio | Confirmar autoría |  ✔ 2026-11-10: se toman como respuestas de David; punto cerrado |
| PRO-08 plazos | 5/7/10 días (artefacto viejo) o 6/8/9 y otros 7 (semilla `010_base_erp.js:121`) | |  ✔ 2026-11-10: A, 5/7/10 días; se ajusta la semilla |
| Escáner: piloto | Piloto en Diseño (G1 a G3) frente a HR-5 | |  ✔ 2026-11-10: B, el escáner se prueba al final, aparte del piloto de Diseño (HR-5) |
| Respaldos automáticos | `docs/ERP-PRODUCCION.md:229-233` los exige | |  ✔ 2026-11-10: A, autorizados |
| ARR-07 | Proveedor de CFDI | |  2026-11-10: después; aún no decide |
| Segundo factor | Línea 544 de `ERP-DECISIONES-PENDIENTES.md` frente a PLA-09 | | |
| Quién da acceso a usuarios | Solo director 1 (11-09 §8) o también director 2 (N5) | |  ✔ 2026-11-10: solo el director 1 (N5 corregido: el director 2 no) |
| LOG-03 + LOG-04 | Fusionarlos o no | |  ✔ 2026-11-10: A, unidas en una sola pregunta («a dónde van las devoluciones») |
| Envío en ruta | Quién corrige un envío en ruta | | Sin respuesta (2026-11-10) |
| FIN-02 | Renombrar `finanzas.facturar` a notas internas y permitir CFDI aparte | |  2026-11-10: después; aún no decide (con ARR-07) |
| D-RUT-05, D-DES-01 | Rutas y qué ve el técnico de sus pagos | | |
| D-RUT-01, D-RUT-08 | Omitir un paso «opcional» (quién puede, con motivo; ninguna ruta de ejemplo usa ese tipo) y sustituir la única estación de Calidad o de Entrega. Se ligan con el motor de rutas (PRO-01) | | |
| PRO-26, PRO-29, D-PRO-04 | Qué cuenta como tiempo de trabajo en el tablero (PRO-26), volumen de registros y usuarios simultáneos para las pruebas de carga (PRO-29; el dato de partida es 100 órdenes al día) y costos de referencia del flujo con sus acciones sugeridas (D-PRO-04; se liga con FIN-06) | | |
| SUP-13 | Quién valida y publica las recetas (permiso «Mantener recetas»): propuesto: Coordinación de producción; depende de los roles de N5 | | |
| PRO-T7, D-DES-04, D-DES-09, D-DES-03/06/07, DES-17 | Garantía de diseño, redondeo (entero o centavos, AUD-16), periodicidad de la nómina (la práctica real se pide dentro de la entrega ARR-10), repetición con C7 frente a DEC-3, saldo negativo después de descuentos (D-DES-06) y pago de cada vuelta cuando un paso se repite (DES-17) | | |
| PRO-61/62/02 | Cerámica | | |
| Barras | Como línea propia | | |
| G-INV-01 | Quién convierte «faltante» en «reservado» (evento `material_surtido`; A automático al recibir, B manual) | | |
| G-INV-02 | Encender «material por faltar» y con qué severidad (A advertencia, B crítica) | | |
| D16, D22, D14, D6 | Devoluciones, plazo de D22, si el laboratorio paga fletes (D14), D6 frente a N5 | | D16 ✔ 2026-11-10 (ver arriba); D22, D14 y D6 siguen abiertas |
| D5 / SUP-15 | Cómo se marcan los artículos enteros | | |
| D12 | Quién cierra el mes y qué día | | |
| INV-09 / N3 / ARR-05 | Conteo de arranque y carga inicial | | |
| INV-26, INV-40, REC-17 | Sedes, refacciones después de N6, fuente de REC-17 | | |
| LOG-03 + LOG-04 (devoluciones) | Crear el estado «Resguardo» (causa, intentos, tiempo) para el paquete que regresa sin entregar y abrir un caso de Calidad con el rechazo clínico | Hoy el envío vuelve a «abierto» y el rechazo no abre caso de Calidad; salió del cuestionario de Logística el 2026-11-19 | |
| CAL-12 (reclamos) | Registrar el reclamo del dentista ligado al trabajo y a su inspección original | Hoy no existe; salió del cuestionario de Producción el 2026-11-19 | |
| PRO-15 (hornos) | Contar el sinterizado (7 a 7.5 h, el horno trabaja solo de noche) como tiempo de máquina y no de una persona | Hoy se cuenta en serie como tiempo de persona; salió del cuestionario de Producción el 2026-11-19 | |
| CAL-06 (c) (repetición del modelo) | Registrar cuántas veces se repite un modelo con burbujas o rotura | Hoy el regreso se elige a mano y no hay registro; salió del cuestionario el 2026-11-19 | |

---

## Qué se retiró el 2026-11-10

| Artefacto | Id | A dónde fue cada cosa |
|---|---|---|
| Decisiones de David | `XPC6b65YPB1mTSoG8Z7gt4` | Sus respuestas constan en `DECISIONES-RESPUESTAS-LABORATORIO-20261030.md`; lo que falta, en «Decide David» |
| Decisiones pendientes | `Agt36UZC21SJmQVHRXQP2S` | «Decide David» |
| Inventario · Laboratorio | `TxcCJ8BHg2r1gtPqM9oN9T` | Sección 4 (Inventario) |
| Inventario · David | `6NpKXA8MawahNSKNmrta6g` | Sección 4 y «Decide David» (G-INV-01, G-INV-02) |
| Producción · David | `DHuXsZTNTZZ8F3NTt6XUY3` | Sección 3 y «Decide David» |
| Estaciones con escáner | `1PLLSwGHJA3bQaE4MJ76xG` | Documento con aviso al inicio; el script se conserva; A1, B2, B4 y F2 en Producción; C1 a C4 y G1 a G3 en Operación |
| Producción · Laboratorio | `BpfTq2fpkr9nkrYTD9PR5t` | Sección 3 (Producción) |
| Operación · Preguntas | `22WTywTGuEZCTTPsU1jQkT` | Sección 7 (Operación) |

Los siete vigentes anteriores (Captura `9vLYYeS7f8bCiTCLubyDvj`, Producción `KXoZyKEqQQNyPHacnQ7phE`, Inventario `XhxSbnVF29DSwYoF9iDTgF`, Finanzas `2n8DLYBLw4pCrVseSCLRdE`, Logística `Y2Nuwx3A69UpjgvNnU8XvX`, Plataforma `M62gPgGekT8Fsj3v9kvXcA` y Arranque `WnRErszHL72WqMYNFG61Qk`) quedaron retirados el 2026-11-10 con aviso al enlace nuevo.

---

## Conteo final

Auditoría del 2026-11-19 (David: solo se pregunta lo que cambia un ajuste, una ruta, un catálogo o el código; explicar desde cero): de 52 a 36 abiertas (INV-01 resuelta en código: una sola bodega); 13 salen a «Ya resuelto» como no aplica o a «Decide David», 16 se recortan y la entrega 3.3-01 sale. Después de la poda del 2026-11-10 y de las decisiones de David del mismo día (plazos de PRO-08, ESC-G1 y la unión de LOG-03 con LOG-04). El mismo día se agregaron a Arranque COB-04 y ACC-05, seguimiento de C2/N2/I-1 y de N4/N5, y el laboratorio las contestó (11-09 §12; COB-04 (a) queda como C10).

| Área | Abiertas para el laboratorio | P1 | P2 | P3 | Antes |
|---|---|---|---|---|---|
| Arranque | 0 (las entregas de la tabla se piden en «Entregas del laboratorio») | 0 | 0 | 0 | 1 |
| Captura | 0 | 0 | 0 | 0 | 0 |
| Producción | 15 | 6 | 9 | 0 | 77 (73 del cuestionario más 4 del escáner) |
| Inventario | 9 | 2 | 7 | 0 | 80 |
| Finanzas | 0 | 0 | 0 | 0 | 3 |
| Logística | 1 | 0 | 1 | 0 | 5 |
| Operación | 0 | 0 | 0 | 0 | 7 |
| Plataforma | 0 | 0 | 0 | 0 | 0 |
| Barras | 11 | 7 | 4 | 0 | 0 (nuevas el 2026-11-10) |
| **Total** | **36** | **15** | **21** | **0** | **173** |
