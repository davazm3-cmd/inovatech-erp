# Respuestas del laboratorio · Entregas de arranque · 2026-11-23 a 2026-11-26

El laboratorio contestó entre el 2026-11-23 y el 2026-11-26 el artefacto «Entregas del laboratorio»
(https://claude.ai/artifact/RAJdLA2uRqwVMrUL8n5MYT). David lo pasó el 2026-11-27 para anotarlo en el repositorio.
Responde el rol laboratorio. Canal de todas las filas: artefacto «Entregas del laboratorio». La fecha de cada respuesta
va en su fila.

## Regla de aplicación

- Rige la misma regla que en `DECISIONES-RESPUESTAS-LABORATORIO-20261109.md`: estas respuestas prevalecen sobre la SPEC,
  el código, las semillas y las pruebas que las contradigan. Donde contradicen una respuesta anterior del laboratorio,
  manda esta, que es la más reciente.
- Manda lo que el laboratorio escribió (David, 2026-11-26). Solo se pide algo más cuando lo escrito no contesta lo que
  se pidió o le falta un dato; eso va en §2 y en las entregas pendientes de `PREGUNTAS-LABORATORIO.md`.
- Las respuestas van tal como las escribió el laboratorio, con sus errores de dedo, entre comillas.
- **Privacidad (David, 2026-11-27):** no se copian nombres de personas, correos, teléfonos, números de cuenta ni RFC. Se
  citan como «(dato personal, queda en el artefacto)». Las personas del laboratorio se nombran por su puesto. Los archivos
  que adjuntaron (lista de precios en PDF, Excel de ASPEL con datos fiscales de clientes, fotos e imágenes) **no se
  versionan**: aquí solo se anota que existen y en qué punto.
- Nada de este documento está construido. Los choques de §3 esperan la salida que elija David; mientras tanto no se
  cambian la SPEC ni el código.

## 1. Respuestas

### Arranque

| Punto | Fecha | Respuesta del laboratorio | Qué implica | Estado |
|---|---|---|---|---|
| ARR-01 · Saldos 2026 | 2026-11-23 | «se iniciará en blanco el sistema, no vamos a migra information» | No se cargan saldos ni adeudos de clientes al arrancar. | Choque C-1 (§3) |
| ARR-02 · Saldos a favor y anticipos | 2026-11-23 | «se iniciará en blanco el sistema, no vamos a migra information» | No se cargan saldos a favor ni anticipos al arrancar. | Choque C-1 (§3) |
| ARR-04 · Lista de precios | 2026-11-23 | Adjuntaron el archivo «lista de precios por producto.pdf» (no se versiona). «al pdf que anexamos, aún falta añadir los costos con iva del apartado de maquila de cromo cobalto y de diseño digitales» | La lista de precios llegó en PDF. Faltan los precios con IVA de la maquila de cromo-cobalto y de los diseños digitales. | Archivo recibido; falta un dato (§2); choque C-8 (§3) |
| ARR-05 · Existencias | 2026-11-24 | «realmente el almacén cambia a diario, prefiero contabilizar el día del arranque del sistema, para no empezar con cantidades erróneas. ya que tendremos la base completa con lo que les hare llegar en el apartado de lista de "artículos del almacén" en este apartado te comparto los costos de cada producto a la última fecha de compra, serían los siguientes:» | Las existencias se cuentan el mismo día del arranque, no antes. La lista de artículos llega en INV-03. El texto anuncia los costos de cada producto a la última compra, pero termina ahí: los costos no llegaron. | Sin choque; falta un dato (§2) |
| ARR-06 · Dentistas | 2026-11-23 | «la migración se hara Dia a Dia, ingresando doctores por ruta y sera paulatina» | Los dentistas no se cargan de golpe antes del arranque: se dan de alta día a día, por ruta. | Choque C-2 (§3) |
| ARR-08 · Datos fiscales | sin fecha | Sin texto. Adjuntaron un Excel de ASPEL con los datos fiscales de los clientes (no se versiona: tiene datos fiscales de terceros). | Los datos fiscales están en ese Excel. | Archivo recibido |
| ARR-09 · Datos del aviso de privacidad | — | Sin respuesta ni archivo. | Siguen faltando razón social, domicilio y contacto. | Pendiente (§2) |
| ARR-10 · Tarifas de destajo | 2026-11-24 | Tarifa por pieza, texto completo abajo (tabla «Tarifas de destajo»). | Se cargan como tarifas de destajo por pieza. Faltan el salario de garantía, la fecha desde la que rigen y cada cuánto se paga. | Choque C-4 (§3); falta un dato (§2) |

**Tarifas de destajo (ARR-10, 2026-11-24), texto completo:**

> «ajuste y maquillado de zirconio y disilicato 35 pesos / estratificado de cerámica 65 pesos / limpieza de modelos
> impresos 45 pesos unilaterales, 90 pesos los bilaterales / diseño digital por unidad 30 pesos / removible digital
> bilateral 120 pesos / removible digital unilateral 65 pesos / modelo digital unilateral y bilateral 35 pesos / opacado y
> montaje de cerámica por unidad 75 pesos / ajuste e metal porcelana por unidad 30 pesos / revestido, ajuste y pulido de
> metal cerámico, npg por unidad 44 / tallado de aditamento por unidad 85 pesos / ajuste y pulido removible bilateral 125
> pesos / ajuste y pulido de removible unilateral 66 pesos / cementado de aditamentos por unida 60 pesos / en caso de
> colarse el removible, ajustarse y pulirse 200 pesos bilateral y 100 unilateral / ajuste y pulido de provisionales o
> resina por unidad 30 pesos / montaje de ceromero por unidad 65 pesos / placa total terminada de principio a fin, por
> placa 330 pesos / removible combinado con felxible bilateral 250 pesos / removible combinado con flexible unilateral 125
> pesos / felxible bilateral 250 pesos / flexible unilateral 125 pesos / rodillos por unidad 30 pesos / guardas acrilicas
> por unidad 200 pesos / guarda de acetato por unidad 100 pesos / reparacion de placa por unidad 30 pesos / porta
> impresiones por unida 100 pesos / ganchos wipla por unidad 30 pesos»

### Pago a técnicos

| Punto | Fecha | Respuesta del laboratorio | Qué implica | Estado |
|---|---|---|---|---|
| PAG-01 · Esquema de pago | 2026-11-24 | «todos tienen un sueldo base y se rige por horario y días laborados, contamos con dos horarios, de 8:00 am a 6:30 pm y de 9:00 am a 7:30 pm / solo los que están en el area de producción tienen acceso al destajo, pero se rigen con el mismo horario de trabajo. / los que se encuentran en areas de apoyo o atención no tienen acceso al destajo, solo al sueldo base / no contamos con bonos de producción / no tenemos responsables por area» | Todos ganan un sueldo base por horario y días trabajados. Producción cobra además destajo; apoyo y atención, solo sueldo base. Dos horarios de 10.5 h. Sin bonos de producción ni responsables por área. | Choque C-3 (§3) |

### Compras

| Punto | Fecha | Respuesta del laboratorio | Qué implica | Estado |
|---|---|---|---|---|
| COM-01 · Proveedores | 2026-11-24 | Diez proveedores, cada uno con su tiempo de entrega y su forma de pago. Todos tardan más de un día en entregar. Ivoclar Vivadent, Leaf Dental, Centro Logístico Vital, Manufacturera Dental Continental, Rojas Dental y Zoom Dental dan 30 días de crédito. Caballero 3D y Cad4dent se pagan antes de enviar. Smart Dent y el proveedor Luis Vega son pago contra entrega. | Tres condiciones de pago a proveedor: crédito a 30 días, pago antes del envío y pago contra entrega. Entrega en más de un día para todos. | Sin choque; falta construir (§3, nota) |
| COM-02 · Material de depósito | 2026-11-24 | «metal cromo cobalto en lingote, lingote de npg y npg+2, tablillas de dientes, cepillos robinson, acetatos blandos o rígidos. se compran en cualquier deposito, no hay uno en especifico» | Esos artículos no tienen proveedor fijo. | Sin choque |
| COM-03 · Quién compra | 2026-11-24 | Las compras directas a proveedores las hace el director 1. Las compras en depósito y las compras no dentales (recibos para mensajeros, agendas, papelería, material de aseo) las hace la asistente de dirección (nombres: dato personal, quedan en el artefacto). | Dos personas compran, cada una un tipo de compra. | Sin choque; falta construir (§3, nota) |

### Cobros

| Punto | Fecha | Respuesta del laboratorio | Qué implica | Estado |
|---|---|---|---|---|
| COB-01 · Retrabajos | 2026-11-24 | «el porcentaje de retrabajos del laboratorio fluctúa entre el 3 y el 5 porciento del trabajo realizado, con relación a las órdenes de nuevo ingreso» | Dato de referencia para el piloto: 3 a 5 % de retrabajos sobre las órdenes nuevas. | Sin choque |
| COB-02 · Pago semanal | 2026-11-24 | Se pidieron los nombres de los dos doctores que pagan cada semana. Mandaron una lista de 8 doctores o clínicas «que cuentan con crédito de 15 a 30 días» (nombres: dato personal, quedan en el artefacto). | No contesta lo que se pidió: siguen faltando los dos doctores de pago semanal. Además describe un crédito de 15 a 30 días que no está en los grupos de pago de C11. | Choque C-6 (§3); falta un dato (§2) |
| COB-03 · Listas de precios y clientes | 2026-11-24 | «compartiré los pdf de las listas de precios, nuestros costos son generales, para odontólogo o para parta maquila de laboratorios, lo único que queremos hacer, es en el sistema poder hacer la segmentación de clientes, ya sean odontólogos o laboratorios, ya que hay odontólogos que cuentan con sus fresadoras y solo ocupan el diseño» Adjuntaron 4 imágenes de listas de precios (no se versionan). | Un solo precio para todos. Quieren distinguir a los clientes entre odontólogos y laboratorios de maquila; hay odontólogos con fresadora que solo piden el diseño. | Choque C-5 (§3) |

### Accesos

| Punto | Fecha | Respuesta del laboratorio | Qué implica | Estado |
|---|---|---|---|---|
| ACC-01 · Accesos de hoy | 2026-11-24 | «los compañeros de trabajo de las areas de producción no tienen acceso actualmente al sistema, solo la persona encargada de la coordinación interna tiene acceso a la entrega de ordenes por lugar (colaborador), la persona encargada de logística tiene acceso a las ubicaciones de cada trabajo en su panel de recolección, y a las entregas del trabajo al dr. o enviado con mensajero, los colaboradores de recepción tienen acceso a ingreso, cancelación y modificación de órdenes, la encargada administrativa jr, tiene acceso a ingresos y gastos generales, estado de cuenta de dr. pago de nómina, pago a empresas y gastos extraordinarios en depósito. puestos gerenciales tienen acceso a todo el sistema» | Describe los accesos del sistema que usan hoy, por puesto. | Choque C-7 (§3) |
| ACC-02 · Archivos en la nube | 2026-11-24 | «realmente no subimos nada a la nube, lo manejamos por medio de whats app, únicamente le envió las cuentas y cantidades que hay que depositar para pagos y ella me envía el baucher de pago, para yo hacerlo llegar al proveedor» | No usan almacenamiento en la nube; los comprobantes de pago a proveedores van por WhatsApp. | Sin choque |
| ACC-04 · Enlaces de red | 2026-11-24 | Dos enlaces de internet, Telmex e Izzi, de 800 megas cada uno (titular, correo y números de cuenta: dato personal, quedan en el artefacto). | Dos enlaces de 800 Mb. No dijeron cuántos equipos se conectan. | Falta un dato (§2) |

### Tiempos, capacidad, consumo y diseño

| Punto | Fecha | Respuesta del laboratorio | Qué implica | Estado |
|---|---|---|---|---|
| TIE-01 · Tiempos por paso | 2026-11-24 | Tiempos de horno, fresado, impresión y procesos. Texto en el artefacto; falta copiarlo aquí: David lo pasa cuando haga falta, antes de configurar. | Recibidos el 2026-11-24, pendientes de pasar a la configuración. | Pendiente de pasar |
| PRO-09 · Capacidad por área | 2026-11-24 | Capacidad y personas por área. Texto en el artefacto; falta copiarlo aquí: David lo pasa cuando haga falta, antes de configurar. | Recibidos el 2026-11-24, pendientes de pasar a la configuración. | Pendiente de pasar |
| SUP-03 · Consumo por trabajo | 2026-11-26 | Consumo de materiales por trabajo. Texto en el artefacto; falta copiarlo aquí: David lo pasa cuando haga falta, antes de configurar. | Recibidos el 2026-11-26, pendientes de pasar a la configuración. | Pendiente de pasar |
| DES-20 · Hoja de cobro de Diseño | 2026-11-24 | Describen su hoja de diseño (folio, doctor, tipo de trabajo, material, color, unidades y total) y que la revisan folio por folio al pagar. Adjuntaron una foto (no se versiona). | Columnas de la hoja de cobro de Diseño y cómo la revisan. | Sin choque |

### Inventario

| Punto | Fecha | Respuesta del laboratorio | Qué implica | Estado |
|---|---|---|---|---|
| INV-03 · Lista de artículos | — | Sin respuesta ni archivo. | Sigue pendiente. ARR-05 dice que la lista llegará en este punto. | Pendiente (§2) |

## 2. Lo que falta pedir (entregas pendientes y una duda nueva en `PREGUNTAS-LABORATORIO.md`)

| id | Sale de | Qué falta |
|---|---|---|
| ARR-09 | ARR-09 | Razón social, domicilio y un contacto para el aviso de privacidad (sin respuesta). |
| INV-03 | INV-03 | La lista de artículos completa (sin respuesta). |
| ARR-05b | ARR-05 | Los costos de cada artículo a la última compra: el texto los anuncia, pero no llegaron. |
| ARR-04b | ARR-04 | Los precios con IVA de la maquila de cromo-cobalto y de los diseños digitales, que faltan en el PDF. |
| COB-02b | COB-02 | Los nombres de los dos doctores que pagan cada semana: la lista que mandaron es la de clientes con crédito de 15 a 30 días. |
| ACC-04b | ACC-04 | Cuántos equipos se conectan a la red. |
| ARR-10b | ARR-10 | El salario de garantía (si todavía aplica, porque PAG-01 dice que todos tienen sueldo base), desde qué fecha valen las tarifas y cada cuánto se paga (semanal, quincenal o mensual). |
| COB-06 (duda) | COB-02 | **Duda nueva** (fila en «Abiertas para el laboratorio»): los 8 doctores o clínicas con crédito de 15 a 30 días, ¿son aparte de los 2 que pagan cada semana o incluyen a esos 2? |

## 3. Choques con la SPEC, el código o decisiones anotadas (decide David)

No se anotan en `DECISIONES-DISCREPANCIAS-SPEC.md` hasta que David elija la salida. Salidas posibles (`REVIEW.md`):
**S** prevalece la SPEC (o la decisión anotada); **C** prevalece el código y se actualiza la SPEC; **L** manda el
levantamiento: la respuesta de esta tabla, o pendiente con su fila en `PREGUNTAS-LABORATORIO.md`.

«11-09» es `DECISIONES-RESPUESTAS-LABORATORIO-20261109.md`.

| # | Respuesta | Con qué choca | Salidas |
|---|---|---|---|
| C-1 | ARR-01 y ARR-02: «se iniciará en blanco el sistema» | 11-09 §1 (ARR-01) y §6: «el director 1 manda los adeudos de 2026» y la carga de saldos iniciales «se diseña con el archivo real». 11-09 §4 lo deja entre los que esperan archivo. §9.1: no hay cargador, la vía sería la nota de cargo. `PREGUNTAS-LABORATORIO.md` lo pide como entrega. El código no tiene cargador de saldos, así que hoy arranca en blanco. | **S:** se mantiene 11-09 y se pide el archivo de adeudos. **C:** el código ya arranca sin saldos; se retira la carga de saldos de 11-09 y de las entregas. **L:** manda «en blanco»: lo mismo que C, y además se quitan la entrega de saldos y el «espera el archivo» de ARR-01 y ARR-02. |
| C-2 | ARR-06: «la migración se hara Dia a Dia, ingresando doctores por ruta» | 11-09 §1 (ARR-06) y §2: los dentistas vienen en un Excel de hasta 2000 filas con formato fijado. La importación ya está construida (PR #143). | **S:** se pide el Excel y se usa la importación. **C:** se quedan la importación y el alta uno por uno, sin pedir el Excel. **L:** manda «día a día»: el arranque usa el alta uno por uno, por ruta; la importación queda disponible pero no se pide el Excel. |
| C-3 | PAG-01: sueldo base para todos, destajo solo en producción, sin bonos de producción, sin responsables por área | C7 (11-09 §3) y `ERP-ARQUITECTURA.md`: «nómina solo destajo». 11-09 §7 y §9.5: tres esquemas, uno de ellos «destajo con bono por productividad», planeado primero. PRO-03 (`DECISIONES-RESPUESTAS-LABORATORIO-20261030.md`): un responsable por área. D-DES-02 en `PREGUNTAS-LABORATORIO.md`: 30 % al ayudante y el resto al responsable. Código y semillas: bono de calidad del 8 % «aplica_a: responsable» (`semillas/050_destajo.js`), condiciones de bono en `dominio/destajo.js`, roles `responsable` y `colaborador` en el reparto. | **S:** se mantienen bonos, responsable y reparto como están anotados. **C:** el código sigue con bonos y roles de reparto, y se actualiza la SPEC con el sueldo base. **L:** manda PAG-01: sueldo base para todos más destajo para producción, sin bonos de producción ni responsable por área. El reparto responsable/ayudante y los bonos de ejemplo se retiran o quedan apagados sin valor de fábrica. **Al decidir, ver también:** FIN-06 no pide el costo por minuto «porque la nómina es solo destajo», premisa que cae con el sueldo base; los horarios de PAG-01 (8:00 a 18:30 y 9:00 a 19:30) son de 10.5 h, y N9 (11-09 §12) dice 9.5 h con 8.5 efectivas; con sueldo base para todos, el salario de garantía de ARR-10b quizá ya no aplica. |
| C-4 | ARR-10: tarifa en pesos por pieza y tipo de trabajo, con variantes unilateral y bilateral | 11-09 §9.5: hoy la tarifa se busca por estación, línea y nodo de la ruta; la lista llega por tipo de trabajo, sin estación. 11-09 §7 habla de un salario de garantía que no llegó. | **S:** se mapea cada tarifa a estación, línea y nodo, como pide el modelo anotado. **C:** se conserva la búsqueda por estación, línea y nodo, y alguien hace el mapeo a mano. **L:** manda la lista por pieza: la tarifa se busca por tipo de trabajo (y lado) y se ajusta el modelo. El salario de garantía, la vigencia y la periodicidad se piden (§2). |
| C-5 | COB-03: «nuestros costos son generales, para odontólogo o para parta maquila de laboratorios»; distinguir a los clientes odontólogos de los laboratorios; hay odontólogos con fresadora que solo piden el diseño | C6, decidido por David en 11-09 §12: los técnicos tienen una lista de precios propia de cliente (`customer_profiles.price_list_id`), sin segmentos; en 11-09 §3 esa lista se anotó como «exclusiva para técnicos, más barata». COB-03 dice ahora que los costos son generales. C1: una sola lista. El código solo conoce `customers.kind` = `independent_dentist` o `clinic` (migración 002): no hay tipo «laboratorio» ni «solo diseño». | **S:** se mantiene C6: los técnicos o laboratorios llevan su lista propia de cliente. **C:** se queda la clasificación del código (dentista independiente o clínica) y no se agrega tipo. **L:** manda COB-03: un solo precio para todos, sin lista propia de técnicos (C6 se retira), y se agrega el tipo de cliente «laboratorio». Si «solo diseño» cambia algo más que el tipo, se pregunta. |
| C-6 | COB-02: lista de 8 clientes «que cuentan con crédito de 15 a 30 días» | C11 (David, 2026-11-19; texto aprobado el 2026-11-22): el grupo «Pago semanal» son los dos doctores de COB-02 (COB-05 en `PREGUNTAS-LABORATORIO.md`). Ningún texto anotado habla de crédito de 15 a 30 días. El código sí tiene días de crédito por cliente (`customer_profiles.credit_days`, de 0 a 365). | **S:** C11 sigue igual y se vuelven a pedir los dos doctores de pago semanal. **C:** los 8 se cargan como días de crédito por cliente, que el código ya admite, y C11 no cambia. **L:** se pregunta al laboratorio si esos 8 son los de pago semanal o un crédito aparte; mientras tanto C11 no cambia (duda COB-06 y entrega COB-02b en §2). |
| C-7 | ACC-01: hoy producción no entra al sistema; accesos por puesto (coordinación interna, logística, recepción, administrativa jr, gerencia) | El rol `tecnico` de las semillas (`semillas/010_base_erp.js`) y la SPEC de captura (`SPEC-CAPTURA-ORDEN.md`: el técnico escribe notas con `produccion.operar`) suponen que el técnico entra. 11-09 §8: los permisos se ajustan cuando llegue la política. N5 y ACC-05 (11-09 §12): roles Dirección (director 2), asistente de dirección (Finanzas y Atención a clientes), jefa de producción (Coordinación de producción) y mensajero (Logística); no hay rol «administrativa jr» ni «gerencia». «Puestos gerenciales tienen acceso a todo» puede chocar con 11-09 §5 (sin suplentes; aprueban solo los dos directores) y §7 (la nómina la aprueba un director). | **S:** manda la SPEC: el técnico entra con su rol. **C:** se quedan los roles del código. **L:** se toma ACC-01 como la descripción de hoy y se arman los roles por puesto que describe. Si el técnico entrará al ERP o no se confirma con el laboratorio, porque ACC-01 dice «actualmente». |
| C-8 | ARR-04 y COB-03: la lista de precios en PDF y los precios que faltan se piden «con iva» | C3 (11-09 §3): la lista de precios es sin IVA para pago en efectivo; con transferencia se suma el IVA. El código no calcula impuestos y fija `mostrar_iva_incluido: false` (`ajustes/base.js`). | **S:** se mantiene C3: se cargan los precios sin IVA (se quita el IVA a los del PDF). **C:** el código se queda sin impuestos y se carga lo que traiga el PDF. **L:** se pregunta si los precios del PDF ya traen IVA y cuál se cobra en efectivo; mientras tanto no se carga la lista. |

**Sin choque, pero falta construir:**
- COM-01: las condiciones de pago a proveedor (30 días, antes del envío, contra entrega) no existen en el modelo de
  proveedores. `inventory_suppliers` solo tiene el tiempo de entrega; solo la factura por pagar lleva días de crédito.
- COM-03: va en la línea de 11-09 §5 (el director 1 compra lo ordinario; la asistente de dirección, lo pequeño o
  extraordinario). Cambia el criterio: ya no es el monto sino el tipo de compra. Manda esta respuesta, por ser la más
  reciente. Ningún permiso distingue la compra directa de la compra en depósito.
- ARR-05: contar el día del arranque no choca con N3, que pide lote, caducidad y costo en la carga inicial. La carga
  hoy recibe CSV, no Excel.
