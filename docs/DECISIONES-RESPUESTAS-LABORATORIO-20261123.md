# Respuestas del laboratorio · 2026-11-19 y 2026-11-23

Respuestas que el laboratorio guardó en los cuestionarios web de Inventario
(https://claude.ai/artifact/AGjb3vfE7YjJHJCgmLccWM), Logística (https://claude.ai/artifact/Cojf1sAbJHAx3wKfikdP1U) y
Barras (https://claude.ai/artifact/WkLgVoQM5HwrYcyBzFPu4P). David las pasó el 2026-11-26 para anotarlas en el
repositorio. Responde el rol laboratorio. La fecha de cada respuesta va en su fila.

## Regla de aplicación

- Rige la misma regla que en `DECISIONES-RESPUESTAS-LABORATORIO-20261109.md`: estas respuestas prevalecen sobre la SPEC,
  el código, las semillas y las pruebas que las contradigan.
- Cada cambio que las aplique cita el punto en su commit o PR, por ejemplo «BAR-08, 2026-11-23».
- Las respuestas van tal como las escribió el laboratorio, con sus errores de dedo, entre comillas.
- La letra elegida va traducida con la columna «Opciones» de su pregunta en `PREGUNTAS-LABORATORIO.md`.
- Lo que el laboratorio escribió en el comentario o en los incisos prevalece sobre la letra que eligió (David, 2026-11-26). Si la letra contradice lo escrito, manda lo escrito y no se abre una duda nueva. Solo se abre una duda cuando lo escrito no contesta lo que se preguntó o le falta un dato.
  Las dudas de §2 son solo las de ese último caso.

## 1. Respuestas

### Barras (2026-11-23)

| Punto | Fecha | Letra elegida | Comentario del laboratorio | Qué implica | Estado |
|---|---|---|---|---|---|
| BAR-01 · Barra removible y prueba de rodillo | 2026-11-23 | **B** Sí lleva prueba de rodillo, como dice la lista de precios | — | La ruta de la barra removible incluye la prueba de rodillo. No dijeron qué es la «prueba de CI»; queda en BAR-13. | Por construir; duda en BAR-13 |
| BAR-02 · Nombres de las barras | 2026-11-23 | **A** Sí, metálico quiere decir titanio y van en ese orden | «el metal para barras por default debe ser titanio, me explique mal debe decir titanio» | En los nombres de la lista, «metálico» es titanio. «Refuerzo metálico» es zirconia + titanio, «barra metálica con acrílico» es titanio + acrílico y «barra metálica con semiprecisión» es titanio + cromo + acrílico. «Por default» se anota tal cual: no se interpreta como un valor por omisión en la captura. | Por construir |
| BAR-03 · PF1 y PF2/PF3 | 2026-11-23 | **A** Son lo mismo y lo indica el dentista en la orden | «el odontologo debe decidir por que depende de eso su flujo clinico y las cirugias menores que debe realizar» | P1 es PF1 y P2-P3 es PF2/PF3. El dentista lo elige al capturar la orden. | Por construir |
| BAR-04 · Provisional de PMMA o de nylon | 2026-11-23 | **A** Va dentro de la barra: es una opción que cambia el precio | «es parte del proceso pero un provicional (pmma) es para lagar duracion en boca y el provicional impreso es de corta duracion, no es nylon es resina impresa» | Manda lo escrito: el provisional es parte de la barra y cambia el precio; el de PMMA es de larga duración en boca y el impreso, de corta, y «no es nylon es resina impresa». Donde la lista de precios dice «Nylon» es resina impresa. Cuándo se entrega no lo dijeron; queda en BAR-17. | Por construir; duda en BAR-17 |
| BAR-06 · Pasos repetidos en la removible | 2026-11-23 | **A** Sí: primero la barra de titanio, después la estructura de cromo | «primero se realiza la barra primaria y pasa a la segunda fase a escanearse y realizarce la barra secundaria» | La primera vuelta del terminado es la barra primaria y la segunda, la barra secundaria. El comentario no nombra los materiales: que la primaria sea de titanio y la secundaria de cromo lo dice la letra A. Cada vuelta nombra su pieza en la ruta. | Por construir |
| BAR-07 · Segunda prueba en PF2/PF3 | 2026-11-23 | **B** No siempre; les explicamos los casos | «el materia qureda decidido por el timpo de barra y el acabado final, si el acabado final incluye acrilico siempre sera prueba de dientes, si el acabado final incluye zi siempre sera prueba de resina» | Manda lo escrito sobre la letra B: el acabado final decide la prueba. Con acrílico, siempre prueba de dientes; con zirconia, siempre prueba de resina. No dijeron qué pasa si el acabado lleva acrílico y zirconia a la vez; no es duda nueva salvo que Barras lo necesite al construir (David, 2026-11-26). | Por construir |
| BAR-08 · Fresado de titanio | 2026-11-23 | **A** Se fresa en el laboratorio | «el titanio ya lo fresamos nostros» | El paso de «Fresado» de titanio se hace en el laboratorio. No hay maquila externa. | Por construir |
| BAR-09 · Barra o sobre implante | 2026-11-23 | **A** Es barra solo cuando es All on X, arcada completa | «cuando no hay mas piezas naturales en boca, que determinen la relación oclusal es una barra, sin embrago puede ser un puente si tiene 4 implantes» | Es barra cuando ya no quedan piezas naturales que determinen la relación oclusal. Con 4 implantes puede ser puente. Quién decide entre puente y barra queda en BAR-15. | Por construir; duda en BAR-15 |
| BAR-10 · Plazo de una barra | 2026-11-23 | **B** 10 días hábiles o menos: el número va en el comentario | «dos dias la primera prueba, dos dias la segunda prueba, tres dias la finalizacion» | 2 días hábiles a la primera prueba, 2 a la segunda y 3 a la finalización (7), sin contar los días en prueba (David, 2026-11-26). Si vale para todos los tipos de barra queda en BAR-16. | Por construir; BAR-16 espera respuesta |
| BAR-11 · Datos obligatorios de una barra | 2026-11-23 | **B** Solo algunos o hay otros: escríbalos en el comentario | «nombre del paciente, tipo de barra a elaborar, conexion y marca de implates, medidas de multiunit mini pilar ancho y alto del mismo» | Para aceptar una barra deben venir: nombre del paciente, tipo de barra, conexión y marca de los implantes, y medidas del multiunit o mini pilar (ancho y alto). La validación por producto se construye con PRO-20, que sigue abierta. | Por construir; depende de PRO-20 |
| BAR-12 · Cerámica en la zirconia | 2026-11-23 | **A** Maquillaje y glaseado, y ahí se hace la encía | — | En el terminado de zirconia, Cerámica hace maquillaje y glaseado, y también la encía de PF2/PF3. | Por construir |

### Inventario (2026-11-19)

| Punto | Fecha | Letra elegida | Comentario del laboratorio | Qué implica | Estado |
|---|---|---|---|---|---|
| INV-11 · Cómo calcular lo que vale el material | 2026-11-19 | **B** Precio de cada compra | «Hacemos el cálculo semestral, aproximadamente, siempre se procura adquirir el material con el mismo proveedor, por lo tanto el precio no cambia, hasta el inicio del siguiente año» | Se configura con la letra B, precio de cada compra (David, 2026-11-26): lo escrito no la contradice; con el mismo proveedor y el precio sin cambio hasta el inicio del siguiente año, en la práctica las dos formas dan lo mismo. «Hacemos el cálculo semestral, aproximadamente» no se interpreta: no se sabe qué calculan cada semestre. Si el costeo lo necesita al construir, se abre la duda en ese momento. | Por construir |
| INV-12 · Cuándo avisar | 2026-11-19 | Sin letra; contestó por incisos | (a) «Elaterial no caduca, tiene fecha de caducidad por indicaciones de corepros, pero no caduca.» (b) «No tenemos problema con ello, ya que elaterial no caduca» (c) «Depende de la cantidad de trabajo, pero el minimo lo podemos estipular cuando queda un 33% del material, 1/3 parte del total» (d) «Después de 1 día habil» | (a) No quieren aviso de caducidad: «el material no caduca» (David, 2026-11-26). (b) No dan los días de consumo; la respuesta habla de caducidad: queda en INV-51. (c) Llaman «mínimo» al 33 % (David, 2026-11-26); a qué total se aplica queda en INV-52. (d) Orden aprobada sin avance: aviso después de 1 día hábil. Manda el levantamiento: cuenta días hábiles (D-1, §3). | (a) sin cambio; (d) por construir en su propio PR (D-1); (b) y (c) esperan respuesta |
| INV-19 · Por qué se pierde material | 2026-11-19 | **B** Agregar motivos propios (en el comentario) | «Manipulación, rechazo en control de calidad, fallas de equipo» | Eligieron agregar motivos, pero los tres que escribieron ya están en la lista: no hay motivos nuevos y la lista de 7 se queda (David, 2026-11-26). Son datos del catálogo «Motivos de merma» de Configuración, no código. | Sin cambio |
| INV-28 · Conteos | 2026-11-19 | **B** Toda diferencia se revisa y quien cuenta ve la cantidad | (a) «No debe haber diferencia, todo se mide en frascos y unidades» (b) «No tenemos un control del inventario, el sistema no tiene máximos ni mínimos» | (a) Tolerancia 0 %, que es lo que el ERP hace hoy. (b) Vale la letra B, quien cuenta ve la cantidad, porque lo escrito no la contradice (David, 2026-11-26). Lo de «el sistema no tiene máximos ni mínimos» queda en INV-54 y como posible choque D-3 (§3). | Coincide con el código; INV-54 espera respuesta |
| REC-01 · Color de las coronas de zirconio | 2026-11-19 | Sin letra | «Ambas opciones son correctas, los discos ya vienen precoloreados y degradados en color, pero también se utilizan discos en color blanco, dependiendo del caso a realizar» | Usan discos de color y discos blancos, según el caso. No dijeron si los blancos se pintan con líquido colorante; queda en REC-18. | Duda en REC-18 |
| REC-03 · Metal en metal-porcelana | 2026-11-19 | **B** Dos metales (cuál en cada trabajo, en el comentario) | «Se ocupan diferentes metales, cromo-cobalto, para todo lo que es metal cerámico y metal porcelana, pero también se ocupa npg, npg+2, pero estos dos últimos son solo para coronas o incrustaciones metálicas dependiendo de la indicación del dr» | Manda lo escrito sobre la letra B: cromo-cobalto en metal-cerámica y metal-porcelana; NPG y NPG+2 solo en coronas o incrustaciones metálicas, y el doctor indica cuál («dependiendo de la indicación del dr»). | Por construir |
| REC-07 · Materiales de los removibles | 2026-11-19 | Sin opciones; contestó por incisos | «No hacemos nada de ortodoncia». (a) «No hacemos ortodoncia» (b) «Es acrílico inyectado» (c) «No duplicamos los esquelitcos, escaneamos el modelo, posteriormente se diseña y se imprime directo a metal» | (b) Los rebases son de acrílico inyectado. (c) El esquelético no se duplica: se escanea, se diseña y se imprime directo a metal. (a) La respuesta habla de ortodoncia; la pregunta era por los retenedores de los removibles, que queda en REC-20. Que no hagan ortodoncia ya consta (migración 218). | (b)(c) por construir; (a) duda en REC-20 |
| REC-13 · Componentes de implantes | 2026-11-19 | **C** De las dos formas (cuáles, en el comentario) | «El dr normalmente manda todo al laboratorio, pero en ocasiones nos piden adquirirlo nosotros». (a) «Normalmente los manda la clínica, pero hay ovaciones en la que nos solicitan adquirirlo nosotros» (b) «Si» | (a) Los componentes normalmente los manda la clínica; a veces los compra el laboratorio. (b) La orden anota cuántos implantes lleva el trabajo; según la fila de la pregunta, hoy la orden no lo pide. | Por construir |
| SUP-10 · Pasos sin área | 2026-11-19 | **B** En un área propia (cuál, en el comentario) | «Las áreas que tenemos en el laboratorio son un poco diferentes, serían las siguientes: Escaneo, Diseño, Anidado/Fresado/impresion, Ajuste, Montaje/terminado, Prostodoncia/removibles, Control de calidad, Logistica» | Las 8 áreas que escribieron sustituyen a las 10 cargadas en el portal desde sus flujos (David, 2026-11-26). No dicen en qué área va cada uno de los seis pasos que se preguntaban: queda en SUP-23. Las áreas son datos de configuración, no código. | Por construir; SUP-23 espera respuesta |

### Logística (2026-11-19)

| Punto | Fecha | Letra elegida | Comentario del laboratorio | Qué implica | Estado |
|---|---|---|---|---|---|
| LOG-07 (id de cuestionario) · Aviso de paquete sin salir | 2026-11-19 | **A** Avisar después de un número de horas (anótelo en el comentario) | «Normalmente, los trabajos no se quedan en resguardo una vez terminados más de 48 horas en el laboratorio. Sin contar sábados y domingos» | La pregunta era por un paquete sellado que no sale; la respuesta habla de trabajos terminados en resguardo. Con la letra A, el número de horas es 48, sin contar sábados ni domingos. Hoy no hay ese aviso, y el sistema no cuenta días hábiles (el mismo hueco de D-1). | Por construir |

## 2. Dudas nuevas (filas en `PREGUNTAS-LABORATORIO.md`)

| id | Sale de | Duda |
|---|---|---|
| BAR-13 | BAR-01 | Qué es la «prueba de CI» de la barra removible y en qué momento va. |
| BAR-15 | BAR-09 | Con 4 implantes, ¿quién decide si es puente o barra: el dentista en la orden o el laboratorio? |
| BAR-16 | BAR-10 | ¿Los 2 + 2 + 3 días hábiles valen para todos los tipos de barra, incluida PF1 y la removible? |
| BAR-17 | BAR-04 | ¿Cuándo se entrega el provisional: antes de la barra o junto con ella? |
| INV-51 | INV-12 (b) | ¿Cuántos días hacia atrás cuentan para saber cuánto gastan al día? |
| INV-52 | INV-12 (c) | Llaman «mínimo» al 33 %: ¿a qué total se aplica ese tercio? |
| REC-18 | REC-01 | Los discos blancos, ¿se pintan con líquido colorante antes del horno? |
| REC-20 | REC-07 (a) | Los retenedores (ganchos) de los removibles, ¿los doblan ustedes con alambre o los compran hechos? |
| INV-54 | INV-28 (b) | ¿Qué quisieron decir con «el sistema no tiene máximos ni mínimos»: el sistema de hoy, o que no quieren mínimos en el ERP? |
| SUP-23 | SUP-10 | ¿En cuál de las 8 áreas va cada paso: inyección, estratificado, duplicado, retenedores, cementado y modelos? |

## 3. Choques con el código (decide David)

No se anotan en `DECISIONES-DISCREPANCIAS-SPEC.md` hasta que David elija la salida. Las tres salidas van en el PR. D-1 ya la decidió David el 2026-11-26 y está anotada ahí; D-2 y D-3 esperan respuesta del laboratorio.

| # | Respuesta | Qué hace hoy el código | Decisiones buscadas |
|---|---|---|---|
| D-1 | INV-12 (d): aviso de orden aprobada sin avance «Después de 1 día habil». | `inventario.reservas.dias_sin_avance` es un entero de 1 a 365 (`production-board-v2/apps/api/src/ajustes/inventarios.js:58`). Los días se cuentan como naturales (`production-board-v2/apps/api/src/dominio/reservas.js:130`), sin calendario hábil. | Decidido (David, 2026-11-26): manda el levantamiento, el aviso cuenta días hábiles con el calendario hábil de Captura; LOG-07 usa el mismo. Fila en `DECISIONES-DISCREPANCIAS-SPEC.md`; se construye en su propio PR cuando David lo diga (ERP-PENDIENTES). |
| D-2 (posible) | INV-12 (c): «el minimo lo podemos estipular cuando queda un 33% del material, 1/3 parte del total». | El mínimo se calcula con D22: consumo diario × tiempo de entrega + días de seguridad. `inventario.reorden.critico_pct_minimo` es el porcentaje del mínimo desde el que es urgente (`production-board-v2/apps/api/src/ajustes/inventarios.js:27-28`). | D22 (10-30 §3). Llaman «mínimo» al 33 % (David, 2026-11-26); espera INV-52 (a qué total se aplica). Mientras tanto no se cambia nada. |
| D-3 (posible) | INV-28 (b): «No tenemos un control del inventario, el sistema no tiene máximos ni mínimos». | D22 calcula el mínimo de cada artículo (consumo diario × tiempo de entrega + días de seguridad) y Almacén lo acepta o ajusta; INV-08 consta como hecho. | D22 (10-30 §3); INV-08. Solo choca si INV-54 confirma que no quieren mínimos; mientras tanto no se cambia nada. |
