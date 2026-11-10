# Registro único de preguntas al laboratorio

Última actualización: 2026-11-10. Fuente: los 14 informes de auditoría del 2026-11-10 contra la rama `dev`.

## Qué es

Este archivo es la única lista de lo que falta preguntarle al laboratorio Inovatech para el ERP. Cada pregunta tiene una fila con su redacción corregida y lo que hoy hace el sistema, verificado contra `dev`.

**Regla de oro:** ninguna pregunta llega al laboratorio sin fila aquí. Los cuestionarios web se generan desde este archivo. Los artefactos viejos se retiraron el 2026-11-10 (ver el último apartado).

## Cómo se actualiza

1. Cuando llegan respuestas, la fila pasa de «Abiertas para el laboratorio» a «Ya resuelto» con la fecha.
2. La decisión se anota en `docs/DECISIONES-RESPUESTAS-LABORATORIO-<fecha>.md`. Ese documento prevalece; el del 11-09 prevalece sobre el del 10-30.
3. Los ids originales se conservan. Si un id choca con otro del repo, aparece como «id de cuestionario» con la aclaración.
4. Las preguntas se redactan en español sencillo y a las personas se les nombra por su puesto (director 1, director 2, asistente de dirección, jefa de producción, mensajero), nunca por nombre.

## Cuestionarios web vigentes

| Área | Estado | Nota |
|---|---|---|
| Arranque | `WnRErszHL72WqMYNFG61Qk` vigente; nueva versión pendiente de generar | Retirar el actual al publicar la nueva |
| Captura | `9vLYYeS7f8bCiTCLubyDvj` vigente; sin preguntas abiertas para el laboratorio | Retirar; nueva versión pendiente de generar solo si hace falta |
| Producción | `KXoZyKEqQQNyPHacnQ7phE` vigente; nueva versión pendiente de generar | Retirar el actual al publicar la nueva |
| Inventario | `XhxSbnVF29DSwYoF9iDTgF` vigente; nueva versión pendiente de generar | Retirar el actual al publicar la nueva |
| Finanzas | `2n8DLYBLw4pCrVseSCLRdE` vigente; nueva versión pendiente de generar | Retirar el actual al publicar la nueva |
| Logística | `Y2Nuwx3A69UpjgvNnU8XvX` vigente; nueva versión pendiente de generar | Retirar el actual al publicar la nueva |
| Operación | pendiente de generar | Solo etiquetas y piloto del escáner |
| Plataforma | `M62gPgGekT8Fsj3v9kvXcA` vigente; sin preguntas abiertas | Retirar; no hace falta nueva versión |

Cada enlace se arma en `https://claude.ai/artifact/<id>`.

## Conteo de abiertas para el laboratorio

Ver el último apartado («Conteo final»).

---

## 1. Arranque

### Abiertas para el laboratorio

| id | Pregunta | Hoy (verificado contra dev) | Opciones | Relacionadas | Origen |
|---|---|---|---|---|---|
| ARR-09 | ¿El laboratorio ya tiene aviso de privacidad? Si lo tiene, ¿lo comparte? Si no, necesitamos razón social, domicilio y un contacto para solicitudes de datos, y Inovatech redacta el aviso. | El sistema no tiene aviso de privacidad; se agregará. PLA-08 ya se respondió (conservar todo, ver 10-30 §1) y el aviso debe decirlo. | **A** Usar el aviso que ya tienen; **B** redactar uno nuevo con su asesor (Inovatech lo redacta con los datos) | GEN-09 | DG·ARR-09; 11-09 §1 |

**Entregas pendientes del laboratorio (archivos y datos, no son preguntas)**

| id | Qué debe mandar el laboratorio | Dónde consta |
|---|---|---|
| ARR-01 | Saldos 2026 | 11-09 §1 |
| ARR-04 | Lista de precios (lista única, C1) | 11-09 §1 |
| ARR-05 | Existencias con lote, caducidad y costo (N3) | 11-09 §1 |
| ARR-08 | Datos fiscales en Excel | 11-09 §1 |
| ARR-10 | Desglose integral de pago | 11-09 §7 |
| ACC-01, ACC-02, ACC-04 | Datos de accesos y de los enlaces de red | 11-09 §8 |
| COB-01, COB-03 | Datos de cobros | 11-09 §6 |
| COB-02 | Nombres de los 2 doctores que pagan cada semana | 11-09 §6 |
| COM-01, COM-02, COM-03 | Datos de compras | 11-09 §5 |
| PAG-01 | Datos de pago a técnicos | 11-09 §7 |

### Ya resuelto

| id | Qué se decidió | Dónde consta | Estado |
|---|---|---|---|
| ARR-02, ARR-03, ARR-06 | Respondidas el 11-09 | 11-09 §1 | hecho |
| ARR-07 | Proveedor de CFDI: lo decide David (ver «Decide David») | 11-09 §1 | por decidir |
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
| CAP-07, CAP-10 | NO están hechas como decía el artefacto viejo; las dos son decisión de David | 10-30 §4 | por decidir |

Decide David: CAP-01, CAP-03, CAP-07 y CAP-10 (ver el final).

---

## 3. Producción

_Nota: los tiempos TIE-* se piden con el turno nuevo de 9.5 h con 8.5 h efectivas (N9), no con una jornada de 8:00 a 20:00._

### Abiertas para el laboratorio

| id | Pregunta | Hoy (verificado contra dev) | Opciones | Relacionadas | Origen |
|---|---|---|---|---|---|
| PRO-33 | Ya quedó claro que no manejan guardas ni ortodoncia y que los modelos van dentro de cada línea. Falta: ¿qué flujo sigue cada uno de estos productos (carilla de porcelana, inlay, prótesis totales, parciales, flexibles y rebases)? ¿Cuáles no se escanean y qué hacen en su lugar? | Ya hay productos asignados (coronas y puentes de zirconio, metal-cerámica, inlay de composite, esquelético). Quedan por asignar la carilla de porcelana, el inlay y las prótesis totales, parciales, flexibles y rebases. | **A** Usar la asignación de ejemplo; **B** Tabla real del laboratorio (propuesta) | PRO-06, PRO-05 | PL·PRO-33; PL·PRO-06 |
| PRO-66 | Su hoja 3 dice que la corona de metal cerámico se hace con impresión de metal, y que la incrustación de metal cerámico y el NPG (coronas e incrustaciones) se cuelan. ¿Alguna vez cuelan una corona de metal cerámico, o siempre se imprime? ¿Alguna vez imprimen NPG? | En dev la ruta se deduce del producto; solo se pregunta por excepciones. | **A** Siempre es así; **B** Hay excepciones | PRO-57 | PL·PRO-66 |
| PRO-02 | ¿Qué áreas de trabajo tienen y en qué orden pasa un caso por ellas? | Hoy el portal tiene 11 estaciones (10 más Cerámica); Colado quedó desactivada. Falta orden real y si Coordinación es área. | **A** Dejar las 10 áreas actuales (propuesta); **B** Agregar áreas propias (Coordinación, Metal, Porcelana) | PRO-03, PRO-30 | PL·PRO-02 |
| PRO-61 | Sus hojas nombran un «Área de cerámica» y un «Área de ajuste, maquillaje y pulido». ¿Son dos áreas con personas distintas, o la cerámica (ajuste, maquillaje y estratificado de zirconio y disilicato, y montaje de porcelana sobre metal) se hace en un solo lugar? ¿Quién es responsable de Cerámica? | El colado y la recuperación del metal ya quedaron en Ajuste, porque la técnica de Ajuste hace todo el colado. Existe el área Cerámica, sin responsable. En la visita, el ajuste y maquillaje de zirconio lo hacían las técnicas de cerámica y revisaba el encargado de calidad. | **A** Cerámica es un área aparte; **B** Es la misma área que Ajuste | PRO-30, PRO-03 | PL·PRO-61 |
| PRO-13 | ¿Pasan a producción todos los trabajos de una orden juntos o uno por uno (por ejemplo, si a uno le falta un dato)? | Los trabajos de una orden entran juntos; la pantalla de aceptación tiene «Aceptar orden» y «Aceptar y pasar a producción» con casilla por trabajo (`RevisionOrdenPanel.jsx`). No hay ajuste de «uno por uno» en `ajustes/captura.js`. Ver CAP-03 en «Decide David». | **A** Orden completa (propuesta); **B** Trabajo por trabajo | — | PL·PRO-13; DG·CAP-03 |
| D-RUT-01 | Un paso marcado «opcional», ¿lo puede omitir quien trabaja en la estación (con motivo) o solo supervisión? Si se omite, ¿no se paga a destajo ni se descuenta el material de ese paso? | Hoy la etiqueta «opcional» no hace nada: la pieza pasa por todos los pasos. Para saltar uno, supervisión debe usar «Adelantar a…» con motivo, y queda como excepción. El técnico no puede hacerlo. Si completa el paso sin hacerlo, queda una visita falsa que se puede pagar. Ninguna ruta de ejemplo usa el tipo «opcional». | **A** Quien opera omite el paso, con motivo (propuesta); **B** Solo supervisión omite el paso | PRO-14, PRO-05 | PD·D-RUT-01; DG·PRO-01; PL·PRO-14; PD·D-RUT-02 |
| D-RUT-08 | ¿Cómo se sustituye la única estación de Calidad o la de Entrega, que hoy solo se pueden renombrar? | Retirar una ruta sin borrarla ya está decidido (PRO-28) y una ruta se puede desactivar si ya no está asignada. La estación de Calidad y la de Entrega son únicas y solo se pueden renombrar, no sustituir. | **A** Permitir sustituirlas, con cuidado (propuesta); **B** Dejar todo como está por ahora | PRO-28, PRO-19 | PD·D-RUT-08; PL·PRO-28 |
| PRO-15 | En el sinterizado y otros pasos de horno, ¿la pieza solo espera en la máquina? ¿Se hornean varias juntas? ¿Algún producto tiene partes que se hacen a la vez en áreas distintas y luego se unen? ¿Cuántas piezas caben por carga, quién decide cuándo se enciende, quién descarga y cuántos hornos hay? | Hoy el sinterizado de zirconio tarda de 7 a 7.5 horas y el horno se llena para trabajar de noche. El sistema lo cuenta en serie, como si fuera tiempo de una persona. | **A** Contar la espera de horno como paso de máquina (propuesta); **B** Seguir contándolo como paso normal | PRO-16, PRO-24 | PL·PRO-15; PD·D-RUT-03 |
| PRO-19 | Para cada producto, ¿hay otras rutas válidas para fabricarlo (por ejemplo colado en vez de fresado)? ¿Cuándo se usa cada una y quién decide al revisar la orden? | Ninguna alterna declarada en dev; en rama metal-ruta Metal-Porcelana trae 4 alternas automáticas. | **A** Una sola ruta por producto; **B** Declarar rutas alternas donde existan (propuesta) | PRO-14 | PL·PRO-19 |
| PRO-20 | Para aprobar una orden, ¿qué datos deben venir sí o sí en cada producto (color en coronas, arcada en totales, plataforma en implantes…)? | Verificado: no hay validación de datos obligatorios por producto; la orden se aprueba sin comprobarlos. | **A** Pedir un conjunto mínimo para todos; **B** Lista de datos obligatorios por producto (propuesta) | PRO-05, PRO-33 | PL·PRO-20 |
| PRO-31 | Ya sabemos por sus hojas que la prueba de metal y la cerámica son etapas separadas y que «tadillo» es «rodillos». Falta: ¿en qué orden pasan exactamente las órdenes de Placas y quién las recibe? | Ya se sabe: dos etapas separadas, pruebas van y vuelven de la clínica, «tadillo» = rodillos. Falta orden de Placas y quién recibe. | **A** Varios pasos separados (propuesta); **B** Un solo paso por bloque | PRO-17, PRO-30 | PL·PRO-31 |
| PRO-35 | Sus hojas ya muestran que todas las líneas pasan por la misma Área de logística. Falta: ¿quién empaca y quién entrega? | Ya respondido: misma área para todas las líneas. Falta quién empaca y quién entrega. | **A** Misma área para todas las líneas (propuesta); **B** Áreas distintas por línea | PRO-32 | PL·PRO-35 |
| PRO-46 | Sus tiempos de implantes ya dan un tiempo distinto en cada vuelta de Ajuste. Falta: ¿el mismo técnico hace todas las vueltas o cambia según el momento? | Hoy los tiempos se guardan por paso y no por estación; según la información de implantes, cada vuelta de Ajuste lleva desde 10 minutos hasta 1 día. | **A** Cada vuelta con su tiempo (propuesta); **B** Un tiempo único para el área | PRO-05 | PL·PRO-46 |
| PRO-52 | Las 'corridas' de modelos no se registran; solo se anota el modelo ya enzocalado en una lista. ¿Qué datos lleva esa lista, cada cuánto se anota y quién la lleva? ¿Quieren registrar cada corrida en el sistema? | Hoy es una lista en papel; el sistema registra pasos de cada orden, no corridas. | **A** Registrar cada corrida; **B** Seguir con la lista (propuesta) | PRO-53 | PL·PRO-52 |
| PRO-59 | ¿Por qué áreas pasan el encerado para prótesis y el diseño diagnóstico? ¿Se siguen en el tablero o van dentro del trabajo principal, como los modelos? | Ninguno tiene ruta. Los modelos impresos ya no se preguntan: van integrados dentro de Fija, Removible e Implantes. | **A** Llevan una ruta corta; **B** Van dentro del trabajo principal | PRO-33 | PL·PRO-59 |
| PRO-60 | Las hojas del 31 de octubre no traen provisionales. ¿Siguen estos pasos: Recepción → Escaneo → Diseño → Dados → Fresado o impresión → Ajuste y pulido → Control de calidad → Logística y entrega? Si no, anote los pasos en orden. ¿Lleva Delimitación de modelos como las coronas? | (por verificar) Las semillas de `015_catalogo_flujo.js` solo ligan recetas de resina; la ruta de 8 pasos del portal no se confirmó. | **A** Los pasos están bien; **B** Los pasos cambiaron | PRO-33, TIE-04 | PL·PRO-60 |
| PRO-64 | Sus hojas dicen: si los modelos de yeso no vienen corridos, se hacen Dados al inicio; y si llega archivo STL, pasa de Recepción a Escaneo y se imprimen modelos de resina. ¿Qué tan seguido pasa cada caso (de cada 10 trabajos)? Con STL, ¿se salta la Delimitación y los Dados? ¿Quién imprime los modelos de resina? | Por ahora quedaron como nota en cada ruta, no como pasos, porque el tablero obliga a pasar por todos los pasos de la ruta. | **A** Son raros: basta la nota; **B** Son frecuentes: deben ser pasos | PRO-43 | PL·PRO-64 |
| TIE-01 | ¿Cuánto tarda aproximadamente cada paso de un trabajo de zirconio? Anote mínimo y máximo; si depende del material o del caso, marque «Depende» y explique. | La ruta ya está cargada con los pasos de su hoja del 31 de octubre, pero ningún paso tiene tiempo. El sistema calcula con el máximo de cada rango, y «1 día» vale un turno efectivo de 8.5 h (turno de 9.5 h, N9 del 11-09). Zirconio y disilicato comparten los mismos 9 pasos (hoja 1), pero usan programas y máquinas distintos; por eso se preguntan por separado. En la visita, el área de Fresado nos dijo: zirconio unos 20 min por unidad, puente de 3 unidades 30 min, de 6 unidades 1 h a 1 h 30, y el horno de sinterizado unas 7 h. Confírmelo o corríjalo en Fresado. | (respuesta abierta) | PRO-05, PRO-09, PRO-16, PRO-46 | PL·TIE-01 |
| TIE-02 | ¿Cuánto tarda aproximadamente cada paso de un trabajo de disilicato? Anote mínimo y máximo; si depende del material o del caso, marque «Depende» y explique. | La ruta ya está cargada con los pasos de su hoja del 31 de octubre, pero ningún paso tiene tiempo. El sistema calcula con el máximo de cada rango, y «1 día» vale un turno efectivo de 8.5 h (turno de 9.5 h, N9 del 11-09). Zirconio y disilicato comparten los mismos 9 pasos (hoja 1); aquí anote los tiempos del disilicato, que solo se fresa (no se cuece). | (respuesta abierta) | PRO-05, PRO-09, PRO-16, PRO-46 | PL·TIE-02 |
| TIE-03 | ¿Cuánto tarda aproximadamente cada paso de un trabajo de metal-porcelana? Anote mínimo y máximo; si depende del material o del caso, marque «Depende» y explique. | La ruta ya está cargada con los pasos de su hoja del 31 de octubre, pero ningún paso tiene tiempo. El sistema calcula con el máximo de cada rango, y «1 día» vale un turno efectivo de 8.5 h (turno de 9.5 h, N9 del 11-09). Metal-Porcelana tiene dos etapas (hoja 2): prueba de metal y, cuando regresa del dentista, color y terminado en Cerámica. El tiempo que el trabajo pasa con el dentista no se anota aquí. El horno de la impresora de metal tarda unas 2 h, según la visita. Si el trabajo no sale a prueba de metal, se saltan los dos pasos de la prueba; los demás tiempos son los mismos. En la visita, Cerámica dijo que el montaje de cerámica tarda alrededor de 1 h 30 min y Ajuste que el peinado del metal tarda unas 2 h. | (respuesta abierta) | PRO-05, PRO-09, PRO-16, PRO-46 | PL·TIE-03 |
| TIE-08 | ¿Cuánto tarda aproximadamente cada paso de una corona metal-porcelana cuando el metal se cuela (metal cerámico o NPG)? Anote mínimo y máximo; si depende del caso, marque «Depende» y explique. | La ruta ya está cargada: la estructura se fresa en cera, la técnica de Ajuste la cuela y recupera el metal, y después sigue igual que el metal impreso (prueba de metal si la lleva, Cerámica, Calidad y Entrega). Ningún paso tiene tiempo. El sistema calcula con el máximo de cada rango, y «1 día» vale un turno efectivo de 8.5 h (turno de 9.5 h, N9 del 11-09). En la visita: la cera tarda unos 8 min en Fresado; el revestimiento fragua 25 min; el horno y el colado unas 2 h 30 min; el cubilete se enfría 1 h antes de recuperar el metal. | (respuesta abierta) | PRO-05, PRO-09, PRO-16, PRO-46 | PL·TIE-08 |
| TIE-04 | ¿Cuánto tarda aproximadamente cada paso de un trabajo de resina o provisional? Anote mínimo y máximo; si depende del material o del caso, marque «Depende» y explique. | La ruta ya está cargada con estos pasos y estaciones, pero ningún paso tiene tiempo. El sistema calcula con el máximo de cada rango, y «1 día» vale un turno efectivo de 8.5 h (turno de 9.5 h, N9 del 11-09). | (respuesta abierta) | PRO-05, PRO-09, PRO-16, PRO-46 | PL·TIE-04 |
| TIE-05 | ¿Cuánto tarda aproximadamente cada paso de un trabajo de cerómero? Anote mínimo y máximo; si depende del material o del caso, marque «Depende» y explique. | La ruta ya está cargada con los pasos de su hoja del 31 de octubre, pero ningún paso tiene tiempo. El sistema calcula con el máximo de cada rango, y «1 día» vale un turno efectivo de 8.5 h (turno de 9.5 h, N9 del 11-09). Son los 5 pasos de la hoja 4. | (respuesta abierta) | PRO-05, PRO-09, PRO-16, PRO-46 | PL·TIE-05 |
| TIE-10 | ¿Cuánto tarda aproximadamente cada paso de una placa? Si en Placas el tiempo cambia según la prueba (rodillos, dientes o terminado), anótelo en la nota. | La ruta ya está cargada con los pasos de su hoja del 31 de octubre, pero ningún paso tiene tiempo. El sistema calcula con el máximo de cada rango, y «1 día» vale un turno efectivo de 8.5 h (turno de 9.5 h, N9 del 11-09). Es la ruta de Placas de la hoja 4. | (respuesta abierta) | PRO-05, PRO-09, PRO-16, PRO-46 | PL·TIE-10 |
| TIE-06 | ¿Cuánto tarda aproximadamente cada paso de un removible (esquelético)? Anote mínimo y máximo; si depende del material o del caso, marque «Depende» y explique. | La ruta ya está cargada con los pasos de su hoja del 31 de octubre, pero ningún paso tiene tiempo. El sistema calcula con el máximo de cada rango, y «1 día» vale un turno efectivo de 8.5 h (turno de 9.5 h, N9 del 11-09). Removibles tiene dos etapas (hoja 5): prueba de esqueleto y, cuando regresa del dentista, Placas. En Placas, si el tiempo cambia según la prueba (rodillos, dientes o terminado), anótelo en la nota. | (respuesta abierta) | PRO-05, PRO-09, PRO-16, PRO-46 | PL·TIE-06 |
| TIE-07 | Ya tenemos los tiempos del memo de implantes. Revise los que están llenos y complete los que faltan: Recepción, Fresado y Ajuste según el material, los dos Control de calidad, la cementación y la entrega. | La ruta de 15 pasos ya está cargada con los tiempos del memo, que aparecen llenos abajo. Fresado y el ajuste del paso 10 dicen «depende del material»: en la nota anote cuánto tarda con cada material (por ejemplo zirconio, disilicato, titanio). | (respuesta abierta) | PRO-05, PRO-09, PRO-16, PRO-46 | PL·TIE-07 |
| PRO-08 | ¿Cuántos días hábiles prometen por tipo de trabajo? ¿Desde cuántas horas antes del compromiso es «en riesgo»? ¿Qué jornada y cuántos días por semana trabajan? | La semilla (`010_base_erp.js:121`) trae 6/8/9 días y otros 7; el artefacto viejo decía 5/7/10. Los plazos de fábrica los decide David (ver «Decide David»); aquí se pide la práctica real del laboratorio. | **A** Aceptar la propuesta actual (propuesta); **B** El laboratorio da su propia tabla | PRO-24, PRO-10 | PL·PRO-08 |
| PRO-09 | Por área: ¿cuántos casos por día, minutos por caso, espera típica, personas y turno con su horario? En Diseño, ¿cuántos trabajos hace cada diseñador al día? | Hoy el sistema trae valores de ejemplo de capacidad por área. Ya hay una respuesta parcial: una nota de capacidad de Diseño por diseñador; faltan las demás áreas. | **A** Usar valores de ejemplo y afinarlos en piloto (propuesta); **B** Que cada responsable dé su número real | PRO-10, PRO-12 | PL·PRO-09 |
| D-PRO-03 | ¿Qué meta de entregas a tiempo, qué umbrales de saturación y qué pesos de restricción debe usar el tablero? | Hoy trae valores de ejemplo: pesos 45/25/15/15, saturación en 60/85/100 % y meta de 95 % de entregas a tiempo. | **A** Confirmar la meta y dejar los pesos (propuesta); **B** Fijar meta, pesos y umbrales con el laboratorio | PRO-25, PRO-27 | PD·D-PRO-03; PL·PRO-10 |
| D-PRO-04 | ¿Quién fija los costos de referencia del flujo (demora, espera, retrabajo) y las acciones sugeridas por restricción, o se ocultan hasta tenerlos? | Hoy trae costos de ejemplo (demora por pieza y día, espera por hora, margen, retrabajo, restricción por hora) y acciones rotuladas «ejemplo». Las estimaciones económicas aparecen rotuladas. | **A** Que Finanzas los fije; mientras tanto, ocultar (propuesta); **B** Dejar los de ejemplo, claramente rotulados | PRO-24 | PD·D-PRO-04; PL·PRO-11; PL·PRO-12 |
| PRO-23 | ¿Necesitan registrar fechas compromiso ya pasadas (por ejemplo, al regularizar órdenes viejas)? | Hoy el sistema rechaza las fechas compromiso que ya pasaron. | **A** Seguir rechazándolas (propuesta); **B** Permitirlas con permiso | PRO-25 | PL·PRO-23 |
| PRO-24 | ¿Cuál es su horario, qué días trabajan, cuáles son sus días feriados y turnos? ¿Interrumpen trabajos a la mitad y quieren registrar la pausa? ¿Cuántas horas útiles rinde de verdad un día en el turno de 9.5 h? | Hoy el sistema usa una jornada configurable (el turno nuevo es de 9.5 h con 8.5 h efectivas, N9), de lunes a viernes, con los feriados de la ley laboral, sin pausas ni turnos. Ya hay una respuesta parcial; faltan turnos, pausas y horas pico. | **A** Dejar el calendario actual (propuesta); **B** Agregar turnos, pausas y horas útiles reales | PRO-08, PRO-15 | PL·PRO-24 |
| PRO-26 | Si un técnico trabaja una pieza y luego la regresa, ¿ese tiempo cuenta como trabajo? ¿El tiempo que pasa en entrega es espera? | Hoy solo cuenta como tiempo de trabajo lo que termina en una salida del paso. Si la pieza se regresa antes de salir, ese tiempo no se suma, y el tiempo en entrega no se trata aparte como espera. | **A** Lo regresado sí cuenta; entrega es espera (propuesta); **B** Solo cuenta lo que termina; entrega es trabajo | PRO-27, PRO-18 | PL·PRO-26 |
| PRO-27 | ¿Qué porcentaje por encima del tiempo estándar aceptan antes de marcar un paso como lento? | Hoy el margen es 10 % y está fijo: no se puede cambiar desde una pantalla. | **A** Mantener 10 % para todos; **B** Un margen mayor, por ejemplo 25 % (propuesta) | PRO-26 | PL·PRO-27; PD·D-RUT-10 |
| PRO-47 | Cuando no se puede revisar la mordida con los modelos, piden 'un día de articulado'. ¿Quién decide, cuándo se pide, el día se cobra y queda anotado en la orden? | Administración puede cambiar la fecha con motivo y se avisa a la clínica; no existe el motivo 'día de articulado'. | **A** Motivo propio de cambio de fecha (propuesta); **B** Usar un motivo genérico | PRO-08 | PL·PRO-47 |
| PRO-07 | Al aprobar Calidad, ¿el caso avanza solo a la siguiente área? ¿Se puede regresar un caso a un área anterior? ¿Se muestran en el tablero los casos ya entregados? | Hoy, al aprobar Calidad el caso avanza solo, se puede regresar a un área anterior y lo entregado no se muestra en el tablero. | **A** Dejarlo como está (propuesta); **B** Avance con confirmación y entregados visibles unas horas | PRO-17, PRO-18 | PL·PRO-07; DG·PRO-02; PL·CAL-02; PD·PRO-T2 |
| PRO-29 | ¿Cómo registra cada área el paso de una pieza: al entrar y al salir, pieza por pieza, o por grupos? En la hora más cargada, ¿cuántos registros hacen en total y cuántas personas usan el sistema a la vez? | Los datos de ejemplo suponen que cada pieza se avanza una por una (unos 4 100 registros al día, unos 510 por hora en el pico) y 20 personas con el sistema abierto toda la jornada. No se ha medido con el laboratorio. | **A** Pieza por pieza, 20 personas a la vez; **B** Por grupos o por caja, menos personas | PRO-38, PRO-39 | PL·PRO-29; DG·PRO-06; PD·PRO-T6 |
| PRO-25 | ¿Una entrega antes de la fecha prometida cuenta como «a tiempo»? | El KPI «Entregas a tiempo» (fecha entregada <= compromiso) ya cuenta una entrega adelantada como a tiempo; la categoría «antes» solo existe en el cumplimiento de la ventana de entrega de Logística. | **A** Contarla como «antes», aparte (propuesta); **B** Contarla como a tiempo | PRO-10, PRO-23 | PL·PRO-25 |
| PRO-38 | ¿Cuántas tablets o computadoras habrá y en qué área va cada una? ¿Leen el gafete con lector de código o cámara, o se teclea? ¿Cada técnico tiene gafete con código? ¿Quién los entrega? | Cada tablet se liga a una estación y el técnico se identifica con su gafete. | **A** Una tablet por área con lector (propuesta); **B** Computadora compartida y se teclea el código | PRO-39 | PL·PRO-38 |
| PRO-39 | ¿Quieren que el técnico teclee un PIN (4 a 8 dígitos) o basta el gafete? ¿Se comparte la tablet entre varios técnicos de un turno? | El PIN (4 a 8 dígitos) se exige solo cuando el código del gafete se teclea a mano; con lector o cámara no se pide. | **A** Solo gafete (propuesta); **B** Gafete más PIN | PRO-38 | PL·PRO-39 |
| PRO-40 | ¿Cuándo detienen un trabajo (falta material, espera de la clínica, avería, otra razón)? ¿Cuáles son los motivos habituales, quién puede detenerlo y quién liberarlo? ¿Hay un tiempo máximo de espera antes de avisar? | Hoy la espera existe, pero el motivo se escribe en texto libre, sin lista fija y sin plazo máximo antes de avisar. | **A** Lista de motivos y plazo (propuesta); **B** Texto libre como hoy | PRO-45 | PL·PRO-40 |
| PRO-45 | ¿Lo verán en pantalla grande, en tablets o en la computadora? ¿Qué quieren ver de un vistazo? ¿Quién lo mira y cada cuánto? | Hoy cada tarjeta muestra 'Paso N/M · estación' y hay filtros por línea de trabajo. | **A** Pantalla grande de vistazo (propuesta); **B** Consulta individual en tablet o computadora | PRO-36 | PL·PRO-45 |
| PRO-17 | En las pruebas: ¿a qué paso regresa cada resultado (aprobada, con cambios, rechazada)? Si Recepción no está, ¿quién anota la respuesta del dentista? Con un dentista que usa el portal solo él acepta o rechaza; ¿qué dentistas no usarán el portal? | En el código no existe un estado «en prueba»: la prueba viaja con Logística y Recepción anota el resultado. Sus hojas ya dicen: sin cambios, sigue al área siguiente; con cambios, vuelve a Diseño y se reimprime (metal). Falta a qué paso regresa una prueba rechazada, quién anota si Recepción no está y qué dentistas no usarán el portal. Además hay que decidir si la fecha de entrega se detiene durante la prueba (ver el choque abajo). | **A** Regreso fijo por resultado (propuesta); **B** El responsable elige el paso de regreso cada vez | PRO-31, PRO-56 | PL·PRO-17; PD·D-RUT-04; DG·CAP-01 |
| PRO-50 | Cuando un modelo viene con burbujas o rotura, regresa a Recepción y a Dados a correrlo otra vez. ¿Quién decide, cuántas veces pasa a la semana y quién avisa al dentista? | Hoy el regreso se elige a mano en el tablero y el sistema no maneja garantías de trabajo. | **A** Registro de repetición (propuesta); **B** Regreso sin registro especial | PRO-49 | PL·PRO-50 |
| PRO-56 | Después del diseño hay dos caminos: si pide ver el diseño va a la clínica y si no va a Fresado. ¿Cómo se sabe en la orden que pidió verlo y quién lo envía y recibe la respuesta? | Hoy, si el dentista pide ver el diseño, aplica la mecánica de pruebas; no está definido si cuenta como una prueba. | **A** Contar como prueba (propuesta); **B** Revisión aparte sin detener fecha | PRO-17 | PL·PRO-56 |
| CAL-06 | ¿Por qué regresa un trabajo a un paso anterior? Lista de causas por paso (al menos Diseño y Fresado): ¿quién registra el motivo y a quién avisa? | Hay 4 causas de ejemplo. Ya hay una respuesta parcial: regresos por fractura e indicación no respetada; falta la lista completa. | **A** Lista corta general; **B** Lista por paso (propuesta) | PRO-50, CAL-09 | PL·CAL-06 |
| CAL-10 | Al rehacer una pieza, ¿vuelve siempre al área que la originó o la elige Calidad? | Hoy, cuando se manda a rehacer, el sistema pide que se elija el área a la que regresa la pieza. | **A** Siempre al área de origen; **B** La elige Calidad (propuesta) | CAL-09 | PL·CAL-10 |
| CAL-12 | Si el dentista reclama tras una entrega con calidad aprobada, ¿registran el reclamo contra la inspección original y quién lo atiende? | Hoy no hay una práctica definida para esto en el sistema; solo se cubren los regresos físicos de piezas. | **A** Atiende Recepción, sin registro formal; **B** Registrar reclamo ligado al trabajo (propuesta) | LOG-17 | PL·CAL-12 |
| PRO-63 | Sus hojas ya dicen que la prueba sale por Logística como una entrega normal y que, al regresar, pasa por Recepción y sigue en el área siguiente (Cerámica o Placas). Falta: ¿cuántos días suele tener el dentista la prueba? | Se modeló como una sola ruta: Control de calidad de la prueba → regreso por Recepción → área siguiente. La prueba queda registrada en la orden. | **A** Sale por Logística y regresa por Recepción; **B** Sale y regresa de otra forma | PRO-45, DEC-CAP-47 | PL·PRO-63 |
| PRO-65 | En Removibles y Placas el trabajo se procesa según la prueba: esqueleto y rodillos, dientes, terminado. ¿Cada una de esas pruebas sale al dentista y regresa (varias idas y vueltas en la misma orden), o se entregan juntas? ¿Los dos «Diseño» de Removibles (en modelo de yeso y digital) los hace la misma persona? | La ruta de Removible tiene una sola salida a prueba (esqueleto) y después Placas con todo lo demás. | **A** Varias idas y vueltas; **B** Una sola salida a prueba | PRO-63, PRO-34 | PL·PRO-65 |
| PRO-T7 | ¿Registramos garantías (incluida la de diseño) en el ERP o las dejamos fuera? | El sistema no tiene marca de garantía ni «sin garantía». Las repeticiones las inicia el laboratorio y se cobran según el motivo. Un modelo con burbujas regresa a Recepción y a Dados, y eso lo elige una persona a mano. | **A** Dejar la garantía fuera por ahora (propuesta); **B** Modelar garantía | PRO-50, FIN-35 | PD·PRO-T7; DG·PRO-07 |
| PRO-18 | ¿Hacen algún trabajo a la pieza después de la inspección final? ¿Se vuelve a inspeccionar? | Hoy el sistema permite trabajar la pieza después de la inspección sin volver a inspeccionar. | **A** Permitirlo sin reinspección; **B** Reinspección obligatoria tras cualquier retoque (propuesta) | PRO-34 | PL·PRO-18; PD·D-RUT-07 |
| PRO-34 | La lámina de Removible dice 'control de calidad en cada etapa'. ¿Cada técnico revisa su propio paso al terminarlo, o hay inspecciones registradas además de las de Control de calidad? | Solo se registra la inspección del área de Control de calidad. Sus hojas del 3 de noviembre ya dicen: Removibles tiene un Control de calidad por etapa (al terminar la prueba de esqueleto y al final). | **A** Autorrevisión sin registro (propuesta); **B** Inspección registrada por etapa | PRO-18 | PL·PRO-34 |
| PRO-49 | Cuando llega un archivo STL, ¿cuál es la lista exacta de lo que revisan, quién la hace y a quién se avisa si no pasa? | Hoy el archivo se revisa antes de Diseño, pero sin una lista formal de qué revisar. | **A** Lista de revisión con casillas (propuesta); **B** Revisión informal | PRO-50 | PL·PRO-49 |
| CAL-01 | ¿Qué revisa Calidad antes de liberar un trabajo y cambia la lista según el producto? | Trae una lista de ejemplo: ajuste, oclusión (mordida), color, acabado, identificación y observaciones. Es la misma para todos los productos. | **A** Una lista para todos; **B** Lista por tipo de producto (propuesta) | PRO-49 | PL·CAL-01 |
| CAL-03 | ¿Hay mínimos o condiciones técnicas por material o producto (por ejemplo colar solo con metal nuevo, un mínimo de capas)? | No hay ninguna registrada. | **A** No hay reglas escritas; **B** Lista de condiciones (propuesta) | — | PL·CAL-03 |
| CAL-04 | ¿Quién decide si un material devuelto se vuelve a usar, quién revisa técnicamente un consumo distinto del estimado y quién acepta esas diferencias? | Propuesta de ejemplo: Calidad libera y revisa; Coordinación acepta. | **A** Calidad revisa, Coordinación acepta (propuesta); **B** Un solo responsable | — | PL·CAL-04 |
| CAL-05 | ¿Quién inspecciona en Calidad? (puestos y personas) | Hoy el sistema trae una persona inspectora de ejemplo; no es una persona real del laboratorio. | **A** Una persona de Calidad; **B** Un inspector y un suplente (propuesta) | — | PL·CAL-05 |
| CAL-07 | ¿Cómo clasifican los rechazos (categorías de no conformidad)? | Hoy el sistema trae cinco categorías de ejemplo: ajuste, oclusión (mordida), estética, material e identificación. Son datos de ejemplo, no las del laboratorio. | **A** Las cinco de ejemplo; **B** Categorías propias (propuesta) | — | PL·CAL-07 |
| CAL-08 | ¿Por qué se gasta más material de lo previsto? | Hoy el sistema trae cuatro motivos de ejemplo, y sin elegir un motivo no se registra el consumo extra. Son datos de ejemplo. | **A** Los cuatro de ejemplo; **B** Lista propia (propuesta) | — | PL·CAL-08 |
| CAL-13 | ¿La verificación de la «caja completa» que hace Coordinación es un paso formal? ¿Quién firma qué, qué pasa si falta un sello, qué se anota al cerrar cada área y qué cuenta Coordinación? | Hoy esta verificación no existe como paso en el sistema; la revisión final de Calidad es la única revisión formal. | **A** Verificación informal; **B** Paso formal (propuesta) | CAL-01 | PL·CAL-13 |
| DES-02 | ¿Desde qué fecha rigen las tarifas actuales? | Hoy el sistema trae como fecha de vigencia «hace tres meses», que es un dato de ejemplo. | **A** Fecha de ejemplo; **B** Fecha real (propuesta) | — | PL·DES-02 |
| D-DES-02 | ¿El ayudante cobra un porcentaje de lo que vale el paso (como hoy) o su propia tarifa? ¿Qué porcentaje por defecto? | Se reparte por porcentaje (30 % de ejemplo); el responsable recibe el resto. Existe una tarifa de ayudante, pero no se usa en el cálculo. | **A** Porcentaje del monto del paso (propuesta); **B** Tarifa propia de ayudante | DES-03, DES-06 | PD·D-DES-02; PL·DES-03 |
| DES-04 | ¿En qué áreas puede ser responsable cada técnico? Si trabaja fuera de lo suyo, ¿se bloquea o solo se avisa? | Hoy el sistema trae siete técnicos de ejemplo; si alguien trabaja fuera de sus áreas, el sistema solo avisa y deja continuar. | **A** Solo avisar (propuesta); **B** Bloquear | — | PL·DES-04 |
| D-DES-03 | Cuando una pieza vuelve al mismo paso (regreso, retrabajo o prueba no aprobada), ¿la segunda vez se paga completa, menos, nada o se descuenta? | La regla de repetición está apagada: la segunda vuelta se paga completa. Calidad no anota en qué estación se originó el defecto. | **A** No pagar si fue culpa del mismo responsable; pagar si no (propuesta); **B** Pagar un porcentaje reducido | DES-06, DES-17, CAL-09 | PD·D-DES-03; PL·DES-06 |
| D-DES-04 | ¿Se redondea cada línea del pago o el total por persona en el periodo? | El pago se calcula al centavo (ya decidido, AUD-16) y hoy se redondea por línea. Falta decidir si se queda por línea o pasa al total del periodo por persona. | **A** Por línea, al centavo (propuesta); **B** Por total del periodo por persona | DES-07 | PD·D-DES-04; PL·DES-07 |
| D-DES-09 | ¿Cada cuánto se paga (semanal, quincenal, mensual) y quién calcula, aprueba y paga? | Un periodo abierto a la vez. De fábrica Recepción aprueba y paga; la regla de cuatro ojos ya está decidida. | **A** Quincenal (propuesta); **B** Semanal | DES-08, DES-09 | PD·D-DES-09; PL·DES-08; PL·DES-09 |
| D-DES-06 | Si los descuentos dejan a alguien en negativo, ¿se pasa al siguiente periodo, se perdona o se descuenta de otro concepto? | Se muestra «sin pago»; no se arrastra ni se recorta a cero. | **A** No arrastrar, queda sin pago (propuesta); **B** Arrastrar al siguiente periodo | DES-11 | PD·D-DES-06; PL·DES-11 |
| D-DES-07 | ¿Los descuentos por retrabajo y el bono de calidad se aplican solos según Calidad o los marca una persona? | Son marcas manuales en cada participación. | **A** Marcas manuales por ahora (propuesta); **B** Automático desde Calidad | DES-12 | PD·D-DES-07; PL·DES-12 |
| D-DES-08 | ¿Quién hizo cada paso se anota al completarlo en el tablero o después en Destajo? ¿Quién lo revisa antes de pagar? | La API ya acepta anotar quién participó al completar un paso, pero ni el tablero ni el escáner lo piden; hoy se registra después en Destajo (Coordinación). | **A** Al completar, pagable tras revisión (propuesta); **B** Después, en Destajo (como hoy) | DES-13 | PD·D-DES-08; PL·DES-13 |
| DES-16 | ¿Quieren indicadores de productividad por persona? ¿A partir de cuántos trabajos? | Hoy los indicadores solo los ve quien tiene el permiso «Pagos y costos», y el sistema pide un mínimo de 5 trabajos para mostrarlos. | **A** Mínimo 5 (propuesta); **B** Otro mínimo | — | PL·DES-16 |
| DES-17 | Pasos repetidos por ruta (Ajuste varias veces, Dados dos veces): ¿se paga cada vuelta o solo una por el área? | Hoy la regla de repetición está inactiva, así que cada vuelta se paga completa. | **A** Cada vuelta; **B** Una vez por área (propuesta) | — | PL·DES-17 |
| DES-20 | En Diseño llevan «hojas» con los trabajos realizados para el cobro. ¿Qué columnas tiene y quién la revisa? | Hoy las hojas de cobro de Diseño se llevan en papel y el sistema no las genera. | **A** Se mantiene en papel; **B** Hoja generada por el sistema (propuesta) | — | PL·DES-20 |
| ESC-A1 | ¿Quién escanea en cada estación: el técnico que hace el paso o una persona por área? | El escáner identifica al técnico por gafete; quién registra la participación se decide en D-DES-08. | **A** El técnico escanea su propio paso; **B** una persona por área | DES-04, D-DES-08 | Estaciones con escáner · A1 |
| ESC-B2 | ¿Qué tipo de tablet usarán en cada estación? | La lectura con cámara solo funciona en Chrome sobre Android; con lector de código funciona en cualquiera. | (respuesta abierta) | PRO-38 | Estaciones con escáner · B2 |
| ESC-B4 | ¿Hay wifi estable en todas las estaciones? | No hay modo sin conexión: sin red el escáner no registra. | **A** Hay wifi en todas; **B** hay zonas sin cobertura (habría que cubrirlas) | PRO-38 | Estaciones con escáner · B4 |
| ESC-F2 | Si dos técnicos hacen el mismo paso, ¿cómo se reparte el pago? | Hay «Trabajo compartido» 50/50 solo para enfermedad; el ayudante cobra porcentaje (D-DES-02). | **A** 50/50; **B** porcentaje por persona; **C** el responsable decide | D-DES-02 | Estaciones con escáner · F2 |

### Ya resuelto

| id | Qué se decidió | Dónde consta | Estado |
|---|---|---|---|
| PRO-T3 | Decidido (HR-4) | ERP-DECISIONES-PENDIENTES.md | hecho |
| PRO-01 | Lista de precios hecha con reservas; choca con PRO-33 en las guardas (ver «Decide David») | 10-31, 10-30 §6 | hecho |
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

---

## 4. Inventario

### Abiertas para el laboratorio

| id | Pregunta | Hoy (verificado contra dev) | Opciones | Relacionadas | Origen |
|---|---|---|---|---|---|
| INV-01 | ¿Qué áreas físicas de guardado tienen? ¿Dónde queda el material que espera la revisión de Calidad (cuarentena)? | Los 4 almacenes de la semilla son ejemplos. Si el laboratorio tiene más de una sede, dígalo (ver INV-26). | **A** Los 4 almacenes del ejemplo (propuesta); **B** Menos áreas, cuarentena como zona dentro de la bodega | INV-02 | Laboratorio · INV-01 |
| INV-02 | ¿Cómo identifican estantes, niveles, refrigeradores y gavetas? | Trae 10 ubicaciones de ejemplo (A-01-03, REF-01 «Refrigerador 2–8 °C»…). | **A** Código de pasillo-estante-nivel como el ejemplo (propuesta); **B** Nombres descriptivos sin código | — | Laboratorio · INV-02 |
| INV-03 | Lista completa de materiales y refacciones que compran. | Trae 8 artículos de ejemplo, más 41 materiales de referencia investigados. | **A** Partir de los 41 materiales de referencia (propuesta); **B** Lista propia desde el inventario real | INV-04, INV-20, INV-21 | Laboratorio · INV-03 |
| INV-04 | ¿En qué presentación compran cada material y cuántas unidades de uso trae? | Ejemplos: caja de 5 discos, bolsa de 1 kg de CoCr. | **A** Presentación comercial con factor al uso (propuesta); **B** Todo en unidad de uso | INV-03, INV-20 | Laboratorio · INV-04; Laboratorio · 3.3-03 |
| INV-08 | ¿Qué materiales no pueden faltar nunca? Por artículo y almacén: ¿con qué existencia piden (mínimo) y hasta cuánto llenan (máximo)? | Trae mínimos y máximos de ejemplo (disco 8/40…). | **A** Valores del ejemplo como punto de partida; **B** Mínimo para cubrir semanas de consumo (propuesta) | INV-10, INV-14 | Laboratorio · INV-08 |
| INV-14 | ¿Con cuántos días de consumo calculan para cuántos días alcanza un material? ¿Desde qué porcentaje del mínimo es crítico? | No hay valor de fábrica; la semilla `055_inventarios.js` trae 30 días y 50 %. Tómelos solo como sugerencia. | **A** 30 días y 50 % (propuesta); **B** 15 días y 30 % | INV-08 | Laboratorio · INV-14 |
| INV-20 | ¿Qué unidades de medida usan para guardar materiales? | Las unidades vienen en la semilla; una vez creado el material, la unidad no se puede cambiar. | **A** Las del ejemplo y la investigación (propuesta); **B** Lista corta del laboratorio | INV-04 | Laboratorio · INV-20 |
| INV-21 | ¿Cómo clasifican sus materiales (categorías o familias)? | Trae 6 categorías de ejemplo, más 5 de la investigación. | **A** Las 11 categorías del ejemplo (propuesta); **B** Lista propia del laboratorio | INV-13 | Laboratorio · INV-21 |
| INV-22 | ¿Rastrean los discos uno por uno (con identificador propio) o basta el lote? Además, en Fresado: ¿cómo eligen en qué disco o cubo va cada trabajo y de qué lote? ¿Quién lo anota y se usa el mismo disco para varios trabajos? | Solo se rastrea por lote. | **A** Solo por lote (propuesta); **B** Disco por disco | INV-24 | Laboratorio · INV-22 |
| INV-23 | ¿Algún artículo, por ejemplo un componente de implante, necesita número de serie? | No existe esta función. D5 ya la decidió David (piezas enteras); esta respuesta solo define si hace falta número de serie. | **A** Ningún artículo lleva serie (propuesta); **B** Algunos artículos sí llevan serie | INV-22 | Laboratorio · INV-23 |
| INV-26 | ¿El laboratorio tiene más de una sede? Si sí: ¿mueven material entre almacenes o sedes, uno surte a otro y cuánto tarda el traslado? | El traspaso es instantáneo: el material sale de un lugar y aparece en el otro al momento. No hay reabasto interno ni material «en tránsito». | **A** Traslado inmediato (propuesta); **B** Traslado con tiempo en camino | INV-27 | Laboratorio · INV-26 |
| INV-40 | ¿Las refacciones de equipo se guardan en el almacén y deben descontarse al usarse? | No se descuentan. Revisar después de que se defina N6 (11-09 §12). | **A** No se descuentan; **B** Se descuentan al usarse | EQU-20 | Laboratorio · INV-40 |
| INV-41 | ¿Necesitan saber en qué anaquel o gaveta está cada material, con su cantidad? | Ubicación por lote existe; falta cantidad por ubicación | **A** Solo ubicación; **B** Ubicación con existencia | INV-39 | Laboratorio · INV-41 |
| INV-42 | ¿Hay almacenes que solo ciertas personas pueden usar? | No existe. | **A** Sin restricción; **B** Almacén restringido | INV-35 | Laboratorio · INV-42 |
| INV-43 | ¿Guardan en almacén piezas que fabrican (modelos, aditamentos) antes de usarlas o entregarlas? | Se asume que no. | **A** No se guardan (propuesta); **B** Se guardan como existencia | — | Laboratorio · INV-43 |
| INV-07 | ¿A quién le compran cada material? | La semilla trae 4 proveedores ficticios (3 activos). | **A** Un proveedor principal por material; **B** Principal y alternos (propuesta) | INV-10 | Laboratorio · INV-07 |
| INV-10 | Lista real de proveedores, con días de entrega y crédito. Si hay lista de precios, compártala. | Trae 4 proveedores ficticios. | **A** Carga con entrega y crédito de cada uno (propuesta); **B** Solo nombre y contacto al inicio | INV-07 | Laboratorio · INV-10 |
| INV-16 | ¿Qué tolerancia de recepción (porcentaje) y desde qué monto se exige aprobar una compra? | Semilla: compras se aprueban, el aprobador puede ser quien pidió, 0 % de tolerancia (un solo porcentaje general). El aprobador de otra persona ya está decidido. | **A** Valores del ejemplo (propuesta); **B** Aprobar solo compras grandes y tolerar un pequeño excedente | INV-48, GEN-21 | Laboratorio · INV-16 |
| INV-45 | ¿Evalúan a sus proveedores (puntualidad, calidad, precio)? | Existe calificación manual A/B/C; no hay evaluación por criterios. | **A** No evalúan; **B** Evaluar con criterios | INV-48 | Laboratorio · INV-45 |
| INV-46 | ¿Compran algo en dólares u otra moneda, o todo es en pesos? | Solo pesos (MXN). Relacionada con D14 (fletes). | **A** Todo en pesos (propuesta); **B** Proveedores en dólares | INV-48, D14 | Laboratorio · INV-46 |
| INV-48 | Antes de comprar, ¿piden varias cotizaciones? ¿Cuántas como mínimo y quién elige al ganador? | El flujo solicitud, cotizaciones, selección y orden existe; no exige mínimo. | **A** Sin mínimo; **B** Mínimo de cotizaciones | INV-38, INV-45 | Laboratorio · INV-48 |
| INV-09 | Conteo físico por lote el día de arranque. ¿Quién lo levanta y con qué fecha de corte? | Hay existencia de ejemplo; la carga inicial real va por archivo con lote, caducidad y costo (N3, ARR-05). No hay lote genérico. | **A** Conteo con corte antes del arranque (propuesta); **B** Conteo por zonas en varios días | INV-25, ARR-05, N3 | Laboratorio · INV-09 |
| INV-15 | Conteos: ¿aprueban los ajustes? ¿Puede aprobar quien contó? ¿Qué diferencia (%) aceptan sin revisión? ¿Cuentan sin ver la existencia esperada (conteo ciego)? | La semilla aprueba ajustes, permite al mismo aprobador, 0 % y sin conteo ciego. AUD-09 ya decidió que el aprobador es otra persona; falta quién. | **A** Valores del ejemplo; **B** Tolerancia pequeña y conteo ciego (propuesta) | INV-25, INV-09 | Laboratorio · INV-15 |
| INV-17 | ¿Después de cuántos días sin avance sospechan que una orden aprobada se abandonó? | No hay valor de fábrica; la semilla `055_inventarios.js` trae 15 días. | **A** 15 días (valor actual) (propuesta); **B** 7 días | INV-18 | Laboratorio · INV-17 |
| INV-18 | Por familia o por artículo: ¿qué revisan para volver a usar material devuelto o sobrante? ¿Entra a cuarentena? ¿Lo cuentan, lo pesan o lo miden en volumen? | Sin criterios: Calidad evalúa cada caso a mano. | **A** Todo pasa por cuarentena y Calidad evalúa (propuesta); **B** Reglas por familia | INV-01, INV-24 | Laboratorio · INV-18 |
| INV-19 | ¿Por qué se pierde material? (motivos de merma) | Trae: manipulación, caducidad, contaminación, error de mezclado, falla de equipo, rechazo de calidad y remanente de unidad abierta. | **A** Los 7 motivos del ejemplo (propuesta); **B** Agregar motivos propios | INV-25 | Laboratorio · INV-19 |
| INV-25 | (a) ¿Quién registra recepciones, mermas y conteos? (b) ¿Quién puede corregir una captura equivocada? | Propuesta: el permiso de ajuste lo tiene Almacén. Depende de los roles de N5. | **A** Almacén registra y corrige (propuesta); **B** Almacén registra y Administración corrige (propuesta) | INV-15 | Laboratorio · INV-25 |
| INV-28 | ¿Cada cuánto cuentan el inventario y qué materiales cuentan más seguido? | No hay calendario de conteos: se hacen cuando alguien decide. | **A** Conteo por familia con frecuencia (propuesta); **B** Conteo general anual o semestral | INV-35 | Laboratorio · INV-28 |
| INV-36 | Al cerrar un disco o frasco abierto cuyo sobrante se tira, ¿lo hace el técnico o solo Almacén? | Con sobrante, solo quien ajusta el inventario puede cerrarlo. | **A** Solo Almacén (propuesta); **B** También el técnico | INV-35 | Laboratorio · INV-36 |
| INV-39 | ¿Sus materiales traen código de barras o QR? ¿Los leerían con el celular? ¿Imprimen etiquetas? | Sin lectura con cámara ni etiquetas de materiales. Para gafetes y etiquetas del escáner ya está decidido QR (David, 2026-11-03). | **A** Sin códigos; **B** Leer con celular e imprimir etiquetas | INV-41 | Laboratorio · INV-39 |
| INV-12 | ¿Con cuántos días de anticipación quieren ver un lote «por caducar» y desde cuántos es urgente? (Un solo valor sirve para Inventarios e Inteligencia, antes X12.) | No hay valor de fábrica: solo la semilla `055_inventarios.js` trae 90 y 30. Inteligencia queda «configuración pendiente» si no hay valor. | **A** 90 días y 30 días (valor actual) (propuesta); **B** 60 días y 15 días | INV-13 | Laboratorio · INV-12 |
| INV-13 | ¿Qué familias de materiales no caducan? Sus lotes entran sin fecha y quedan «no caduca». | De fábrica vacía; en semilla aleaciones y repuestos | **A** Aleaciones y repuestos (ejemplo) (propuesta); **B** Agregar otras familias como fresas o discos de zirconia | INV-12, INV-21, X14 | Laboratorio · INV-13 |
| INV-31 | ¿Qué materiales revisa Calidad al recibirlos, antes de que se puedan usar? | El mecanismo existe, pero sin familias definidas: nada se retiene por defecto. | **A** Solo materiales críticos (propuesta); **B** Todo lo que entra | INV-32, INV-51 | Laboratorio · INV-31 |
| INV-37 | Si un fabricante retira un lote (recall), ¿quién avisa a las clínicas, por qué medio, y deja constancia? | Calcula a quién afecta, pero no avisa. | **A** Aviso manual con constancia (propuesta); **B** Aviso desde el sistema | INV-34 | Laboratorio · INV-37 |
| 3.3-01 | ¿Pueden mandar una foto de la etiqueta de cada material (caducidad o fabricación más vida útil, no congelar, temperatura y humedad)? | La caducidad y los lotes se registran por material. La instalación del laboratorio no trae vidas útiles precargadas; las de la base de desarrollo son referencias, no datos del laboratorio. | **A** Mandar foto de la etiqueta de cada material (propuesta); **B** Llenar una tabla por familia de material | INV-05 | Laboratorio · 3.3-01 |
| 3.3-02 | ¿Qué marcas compran de zirconia, titanio, aleaciones, cerámica, revestimientos, acrílicos, dientes, ceras, yesos, alambre, nylon, láminas, componentes de implante y composite? | La instalación del laboratorio no trae marcas precargadas; las de la base de desarrollo son referencias, no datos del laboratorio. | **A** Confirmar o tachar las marcas de la lista (propuesta); **B** Mandar facturas recientes de compra | — | Laboratorio · 3.3-02 |
| INV-11 | ¿Cómo valúan el inventario: costo promedio, costo estándar o costo por lote? | La semilla trae promedio ponderado; sin método elegido, la API responde 409 `CONFIGURACION_PENDIENTE`. | **A** Costo promedio ponderado (propuesta); **B** Costo por lote | INV-06 | Laboratorio · INV-11; DG·FIN-07 |
| INV-06 | ¿Cuál fue el último costo de compra de cada artículo? | Trae costos de ejemplo (disco $480, CoCr $1.20/g…). | **A** Último costo de factura con fecha (propuesta); **B** Costo promedio de los últimos meses | INV-11 | Laboratorio · INV-06 |
| SUP-16 | ¿Distinguen un material por tono, translucidez o espesor? ¿Como artículos distintos o como característica del mismo? ¿Cómo nombran los cubos de disilicato (HT, LT) y qué más cambia entre ellos? | No hay atributos técnicos; cada variante tendría que ser un artículo distinto. | **A** Cada variante es un artículo distinto; **B** Un artículo con características | INV-21 | Laboratorio · SUP-16; DG·INV-03 |
| SUP-1 | ¿Cobran y producen con esta unidad: fija por pieza (un puente de 3 = 3), removible por arcada, corona sobre implante por corona y barra e híbrida por arcada? | Las recetas de referencia suponen: fija por pieza, removible por arcada, corona sobre implante por corona, y barra e híbrida por arcada. | **A** La unidad de la referencia; **B** Otra unidad en alguna familia | X1, SUP-2 | Laboratorio · SUP-1 |
| SUP-2 | ¿Cuántos implantes lleva normalmente una barra o una híbrida? ¿Lo anotan en cada orden? | La referencia supone 4 implantes por arcada; el número no se captura en la orden como dato propio. | **A** 4 implantes por arcada; **B** Otro número típico, anotado en cada orden | SUP-5, SUP-20 | Laboratorio · SUP-2 |
| SUP-3 | Colado: ¿cuántas piezas cuelan por cilindro? ¿Reciclan botones y bebederos? ¿Cuánto pesa la cera con bebederos de una corona, de un puente de 3 y de una híbrida? | Referencia: 1 corona por colado y solo metal nuevo, 13 g por corona (6.3 g con 3 por colado). Rango publicado 4.6 a 13 g, confianza baja. | **A** 13 g por corona, metal nuevo; **B** Varias piezas por colado y reciclado parcial | X7, X3 | Laboratorio · SUP-3 |
| SUP-4 | ¿Cuántas piezas salen de un disco de zirconia, por espesor y tipo de trabajo? | El 1 disco por corona es una semilla de desarrollo por categoría; el portal local y la instalación real no cargan semillas (desde 2026-10-30). | **A** 18 piezas por disco de 98 mm; **B** Una tabla propia por espesor y tipo de trabajo | X1 | Laboratorio · SUP-4 |
| SUP-5 | ¿Quién compra cada componente de implante: Ti-base, análogos, pilares multi-unit y scan bodies, el laboratorio o la clínica? | Sin fuente. La receta reserva siempre estos componentes del almacén del laboratorio. El laboratorio no custodia material de clientes. | **A** Todos los compra el laboratorio; **B** Depende del componente: algunos los manda la clínica | SUP-20, INV-23 | Laboratorio · SUP-5; Laboratorio · SUP-20 |
| SUP-6 | ¿Cuál es la técnica principal de cada producto (por ejemplo NiCr, carilla inyectada, barra fresada en casa o híbrida colada)? | La técnica de cada receta es una inferencia: NiCr, carilla inyectada, barra fresada en casa e híbrida colada. | **A** Las técnicas inferidas por el sistema; **B** Técnica distinta en alguno de los productos | X2, X3, X4, X5, X6 | Laboratorio · SUP-6 |
| SUP-7 | ¿Pueden medir su consumo real de cerámica, aleación y acrílico? | Se tomó el valor de mayor consumo publicado, para no subestimar. | **A** Sí, lo miden con una báscula (propuesta); **B** No, usan el valor publicado | SUP-21, SUP-14 | Laboratorio · SUP-7 |
| SUP-8 | Dientes de las parciales: ¿los anotan por orden o usan un promedio? ¿Los sobrantes de la tablilla regresan a existencia? | Los dientes varían por caso y la receta no lleva cantidad; no se maneja el sobrante de tablilla. | **A** Anotan los dientes en cada orden; **B** Usan un promedio por tipo de trabajo, y el sobrante se tira | SUP-15 | Laboratorio · SUP-8 |
| SUP-9 | En implantes: ¿hacen modelo preliminar y modelo maestro, o un modelo impreso? | La referencia supone 2 modelos, es decir 8 réplicas de análogo. | **A** Dos modelos (preliminar y maestro); **B** Un solo modelo impreso | X11, SUP-5 | Laboratorio · SUP-9 |
| SUP-10 | ¿Qué materiales y qué estación usa cada paso que hoy no tiene estación clara (inyección, estratificado, duplicado, retenedores, cementado, modelos)? | Hay 10 estaciones cargadas (Recepción, Ajuste, Dados, Escaneo, Diseño, Fresado e impresión, Terminado y maquillaje, Placas, Control de calidad, Logística y entrega). Faltan ubicar estos pasos. | **A** Asignarlos a las estaciones existentes; **B** Crear estaciones nuevas para los pasos que lo ameritan | SUP-22 | Laboratorio · SUP-10 |
| SUP-11 | ¿Qué consumibles generales quieren controlar en inventario (fresas, abrasivos, separadores, agua destilada…)? | Quedan fuera de las recetas; solo se manejan como artículos si se dan de alta. | **A** Controlar solo los caros o críticos; **B** Controlar todos los consumibles | INV-03 | Laboratorio · SUP-11 |
| SUP-12 | ¿Usan discos de PMMA para provisionales, de cera para fresar o de CoCr presinterizado? ¿Cuántas piezas sacan por disco? | PMMA: 25 a 32 coronas provisionales por disco (estimación publicada). Cera y CoCr, sin dato. | **A** La estimación publicada para PMMA; **B** Tabla propia por tipo de disco | SUP-4 | Laboratorio · SUP-12 |
| SUP-13 | ¿Quién valida y publica las recetas en el sistema (permiso «Mantener recetas»)? | Propuesto: Coordinación de producción. Las recetas llevan versiones. | **A** Coordinación de producción (propuesta); **B** Dirección o Administración | INV-25 | Laboratorio · SUP-13 |
| SUP-14 | ¿Qué materiales se pesan o se miden por volumen? ¿Cuál es su equivalencia (contenido por frasco, tara del envase)? | Solo existe la conversión a la presentación de compra. | **A** Pesan los polvos y sólidos, miden los líquidos; **B** Cuentan piezas o frascos completos | INV-18, SUP-15, SUP-21 | Laboratorio · SUP-14 |
| SUP-15 | ¿Cuáles de estos materiales siempre se usan como piezas enteras (tornillos, pilares, componentes, discos fuera de una unidad abierta)? | Toda cantidad admite hasta 4 decimales. | (lista de materiales; lo que no se nombre se podrá fraccionar) | SUP-14 | Laboratorio · SUP-15 |
| SUP-17 | ¿Hay materiales que solo sirven en cierta fresadora u horno? | No existe. | **A** Sí, algunos son exclusivos; **B** No, sirven en todas | INV-22 | Laboratorio · SUP-17 |
| SUP-18 | ¿Qué resinas o líquidos caducan al poco tiempo de abiertos, y en cuántos días? | No existe. | **A** Sí, hay algunos con vida corta tras abrirse; **B** No, rigen la fecha del envase | X12 | Laboratorio · SUP-18 |
| SUP-19 | ¿Controlan la vida útil de fresas u otras herramientas? | Hay vida útil de equipos (useful_life_years), pero no de fresas ni herramientas consumibles. | **A** Sí, cuentan los usos de cada fresa; **B** No, las cambian cuando se nota | SUP-11 | Laboratorio · SUP-19 |
| SUP-21 | ¿Tienen báscula u otros instrumentos de medición, o anotan a mano? | Las mediciones se capturan a mano. | **A** Tienen báscula y anotan a mano; **B** Tienen instrumentos que podrían conectarse | SUP-7, SUP-14 | Laboratorio · SUP-21 |
| SUP-22 | Para los pasos de Ajuste, Dados y Placas, ¿qué materiales y consumibles gasta cada uno (yeso, cera, acrílico, tornillos, discos)? | Las rutas nuevas no tienen recetas y SUP-10 pregunta estaciones, no consumo por paso. | **A** Descontar solo materiales principales; **B** Descontar todo lo que se usa | SUP-10, SUP-11 | Laboratorio · SUP-22 |
| REC-01 | ¿Cómo hacen la corona de zirconio (disco precoloreado o blanco con colorante), qué marca y espesor usan, y cuántos gramos de maquillaje y glaseado gastan por corona? | Receta de ejemplo: 1 disco + 0.2 ml de colorante. Ese ejemplo solo existe en la base de desarrollo, por categoría y no por producto: la instalación del laboratorio no trae recetas. Hay además una referencia investigada (con su nivel de confianza) como punto de partida; nada está confirmado por el laboratorio. Faltan cantidades: gramos de maquillaje y de glaseado por corona. | **A** Usar la referencia del sistema y ajustar con el uso; **B** Zirconia blanca con líquido colorante o recorte con cerámica | X1 | Laboratorio · REC-01 |
| REC-02 | ¿Hasta cuántas unidades de puente hacen y cuántas unidades salen por disco? ¿Cuánto maquillaje y glaseado por unidad? | Receta de ejemplo: 1 disco por unidad. Ese ejemplo solo existe en la base de desarrollo, por categoría y no por producto: la instalación del laboratorio no trae recetas. Hay además una referencia investigada (con su nivel de confianza) como punto de partida; nada está confirmado por el laboratorio. Faltan cantidades: maquillaje y glaseado por unidad. | **A** Usar la referencia del sistema y ajustar con el uso; **B** Rendimiento menor por disco, por ejemplo la mitad | REC-01, X1 | Laboratorio · REC-02 |
| REC-03 | ¿Qué aleación y sistema cerámico usan, qué cilindro y líquido de revestimiento, y cuánto glaseado por corona? | Receta de ejemplo: 3 g de CoCr + 6 g de porcelana opaca. Ese ejemplo solo existe en la base de desarrollo, por categoría y no por producto: la instalación del laboratorio no trae recetas. Hay además una referencia investigada (con su nivel de confianza) como punto de partida; nada está confirmado por el laboratorio. Faltan cantidades: glaseado (natural en horno o con pasta o polvo). | **A** Usar la referencia del sistema y ajustar con el uso; **B** Aleación de níquel-cromo con cilindro compartido | X7, X8, SUP-3 | Laboratorio · REC-03 |
| REC-04 | ¿Cuánto pesa la cera con bebederos de un puente de 3, qué cilindro usan y cuánta cerámica por unidad (el póntico igual que una corona)? | Receta de ejemplo: 5 g de CoCr + 10 g de porcelana opaca. Ese ejemplo solo existe en la base de desarrollo, por categoría y no por producto: la instalación del laboratorio no trae recetas. Hay además una referencia investigada (con su nivel de confianza) como punto de partida; nada está confirmado por el laboratorio. Faltan cantidades: glaseado. | **A** Usar la referencia del sistema y ajustar con el uso; **B** Pesar la cera real del puente de 3 | REC-03, SUP-3 | Laboratorio · REC-04 |
| REC-05 | ¿Qué técnica usan para la carilla (prensada o estratificada), cuántas carillas por cilindro y en qué presentación compran el revestimiento? ¿Cuánto maquillaje y glaseado por carilla? | Receta de ejemplo: 2 g de porcelana opaca. Ese ejemplo solo existe en la base de desarrollo, por categoría y no por producto: la instalación del laboratorio no trae recetas. Hay además una referencia investigada (con su nivel de confianza) como punto de partida; nada está confirmado por el laboratorio. Faltan cantidades: maquillaje y glaseado por carilla. | **A** Usar la referencia del sistema y ajustar con el uso; **B** Estratificado con cerámica y sin pastilla | X4 | Laboratorio · REC-05 |
| REC-06 | ¿Qué composite usan y cuántos gramos para un inlay MO y para uno MOD? | Receta de ejemplo: 2 g de resina. Ese ejemplo solo existe en la base de desarrollo, por categoría y no por producto: la instalación del laboratorio no trae recetas. Hay además una referencia investigada (con su nivel de confianza) como punto de partida; nada está confirmado por el laboratorio. Faltan cantidades: cantidad para MOD. | **A** Usar la referencia del sistema y ajustar con el uso; **B** Gramos medidos por el laboratorio para MO y MOD | — | Laboratorio · REC-06 |
| REC-07 | ¿Cuál es su técnica (rodillo, enfilado, prueba, mufla, termocurable) y cuánto polímero, monómero, dientes, cera rosa y yeso gastan por arcada? | Receta de ejemplo: 20 g de resina. Ese ejemplo solo existe en la base de desarrollo, por categoría y no por producto: la instalación del laboratorio no trae recetas. Hay además una referencia investigada (con su nivel de confianza) como punto de partida; nada está confirmado por el laboratorio. Faltan cantidades: acrílico autopolimerizable de la base, cera rosa y yeso por mufla. | **A** Usar la referencia del sistema y ajustar con el uso; **B** Receta con gramos promedio y no del caso extra grande | SUP-8 | Laboratorio · REC-07 |
| REC-08 | ¿Los retenedores son forjados o preformados, cuántos por prótesis, y cuánto polímero y monómero según la extensión de la base? | Receta de ejemplo: 12 g de resina. Ese ejemplo solo existe en la base de desarrollo, por categoría y no por producto: la instalación del laboratorio no trae recetas. Hay además una referencia investigada (con su nivel de confianza) como punto de partida; nada está confirmado por el laboratorio. Faltan cantidades: dientes, alambre, cera rosa y yeso. | **A** Usar la referencia del sistema y ajustar con el uso; **B** Receta por tamaño de base (chica, mediana, grande) | SUP-8 | Laboratorio · REC-08 |
| REC-09 | ¿Qué marca de CoCr, revestimiento y líquido usan, cómo duplican (silicona o agar) y cuánto polímero y monómero van en las sillas? | Receta de ejemplo: 8 g de CoCr. Ese ejemplo solo existe en la base de desarrollo, por categoría y no por producto: la instalación del laboratorio no trae recetas. Hay además una referencia investigada (con su nivel de confianza) como punto de partida; nada está confirmado por el laboratorio. Faltan cantidades: duplicado (gramos) y dientes. | **A** Usar la referencia del sistema y ajustar con el uso; **B** Considerar metal reciclado | X3 | Laboratorio · REC-09 |
| REC-10 | ¿El rebase es termocurable en mufla o autopolimerizable, y pueden medir cuánto material gasta? | Receta de ejemplo: 6 g de resina. Ese ejemplo solo existe en la base de desarrollo, por categoría y no por producto: la instalación del laboratorio no trae recetas. Hay además una referencia investigada (con su nivel de confianza) como punto de partida; nada está confirmado por el laboratorio. Faltan cantidades: yeso por mufla. | **A** Usar la referencia del sistema y ajustar con el uso; **B** Autopolimerizable con pocos gramos | — | Laboratorio · REC-10 |
| REC-11 | ¿Qué tamaño de cartucho usan según el caso y cuántos gramos de yeso usa su inyectora? | Receta de ejemplo: 10 g de resina. Ese ejemplo solo existe en la base de desarrollo, por categoría y no por producto: la instalación del laboratorio no trae recetas. Hay además una referencia investigada (con su nivel de confianza) como punto de partida; nada está confirmado por el laboratorio. Faltan cantidades: dientes. | **A** Usar la referencia del sistema y ajustar con el uso; **B** Cartucho según el tamaño del caso | X5 | Laboratorio · REC-11 |
| REC-12 | ¿Es zirconia pegada a Ti-base atornillada o cementada sobre pilar, hay prueba en boca, y la Ti-base, el tornillo y el análogo los compra el laboratorio (el laboratorio no guarda material de clientes)? ¿Cuánto cemento, primer, maquillaje y glaseado? | Receta de ejemplo: 1 disco + 1 tornillo. Ese ejemplo solo existe en la base de desarrollo, por categoría y no por producto: la instalación del laboratorio no trae recetas. Hay además una referencia investigada (con su nivel de confianza) como punto de partida; nada está confirmado por el laboratorio. Faltan cantidades: cemento, primer, maquillaje y glaseado. | **A** Usar la referencia del sistema y ajustar con el uso; **B** Corona cementada sobre pilar personalizado | X1, SUP-5 | Laboratorio · REC-12 |
| REC-13 | ¿Fresan la barra o la compran, cuántas salen por disco de titanio, cuántos tornillos multi-unit y réplicas llevan, y quién compra los pilares y clips? | Receta de ejemplo: 8 g de CoCr + 4 tornillos. Ese ejemplo solo existe en la base de desarrollo, por categoría y no por producto: la instalación del laboratorio no trae recetas. Hay además una referencia investigada (con su nivel de confianza) como punto de partida; nada está confirmado por el laboratorio. Faltan cantidades: clips o hembras, pilares. | **A** Usar la referencia del sistema y ajustar con el uso; **B** Barra comprada ya hecha | X2 | Laboratorio · REC-13 |
| REC-14 | ¿Qué técnica usan (colada, fresada comprada o híbrida de zirconia), cuánto pesa la cera, cuántos dientes ponen y qué cilindro usan por arcada? | Receta de ejemplo: 25 g de resina + 4 tornillos. Ese ejemplo solo existe en la base de desarrollo, por categoría y no por producto: la instalación del laboratorio no trae recetas. Hay además una referencia investigada (con su nivel de confianza) como punto de partida; nada está confirmado por el laboratorio. Faltan cantidades: opaquer rosa. | **A** Usar la referencia del sistema y ajustar con el uso; **B** Estructura fresada comprada | X2 | Laboratorio · REC-14 |
| X2 | ¿La barra se fresa en el laboratorio (con qué disco), se cuela o se compra hecha? ¿A quién? | El ejemplo usa 8 g de CoCr; la investigación, un disco de titanio o una barra comprada. | **A** Fresada en el laboratorio de un disco de titanio; **B** Comprada hecha a un tercero | SUP-6 | Laboratorio · X2 |
| X3 | ¿Cuelan los esqueléticos o los mandan a maquilar? ¿Qué pasos siguen? | El ejemplo usa la ruta de la prótesis total, sin duplicado ni colado; la investigación supone colado de CoCr sobre modelo refractario. | **A** Cuelan en el laboratorio; **B** Los mandan a maquilar | SUP-3, X7 | Laboratorio · X3 |
| X4 | ¿Cómo hacen las carillas: inyectadas, fresadas o feldespáticas? ¿Qué marca? | El ejemplo usa zirconia y porcelana opaca; la investigación supone disilicato inyectado, sin paso de inyección en las rutas. | **A** Disilicato inyectado; **B** Disilicato fresado | SUP-16 | Laboratorio · X4 |
| X5 | ¿Inyectan flexibles en el laboratorio? ¿Qué marca y qué tamaño de cartucho? | El ejemplo usa resina; la investigación, cartucho de nylon inyectado. | **A** Inyectan nylon en el laboratorio; **B** Usan resina o lo mandan fuera | SUP-6 | Laboratorio · X5 |
| X7 | ¿Qué aleación usan en cada tipo de trabajo? ¿Con o sin berilio? ¿Qué marca? | El «Hoy» del ejemplo con una sola aleación CoCr es semilla de dev. En metal-ruta (solo en rama) la captura incluye aleación/metal. | **A** Dos aleaciones: NiCr y CoCr (propuesta); **B** Una sola aleación para todo | SUP-3 | Laboratorio · X7 |
| X8 | ¿Qué capas aplican y cuántos gramos gastan por pieza? | El ejemplo pone 6 g de porcelana opaca por corona; la investigación, 0.26 g de opaquer, 1.09 g de dentina y 0.45 g de esmalte. | **A** Tres capas: 0.26, 1.09 y 0.45 g; **B** Capas y gramos propios | SUP-7 | Laboratorio · X8 |
| X9 | ¿Qué polímeros, monómeros y resinas compran por separado? | El ejemplo tiene una sola resina; la investigación separa polímero, monómero, acrílico claro, nylon y composite. | **A** Comprarlos por separado; **B** Usar un solo acrílico genérico | INV-03 | Laboratorio · X9 |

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

Nota de ids: los FIN-13 a FIN-16 del cuestionario viejo de Inventario chocan con los FIN-13 a FIN-16 del repo (mermas por orden, precio de reposición, cargo de la orden). Se usan D10, D12, D13 y D14.

---

## 5. Finanzas

### Abiertas para el laboratorio

| id | Pregunta | Hoy (verificado contra dev) | Opciones | Relacionadas | Origen |
|---|---|---|---|---|---|
| FIN-05 | ¿Cargamos al menos 12 meses de historial de órdenes entregadas para un pronóstico con temporadas? (No confundir con ARR-03.) | `pronostico()` en `dominio/inteligencia.js:1404` promedia las unidades entregadas por semana sobre `semanas_base_pronostico` (configurable; sin él responde «configurado: false»). No hay temporadas. Se guardan hasta 26 fotos semanales para medir la precisión. | **A** Cargar historial y usar temporadas; **B** seguir con el promedio semanal (propuesta) | INT-04 | DG·FIN-05 |
| FIN-06 | ¿De dónde sacamos el costo de un minuto de trabajo y los gastos fijos, y quién los confirma? | Se usa un costo estimado por minuto y un porcentaje de material por línea; no hay captura de gastos fijos. Se pedirá al contador. Se relaciona con ARR-10, PAG-01 y el turno de 8.5 h (N9). | **A** El contador o el laboratorio dan el costo y los gastos fijos (propuesta); **B** mantener la estimación y marcar la rentabilidad como aproximada | ARR-10, PAG-01 | DG·FIN-06 |
| COB-02 | Nombres de los 2 doctores que pagan cada semana. | Ver 11-09 §6. | (respuesta abierta) | COB-01, COB-03 | 11-09 §6 |

### Ya resuelto

| id | Qué se decidió | Dónde consta | Estado |
|---|---|---|---|
| FIN-01 | Construir; depende del proveedor de CFDI (ARR-07) y de los datos fiscales (ARR-08) | 11-09 | por construir |
| FIN-03 | Anulada por C3, C4 y C5 | 11-09 §3 | hecho |
| FIN-04 | Resuelta (`ajustes/base.js:46`) | dev | hecho |
| FIN-07 | El costeo ya lo hace el sistema | dev | hecho |

FIN-02 (renombrar el permiso `finanzas.facturar` a notas internas) lo decide David.

---

## 6. Logística

_Los ids LOG-xx de este apartado son ids de cuestionario; no confundir con los LOG-01 a LOG-12 de `ERP-DECISIONES-PENDIENTES.md` (otro significado)._

### Abiertas para el laboratorio

| id | Pregunta | Hoy (verificado contra dev) | Opciones | Relacionadas | Origen |
|---|---|---|---|---|---|
| LOG-05 | ¿Qué color lleva cada día de entrega (lunes naranja, martes rosa, miércoles azul cielo, jueves verde, viernes morado) y cómo se marca la etiqueta por ruta? | La etiqueta del paquete se ve en pantalla (folio, destino y ventana; `etiquetaUnidad.js`, 50 x 25 mm) sin color por día ni por ruta. No imprime directo. La fuente de esos colores no está en el repo. | **A** Construir color por día y etiqueta por ruta (propuesta); **B** dejarlo en papel | LOG-21, ESC-C1, ESC-C4 | DG·LOG-05 |
| LOG-07 (id de cuestionario; no confundir con LOG-07 del repo) | ¿Cuántas horas puede estar un paquete sellado sin salir antes de avisar? | Hay 5 umbrales en `ajustes/logistica.js:40-45` y ninguno cubre «paquete listo sin salir». Sin números aparece el aviso de alertas no configuradas. | **A** Definir un tiempo máximo y activar el aviso (propuesta); **B** no avisar por ahora | — | DG·LOG-07 |
| LOG-04 (id de cuestionario; no confundir con LOG-04 del repo) | Cuando el dentista rechaza una pieza al entregarla, ¿se abre un caso de Calidad y la pieza vuelve a producción? Distinguir «no entregado» de «rechazo clínico». | Al registrar el rechazo no se abre ningún caso de Calidad. Calidad solo muestra rechazos de inspección interna. Se une con LOG-03 (David decide si se fusionan). | **A** Vincular el rechazo con un caso de Calidad (propuesta); **B** mantenerlos separados | LOG-03, LOG-17 | DG·LOG-04 |
| LOG-03 (id de cuestionario; no confundir con LOG-03 del repo) | Cuando un paquete regresa porque el doctor no está o debe dinero, ¿lo registramos como «Resguardo» con causa, intentos y tiempo? | El envío vuelve a «abierto» como uno recién armado; sin estado de resguardo, intentos ni tiempo. Las causas no están en el catálogo. | **A** Crear el estado «Resguardo» (propuesta); **B** volver a «abierto» con una nota | LOG-04, LOG-17 | DG·LOG-03 |
| LOG-01 (id de cuestionario; no confundir con LOG-01 del repo) | Si se marcó mal «se regresa» o «va en el trabajo» y el envío ya salió, ¿se puede corregir y quién lo hace? | Solo se corrige con motivo mientras el envío está abierto (`corregirMaterialRegreso`, `comandos-salida.js:638-672`); en ruta queda fijo. Existe `devolverEnvio` (812-845). El aviso al mensajero ahora es dentro del sistema (N4). | **A** Seguir fijo; **B** corregir en ruta con motivo y bitácora (propuesta) | LOG-04, LOG-17 | DG·LOG-01 |

### Ya resuelto

| id | Qué se decidió | Dónde consta | Estado |
|---|---|---|---|
| LOG-02 | Decidido (HR-3) | ERP-DECISIONES-PENDIENTES.md | hecho |
| LOG-06 | Reabrir la conciliación de efectivo (`reabrirConciliacionEfectivo`, `comandos-caja.js`, con pruebas) | dev | hecho |
| Doble registro del efectivo del mensajero | N4/N5 | 11-09 §6, §12 | por construir |

Son 5 abiertas (LOG-01, 03, 04, 05 y 07); quién corrige un envío en ruta y si se fusionan LOG-03 y LOG-04 los decide David.

---

## 7. Operación

### Abiertas para el laboratorio

| id | Pregunta | Hoy (verificado contra dev) | Opciones | Relacionadas | Origen |
|---|---|---|---|---|---|
| ESC-C1 | ¿Qué impresora y qué rollo de etiquetas usarán? | La etiqueta sale en 50 x 25 mm (`etiquetaUnidad.js`). | (respuesta abierta) | LOG-05 | Estaciones con escáner · C1 |
| ESC-C2 | ¿Dónde se pega la etiqueta y quién la imprime? | Sin definir. | (respuesta abierta) | ESC-C1 | Estaciones con escáner · C2 |
| ESC-C3 | Si una caja lleva varios trabajos, ¿una etiqueta por caja o por trabajo? | Sin definir. | **A** Una por caja; **B** una por trabajo | ESC-C2 | Estaciones con escáner · C3 |
| ESC-C4 | ¿Qué colores van por día y por ruta? | La fuente de los colores no está en el repo. | (respuesta abierta) | LOG-05 | Estaciones con escáner · C4 |
| ESC-G1 | Piloto del escáner: ¿confirman Diseño, una tablet, un lector y una semana? | HR-5 y RELEVO ya fijan Diseño, 1 semana, 1 tablet, 1 lector; solo se confirma. | **A** Sí; **B** otro arreglo | ESC-G2, ESC-G3 | Estaciones con escáner · G1 |
| ESC-G2 | ¿Quién es el técnico del piloto y quién lo acompaña? | Sin definir. | (respuesta abierta) | ESC-G1 | Estaciones con escáner · G2 |
| ESC-G3 | ¿Qué fecha de inicio del piloto? | Sin definir. | (respuesta abierta) | ESC-G1 | Estaciones con escáner · G3 |

### Ya resuelto

Nada nuevo. Respaldos automáticos: lo decide David (`docs/ERP-PRODUCCION.md:229-233` los exige; paso 7 de 11-09 §4).

---

## 8. Plataforma

### Abiertas para el laboratorio

_Ninguna abierta para el laboratorio._

### Ya resuelto

| id | Qué se decidió | Dónde consta | Estado |
|---|---|---|---|
| PLA-01 | Tope de 70 MiB (la SPEC aún dice 60 MiB en 26 lugares) | 10-30 | hecho |
| PLA-02 | Anulada por C5. El PR #135 está fusionado; el código sigue en `ajustes/captura.js:16` | 11-09 §1 | hecho |
| PLA-03 | Anulada por C1 y hecha (PR #144) | 11-09 §3 | hecho |
| PLA-04 | Decidida | 10-30 | hecho |
| PLA-05 | Por construir en `components/configuracion/MiCuenta.jsx` | 10-30 | por construir |
| PLA-06 | Por construir en `cuenta.js:114` | 10-30 | por construir |
| PLA-07 | Decidida, más N5 | 10-30; 11-09 | por construir |
| PLA-08 | Conservar todo, sin anonimizar (David, 2026-10-30). El aviso de privacidad debe decirlo | 10-30 §1 | por construir |
| PLA-09 | Sin segundo factor (la línea 544 de `ERP-DECISIONES-PENDIENTES.md` lo contradice) | 10-30 | por decidir |
| PLA-10, PLA-12 | Decididas (PLA-12: 72 h) | 10-30 | hecho |
| PLA-11 | PR #143, migraciones 213 y 221 | dev | hecho |

---

## Decide David (no va al laboratorio)

| id | Tema | Posiciones | Respuesta |
|---|---|---|---|
| CAP-01 | La fecha de entrega durante la prueba | Laboratorio B (la fecha se recorre) frente a SPEC `docs/specs/SPEC-CAPTURA-ORDEN.md:5916`, 364, 2209 y C15 | |
| CAP-03 | Aceptar siempre la orden completa o por trabajo | A del 10-30 (siempre completa) frente a la casilla por trabajo del 2026-10-21; la pantalla `RevisionOrdenPanel.jsx` aún trae «Por trabajos» | |
| CAP-07 | Quién cambia la política de nómina | B (Dirección) frente a AUD-23 y `roles-propuestos.js:30-36`; N5 rehace los roles | |
| CAP-10 | Días de la entrega | B (N días fijos, N sin definir) frente a DEC-CAP-84 y N1 | |
| PRO-01 motor de rutas | Motor de rutas (B) | Frente a PRO-57 (ya hecho) | |
| D16 | Devoluciones a proveedor | David 10-30 «no maneja devoluciones» frente al laboratorio 11-09 «el proveedor descuenta sobre la factura»; prevalece 11-09 y D21 depende | |
| PLA-02 / PLA-03 | Estado de las anuladas | Anuladas por C5 y C1; confirmar | |
| PRO-01 lista de precios / PRO-33 guardas | Choque de guardas y Encerado/Diseño diagnóstico | Lista de precios frente a guardas | |
| PLA-01..12 | Quién respondió con el rol de laboratorio | Confirmar autoría | |
| PRO-08 plazos | 5/7/10 días (artefacto viejo) o 6/8/9 y otros 7 (semilla `010_base_erp.js:121`) | | |
| Escáner: piloto | Piloto en Diseño (G1 a G3) frente a HR-5 | | |
| Respaldos automáticos | `docs/ERP-PRODUCCION.md:229-233` los exige | | |
| ARR-07 | Proveedor de CFDI | | |
| Segundo factor | Línea 544 de `ERP-DECISIONES-PENDIENTES.md` frente a PLA-09 | | |
| Quién da acceso a usuarios | Solo director 1 (11-09 §8) o también director 2 (N5) | | |
| LOG-03 + LOG-04 | Fusionarlos o no | | |
| Envío en ruta | Quién corrige un envío en ruta | | |
| FIN-02 | Renombrar `finanzas.facturar` a notas internas y permitir CFDI aparte | | |
| D-RUT-05, D-DES-01 | Rutas y qué ve el técnico de sus pagos | | |
| PRO-T7, D-DES-04, D-DES-09, D-DES-03/07 | Garantía de diseño, redondeo (entero o centavos, AUD-16), periodicidad de la nómina, repetición con C7 frente a DEC-3 | | |
| PRO-61/62/02 | Cerámica | | |
| Barras | Como línea propia | | |
| G-INV-01 | Quién convierte «faltante» en «reservado» (evento `material_surtido`; A automático al recibir, B manual) | | |
| G-INV-02 | Encender «material por faltar» y con qué severidad (A advertencia, B crítica) | | |
| D16, D22, D14, D6 | Devoluciones, plazo de D22, si el laboratorio paga fletes (D14), D6 frente a N5 | | |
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

Los vigentes que se retiran cuando exista su versión nueva: Captura `9vLYYeS7f8bCiTCLubyDvj`, Producción `KXoZyKEqQQNyPHacnQ7phE`, Inventario `XhxSbnVF29DSwYoF9iDTgF`, Finanzas `2n8DLYBLw4pCrVseSCLRdE`, Logística `Y2Nuwx3A69UpjgvNnU8XvX`, Plataforma `M62gPgGekT8Fsj3v9kvXcA` (sin preguntas abiertas) y Arranque `WnRErszHL72WqMYNFG61Qk`.

---

## Conteo final

| Área | Abiertas para el laboratorio |
|---|---|
| Arranque | 1 (ARR-09) y las entregas de la tabla |
| Captura | 0 |
| Producción | 77 (73 del cuestionario más 4 del escáner: A1, B2, B4, F2) |
| Inventario | 80 |
| Finanzas | 3 (FIN-05, FIN-06, COB-02) |
| Logística | 5 |
| Operación | 7 (etiquetas y piloto) |
| Plataforma | 0 |
