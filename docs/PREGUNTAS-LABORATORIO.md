# Registro único de preguntas al laboratorio

Última actualización: 2026-12-18 (Producción: rutas de la lista de precios 2026); antes, 2026-12-17 (Barras); antes, 2026-12-06 (limpieza por David: solo quedan las preguntas abiertas; lo contestado vive en los `docs/DECISIONES-RESPUESTAS-LABORATORIO-*.md`).

## Qué es

Este archivo es la única lista de lo que falta preguntarle al laboratorio Inovatech para el ERP, y de lo que depende de David («Decide David», al final). Cada pregunta tiene una fila con su redacción corregida y lo que hoy hace el sistema, verificado contra `dev`.

**Regla de oro:** ninguna pregunta llega al laboratorio sin fila aquí. Los cuestionarios web se generan desde este archivo y solo muestran las preguntas abiertas.

## Cómo se actualiza

1. Cuando llegan respuestas, la respuesta se anota en `docs/DECISIONES-RESPUESTAS-LABORATORIO-<fecha>.md` y la fila se borra de «Abiertas para el laboratorio» (David, 2026-12-06): este archivo no guarda lo ya contestado. Ese documento de decisiones prevalece; el del 11-09 prevalece sobre el del 10-30, y el del 11-27 sobre el del 11-23 en BAR-11.
   Si la fila era un pendiente de una discrepancia SPEC–código, el cierre también agrega su fila en `docs/DECISIONES-DISCREPANCIAS-SPEC.md` y ajusta la SPEC y el código en un PR (ese archivo, §Cierre).
2. Los ids originales se conservan. Si un id choca con otro del repo, aparece como «id de cuestionario» con la aclaración.
3. Las preguntas se redactan en español sencillo y a las personas se les nombra por su puesto (director 1, director 2, asistente de dirección, jefa de producción, mensajero), nunca por nombre.
4. Cada pregunta abierta lleva prioridad: **P1** necesaria para arrancar el ERP (captura de órdenes, producción diaria, cobro o inventario mínimo), **P2** mejora después del arranque, **P3** deseable. Una pregunta por fila; si varias piden lo mismo se fusionan y los ids fusionados quedan en «Relacionadas». No va al laboratorio lo ya decidido, lo técnico ni lo que llega mejor en archivo (eso va a «Decide David» o a las entregas de Arranque).
5. Lo que el laboratorio escribió en el comentario o en los incisos prevalece sobre la letra que eligió (David, 2026-11-26). Si la letra contradice lo escrito, manda lo escrito y no se abre una duda nueva. Solo se abre una duda cuando lo escrito no contesta lo que se preguntó o le falta un dato.
6. Las dudas abiertas las contesta el laboratorio, nadie más (David, 2026-11-26). Ninguna sesión las resuelve por su cuenta ni toma la opción «propuesta» como respuesta. Lo que depende de ellas no se construye: queda como «espera respuesta» o como configuración sin valor de fábrica. Cuando el laboratorio conteste, su respuesta pasa al repo con el procedimiento de AGENTS.md antes de construir nada, y manda sobre la SPEC, el código, las semillas y las pruebas.

## Cuestionarios web vigentes

| Área | Estado | Nota |
|---|---|---|
| Arranque | Sin cuestionario de preguntas. Lo que el laboratorio debe mandar está en «Entregas del laboratorio», https://claude.ai/artifact/RAJdLA2uRqwVMrUL8n5MYT | |
| Captura | https://claude.ai/artifact/My4CZWmcRRLTAbgttbQsqi (1: PPT-8) | PPT-1 a PPT-7 contestadas el 2026-12-17; PPT-8 abierta ese día; antes, publicado el 2026-12-08 desde `tools/cuestionarios/html/captura.html`, con dudas a Claude |
| Producción | https://claude.ai/artifact/PpfJ2138kTs9q7azifWX66 (10 abiertas: PRO-40, PRO-47, PRO-60 y PRO-69 a PRO-75) | PRO-69 a PRO-75 (rutas de los conceptos nuevos de la lista de precios 2026) abiertas el 2026-12-18 y cargadas ese día en la página, con micrófono para dictar (el laboratorio ve la versión nueva cuando David la comparte); 14 contestadas el 2026-12-17; antes, publicado el 2026-12-08 desde `tools/cuestionarios/html/produccion.html`, con dudas a Claude |
| Inventario | https://claude.ai/artifact/AGjb3vfE7YjJHJCgmLccWM (5) | Publicado el 2026-12-10 desde `tools/cuestionarios/html/inventario.html`, con dudas a Claude |
| Finanzas | sin cuestionario (nada abierto para el laboratorio) | |
| Logística | sin cuestionario (nada abierto) | |
| Operación | sin cuestionario (nada abierto) | |
| Plataforma | sin cuestionario (nada abierto para el laboratorio) | |
| Barras | https://claude.ai/artifact/WkLgVoQM5HwrYcyBzFPu4P (0: todo contestado el 2026-12-17) | Wizard del 2026-12-17; las respuestas de BAR-13 a BAR-25 están en `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261217.md` |

### Cómo se regeneran los cuestionarios

Los JSON y el generador viven en `tools/cuestionarios/` (ver `tools/cuestionarios/README.md`). `node tools/cuestionarios/parse.js` lee este registro y produce los JSON; `node tools/cuestionarios/build.js` produce los HTML en `tools/cuestionarios/html/`. Se publican con la herramienta Artifact en la MISMA url de cada área (nunca crear una nueva). Las respuestas se leen de la colección `respuestas` (documentos `ID--laboratorio`, entregas `ENT-<id>--laboratorio`). Las dudas que el laboratorio le hace a Claude desde cada pregunta se leen de la colección `dudas` (`<id>--laboratorio--<marca>`, con `estado` `resuelta` o `para-david`); el contexto que Claude usa está en `tools/cuestionarios/expedientes.json` (David, 2026-12-08).

Cada enlace se arma en `https://claude.ai/artifact/<id>`.

---

## 1. Arranque

### Abiertas para el laboratorio

| id | Prioridad | Pregunta | Hoy (verificado contra dev) | Opciones | Relacionadas | Origen |
|---|---|---|---|---|---|---|

**Entregas pendientes del laboratorio (archivos y datos, no son preguntas)**

Se piden en el artefacto «Entregas del laboratorio» (https://claude.ai/artifact/RAJdLA2uRqwVMrUL8n5MYT). Las respuestas ya recibidas están en `DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md` («11-27E»); esta tabla tiene solo lo que falta.

| id | Qué debe mandar el laboratorio | Dónde consta |
|---|---|---|
| ARR-04 | Los precios con IVA de la maquila de cromo-cobalto y de los diseños digitales, que faltan en el PDF de la lista de precios (el PDF ya llegó el 2026-11-23) | 11-27E §1 y §2 |
| ARR-05 | El costo de cada artículo a la última compra: la respuesta del 2026-11-24 los anuncia pero no llegaron. Las existencias se cuentan el día del arranque | 11-27E §1 y §2 |
| ARR-09 | Razón social, domicilio y un contacto para el aviso de privacidad | 11-09 §1; 11-27E §2 |
| ARR-10 (+DES-02, D-DES-09) | Las tarifas por pieza llegaron el 2026-11-24. Faltan el salario de garantía, la fecha desde la que rigen las tarifas (DES-02) y cada cuánto se paga: semanal, quincenal o mensual (D-DES-09) | 11-27E §1 y §2; PL·DES-02; PD·D-DES-09 |
| ACC-04 | Cuántos equipos se conectan a la red (los dos enlaces ya llegaron) | 11-27E §1 y §2 |
| COB-02 | Nombres de los 2 doctores que pagan cada semana (irán al grupo de pago «Pago semanal», C11). La lista del 2026-11-24 es de clientes con crédito de 15 a 30 días, aparte del grupo de pago semanal | 11-09 §6; 11-27E §1, §2 y §3 (C-6) |
| INV-03 (+INV-04, INV-06, INV-07, INV-08, INV-13, INV-20, INV-21, INV-31, SUP-11, SUP-15, 3.3-02, X9) | Lista de artículos en una sola plantilla de Excel, un renglón por artículo y por variante (tono, translucidez, espesor; polímero, monómero, acrílico claro, nylon y composite por separado; los de uso general como fresas, abrasivos, separadores y agua destilada solo si quieren controlarlos). Columnas: nombre y marca; familia; unidad de uso; presentación de compra y cuántas unidades de uso trae (caja de 5 discos, bolsa de 1 kg); proveedor principal y alternos; último costo de factura con fecha; si caduca; si Calidad lo revisa al recibirlo; si siempre se usa como pieza entera; si no puede faltar nunca. Las facturas recientes sirven en lugar de las marcas | Laboratorio · INV-03 y las demás; 10-30 §3 (D5, D22) |

---

## 2. Captura

### Abiertas para el laboratorio

| id | Prioridad | Pregunta | Hoy (verificado contra dev) | Opciones | Relacionadas | Origen |
|---|---|---|---|---|---|---|
| PPT-8 | P2 | **Más de 3 modificaciones.** Nos dijeron que las modificaciones del provisional, de la prueba de rodillos y de la prueba de dientes están topadas hasta 3 y que el precio de la prótesis ya las incluye. (a) Si se pasa de 3 modificaciones, ¿la siguiente se cobra? ¿Cuánto? (b) ¿El tope de 3 también vale para la prueba de resina? | Las modificaciones de una prueba no tienen tope ni cobro en el sistema. | Respuesta libre en los incisos | PPT-5; PPT-1 | Laboratorio, 2026-12-17 · PPT-5 «y. o se cobran a parte» |

---

## 3. Producción

_Nota: los tiempos TIE-* se piden con el turno nuevo de 9.5 h con 8.5 h efectivas (N9), no con una jornada de 8:00 a 20:00._

### Abiertas para el laboratorio

Prioridad: **P1** necesaria para arrancar el ERP (captura de órdenes, producción diaria, cobro o inventario mínimo); **P2** mejora después del arranque; **P3** deseable. Ordenadas por prioridad y, dentro, por tema.

| id | Prioridad | Pregunta | Hoy (verificado contra dev) | Opciones | Relacionadas | Origen |
|---|---|---|---|---|---|---|
| PRO-69 | P1 | **Rebase, reparación, enfilado de dientes y portaimpresión individual.** Su lista de precios 2026 trae estos cuatro trabajos y ya están dados de alta, pero falta saber por qué áreas pasan. ¿Siguen la ruta de Placas: Recepción, Dados, Área de placas, Control de calidad y Logística y entrega? Si alguno sigue otros pasos, anótelos en orden en su inciso. (a) Rebase (b) Reparación (c) Enfilado de dientes (d) Portaimpresión individual **Para entenderla:** La ruta es la lista de áreas por las que pasa un trabajo, en orden. Con ella el tablero sabe en qué área está cada trabajo y a quién le toca después. | Los cuatro están dados de alta con el precio de la lista 2026, pero sin ruta: el sistema todavía no sabe por qué áreas pasan. | **A** Los cuatro siguen la ruta de Placas (propuesta); **B** No todos (anote los pasos en los incisos) | PRO-33 | Lista de precios 2026 (David, 2026-12-18: rutas de los conceptos nuevos) |
| PRO-70 | P1 | **Montaje y desmontaje de porcelana.** ¿Qué pasos siguen estos dos trabajos? Si no son los de la propuesta, anótelos en orden en su inciso. (a) Montaje de porcelana (b) Desmontaje de porcelana | Los dos están dados de alta con el precio de la lista 2026, pero sin ruta. Ninguna ruta de hoy es solo de cerámica. | **A** Recepción, Área de cerámica, Control de calidad y Logística y entrega (propuesta); **B** Otros pasos (anótelos en los incisos) | | Lista de precios 2026 (David, 2026-12-18: rutas de los conceptos nuevos) |
| PRO-71 | P1 | **Corridas (unilateral y bilateral).** ¿Qué es una «corrida» de su lista de precios y qué pasos sigue? Si es correr modelos en yeso, ¿basta con Recepción, Dados y Logística y entrega? | Las dos corridas están dadas de alta con el precio de la lista 2026, pero sin ruta. | **A** Es correr modelos en yeso: Recepción, Dados y Logística y entrega (propuesta); **B** Es otra cosa (descríbala en el comentario y anote los pasos) | | Lista de precios 2026 (David, 2026-12-18: rutas de los conceptos nuevos) |
| PRO-72 | P1 | **NPG o cerámico (incrustaciones, coronas, 3/4 y pivotes).** ¿Qué pasos sigue este trabajo? Su hoja del 31 de octubre de NPG colado traía: Recepción, Delimitación de modelos, Escaneo, Dados, Diseño, Fresado de cera, Colado del metal, Recuperar el metal, Ajuste y pulido, Control de calidad y Logística y entrega, sin cerámica y sin prueba con el dentista. **Para entenderla:** Las dos rutas de colado que hoy tiene el sistema son para metal porcelana: llevan Área de cerámica, una con prueba de metal con el dentista y otra sin ella. | El concepto está dado de alta con el precio de la lista 2026, pero sin ruta. | **A** Los pasos de la hoja del 31 de octubre, sin cerámica ni prueba (propuesta); **B** Colado con cerámica, sin prueba; **C** Colado con prueba de metal y cerámica; **D** Otros pasos (anótelos en el comentario) | PRO-33 | Lista de precios 2026 (David, 2026-12-18: rutas de los conceptos nuevos) |
| PRO-73 | P1 | **Coronas telescópicas.** ¿Qué pasos siguen, en orden, y salen a prueba con el dentista? (a) Pasos en orden (b) ¿Salen a prueba con el dentista? ¿De qué? | El concepto está dado de alta con el precio de la lista 2026, pero sin ruta. | Respuesta libre en los incisos | | Lista de precios 2026 (David, 2026-12-18: rutas de los conceptos nuevos) |
| PRO-75 | P1 | **Agregados de su lista de precios.** Su lista 2026 trae trabajos que parecen cobrarse encima de otro trabajo: cerámica rosa (en fija y sobre implante), descanso o apoyo en zirconio, ganchos colados, ganchos Wipla, refuerzo de cromo, refuerzo de malla dorada y aditamentos de semiprecisión. ¿Siempre llegan junto con otro trabajo (una corona, un puente, una placa o un removible) y se hacen dentro de ese trabajo, o alguno llega solo y tiene sus propios pasos? **Para entenderla:** Si siempre van con otro trabajo, se cobran como agregado de ese trabajo y siguen sus mismos pasos. Si alguno llega solo, necesita su propia ruta. | Están dados de alta con el precio de la lista 2026 como trabajos sueltos y sin ruta. | **A** Siempre van con otro trabajo y siguen sus pasos (propuesta); **B** Alguno llega solo (anote cuál y sus pasos en el comentario) | PRO-69 | Lista de precios 2026 (David, 2026-12-18: rutas de los conceptos nuevos) |
| PRO-74 | P2 | **Diseño diagnóstico y encerado para prótesis.** ¿Qué pasos siguen, en orden? (a) Diseño diagnóstico (por unidad) (b) Encerado para prótesis | Los dos están en el catálogo con su precio, pero sin ruta. | Respuesta libre en los incisos | | Lista de precios 2026 (David, 2026-12-18: rutas de los conceptos nuevos) |
| PRO-60 | P2 | **Provisionales.** Las hojas del 31 de octubre no traen provisionales. ¿Siguen estos pasos: Recepción, Escaneo, Diseño, Dados, Fresado o impresión, Ajuste y pulido, Control de calidad, Logística y entrega? Si no, anote los pasos en orden. ¿Lleva Delimitación de modelos como las coronas? | El portal tiene la ruta Resina / Provi de 8 pasos de su lámina del 16 de octubre; sus hojas del 31 de octubre no la traen y Notion confirma que hacen provisionales. | **A** Los pasos están bien (propuesta); **B** Los pasos cambiaron (anótelos en orden) | PRO-33, TIE-04 | PL·PRO-60 |
| PRO-47 | P2 | **Articulado.** Cuando no se puede revisar la mordida con los modelos, piden «un día de articulado». ¿Ese día se cobra aparte? | Administración puede cambiar la fecha con motivo y se avisa a la clínica; no existe el motivo «día de articulado» ni un concepto de cobro para él. | **A** Motivo propio de cambio de fecha, sin cobro (propuesta); **B** Motivo propio y se cobra (precio en el comentario); **C** Usar un motivo genérico | PRO-08 | PL·PRO-47; reescrita 2026-11-19 (solo lo que configura algo): sale quién decide y cuándo se pide |
| PRO-40 | P2 | **Trabajos detenidos.** ¿Por qué motivos detienen un trabajo (falta material, espera de la clínica, avería, otro)? ¿Después de cuántas horas detenido quieren un aviso? | Hoy la espera existe, pero el motivo se escribe en texto libre, sin lista fija y sin plazo máximo antes de avisar. | **A** Lista de motivos y plazo (propuesta); **B** Texto libre como hoy | PRO-45 | PL·PRO-40; reescrita 2026-11-19 (solo lo que configura algo): sale quién detiene y quién libera (roles) |

**Referencias de la visita para precargar la hoja de tiempos (entrega TIE-01 a TIE-10 en Arranque).** Se ofrecen para confirmar o corregir, no son datos del laboratorio ya validados. Fresado: zirconio unos 20 min por unidad, puente de 3 unidades 30 min, de 6 unidades 1 h a 1 h 30; horno de sinterizado de 7 a 7.5 h; cera de metal colado unos 8 min. Metal: el horno de la impresora de metal tarda unas 2 h; revestimiento fragua 25 min; horno y colado unas 2 h 30 min; el cubilete se enfría 1 h antes de recuperar el metal. Cerámica: montaje de cerámica alrededor de 1 h 30 min. Ajuste: peinado del metal unas 2 h. El tiempo con el dentista no se anota. Si el trabajo no sale a prueba de metal se saltan los dos pasos de la prueba. En Implantes ya hay tiempos del memo; Fresado y el ajuste del paso 10 dependen del material (zirconio, disilicato, titanio).

---

## 4. Inventario

Las REC-* de este apartado son las recetas de consumo por producto (no la recepción de compras, que la cubre D21 ya decidida).

### Abiertas para el laboratorio

Prioridad: **P1** necesaria para arrancar el ERP (captura de órdenes, producción diaria, cobro o inventario mínimo); **P2** mejora después del arranque; **P3** deseable. Ordenadas por prioridad y, dentro, por tema. Las cantidades en gramos, mililitros y piezas por disco no son preguntas: se piden como entrega de consumos medidos (ver Arranque).

| id | Prioridad | Pregunta | Hoy (verificado contra dev) | Opciones | Relacionadas | Origen |
|---|---|---|---|---|---|---|
| REC-18 | P1 | **Discos blancos de zirconia.** Nos dijeron que usan discos de color y también discos blancos, según el caso (REC-01). Los blancos, ¿se pintan con líquido colorante antes de meterlos al horno? **Para entenderla:** Si se pintan, el líquido es un material más que se descuenta del almacén. | No tiene recetas. | **A** Sí, se pintan con líquido; **B** No, se usan blancos | REC-01 | Laboratorio, 2026-11-19 · REC-01 |
| INV-51 | P2 | **Días para el consumo diario.** Para saber cuánto gastan al día, ¿cuántos días hacia atrás contamos? (la respuesta de INV-12 b hablaba de caducidad). **Para entenderla:** Con lo que gastan al día y lo que tarda el proveedor, el sistema calcula el mínimo de cada material. | No hay valor: sin él el consumo diario no se calcula. | Respuesta libre en el comentario (número de días) | INV-12 | Laboratorio, 2026-11-19 · INV-12; (a) cerrado: no quieren aviso de caducidad (David, 2026-11-26) |
| REC-20 | P2 | **Retenedores de los removibles.** La respuesta al inciso a de REC-07 habló de ortodoncia. La pregunta era por los retenedores (ganchos) de los removibles: ¿los doblan ustedes con alambre o los compran ya hechos? | No tiene recetas. | **A** Los doblamos con alambre; **B** Los compramos hechos | REC-07 | Laboratorio, 2026-11-19 · REC-07 |
| SUP-23 | P2 | **En qué área va cada paso.** Sus áreas son 8: Escaneo, Diseño, Anidado/Fresado/impresión, Ajuste, Montaje/terminado, Prostodoncia/removibles, Control de calidad y Logística (SUP-10). ¿En cuál de ellas va cada uno de estos pasos: inyección, estratificado, duplicado, retenedores, cementado y modelos? | Sus 8 áreas sustituyen a las 10 que cargamos de sus flujos; faltan ubicar estos pasos. | Respuesta libre en el comentario (paso → área) | SUP-10; SUP-22 | Laboratorio, 2026-11-19 · SUP-10; (a) cerrado: las 8 sustituyen a las 10 (David, 2026-11-26) |
| INV-49 | P1 | **Material surtido de un trabajo que ya se entregó.** Cuando se entrega un trabajo y en producción quedó material surtido que nadie registró como usado: (a) ¿normalmente se usó todo o sobra y se regresa? (b) ¿quién lo aclara y en cuánto tiempo? (c) ¿se puede entregar el trabajo antes de aclararlo? | La entrega cancela solo lo que estaba por surtir. Lo surtido queda en Inventarios › Material entregado con aviso a Almacén, que lo declara usado, perdido (con motivo) o devuelto. Mientras no lo aclare, la auditoría lo marca. | **A** Se entrega y Almacén lo aclara después, como hoy (propuesta); **B** No se entrega hasta aclararlo; **C** Al entregar, lo surtido se da por usado | INV-18, INV-25 | Jornada 26k 2026-11-19 §12.8 |

---

## 5. Finanzas

### Abiertas para el laboratorio

_Ninguna abierta para el laboratorio._

---

## 6. Logística

### Abiertas para el laboratorio

_Ninguna abierta para el laboratorio._

---

## 7. Operación

### Abiertas para el laboratorio

_Ninguna abierta para el laboratorio._

---

## 8. Plataforma

### Abiertas para el laboratorio

_Ninguna abierta para el laboratorio._

---

## 9. Barras

_Dudas que deja el apartado Barras del artefacto «Flujos de producción del laboratorio» frente a la lista de precios del 2026-10-30 y la respuesta a PRO-04 (Barras como línea propia). Su cuestionario es «Dudas sobre el apartado de Barras»._

### Abiertas para el laboratorio

| id | Prioridad | Pregunta | Hoy (verificado contra dev) | Opciones | Relacionadas | Origen |
|---|---|---|---|---|---|---|


---

## Decide David (no va al laboratorio)

Lista de lo que depende de David (2026-12-06). Se contesta en el cuestionario web «Decide David», https://claude.ai/artifact/GR9fc71LZVpzkhpJ8FACFj (generado de esta sección por `tools/cuestionarios/`; respuestas en `respuestas`, documentos `ID--david`). **Qué se barrió:** sus 277 fichas con encabezado en negrita, revisadas con una búsqueda de marcas de decisión (las 24 sin marca están en esta lista), sus 115 filas [C] y [O] (contadas con grep; las que ya traen decisión de David no se repiten aquí, salvo CFG-06 e INV-09, que mezclan decisión y valores abiertos), las fichas «en parte decididas» (DES-04, FIN-04, INV-02, CLI-04), los residuos de `ERP-INVENTARIOS-DECISIONES-ABIERTAS.md` y las filas de este archivo. **Qué falta revisar:** las fichas DEC-CAP-* de la sección de Captura de orden que no están en tablas, y las fichas de nivel [T] y [L] fuera de las listadas aquí; si alguna sigue abierta, todavía no está en esta lista. Cada fila dice qué hace hoy el sistema y las salidas posibles, sin recomendar. Cuando David contesta, la fila se borra de aquí y su respuesta se anota donde corresponda (`docs/DECISIONES-DISCREPANCIAS-SPEC.md`, o el archivo de decisiones del laboratorio si era un dato). «Ficha» es la entrada de `production-board-v2/docs/ERP-DECISIONES-PENDIENTES.md` (DP) o de `production-board-v2/docs/ERP-INVENTARIOS-DECISIONES-ABIERTAS.md` (INV) con el detalle; esos dos archivos no se borran.

### Pagos, finanzas y cobro

| id | Tema | Hoy | Opciones | Ficha |
|---|---|---|---|---|
| ARR-07 | Proveedor de CFDI (David, 2026-11-10: «después; aún no decide») | No hay timbrado. El laboratorio factura a mano en el SAT y quiere que los doctores emitan por la API de un proveedor externo. RFC y razón social se guardan como texto sin validar. | **A** Elegir proveedor de timbrado antes del piloto y construir la integración. **B** Seguir sin timbrado dentro del ERP en esta etapa. | `DECISIONES-RESPUESTAS-LABORATORIO-20261109.md` |
| PERM-FACTURAR (FIN-02 del registro) | Renombrar el permiso `finanzas.facturar` (ligada a ARR-07) | El permiso se llama «facturar» pero genera cargos y notas internas, no CFDI. | **A** Renombrarlo a notas internas y reservar un permiso nuevo para CFDI cuando exista el proveedor. **B** Dejar el nombre hasta decidir ARR-07. | No es la ficha FIN-02 de DP («Anticipos y notas de cargo», ya respondida) |
| DP·FIN-01 | Límite de crédito: bloquear o solo avisar | Al revisar una orden se avisa si excede el tope; la aprobación no consulta el límite. Solo bloquea por saldo vencido si `bloquear_con_vencido` está activo (en los datos de ejemplo, no). | **A** Solo avisar. **B** Bloquear o pedir autorización al exceder. | DP · FIN-01 |
| DP·FIN-03 | Incobrables | «Incobrable» es solo una marca de cobranza sin efecto en el saldo. | **A** Dejarlo como marca. **B** Castigo mediante nota de crédito con motivo, permiso específico y aprobación. | DP · FIN-03 |
| DP·FIN-09 | Depreciación de equipos | Línea recta, residual 5 %, factor 2, desde la compra; todo son valores de ejemplo. | **A** Línea recta con residual y fecha base que fije el laboratorio. **B** Saldos decrecientes con factor. | DP · FIN-09 |
| DP·FIN-11 | Métodos de pago a proveedores | Solo transferencia o efectivo. El laboratorio dijo que paga a crédito de 30 días, antes del envío o contra entrega (son condiciones, no métodos). | **A** Dejar los dos métodos. **B** Agregar cheque u otro si lo usa. | DP · FIN-11 |
| DP·FIN-14 | Precio de reposición de equipos | El equipo tiene costo de adquisición y fecha de reposición, sin precio actual. | **A** No registrarlo. **B** Campo opcional con fecha de cotización. | DP · FIN-14 |
| DP·FIN-15 | Ajustes de nómina por persona en la rentabilidad | No se reparten entre órdenes. | **A** No repartirlos y mostrarlos aparte. **B** Repartirlos entre las órdenes en que trabajó la persona. | DP · FIN-15 |
| D-PRO-04 (DP·PRO-04) | Costos de referencia del flujo y acciones sugeridas (se liga con FIN-06, «no se pide por ahora») | El tablero estima costos con valores de ejemplo (demora 310 por UP y día, espera 42/h, margen 540, retrabajo 420, cuello 1 150/h), rotulados como estimación. | **A** Que Finanzas fije los valores reales. **B** Apagar las estimaciones económicas hasta tener los datos de costo. | DP · PRO-04 (`produccion.costos`); las acciones sugeridas están en DP·PRO-05, más abajo |
| DP·INT-03 | ¿Los saldos exigen solo `finanzas.leer`? | Basta `ordenes.economia` o `finanzas.leer`. | **A** Mantener la convención y revisar quién tiene `ordenes.economia`. **B** Exigir solo `finanzas.leer` (toca Órdenes, Producción y Archivos). | DP · INT-03 |
| DP·INT-02 | Muestra mínima para la comparación por persona | Por persona solo con `destajo.leer` o `nomina.leer`, sin rankings; muestra mínima de ejemplo 5, y sin ella no se publican destacados. | **A** Conservar 5 como mínimo. **B** Que el laboratorio fije otra, o no publicar destacados nunca. | DP · INT-02 |
| AUD-126 | Aviso cuando sube el excedente de una factura (ya construido, `finanzas.excedente_subio`; quedó por autorización previa, no por respuesta directa) | Existe el aviso. | **A** Confirmar. **B** Revertirlo. | DP · AUD-126 |
| AUD-127 | Factura pagada cuyo excedente subió (ya construido, migración 079) | La factura queda marcada «pagada por encima de lo autorizado» y pide autorización posterior. | **A** Confirmar. **B** Revertirlo (por ejemplo, revertir el pago). | DP · AUD-127 |
| AUD-129 | Encender la regla «lo autoriza otra persona» sin pedir permiso | Sin código nuevo. | **A** Confirmar. **B** Pedir permiso también al encenderla. | DP · AUD-129 |
| AUD-130 | Aviso de excedente en factura pagada con la regla apagada (ya construido) | Existe el aviso. | **A** Confirmar. **B** Revertirlo. | DP · AUD-130 |
| AUD-131 | Estado de materiales de lo entregado o cancelado en las listas (ya construido) | La lista muestra «—»; el detalle sí lo calcula. | **A** Confirmar. **B** Volver a calcularlo en las listas (más lento). | DP · AUD-131 |

### Nómina y destajo

| id | Tema | Hoy | Opciones | Ficha |
|---|---|---|---|---|
| D-DES-01 | Qué ve el técnico de sus pagos | El técnico no ve nada de sus participaciones ni de su pago (403). Si el administrador le diera `destajo.leer`, vería los pagos de todos, porque las lecturas no filtran por persona. | **A** El técnico no ve pagos (como hoy). **B** Permiso nuevo «participaciones propias», filtrado por la persona de la cuenta, mostrando visitas y unidades; si además estimación o montos, hay que decirlo. | DP · DES-01 |
| D-DES-09 | Periodicidad de la nómina | No hay regla; solo un límite técnico de 63 días y un periodo en curso. La práctica real se pide en la entrega ARR-10. | **A** Fijar semanal, quincenal o mensual. **B** Esperar la práctica real que mande el laboratorio. | DP · DES-09 |
| D-DES-03, D-DES-06, D-DES-07 | Repetición frente a C7, saldo negativo y penalizaciones automáticas | La regla «repetición» está inactiva, así que una repetición se paga completa; una penalización es una marca manual; el saldo negativo se muestra como «sin pago» y no se arrastra. El laboratorio dijo que se descuenta 30 % al trabajador que causó el retrabajo (C7), pero la ley laboral limita descuentos y ya hay una decisión contraria (DEC-3). | **A** Pagar la repetición completa y descontar solo con marca manual (como hoy); saldo negativo sin arrastrar; penalizaciones manuales. **B** No pagar la repetición imputable al mismo técnico y descontar el 30 % (definir si sobre el precio o sobre el destajo, y confirmarlo con contador); arrastrar el saldo negativo al periodo siguiente; penalizaciones automáticas desde Calidad (exige CAL-01 y un criterio de imputabilidad). | DP · DES-03, DES-06, DES-07 |
| DES-17 | Pago de cada vuelta cuando un paso se repite | Cada vuelta del mismo paso paga completa. | **A** Seguir así. **B** Pagar reducido o nada a partir de la segunda vuelta. | |
| D-DES-04 (resto) | Redondeo del importe: ya decidido en centavos (AUD-16); falta si se redondea por línea o por total | Se redondea por línea. | **A** Por línea (como hoy). **B** Por total. | DP · DES-04 |
| DP·DES-08 (a) | Captura de la participación al completar la estación | La participación se registra después en Destajo; el avance del tablero la admite por API pero la interfaz no la envía. | **A** Seguir registrándola después en Destajo. **B** Capturarla al completar la estación. | DP · DES-08 |

### Producción, rutas y calidad

| id | Tema | Hoy | Opciones | Ficha |
|---|---|---|---|---|
| D-RUT-05 | Publicar rutas con pasos de tipo «opcional», «condicional», «paralelo» o «decisión», que no tienen significado definido | Se pueden publicar, con un aviso en el editor; todos se recorren en secuencia y 4 de las 7 rutas de ejemplo los usan. | **A** Seguir permitiéndolo con el aviso. **B** Bloquear la publicación (o pedir confirmación explícita) mientras esos tipos no tengan significado definido. | DP · RUT-05 |
| D-RUT-01 | Omitir un paso «opcional» | Todo paso se recorre; omitirlo es «Adelantar», solo con `produccion.supervisar`, y deja un evento de excepción. Ninguna ruta de ejemplo usa «opcional». | **A** Solo supervisión puede omitir, con motivo (como hoy). **B** Quien opera la estación puede omitir con motivo, sin destajo ni consumo de material de ese paso. | DP · RUT-01 |
| DP·RUT-02 | Paso «condicional» | Se recorre siempre y su material planificado se ofrece. | **A** Igual que «opcional» (omitir con motivo). **B** Condición automática desde un dato del trabajo; exige que el laboratorio defina cada condición y la lectura clínica. | DP · RUT-02 |
| DP·RUT-03 y PRO-15 | Paso «paralelo» y sinterizado de los hornos (7 a 7.5 h; el horno trabaja de noche) | El sinterizado cuenta como tiempo de persona (90 min en la ruta de ejemplo) más espera de la estación; «paralelo» corre en secuencia. | **A** Dejarlo como tiempo de persona. **B** Paso con tiempo de máquina desatendido (no ocupa persona ni destajo, sí fecha estimada). **C** Paralelismo real con sincronización, que cambia el modelo de la unidad de producción. | DP · RUT-03 |
| DP·RUT-04 | Paso «decisión» (bifurcación, pruebas del dentista; ligada a PRO-17 al laboratorio) | Se completa como cualquier paso; un resultado negativo es un regreso manual. | **A** Resultados estructurados por paso. **B** Ciclo completo de prueba con el dentista por Logística, como fase aparte. | DP · RUT-04 |
| DP·RUT-07 | Trabajo entre Calidad y Entrega | Se permite hacer trabajo después de la inspección final sin reinspeccionar. | **A** Permitirlo. **B** No publicar rutas así, o exigir nueva inspección. | DP · RUT-07 |
| D-RUT-08 | Sustituir la única estación de Calidad o de Entrega | Solo se pueden renombrar; hay un índice único por laboratorio. El laboratorio pidió poder retirar de uso sin borrar (PRO-28); faltan el estado «pendiente de enrutamiento» y la sustitución. | **A** Solo renombrar. **B** Procedimiento de sustitución que reasigne las rutas publicadas. | DP · RUT-09 |
| PRO-26 | Qué cuenta como tiempo de trabajo en el tablero (incluye el horario laboral y las pausas) | El tiempo es corrido, desde «Iniciar en estación» hasta la salida; no hay pausas. Ya existe un calendario laboral configurable, pero esta medición no lo usa. | **A** Tiempo corrido, rotulado. **B** Contar solo horas hábiles del calendario y registrar pausas dentro de una visita. | DP · INT-17 |
| PRO-29 (resto) | Usuarios simultáneos y escrituras en el pico para las pruebas de carga (el volumen ya está: 26 000 órdenes al año) | El arnés usa 20 sesiones y 1 escritura cada 360 s; «20 a la vez» es un supuesto. | **A** Conservar el supuesto de 20 y medir con dos ritmos de escritura (1 cada 10 s y 1 por segundo). **B** Pedir al laboratorio cuántas personas usan el ERP a la vez y cuántas capturas por hora en el pico. | DP · D-A6 |
| DP·CAL-01 | Estación de origen de la no conformidad | Solo se guarda dónde se detectó el defecto. | **A** Seguir así. **B** Campo opcional «estación de origen», elegido de la lista. | DP · CAL-01 |
| CAL-06 (c) | Registrar cuántas veces se repite un modelo con burbujas o rotura | El regreso se elige a mano y no hay conteo. | **A** No llevar conteo. **B** Registrar cada repetición del modelo con motivo y contarlas. | |
| CAL-12 | Registro de reclamos del dentista | Un reclamo no se registra; solo hay no conformidades internas de Calidad. | **A** No construir el registro de reclamos. **B** Crear el reclamo ligado al trabajo y a su inspección original. | |
| DP·EQU-03 | Quién registra fallas y bloqueos de equipos | El técnico que detecta una falla recibe 403; no existe un rol de mantenimiento. `equipos.gestionar` solo lo tienen Administración y Almacén. | **A** Dejar el registro en Almacén y Administración. **B** Permiso nuevo «reportar falla» para el técnico, sin poder liberar bloqueos. | DP · EQU-03 |
| SUP-13 | Quién valida y publica las recetas (permiso `produccion.recetas`) | El permiso lo trae Coordinación de producción en la propuesta de roles; Administración lo tiene por defecto. | **A** Confirmarlo para Coordinación de producción (la jefa de producción). **B** Otro puesto (por ejemplo un director), una vez creados los roles de N5. | |

### Logística, avisos y clientes

| id | Tema | Hoy | Opciones | Ficha |
|---|---|---|---|---|
| Envío en ruta (LOG-01 del cuestionario) | Quién corrige un envío en ruta | Un envío ya cargado («en ruta») no se puede editar ni cancelar (409 `ENVIO_NO_EDITABLE` / `ENVIO_NO_CANCELABLE`). Solo se cierra con entrega, devolución («no entregado») o retiro de la parada. | **A** Dejarlo así; lo corrige el mensajero marcando devolución. **B** Permitir que alguien de Logística (¿quién?) corrija un envío en ruta, con motivo y bitácora. | |
| DP·LOG-02 | Transferencias en ruta | El mensajero solo recibe efectivo. | **A** Las transferencias las registra Finanzas. **B** El mensajero puede recibir comprobantes de transferencia. | DP · LOG-02 |
| DP·TRV-02 | Mensajería externa (correo, WhatsApp, push) | Solo hay avisos en el panel; «enviar» una OC o un recall es un registro interno. | **A** Seguir sin mensajes externos. **B** Correo SMTP del laboratorio solo para OC y recall, sin datos clínicos y con bitácora. | DP · TRV-02 |
| DP·INV-04 | Aviso externo de recall (depende de TRV-02) | El recall calcula las clínicas afectadas pero no avisa fuera. | **A** Registrar dentro del recall el aviso manual (quién, cuándo, a quién). **B** Envío automático (exige resolver TRV-02). | DP · INV-04 |
| DP·INV-05 | Envío de la orden de compra (depende de TRV-02) | La OC no se envía desde el sistema; «enviar» es un registro interno. | **A** Registro interno con PDF. **B** Envío externo. | DP · INV-05 |
| DP·DEN-02 | Cuenta de dentista independiente con un solo dentista | Un independiente admite un solo dentista. | **A** Confirmarlo (un consultorio con varios dentistas se da de alta como clínica). **B** Permitir varios en una cuenta independiente. | DP · DEN-02 |

### Inventarios

| id | Tema | Hoy | Opciones | Ficha |
|---|---|---|---|---|
| G-INV-01 | Quién convierte «faltante» en «reservado» al llegar material | Lo que estaba «faltante» no pasa solo a «reservado»; el evento `material_surtido` existe pero nadie lo consume. | **A** Automático al recibir el material. **B** Manual; lo convierte Almacén. | `specs/15-inventarios/spec.md` D-6 |
| G-INV-02 | Encender «material por faltar» y su severidad | Inventarios avisa a Surtido «el material no alcanza» como advertencia; la regla de Inteligencia no trae valor en la instalación real (solo en datos de ejemplo: activa, advertencia). | **A** Encenderla con severidad advertencia. **B** Encenderla con severidad crítica (o dejarla apagada). | |
| D12 | Quién cierra el mes y qué día (ya decidido que habrá cierre mensual que congele el periodo) | No existe cierre mensual. | **A** Lo cierra una persona de Dirección el día 1 hábil del mes siguiente. **B** Lo cierra Finanzas o Almacén otro día. | INV · D12 |
| D14 | Si el laboratorio paga fletes (ya decidido sumar fletes e importación al costo cuando haya documento) | Los fletes no se suman al costo. | **A** El laboratorio confirma que los paga y se construye la suma. **B** Si no los paga, no se construye nada. | INV · D14 |
| D22 | Días reales de entrega por proveedor para el mínimo calculado (ya decidido el cálculo) | El mínimo lo captura Almacén a mano; el cálculo «consumo × entrega + seguridad» está por construir y el aviso por pedido tardío espera el dato `lead_time_days`. El laboratorio solo dijo «más de un día». | **A** Que el laboratorio dé los días de entrega por proveedor (hoja COM-01). **B** Cargar un plazo por segmento (un día, más de un día, recurrente) sin días exactos. | INV · D22 |
| INV-09 | Conteo de arranque: quién lo levanta (ya respondido: carga con lote, caducidad y costo; se cuenta el día del arranque) | La carga inicial exige artículo, almacén, cantidad, lote, caducidad y costo (CSV). | **A** Lo levanta el almacenista con un responsable de dirección. **B** Lo levanta una persona externa al almacén. | |
| INV-40 | Refacciones de equipo usadas en mantenimiento | No descuentan inventario. | **A** No se descuentan (como hoy). **B** Se descuentan al cerrar la orden de mantenimiento. | DP · E-15 |
| DEC-INV-11 | Extensiones de Inventarios sin decidir: básculas, herramientas y ubicaciones con saldo (atributos técnicos y vida útil ya respondidos; sedes apagadas) | Nada de eso existe; las mediciones externas se capturan a mano. | **A** Declarar cerrada la lista (sin extensiones). **B** Conservar básculas, herramientas y ubicaciones como ideas futuras sin decidir. | INV · DEC-INV-11 |


### Sin decisión conocida

Filas que el registro daba por decididas con una referencia que no las contiene; no se sabe qué se decidió.

| id | Tema | Hoy | Opciones | Ficha |
|---|---|---|---|---|
| PRO-21 | El registro la daba por «Decidida (10-30 §6)», pero `DECISIONES-RESPUESTAS-LABORATORIO-20261030.md` no la tiene y no se sabe qué asunto era | No hay requisito conocido ni código ligado. | **A** David dicta qué asunto era y qué se decidió. **B** Se borra la fila por no tener definición. | `specs/14-produccion/spec.md` D-18 |
| D-DES-10 | El registro la daba por «Decidida (10-30 §6)», pero esa sección no tiene la fila y no se sabe qué asunto era | No hay requisito conocido ni código ligado. | **A** David dicta qué asunto era y qué se decidió. **B** Se borra la fila por no tener definición. | `specs/10-nomina/spec.md` PEND-10-010 |
| PRO-36 | El registro la daba por «Decidida (10-30)» con la nota «ver `ActualizadoHace.jsx`; el valor de 15 minutos del informe no se encontró en el código»; el id no está en el archivo de 10-30 | Se desconoce qué se decidió; el componente `ActualizadoHace.jsx` existe. | **A** David dicta qué asunto era y qué se decidió. **B** Se borra la fila por no tener definición. | |
| INV-24 | El registro la daba por «Construido (D8)» (10-30 §3), pero D8 no consta en `DECISIONES-RESPUESTAS-LABORATORIO-20261030.md` | Se desconoce la decisión de fondo; el registro solo decía «construido». | **A** David dicta qué decisión era y se verifica contra el código. **B** Se borra la fila por no tener definición. | |
| REC-15, REC-16, REC-17, X6, X11 | El registro las daba por «No aplican (migración 218)» (10-30 §3), pero ese archivo no las trae | La migración 218 quitó ortodoncia, guardas y servicios del catálogo; el vínculo con estas preguntas solo estaba en esa nota. | **A** Confirmar que no aplican por la migración 218. **B** David dice cuáles siguen vigentes. | |
| PRO-T5 | El registro la daba por «Sin hora de corte; cerrada» (11-09), pero `DECISIONES-RESPUESTAS-LABORATORIO-20261109.md` no la tiene | No hay hora de corte en el sistema (DP16 la quitó de las fechas). | **A** Confirmar que no hay hora de corte. **B** David pide una hora de corte. | |

### Valores aplicados por omisión, sin respuesta de David (revisables)

| id | Tema | Hoy | Opciones | Ficha |
|---|---|---|---|---|
| D-DES-05 | ¿Se paga por la cantidad del trabajo de la UP o por las piezas que registra cada técnico? El registro la daba por «Se paga por la cantidad del trabajo» (10-30), pero ese archivo no la contiene | Se paga por la cantidad del trabajo (valor por omisión), sin respuesta de David. | **A** Confirmar la cantidad del trabajo. **B** Pagar por las piezas que registra cada técnico. | DP · DES-05 |
| D-A2 | Qué tan reciente debe ser la auditoría de inventario que calcula Salud | Se aplicó y construyó el valor por omisión, sin respuesta de David. | **A** Confirmar el valor por omisión. **B** David fija otro. | DP · D-A2 |
| D-A5c | Temporizador interno en fronteras temporales | Aplicada por omisión el 2026-10-15, sin respuesta de David. | **A** Confirmar lo aplicado. **B** David pide otra cosa. | DP · D-A5c |
| D-A7 | Marcas que invalidan Producción sin cambiar su fuente | Valor por omisión: no se hace nada, sin respuesta de David. | **A** Confirmar que no se hace. **B** David pide que sí se invaliden. | DP · D-A7 |
| D-A8 | Reloj del corte de Producción | Valor por omisión: se usa el reloj del POST, sin respuesta de David. | **A** Confirmar el reloj del POST. **B** David pide otro reloj. | DP · D-A8 |
| DP·INV-03 | ¿Puede el técnico cerrar una unidad abierta, con el remanente registrado como merma? (el defecto se corrigió; la pregunta de fondo no tiene respuesta) | Cerrar con remanente exige `inventario.ajustar` (Almacén) y la interfaz oculta el control al técnico. | **A** Dejarlo así: solo Almacén cierra con merma. **B** El técnico cierra y la merma queda registrada, con aprobación o sin ella (David lo dice). | DP · INV-03 |

### Lo que sigue abierto de fichas decididas en parte

| id | Tema | Hoy | Opciones | Ficha |
|---|---|---|---|---|
| DP·FIN-04 | Devolver dinero a un cliente (pago de más, anticipo no usado). Ya se decidió que el anticipo de una orden cancelada antes de producción vuelve a ser saldo a favor | No existe el reembolso de dinero. | **A** No hay reembolsos; todo queda como saldo a favor. **B** Registro de reembolso con permiso propio y quien lo autoriza (David dice quién). | DP · FIN-04 |
| DP·INV-02 | Números de serie de artículos (la parte de «no caduca» ya está decidida y construida; el laboratorio dijo que cada variante es un artículo y que se rastrea por lote) | El inventario no maneja números de serie (los equipos sí). | **A** No manejar números de serie. **B** Manejarlos para los artículos que David indique. | DP · INV-02 |
| DP·CLI-04 | Si se registra cada lectura del detalle clínico de una orden (quién, cuándo, qué orden). Ya se decidió dónde se muestra el detalle | La bitácora solo registra cambios, no lecturas. | **A** No registrar lecturas. **B** Registrar cada lectura. | DP · CLI-04 |

### Fichas opcionales [O] de `ERP-DECISIONES-PENDIENTES.md` sin decisión de David

Cada fila repite lo que dice la ficha; la redacción completa está en ella.

| id | Tema | Hoy | Opciones | Ficha |
|---|---|---|---|---|
| DP·RUT-08 | ¿Se puede quitar la ruta asignada a una variante (estado «pendiente de enrutamiento»)? | No: una ruta asignada no se desactiva ni cambia de línea (informe Rutas §6) | **A** Dejarlo así: una ruta asignada no se quita. **B** Permitir quitarla, con un estado «pendiente de enrutamiento» que impida aprobar o incorporar trabajos de esa variante. | DP · RUT-08 |
| DP·RUT-10 | ¿La tolerancia del 10 % del aviso de tiempo real contra estándar debe ser configurable? | Fija en el código, heredada del prototipo (informe Rutas §6); desde SPEC-PRODUCCION D-P4 el aviso vive en Producción › Capacidad y Supervisión de rutas se retiró | **A** Dejar la tolerancia fija en 10 %. **B** Hacerla configurable en Producción. | DP · RUT-10 |
| DP·EQU-06 | ¿El uso se registra por incrementos diarios o por lectura de horómetro? | Registro manual de horas y ciclos, con ajustes con motivo; trabajos de la estación derivados de los eventos de UP, por estación y no por máquina (informe Equipos §1 y §6) | **A** Seguir con el registro manual de horas y ciclos. **B** Usar lectura de horómetro donde exista. | DP · EQU-06 |
| DP·EQU-07 | ¿De dónde sale el dato de desgaste? | Evaluación manual (`equipment.wear_level`, `apps/api/migrations/027_equipos.sql:36-37`) | **A** Dejar la evaluación manual del desgaste. **B** Que el dato salga de otra fuente (David dice cuál). | DP · EQU-07 |
| DP·EQU-08 | ¿Cerrar una orden de mantenimiento exige el checklist completo? | No se exige (informe Equipos §6) | **A** No exigir el checklist al cerrar la orden de mantenimiento. **B** Exigirlo en los preventivos, como opción configurable. | DP · EQU-08 |
| DP·DES-14 | ¿La prioridad que da penalización (configurable, sin valor de fábrica; ya no hay bono, CX-07) es la de la orden al registrar la participación o la del momento del trabajo? | Se toma al registrar (informe Destajo §6) | **A** La prioridad de la orden al registrar la participación (como hoy). **B** La prioridad del momento en que se hizo el trabajo. | DP · DES-14 |
| DP·INV-07 | ¿Hace falta un calendario de conteos cíclicos? | La frecuencia no es un ajuste: «cada conteo se crea en Inventarios cuando se necesita» (`estructura.js:530`) | **A** Sin calendario: cada conteo se crea cuando se necesita (como hoy). **B** Calendario de conteos cíclicos por clase de artículo. | DP · INV-07 |
| DP·FIN-06 | ¿El comprobante de pago es obligatorio? | Opcional; archivo de la entidad «pago» (`modulos/finanzas.js:95`) | **A** Comprobante opcional (como hoy). **B** Obligatorio para las transferencias. | DP · FIN-06 |
| DP·FIN-07 | ¿Qué fórmula usa el DSO? | (saldo al cierre ÷ cargos del periodo) × días del periodo (`apps/api/src/dominio/inteligencia-kpis.js:108-109`) | **A** Dejar la fórmula actual del DSO (saldo al cierre ÷ cargos del periodo × días). **B** Usar el saldo promedio. | DP · FIN-07 |
| DP·LOG-05 | ¿Qué se hace con un faltante de caja (quién lo absorbe, si requiere aprobación)? | La diferencia exige motivo y genera aviso (`apps/api/src/modulos/logistica/comandos-caja.js:57-76`) | **A** Como hoy: se exige motivo y se avisa; la resolución se hace fuera del sistema. **B** Registrar en el sistema quién absorbe el faltante y si requiere aprobación. | DP · LOG-05 |
| DP·LOG-06 | ¿Recepción (mostrador) opera recolecciones? | Requiere `logistica.operar`; Recepción solo lee (`010_base_erp.js:25`) | **A** Que Recepción solo lea las recolecciones (como hoy). **B** Un permiso específico para que Recepción las opere. | DP · LOG-06 |
| DP·LOG-07 | ¿El almacén de salida se vincula con Inventarios? | Independientes: ubicar no mueve existencias (informe Logística §6) | **A** Dejar el almacén de salida independiente de Inventarios (como hoy). **B** Vincularlos para que ubicar mueva existencias. | DP · LOG-07 |
| DP·LOG-08 | ¿Impresión física de etiquetas? | Solo hay vista de etiqueta (informe Logística 2 §6) | **A** Solo vista de la etiqueta (como hoy). **B** Imprimirla desde el navegador con formato de etiqueta. | DP · LOG-08 |
| DP·LOG-15 | Fase 3: ¿el tablero debe ocultar «Entregar» para UP que están en un envío vigente, o mostrar «en envío CONS-x, entregar desde Logística»? | Se ofrece «Entregar» y el servidor siempre responde 409 `UNIDAD_EN_ENVIO_LOGISTICO` con el envío (`tests/logistica-cierre-browser.mjs` paso 4) | **A** Ofrecer «Entregar» y responder con el error (como hoy). **B** Mostrar «en envío CONS-x, entregar desde Logística» en lugar del botón. | DP · LOG-15 |
| DP·LOG-16 | Fase 3: para roles de solo lectura, ¿los controles se ocultan o se muestran deshabilitados? | En el cierre de Logística se ocultaron los de bultos, paradas y entrega (Consolidador, Despacho, Mensajero); el resto del módulo los muestra deshabilitados. Sin convención única | **A** Dejar cada módulo como está (Logística oculta los controles; el resto los muestra deshabilitados). **B** Una sola convención para todo el ERP (David elige ocultar o deshabilitar). | DP · LOG-16 |
| DP·DEN-04 | ¿Qué ve la clínica en la vista previa del portal (estado comercial, % de avance, límite de crédito)? | Vista interna según la configuración del portal (informe Dentistas §6) | **A** Dejar la vista interna según la configuración del portal. **B** Definir qué ve la clínica (estado comercial, % de avance, límite de crédito) cuando se planee el acceso externo. | DP · DEN-04 |
| DP·DEN-06 | ¿Qué permite exactamente `dentistas.notas`? | Registrar notas y resolver alertas (informe Dentistas §3) | **A** Dejar el permiso como está: registrar notas y resolver alertas. **B** Cambiar lo que permite (David dice cómo). | DP · DEN-06 |
| DP·DEN-07 | ¿Los nombres de clínica deben ser únicos? | No se exige (informe Dentistas §6) | **A** No exigir nombres únicos (como hoy). **B** Advertir duplicados sin impedirlos. | DP · DEN-07 |
| DP·CFG-02 | ¿Se necesita importar precios desde archivo? ¿Excel (.xlsx) o CSV? | Botón deshabilitado; el motivo es técnico: «falta librería» (informe Configuración §4). Los precios ya se cambian en lote con motivo | **A** No importar precios desde archivo. **B** Importar CSV con vista previa, usando el lote con motivo. **C** Importar Excel (exige una librería nueva). | DP · CFG-02 |
| DP·CFG-03 | ¿Los perfiles de área (p. ej., Coordinación) ven en Configuración solo lo que pueden editar, o también lo que pueden leer, con candado? | Ven lo legible con candado (matriz :220: coordinación 12 categorías) | **A** Que los perfiles de área vean también lo que solo pueden leer, con candado (como hoy). **B** Que vean solo lo que pueden editar. | DP · CFG-03 |
| DP·CFG-04 | ¿Idioma inglés y tema visual? | No existen (informe Configuración §6) | **A** No tener idioma inglés ni tema visual (como hoy). **B** Construirlos. | DP · CFG-04 |
| DP·CFG-05 | ¿Carga del logotipo? | No disponible (informe Configuración §4) | **A** Sin carga de logotipo (como hoy). **B** Subirlo como archivo. | DP · CFG-05 |
| DP·INT-01 | ¿Qué es un cliente inactivo y debe existir un «riesgo por cliente»? | Alerta de inactivos con el rango 31–60 días; el «riesgo» del prototipo se retiró (informe Inteligencia §4) | **A** Alerta de inactivos por días sin pedir (31–60) y sin «riesgo por cliente» (como hoy). **B** Crear un «riesgo por cliente» con criterios que David defina (mora, caída de volumen, no conformidades). | DP · INT-01 |
| DP·INT-07 | ¿La cobertura global se pondera? | Promedio simple: varía según el rol, 83,3 % con economía y 80,0 % sin ella (`dominio/inteligencia-kpis.js:155-156`; informe Inteligencia §6) | **A** Promedio simple de coberturas (como hoy). **B** Ponderar por fuente crítica, o mostrar solo las coberturas por fuente. | DP · INT-07 |
| DP·INT-08 | ¿Un solo juego de rangos de antigüedad para Finanzas e Inteligencia? | Dos ámbitos: `finanzas.aging` [30, 60, 90] e `inteligencia.alertas.rangos_cartera` (1–30, 31–60, 61–90, 91+) (`semillas/090_inteligencia.js:6-9`) | **A** Dos juegos de rangos de antigüedad, uno en Finanzas y otro en Inteligencia (como hoy). **B** Que Inteligencia use los de Finanzas. | DP · INT-08 |
| DP·INT-09 | ¿Una entrega anterior al inicio de la ventana cuenta como «dentro»? | Cuenta como «antes», fuera de ventana (`dominio/inteligencia-modulos.js:133-137`) | **A** Una entrega anterior a la ventana cuenta como «antes», fuera de ventana (como hoy). **B** Cuenta como «dentro». | DP · INT-09 |
| DP·INT-10 | ¿Dirección puede gestionar estrategias y metas? | No tiene `inteligencia.gestionar` (`010_base_erp.js:24`) | **A** Dirección no gestiona estrategias ni metas (como hoy). **B** Darle `inteligencia.gestionar`. | DP · INT-10 |
| DP·INT-11 | ¿Quién registra el pronóstico semanal y cuándo? | Registro manual con `inteligencia.gestionar` antes de la semana (`modulos/inteligencia.js:513-514`) | **A** Registro manual con `inteligencia.gestionar` antes de la semana (como hoy). **B** Un responsable fijo, por ejemplo el viernes, o registro automático. | DP · INT-11 |
| DP·INT-12 | ¿Se retira el campo «frescura esperada»? | No aplica, porque Inteligencia lee en línea (`estructura.js:723`) | **A** Conservar el campo «frescura esperada». **B** Retirarlo (no aplica porque Inteligencia lee en línea). | DP · INT-12 |
| DP·INT-13 | ¿Cómo se calcula la rotación? | Estimación con el valor al corte (Inventarios no guarda valor histórico) (`dominio/inteligencia-kpis.js:123-125`) | **A** Estimar la rotación con el valor al corte, rotulada (como hoy). **B** Guardar el valor mensual del inventario para calcularla. | DP · INT-13 |
| DP·INT-14 | ¿Se requieren MTBF y MTTR de equipos? | No se calculan; hay fallas y órdenes correctivas con fechas (informe Equipos §1) | **A** No calcular MTBF ni MTTR (como hoy). **B** Calcularlos (David define la fórmula). | DP · INT-14 |
| DP·INT-15 | ¿Se evalúa el desempeño de proveedores? | No: «sin evaluación de desempeño» (`apps/web/src/components/inteligencia/InventarioCompras.jsx:104`) | **A** No evaluar el desempeño de proveedores (como hoy). **B** Evaluarlo con criterios que David defina (puntualidad, calidad, precio). | DP · INT-15 |
| DP·INT-16 | Fase 3: ¿la barra ejecutiva fija debe mostrar también la precisión del pronóstico y la eficiencia de flujo? | Por diseño muestra 5 indicadores y el cuello de botella, que abre Capacidad (SPEC-PRODUCCION D-P9); ambos se ven en Producción › Analítica (el resumen lateral se retiró, RP-10) (`tests/estimaciones-browser.mjs`) | **A** Mantener la barra con 5 indicadores y el cuello de botella (como hoy). **B** Agregar la precisión del pronóstico y la eficiencia de flujo. | DP · INT-16 |
| DP·INT-18 | Fase 3: ¿el trabajo de un paso que termina en regreso cuenta como proceso? ¿La estancia en Entrega es espera? | Solo cuentan como proceso las visitas que terminan en «salida»; el resto suma al ciclo (`docs/ERP-ESTIMACIONES.md` §2) | **A** Contar como proceso solo las visitas que terminan en «salida» (como hoy). **B** Contar también el paso que termina en regreso, o tratar la estancia en Entrega como espera (David dice cuál). | DP · INT-18 |
| DP·INT-19 | Fase 3: ¿validar el pronóstico (backtest y deriva, que pide el contrato de origen de Inteligencia), cómo tratar las semanas con pronóstico 0 y si se mantiene la ventana de 26 instantáneas? | Se excluyen las semanas con pronóstico 0 y se promedian las 26 instantáneas más recientes (`dominio/inteligencia.js`, `LIMITE_INSTANTANEAS`) | **A** Seguir como hoy: sin backtest, se excluyen las semanas con pronóstico 0 y se promedian 26 instantáneas. **B** Validar con backtest cuando haya historia real suficiente. | DP · INT-19 |
| DP·INT-21 | Fase 3: `produccion.tablero.medir_tiempo_estacion` no tiene efecto: ¿se retira o debe controlar algo? | Los tiempos por estación se registran siempre con los eventos; el ajuste lleva la marca «pendiente» desde la fase 3 | **A** Dejar el ajuste sin efecto, con la marca «pendiente». **B** Retirarlo. | DP · INT-21 |
| DP·INT-22 | Fase 3: valores de partida de la simulación (20 %, 15 %, +2 UP/día) y el modelo de capacidad con la estación de menor capacidad | Decisiones técnicas reversibles, documentadas en `docs/ERP-ESTIMACIONES.md` y probadas en `tests/estimaciones-simulacion.test.mjs` | **A** Conservar los valores de partida de la simulación (20 %, 15 %, +2 UP/día). **B** Otros valores (David los fija). | DP · INT-22 |

### Valores de ejemplo [C] de `ERP-DECISIONES-PENDIENTES.md` por confirmar o reemplazar

Son valores que hoy trae el sistema como ejemplo. Si la respuesta depende de datos que solo tiene el laboratorio, David lo dice y el dato se pide al laboratorio con una fila en las abiertas.

| id | Tema | Hoy | Opciones | Ficha |
|---|---|---|---|---|
| DP·ORD-03 | ¿Prefijo y largo del folio de orden? | `ordenes.folio` = {prefijo «OT-», relleno 4} (`010_base_erp.js:113`) | **A** Confirmar los valores de ejemplo de la columna «Hoy». **B** David fija otros valores. | DP · ORD-03 |
| DP·CAL-02 | ¿Cuáles son los criterios reales del checklist de inspección por línea? | Checklist «Inspección final» con criterios genéricos (`semillas/015_catalogo_flujo.js:132-133`); AGENTS.md prohíbe inventar reglas clínicas | **A** Confirmar los valores de ejemplo de la columna «Hoy». **B** David fija otros valores. | DP · CAL-02 |
| DP·CAL-03 | ¿Política de no conformidades? | `calidad.no_conformidades` = {exigir_causa: no, retrabajo regresa a estación: sí, materiales incompletos: advertir} (`010_base_erp.js:151`) | **A** Confirmar los valores de ejemplo de la columna «Hoy». **B** David fija otros valores. | DP · CAL-03 |
| DP·PRO-02 | ¿Capacidad y estándares por estación? | `produccion.capacidad`: capacidad por día, minutos estándar, espera base, personal y turno por estación (`010_base_erp.js:127-134`) | **A** Confirmar los valores de ejemplo de la columna «Hoy». **B** David fija otros valores. | DP · PRO-02 |
| DP·PRO-03 | ¿Pesos del índice de cuello de botella, umbrales de saturación y meta de entregas a tiempo? (en pantalla «Cuello de botella y saturación» desde SPEC-PRODUCCION §7) | `produccion.restricciones` = pesos 45/25/15/15; saturación 60/85/100; meta 95 % (`010_base_erp.js:135`) | **A** Confirmar los valores de ejemplo de la columna «Hoy». **B** David fija otros valores. | DP · PRO-03 |
| DP·PRO-06 | ¿Reglas del tablero? | `produccion.tablero` = avance automático al liberar: sí; permitir devolución: sí; mostrar entregadas: no; medir tiempo por estación: sí (`010_base_erp.js:124`) | **A** Confirmar los valores de ejemplo de la columna «Hoy». **B** David fija otros valores. | DP · PRO-06 |
| DP·EQU-05 | ¿Valores de mantenimiento y vida útil? | `equipos.mantenimiento` = recordatorio activo, 7 días; aviso de uso al 85 %; evidencia obligatoria al cerrar; **bloqueo automático en falla crítica**. `equipos.vida_util` = 5 años; evaluar al 75 %; evaluar con desgaste alto; estimar reposición … | **A** Confirmar los valores de ejemplo de la columna «Hoy». **B** David fija otros valores. | DP · EQU-05 |
| DP·DES-11 | ¿Qué evidencia hace pagable una participación? ¿Se paga el trabajo parcial? | `destajo.reglas_estacion` = evidencia «declarada»; pagar parcial: no (`semillas/050_destajo.js:63`) | **A** Confirmar los valores de ejemplo de la columna «Hoy». **B** David fija otros valores. | DP · DES-11 |
| DP·DES-12 | ¿Tarifas, multiplicadores, penalizaciones y reglas por empleado? (sin bonos ni colaborador desde CX-07 y CX-08) | Tarifas por estación × línea; multiplicadores 1,00 / 1,15 / 1,30; complejidad por defecto «simple»; penalizaciones retrabajo 15 %, NC 10 %; reglas por empleado «advertir» (`semillas/050_destajo.js:49-62`) | **A** Confirmar los valores de ejemplo de la columna «Hoy». **B** David fija otros valores. | DP · DES-12 |
| DP·INV-08 | ¿Qué es un SKU crítico? | Los puntos de reorden que Inventarios marca como críticos (`critico_pct_minimo` 50 %), más la regla `skus_reorden` de Inteligencia con severidad «advertencia» (`semillas/096_inteligencia_f2.js:26-28`). El campo «skus-criticos» del prototipo no se usa (informe … | **A** Confirmar los valores de ejemplo de la columna «Hoy». **B** David fija otros valores. | DP · INV-08 |
| DP·FIN-08 | ¿Tramos de antigüedad, estimaciones del flujo y política de crédito? | `finanzas.aging` = [30, 60, 90] (`semillas/070_finanzas.js:13`). `finanzas.estimaciones_flujo` = material por línea 34 / 28 / 40 / 32 %, mano de obra 1,8 por minuto (`070_finanzas.js:14`). `finanzas.credito` = 30 días; avisar tope: sí; bloquear con vencido … | **A** Confirmar los valores de ejemplo de la columna «Hoy». **B** David fija otros valores. | DP · FIN-08 |
| DP·FIN-10 | ¿Días de crédito de cada proveedor? | `finanzas.cxp` = 30 por defecto; PRV-A 15, PRV-C 21 (`semillas/095_finanzas_cxp.js:14`) | **A** Confirmar los valores de ejemplo de la columna «Hoy». **B** David fija otros valores. | DP · FIN-10 |
| DP·LOG-09 | ¿Receta de empaque y sello? | `logistica.empaque` = 5 pasos (caja rígida, bolsa anti-humedad, etiqueta, foto opcional, sello numerado); número de sello no obligatorio | **A** Confirmar los valores de ejemplo de la columna «Hoy». **B** David fija otros valores. | DP · LOG-09 |
| DP·LOG-10 | ¿Capacidad de ruta, política al exceder, ubicación previa y ventanas? | `logistica.despacho` = consolidar por ruta; 6 bultos por ruta; **«bloquear»** al exceder; ubicación exigida antes de rutear; ventana preferida «am»; ventanas 09–11, 13–15 y 16–18 | **A** Confirmar los valores de ejemplo de la columna «Hoy». **B** David fija otros valores. | DP · LOG-10 |
| DP·LOG-11 | ¿Evidencia y entrega parcial? | `logistica.entrega` = evidencia obligatoria; entrega parcial permitida | **A** Confirmar los valores de ejemplo de la columna «Hoy». **B** David fija otros valores. | DP · LOG-11 |
| DP·LOG-12 | ¿Umbrales de alerta? | `logistica.alertas` = 4 h bulto sin ubicar; 8 h en ruta sin acuse; 24 h efectivo en custodia; 6 h de riesgo de entrega; 1 día de recolección sin vincular | **A** Confirmar los valores de ejemplo de la columna «Hoy». **B** David fija otros valores. | DP · LOG-12 |
| DP·LOG-13 | ¿Tránsito por zona? | `logistica.transito` = norte 95, centro 40, sur 120 min; 60 por defecto | **A** Confirmar los valores de ejemplo de la columna «Hoy». **B** David fija otros valores. | DP · LOG-13 |
| DP·LOG-14 | ¿Catálogo de incidencias, y plazo y responsable para vincular recolecciones? | Catálogo `incidencias_logistica` con 6 tipos (semilla 065); plazo de 1 día (LOG-12); el responsable no está definido | **A** Confirmar los valores de ejemplo de la columna «Hoy». **B** David fija otros valores. | DP · LOG-14 |
| DP·DEN-09 | ¿Estados, transiciones, efecto en la aprobación y visibilidad del portal por defecto? | `clientes.transiciones`: alta como prospecto o activo; prospecto → activo o inactivo; activo → suspendido o inactivo; suspendido → activo o inactivo; inactivo → activo (`semillas/075_crm.js:7-15`). `clientes.estados`: suspendido e inactivo bloquean la … | **A** Confirmar los valores de ejemplo de la columna «Hoy». **B** David fija otros valores. | DP · DEN-09 |
| DP·INT-04 | ¿Severidades y umbrales de las alertas? | Cartera vencida: crítica, desde 61 días y **5 000 MXN**. Clientes inactivos: advertencia, rango 31–60. Clientes nuevos: info. Órdenes vencidas: crítica. Materiales faltantes: advertencia. Falla de equipo: crítica. Mantenimiento vencido: advertencia. SKU bajo … | **A** Confirmar los valores de ejemplo de la columna «Hoy». **B** David fija otros valores. | DP · INT-04 |
| DP·INT-05 | ¿Valores de las metas? | Entregas por día 12; margen 35 % (meta económica). El tiempo de ciclo se fija desde la pantalla | **A** Confirmar los valores de ejemplo de la columna «Hoy». **B** David fija otros valores. | DP · INT-05 |
| DP·INT-06 | ¿Parámetros del tablero? | Periodo «mes»; clientes activos 90 días; muestra mínima 5; por caducar 90 días; pronóstico con 4 semanas; cobertura mínima 90 %; umbrales de retrabajo, precisión y capacidad libre | **A** Confirmar los valores de ejemplo de la columna «Hoy». **B** David fija otros valores. | DP · INT-06 |
| DP·PRO-05 | ¿Acciones sugeridas por cuello de botella? | `produccion.acciones_restriccion`: lista rotulada «· ejemplo» | **A** Confirmar la lista de ejemplo. **B** Reemplazarla por las del laboratorio o dejarla vacía (David lo dice). | DP · PRO-05 |
| DP·CFG-06 | ¿Datos del laboratorio, identidad visual, política de acceso, archivos, canales y reglas de precio? | `laboratorio.general` sin razón social ni RFC; `laboratorio.operacion` (MXN, semana desde lunes); `accesos.politica` (invitar: sí; verificación automática: no; sesión de 8 h, que admite 4, 8 o 24 h); `archivos.politica` (10 MiB imágenes y PDF; STL, PLY y DICOM con el límite ya decidido; 20 por entidad); `notificaciones.canales` (panel); `comercial.precios` (redondeo: ninguno; «mostrar IVA incluido»: no, sin efecto) | **A** Confirmar los valores de ejemplo de la columna «Hoy». **B** David fija otros valores (por ejemplo, la vigencia de sesión de 4 o 24 h); los datos reales del laboratorio los manda el laboratorio. | DP · CFG-06 |
| DP·INV-09 | ¿Valores de reorden, conteos y compras? (los conteos ya se decidieron: permiso propio y aprobador distinto, construidos) | Caducidad: ventana 90 días, crítico 30. Reorden: 30 días de historial, crítico 50 %. Conteos: aprobación sí, aprobador distinto no, tolerancia 0 %, conteo ciego no. Compras: aprobación sí, aprobador distinto no, tolerancia de recepción 0 %. | **A** Confirmar los valores de ejemplo de la columna «Hoy». **B** David fija otros valores (por ejemplo, activar «aprobador distinto» si hay personal). | DP · INV-09 |

---

## Conteo final

Conteo de preguntas abiertas para el laboratorio al 2026-12-18 (PRO-69 a PRO-75 abiertas ese día: rutas de los conceptos nuevos de la lista de precios 2026; antes, al 2026-12-17: Barras: BAR-13 a BAR-25 contestadas; Captura PPT-1 a PPT-6 y 10 de Producción contestadas; PPT-7 y CAL-11 abiertas y contestadas el mismo día, junto con D-DES-02, PRO-34 y PRO-67; respuestas en `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261217.md`).

| Área | Abiertas para el laboratorio | P1 | P2 | P3 |
|---|---|---|---|---|
| Arranque | 0 (las entregas de la tabla se piden en «Entregas del laboratorio») | 0 | 0 | 0 |
| Captura | 1 | 0 | 1 | 0 |
| Producción | 10 | 6 | 4 | 0 |
| Inventario | 5 | 2 | 3 | 0 |
| Finanzas | 0 | 0 | 0 | 0 |
| Logística | 0 | 0 | 0 | 0 |
| Operación | 0 | 0 | 0 | 0 |
| Plataforma | 0 | 0 | 0 | 0 |
| Barras | 0 | 0 | 0 | 0 |
| **Total** | **16** | **8** | **8** | **0** |
