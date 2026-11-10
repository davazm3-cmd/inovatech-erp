# Respuestas del laboratorio y de David · 2026-11-09

Respuestas guardadas en los artefactos de preguntas (Arranque, Captura y Plataforma) y las correcciones de David del
mismo día. Este documento las pasa al repositorio para que manden sobre el código.

Las personas del laboratorio se nombran por su puesto («director 1», «director 2», «asistente de dirección», «jefa de
producción»); sus nombres están en `_privado/`, que no se versiona.

## Regla de aplicación (David, 2026-11-09)

- **Estas respuestas prevalecen.** Lo que las contradiga en la SPEC, el código, las semillas, las pruebas, las pantallas,
  los textos de ayuda o los documentos **se modifica para ajustarse a ellas**. No se reinterpreta la respuesta para
  conservar lo ya construido.
- La única excepción son los puntos marcados **«Decide David»** (§3): chocan con otra decisión vigente o tocan una regla
  fiscal. Se resuelven con David antes de programarlos y su respuesta se anota aquí.
- Cada cambio que se haga por este documento cita el punto (por ejemplo «ARR-06, 2026-11-09») en su commit o PR.
- Las fuentes son la colección `respuestas` de cada artefacto: Arranque https://claude.ai/artifact/WnRErszHL72WqMYNFG61Qk,
  Captura https://claude.ai/artifact/9vLYYeS7f8bCiTCLubyDvj y Plataforma https://claude.ai/artifact/M62gPgGekT8Fsj3v9kvXcA.
  Producción, Inventario, Logística y Finanzas no tenían respuestas al 2026-11-09.

## 1. Respuestas

| Punto | Responde | Respuesta | Qué implica | Estado |
|---|---|---|---|---|
| PLA-02 · Descuento del dentista | David | Conservarlo apagado y que se pueda habilitar solo para los doctores que el laboratorio decida. | **Sustituida por C5** (David, 2026-11-09): el 10% por pago anticipado reemplaza el descuento del dentista. Lo que hizo el PR #135 (sección y diálogo del descuento en la ficha del doctor) se retira o se convierte en la promoción del 10%. | Por modificar (C5). |
| ARR-01 · Saldos de clientes | Laboratorio (escribió David) | El director 1 manda los adeudos de 2026; David los pasa cuando lleguen. | La carga de saldos iniciales se diseña con el archivo real; no se inventa el formato. | Espera el archivo. |
| ARR-02 · Saldos a favor, anticipos y política comercial | Laboratorio | Clientes nuevos: pago contra entrega. Promociones solo para odontólogos y solo si no tienen adeudo. Única promoción: 10% de descuento por pago anticipado. El odontólogo que manda trabajos por 45 mil al mes puede pagar en un cobro mensual, que incluye los trabajos ingresados aunque no estén terminados. Lista de precios sin IVA con pago en efectivo; con transferencia, más IVA. Que el doctor pueda sacar su propia factura. El director 1 manda el porcentaje actual de cartera vencida y el histórico de 2026. Anticipos: no hay porcentaje mínimo; sin anticipo, contra entrega. | Decidido por David en C1 a C5 (§3). | Por construir. |
| ARR-03 · Trabajos en proceso el día de arranque | Laboratorio | Opción A: se terminan como hasta hoy. | No se construye carga de órdenes en proceso. Solo las órdenes nuevas entran al sistema. | Cerrado; nada que construir. |
| ARR-04 · Catálogo y precios | Laboratorio | El director 1 entrega el archivo con la lista de precios. | La importación de catálogo y precios (hoy el botón «Importar Excel» de Precios no funciona) se construye con ese archivo. | Espera el archivo. |
| ARR-05 · Existencias del almacén | Laboratorio | Solo cantidades. | La carga inicial de inventario acepta artículo, almacén y cantidad sin lote, caducidad ni costo, y desde Excel (hoy recibe CSV). | Por construir. |
| ARR-06 · Dentistas | Laboratorio y David | Laboratorio: sí trabajan con dentistas independientes, vienen en Excel y la base debe soportar hasta 2000 dentistas. David (2026-11-09): el mismo Excel trae también los dentistas que pertenecen a una clínica. | Construir la importación de dentistas con el formato del Excel de ejemplo (§2). Encender `clientes.independientes.permitir_independientes` en la configuración del laboratorio. Comprobar que listas, búsquedas y selectores funcionan con 2000 dentistas. | Por construir. |
| ARR-07 · Proveedor de facturación | David | Lo ve David, no el laboratorio. (El laboratorio contó que hoy facturan a mano en el SAT y que en el portal los doctores emitirán sus facturas por la API de un proveedor externo.) | Coincide con la decisión del 2026-10-29 (CFDI por API de un proveedor). La elección del proveedor y el contrato son de David. | Decide David el proveedor. |
| ARR-08 · Datos fiscales de los clientes | Laboratorio | Se tienen y se entregarán en Excel. | Agregar al cliente RFC, razón social, régimen fiscal, código postal fiscal y uso de CFDI, y cargarlos desde Excel. Va con la facturación. | Por construir con FIN-01. |
| ARR-09 · Aviso de privacidad | Laboratorio | Que Inovatech lo redacte conforme a la normatividad mexicana vigente. | Inovatech redacta el aviso y el sistema lo muestra. El laboratorio entrega razón social, domicilio y un contacto para solicitudes sobre datos personales. | Por redactar. |
| ARR-10 · Tarifas de destajo | Laboratorio | Se entregan en Excel. | Construir la importación de tarifas de destajo por estación y tipo de trabajo. Hasta entonces, las tarifas de ejemplo no se usan en la instalación real. | Por construir; espera el archivo. Ampliado en §7: es el desglose integral del pago. |
| CAP-02 · Prueba de resina en Implantología | Laboratorio | La prueba de resina es un prototipo de la restauración final. Debe existir la opción de elaborarla, ligada directamente a la prótesis final, con posibilidad de dos o más pruebas. | La prueba pertenece al trabajo de la prótesis final (R-136 ya la planea por trabajo). En Implantología se ofrece «Prueba de resina» y puede repetirse: el máximo de `ordenes.pruebas` no puede quedar por debajo de 2. Hay que comprobar que hoy se puede planear más de una prueba de resina en el mismo trabajo. | Por verificar y ajustar. |
| CAP-05 · Quién ve las órdenes sin avance | Laboratorio | Opción A: como está; la ven quienes revisan o cancelan y el aviso va a quien puede cancelar. | Nada cambia. | Cerrado. |

## 2. Formato del Excel de dentistas (ARR-06)

El artefacto «Entregas del laboratorio» (https://claude.ai/artifact/RAJdLA2uRqwVMrUL8n5MYT) ofrece el ejemplo
`ejemplo-dentistas.xlsx`. La importación debe leer este formato:

- Hoja «Dentistas», un dentista por renglón: **Nombre del dentista** (obligatorio, hasta 160), **Clínica** (nombre igual
  que en la lista de clientes; varias separadas con «;»; vacío = independiente), **Código** (opcional, patrón de
  `dentist_profiles.code`, único), **Especialidad** (Prostodoncia, Removible, Implantología, Ortodoncia, Endodoncia o
  General), **Teléfono** (hasta 40), **Correo** y **Canal preferido** (WhatsApp, Teléfono, Correo o App).
- Hoja «Instrucciones» con esas reglas. Los renglones que empiezan con «EJEMPLO» se ignoran o se rechazan.
- Si el archivo real del laboratorio trae otras columnas, manda el archivo real y se actualiza este formato.

## 3. Choques: decide David antes de programar

C1 a C5 los decidió David el 2026-11-09; la columna «Decisión» manda. C6 a C8 siguen abiertos. Lo marcado [I] es
interpretación de la sesión, no decisión, y se confirma en la revisión del sprint.

| # | Choque | Con qué choca | Qué hay que decidir / Decisión |
|---|---|---|---|
| C1 | «Única promoción: 10% por pago anticipado» | La regla del 2026-10-19: dos segmentos, Premium y pronto pago, con precio propio por concepto. | **Decisión (David, 2026-11-09):** se queda la única promoción, 10% por pago anticipado. Se retiran los segmentos Premium y pronto pago con precio propio: hay una sola lista de precios (lo que diga C6 sobre técnicos queda aparte). |
| C2 | La promoción aplica solo a odontólogos sin adeudo. | El segmento es fijo por cliente; la condición «sin adeudo» cambia día con día. | **Decisión (David, 2026-11-09):** el sistema hace cumplir la regla. El 10% solo se aplica a odontólogos sin adeudo; si el cliente tiene adeudo, el sistema no lo aplica. [I] Se revisa al cotizar y otra vez al registrar el pago anticipado. |
| C3 | Precio sin IVA con pago en efectivo; más IVA con transferencia. | Es una regla fiscal. El IVA se causa por la venta, sin importar la forma de pago. | **Decisión (David, 2026-11-09):** tal cual. Si pagan en efectivo, sin IVA; si pagan por transferencia, más IVA sobre el pago total de la orden. |
| C4 | Cobro mensual para quien manda 45 mil al mes, con los trabajos ingresados aunque no estén terminados. | El cargo nace al pasar a producción (DEC-CAP-36); hoy no existe un corte mensual. | **Decisión (David, 2026-11-09):** al registrar un pago se anota la forma de pago: efectivo (sin IVA) o transferencia (más IVA). El beneficio de cobro mensual se asigna a mano por cliente desde Configuración; el sistema no mide los 45 mil. [I] «Ingresado» = orden aceptada por el laboratorio. |
| C5 | Descuento por doctor (PLA-02) frente a «única promoción» (ARR-02). | Las dos respuestas son del 2026-11-09. | **Decisión (David, 2026-11-09):** el 10% sustituye a los descuentos que hoy existen en el ERP: el del dentista (R-107, PR #135) y el de segmento. [I] También el descuento manual por línea (DP6); el recargo de urgencia no es descuento y se queda. |
| C6 | Lista de precios exclusiva para técnicos, más barata que la del dentista (§6, COB-03). | «Promociones solo para odontólogos» (ARR-02) y los segmentos del 2026-10-19 (lista, Premium, pronto pago). | Si el técnico es un tipo de cliente con su propio segmento de precio. Si al técnico se le aplican el 10% por anticipo y el cobro mensual. |
| C7 | 30% de descuento al trabajador que generó el retrabajo (§6). | Es una regla laboral: la Ley Federal del Trabajo limita los descuentos al salario. La nómina es solo destajo (2026-10-29). | Confirmar con el contador o el abogado del laboratorio. Definir si el 30% se calcula sobre el precio del trabajo o sobre el destajo de esa pieza. Mientras tanto no se descuenta nada del destajo de forma automática. |
| C8 | Retrabajo que no es culpa del laboratorio: el laboratorio descuenta 30% del trabajo (§6). | Las reposiciones que ya existen en el sistema. | Quién decide si el error fue del laboratorio o no, y en qué momento. Si el 30% sale del precio de lista o del precio que pagó ese cliente. |
| C9 | Los técnicos tienen una semana al año de vacaciones pagadas, con pago de emergencia o sueldo base (§7). | Es una regla laboral: desde 2023 la Ley Federal del Trabajo da al menos 12 días de vacaciones pagadas desde el primer año, con prima vacacional. | Confirmar con el contador o el abogado del laboratorio. Si se paga el «pago de emergencia» (salario de garantía) o el sueldo base, y a quién le toca cada uno. Mientras tanto el sistema no fija días de vacaciones de fábrica. |

## 4. Qué se modifica ya por este documento

- SPEC de Captura: aviso al inicio de que estas respuestas prevalecen, la regla del descuento del dentista y la prueba de
  resina (CAP-02).
- `AGENTS.md`: indica que este documento manda sobre lo que lo contradiga.
- Memoria de las sesiones: la regla de descuentos del 2026-10-19 queda sustituida por C1 y C5 (2026-11-09).
- El código no se toca en este paso. Los puntos «Por construir» se programan por sprints, empezando por lo que no depende
  de §3: CAP-02, la importación de dentistas (ARR-06) y la carga de existencias solo con cantidades (ARR-05).

## 5. Compras y proveedores

Fuente: documento «Compras y proveedores» que entregó David el 2026-11-09. Lo que el laboratorio debe mandar se pidió
en el artefacto «Entregas del laboratorio» (https://claude.ai/artifact/RAJdLA2uRqwVMrUL8n5MYT), puntos COM-01 a COM-03.

| Punto | Respuesta del laboratorio | Qué implica | Estado |
|---|---|---|---|
| COM · Canal de compras | Las compras se piden, se tramitan y se les da seguimiento solo por WhatsApp, con texto e imágenes. El proveedor confirma por WhatsApp y manda la factura antes de que se le pague. | El sistema no manda pedidos al proveedor: registra el pedido, la confirmación y la factura previa. Debe dejar adjuntar capturas e imágenes de WhatsApp. «El sistema debe registrar todo». | Por construir. |
| COM · Seguimiento de lo que manda el proveedor | Hoy el laboratorio no sabe qué manda el proveedor ni cuándo llega, y eso afecta a producción. Algunos proveedores entregan de un día para otro; otros tardan tanto que el laboratorio manda al mensajero por la mercancía. | El sistema compara lo pedido con lo recibido y muestra lo que sigue sin llegar. Debe poder registrar que el mensajero fue a recoger la mercancía. | Por construir. |
| COM-01 · Proveedores por tiempo de entrega | El director 1 manda el Excel de proveedores por segmentos: de un día para otro, más de un día y retrasos recurrentes. | Cada proveedor tiene su segmento y, si se conoce, los días que suele tardar. Formato del Excel abajo. | Espera el archivo. |
| COM · Alarmas por retraso | El ERP debe avisar según lo que tarda cada proveedor en enviar sus productos. | La alarma salta cuando un pedido rebasa los días habituales de ese proveedor. Los días salen de COM-01; si no hay número, el sistema no inventa uno de fábrica. | Por construir. |
| COM · Cambios de precio | Los proveedores actuales avisan con anticipación cuando cambian sus precios. | Que se pueda capturar el precio nuevo con su fecha de inicio, sin cambiar el de los pedidos ya hechos. | Por construir. |
| COM-02 · Compras de emergencia | Se compran algunos productos de emergencia. El director 1 manda el archivo con esos materiales y sus proveedores. | Marcar esos materiales y su proveedor de emergencia. Se diseña con el archivo real. | Espera el archivo. |
| COM · Devoluciones y reposiciones | Cuando hay devolución o reposición, el proveedor hace el descuento sobre la factura. El seguimiento de lo que se le debe pagar es por WhatsApp, y el sistema debe registrarlo todo. | La devolución queda registrada contra el pedido y la factura del proveedor llega con el descuento ya aplicado. El sistema lleva lo que se le debe a cada proveedor. | Por construir. |
| COM · Servicios externos | Todo se hace dentro del laboratorio; nada se manda a otro taller. | No se ofrecen maquila, servicios ni reparaciones con terceros en compras ni en producción. Si algo así ya está en pantallas o semillas, se oculta o se quita. | Por verificar contra lo construido. |
| COM-03 · Quién compra | El director 1 hace las compras generales u ordinarias. La asistente de dirección hace las pequeñas o extraordinarias. El director 1 debe mandar el archivo que identifica cuáles son. | Dos tipos de compra con su responsable. El criterio que separa uno de otro sale del archivo; no se fija un monto de fábrica. | Espera el archivo. |
| COM · Sin suplentes | En ausencia de los dos directores, que son los dueños, nadie debe tomar decisiones. | Las aprobaciones son solo de ellos dos. No se delegan ni se cubren con un suplente. | Por construir. |
| COM · Compras esporádicas | Se hacen compras operativas, de mobiliario y otras, de vez en cuando. | Debe poder registrarse una compra que no es material de producción, fuera del almacén. | Por construir. |

**Formato del Excel de proveedores (COM-01).** El artefacto ofrece `ejemplo-proveedores.xlsx`. Hoja «Proveedores», un
proveedor por renglón: **Proveedor** (obligatorio), **Qué nos surte**, **WhatsApp**, **Segmento** (obligatorio: De un día
para otro, Más de un día o Retrasos recurrentes) y **Días que suele tardar** (opcional). Hoja «Instrucciones». Los
renglones que empiezan con «EJEMPLO» se ignoran o se rechazan. Si el archivo real trae otras columnas, manda el archivo
real.

## 6. Cobros, anticipos, deudas y pagos

Fuente: documento «Cobros, anticipos, deudas y pagos a proveedores» que entregó David el 2026-11-09. Confirma ARR-02
(§1): clientes nuevos con pago contra entrega; promoción solo para odontólogos sin adeudo; único descuento, 10% por pago
anticipado; cobro mensual para el odontólogo que manda 45 mil al mes, con los trabajos ingresados aunque no estén
terminados; lista sin IVA con efectivo y más IVA con transferencia si quieren factura; anticipo sin porcentaje mínimo y,
sin anticipo, contra entrega; el doctor saca su propia factura por la API de un proveedor externo. C1 a C5 ya los
decidió David (§3). Lo que el laboratorio debe mandar está en el artefacto como ARR-01, ARR-02 y COB-01 a COB-03.

| Punto | Respuesta del laboratorio | Qué implica | Estado |
|---|---|---|---|
| ARR-01 · Saldos de clientes | El director 1 manda el estado actual de los adeudos de 2026, mes por mes. | La carga de saldos iniciales recibe el desglose por mes. | Espera el archivo. |
| COB · Cobro en efectivo del mensajero | Además del recibo que el mensajero entrega al doctor, la asistente de dirección captura en el sistema el dinero que recibió el mensajero. Debe haber un candado que evite la complicidad entre la asistente de dirección y el mensajero. | El cobro en efectivo queda registrado por dos personas distintas: el mensajero, con el folio del recibo, y la asistente de dirección, con lo que se le entregó. Si las cifras no coinciden o falta un registro, el aviso le llega a los dos directores, no a la asistente de dirección ni al mensajero. Ninguno de los dos puede corregir ni borrar el registro del otro. | Por construir. |
| COB-02 · Pago semanal | Solo dos doctores pagan cada semana. | Además de contra entrega, anticipo y mensual (C4), existe el cobro semanal, asignado por cliente. | Espera los nombres. |
| COB · Retrabajo por error del laboratorio | El cliente tiene 100% de descuento. | El retrabajo no se le cobra al cliente. | Por verificar contra las reposiciones construidas. |
| COB · Retrabajo que no es culpa del laboratorio | El laboratorio descuenta 30% del trabajo, que es prácticamente su ganancia. | El cliente paga el 70%. Ver C8. | **Decide David** (C8). |
| COB · Descuento al trabajador | 30% de descuento al trabajador que generó el retrabajo. | Ver C7. | **Decide David** (C7). |
| COB-01 · Reporte de retrabajos de 2026 | El director 1 manda el reporte de retrabajos de 2026, mes por mes (David, 2026-11-09: es de retrabajos, no un reporte general de trabajos). | Sirve de referencia para la frecuencia y el costo de los retrabajos y para resolver C7 y C8; no se carga como órdenes (ARR-03). | Espera el archivo. |
| COB-03 · Lista de precios para técnicos | Hay una lista de precios exclusiva para técnicos, con precio menor al del dentista. | Ver C6. | **Decide David** (C6); espera la lista. |

## 7. Pago a técnicos por el trabajo realizado

Fuente: documento «Pago a técnicos por el trabajo realizado» que entregó David el 2026-11-09. Lo que el laboratorio debe
mandar está en el artefacto como ARR-10 (ahora el desglose integral del pago) y PAG-01.

| Punto | Respuesta del laboratorio | Qué implica | Estado |
|---|---|---|---|
| PAG · Personal que inicia con el ERP | Cobra sueldo base durante un tiempo que no se ha definido. | Existe el esquema «sueldo base» por técnico, con fecha de fin. El monto y la duración los da el director 1 (ARR-10); no hay valor de fábrica. | Espera el desglose. |
| PAG · Capacitación y plan de carrera | Inovatech debe mandarle al director 1 un sistema de capacitación de personal y una metodología de plan de vida y carrera. | Es una entrega de Inovatech al laboratorio, no del laboratorio. No se programa en el ERP mientras David no lo pida. | Pendiente de Inovatech (David). |
| PAG · Colaboradores con experiencia | Cobran por destajo, por unidad, con un salario de garantía por si no hay trabajo. Hay dos esquemas: general, y general más bono por productividad. | Cada técnico tiene uno de tres esquemas: sueldo base, destajo general o destajo con bono. El destajo de un periodo nunca queda por debajo del salario de garantía. El monto de la garantía y la regla del bono salen del desglose de el director 1; no se inventan. | Por construir; espera el desglose. |
| PAG · Vacaciones | Una semana al año de vacaciones pagadas, con pago de emergencia o sueldo base. | Ver C9. | **Decide David** (C9). |
| ARR-10 · Desglose integral | El director 1 manda el desglose integral del pago por destajo. | Amplía ARR-10: tarifas por pieza, salario de garantía, regla del bono y sueldo base con su duración. | Espera el archivo. |
| PAG-01 · Esquema de cada técnico | (Se pide en el artefacto.) | Para cargar a cada técnico con su esquema y su turno. | Espera la lista. |
| PAG · Turnos | Dos turnos: de 8:00 a 18:30 y de 9:00 a 19:30, los dos con una hora de comida. | Se configuran como los dos turnos del laboratorio. Caben en la jornada de 8 a 20 que ya se conocía. | Por configurar. |
| PAG · Trabajo compartido | Hoy nadie se va sin terminar su trabajo. Solo por enfermedad el pago se reparte 50% y 50%, siempre que quien se fue haya dejado avance. La jefa de producción revisa qué avance tenía. | Cuando un trabajo pasa a otro técnico por enfermedad, el destajo de esa pieza se reparte 50/50 solo si la jefa de producción confirma en el sistema que había avance; si no lo confirma, se le paga todo a quien lo terminó. | Por construir. |
| PAG · Retrabajos por técnico | Hoy no existe un histórico de retrabajos por colaborador. El sistema nuevo debe darlo. | Cada retrabajo queda ligado al técnico que lo generó, y hay un reporte de retrabajos por técnico y por periodo. Va con C7. | Por construir. |
| PAG · Cancelaciones | Nunca se ha cancelado un trabajo ya iniciado, así que no hay regla de pago por cancelación. | Coincide con que una orden terminada no se cancela. Si en el futuro se cancela un trabajo iniciado, el destajo se resuelve a mano. | Cerrado. |
| PAG · Sin respuesta | No contestaron qué pasa si cambió la tarifa, si el trabajo se registró tarde o si el periodo ya estaba cerrado. | Sigue abierto. Propuesta de Inovatech, que no se programa sin el OK de David: se paga la tarifa vigente el día en que se terminó la pieza, y un trabajo que llega tarde entra en el siguiente periodo abierto, sin reabrir el cerrado. | Pregunta abierta para el laboratorio. |
| PAG · Quién paga y quién aprueba | Pagan la asistente de dirección y el director 1. Revisan y aprueban los dos directores. | El sistema calcula. La nómina de destajo la aprueban solo uno de los dos directores; la asistente de dirección no puede aprobar lo que ella misma paga. Va con «sin suplentes» (§5). | Por construir. |
