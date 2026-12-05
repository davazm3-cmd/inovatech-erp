# Registro único de preguntas al laboratorio

Última actualización: 2026-11-30 (PPT-1..6: dudas abiertas de la transcripción del artefacto de pruebas, en `DECISIONES-RESPUESTAS-LABORATORIO-20261128-TRANSCRIPCION.md`). 2026-11-28 (PRO-67: qué se resta al pronóstico de la semana, discrepancia RP-24 que David mandó al levantamiento). 2026-11-27 (respuestas del laboratorio del 2026-11-23 al 2026-11-26 al artefacto «Entregas del laboratorio», en `DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md`; quedan 7 entregas pendientes). 2026-11-27 (BAR-11: datos de la orden de una barra, mensaje del laboratorio a David, en `DECISIONES-RESPUESTAS-LABORATORIO-20261127.md`). 2026-11-26 (respuestas del laboratorio del 2026-11-19 y 2026-11-23 a Barras, Inventario y LOG-07, en `DECISIONES-RESPUESTAS-LABORATORIO-20261123.md`; 10 dudas nuevas). 2026-11-19 (INV-49, material surtido de un trabajo entregado; C11, grupos de pago; antes 2026-11-10, con las 15 decisiones de David de ese día). Fuente: los 14 informes de auditoría del 2026-11-10 contra la rama `dev`.

## Qué es

Este archivo es la única lista de lo que falta preguntarle al laboratorio Inovatech para el ERP. Cada pregunta tiene una fila con su redacción corregida y lo que hoy hace el sistema, verificado contra `dev`.

**Regla de oro:** ninguna pregunta llega al laboratorio sin fila aquí. Los cuestionarios web se generan desde este archivo. Los artefactos viejos se retiraron el 2026-11-10 (ver el último apartado).

## Cómo se actualiza

1. Cuando llegan respuestas, la fila pasa de «Abiertas para el laboratorio» a «Ya resuelto» con la fecha.
2. La decisión se anota en `docs/DECISIONES-RESPUESTAS-LABORATORIO-<fecha>.md`. Ese documento prevalece; el del 11-09 prevalece sobre el del 10-30, y el del 11-27 sobre el del 11-23 en BAR-11.
   Si la fila era un pendiente de una discrepancia SPEC–código, el cierre también agrega su fila en `docs/DECISIONES-DISCREPANCIAS-SPEC.md` y ajusta la SPEC y el código en un PR (ese archivo, §Cierre).
3. Los ids originales se conservan. Si un id choca con otro del repo, aparece como «id de cuestionario» con la aclaración.
4. Las preguntas se redactan en español sencillo y a las personas se les nombra por su puesto (director 1, director 2, asistente de dirección, jefa de producción, mensajero), nunca por nombre.
5. Cada pregunta abierta lleva prioridad: **P1** necesaria para arrancar el ERP (captura de órdenes, producción diaria, cobro o inventario mínimo), **P2** mejora después del arranque, **P3** deseable. Una pregunta por fila; si varias piden lo mismo se fusionan y los ids fusionados quedan en «Relacionadas». No va al laboratorio lo ya decidido, lo técnico ni lo que llega mejor en archivo (eso va a «Decide David», a «Ya resuelto» o a las entregas de Arranque). Poda del 2026-11-10 aplicada a Producción, Inventario, Finanzas, Logística y Operación.
6. Lo que el laboratorio escribió en el comentario o en los incisos prevalece sobre la letra que eligió (David, 2026-11-26). Si la letra contradice lo escrito, manda lo escrito y no se abre una duda nueva. Solo se abre una duda cuando lo escrito no contesta lo que se preguntó o le falta un dato.
7. Las dudas abiertas las contesta el laboratorio, nadie más (David, 2026-11-26). Ninguna sesión las resuelve por su cuenta ni toma la opción «propuesta» como respuesta. Lo que depende de ellas no se construye: queda como «espera respuesta» o como configuración sin valor de fábrica. Cuando el laboratorio conteste, su respuesta pasa al repo con el procedimiento de AGENTS.md antes de construir nada, y manda sobre la SPEC, el código, las semillas y las pruebas.

## Cuestionarios web vigentes

| Área | Estado | Nota |
|---|---|---|
| Arranque | Sin cuestionario: se borró el 2026-11-10 por orden de David (sus 3 preguntas ya están contestadas). Lo que el laboratorio debe mandar está en «Entregas del laboratorio», https://claude.ai/artifact/RAJdLA2uRqwVMrUL8n5MYT | 2026-11-10 |
| Captura | falta cuestionario (PPT-1..6) | |
| Producción | https://claude.ai/artifact/PpfJ2138kTs9q7azifWX66 (15 abiertas; falta agregar PRO-67) | Revisado el 2026-11-19 |
| Inventario | https://claude.ai/artifact/AGjb3vfE7YjJHJCgmLccWM (7) | Contestado el 2026-11-19; regenerado el 2026-11-26 en `tools/cuestionarios/html/inventario.html`, por publicar sobre el mismo |
| Finanzas | sin cuestionario (nada abierto para el laboratorio) | |
| Logística | https://claude.ai/artifact/Cojf1sAbJHAx3wKfikdP1U (0) | Contestado el 2026-11-19; sin abiertas; regenerado el 2026-11-26 en `tools/cuestionarios/html/logistica.html`, por publicar sobre el mismo |
| Operación | sin cuestionario (nada abierto; el de SJN314JyJvt99iisQzCwAA se retira, David, 2026-11-19) | |
| Plataforma | sin cuestionario (nada abierto para el laboratorio) | |
| Barras | https://claude.ai/artifact/WkLgVoQM5HwrYcyBzFPu4P (4) | Contestado el 2026-11-23; regenerado el 2026-11-26 en `tools/cuestionarios/html/barras.html`, por publicar sobre el mismo |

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
| COB-06 | P1 | **Clientes con crédito y clientes de pago semanal.** Nos mandaron una lista de 8 doctores o clínicas que tienen crédito de 15 a 30 días. Antes nos dijeron que 2 doctores pagan cada semana. ¿Esos 8 son aparte de los 2 de pago semanal, o los incluyen? Si los incluyen, ¿cuáles son los 2 de pago semanal? **Para entenderla:** el sistema pone a cada cliente en un solo grupo de pago; los de pago semanal van en su grupo y los demás pueden tener sus días de crédito. | Grupo «Pago semanal» decidido (C11) y no construido; los días de crédito por cliente ya existen (0 a 365). | Respuesta libre en el comentario | COB-02, COB-05, C11 | Laboratorio · COB-02 (2026-11-24) |

**Entregas pendientes del laboratorio (archivos y datos, no son preguntas)**

Se piden en el artefacto «Entregas del laboratorio» (https://claude.ai/artifact/RAJdLA2uRqwVMrUL8n5MYT), revisado contra esta tabla el 2026-11-10: tiene todas las de la tabla, con su texto en lenguaje llano. Ese día David pidió quitar de ahí los clientes con saldo a favor o anticipos (ARR-02) y pedir apoyo a LABDEN solo para los datos del aviso de privacidad (ARR-09). El laboratorio contestó el artefacto del 2026-11-23 al 2026-11-26; sus respuestas están en `DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md` («11-27E») y esta tabla quedó, el 2026-11-27, solo con lo que falta.

| id | Qué debe mandar el laboratorio | Dónde consta |
|---|---|---|
| ARR-04 | Los precios con IVA de la maquila de cromo-cobalto y de los diseños digitales, que faltan en el PDF de la lista de precios (el PDF ya llegó el 2026-11-23) | 11-27E §1 y §2 |
| ARR-05 | El costo de cada artículo a la última compra: la respuesta del 2026-11-24 los anuncia pero no llegaron. Las existencias se cuentan el día del arranque | 11-27E §1 y §2 |
| ARR-09 | Razón social, domicilio y un contacto para el aviso de privacidad | 11-09 §1; 11-27E §2 |
| ARR-10 (+DES-02, D-DES-09) | Las tarifas por pieza llegaron el 2026-11-24. Faltan el salario de garantía, la fecha desde la que rigen las tarifas (DES-02) y cada cuánto se paga: semanal, quincenal o mensual (D-DES-09) | 11-27E §1 y §2; PL·DES-02; PD·D-DES-09 |
| ACC-04 | Cuántos equipos se conectan a la red (los dos enlaces ya llegaron) | 11-27E §1 y §2 |
| COB-02 | Nombres de los 2 doctores que pagan cada semana (irán al grupo de pago «Pago semanal», C11). La lista del 2026-11-24 es de clientes con crédito de 15 a 30 días, no la de pago semanal | 11-09 §6; 11-27E §1, §2 y §3 (C-6) |
| INV-03 (+INV-04, INV-06, INV-07, INV-08, INV-13, INV-20, INV-21, INV-31, SUP-11, SUP-15, 3.3-02, X9) | Lista de artículos en una sola plantilla de Excel, un renglón por artículo y por variante (tono, translucidez, espesor; polímero, monómero, acrílico claro, nylon y composite por separado; los de uso general como fresas, abrasivos, separadores y agua destilada solo si quieren controlarlos). Columnas: nombre y marca; familia; unidad de uso; presentación de compra y cuántas unidades de uso trae (caja de 5 discos, bolsa de 1 kg); proveedor principal y alternos; último costo de factura con fecha; si caduca; si Calidad lo revisa al recibirlo; si siempre se usa como pieza entera; si no puede faltar nunca. Las facturas recientes sirven en lugar de las marcas | Laboratorio · INV-03 y las demás; 10-30 §3 (D5, D22) |

### Ya resuelto

| id | Qué se decidió | Dónde consta | Estado |
|---|---|---|---|
| ARR-01, ARR-02 | Laboratorio, 2026-11-23: «se iniciará en blanco el sistema, no vamos a migra information». No se cargan saldos ni anticipos (su historial); todo lo demás que mande se carga (David, 2026-11-27) | 11-27E §1 | choque C-1: decide David |
| ARR-06 | Laboratorio, 2026-11-23: los dentistas se cargan poco a poco, día a día y por ruta | 11-27E §1 | choque C-2: decide David |
| ARR-08 | Laboratorio: mandaron un Excel de ASPEL con los datos fiscales de los clientes (no se versiona) | 11-27E §1 | archivo recibido |
| PAG-01 | Laboratorio, 2026-11-24: sueldo base para todos por horario y días; destajo solo en producción; dos horarios (8:00 a 18:30 y 9:00 a 19:30); sin bonos de producción; sin responsables por área | 11-27E §1 | choque C-3: decide David |
| COM-01, COM-02, COM-03 | Laboratorio, 2026-11-24: diez proveedores, todos entregan en más de un día, con crédito a 30 días, pago antes del envío o contra entrega; el material de depósito no tiene proveedor fijo; el director 1 hace las compras directas y la asistente de dirección las de depósito y las no dentales | 11-27E §1 | por construir |
| COB-01 | Laboratorio, 2026-11-24: los retrabajos son del 3 al 5 % de las órdenes nuevas | 11-27E §1 | dato de referencia |
| COB-03 | Laboratorio, 2026-11-24: un solo precio para todos; quieren distinguir clientes odontólogos de laboratorios de maquila (hay odontólogos con fresadora que solo piden el diseño). Mandaron 4 imágenes de listas de precios (no se versionan) | 11-27E §1 | choque C-5: decide David |
| ACC-01, ACC-02 | Laboratorio, 2026-11-24: accesos por puesto de hoy (producción no entra al sistema); no usan la nube, los comprobantes de pago van por WhatsApp | 11-27E §1 | choque C-7: decide David |
| TIE-01, PRO-09, SUP-03 | Laboratorio, 2026-11-24 (TIE-01, PRO-09) y 2026-11-26 (SUP-03): tiempos de horno, fresado, impresión y procesos; capacidad y personas por área; consumo de material por trabajo. Texto literal en 11-27E §4 | 11-27E §1 y §4 | recibidos; por cargar (ERP-CARGA-LABORATORIO.md) |
| DES-20 | Laboratorio, 2026-11-24: describen su hoja de cobro de Diseño (folio, doctor, tipo de trabajo, material, color, unidades y total) y que la revisan folio por folio al pagar. Mandaron una foto (no se versiona) | 11-27E §1 | por construir |
| 3.3-01 | Foto de la etiqueta: «si caduca» ya es columna de la plantilla de artículos; temperatura y humedad no configuran nada (David, 2026-11-19). | David, 2026-11-19 | no aplica |
| ARR-02, ARR-03, ARR-06 | Respondidas el 11-09 (ARR-02 y ARR-06: ver también las filas del 2026-11-23 arriba) | 11-09 §1 | hecho |
| ARR-07 | Proveedor de CFDI: David, 2026-11-10: «Después; aún no decide» | 11-09 §1 | pendiente (después) |
| COB-04 | Laboratorio, 2026-11-10: el pago anticipado cubre la orden completa. «Sin adeudo» = sin ningún saldo pendiente, vencido o no (C10; David, 2026-11-10: «No debe deber NADA») | 11-09 §3 (C10) y §12 (respuestas del 2026-11-10) | por construir con C2 |
| COB-05 | David, 2026-11-19: grupos de pago asignados en Configuración por Dirección o Administración. «Volumen» (las dos clínicas de cobro mensual de C4): cobro mensual y descuento fijo aunque tengan adeudo, con el mismo % del pronto pago. «Pago semanal» (los dos doctores de COB-02): sin descuento fijo. Sin grupo: la regla general (lista; descuento solo con pronto pago). Un solo grupo a la vez; nunca dos descuentos. Excepción a ARR-02 y C10 para «Volumen»; completa C4 y COB-02 | 11-09 §3 (C11) | por construir |
| ACC-05 | Laboratorio, 2026-11-10: opción A. Director 2 = Dirección; asistente de dirección = Finanzas + Atención a clientes; jefa de producción = Coordinación de producción; mensajero = Logística, solo sus envíos | 11-09 §12 (respuestas del 2026-11-10) | por construir |
| FIN-06 | Costo por minuto y gastos fijos: David, 2026-11-10: no se pide por ahora (el laboratorio no lo sabe; no hace falta para arrancar porque la nómina es solo destajo) | registro, 2026-11-10 | pendiente (después) |
| ARR-09 | Laboratorio, 2026-11-09: Inovatech redacta el aviso conforme a la ley mexicana. Los datos (razón social, domicilio y contacto) se piden en «Entregas del laboratorio»; al 2026-11-27 no han llegado | 11-09 §1 | por redactar; espera los datos |
| C1 a C9 | Lista única de precios; 10 % de pago anticipado como única promoción; retrabajo 30 % al trabajador que lo causó; Calidad decide el retrabajo sobre el monto de la orden; una semana de vacaciones | 11-09 §3 | por construir |
| N1, N3, N5 a N9 | Urgencia solo por casilla «Urgencia por cliente»; sin lote genérico; roles nuevos; turno de 9.5 h (8.5 efectivas) | 11-09 §12 | por construir |

### Decide David (no va al laboratorio)

Ver la lista completa al final del documento.

---

## 2. Captura

### Abiertas para el laboratorio

| id | Prioridad | Pregunta | Hoy (verificado contra dev) | Opciones | Relacionadas | Origen |
|---|---|---|---|---|---|---|
| PPT-1 | P2 | **Repetición o modificación de una prueba.** Nos dijeron que si una prueba regresa y es repetición cuenta como prueba nueva, y si es modificación no (g2). ¿Qué distingue una repetición de una modificación, para poder registrarlo? | El conteo de repeticiones no está programado. | Respuesta libre en el comentario | g2; DUDA-PPT-1 | Laboratorio, respuestas del 2026-10-30, auditoría del 2026-11-28 · transcripción del artefacto de pruebas |
| PPT-2 | P2 | **Prueba de resina: precio y trabajos sin costo.** ¿La prueba de resina cuesta $100 en todos los trabajos donde se ofrece, y cuáles son los «trabajos verificados y analizados» que la reciben sin costo? | La dispensa y el precio uniforme no están programados. | Respuesta libre en el comentario | g3, f1, f2, f6; DUDA-PPT-2 | Laboratorio, respuestas del 2026-10-30, auditoría del 2026-11-28 · transcripción del artefacto de pruebas |
| PPT-3 | P1 | **Pruebas de las barras.** ¿Qué pruebas lleva cada barra (zirconio PF1 y PF2/PF3, titanio con acrílico, semiprecisión con removible) y van incluidas o con cargo, más allá de lo ya dicho en BAR-01, BAR-07 y la «prueba de CI» (BAR-13)? | Ya constan dos reglas de barra: la removible lleva prueba de rodillo (BAR-01) y en PF2/PF3 el acabado final decide la prueba, de dientes con acrílico y de resina con zirconia (BAR-07). Para el resto de las barras no hay pruebas definidas. | Respuesta libre en el comentario | i1, i2, i3; DUDA-PPT-3; BAR-01, BAR-03, BAR-07, BAR-13 | Laboratorio, respuestas del 2026-10-30, auditoría del 2026-11-28 · transcripción del artefacto de pruebas |
| PPT-4 | P1 | **Pruebas de la corona sobre implante y de la placa total.** ¿Qué pruebas lleva la corona sobre implante y la placa total (y la caracterizada), y van incluidas? | BAR-01 y BAR-07 fijan pruebas solo para las barras, no para la corona sobre implante ni la placa total. Sin pruebas definidas para estas; el PLAN ya las daba como pendientes (`PLAN-CAPTURA-SIMPLIFICADA.md:102`). | Respuesta libre en el comentario | i4, r3; DUDA-PPT-4 | Laboratorio, respuestas del 2026-10-30, auditoría del 2026-11-28 · transcripción del artefacto de pruebas |
| PPT-5 | P2 | **Regreso del provisional y prueba de rodillos.** El regreso de un provisional «a ajustes y modificaciones» y la prueba de rodillos de las placas provisionales, ¿cuentan para el tope de 3 pruebas y se cobran? | Sin programar. | Respuesta libre en el comentario | f9, r4; DUDA-PPT-5 | Laboratorio, respuestas del 2026-10-30, auditoría del 2026-11-28 · transcripción del artefacto de pruebas |
| PPT-6 | P1 | **Revisión del diseño diagnóstico y rutas.** f8 da una revisión del diseño al diseño diagnóstico, pero la ruta corta de o2 (recepción, diseño, impresión y entrega) no nombra un paso de revisión. ¿Dónde va esa revisión en la ruta corta, y qué trabajos siguen la ruta corta y cuáles la de Removible? Ya está decidido y no se pregunta: MXP no existe (David, 2026-10-31), las guardas se quitaron del catálogo (David, 2026-11-10) y en r8 el laboratorio dijo que no maneja estampados. | Rutas por construir con las de Fija y Removible; la revisión del diseño diagnóstico no está en la ruta corta. | Respuesta libre en el comentario | o2, o3, f8; DUDA-PPT-6; PRO-33 | Laboratorio, respuestas del 2026-10-30, auditoría del 2026-11-28 · transcripción del artefacto de pruebas |

### Ya resuelto

| id | Qué se decidió | Dónde consta | Estado |
|---|---|---|---|
| CAP-02 | Decidido | 11-09 §1; PR #141 | hecho |
| CAP-05 | Decidido | 11-09 §1; PR #139 | hecho |
| CAP-11 | Nada que construir (también DEC-CAP-46) | 11-09 §1 | hecho |
| CAP-12 | Decidido | 11-09 §1; PR #146, migración 222, PR #147 | hecho |
| CAP-04 | Falta que `instalar.js` cargue los valores iniciales | 10-30 §3 | construido (2026-11-27) |
| CAP-06 | Construir (DEC-CAP-88) | 10-30 | por construir |
| CAP-08, CAP-09 | CAP-09 después del arranque | 10-30 | por construir |
| CAP-07, CAP-10 | David, 2026-11-10: CAP-07 Dirección cambia la política de nómina (CAP-07 construido (2026-11-27), D6); CAP-10 basta la casilla de urgencia (N1) | 10-30 §4; 11-10 | CAP-07 construido (2026-11-27); CAP-10 por construir |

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
| D-DES-02 | P2 | **Pago cuando dos personas comparten estación.** Si dos técnicos hacen el mismo paso, ¿cómo se reparte el pago? (No hay ayudante ni colaborador: el ayudante se retiró con CX-08.) | Hoy una sola persona cobra el 100 % del paso. «Trabajo compartido» 50/50 solo por enfermedad, con avance confirmado por la jefa de producción (ya respondido por ustedes). | **A** 50/50 entre los dos técnicos; **B** Porcentaje que fija quien registra; **C** Cada uno registra su propio paso | DES-03, DES-06, ESC-F2 | PD·D-DES-02; PL·DES-03; Estaciones con escáner · F2 |
| PRO-67 | P2 | **Pronóstico de la semana.** Para estimar cuánto van a sacar la próxima semana partimos de lo que puede hacer el área más cargada. ¿Qué le restan ustedes para llegar a lo que de verdad sale? Marque todo lo que aplique: (a) trabajos detenidos en esa área; (b) falta de material; (c) trabajos rechazados en Calidad; (d) trabajos que regresan para rehacerse; (e) que no llegue suficiente trabajo para llenar el área; (f) otro, ¿cuál? | Hoy el sistema resta (d) y (e). La especificación de Producción (RP-24) pedía restar (a), (b) y (c). David eligió preguntarlo (2026-11-28); mientras tanto se muestra lo que hace hoy el sistema. | Marcar las que apliquen | | David, discrepancia RP-24 (2026-11-28) |

**Referencias de la visita para precargar la hoja de tiempos (entrega TIE-01 a TIE-10 en Arranque).** Se ofrecen para confirmar o corregir, no son datos del laboratorio ya validados. Fresado: zirconio unos 20 min por unidad, puente de 3 unidades 30 min, de 6 unidades 1 h a 1 h 30; horno de sinterizado de 7 a 7.5 h; cera de metal colado unos 8 min. Metal: el horno de la impresora de metal tarda unas 2 h; revestimiento fragua 25 min; horno y colado unas 2 h 30 min; el cubilete se enfría 1 h antes de recuperar el metal. Cerámica: montaje de cerámica alrededor de 1 h 30 min. Ajuste: peinado del metal unas 2 h. El tiempo con el dentista no se anota. Si el trabajo no sale a prueba de metal se saltan los dos pasos de la prueba. En Implantes ya hay tiempos del memo; Fresado y el ajuste del paso 10 dependen del material (zirconio, disilicato, titanio).

### Ya resuelto

| id | Qué se decidió | Dónde consta | Estado |
|---|---|---|---|
| PRO-35 | Quién empaca y quién entrega: no se pregunta, se asigna con los roles de Configuración. Ya se sabe que todas las líneas pasan por la misma Área de logística (David, 2026-11-19). | David, 2026-11-19 | no aplica |
| PRO-38 | Tablets, gafetes y wifi: no se pregunta, es compra e instalación del piloto. El sistema funciona con lector, cámara o tecleando el código y no tiene ajuste para esto (David, 2026-11-19). | David, 2026-11-19 | no aplica |
| PRO-45 | Pantalla del tablero: no se pregunta, el tablero ya existe y no hay nada que configurar (David, 2026-11-19). | David, 2026-11-19 | no aplica |
| PRO-15 | Hornos: la respuesta ya se tiene (sinterizado de 7 a 7.5 h, el horno trabaja solo de noche); contarlo como tiempo de máquina queda en «Decide David» (David, 2026-11-19). | David, 2026-11-19 | no aplica |
| CAL-12 | Reclamos: construir el registro de reclamos es diseño del producto; pasó a «Decide David» (David, 2026-11-19). | David, 2026-11-19 | no aplica |
| PRO-T3 | Decidido (HR-4) | ERP-DECISIONES-PENDIENTES.md | hecho |
| PRO-08 (inciso a, plazos) | Plazos de 5/7/10 días por línea (David, 2026-11-10); los incisos b a d siguen abiertos arriba; se ajusta la semilla `010_base_erp.js:121` (hoy 6/8/9) | David, 2026-11-10 | hecha 2026-12-04 (semilla y plan de carga) |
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
| REC-18 | P1 | **Discos blancos de zirconia.** Nos dijeron que usan discos de color y también discos blancos, según el caso (REC-01). Los blancos, ¿se pintan con líquido colorante antes de meterlos al horno? **Para entenderla:** Si se pintan, el líquido es un material más que se descuenta del almacén. | No tiene recetas. | **A** Sí, se pintan con líquido; **B** No, se usan blancos | REC-01 | Laboratorio, 2026-11-19 · REC-01 |
| INV-51 | P2 | **Días para el consumo diario.** Para saber cuánto gastan al día, ¿cuántos días hacia atrás contamos? (la respuesta de INV-12 b hablaba de caducidad). **Para entenderla:** Con lo que gastan al día y lo que tarda el proveedor, el sistema calcula el mínimo de cada material. | No hay valor: sin él el consumo diario no se calcula. | Respuesta libre en el comentario (número de días) | INV-12 | Laboratorio, 2026-11-19 · INV-12; (a) cerrado: no quieren aviso de caducidad (David, 2026-11-26) |
| INV-52 | P2 | **El 33 %.** Nos dijeron «el mínimo lo podemos estipular cuando queda un 33 % del material, 1/3 parte del total» (INV-12 c). ¿De qué total es ese tercio: de lo que compran cada vez, de lo que gastan en un tiempo (cuánto), u otro? **Para entenderla:** El mínimo es la cantidad a la que el sistema avisa que hay que comprar. | Mínimo calculado (D22); el 33 % no está configurado. | Respuesta libre en el comentario | INV-12; INV-08 | Laboratorio, 2026-11-19 · INV-12 |
| REC-20 | P2 | **Retenedores de los removibles.** La respuesta al inciso a de REC-07 habló de ortodoncia. La pregunta era por los retenedores (ganchos) de los removibles: ¿los doblan ustedes con alambre o los compran ya hechos? | No tiene recetas. | **A** Los doblamos con alambre; **B** Los compramos hechos | REC-07 | Laboratorio, 2026-11-19 · REC-07 |
| INV-54 | P2 | **Máximos y mínimos.** Escribieron «el sistema no tiene máximos ni mínimos» (INV-28 b). ¿Hablan del sistema que usan hoy, o no quieren mínimos en el ERP? **Para entenderla:** El ERP calcula un mínimo por artículo para avisar antes de que falte. | Hay mínimo calculado (D22). | **A** Hablan del sistema de hoy: sí quieren mínimos; **B** No quieren mínimos en el ERP; **C** Otra cosa (en el comentario) | INV-28; INV-08 | Laboratorio, 2026-11-19 · INV-28; (a) cerrado por la letra B: quien cuenta ve la cantidad (David, 2026-11-26) |
| SUP-23 | P2 | **En qué área va cada paso.** Sus áreas son 8: Escaneo, Diseño, Anidado/Fresado/impresión, Ajuste, Montaje/terminado, Prostodoncia/removibles, Control de calidad y Logística (SUP-10). ¿En cuál de ellas va cada uno de estos pasos: inyección, estratificado, duplicado, retenedores, cementado y modelos? | Sus 8 áreas sustituyen a las 10 que cargamos de sus flujos; faltan ubicar estos pasos. | Respuesta libre en el comentario (paso → área) | SUP-10; SUP-22 | Laboratorio, 2026-11-19 · SUP-10; (a) cerrado: las 8 sustituyen a las 10 (David, 2026-11-26) |
| INV-49 | P1 | **Material surtido de un trabajo que ya se entregó.** Cuando se entrega un trabajo y en producción quedó material surtido que nadie registró como usado: (a) ¿normalmente se usó todo o sobra y se regresa? (b) ¿quién lo aclara y en cuánto tiempo? (c) ¿se puede entregar el trabajo antes de aclararlo? | La entrega cancela solo lo que estaba por surtir. Lo surtido queda en Inventarios › Material entregado con aviso a Almacén, que lo declara usado, perdido (con motivo) o devuelto. Mientras no lo aclare, la auditoría lo marca. | **A** Se entrega y Almacén lo aclara después, como hoy (propuesta); **B** No se entrega hasta aclararlo; **C** Al entregar, lo surtido se da por usado | INV-18, INV-25 | Jornada 26k 2026-11-19 §12.8 |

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
| INV-11 | Se usa el precio de cada compra (B), que lo escrito no contradice: «siempre se procura adquirir el material con el mismo proveedor, por lo tanto el precio no cambia, hasta el inicio del siguiente año» (David, 2026-11-26). «Hacemos el cálculo semestral, aproximadamente» se anota tal cual. | 11-23 §1 | por construir |
| INV-12 | (a) No quieren aviso de caducidad: «el material no caduca» (David, 2026-11-26). (b) Sin número: sigue en INV-51. (c) Llaman «mínimo» al 33 %; a qué total se aplica sigue en INV-52. (d) Aviso después de 1 día hábil, contando solo días hábiles. | 11-23 §1 | (a) sin cambio; (d) por construir; (b) y (c) esperan respuesta |
| INV-19 | Eligieron agregar motivos propios (B), pero los tres que escribieron («Manipulación, rechazo en control de calidad, fallas de equipo») ya están en la lista: no hay motivos nuevos y la lista de 7 se queda (David, 2026-11-26). | 11-23 §1 | sin cambio |
| INV-28 | Toda diferencia se revisa y quien cuenta ve la cantidad (B). (a) 0 % de diferencia, como hoy. (b) la letra B (ven la cantidad) vale, porque lo escrito no la contradice (David, 2026-11-26). Lo de «el sistema no tiene máximos ni mínimos» sigue en INV-54. | 11-23 §1 | hecho; INV-54 espera respuesta |
| REC-01 | Discos de color y discos blancos según el caso (sin letra). Sigue en REC-18. | 11-23 §1 | por decidir |
| REC-03 | Manda lo escrito sobre la letra B: cromo-cobalto en metal-cerámica y metal-porcelana; NPG y NPG+2 solo en coronas o incrustaciones metálicas «dependiendo de la indicación del dr». El doctor indica cuál. | 11-23 §1 | por construir |
| REC-07 | No hacen ortodoncia; rebases de acrílico inyectado; el esquelético se escanea, se diseña y se imprime directo a metal. Retenedores siguen en REC-20. | 11-23 §1 | por construir |
| REC-13 | De las dos formas (C): normalmente los componentes los manda la clínica, a veces los compra el laboratorio; la orden anota cuántos implantes lleva. | 11-23 §1 | por construir |
| SUP-10 | Área propia (B) con una lista de 8 áreas, que sustituyen a las 10 cargadas (David, 2026-11-26). En qué área va cada paso sigue en SUP-23. | 11-23 §1 | por construir; SUP-23 espera respuesta |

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

### Ya resuelto

| id | Qué se decidió | Dónde consta | Estado |
|---|---|---|---|
| LOG-03 + LOG-04 (ids de cuestionario; no confundir con LOG-03 y LOG-04 del repo) | Devoluciones: crear el estado «Resguardo» y ligar el rechazo con Calidad es diseño del producto; pasa a «Decide David» (David, 2026-11-19). | David, 2026-11-19 | no aplica |
| LOG-02 | Decidido (HR-3) | ERP-DECISIONES-PENDIENTES.md | hecho |
| LOG-06 | Reabrir la conciliación de efectivo (`reabrirConciliacionEfectivo`, `comandos-caja.js`, con pruebas) | dev | hecho |
| Doble registro del efectivo del mensajero | N4/N5 | 11-09 §6, §12 | por construir |
| LOG-01 | Quién corrige un envío en ruta lo decide David (ver «Decide David»); no va al laboratorio | DG·LOG-01 | por decidir |
| LOG-05 | Se une con ESC-C4 en Operación | DG·LOG-05 | fusionada |
| LOG-03, LOG-04 | Unidas en una sola pregunta, «a dónde van las devoluciones» (David, 2026-11-10); fila abierta arriba | David, 2026-11-10; LOG-03 (cuenta propia del mensajero) y LOG-04 (devoluciones a Calidad) parcialmente decididas (DV-1130-06/07) por David el 2026-11-30: cuenta propia del mensajero y devoluciones a Calidad; «Resguardo» decidido por David el 2026-12-01 (DV-1201-07): estado propio con causa, intentos y tiempo | fusionada; parcialmente decididas (DV-1130-06/07) |
| LOG-07 (id de cuestionario; no confundir con LOG-07 del repo) | Avisar después de 48 horas, sin contar sábados ni domingos (A). | 11-23 §1 | por construir |

Son 0 abiertas: LOG-07 se contestó el 2026-11-19 (11-23 §1) y LOG-03 + LOG-04 pasó a «Decide David». Quién corrige un envío en ruta (LOG-01) lo decide David y sigue sin respuesta.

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
| PLA-07 | Decidida, más N5; ~~David, 2026-11-10: el alta de usuarios es solo del director 1~~ (sustituida por D7, David, 2026-11-27: también la da el director 2) | 10-30; 11-09; 11-10 | por construir |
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
| BAR-13 | P1 | **Prueba de CI en la barra removible.** Nos dijeron que la barra removible sí lleva prueba de rodillo (BAR-01). Su lista de precios también menciona una «prueba de CI». ¿Qué es esa prueba y en qué momento del trabajo va? **Para entenderla:** Cada prueba es un paso de la ruta en el que el trabajo sale con el dentista y vuelve; sin saber qué es, no la podemos poner. | La ruta de Barras no está publicada; la de prueba no tiene esa prueba. | Respuesta libre en el comentario | BAR-01; PRO-04 | Laboratorio, 2026-11-23 · BAR-01 |
| BAR-15 | P1 | **Puente o barra con 4 implantes.** Nos dijeron que es barra cuando ya no quedan piezas naturales que den la mordida, pero que con 4 implantes puede ser puente (BAR-09). En ese caso, ¿quién decide si es puente o barra? | El tipo de trabajo lo elige quien captura la orden (Implante o Barras). | **A** El dentista, al capturar la orden; **B** El laboratorio, al revisar la orden | BAR-09; PRO-33 | Laboratorio, 2026-11-23 · BAR-09 |
| BAR-16 | P1 | **Plazo de 7 días: ¿todas las barras?** Nos dieron 2 días hábiles a la primera prueba, 2 a la segunda y 3 a la finalización, sin contar los días en prueba (BAR-10). ¿Vale para todos los tipos de barra, también PF1 y la removible? | Barras tiene su plazo en Configuración, sin valor de fábrica. | **A** Sí, para todas; **B** Cambia según el tipo (en el comentario) | BAR-10; PRO-08 | Laboratorio, 2026-11-23 · BAR-10; cerrado que son 2 + 2 + 3 días hábiles sin contar días en prueba (David, 2026-11-26) |
| BAR-17 | P1 | **¿Cuándo se entrega el provisional?** Nos dijeron que el provisional va dentro de la barra y es de PMMA o de resina impresa, no de nylon (BAR-04). ¿Se entrega antes de la barra, mientras se termina, o junto con ella? | El flujo de Barras no tiene ningún paso del provisional. | **A** Antes de la barra; **B** Junto con la barra; **C** Otro momento (en el comentario) | BAR-04; PRO-04 | Laboratorio, 2026-11-23 · BAR-04 |

### Ya resuelto

| id | Qué se decidió | Dónde consta | Estado |
|---|---|---|---|
| BAR-05 | Barra metálica con acrílico: la pregunta BAR-02 ya pide cómo casa cada nombre de la lista con el flujo (David, 2026-11-19). | David, 2026-11-19 | no aplica |
| BAR-01 | Sí lleva prueba de rodillo, como dice la lista de precios (B). Qué es la prueba de CI sigue en BAR-13. | 11-23 §1 | por construir |
| BAR-02 | Sí: metálico quiere decir titanio y van en ese orden (A); «el metal para barras por default debe ser titanio». | 11-23 §1 | por construir |
| BAR-03 | P1 = PF1 y P2-P3 = PF2/PF3, y lo indica el dentista en la orden (A). | 11-23 §1 | por construir |
| BAR-04 | El provisional va dentro de la barra y cambia el precio (A); manda lo escrito: «un provicional (pmma) es para lagar duracion en boca y el provicional impreso es de corta duracion, no es nylon es resina impresa». Donde la lista de precios dice «Nylon» es resina impresa. Cuándo se entrega sigue en BAR-17. | 11-23 §1 | por construir |
| BAR-06 | Primero la barra primaria y después la secundaria (A). | 11-23 §1 | por construir |
| BAR-07 | Manda lo escrito sobre la letra B: «si el acabado final incluye acrilico siempre sera prueba de dientes, si el acabado final incluye zi siempre sera prueba de resina». No dijeron qué pasa si el acabado lleva acrílico y zirconia a la vez; no es duda nueva salvo que Barras lo necesite al construir (David, 2026-11-26). | 11-23 §1 | por construir |
| BAR-08 | El titanio se fresa en el laboratorio (A). | 11-23 §1 | por construir |
| BAR-09 | Barra cuando no quedan piezas naturales que determinen la relación oclusal; con 4 implantes puede ser puente (A). Quién decide sigue en BAR-15. | 11-23 §1 | por construir |
| BAR-10 | 10 días hábiles o menos (B): 2 días hábiles a la primera prueba, 2 a la segunda y 3 a la finalización, sin contar los días en prueba (David, 2026-11-26). Si vale para todos los tipos sigue en BAR-16. | 11-23 §1 | por construir; BAR-16 espera respuesta |
| BAR-11 | Datos de la orden de una barra (laboratorio, 2026-11-27, manda sobre la del 11-23): marca y conexión de los implantes; pilar obligatorio en toda barra, con altura y diámetro (ya no «ancho») y, «de ser posible», código de referencia; color de lo que se va a realizar; tipo de barra; el nombre del paciente se queda (11-23). Además, un botón que se convierte en un cuadro de texto libre para las dudas del dentista. | 11-23 §1; 11-27 §1 (`DECISIONES-RESPUESTAS-LABORATORIO-20261127.md`) | «Diámetro» hecho (PR #253); validación, código de referencia y botón de dudas por construir |
| BAR-12 | Cerámica hace maquillaje y glaseado, y ahí se hace la encía (A). | 11-23 §1 | por construir |

## Decide David (no va al laboratorio)

| id | Tema | Posiciones | Respuesta |
|---|---|---|---|
| CAP-01 | La fecha de entrega durante la prueba | Laboratorio B (la fecha se recorre) frente a SPEC `docs/specs/SPEC-CAPTURA-ORDEN.md:5916`, 364, 2209 y C15 |  ✔ 2026-11-10: B, la fecha compromiso se recorre los días en prueba (cambiar SPEC y código); hecha el 2026-12-04 (migración 252) |
| CAP-03 (incluye PRO-13) | Aceptar siempre la orden completa o por trabajo (PRO-13 preguntaba lo mismo: ¿todos los trabajos pasan juntos o uno por uno?) | A del 10-30 (siempre completa) frente a la casilla por trabajo del 2026-10-21; la pantalla `RevisionOrdenPanel.jsx` aún trae «Por trabajos» |  ✔ 2026-11-10: A, siempre la orden completa |
| CAP-07 | Quién cambia la política de nómina | B (Dirección) frente a AUD-23 y `roles-propuestos.js:30-36`; N5 rehace los roles |  ✔ 2026-11-10: A, Dirección la cambia desde el sistema (AUD-23 deja de aplicar); construido (2026-11-27) |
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
| Quién da acceso a usuarios | Solo director 1 (11-09 §8) o también director 2 (N5) | |  ~~✔ 2026-11-10: solo el director 1 (N5 corregido: el director 2 no)~~ sustituida por D7 (David, 2026-11-27): también el director 2 |
| LOG-03 + LOG-04 | Fusionarlos o no | |  ✔ 2026-11-10: A, unidas en una sola pregunta («a dónde van las devoluciones»); parcialmente decididas (DV-1130-06/07) por David el 2026-11-30 |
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
| LOG-03 + LOG-04 (devoluciones) | Crear el estado «Resguardo» (causa, intentos, tiempo) para el paquete que regresa sin entregar y abrir un caso de Calidad con el rechazo clínico | Hoy el envío vuelve a «abierto» y el rechazo no abre caso de Calidad; salió del cuestionario de Logística el 2026-11-19 | ✔ 2026-11-30 (David), solo lo dictado: el mensajero tiene cuenta propia con rol «Mensajero» limitado a sus rutas (LOG-03, DV-1130-06, por construir; se suma a ACC-01 y C-7) y todo paquete devuelto va siempre a Calidad (LOG-04, DV-1130-07, por construir). Sigue pendiente de David el estado «Resguardo» (causa, intentos, tiempo) |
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

Transcripción del artefacto de pruebas (`DECISIONES-RESPUESTAS-LABORATORIO-20261128-TRANSCRIPCION.md`): entran 6 abiertas en Captura (PPT-1..6; 3 P1 y 3 P2); la tabla pasa de 28 a 34.

Entregas del laboratorio del 2026-11-23 al 2026-11-26 (`DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md`): de 26 a 27 abiertas. Entra COB-06 (Arranque, P1): la lista de COB-02 trajo 8 clientes con crédito de 15 a 30 días en lugar de los 2 de pago semanal.

Respuestas del 2026-11-19 y 2026-11-23 (`DECISIONES-RESPUESTAS-LABORATORIO-20261123.md`): de 36 (37 contando INV-49) a 26 abiertas. Se contestaron 21 (11 de Barras, 9 de Inventario y LOG-07) y entran 10 dudas que dejan esas respuestas (BAR-13, BAR-15, BAR-16, BAR-17, INV-51, INV-52, INV-54, REC-18, REC-20 y SUP-23). Con la regla de David del 2026-11-26 (lo escrito prevalece sobre la letra) no se abren BAR-14, INV-50, INV-53 ni REC-19, y de INV-51, INV-54, SUP-23 y BAR-16 queda abierta solo la parte que lo escrito no contesta. Inventario ya tenía 10 abiertas, no 9: INV-49 entró el 2026-11-19 después del conteo; queda INV-49 más 6 nuevas.

Auditoría del 2026-11-19 (David: solo se pregunta lo que cambia un ajuste, una ruta, un catálogo o el código; explicar desde cero): de 52 a 36 abiertas (INV-01 resuelta en código: una sola bodega); 13 salen a «Ya resuelto» como no aplica o a «Decide David», 16 se recortan y la entrega 3.3-01 sale. Después de la poda del 2026-11-10 y de las decisiones de David del mismo día (plazos de PRO-08, ESC-G1 y la unión de LOG-03 con LOG-04). El mismo día se agregaron a Arranque COB-04 y ACC-05, seguimiento de C2/N2/I-1 y de N4/N5, y el laboratorio las contestó (11-09 §12; COB-04 (a) queda como C10).

| Área | Abiertas para el laboratorio | P1 | P2 | P3 | Antes |
|---|---|---|---|---|---|
| Arranque | 1 (las entregas de la tabla se piden en «Entregas del laboratorio») | 1 | 0 | 0 | 1 |
| Captura | 6 | 3 | 3 | 0 | 0 (nuevas el 2026-11-30) |
| Producción | 16 | 6 | 10 | 0 | 77 (73 del cuestionario más 4 del escáner) |
| Inventario | 7 | 2 | 5 | 0 | 80 |
| Finanzas | 0 | 0 | 0 | 0 | 3 |
| Logística | 0 | 0 | 0 | 0 | 5 |
| Operación | 0 | 0 | 0 | 0 | 7 |
| Plataforma | 0 | 0 | 0 | 0 | 0 |
| Barras | 4 | 4 | 0 | 0 | 0 (nuevas el 2026-11-10) |
| **Total** | **34** | **16** | **18** | **0** | **173** |
