# Registro único de preguntas al laboratorio

Última actualización: 2026-11-19 (INV-49, material surtido de un trabajo entregado; C11, grupos de pago; antes 2026-11-10, con las 15 decisiones de David de ese día). Fuente: los 14 informes de auditoría del 2026-11-10 contra la rama `dev`.

## Qué es

Este archivo es la única lista de lo que falta preguntarle al laboratorio Inovatech para el ERP. Cada pregunta tiene una fila con su redacción corregida y lo que hoy hace el sistema, verificado contra `dev`.

**Regla de oro:** ninguna pregunta llega al laboratorio sin fila aquí. Los cuestionarios web se generan desde este archivo. Los artefactos viejos se retiraron el 2026-11-10 (ver el último apartado).

## Cómo se actualiza

1. Cuando llegan respuestas, la fila pasa de «Abiertas para el laboratorio» a «Ya resuelto» con la fecha.
2. La decisión se anota en `docs/DECISIONES-RESPUESTAS-LABORATORIO-<fecha>.md`. Ese documento prevalece; el del 11-09 prevalece sobre el del 10-30.
3. Los ids originales se conservan. Si un id choca con otro del repo, aparece como «id de cuestionario» con la aclaración.
4. Las preguntas se redactan en español sencillo y a las personas se les nombra por su puesto (director 1, director 2, asistente de dirección, jefa de producción, mensajero), nunca por nombre.
5. Cada pregunta abierta lleva prioridad: **P1** necesaria para arrancar el ERP (captura de órdenes, producción diaria, cobro o inventario mínimo), **P2** mejora después del arranque, **P3** deseable. Una pregunta por fila; si varias piden lo mismo se fusionan y los ids fusionados quedan en «Relacionadas». No va al laboratorio lo ya decidido, lo técnico ni lo que llega mejor en archivo (eso va a «Decide David», a «Ya resuelto» o a las entregas de Arranque). Poda del 2026-11-10 aplicada a Producción, Inventario, Finanzas, Logística y Operación.

## Cuestionarios web vigentes

| Área | Estado | Nota |
|---|---|---|
| Arranque | Sin cuestionario: se borró el 2026-11-10 por orden de David (sus 3 preguntas ya están contestadas). Lo que el laboratorio debe mandar está en «Entregas del laboratorio», https://claude.ai/artifact/RAJdLA2uRqwVMrUL8n5MYT | 2026-11-10 |
| Captura | sin cuestionario (nada abierto para el laboratorio) | |
| Producción | https://claude.ai/artifact/PpfJ2138kTs9q7azifWX66 (20 abiertas) | Generado el 2026-11-10 |
| Inventario | https://claude.ai/artifact/AGjb3vfE7YjJHJCgmLccWM (16) | Generado el 2026-11-10 |
| Finanzas | sin cuestionario (nada abierto para el laboratorio) | |
| Logística | https://claude.ai/artifact/Cojf1sAbJHAx3wKfikdP1U (2) | Generado el 2026-11-10 |
| Operación | https://claude.ai/artifact/SJN314JyJvt99iisQzCwAA (2) | Generado el 2026-11-10 |
| Plataforma | sin cuestionario (nada abierto para el laboratorio) | |
| Barras | https://claude.ai/artifact/WkLgVoQM5HwrYcyBzFPu4P (12) | Generado el 2026-11-10 |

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
| 3.3-01 | Una foto de la etiqueta de cada material (caducidad o fabricación más vida útil, no congelar, temperatura y humedad) | Laboratorio · 3.3-01 |
| SUP-3, SUP-4, SUP-12 (+REC-01 a REC-14, X8) | Consumo medido por producto, de una o varias órdenes reales pesadas en el piloto: gramos o mililitros de maquillaje, glaseado, cemento, primer, aleación, cera con bebederos, polímero, monómero, dientes, yeso; piezas por cilindro de colado, por disco de zirconia según espesor y tipo de trabajo, y por disco de PMMA, cera o CoCr presinterizado; gramos por capa de cerámica. Mientras tanto el sistema usa las referencias | Laboratorio · REC-01 a REC-14; SUP-3; SUP-4; SUP-12; X8 |

### Ya resuelto

| id | Qué se decidió | Dónde consta | Estado |
|---|---|---|---|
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
| PRO-02 | P1 | **Áreas.** ¿Qué áreas de trabajo tienen y en qué orden pasa un caso por ellas? ¿Coordinación es un área? Sus hojas nombran un «Área de cerámica» y un «Área de ajuste, maquillaje y pulido»: ¿son dos áreas con personas distintas, o la cerámica (ajuste, maquillaje y estratificado de zirconio y disilicato, y montaje de porcelana sobre metal) se hace en un solo lugar? ¿Quién es responsable de Cerámica? | Hoy el portal tiene 11 estaciones (10 más Cerámica); Colado quedó desactivada. El colado y la recuperación del metal ya quedaron en Ajuste, porque la técnica de Ajuste hace todo el colado. Cerámica existe sin responsable. En la visita, el ajuste y maquillaje de zirconio lo hacían las técnicas de cerámica y revisaba el encargado de calidad. Falta el orden real. | **A** Dejar las 10 áreas actuales y Cerámica aparte (propuesta); **B** Agregar áreas propias (Coordinación, Metal, Porcelana); **C** Cerámica es la misma área que Ajuste | PRO-03, PRO-30, PRO-61 | PL·PRO-02; PL·PRO-61 |
| PRO-20 | P1 | **Captura de la orden.** Para aprobar una orden, ¿qué datos deben venir sí o sí en cada tipo de trabajo: Fija, Removible, Implante y Barras (color en coronas, arcada en totales, plataforma en implantes…)? Los de las barras se piden aparte en BAR-11. | Verificado: no hay validación de datos obligatorios por producto; la orden se aprueba sin comprobarlos. | **A** Pedir un conjunto mínimo para todos; **B** Lista de datos obligatorios por producto (propuesta) | PRO-05, PRO-33, PRO-04, BAR-11 | PL·PRO-20 |
| PRO-17 | P1 | **Pruebas del dentista.** (a) ¿A qué paso regresa cada resultado de una prueba (aprobada, con cambios, rechazada)? (b) Si Recepción no está, ¿quién anota la respuesta del dentista? (c) ¿Qué dentistas no usarán el portal (con el portal solo él acepta o rechaza)? (d) ¿Cuántos días suele tener el dentista la prueba? | En el código no existe un estado «en prueba»: la prueba viaja con Logística y Recepción anota el resultado. Sus hojas ya dicen: sin cambios, sigue al área siguiente; con cambios, vuelve a Diseño y se reimprime (metal); la prueba sale por Logística como una entrega normal y, al regresar, pasa por Recepción y sigue en el área siguiente (Cerámica o Placas). Se modeló como una sola ruta (Control de calidad de la prueba, regreso por Recepción, área siguiente) y la prueba queda registrada en la orden. Falta a qué paso regresa una prueba rechazada, quién anota, qué dentistas no usarán el portal y los días. Si la fecha de entrega se detiene durante la prueba lo decide David (CAP-01). | **A** Regreso fijo por resultado (propuesta); **B** El responsable elige el paso de regreso cada vez; **C** Sale y regresa de otra forma (indíquela) | PRO-31, PRO-56, PRO-45, DEC-CAP-47 | PL·PRO-17; PD·D-RUT-04; DG·CAP-01; PL·PRO-63 |
| PRO-08 | P2 | **Plazos y calendario (lo que falta).** (b) ¿Desde cuántas horas antes del compromiso es «en riesgo»? (c) ¿Los sábados y los días feriados cuentan para la fecha de entrega? (d) ¿Interrumpen trabajos a la mitad y quieren registrar la pausa? | El calendario usa una jornada configurable (turno de 9.5 h con 8.5 h efectivas, N9; los dos turnos, de 8:00 a 18:30 y de 9:00 a 19:30, ya constan en 11-09 §7), de lunes a viernes, con los feriados de la ley laboral, sin pausas ni turnos de capacidad. Los plazos por línea ya están decididos (5/7/10 días). | **A** Aceptar el calendario actual (lunes a viernes, feriados de ley, sin pausas) (propuesta); **B** El laboratorio da su propio calendario y reglas | PRO-24, PRO-10, PRO-15; plazos ya decididos 5/7/10 (Ya resuelto) | PL·PRO-08; PL·PRO-24 |
| PRO-38 | P1 | **Dispositivos en las estaciones.** (a) ¿Cuántas tablets o computadoras habrá y en qué área va cada una? (b) ¿Qué tipo de tablet usarán y cómo leen el gafete: lector de código, cámara o se teclea? (c) ¿Cada técnico tiene gafete con código y quién los entrega? ¿Se comparte la tablet entre varios técnicos de un turno? (d) ¿Hay wifi estable en todas las estaciones? | Cada tablet se liga a una estación y el técnico se identifica con su gafete. La lectura con cámara solo funciona en Chrome sobre Android; con lector funciona en cualquiera. El PIN (4 a 8 dígitos) se exige solo si el código se teclea a mano. No hay modo sin conexión: sin red el escáner no registra. | **A** Una tablet por área con lector y wifi en todas (propuesta); **B** Computadora compartida y se teclea el código; **C** Hay zonas sin wifi (habría que cubrirlas) | PRO-39, ESC-B2, ESC-B4 | PL·PRO-38; PL·PRO-39; Estaciones con escáner · B2, B4 |
| ESC-A1 | P1 | **Quién registra el paso.** ¿Quién escanea en cada estación: el técnico que hace el paso o una persona por área? ¿Se anota quién hizo cada paso al completarlo en el tablero o después en Destajo? ¿Quién lo revisa antes de pagar? | El escáner identifica al técnico por gafete. La API ya acepta anotar quién participó al completar un paso, pero ni el tablero ni el escáner lo piden; hoy se registra después en Destajo (Coordinación). | **A** El técnico escanea su paso y se anota al completar; pagable tras revisión (propuesta); **B** Una persona por área escanea; **C** Se anota después en Destajo, como hoy | D-DES-08, DES-13, DES-04 | Estaciones con escáner · A1; PD·D-DES-08; PL·DES-13 |
| CAL-06 | P1 | **Rechazos y regresos de Calidad.** (a) ¿Cómo clasifican los rechazos (categorías)? (b) ¿Por qué regresa un trabajo a un paso anterior? Lista de causas por paso (al menos Diseño y Fresado): ¿quién registra el motivo y a quién avisa? (c) Cuando un modelo viene con burbujas o rotura y regresa a Recepción y a Dados: ¿quién decide, cuántas veces pasa a la semana y quién avisa al dentista? (d) ¿Por qué se gasta más material de lo previsto? | Datos de ejemplo, no del laboratorio: 4 causas de regreso (ya hay respuesta parcial: regresos por fractura e indicación no respetada; falta la lista completa), cinco categorías de rechazo (ajuste, oclusión, estética, material e identificación) y cuatro motivos de consumo extra; sin elegir un motivo no se registra el consumo extra. El regreso de un modelo se elige a mano en el tablero y no hay registro de repetición. | **A** Listas cortas generales; **B** Listas por paso (propuesta); **C** Además, registro de repetición del modelo | CAL-07, CAL-08, PRO-50, CAL-09, PRO-49 | PL·CAL-06; PL·CAL-07; PL·CAL-08; PL·PRO-50 |
| PRO-19 | P2 | **Rutas alternas.** Para cada producto, ¿hay otras rutas válidas para fabricarlo? (a) Metal: su hoja 3 dice que la corona de metal cerámico se hace con impresión de metal y que la incrustación de metal cerámico y el NPG se cuelan. ¿Alguna vez cuelan una corona de metal cerámico, o siempre se imprime? ¿Alguna vez imprimen NPG? (b) Si los modelos de yeso no vienen corridos se hacen Dados al inicio; si llega STL, pasa de Recepción a Escaneo y se imprimen modelos de resina: ¿qué tan seguido pasa cada caso (de cada 10 trabajos)? Con STL, ¿se salta la Delimitación y los Dados? ¿Quién imprime los modelos de resina? (c) ¿Cuándo se usa cada ruta y quién decide al revisar la orden? | Ninguna ruta alterna declarada en dev; en la rama metal-ruta, Metal-Porcelana trae 4 alternas automáticas. La ruta de metal se deduce del producto y solo se pregunta por excepciones (PRO-57). El caso de yeso o STL quedó como nota en cada ruta, no como paso, porque el tablero obliga a pasar por todos los pasos. | **A** Una sola ruta por producto y lo demás como nota (raro); **B** Declarar rutas alternas o pasos donde existan (propuesta) | PRO-14, PRO-57, PRO-43 | PL·PRO-19; PL·PRO-66; PL·PRO-64 |
| PRO-15 | P2 | **Hornos y esperas.** En el sinterizado y otros pasos de horno, ¿la pieza solo espera en la máquina? ¿Se hornean varias juntas? ¿Algún producto tiene partes que se hacen a la vez en áreas distintas y luego se unen? ¿Cuántas piezas caben por carga, quién decide cuándo se enciende, quién descarga y cuántos hornos hay? | Hoy el sinterizado de zirconio tarda de 7 a 7.5 horas y el horno se llena para trabajar de noche. El sistema lo cuenta en serie, como si fuera tiempo de una persona. | **A** Contar la espera de horno como paso de máquina (propuesta); **B** Seguir contándolo como paso normal | PRO-16, PRO-24 | PL·PRO-15; PD·D-RUT-03 |
| PRO-65 | P2 | **Removibles y Placas.** En Removibles y Placas el trabajo se procesa según la prueba: esqueleto y rodillos, dientes, terminado. (a) ¿En qué orden pasan las órdenes de Placas y quién las recibe? (b) ¿Cada una de esas pruebas sale al dentista y regresa (varias idas y vueltas en la misma orden), o se entregan juntas? (c) ¿Los dos «Diseño» de Removibles (en modelo de yeso y digital) los hace la misma persona? | La ruta de Removible tiene una sola salida a prueba (esqueleto) y después Placas con todo lo demás. Ya se sabe por sus hojas: dos etapas separadas, las pruebas van y vuelven de la clínica y «tadillo» es «rodillos». | **A** Varias idas y vueltas, cada prueba un paso separado (propuesta); **B** Una sola salida a prueba y un solo paso por bloque | PRO-31, PRO-63, PRO-34, PRO-17, PRO-30 | PL·PRO-65; PL·PRO-31 |
| PRO-56 | P2 | **Prueba del diseño.** Después del diseño hay dos caminos: si el dentista pide ver el diseño va a la clínica y si no va a Fresado. ¿Cómo se sabe en la orden que pidió verlo y quién lo envía y recibe la respuesta? | Hoy, si el dentista pide ver el diseño, aplica la mecánica de pruebas; no está definido si cuenta como una prueba. | **A** Contar como prueba (propuesta); **B** Revisión aparte sin detener la fecha | PRO-17 | PL·PRO-56 |
| PRO-60 | P2 | **Provisionales.** Las hojas del 31 de octubre no traen provisionales. ¿Siguen estos pasos: Recepción, Escaneo, Diseño, Dados, Fresado o impresión, Ajuste y pulido, Control de calidad, Logística y entrega? Si no, anote los pasos en orden. ¿Lleva Delimitación de modelos como las coronas? | (por verificar) Las semillas de `015_catalogo_flujo.js` solo ligan recetas de resina; la ruta de 8 pasos del portal no se confirmó. | **A** Los pasos están bien; **B** Los pasos cambiaron | PRO-33, TIE-04 | PL·PRO-60 |
| PRO-35 | P2 | **Entrega.** Sus hojas ya muestran que todas las líneas pasan por la misma Área de logística. Falta: ¿quién empaca y quién entrega? | Ya respondido: misma área para todas las líneas. Falta quién empaca y quién entrega. | **A** Misma área para todas las líneas (propuesta); **B** Áreas distintas por línea | PRO-32 | PL·PRO-35 |
| PRO-47 | P2 | **Articulado.** Cuando no se puede revisar la mordida con los modelos, piden «un día de articulado». ¿Quién decide, cuándo se pide, el día se cobra y queda anotado en la orden? | Administración puede cambiar la fecha con motivo y se avisa a la clínica; no existe el motivo «día de articulado». | **A** Motivo propio de cambio de fecha (propuesta); **B** Usar un motivo genérico | PRO-08 | PL·PRO-47 |
| PRO-40 | P2 | **Trabajos detenidos.** ¿Cuándo detienen un trabajo (falta material, espera de la clínica, avería, otra razón)? ¿Cuáles son los motivos habituales, quién puede detenerlo y quién liberarlo? ¿Hay un tiempo máximo de espera antes de avisar? | Hoy la espera existe, pero el motivo se escribe en texto libre, sin lista fija y sin plazo máximo antes de avisar. | **A** Lista de motivos y plazo (propuesta); **B** Texto libre como hoy | PRO-45 | PL·PRO-40 |
| PRO-34 | P2 | **Revisiones de Calidad.** Además de la inspección final: (a) la lámina de Removible dice «control de calidad en cada etapa»: ¿cada técnico revisa su propio paso al terminarlo, o hay inspecciones registradas por etapa? (b) ¿Hacen algún trabajo a la pieza después de la inspección final y se vuelve a inspeccionar? (c) La verificación de la «caja completa» de Coordinación, ¿es un paso formal? ¿Quién firma qué y qué pasa si falta un sello? | Solo se registra la inspección del área de Control de calidad. Sus hojas del 3 de noviembre dicen que Removibles tiene un Control de calidad por etapa (al terminar la prueba de esqueleto y al final). El sistema permite trabajar la pieza después de la inspección sin volver a inspeccionar, y la verificación de caja completa no existe como paso. | **A** Todo informal como hoy: autorrevisión, sin reinspección ni paso de caja completa; **B** Inspección registrada por etapa y reinspección obligatoria tras cualquier retoque; **C** B más paso formal de caja completa | PRO-18, CAL-13, CAL-01 | PL·PRO-34; PL·PRO-18; PD·D-RUT-07; PL·CAL-13 |
| CAL-12 | P2 | **Reclamos.** Si el dentista reclama tras una entrega con calidad aprobada, ¿registran el reclamo contra la inspección original y quién lo atiende? | Hoy no hay una práctica definida para esto en el sistema; solo se cubren los regresos físicos de piezas. | **A** Atiende Recepción, sin registro formal; **B** Registrar reclamo ligado al trabajo (propuesta) | LOG-17, LOG-04 | PL·CAL-12 |
| D-DES-02 | P2 | **Pago al ayudante.** (a) ¿El ayudante cobra un porcentaje de lo que vale el paso o su propia tarifa? ¿Qué porcentaje? (b) Si dos técnicos hacen el mismo paso, ¿cómo se reparte el pago? | Se reparte por porcentaje (30 % de ejemplo); el responsable recibe el resto. Existe una tarifa de ayudante, pero no se usa en el cálculo. «Trabajo compartido» 50/50 solo por enfermedad, con avance confirmado por la jefa de producción (11-09 §7). | **A** Porcentaje del monto del paso (propuesta); **B** Tarifa propia de ayudante; **C** 50/50 entre los dos técnicos; **D** El responsable decide el reparto | DES-03, DES-06, ESC-F2 | PD·D-DES-02; PL·DES-03; Estaciones con escáner · F2 |
| PRO-45 | P3 | **Pantalla del tablero.** ¿Lo verán en pantalla grande, en tablets o en la computadora? ¿Qué quieren ver de un vistazo? ¿Quién lo mira y cada cuánto? | Hoy cada tarjeta muestra «Paso N/M · estación» y hay filtros por línea de trabajo. | **A** Pantalla grande de vistazo (propuesta); **B** Consulta individual en tablet o computadora | PRO-36 | PL·PRO-45 |

**Referencias de la visita para precargar la hoja de tiempos (entrega TIE-01 a TIE-10 en Arranque).** Se ofrecen para confirmar o corregir, no son datos del laboratorio ya validados. Fresado: zirconio unos 20 min por unidad, puente de 3 unidades 30 min, de 6 unidades 1 h a 1 h 30; horno de sinterizado de 7 a 7.5 h; cera de metal colado unos 8 min. Metal: el horno de la impresora de metal tarda unas 2 h; revestimiento fragua 25 min; horno y colado unas 2 h 30 min; el cubilete se enfría 1 h antes de recuperar el metal. Cerámica: montaje de cerámica alrededor de 1 h 30 min. Ajuste: peinado del metal unas 2 h. El tiempo con el dentista no se anota. Si el trabajo no sale a prueba de metal se saltan los dos pasos de la prueba. En Implantes ya hay tiempos del memo; Fresado y el ajuste del paso 10 dependen del material (zirconio, disilicato, titanio).

### Ya resuelto

| id | Qué se decidió | Dónde consta | Estado |
|---|---|---|---|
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
| INV-01 | P1 | **Almacenes y ubicaciones.** (a) ¿Qué áreas físicas de guardado tienen y dónde queda el material que espera la revisión de Calidad (cuarentena)? (b) ¿Cómo identifican estantes, niveles, refrigeradores y gavetas? (c) ¿El laboratorio tiene más de una sede? Si sí: ¿mueven material entre almacenes o sedes, uno surte a otro y cuánto tarda el traslado? | Los 4 almacenes de la semilla y las 10 ubicaciones (A-01-03, REF-01 «Refrigerador 2–8 °C»…) son ejemplos. El traspaso es instantáneo: el material sale de un lugar y aparece en el otro al momento; no hay reabasto interno ni material «en tránsito». | **A** Los 4 almacenes y los códigos de pasillo-estante-nivel del ejemplo (propuesta); **B** Menos áreas, cuarentena como zona dentro de la bodega y nombres descriptivos sin código | INV-02, INV-26, INV-27 | Laboratorio · INV-01; Laboratorio · INV-02; Laboratorio · INV-26 |
| INV-11 | P1 | **Valuación.** ¿Cómo valúan el inventario: costo promedio, costo estándar o costo por lote? | La semilla trae promedio ponderado; sin método elegido, la API responde 409 `CONFIGURACION_PENDIENTE`. | **A** Costo promedio ponderado (propuesta); **B** Costo por lote | INV-06 | Laboratorio · INV-11; DG·FIN-07 |
| INV-25 | P1 | **Quién hace qué en el almacén.** (a) ¿Quién registra recepciones, mermas y conteos? (b) ¿Quién puede corregir una captura equivocada? (c) ¿Quién aprueba los ajustes de un conteo? (Ya está decidido que no lo aprueba quien contó, AUD-09; falta quién.) | Propuesta: el permiso de ajuste lo tiene Almacén. Depende de los roles de N5 (director, asistente de dirección, jefa de producción). | **A** Almacén registra y corrige (propuesta); **B** Almacén registra y Administración corrige y aprueba conteos (propuesta) | INV-15, INV-36, INV-28 | Laboratorio · INV-25; Laboratorio · INV-15 |
| INV-49 | P1 | **Material surtido de un trabajo que ya se entregó.** Cuando se entrega un trabajo y en producción quedó material surtido que nadie registró como usado: (a) ¿normalmente se usó todo o sobra y se regresa? (b) ¿quién lo aclara y en cuánto tiempo? (c) ¿se puede entregar el trabajo antes de aclararlo? | La entrega cancela solo lo que estaba por surtir. Lo surtido queda en Inventarios › Material entregado con aviso a Almacén, que lo declara usado, perdido (con motivo) o devuelto. Mientras no lo aclare, la auditoría lo marca. | **A** Se entrega y Almacén lo aclara después, como hoy (propuesta); **B** No se entrega hasta aclararlo; **C** Al entregar, lo surtido se da por usado | INV-18, INV-25 | Jornada 26k 2026-11-19 §12.8 |
| REC-01 | P1 | **Recetas de fija (zirconio, disilicato, carillas, inlay).** ¿Cuál es la técnica de cada producto? (a) Corona de zirconio: disco precoloreado o blanco con colorante, marca y espesor. (b) Puentes: hasta cuántas unidades hacen y cuántas unidades salen por disco. (c) Carilla: prensada, estratificada, inyectada o fresada, y qué marca. (d) Inlay: qué composite. | Ejemplos de la base de desarrollo, por categoría y no por producto (la instalación real no trae recetas): 1 disco + 0.2 ml de colorante por corona; 1 disco por unidad de puente; 2 g de porcelana opaca por carilla; 2 g de resina por inlay. Hay además una referencia investigada (con su nivel de confianza) como punto de partida; nada está confirmado por el laboratorio. La técnica de cada receta es una inferencia del sistema; la carilla supone disilicato inyectado sin paso de inyección en las rutas. | **A** Usar la referencia del sistema y ajustar con el uso; **B** Otra técnica o rendimiento en algún producto (indique cuál) | REC-02, REC-05, REC-06, SUP-6, X1, X4, SUP-16 | Laboratorio · REC-01; REC-02; REC-05; REC-06; SUP-6; X4 |
| REC-03 | P1 | **Recetas de metal-porcelana.** (a) ¿Qué aleación usan en cada tipo de trabajo (níquel-cromo o cromo-cobalto, con o sin berilio) y qué marca? (b) ¿Qué sistema cerámico, qué cilindro y líquido de revestimiento? (c) ¿Qué capas aplican (opaquer, dentina, esmalte) y cómo hacen el glaseado (natural en horno, pasta o polvo)? (d) ¿Cuánto pesa la cera con bebederos de un puente de 3? ¿Reciclan botones y bebederos? | Ejemplos de dev: 3 g de CoCr + 6 g de porcelana opaca por corona; 5 g de CoCr + 10 g de porcelana opaca por puente de 3, con una sola aleación (semilla). En metal-ruta (solo en rama) la captura incluye aleación y metal. Referencia investigada: 0.26 g de opaquer, 1.09 g de dentina y 0.45 g de esmalte; 13 g por corona y solo metal nuevo (rango publicado 4.6 a 13 g, confianza baja). Nada confirmado por el laboratorio. | **A** Usar la referencia del sistema y ajustar con el uso; **B** Dos aleaciones (NiCr y CoCr) y capas propias (propuesta); **C** Una sola aleación para todo | REC-04, X7, X8, SUP-3, X3 | Laboratorio · REC-03; REC-04; X7; X8 |
| INV-12 | P2 | **Umbrales de alerta.** (a) ¿Con cuántos días de anticipación quieren ver un lote «por caducar» y desde cuántos es urgente? (b) ¿Con cuántos días de consumo calculan para cuántos días alcanza un material y desde qué porcentaje del mínimo es crítico? (c) ¿Después de cuántos días sin avance sospechan que una orden aprobada se abandonó? | No hay valor de fábrica: solo la semilla `055_inventarios.js` trae 90 y 30 días, 30 días y 50 %, y 15 días. Inteligencia queda «configuración pendiente» si no hay valor. Un solo valor de caducidad sirve para Inventarios e Inteligencia (antes X12). | **A** Valores de la semilla: 90 y 30 días; 30 días y 50 %; 15 días (propuesta); **B** Más cortos: 60 y 15 días; 15 días y 30 %; 7 días | INV-14, INV-17, INV-13, INV-18, INV-08, X12 | Laboratorio · INV-12; INV-14; INV-17 |
| INV-18 | P2 | **Material devuelto o sobrante.** Por familia o por artículo: ¿qué revisan para volver a usar material devuelto o sobrante? ¿Entra a cuarentena? ¿Lo cuentan, lo pesan o lo miden en volumen? ¿Quién decide si se reutiliza, quién revisa técnicamente un consumo distinto del estimado y quién acepta esas diferencias? | Sin criterios: Calidad evalúa cada caso a mano. Propuesta de ejemplo: Calidad libera y revisa; Coordinación acepta. | **A** Todo pasa por cuarentena, Calidad libera y revisa y Coordinación acepta (propuesta); **B** Reglas por familia y un solo responsable | INV-01, INV-24, CAL-04, SUP-14 | Laboratorio · INV-18; PL·CAL-04 |
| INV-19 | P2 | **Mermas.** ¿Por qué se pierde material? (motivos de merma) | Trae: manipulación, caducidad, contaminación, error de mezclado, falla de equipo, rechazo de calidad y remanente de unidad abierta. | **A** Los 7 motivos del ejemplo (propuesta); **B** Agregar motivos propios | INV-25 | Laboratorio · INV-19 |
| INV-28 | P2 | **Conteos.** (a) ¿Cada cuánto cuentan el inventario y qué materiales cuentan más seguido? (b) ¿Qué diferencia (%) aceptan sin revisión? (c) ¿Cuentan sin ver la existencia esperada (conteo ciego)? | No hay calendario de conteos: se hacen cuando alguien decide. La semilla acepta 0 % de diferencia y no usa conteo ciego. Quién aprueba va en INV-25. | **A** Conteo por familia con frecuencia, tolerancia pequeña y conteo ciego (propuesta); **B** Conteo general anual o semestral con los valores de ejemplo | INV-15, INV-25, INV-09, INV-35 | Laboratorio · INV-28; Laboratorio · INV-15 |
| SUP-1 | P2 | **Unidad de cobro y producción.** ¿Cobran y producen con esta unidad: fija por pieza (un puente de 3 = 3), removible por arcada, corona sobre implante por corona, y barra e híbrida por arcada? | Las recetas de referencia suponen esa unidad. La lista de precios del laboratorio (PRO-01) cobra el removible por unilateral y bilateral. | **A** La unidad de la referencia; **B** Otra unidad en alguna familia (indique cuál) | X1, SUP-2 | Laboratorio · SUP-1 |
| SUP-10 | P2 | **Pasos sin estación clara.** (a) ¿Qué materiales y qué estación usa cada paso que hoy no tiene estación clara (inyección, estratificado, duplicado, retenedores, cementado, modelos)? (b) Para los pasos de Ajuste, Dados y Placas, ¿qué materiales y consumibles gasta cada uno (yeso, cera, acrílico, tornillos, discos) y cuáles quieren descontar? | Hay 10 estaciones cargadas (Recepción, Ajuste, Dados, Escaneo, Diseño, Fresado e impresión, Terminado y maquillaje, Placas, Control de calidad, Logística y entrega); faltan ubicar estos pasos. Las rutas nuevas no tienen recetas. | **A** Asignarlos a las estaciones existentes y descontar solo los materiales principales; **B** Crear estaciones nuevas y descontar todo lo que se usa | SUP-22, SUP-11, PRO-02 | Laboratorio · SUP-10; Laboratorio · SUP-22 |
| SUP-14 | P2 | **Pesar y medir.** (a) ¿Qué materiales se pesan y cuáles se miden por volumen? ¿Cuál es su equivalencia (contenido por frasco, tara del envase)? (b) ¿Tienen báscula u otros instrumentos de medición, o anotan a mano? (c) ¿Pueden medir su consumo real de cerámica, aleación y acrílico? | Solo existe la conversión a la presentación de compra. Las mediciones se capturan a mano. En las recetas se tomó el valor de mayor consumo publicado, para no subestimar. | **A** Pesan polvos y sólidos, miden líquidos, con báscula y anotan a mano (propuesta); **B** Cuentan piezas o frascos completos y usan el valor publicado; **C** Tienen instrumentos que podrían conectarse | SUP-7, SUP-21, INV-18, SUP-15 | Laboratorio · SUP-14; SUP-7; SUP-21 |
| REC-07 | P2 | **Recetas de removibles, esqueléticos, flexibles y rebases.** (a) Prótesis total y parcial: ¿qué técnica (rodillo, enfilado, prueba, mufla, termocurable)? ¿Los dientes de las parciales los anotan por orden o usan un promedio, y los sobrantes de la tablilla regresan a existencia? (b) Retenedores: ¿forjados o preformados y cuántos por prótesis? (c) Esquelético: ¿qué marca de CoCr, revestimiento y líquido, y cómo duplican (silicona o agar)? ¿Cuelan en el laboratorio? (d) Flexibles: ¿inyectan nylon en el laboratorio, con qué marca y tamaño de cartucho? (e) Rebase: ¿termocurable en mufla o autopolimerizable? | Ejemplos de dev, por categoría y no por producto (la instalación real no trae recetas): 20 g de resina por arcada, 12 g de resina con retenedores, 8 g de CoCr por esquelético, 6 g de resina por rebase, 10 g de resina por flexible. Referencia investigada (con su nivel de confianza); nada confirmado. El ejemplo del esquelético usa la ruta de la prótesis total, sin duplicado ni colado; la investigación supone colado de CoCr. Los dientes varían por caso y la receta no lleva cantidad; no se maneja el sobrante de tablilla. El laboratorio dijo que todo se hace dentro y nada se manda a otro taller (11-09 §5), por eso se asume que el colado y la inyección son en casa. | **A** Usar la referencia del sistema y ajustar con el uso; **B** Otra técnica en algún producto (indique cuál) | REC-08, REC-09, REC-10, REC-11, X3, X5, SUP-8 | Laboratorio · REC-07; REC-08; REC-09; REC-10; REC-11; X3; X5; SUP-8 |
| REC-13 | P2 | **Recetas de implantes (barras, híbridas, coronas sobre implante).** (a) Barra: ¿la fresan en el laboratorio (de un disco de titanio), la cuelan o la compran hecha, y a quién? (b) Híbrida: ¿colada, fresada comprada o híbrida de zirconia, y cuántos dientes ponen? (c) ¿Cuántos implantes lleva normalmente una barra o una híbrida y lo anotan en cada orden? (d) ¿Hacen modelo preliminar y modelo maestro, o un modelo impreso? (e) Corona sobre implante: ¿zirconia pegada a Ti-base atornillada o cementada sobre pilar, y hay prueba en boca? (f) ¿Quién compra Ti-base, tornillos, análogos, pilares multi-unit, scan bodies y clips: el laboratorio o la clínica? | Ejemplos de dev, por categoría: corona sobre implante 1 disco + 1 tornillo; barra 8 g de CoCr + 4 tornillos; híbrida 25 g de resina + 4 tornillos. La referencia supone 4 implantes por arcada (el número no se captura en la orden) y 2 modelos, es decir 8 réplicas de análogo. Sin fuente sobre quién compra los componentes: la receta los reserva siempre del almacén del laboratorio, y el laboratorio no custodia material de clientes. Referencia investigada: disco de titanio o barra comprada. | **A** Usar la referencia del sistema y ajustar con el uso; **B** Otra técnica o compra en algún producto (indique cuál); **C** Los componentes los manda la clínica | REC-12, REC-14, X2, SUP-2, SUP-5, SUP-9, SUP-20, INV-23 | Laboratorio · REC-12; REC-13; REC-14; X2; SUP-2; SUP-5; SUP-9; SUP-20 |
| INV-39 | P3 | **Códigos y ubicación exacta.** (a) ¿Sus materiales traen código de barras o QR? ¿Los leerían con el celular? ¿Imprimen etiquetas? (b) ¿Necesitan saber en qué anaquel o gaveta está cada material, con su cantidad? | Sin lectura con cámara ni etiquetas de materiales. Para gafetes y etiquetas del escáner ya está decidido QR (David, 2026-11-03). La ubicación por lote existe; falta la cantidad por ubicación. | **A** Sin códigos y solo ubicación; **B** Leer con celular, imprimir etiquetas y ubicación con existencia | INV-41, INV-35 | Laboratorio · INV-39; Laboratorio · INV-41 |
| SUP-18 | P3 | **Materiales especiales.** ¿Algún material (a) sirve solo en cierta fresadora u horno, (b) es una resina o líquido que caduca al poco tiempo de abierto (en cuántos días), o (c) es una herramienta con vida útil, como las fresas (¿cuentan los usos de cada una?)? | No existe lo de (a) ni (b). Hay vida útil de equipos (`useful_life_years`), pero no de fresas ni herramientas consumibles. | **A** No: rige la fecha del envase y las fresas se cambian cuando se nota; **B** Sí, hay algunos (indique cuáles y cuántos días) | SUP-17, SUP-19, SUP-11, X12, INV-22 | Laboratorio · SUP-17; SUP-18; SUP-19 |

### Ya resuelto

| id | Qué se decidió | Dónde consta | Estado |
|---|---|---|---|
| D4 | A: «Solo cancelar, como hoy» | 10-30 §3 | hecho |
| D5 | Cómo se marcan los artículos | 10-30 §3 | por construir |
| D6 | Depende de N5 | 10-30 §3; 11-09 §12 | por construir |
| D10, D12, D13, D14, D21, D22, D25 | Decididas (D10, D12, D13 y D14 sustituyen a los FIN-13 a FIN-16 viejos del cuestionario) | 10-30 §3 | por construir |
| D19, D23 | Como hoy | 10-30 §3 | hecho |
| INV-24 | Construido (D8) | 10-30 §3 | hecho |
| REC-15, REC-16, REC-17, X6, X11 | No aplican (migración 218) | 10-30 §3 | no aplica |
| INV-16 | Informativo: las compras se aprueban por los directores (sin suplentes, 11-09 §5), el aprobador de otra persona ya está decidido y la tolerancia de recepción es 0 %, un solo porcentaje general. Avísenos si aceptan un pequeño excedente o si solo las compras grandes se aprueban (el criterio sale del archivo COM-03). | Laboratorio · INV-16; 11-09 §5 | informativo |
| INV-22, INV-23 | Informativo: hoy el material se rastrea solo por lote (sin disco por disco ni número de serie; D5 ya definió piezas enteras) y la atribución de unidades abiertas ya está construida (INV-24). Avísenos si necesitan identificar disco por disco o algún artículo con número de serie. | Laboratorio · INV-22; INV-23 | informativo |
| INV-26 (traslado) | Informativo: el traspaso entre almacenes es instantáneo. Si hay más de una sede se pregunta en INV-01. | Laboratorio · INV-26 | informativo |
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
| LOG-03 + LOG-04 (ids de cuestionario; no confundir con LOG-03 y LOG-04 del repo) | P2 | **Devoluciones.** ¿A dónde van las devoluciones: el paquete que regresa porque el doctor no está o debe dinero y la pieza que el dentista rechaza al entregarla? ¿Se registra como «Resguardo» con causa, intentos y tiempo, y el rechazo clínico abre un caso de Calidad? Distinguir «no entregado» de «rechazo clínico». | El envío vuelve a «abierto» como uno recién armado; sin estado de resguardo, intentos ni tiempo. Las causas no están en el catálogo. Al registrar el rechazo no se abre ningún caso de Calidad; Calidad solo muestra rechazos de inspección interna. | **A** Crear el estado «Resguardo» y vincular el rechazo clínico con un caso de Calidad (propuesta); **B** Volver a «abierto» con una nota y mantener separados el rechazo | LOG-03, LOG-04, LOG-17, CAL-12 | DG·LOG-03; DG·LOG-04 |
| LOG-07 (id de cuestionario; no confundir con LOG-07 del repo) | P2 | **Aviso de paquete sin salir.** ¿Cuántas horas puede estar un paquete sellado sin salir antes de avisar? | Hay 5 umbrales en `ajustes/logistica.js:40-45` y ninguno cubre «paquete listo sin salir». Sin números aparece el aviso de alertas no configuradas. | **A** Definir un tiempo máximo y activar el aviso (propuesta); **B** No avisar por ahora | — | DG·LOG-07 |

### Ya resuelto

| id | Qué se decidió | Dónde consta | Estado |
|---|---|---|---|
| LOG-02 | Decidido (HR-3) | ERP-DECISIONES-PENDIENTES.md | hecho |
| LOG-06 | Reabrir la conciliación de efectivo (`reabrirConciliacionEfectivo`, `comandos-caja.js`, con pruebas) | dev | hecho |
| Doble registro del efectivo del mensajero | N4/N5 | 11-09 §6, §12 | por construir |
| LOG-01 | Quién corrige un envío en ruta lo decide David (ver «Decide David»); no va al laboratorio | DG·LOG-01 | por decidir |
| LOG-05 | Se une con ESC-C4 en Operación | DG·LOG-05 | fusionada |
| LOG-03, LOG-04 | Unidas en una sola pregunta, «a dónde van las devoluciones» (David, 2026-11-10); fila abierta arriba | David, 2026-11-10 | fusionada |

Son 2 abiertas (LOG-03 + LOG-04 y LOG-07). Quién corrige un envío en ruta (LOG-01) lo decide David y sigue sin respuesta.

---

## 7. Operación

Revisión del 2026-11-10: de 7 a 3 abiertas (1 P1, 1 P2, 1 P3); con la decisión de David sobre el piloto (ESC-G1 a «Ya resuelto») quedan 2 (0 P1, 1 P2, 1 P3). ESC-G2 y ESC-G3 se fusionan en ESC-G1; ESC-C2 y ESC-C3 en ESC-C1; LOG-05 se une a ESC-C4. Los ids fusionados se conservan en «Relacionadas».

### Abiertas para el laboratorio

| id | Prioridad | Pregunta | Hoy (verificado contra dev) | Opciones | Relacionadas | Origen |
|---|---|---|---|---|---|---|
| ESC-C1 | P2 | **Etiquetas.** (a) ¿Qué impresora y qué rollo de etiquetas usarán? (b) ¿Dónde se pega la etiqueta y quién la imprime? (c) Si una caja lleva varios trabajos, ¿una etiqueta por caja o por trabajo? | La etiqueta sale en 50 x 25 mm (`etiquetaUnidad.js`). Lo demás, sin definir. | **A** Una por caja; **B** Una por trabajo; (impresora, rollo y lugar: respuesta abierta) | ESC-C2, ESC-C3, LOG-05 | Estaciones con escáner · C1, C2, C3 |
| ESC-C4 | P3 | **Colores por día y por ruta.** ¿Qué color lleva cada día de entrega (lunes naranja, martes rosa, miércoles azul cielo, jueves verde, viernes morado) y cómo se marca la etiqueta por ruta? | La etiqueta del paquete se ve en pantalla (folio, destino y ventana; `etiquetaUnidad.js`, 50 x 25 mm) sin color por día ni por ruta. No imprime directo. La fuente de esos colores no está en el repo. | **A** Construir color por día y etiqueta por ruta (propuesta); **B** Dejarlo en papel | LOG-05, LOG-21, ESC-C1 | Estaciones con escáner · C4; DG·LOG-05 |

### Ya resuelto

| id | Qué se decidió | Dónde consta | Estado |
|---|---|---|---|
| ESC-G1 | El escáner se prueba al final, cuando ya pasaron todas las demás pruebas; es un piloto aparte del de Diseño (HR-5) (David, 2026-11-10). Técnico, acompañante y fecha se fijan cuando llegue ese momento. Relacionadas: ESC-G2, ESC-G3 | David, 2026-11-10 | por construir |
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
| BAR-05 | P2 | **Barra metálica con acrílico ($8,300).** ¿Es la misma que «titanio + acrílico» del flujo de PF2/PF3? Si no lo es, ¿cuál es su recorrido? | Ningún producto de la lista debe quedar sin recorrido. | **A** Sí, es la misma (propuesta); **B** No, es otra; su recorrido va en el comentario | PRO-04 | Revisado el 2026-11-10 contra el flujo de Barras |
| BAR-06 | P2 | **Pasos repetidos en la removible.** El terminado de la barra removible repite escaneo, diseño, fresado y ajuste dos veces. ¿La primera vuelta es la barra de titanio y la segunda la estructura de cromo? | Cada vuelta debe decir qué pieza se hace, para que el escáner de la estación no la confunda. | **A** Sí: primero la barra de titanio, después la estructura de cromo (propuesta); **B** No, les explicamos qué es cada vuelta | PRO-04 | Revisado el 2026-11-10 contra el flujo de Barras |
| BAR-07 | P2 | **Segunda prueba en PF2/PF3.** ¿Con titanio + acrílico siempre va la prueba de dientes, y con zirconia siempre la de resina? ¿Puede un caso llevar las dos o repetir una? | El sistema admite hasta 3 pruebas por trabajo. | **A** Sí, el material decide la prueba y es una sola (propuesta); **B** No siempre; les explicamos los casos | PRO-04 | Revisado el 2026-11-10 contra el flujo de Barras |
| BAR-08 | P2 | **Fresado de titanio.** ¿El titanio se fresa en el laboratorio o se manda fuera? Si va fuera, ¿cuántos días suele tardar? | El flujo tiene un solo paso de «Fresado». | **A** Se fresa en el laboratorio (propuesta); **B** Se manda fuera; los días van en el comentario | PRO-04 | Revisado el 2026-11-10 contra el flujo de Barras |
| BAR-09 | P1 | **Barra o sobre implante.** ¿Cuándo un trabajo sobre implantes es barra (All on X) y cuándo es «Sobre implante»? Por ejemplo, un puente atornillado de 3 o 4 piezas sobre 2 implantes. | Hay dos grupos de implantes en el flujo, sin una regla para elegir. | **A** Es barra solo cuando es All on X, arcada completa (propuesta); **B** Otra regla; escríbala en el comentario | PRO-04; PRO-33 | Revisado el 2026-11-10 contra el flujo de Barras |
| BAR-10 | P1 | **Plazo de una barra.** ¿Cuántos días hábiles tarda una barra de la recepción a la entrega, sin contar los días en prueba con el dentista? Si puede, ponga en el comentario el tiempo aproximado de cada paso. | Hoy los plazos de fábrica por línea son de 5, 7 y 10 días; Barras no tiene plazo. | **A** Más de 10 días hábiles: el número va en el comentario (propuesta); **B** 10 días hábiles o menos: el número va en el comentario | PRO-04; PRO-08 | Revisado el 2026-11-10 contra el flujo de Barras |
| BAR-11 | P1 | **Datos obligatorios de una barra.** Para aceptar la orden de una barra, ¿qué debe venir sí o sí? Por ejemplo: arcada, número de implantes, marca y plataforma, multiunit, PF1 o PF2/PF3, material, color de dientes y de encía, tipo de provisional, escaneo o modelo. | No hay validación de datos obligatorios por producto. | **A** Todos los del ejemplo (propuesta); **B** Solo algunos o hay otros: escríbalos en el comentario | PRO-20; PRO-04 | Revisado el 2026-11-10 contra el flujo de Barras |
| BAR-12 | P2 | **Estación de Cerámica en la zirconia.** En el terminado de zirconia, ¿qué hace Cerámica: maquillaje y glaseado o estratificado? ¿La encía rosa de PF2/PF3 se hace ahí? | El flujo no dice qué hace Cerámica en la barra. | **A** Maquillaje y glaseado, y ahí se hace la encía (propuesta); **B** Depende del caso; les explicamos en el comentario | PRO-04 | Revisado el 2026-11-10 contra el flujo de Barras |

### Ya resuelto

_Nada todavía._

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

Después de la poda del 2026-11-10 y de las decisiones de David del mismo día (plazos de PRO-08, ESC-G1 y la unión de LOG-03 con LOG-04). El mismo día se agregaron a Arranque COB-04 y ACC-05, seguimiento de C2/N2/I-1 y de N4/N5, y el laboratorio las contestó (11-09 §12; COB-04 (a) queda como C10).

| Área | Abiertas para el laboratorio | P1 | P2 | P3 | Antes |
|---|---|---|---|---|---|
| Arranque | 0 (las entregas de la tabla se piden en «Entregas del laboratorio») | 0 | 0 | 0 | 1 |
| Captura | 0 | 0 | 0 | 0 | 0 |
| Producción | 20 | 7 | 12 | 1 | 77 (73 del cuestionario más 4 del escáner) |
| Inventario | 16 | 5 | 9 | 2 | 80 |
| Finanzas | 0 | 0 | 0 | 0 | 3 |
| Logística | 2 | 0 | 2 | 0 | 5 |
| Operación | 2 | 0 | 1 | 1 | 7 |
| Plataforma | 0 | 0 | 0 | 0 | 0 |
| Barras | 12 | 7 | 5 | 0 | 0 (nuevas el 2026-11-10) |
| **Total** | **52** | **19** | **29** | **4** | **173** |
