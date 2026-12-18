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
| ARR-01 · Saldos de clientes | Laboratorio (escribió David) | El director 1 manda los adeudos de 2026; David los pasa cuando lleguen. | La carga de saldos iniciales se diseña con el archivo real; no se inventa el formato. | Espera el archivo. **(Sustituido el 2026-12-10, C-1: no se cargan saldos, adeudos ni anticipos anteriores; se retira el «espera el archivo»; ver `DECISIONES-DISCREPANCIAS-SPEC.md`)** |
| ARR-02 · Saldos a favor, anticipos y política comercial | Laboratorio | Clientes nuevos: pago contra entrega. Promociones solo para odontólogos y solo si no tienen adeudo. Única promoción: 10% de descuento por pago anticipado. El odontólogo que manda trabajos por 45 mil al mes puede pagar en un cobro mensual, que incluye los trabajos ingresados aunque no estén terminados. Lista de precios sin IVA con pago en efectivo; con transferencia, más IVA. Que el doctor pueda sacar su propia factura. El director 1 manda el porcentaje actual de cartera vencida y el histórico de 2026. Anticipos: no hay porcentaje mínimo; sin anticipo, contra entrega. | Decidido por David en C1 a C5 (§3). | Por construir. **(Sustituido el 2026-12-10, C-1 y C-8: sin saldos a favor ni anticipos anteriores; con IVA solo quien paga por transferencia y la lista se carga sin IVA; ver `DECISIONES-DISCREPANCIAS-SPEC.md`)** |
| ARR-03 · Trabajos en proceso el día de arranque | Laboratorio | Opción A: se terminan como hasta hoy. | No se construye carga de órdenes en proceso. Solo las órdenes nuevas entran al sistema. | Cerrado; nada que construir. |
| ARR-04 · Catálogo y precios | Laboratorio | El director 1 entrega el archivo con la lista de precios. | La importación de catálogo y precios (hoy el botón «Importar Excel» de Precios no funciona) se construye con ese archivo. | Espera el archivo. **(Sustituido el 2026-12-10, plan de carga: no se construye la importación de la lista de precios; el laboratorio captura los precios desde cero en Configuración › Precios; ver `DECISIONES-DISCREPANCIAS-SPEC.md`)** **(Sustituido a su vez el 2026-12-17: David pidió cargar la lista de precios 2026 que mandó el laboratorio; ya está cargada, sin importación de Excel; ver `DECISIONES-DISCREPANCIAS-SPEC.md`)** |
| ARR-05 · Existencias del almacén | Laboratorio | Solo cantidades. | **Corregido por N3 (David, 2026-11-09, §12), que prevalece:** no hay lote genérico; la carga inicial lleva artículo, almacén, cantidad, lote, caducidad y costo por artículo, como exigen D17 y D18, y el código ya lo exige. Lo único por construir es que la carga acepte Excel (hoy recibe CSV). No construir una carga «solo con cantidades». | Por construir (Excel); espera el archivo con lote, caducidad y costo. |
| ARR-06 · Dentistas | Laboratorio y David | Laboratorio: sí trabajan con dentistas independientes, vienen en Excel y la base debe soportar hasta 2000 dentistas. David (2026-11-09): el mismo Excel trae también los dentistas que pertenecen a una clínica. | Construir la importación de dentistas con el formato del Excel de ejemplo (§2). Encender `clientes.independientes.permitir_independientes` en la configuración del laboratorio. Comprobar que listas, búsquedas y selectores funcionan con 2000 dentistas. | **En parte hecho** (revisado en dev 0890935, 2026-11-10): importación construida (PR #143) y selectores con búsqueda en el servidor en Captura, alta rápida, portal y módulo Dentistas (PR #150). **Falta:** los filtros de doctor de Órdenes (`WEB/ordenes/OrdenesPage.jsx:161`) y Producción (`WEB/produccion/ProduccionPage.jsx:141`) y el panel de repetición de orden (`WEB/captura/RepeticionOrdenPanel.jsx`) siguen leyendo la lista completa de `opciones.dentists`. Y en la instalación real `instalar.js` no enciende `permitir_independientes` (solo la semilla de desarrollo `010_base_erp.js:114`): el laboratorio la enciende en Configuración › «Aceptar doctores sin clínica» antes de importar el Excel. **(Sustituido en parte el 2026-12-10, C-2: los dentistas se agregan día a día, por alta o por tandas; no se espera un Excel completo. Sigue vigente que el sistema soporte 2000 dentistas y lo que falta de filtros; ver `DECISIONES-DISCREPANCIAS-SPEC.md`)** |
| ARR-07 · Proveedor de facturación | David | Lo ve David, no el laboratorio. (El laboratorio contó que hoy facturan a mano en el SAT y que en el portal los doctores emitirán sus facturas por la API de un proveedor externo.) | Coincide con la decisión del 2026-10-29 (CFDI por API de un proveedor). La elección del proveedor y el contrato son de David. | Decide David el proveedor. |
| ARR-08 · Datos fiscales de los clientes | Laboratorio | Se tienen y se entregarán en Excel. | Agregar al cliente RFC, razón social, régimen fiscal, código postal fiscal y uso de CFDI, y cargarlos desde Excel. Va con la facturación. | Por construir con FIN-01. |
| ARR-09 · Aviso de privacidad | Laboratorio | Que Inovatech lo redacte conforme a la normatividad mexicana vigente. | Inovatech redacta el aviso y el sistema lo muestra. El laboratorio entrega razón social, domicilio y un contacto para solicitudes sobre datos personales. | Por redactar. Ya está en el orden de trabajo (§4, paso 8): falta pedir esos datos al laboratorio. |
| ARR-10 · Tarifas de destajo | Laboratorio | Se entregan en Excel. | Construir la importación de tarifas de destajo por estación y tipo de trabajo. Hasta entonces, las tarifas de ejemplo no se usan en la instalación real. | Por construir; espera el archivo. Ampliado en §7: es el desglose integral del pago. |
| CAP-02 · Prueba de resina en Implantología | Laboratorio | La prueba de resina es un prototipo de la restauración final. Debe existir la opción de elaborarla, ligada directamente a la prótesis final, con posibilidad de dos o más pruebas. | La prueba pertenece al trabajo de la prótesis final (R-136 ya la planea por trabajo). En Implantología se ofrece «Prueba de resina» y puede repetirse: el máximo de `ordenes.pruebas` no puede quedar por debajo de 2. Hay que comprobar que hoy se puede planear más de una prueba de resina en el mismo trabajo. | Por verificar y ajustar. |
| CAP-05 · Quién ve las órdenes sin avance | Laboratorio | Opción A: como está; la ven quienes revisan o cancelan y el aviso va a quien puede cancelar. | Nada cambia: la lista «Órdenes sin avance» la leen `ordenes.revisar` y `ordenes.cancelar` (`apps/api/src/ajustes/inventarios.js:56`) y el aviso `orden.sin_avance` va a quien puede cancelar (`modulos/tablero-ordenes.js` 854-882). Queda anotado en D2 de `production-board-v2/docs/ERP-INVENTARIOS-DECISIONES-ABIERTAS.md`. | Cerrado. |
| CAP-11 · Asistente de ayuda | David | Se decide cuando exista la ayuda escrita. | Nada se construye ni se contrata ahora: ni proveedor ni costo del asistente. | En espera de la ayuda escrita. |
| CAP-12 · Políticas del portal que se pisan | David | «Quitar la aprobación interna y dejar casilla del administrador»: se quitan los ajustes viejos y queda solo la casilla «Mis dentistas ven los precios». | Se retiran «La clínica aprueba sus pedidos» (R-230; los pedidos de la clínica llegan directo a «Por aceptar») y «Quién ve los presupuestos» con su persona designada. El administrador de la clínica siempre ve los presupuestos; su personal y sus dentistas, solo con la casilla encendida (R-231 reescrita). SPEC, conciliación, planes, registro de decisiones y UML ya dicen esto; el código, en §9.2. | Construido (rama feat/cap12-sin-aprobacion-clinica, migración 222). |

## 2. Formato del Excel de dentistas (ARR-06)

El artefacto «Entregas del laboratorio» (https://claude.ai/artifact/RAJdLA2uRqwVMrUL8n5MYT) ofrece el ejemplo
`ejemplo-dentistas.xlsx`. La importación debe leer este formato:

- Hoja «Dentistas», un dentista por renglón: **Nombre del dentista** (obligatorio, hasta 160), **Clínica** (nombre igual
  que en la lista de clientes; una sola, ver DP30 abajo; vacío = independiente), **Código** (opcional, patrón de
  `dentist_profiles.code`, único), **Especialidad** (Prostodoncia, Removible, Implantología, Ortodoncia, Endodoncia o
  General), **Teléfono** (hasta 40), **Correo** y **Canal preferido** (WhatsApp, Teléfono, Correo o App).
- Hoja «Instrucciones» con esas reglas. Los renglones que empiezan con «EJEMPLO» se ignoran o se rechazan.
- Si el archivo real del laboratorio trae otras columnas, manda el archivo real y se actualiza este formato.
- **Independientes (David, 2026-11-09):** un renglón sin clínica crea el dentista y su cuenta de cliente propia con el
  mismo nombre, en estado «activo»; si la configuración de Clientes no admite independientes o ese estado inicial, el
  renglón sale con error. Los renglones «EJEMPLO» se ignoran con advertencia.
- **Una sola clínica por dentista (DP30, ya decidido):** la base admite un solo cliente activo por dentista, así que la
  columna Clínica lleva una sola clínica; «varias separadas con ;» del ejemplo no aplica y ese renglón da error. El
  ejemplo del artefacto «Entregas del laboratorio» (Dr. Luis Gómez con dos clínicas) debe corregirse.

## 3. Choques: decide David antes de programar

C1 a C5 los decidió David el 2026-11-09, C10 el 2026-11-10 y C11 el 2026-11-19; la columna «Decisión» manda. C6 a C8 siguen abiertos. Lo marcado [I] es
interpretación de la sesión, no decisión, y se confirma en la revisión del sprint.

| # | Choque | Con qué choca | Qué hay que decidir / Decisión |
|---|---|---|---|
| C1 | «Única promoción: 10% por pago anticipado» | La regla del 2026-10-19: dos segmentos, Premium y pronto pago, con precio propio por concepto. | **Decisión (David, 2026-11-09):** se queda la única promoción, 10% por pago anticipado. Se retiran los segmentos Premium y pronto pago con precio propio: hay una sola lista de precios (lo que diga C6 sobre técnicos queda aparte). **Reemplazada por «Decisiones de David del 2026-11-27» (§ final): los segmentos se borraron de la base y del código.** |
| C2 | La promoción aplica solo a odontólogos sin adeudo. | El segmento es fijo por cliente; la condición «sin adeudo» cambia día con día. | **Decisión (David, 2026-11-09):** el sistema hace cumplir la regla. El 10% solo se aplica a odontólogos sin adeudo; si el cliente tiene adeudo, el sistema no lo aplica. [I] Se revisa al cotizar y otra vez al registrar el pago anticipado. |
| C3 | Precio sin IVA con pago en efectivo; más IVA con transferencia. | Es una regla fiscal. El IVA se causa por la venta, sin importar la forma de pago. | **Decisión (David, 2026-11-09):** tal cual. Si pagan en efectivo, sin IVA; si pagan por transferencia, más IVA sobre el pago total de la orden. |
| C4 | Cobro mensual para quien manda 45 mil al mes, con los trabajos ingresados aunque no estén terminados. | El cargo nace al pasar a producción (DEC-CAP-36); hoy no existe un corte mensual. | **Decisión (David, 2026-11-09):** al registrar un pago se anota la forma de pago: efectivo (sin IVA) o transferencia (más IVA). El beneficio de cobro mensual se asigna a mano por cliente desde Configuración; el sistema no mide los 45 mil. [I] «Ingresado» = orden aceptada por el laboratorio. |
| C5 | Descuento por doctor (PLA-02) frente a «única promoción» (ARR-02). | Las dos respuestas son del 2026-11-09. | **Decisión (David, 2026-11-09):** el 10% sustituye a los descuentos que hoy existen en el ERP: el del dentista (R-107, PR #135) y el de segmento. [I] También el descuento manual por línea (DP6); el recargo de urgencia no es descuento y se queda. **Reemplazada por «Decisiones de David del 2026-11-27» (§ final): el descuento del dentista y el de segmento se borraron; solo queda el 10 % por pago anticipado.** |
| C6 | Lista de precios exclusiva para técnicos, más barata que la del dentista (§6, COB-03). | «Promociones solo para odontólogos» (ARR-02) y los segmentos del 2026-10-19 (lista, Premium, pronto pago). | Si el técnico es un tipo de cliente con su propio segmento de precio. Si al técnico se le aplican el 10% por anticipo y el cobro mensual. **Reemplazada por «Decisiones de David del 2026-11-27» (§ final): sin lista de técnicos ni tipo «técnico»; el técnico es un dentista más.** |
| C7 | 30% de descuento al trabajador que generó el retrabajo (§6). | Es una regla laboral: la Ley Federal del Trabajo limita los descuentos al salario. La nómina es solo destajo (2026-10-29). | Confirmar con el contador o el abogado del laboratorio. Definir si el 30% se calcula sobre el precio del trabajo o sobre el destajo de esa pieza. Mientras tanto no se descuenta nada del destajo de forma automática. **(Cambia la premisa «solo destajo» el 2026-12-10, C-3: cada colaborador tiene su esquema de pago; el 30 % no cambia; ver `DECISIONES-DISCREPANCIAS-SPEC.md`)** |
| C8 | Retrabajo que no es culpa del laboratorio: el laboratorio descuenta 30% del trabajo (§6). | Las reposiciones que ya existen en el sistema. | Quién decide si el error fue del laboratorio o no, y en qué momento. Si el 30% sale del precio de lista o del precio que pagó ese cliente. |
| C9 | Los técnicos tienen una semana al año de vacaciones pagadas, con pago de emergencia o sueldo base (§7). | Es una regla laboral: desde 2023 la Ley Federal del Trabajo da al menos 12 días de vacaciones pagadas desde el primer año, con prima vacacional. | Confirmar con el contador o el abogado del laboratorio. Si se paga el «pago de emergencia» (salario de garantía) o el sueldo base, y a quién le toca cada uno. Mientras tanto el sistema no fija días de vacaciones de fábrica. |
| C10 | COB-04 (a), respuesta del laboratorio del 2026-11-10: marcó la opción A («sin saldo vencido») pero en el inciso escribió «Sin ningún saldo pendiente». | Las dos cosas vienen en la misma respuesta. Hoy el sistema solo distingue a los clientes con saldo vencido. | **Decisión (David, 2026-11-10):** «No debe deber NADA». El 10 % solo aplica si el cliente no tiene ningún saldo pendiente, vencido o no. |
| C11 | Clientes que pagan cada mes o cada semana; las clínicas de volumen piden el descuento en todos sus trabajos aunque tengan adeudo. | C2 y C10 (el descuento solo sin ningún saldo pendiente), ARR-02 («solo si no tienen adeudo») y C5 (el descuento solo se gana con pronto pago). | **Decisión (David, 2026-11-19):** la regla general no cambia (lista; descuento solo con pronto pago). Dirección o Administración ponen a un cliente en un grupo de pago: «Volumen» (cobro mensual y descuento fijo aunque tenga adeudo, mismo % y cálculo) o «Pago semanal» (sin descuento fijo). Un solo grupo a la vez; nunca dos descuentos. Detalle en «Decisiones de David del 2026-11-19» al final. |

## 4. Qué se modifica por este documento

Ya hecho (PR #136): el aviso al inicio de la SPEC de Captura, la regla del descuento del dentista y la prueba de resina
(CAP-02) en la SPEC; `AGENTS.md`; y la memoria de las sesiones, donde la regla de descuentos del 2026-10-19 queda
sustituida por C1 y C5.

Orden de trabajo. El detalle de cada punto (SPEC, archivos, pruebas, choques) está en §9, y lo que falta decidir en §10.

1. **Se construye ya**, sin esperar decisiones ni archivos: CAP-02 (mínimo 2 pruebas); CAP-12 (quitar la aprobación
   de la clínica y la política de presupuestos, y dejar solo la casilla); importación de dentistas con los
   selectores paginados (ARR-06); SPEC alineada a 70 MiB; en compras, la vista de pedido contra recibido y el registro de
   la confirmación y la factura previa del proveedor; en calidad, el retrabajo ligado al técnico que lo generó.
2. **Precios y cobros:** C1 → C5 → C2 → C3 y C4 junto con COB-02. C1 ya no espera nada (N1 decidido); el resto espera N2
   e I-1 a I-3.
3. **Compras:** segmento y días del proveedor → alarma por retraso → precio con fecha de inicio. Emergencia y compras
   ordinarias o extraordinarias con los archivos COM-02 y COM-03. Devoluciones después de D16 y D21. Compras que no son de
   producción después de N7.
4. **Logística:** doble registro del efectivo después de N4 y N5.
5. **Pago a técnicos:** esquema por técnico → salario de garantía y reparto 50/50 → importación de tarifas (ARR-10,
   PAG-01). C7, C8 y C9 cuando David decida.
6. **Esperan archivo del laboratorio:** ARR-01, ARR-04, ARR-05 (con lote, caducidad y costo, por N3), ARR-08 (con FIN-01),
   ARR-10, ACC-01, ACC-02, COB-01 y COB-03.
7. **Respaldos automáticos:** esperan la autorización de David.
8. **Aviso de privacidad (ARR-09):** pedir al laboratorio su razón social, domicilio y un contacto para solicitudes sobre
   datos personales; con eso Inovatech redacta el aviso conforme a la ley mexicana vigente y se construye que el sistema
   lo muestre en el acceso (`WEB/auth/LoginGate.jsx`) y en «Crear mi cuenta», tomado de Configuración y sin texto de
   fábrica (§9). El plazo de conservación de los datos (PLA-08) ya lo respondió David el 2026-10-30: se conserva todo, sin anonimizar (ver `DECISIONES-RESPUESTAS-LABORATORIO-20261030.md` §1); el aviso de privacidad debe decirlo.
9. **CAP-01** (David, 2026-11-10): cambiar `docs/specs/SPEC-CAPTURA-ORDEN.md` (regla «ninguna prueba mueve la fecha», DEC-CAP-84 y C15) y el código para que la fecha compromiso se recorra los días que el trabajo estuvo en prueba.
10. **CAP-03:** «Aceptar y pasar a producción» manda siempre la orden completa; retirar la casilla por trabajo (`RevisionOrdenPanel.jsx`, «Por trabajos»).
11. **CAP-07:** la política de nómina la cambia Dirección desde el sistema (`roles-propuestos.js`).
12. **PRO-08:** semilla de plazos a 5/7/10 días (`010_base_erp.js`, hoy 6/8/9).
13. **Guardas:** quitar «Guarda acetato» (rígida/blanda y termomolde) del catálogo (migración o script de carga). **(Sustituido el 2026-12-17: la lista de precios 2026 del laboratorio trae guardas y David decidió darlas de alta; ver `DECISIONES-DISCREPANCIAS-SPEC.md`)**
14. **Descuento del dentista:** retirar el código (PR #135; `ajustes/captura.js`).
15. **Respaldos automáticos:** autorizados; construirlos (ver `docs/ERP-PRODUCCION.md`).
16. **D16:** registrar las devoluciones a proveedor como descuento sobre la factura, ligadas al pedido; luego D21.
17. ~~**Alta de usuarios:** solo la da el director 1; revisar lo que N5 había abierto al director 2.~~ Sustituida por D7 (David, 2026-11-27): también la da el director 2.
18. **Piloto del escáner:** al final, después de las demás pruebas, y aparte del piloto de Diseño (HR-5).

Lo que no es de Captura queda también anotado, con enlace a este documento, en
`production-board-v2/docs/ERP-DECISIONES-PENDIENTES.md` (§4.15) y, lo de compras, en
`production-board-v2/docs/ERP-INVENTARIOS-DECISIONES-ABIERTAS.md` («Respuestas del laboratorio del 2026-11-09»).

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
| ARR-01 · Saldos de clientes | El director 1 manda el estado actual de los adeudos de 2026, mes por mes. | La carga de saldos iniciales recibe el desglose por mes. | Espera el archivo. **(Sustituido el 2026-12-10, C-1: no se cargan saldos ni adeudos anteriores; ver `DECISIONES-DISCREPANCIAS-SPEC.md`)** |
| COB · Cobro en efectivo del mensajero | Además del recibo que el mensajero entrega al doctor, la asistente de dirección captura en el sistema el dinero que recibió el mensajero. Debe haber un candado que evite la complicidad entre la asistente de dirección y el mensajero. | El cobro en efectivo queda registrado por dos personas distintas: el mensajero, con el folio del recibo, y la asistente de dirección, con lo que se le entregó. Si las cifras no coinciden o falta un registro, el aviso le llega a los dos directores, no a la asistente de dirección ni al mensajero. Ninguno de los dos puede corregir ni borrar el registro del otro. | Por construir. |
| COB-02 · Pago semanal | Solo dos doctores pagan cada semana. | Además de contra entrega, anticipo y mensual (C4), existe el cobro semanal, asignado por cliente. | Espera los nombres. Desde C11 (2026-11-19): grupo de pago «Pago semanal», sin descuento fijo. |
| COB · Retrabajo por error del laboratorio | El cliente tiene 100% de descuento. | El retrabajo no se le cobra al cliente. | Por verificar contra las reposiciones construidas. |
| COB · Retrabajo que no es culpa del laboratorio | El laboratorio descuenta 30% del trabajo, que es prácticamente su ganancia. | El cliente paga el 70%. Ver C8. | **Decide David** (C8). |
| COB · Descuento al trabajador | 30% de descuento al trabajador que generó el retrabajo. | Ver C7. | **Decide David** (C7). |
| COB-01 · Reporte de retrabajos de 2026 | El director 1 manda el reporte de retrabajos de 2026, mes por mes (David, 2026-11-09: es de retrabajos, no un reporte general de trabajos). | Sirve de referencia para la frecuencia y el costo de los retrabajos y para resolver C7 y C8; no se carga como órdenes (ARR-03). | Espera el archivo. |
| COB-03 · Lista de precios para técnicos | Hay una lista de precios exclusiva para técnicos, con precio menor al del dentista. | Ver C6. | **Decide David** (C6); espera la lista. **Reemplazada por «Decisiones de David del 2026-11-27» (§ final): sin lista de técnicos ni tipo «técnico».** **(Sustituido el 2026-12-10, C-5: solo lista general y descuento por pago anticipado; ver `DECISIONES-DISCREPANCIAS-SPEC.md`)** |

## 7. Pago a técnicos por el trabajo realizado

Fuente: documento «Pago a técnicos por el trabajo realizado» que entregó David el 2026-11-09. Lo que el laboratorio debe
mandar está en el artefacto como ARR-10 (ahora el desglose integral del pago) y PAG-01.

| Punto | Respuesta del laboratorio | Qué implica | Estado |
|---|---|---|---|
| PAG · Personal que inicia con el ERP | Cobra sueldo base durante un tiempo que no se ha definido. | Existe el esquema «sueldo base» por técnico, con fecha de fin. El monto y la duración los da el director 1 (ARR-10); no hay valor de fábrica. | Espera el desglose. |
| PAG · Capacitación y plan de carrera | Inovatech debe mandarle al director 1 un sistema de capacitación de personal y una metodología de plan de vida y carrera. | Es una entrega de Inovatech al laboratorio, no del laboratorio. No se programa en el ERP mientras David no lo pida. | Pendiente de Inovatech (David). |
| PAG · Colaboradores con experiencia | Cobran por destajo, por unidad, con un salario de garantía por si no hay trabajo. Hay dos esquemas: general, y general más bono por productividad. | Cada técnico tiene uno de tres esquemas: sueldo base, destajo general o destajo con bono. El destajo de un periodo nunca queda por debajo del salario de garantía. El monto de la garantía y la regla del bono salen del desglose de el director 1; no se inventan. | Por construir; espera el desglose. **(Sustituido en parte el 2026-12-10, C-3 y C-4: el esquema es por colaborador, configurado sin valores de fábrica, y la tarifa de destajo es por pieza, tipo de trabajo y lado; el salario de garantía sigue vigente y sin monto; ver `DECISIONES-DISCREPANCIAS-SPEC.md`)** |
| PAG · Vacaciones | Una semana al año de vacaciones pagadas, con pago de emergencia o sueldo base. | Ver C9. | **Decide David** (C9). |
| ARR-10 · Desglose integral | El director 1 manda el desglose integral del pago por destajo. | Amplía ARR-10: tarifas por pieza, salario de garantía, regla del bono y sueldo base con su duración. | Espera el archivo. |
| PAG-01 · Esquema de cada técnico | (Se pide en el artefacto.) | Para cargar a cada técnico con su esquema y su turno. | Espera la lista. |
| PAG · Turnos | Dos turnos: de 8:00 a 18:30 y de 9:00 a 19:30, los dos con una hora de comida. | Se configuran como los dos turnos del laboratorio. Caben en la jornada de 8 a 20 que ya se conocía. | Por configurar. |
| PAG · Trabajo compartido | Hoy nadie se va sin terminar su trabajo. Solo por enfermedad el pago se reparte 50% y 50%, siempre que quien se fue haya dejado avance. La jefa de producción revisa qué avance tenía. | Cuando un trabajo pasa a otro técnico por enfermedad, el destajo de esa pieza se reparte 50/50 solo si la jefa de producción confirma en el sistema que había avance; si no lo confirma, se le paga todo a quien lo terminó. | Por construir. |
| PAG · Retrabajos por técnico | Hoy no existe un histórico de retrabajos por colaborador. El sistema nuevo debe darlo. | Cada retrabajo queda ligado al técnico que lo generó, y hay un reporte de retrabajos por técnico y por periodo. Va con C7. | Por construir. |
| PAG · Cancelaciones | Nunca se ha cancelado un trabajo ya iniciado, así que no hay regla de pago por cancelación. | Coincide con que una orden terminada no se cancela. Si en el futuro se cancela un trabajo iniciado, el destajo se resuelve a mano. | Cerrado. |
| PAG · Sin respuesta | No contestaron qué pasa si cambió la tarifa, si el trabajo se registró tarde o si el periodo ya estaba cerrado. | Sigue abierto. Propuesta de Inovatech, que no se programa sin el OK de David: se paga la tarifa vigente el día en que se terminó la pieza, y un trabajo que llega tarde entra en el siguiente periodo abierto, sin reabrir el cerrado. | Pregunta abierta para el laboratorio. |
| PAG · Quién paga y quién aprueba | Pagan la asistente de dirección y el director 1. Revisan y aprueban los dos directores. | El sistema calcula. La nómina de destajo la aprueban solo uno de los dos directores; la asistente de dirección no puede aprobar lo que ella misma paga. Va con «sin suplentes» (§5). | Por construir. |

## 8. Accesos, archivos, fallas y regreso al trabajo

Fuente: documento «Accesos, archivos, fallas y regreso al trabajo» que entregó David el 2026-11-09. Lo que el
laboratorio debe mandar está en el artefacto como ACC-01, ACC-02 y ACC-04.

| Punto | Respuesta del laboratorio | Qué implica | Estado |
|---|---|---|---|
| ACC-01 · Qué ve y qué cambia cada puesto | El director 1 manda sus políticas laborales por área. | Los permisos de cada puesto se ajustan con esas políticas. No se inventan permisos nuevos antes de tenerlas. | Espera el archivo. |
| ACC · Quién crea y retira accesos | El director 1. | Solo el director 1 da de alta, cambia y retira usuarios. Revisar si hoy otro puesto tiene ese permiso; también si el director 2 debe tenerlo (no lo dijeron). Sustituida por D7 (David, 2026-11-27): el director 2 también administra usuarios. | Por verificar contra la alta de usuarios construida (2026-10-23). |
| ACC-02 · Archivos | El director 1 manda todos los archivos que maneja en la nube con la asistente de dirección, para integrarlos al nuevo sistema. | Hay que cargar archivos históricos al sistema. Se diseña cuando lleguen los archivos reales: tipos, tamaños y a qué se ligan (cliente, orden, proveedor). El límite vigente es 70 MB por archivo. | Espera los archivos. |
| ACC · Caída de internet | Se les fue el internet; por eso contrataron dos enlaces. | El sistema está en la nube, así que con un enlace activo se sigue trabajando. | Cerrado; nada que construir. |
| ACC · Caída de luz | Una o dos veces al año se va la luz; han estado hasta día y medio sin ella. | Sin luz el laboratorio no usa el sistema, aunque este siga en línea. No se construye modo sin conexión. Recomendación al laboratorio, fuera del ERP: un respaldo de energía para el módem y una computadora. | Recomendación pendiente de Inovatech (David). |
| ACC · Lentitud | Su sistema actual está lento recientemente. | Es del sistema actual, no del ERP. Sirve de referencia: el ERP debe probarse con el volumen real (100 órdenes al día). | Referencia. |
| ACC · Red del laboratorio | Necesitan un analizador de red para ver los picos y que se les sugieran equipos para bloquear sitios de internet, alineando el uso de la red con la cultura laboral. | Es un servicio de TI para el laboratorio, fuera del ERP. Va como tarea de Inovatech, igual que la capacitación (§7). ACC-04 pide los datos de los enlaces. | Pendiente de Inovatech (David). |
| ACC · Respaldo de la información | En 35 años nunca han perdido información; no saben qué hace su proveedor actual para lograrlo. | El ERP necesita respaldos automáticos de la base y de los archivos, con prueba de restauración, en el destino final (Railway y luego Amazon). | Por diseñar antes del piloto. |

## 9. Mapa de cambios

Hecho el 2026-11-09 leyendo `dev` 25d17a9, sin ejecutar nada. Sirve a quien programe: dice dónde cae cada punto. Las
rutas son relativas a `production-board-v2/`: `API` = `apps/api/src`, `WEB` = `apps/web/src/components`, `SPEC` =
`docs/specs/SPEC-CAPTURA-ORDEN.md` (con número de línea). «[inf]» marca lo inferido sin comprobar. Ninguna migración
existente se edita: cada cambio de esquema va en una migración nueva con el siguiente número libre (hoy `dev` llega a 219 y
la 220 la tiene `feat/metal-porcelana-ruta`; confirmar en Git al crearla). Las decisiones N1–N9 están en §10.

### 9.1 Precios, descuentos y cobros

| Punto | SPEC o decisión | Archivos | Pruebas y semillas | Qué de lo construido lo contradice | Orden y dependencia |
|---|---|---|---|---|---|
| C1 · Una sola lista, sin Premium ni pronto pago | R-96 (4604), R-97 (4663), R-101 (4729), DP3 (10502); tablas 1213 y 1215 | Motor: `API/dominio/captura-cotizacion.js` (126-190), `captura-cotizacion-registro.js` (50-64, 137-139), `API/dominio/ordenes.js` `cotizar` (63-115), `API/modulos/tablero-ordenes.js` (153-155). Configuración: `API/modulos/captura-precios.js` `guardarSegmentoCaptura`, `API/modulos/configuracion.js` (675-745), `WEB/configuracion/Precios.jsx` (SegmentosView, SegmentoDialog), `estructura.js` (286-298), `ConfiguracionPage.jsx`. Ajuste `comercial.precios.precio_por_segmento` (`API/ajustes/base.js:42`). Otros lectores: `API/modulos/dentistas.js`, `API/dominio/inteligencia.js`, `captura-urgencia-cliente.js`, `API/modulos/captura-clientes.js` | Semillas `API/semillas/020_clientes.js` (Premium 0.9 y segmentos estándar, convenio, riesgo, independiente), `010_base_erp.js:118`, `040_ordenes_demo.js:201`. Unas 146 pruebas mencionan segmento; centrales: `captura-segmento-precio`, `captura-d13-ca096-segmentos`, `captura-s28-catalogo-segmentos`, `captura-cotizacion-registro`, `precio-origen`, `precio-orden`, `configuracion`, `dentistas`, `captura-s28-cotejo` (registradas en `dev/erp/test-api.mjs`); `tests/oraculo/calc-spec.mjs` y escenarios S-11, S-32, S-39 | La regla del 2026-10-19 y toda la pantalla de Segmentos. Las cotizaciones guardadas referencian `customer_segments` (migración 112), así que las tablas no se borran: se deja de usar el segmento y se apaga `precio_por_segmento` [inf] | **Construido** (rama feat/c1-una-lista): el motor ya no usa segmentos (precio conservado > lista propia del cliente > lista predeterminada); se quitaron las rutas `/api/v1/configuracion/segmentos` y `/api/v1/captura/segmentos/:id/politica`, la pestaña Segmentos de Configuración › Precios, el campo `precio_por_segmento` de `comercial.precios` y el `segmento_id` de las condiciones comerciales del cliente; por N1 se retiraron `captura.urgencia.segmentos_permiten` y `urgenciaPorSegmento` (la urgencia solo va por `urgent_allowed`). Se conservan las tablas `customer_segments` y `customer_segment_scopes` y la columna `segment_id`, sin uso; la cotización guardada con origen «segmento» se muestra tal cual; la clasificación del doctor no se tocó. Reglas R-96, R-97 y R-101 marcadas como retiradas en la SPEC. Antes: **Primero de este bloque.** N1 decidido: se retiran `captura.urgencia.segmentos_permiten` y `urgenciaPorSegmento` (`API/ajustes/captura.js:24-25`, `API/dominio/captura-urgencia-cliente.js`, `WEB/configuracion/capturaSecciones.js:21-24`). C2 y C5 se apoyan en un cotizador sin segmento |
| C5 · El 10% sustituye los otros descuentos | Aviso (16-19), R-107 (4896), DP6 (10505), R-104 (4809), R-105 (4846), R-235 (4860), R-236 (5501); DP2 (10501): el recargo de urgencia se queda | PR #135: `API/modulos/dentistas.js` (549-560, ficha `descuento`), `captura-precios.js` `guardarDescuentoDentistaCaptura`, `API/dominio/captura-cotizacion.js` (102-122, 253-269), `captura-cotizacion-registro.js`, `API/ajustes/captura.js:16` (`comercial.descuento_dentista`), `WEB/dentistas/Dialogos.jsx` (DescuentoDoctorDialog), `FichaDoctor.jsx`, `WEB/configuracion/capturaSecciones.js` (12-13). Por línea (DP6): `API/modulos/captura-comercial.js`, `API/dominio/captura-comercial.js` (`DESCUENTO_DOBLE`, `MOTIVO_REQUERIDO`), `WEB/captura/CotizacionCaptura.jsx`, `cotizacion-ui.mjs`, `textos-como-se-calcula.mjs`, `shared/captura-textos-cotizacion.mjs`; motivos `capture_system_reasons` tipo `descuento` | `test-erp/dentistas-descuento-pla02.test.js` (se retira); unos 30 archivos con `descuento_dentista` (p. ej. `captura-paridad-financiera`, `captura-cambio-productivo`, `captura-s43-transiciones`, `tests/captura-paridad-*`); descuento por línea en `captura-comercial`, `captura-cotizacion`, `captura-s28-textos`, `captura-ca015-l6`, `captura-s29/30/31/38/40-*`, `tests/oraculo` | El descuento del dentista, el de segmento y el manual por línea. Las columnas históricas (`dentist_profiles.discount_pct`, `descuento_dentista_*` de la 112) se quedan para lo ya cotizado | **Construido** (rama feat/c2-pago-anticipado, 2026-11-10 noche): 6aeb815 retira el descuento del dentista (ajuste `comercial.descuento_dentista`, ruta, ficha, diálogo; migración 223 deja opcional `dentist_discount_settings_revision`); 92f507e retira el descuento manual por línea y el ajuste «−» (DP6, confirmado por David): las líneas que los traían los pierden con el aviso DESCUENTO_RETIRADO; queda el ajuste «+» con motivo y el recargo de urgencia. Lo ya cotizado conserva sus montos |
| C2 · 10% solo a odontólogos sin adeudo | R-107 (se reemplaza), R-119 (5233), AUD-07 | No existe el 10%. Plantilla de «sin adeudo»: `API/dominio/captura-revision.js` (141-148, `CLIENTE_CON_VENCIDO`). Anticipos: `payments` sin aplicar (migración 024), `API/modulos/finanzas.js` `registrarPago` (581-640), `API/dominio/ordenes.js` `crearCargoDeOrden` (146-171). «Odontólogo» por `customers.kind` [inf] | Pruebas nuevas; reutilizar los clientes con vencido de `captura-s28-aceptacion` y `captura-revision-*` | Nada; solo existe `finanzas.credito.bloquear_con_vencido`, que bloquea, no premia | **Construido** (rama feat/c2-pago-anticipado, 2026-11-10 noche), según las decisiones «noche» del final: cliente técnico (migración 224, 434853d); anticipo ligado a la orden con validación de Caja (migración 225, `order_prepayments`); el cargo nace con el descuento al pasar a producción. Ver «Qué quedó construido (C2)» al final |
| C3 · Efectivo sin IVA, transferencia más IVA | Sin regla; se crea. R-117 (5192) y R-119: el cargo es único y se congela | `API/ajustes/base.js` (39-42, «sin cálculo de impuestos»), `WEB/finanzas/Configuracion.jsx`, `WEB/configuracion/estructura.js:298`. No hay IVA en `charges` ni `payments` | `tests/configuracion-formularios.test.mjs`, `tests/instalacion-aprobacion.e2e.mjs`, `test-erp/flujo.test.js` fijan `mostrar_iva_incluido:false`; las de cuentas por cobrar suponen total = cargo | Ninguna regla actual; AGENTS.md pide no inventar reglas fiscales, pero David decidió C3 | Con C4. Espera N2 (dónde se guarda el IVA, si el cargo ya está congelado). La tasa del IVA es configuración sin valor de fábrica |
| C4 · Forma de pago y cobro mensual | DEC-CAP-36, R-119; «aceptada»: R-170 (6526) | Ya existe `payments.method` (efectivo o transferencia, con referencia): migración 024, `API/modulos/finanzas.js`, `WEB/finanzas/Pagos.jsx`. Falta la marca «cobro mensual» por cliente; plantilla: `WEB/configuracion/UrgenciaClientes.jsx` + `API/modulos/captura-clientes.js` (110-115). `credit_days` en `customer_profiles` | `tests/erp-finanzas.e2e.mjs`, `erp-caja-dinero`, `erp-ingreso-cartera`, `erp-cartera-*`, `erp-pagos-por-decidir`, `test-erp/captura-cierre5-remates` | «Ingresado = aceptada» [I-2] choca con que el cargo nace al pasar a producción: el corte mensual tendría órdenes sin cargo [inf]. No existe ningún corte mensual | Con C3. Migración nueva para la marca por cliente |
| C11 · Grupos de pago (Volumen y Pago semanal) | R-253 (nueva); R-251, R-119, R-252; aviso inicial (Descuentos; Forma de pago y cobro mensual), glosario y CA-253 | `API/dominio/pago-anticipado.js` (`estadoPagoAnticipado`, `cargoConAnticipo`), `API/dominio/captura-incorporacion.js` (24-25), migración 225 (trigger del cargo, 63-64: hoy un cargo con descuento sin anticipo es `CARGO_INCOMPATIBLE`; se amplía con una migración nueva, no se edita la 225), `WEB/captura/AnticipoCotizacion.jsx`, `WEB/logistica/AnticiposCaja.jsx`, la vista de costo del portal (`VistaCostoPortal.jsx`); plantilla de la vista: `WEB/configuracion/UrgenciaClientes.jsx` y `API/modulos/captura-clientes.js` (106-122) | `test-erp/captura-c2-pago-anticipado.test.js`; faltan las de CA-253, con dos operaciones a la vez | No existe ningún grupo ni forma de cobro por cliente; el trigger de la 225 rechaza el descuento sin anticipo | Texto aprobado por David (2026-11-22). No se construye todavía |
| COB-02 · Cobro semanal | §6; R-253 (C11, 2026-11-19) | Es el grupo de pago «Pago semanal» (C11), sin descuento fijo | Ninguna | No existe | Con C11. Espera los nombres de los dos doctores |
| C6 · Lista para técnicos | R-96, R-98; DEC-CAP-51 | La lista propia del cliente ya existe: `customer_profiles.price_list_id` y prioridad «precio especial del cliente» (`captura-cotizacion-registro.js:137-139`, `ordenes.js:63-68`); `WEB/configuracion/Precios.jsx` (ListasPreciosView) | Semilla CL-08 (`020_clientes.js:42`); `captura-segmento-precio`, `precio-origen` | Nada, si se resuelve con la lista del cliente [inf] | **Decide David** (C6). Después de C1; espera la lista (COB-03) **(Sustituido el 2026-12-10, C-5: se retira C6, no hay lista propia de técnicos ni de ningún cliente; ver `DECISIONES-DISCREPANCIAS-SPEC.md`)** |
| ARR-04 · Importar catálogo y precios | R-100 (4714) | Botón apagado en `WEB/configuracion/Precios.jsx` (353-354). Base reutilizable: `API/dominio/xlsx-seguro.js`, `API/modulos/clientes-importacion.js`, `WEB/configuracion/ImportarClientes.jsx`; destino `captura-catalogo.js`, `captura-precios.js` `guardarPrecioCaptura` | Sin prueba de importación de precios | El botón apagado | Después de C1. Espera el archivo; no inventar el formato |
| ARR-01 · Saldos iniciales por mes | §1, §6 | No hay cargador. `charges.kind` admite `orden` o `nota_cargo` y es inmutable (migración 024, 23-45): la vía natural es la nota de cargo (`API/modulos/finanzas.js`). Antigüedad en `API/dominio/finanzas.js` | Sin cobertura de carga inicial | Nada | Espera el archivo. Depende de C3 si los adeudos llevan IVA |

### 9.2 Captura, dentistas, clientes e inventario inicial

| Punto | SPEC o decisión | Archivos | Pruebas y semillas | Qué de lo construido lo contradice | Orden y dependencia |
|---|---|---|---|---|---|
| CAP-02 · Varias pruebas de resina | R-136 (5765), CA-136 (10068) | `API/ajustes/captura.js:22` (`maximo_por_trabajo`), `WEB/configuracion/capturaSecciones.js` (mínimo 1), `API/dominio/captura-pruebas.js` (`agregarPruebaCaptura`, `LIMITE_PRUEBAS`), `WEB/captura/PlanPruebasCaptura.jsx` | `captura-s31-pruebas.test.js` (ya repite la misma prueba con máximo 2), `captura-s34-rechazos`, `captura-216-pruebas-material`, `captura-pruebas` | Solo el mínimo del máximo, que es 1 en la validación y en la pantalla; ya se pueden planear varias en el mismo trabajo | **Construido** (rama feat/cap02-pruebas-resina): mínimo 2 en `API/ajustes/captura.js` y en la pantalla; prueba nueva en `captura-s31-pruebas.test.js`; sin migración |
| ARR-06 · Importar dentistas (hasta 2000) | Formato de §2 | Nuevo, sobre el patrón de `API/modulos/clientes-importacion.js` y `API/dominio/xlsx-seguro.js` (hoy fija la hoja «Clientes»); altas con `API/modulos/dentistas.js` `guardarDentista`; web como `WEB/configuracion/ImportarClientes.jsx`. Selectores que cargan a todos los dentistas: `dentistas.js` (193-217), `captura-ordenes.js` (84-92) con `CapturaOrdenPage.jsx:252`, `captura-usuarios-portal.js` (18-26), `tablero-ordenes.js:422` y vistas de `WEB/dentistas/` | `captura-s5-importar-clientes.test.js` como modelo, `tests/xlsx-seguro.test.mjs`, `dentistas.test.js`; semilla `020_clientes.js` (105-125). `010_base_erp.js:114` enciende `permitir_independientes` solo en desarrollo | No existe importación de dentistas; los selectores no paginan | **Importación construida** (rama feat/arr06-importar-dentistas: `API/modulos/dentistas-importacion.js`, `WEB/configuracion/ImportarDentistas.jsx`, `dentistas-importacion-arr06.test.js`, migración 221 con el comando `importarDentistas`). **Selectores construidos** (rama feat/arr06-selectores-dentistas): búsqueda en el servidor con `q` y `limit` (20 por defecto, 50 como tope) y lectura por `id` de lo ya guardado, con los mismos filtros de contexto, cliente, alcance de personal y `laboratory_id`; `GET /captura/dentistas` (Captura), `GET /dentistas/buscar` (módulo Dentistas) y `GET /captura/usuarios-portal/dentistas` (portal); componente `WEB/shared/SelectorBusqueda.jsx` con retardo de 250 ms, usado en Captura, alta rápida, invitaciones del portal y en `WEB/dentistas/` (notas, archivos, vínculos, alta de clínica, historial, estadísticas); `/captura/referencias`, `/dentistas/opciones` y `/usuarios-portal/opciones` ya no traen la lista de dentistas; prueba `captura-arr06-selectores.test.js`. **Falta:** los selectores de otras pantallas que leen `opciones.dentists` de otros endpoints (Órdenes, Producción, filtros, repetición de orden) y las pruebas de navegador de Captura, que contaban opciones del selector anterior. En la instalación real hay que encender `clientes.independientes.permitir_independientes` |
| ARR-05 · Existencias (corregido por N3: con lote, caducidad y costo) | D17, D18, AUD-22 | `API/modulos/inventarios/carga-inicial.js` (`validarCarga`, `cargarInventarioInicial`), `WEB/inventarios/CargaInicial.jsx` (CSV) | `test-erp/carga-inicial.test.js`; semillas de inventario | El libro de inventario exige lote (migración 006), caducidad (016) y costo (046) | N3 respondido «No» (§12): sin lote genérico ni migración; el libro sigue exigiendo lote, caducidad y costo. Solo falta Excel en vez de CSV con `xlsx-seguro.js` |
| ARR-08 · Datos fiscales del cliente | SPEC 226 y 10570: facturación fuera de alcance | Migración 021 (solo `legal_name`), `API/dominio/crm.js` | `captura-s5-importar-clientes`, `dentistas.test.js` | No existen RFC, régimen, código postal fiscal ni uso de CFDI | Con FIN-01. Migración nueva; espera el Excel |
| ARR-09 · Aviso de privacidad | Sin regla | No existe. Lugares: `WEB/auth/LoginGate.jsx`, «Crear mi cuenta» (`WEB/configuracion/Usuarios.jsx:105`) | Ninguna | Nada | Inovatech redacta el texto; el sistema lo muestra desde configuración sin valor de fábrica |
| ARR-03 · Órdenes en proceso | §1 | No existe carga de órdenes en proceso | Ninguna | Nada | Cerrado |
| CAP-12 · Sin aprobación de la clínica ni persona designada | Aviso inicial; R-229 (tabla), R-230 retirada, R-231 reescrita; P14, V-307, V-308 retiradas; V-310 con la casilla; T05/T07; CA-230 y CA-231; §10.17 | Migración nueva con el siguiente número libre (hoy 222): deja de usar `customer_portal_settings.clinic_approves_orders`, `budget_visibility` y `budget_user_id` (migración 104) y la función `capture_pending_clinic_approval` (124); ajusta `capture_save_policy`. Las tablas `order_clinic_approval_requests`, `_request_works` y `order_clinic_approvals` (124) conservan su historia: no reciben altas, no se borran. API: `modulos/captura-aprobacion-clinica.js` (`resolverAprobacionClinica`), `captura-aprobacion-historia.js`, `dominio/captura-aprobacion-*.js`, `captura-espera-clinica.js` y las ramas de «espera aprobación» en ciclo, órdenes, trabajos, acciones, cancelación, edición, cotización, presupuesto, duplicados y archivos; `order-access.js`, `orders.js` (124-152), `customer-access.js:62`, `modulos/captura-clientes.js` (76, 94-102). La regla del presupuesto (`dominio/captura-presupuesto-policy.js` 11-17) queda solo con la casilla (`customer_price_visibility_versions`, migración 212). Web: `AprobacionClinicaOrdenPanel.jsx`, `captura-aprobacion-ui.mjs`, `HistoriaAprobacionClinica.jsx`, `PoliticasCaptura.jsx` (21-23, 41-44), `configuracion/estructura.js:221` (`clientes.matriz.matriz_aprueba_ordenes`); `awaiting_clinic_approval` en acuse, cancelación y `CapturaOrdenPage.jsx`. Shared: `captura-textos-configuracion.mjs` (36-37, 44-45), `captura-estados.mjs` (4-5), `captura-limites.mjs:15`. Privilegios 124 y 143 | Semilla `semillas/020_clientes.js:141-143`. Se retiran o reescriben `captura-aprobacion-avisos`, `-historia`, `-integracion`, `captura-s2a-p12-p15`, `captura-presupuesto-policy`, `captura-s39-presupuesto-politica` (aislado), `captura-s2a-l17-l22-politicas`, `captura-s36-presupuestos`, `captura-portal-cotizacion`; en `tests/`, `captura-aprobacion-ui`, `captura-cierre5-g5d-acciones`, `captura-actores`, `captura-s34-textos`, `configuracion-formularios`, `captura-presupuesto-policy`; e2e `captura-alta-rapida-alcance`, `captura-ca240-lectura`, `captura-ca238-hilo`, `captura-duplicacion-portal`, `captura-s2a-l12-l16`, `captura-s4-precios-dentistas`. Unas 60 pruebas fijan `clinic_approves_orders:false`: se quita el campo | Todo el paso de aprobación de la clínica (migraciones 124 y 143) y la política `todos`/`designada` (104) | Ninguna; no comparte archivos con C1 ni ARR-06 salvo `captura-clientes.js` y la semilla 020 |

### 9.3 Compras y proveedores (Inventarios)

Las decisiones D-número son las de `production-board-v2/docs/ERP-INVENTARIOS-DECISIONES-ABIERTAS.md`.

| Punto | SPEC o decisión | Archivos | Pruebas y semillas | Qué de lo construido lo contradice | Orden y dependencia |
|---|---|---|---|---|---|
| Pedido con confirmación, factura previa y adjuntos de WhatsApp | D6, DEC-INV-12 | `API/modulos/inventarios/abastecimiento.js` (`enviarOrdenCompra` 748, «registro interno»), adjuntos de orden de compra en `API/modulos/inventarios.js` (20-32), `WEB/inventarios/OrdenesCompra.jsx` | `compras-evidencias`, `compras-aprobacion`; semilla `055_inventarios.js` | Faltan la confirmación del proveedor, la factura previa y «fue el mensajero por ella»; los adjuntos ya existen | Se construye ya; migración nueva |
| Pedido contra recibido | D21 | `abastecimiento.js` `recibirOrdenCompra` (819); `received_qty` (migración 026) | `nucleo-recepcion`, `inventarios` | Casi cubierto (estado parcial); falta la vista de lo que no ha llegado | Se construye ya; sin migración |
| Segmento del proveedor y días habituales (COM-01) | D22 | `inventory_suppliers` (026) ya tiene `lead_time_days`; `abastecimiento.js` (234-268), `WEB/inventarios/Proveedores.jsx` | Semilla `055_inventarios.js` | Falta el segmento | Antes de la alarma. Migración nueva; datos del Excel COM-01 |
| Alarma por retraso | `API/avisos-catalogo.js:65` | `abastecimiento.js`, `avisos-catalogo.js`; la orden ya tiene `expected_date` | `avisos-compras`, `avisos-oc-anteriores` | No existe | Después del segmento y los días |
| Precio del proveedor con fecha de inicio | Cotizaciones con `valid_until` (026) | `abastecimiento.js` (672) | `compras-costos`, `cxp-precios` | No hay precio con fecha de inicio; puede tocar D11 (costeo) [inf] | Después del segmento |
| Materiales de emergencia (COM-02) | Ninguna | Nuevo; `inventory_suppliers` | Ninguna | Nada | Con compras extraordinarias; espera COM-02 |
| Compras ordinarias y extraordinarias (COM-03) | Ninguna | `abastecimiento.js` (solicitudes 287-429, órdenes 462-819), `API/ajustes/inventarios.js:62` | `compras-eleccion` | No existe tipo ni responsable | Espera COM-03 para el criterio; sin monto de fábrica |
| Aprobaciones solo de los directores | D6; política `aprobador_distinto` | `abastecimiento.js` `aprobarOrdenCompra` (714, permiso `inventario.aprobar_compras`), `API/roles-propuestos.js` | `compras-aprobacion`, `avisos-oc-por-aprobar` | No hay suplentes ni delegación (correcto). No existen roles de director 1 y 2 | Configuración de roles; espera N5 |
| Devoluciones y descuento sobre factura | D16, D21 (opción 3), D10 | `supplier_invoices` (migración 034, `amount>0`), `API/modulos/finanzas-cxp.js`, `API/dominio/finanzas-cxp.js`, `inventarios/correcciones.js:141`. Ojo: `/devoluciones` de `operaciones.js:391` es de producción, no al proveedor | `cxp-excedente-*`, `cxp-tres-vias`, `correccion-oc-consumos` | No hay nota de crédito ni devolución al proveedor | Después de D16 y D21; migración nueva |
| Cuentas por pagar | Existe | `finanzas-cxp.js`, `WEB/.../ComprasCxP.jsx` | `cxp-*`; semilla `095_finanzas_cxp.js` | La factura exige orden de compra | Ver la fila siguiente |
| Compras que no son de producción | Ninguna | La orden exige artículo y almacén; la factura exige orden | Ninguna | El mobiliario no cabe en el modelo | Espera N7 |
| Nada se hace en otro taller | D24, DEC-INV-10 | No hay maquila. Solo `API/modulos/equipos.js:38` (`servicio_externo` en mantenimiento) y `semillas/060_equipos.js` | `equipos` [inf] | El mantenimiento externo de equipos | Espera N6 |

### 9.4 Logística, accesos, archivos y respaldos

| Punto | SPEC o decisión | Archivos | Pruebas y semillas | Qué de lo construido lo contradice | Orden y dependencia |
|---|---|---|---|---|---|
| Cobro en efectivo del mensajero con doble registro (§6) | AUD-02, AUD-108; HR-1 | Ya existe la Caja: `logistics_cash_custody` y `logistics_cash_events` con `guard_logistics_cash` (migraciones 028 y 073); `API/modulos/logistica/comandos-caja.js` (`registrarEfectivo`, `entregarEfectivo`, `recibirEfectivo`, `conciliarEfectivo`, `reabrirConciliacionEfectivo`); cobro al entregar en `comandos-salida.js` (724-806); avisos en `API/avisos-catalogo.js` (92-95); `WEB/logistica/Caja.jsx`, `Mensajero.jsx:97` | `logistica.test.js`, `finanzas-efectivo-conciliado`, `avisos-conciliacion-reabierta`, `auditoria-importes`, `captura-s33-cotejo`; semillas `065_logistica.js`, mensajeros en `010_base_erp.js` | Es una cadena Logística → Caja → Finanzas, no dos registros independientes; el mensajero no tiene cuenta; el aviso va a `logistica.caja` y `finanzas.cobranza`, no a los directores | Espera N4 y N5. Migración nueva; se reutiliza la conciliación |
| Solo el director 1 da de alta y retira usuarios | AUD-18 | Permiso protegido `configuracion.usuarios`: `API/modulos/configuracion.js` (28-37, `cambiarEstadoUsuario`, `asignarRol`, `invitarUsuario`, `cancelarInvitacion`, `definirRol`); `API/instalar.js:66` lo da a un solo administrador; `WEB/configuracion/Usuarios.jsx` | `alta-invitacion`, `configuracion`, `captura-usuarios-portal`, `captura-ca240-cuatro-usuarios`, `captura-permisos-catalogo` | Nada: hoy solo lo tiene el administrador inicial | Configuración: el director 1 es ese administrador. Espera N5 (¿también el director 2?) |
| ACC-01 · Permisos por puesto | DEC-5, AUD-03, AUD-21, AUD-23, AUD-107 | `API/roles-propuestos.js` (9 roles «propuesta»), `API/instalar.js`, `semillas/010_base_erp.js`, `definirRol` | `configuracion`, `captura-permisos-catalogo`, `captura-permisos-dto-contextos`, `semilla-recorridos` | No hay roles por puesto real | Espera el archivo de políticas laborales |
| ACC-02 · Archivos históricos | Decisión del 2026-10-22 (70 MiB) | Código ya en 70 MiB: `API/dominio/almacenamiento-archivos.js:9`, `API/modulos/archivos.js:21`, migración 214. Entidades a las que se liga un archivo: orden, cliente, dentista, unidad, envío, recolección, pago, destajo, equipos, inventarios, cuentas por pagar | `archivos-almacenamiento`, `archivos-disco`, `captura-s31-archivos` | La SPEC sigue en 60 MiB: R-145, DEC-CAP-61, V-205, CA-145 (líneas 208, 1077, 5941, 8708, 9006, 9207, 10082 y más), `PLAN-CONSTRUCCION-CAPTURA-ORDEN.md` (145, 233, 393), `CONCILIACION-CAPTURA-ORDEN.md:181`; revisar `API/ajustes/base.js:95` y la migración 098 | Alinear la SPEC a 70 MiB se hace ya. La carga masiva espera los archivos |
| Respaldos automáticos | AUD-17 (`docs/ERP-PRODUCCION.md` 229-238) | Solo locales y manuales: `dev/erp/respaldo.mjs`, `restaurar.mjs`, `dev/erp/archivos/` (ensayo de restauración); `docs/ERP-ARCHIVOS-RECUPERACION.md`, `docs/ERP-AWS-VALIDACION-PENDIENTE.md` | Las de `dev/erp/archivos/` | No hay respaldo programado ni simulacro registrado, aunque AUD-17 los exige | Espera la autorización de David (tarea programada o servicio de pago) y el destino final |

### 9.5 Pago a técnicos y retrabajos

| Punto | SPEC o decisión | Archivos | Pruebas y semillas | Qué de lo construido lo contradice | Orden y dependencia |
|---|---|---|---|---|---|
| Esquema por técnico (sueldo base con fecha de fin, destajo, destajo con bono) | DEC-3 | `staff_members` (migración 019) sin datos de pago; `API/dominio/destajo.js`; `API/ajustes/destajo.js` (`destajo.reglas_empleado`); `WEB/.../NominaProductiva.jsx`, `WEB/configuracion/estructura.js` (399-456) | `destajo.test.js`, `nomina-cuatro-ojos.test.js`; semilla `050_destajo.js` | No hay esquema por técnico; el bono de hoy es la marca `bono_calidad` (`API/modulos/destajo.js:43`) | **Primero del bloque.** Migración nueva; montos del desglose ARR-10 |
| Salario de garantía | Ninguna | Nuevo, en el cálculo del periodo (`destajo.js` `calcularPeriodo` 405) | Ninguna | Nada | Después del esquema |
| ARR-10 · Importar tarifas | `vigenteA` (`API/dominio/destajo.js:69`) | Patrón de `clientes-importacion.js`, `xlsx-seguro.js`, `inventarios/carga-inicial.js` | Semilla `050_destajo.js` (tarifas de ejemplo; `instalar.js` no siembra destajo) | La tarifa se busca por estación, línea y nodo, no por estación y tipo de trabajo; la línea se llama `implanto` | Espera el desglose ARR-10 y PAG-01 |
| Reparto 50/50 por enfermedad | Ninguna | Nuevo sobre `piecework_participations` y sus versiones (migración 025) | Ninguna | Nada | Después del esquema |
| Retrabajo ligado al técnico y reporte | DEC-3 | `reworks` (migración 023: `assigned_staff_id` es quien lo rehace, no quien se equivocó), `API/modulos/calidad.js` `leerRetrabajos` (73), `API/dominio/inteligencia-kpis.js:67`; `API/ajustes/destajo.js:72` deja pendiente la imputación | `consultas-calidad`, `calidad-entrega` | No se sabe quién generó el retrabajo | Se construye ya; migración nueva. Antes de C7 y C8 |
| Aprobación de nómina solo por los directores | Política `separar_aprobacion_y_pago` | `API/dominio/destajo.js` `aprobarPeriodo` (525); permisos `nomina.aprobar` y `nomina.pagar` | `nomina-cuatro-ojos.test.js` | El rol Dirección tiene aprobar y pagar a la vez [inf] | Configuración de roles; espera N5 |
| Tarifa vigente y periodo cerrado | Propuesta de §7, sin OK | `destajo.js` `abrirPeriodo` (266), `elegibles` (118), `calcularPeriodo` (405) | `destajo-correcciones.test.js` | Ya funciona como la propuesta: la tarifa es la del día del trabajo y lo tardío entra al siguiente periodo abierto | Sin código; espera el OK |
| Turnos | Ninguna | `API/ajustes/base.js:58` (`produccion.capacidad`, turno por estación), `semillas/010_base_erp.js` (122-130, `jornada_horas: 8`), `Capacidad.jsx` | Semilla `010_base_erp.js` | El turno es por estación, no por técnico; las 8 horas no coinciden con turnos de 9.5 horas de trabajo | Espera N9 |
| C7 · 30% al trabajador | DEC-3: «las repeticiones se pagan completas aunque el error sea propio» | `API/ajustes/destajo.js` (`destajo.ajustes`), `destajo.js` `CONDICIONES` | Semilla `050_destajo.js`: las penalizaciones de ejemplo (15% y 10%) se quitaron por N8 (§12, 2026-11-09; rama feat/n8-sin-penalizaciones) | DEC-3 dice lo contrario que C7 | Espera C7 |
| C8 · Retrabajo 100% o 30% al cliente | Ninguna | Ya existe la repetición con trato configurable: migración 121, `API/dominio/captura-repeticion.js`, `shared/captura-casos.mjs` (`resolverTratoRepeticion` 24-33), `API/ajustes/captura.js:23` (`ordenes.repeticion`) | `captura-repeticion`, `captura-s37-repeticion`, `captura-s44-repeticion`, `captura-s44-metrica-calidad` | El trato «descuento» ya admite 100% o 30% por motivo, sin valor de fábrica | Espera C8; luego es configuración más una regla pequeña |
| C9 · Vacaciones | — | Nuevo, sobre `staff_members` | Ninguna | Nada | Espera C9 |

## 10. Para confirmar con David

**Interpretaciones** de §3 que se escribieron sin que David las dijera:

- **I-1 (C2):** el adeudo se revisa al cotizar y otra vez al registrar el pago anticipado.
- **I-2 (C4):** «ingresado» quiere decir «aceptado por el laboratorio». Choca con que el cargo nace al pasar a producción:
  el cobro mensual juntaría órdenes que todavía no tienen cargo.
- **I-3 (C5):** el 10% también sustituye el descuento manual por línea (DP6); ~~el recargo de urgencia se queda~~ (retirado con la urgencia, David 2026-12-06).

**Preguntas de David del artefacto de Captura**, ya decididas (2026-11-09; están en §1): CAP-11 espera a la ayuda
escrita y CAP-12 deja solo la casilla «Mis dentistas ven los precios».

**Decisiones nuevas** que salieron al hacer el mapa:

| # | Pregunta | Por qué |
|---|---|---|
| N1 | Si se quitan los segmentos, ¿la urgencia queda solo con la casilla «Urgencia por cliente»? | **Decisión (David, 2026-11-09): «Solo casilla por cliente».** La urgencia queda solo con la casilla «Urgencia por cliente» de Configuración (`urgent_allowed`). Se retiran `captura.urgencia.segmentos_permiten` y `urgenciaPorSegmento`. Los clientes que hoy son Premium no la heredan: el laboratorio la marca a mano. **Sustituida (David, 2026-12-06): «quita la urgencia por completo»; ya no hay casilla ni urgencia (migración 257).** |
| N2 | ¿El 10% se descuenta en la cotización o con una nota de crédito? ¿A qué orden se aplica un anticipo? ¿Dónde se guarda el IVA? | El cargo se congela al pasar a producción, pero el anticipo y la forma de pago se conocen después, y hoy el anticipo no está ligado a ninguna orden. |
| N3 | Para cargar existencias solo con cantidades, ¿se acepta un lote genérico por artículo, sin caducidad ni costo? | El inventario exige lote, caducidad y costo (D17, D18). |
| N4 | ¿El mensajero tendrá cuenta en el sistema, o su registro lo captura otra persona con el folio del recibo? | El doble registro necesita dos personas distintas y hoy el mensajero no tiene usuario. |
| N5 | ¿El director 2 también da de alta usuarios? ¿Se crean los puestos director, asistente de dirección y jefa de producción como roles? | Muchos puntos dicen «solo los directores» y esos roles no existen. |
| N6 | El mantenimiento de equipos con un servicio externo, ¿se oculta o se queda? | «Nada se hace afuera» habla de trabajos dentales; el mantenimiento de equipos podría ser otra cosa. |
| N7 | ¿Cómo se registra una compra de mobiliario u operativa? | Hoy toda compra exige artículo del almacén y toda factura exige orden de compra. |
| N8 | Las penalizaciones automáticas de ejemplo (15% por retrabajo, 10% por no conformidad), ¿se quitan de las semillas? | Contradicen C7 y DEC-3. No llegan a la instalación real, pero sí al portal. |
| N9 | Los turnos, ¿se guardan por técnico? | Hoy hay un turno por estación y jornada de 8 horas; el laboratorio tiene dos turnos de 9.5 horas de trabajo. |

## 11. Datos de ejemplo, portal y Railway

- Las semillas (`API/semillas/020_clientes.js`, `050_destajo.js`, `010_base_erp.js`) cambian con C1, C5 y N8. El portal
  local corre con semillas, así que al llevar esos cambios se reinstala su base: antes se avisa a David qué se pierde y
  se respalda (regla del 2026-10-30).
- Railway sigue la decisión E3: al llevar la captura nueva se reinstala su base. Eso requiere el OK de David.
- `_privado/portal-local` solo crea la lista `GENERAL`; no trae segmentos ni descuentos.
- `API/instalar.js` no siembra segmentos ni destajo: la instalación real ya arranca sin esos ejemplos.

## 12. Respuestas de David del 2026-11-09 (tarde) a §10 y a C6–C9

Prevalecen sobre §3, §9 y §10 donde los contradigan. Cada cambio de código que se haga por ellas cita «§12, 2026-11-09».

| # | Respuesta de David | Qué queda decidido |
|---|---|---|
| I-1 (C2) | «Sí» | El adeudo se revisa al cotizar y otra vez al registrar el pago anticipado. |
| I-2 (C4) | «Solo son dos dentistas a los que se les hace cobro mensual por exceder trabajo que rebasan los 45,000 mensuales. ¿Se puede manejar desde Configuración?» | Sí: el cobro mensual se maneja por cliente desde Configuración (casilla por cliente, como «Urgencia por cliente»). El laboratorio la enciende para esos clientes; los $45 000 al mes son su criterio para elegirlos y se muestran como referencia, sin valor de fábrica ni cálculo automático. Por construir con C4. |
| I-3 (C5) | «Sí y sí» | El 10% sustituye también el descuento manual por línea (DP6). ~~El recargo de urgencia se queda.~~ Retirado con la urgencia (David, 2026-12-06). |
| N2 | «Se descuenta en la cotización. El anticipo se aplica a la orden que lo paga. El IVA se debe guardar en la orden al salvarse como pago con transferencia.» | El 10% es una línea o ajuste de la cotización, no nota de crédito. El anticipo queda ligado a la orden que paga. Con pago por transferencia, el IVA se guarda en la orden. |
| N3 | «No» | No hay lote genérico: la carga inicial de existencias (ARR-05) lleva lote, caducidad y costo por artículo, como exigen D17 y D18. |
| N4 | «Tendrá cuenta en el sistema» | El mensajero tiene usuario propio y registra su parte del doble registro. |
| N5 | «Sí» | El director 2 también da de alta usuarios. Se crean los roles director, asistente de dirección y jefa de producción. |
| N6 | «No hay mantenimiento de equipos con externos, todo es con el distribuidor o fabricante.» | El mantenimiento de equipos se registra con el distribuidor o fabricante del equipo; no hay otro servicio externo. |
| N7 | «Crea dentro del almacén el lugar donde vivirán las compras de mobiliario.» | Las compras de mobiliario u operativas entran a una ubicación propia dentro del almacén. |
| N8 | «Quítalos» | Se quitan de las semillas las penalizaciones automáticas de ejemplo (15% por retrabajo, 10% por no conformidad). **Hecho** (rama feat/n8-sin-penalizaciones). |
| N9 | «Respeta los turnos de 8.5 horas porque se da 1 hora de comida para los trabajadores» | Dos turnos de 9.5 horas con 1 hora de comida: 8.5 horas de trabajo efectivo por turno. [I] El turno se asigna por técnico. |
| C6 | «Sí» | La lista de precios de los técnicos es una lista propia de cliente (`customer_profiles.price_list_id`), sin segmentos. **(Sustituido el 2026-12-10, C-5: se retira C6, no hay lista propia de técnicos ni de ningún cliente; ver `DECISIONES-DISCREPANCIAS-SPEC.md`)** |
| C7 | «Déjalo con el 30% de descuento» | Se descuenta el 30% al trabajador que generó el retrabajo. |
| C8 | «Lo decide el área de calidad y sale de lo que se guardó en la orden como costo del trabajo(s)» | Calidad decide si el retrabajo no fue culpa del laboratorio. El 30% se calcula sobre el importe guardado en la orden por esos trabajos. |
| C9 | «Déjalo así, nosotros solo cumplimos órdenes, no es nuestra empresa» | Una semana de vacaciones pagadas, como dijo el laboratorio. El aviso de la Ley Federal del Trabajo queda registrado en §3. |
| ARR-06 | «Corrige» | El ejemplo de dentistas del artefacto «Entregas del laboratorio» pasa a una sola clínica por dentista (DP30). |
| CAP-12 | «Ya, te autorizo a hacerla» | Se construye CAP-12 (§9.2): migración 222, sobre dev después de C1. |
| dev → main | «Sí» | dev pasó a main (PR #138, 1a5c837). Railway (migraciones 216–219 y E3) espera OK aparte. |

### Decisiones de David del 2026-11-10

Prevalecen sobre lo anterior donde lo contradigan; los detalles y su orden de trabajo están en §4 (pasos 9 a 18) y en `DECISIONES-RESPUESTAS-LABORATORIO-20261030.md` §4 y §7.

- CAP-01: la fecha compromiso se recorre los días que el trabajo estuvo en prueba (cambia la SPEC y el código).
- CAP-03: «Aceptar y pasar a producción» manda siempre la orden completa.
- CAP-07: Dirección puede cambiar la política de nómina desde el sistema (AUD-23 deja de aplicar).
- CAP-10: basta la casilla de urgencia (N1); la fecha no se adelanta. **Sustituida (David, 2026-12-06): sin urgencia; la fecha tampoco se adelanta.**
- PRO-01 (motor): rutas alternas (PRO-57); no se cambia el motor.
- PRO-01 / PRO-33: se quita «Guarda acetato» del catálogo. **(Sustituido el 2026-12-17: la lista de precios 2026 del laboratorio trae guardas y David decidió darlas de alta; ver `DECISIONES-DISCREPANCIAS-SPEC.md`)**
- PRO-08: plazos de 5/7/10 días; se ajusta la semilla.
- Piloto del escáner: al final, aparte del piloto de Diseño (HR-5).
- D16: las devoluciones a proveedor existen; el proveedor descuenta sobre la factura (manda §5 de este documento).
- PLA-01..12 con rol laboratorio: se toman como respuestas de David; punto cerrado.
- PLA-02 / PLA-03: se retira el código del descuento de dentista (PR #135).
- Proveedor de timbrado CFDI (ARR-07 / FIN-02): después; aún no decide.
- Respaldos automáticos: autorizados.
- LOG-03 + LOG-04: se unen en una sola pregunta («a dónde van las devoluciones»); quién corrige un envío en ruta sigue abierto.
- Alta de usuarios: **corrige N5** de la tabla de arriba. La da solo el director 1; el director 2 no. Sustituida por D7 (David, 2026-11-27): el director 2 también administra usuarios.

Correcciones a este documento: solo N5. A C1–C9 no se corrigió nada (ninguna).
- C10 (COB-04 a): «No debe deber NADA». Para el 10 % el cliente no puede tener ningún saldo pendiente, vencido o no (precisa C2).

### PRO-33 · Lo que ya tenemos de las hojas del laboratorio (2026-11-10)

Fuente: «Flujos de producción del laboratorio» (https://claude.ai/artifact/238e0367-673c-4ea3-b112-9a2fae95fdfb), transcripción de las 6 hojas manuscritas fotografiadas el 2026-11-03, y la lista de precios (`DECISIONES-RESPUESTAS-LABORATORIO-20261030.md` §6). Las hojas traen el flujo, paso por paso, de zirconio y disilicato (monolítico y estratificado), metal-porcelana (prueba de metal, luego color y terminado), metal-cerámico y NPG (incrustaciones por colado y coronas por impresión de metal), cerómero, sobre implante (la única con tiempos aproximados), removibles (prueba de esqueleto, luego área de placas) y placas (rodillos, dientes y terminado).

| Producto que pregunta PRO-33 | Lo que ya dicen las hojas | Lo que falta |
|---|---|---|
| Carilla de porcelana | Nada. | Confirmar si sigue el flujo de disilicato (a). |
| Inlay | Solo las incrustaciones de metal (colado), en la hoja de metal-cerámico y NPG. | Confirmar si el de cerámica o resina sigue el de disilicato (b). |
| Prótesis totales y parciales | La hoja de «Placas» (rodillos, dientes, terminado) parece ser su flujo; la lista de precios llama «placa total» a la prótesis total. | Confirmar que siguen el de «Placas» (c). |
| Flexibles y rebases | Nada. | Su flujo (d). |
| Encerado y diseño diagnóstico | Nada; el encerado para prótesis solo aparece en la lista de precios. | Si tienen flujo propio o van dentro del trabajo principal (e). |

Para completar la respuesta esperamos las respuestas del cuestionario de Producción (https://claude.ai/artifact/PpfJ2138kTs9q7azifWX66, pregunta PRO-33).

### Respuestas del laboratorio del 2026-11-10 (seguimiento en Arranque)

Contestadas en el cuestionario de Arranque el 2026-11-10 (rol laboratorio).

| Pregunta | Respuesta | Qué se hace | Estado |
|---|---|---|---|
| COB-04 · 10 % por pago anticipado | Opción A. Incisos: (a) «Sin ningún saldo pendiente»; (b) «Orden completa». | (b) queda decidido: para tener el 10 % el pago anticipado cubre la orden completa; un anticipo parcial no da el descuento. (a) chocaba con la opción marcada (C10); David, 2026-11-10: «No debe deber NADA», sin ningún saldo pendiente. | por construir con C2 |
| ACC-05 · Qué hace cada puesto | Opción A (la propuesta); incisos sin texto. | Director 2 con el rol Dirección; asistente de dirección con Finanzas más Atención a clientes; jefa de producción con Coordinación de producción; mensajero con Logística, solo con sus envíos y los cobros que registra. Dar de alta usuarios sigue siendo solo del director 1 (2026-11-10). Sustituida por D7 (David, 2026-11-27): el director 2 también administra usuarios. | por construir con N4/N5 |

### Decisiones de David del 2026-11-10 (noche) sobre el 10 % por pago anticipado (C2)

Prevalecen sobre C2, ARR-02 («solo odontólogos») y §9.1 donde los contradigan. Cada cambio cita «C2, 2026-11-10 noche».

| Tema | Respuesta de David | Qué queda decidido |
|---|---|---|
| Hasta cuándo es «anticipado» | Antes de pasar a producción. | El pago completo, ligado a la orden, se registra antes de «Aceptar y pasar a producción». Al pasar, si cubre el total ya con el descuento y el cliente no debe nada, el cargo nace con el descuento; si no, nace sin él, el pago se aplica igual a esa orden y la pantalla dice por qué. |
| Quién recibe el 10 % | «El cliente técnico es un técnico por cuenta propia que tiene su propio laboratorio pero que busca a Inovatech para determinados trabajos que él no hace. Se debe crear este perfil de cliente y que también sea sujeto al 10 %.» | Se crea el tipo de cliente «Técnico», junto a dentista independiente y clínica. Los tres tipos pueden recibir el 10 % (precisa «solo odontólogos» de ARR-02). Al dar de alta al técnico se crea también su ficha de doctor con el mismo nombre, como con el dentista independiente; sus órdenes van a su nombre y puede tener lista de precios propia (C6). **Reemplazada por «Decisiones de David del 2026-11-27» (§ final): no hay tipo «Técnico»; el técnico es un dentista más.** |
| Quién lo aplica | «Quien tiene la facultad de saber si van a pagar por anticipado es la recepcionista: a ella le pagan en efectivo por anticipado o le mandan la transferencia en el momento. Ella habilita o no el pago, y el candado es de Caja, que valida que el dinero que recibe de recepción esté ligado a la orden a la que se le hizo el 10 %.» | No hay interruptor general. La recepcionista registra el pago anticipado de la orden y decide si aplica el 10 %. Caja valida después que ese dinero llegó y está ligado a esa orden. |
| Si Caja aún no valida al pasar a producción | Pasa con el 10 %. | La orden pasa a producción con el descuento y Caja valida después. Si Caja rechaza el dinero, el pago se reversa, la orden queda con saldo pendiente y el aviso va a los dos directores. |
| Dónde vive el porcentaje | Dato en Configuración. | El laboratorio escribe el porcentaje en Configuración, sin valor de fábrica en la instalación real y con el recuadro de que nada viene precargado. Vacío = la recepcionista no puede aplicarlo. La semilla de desarrollo lo trae en 10. |
| Ajuste por línea en la cotización | Solo ajuste «+». | Junto con el descuento manual por línea (C5) se retira el ajuste «−»: ningún precio baja por línea, y el 10 % por pago anticipado es la única rebaja. Se queda el ajuste «+» (cobrar más por algo extra), con su motivo escrito. Lo ya cotizado conserva sus montos guardados. |
| Aviso de anticipo rechazado (2026-11-10, opción 1) | Se queda como está construido. | De fábrica el aviso `finanzas.anticipo_rechazado` va a quien tiene `finanzas.reversar` y se puede cambiar en Configuración › Avisos. Cuando existan los roles de director (N5, ACC-05) irá a ese rol. |

#### Qué quedó construido (C2, 2026-11-10 noche)

- **Porcentaje:** ajuste `comercial.pago_anticipado` `{pct}` en Configuración › Precios › Pago anticipado, con el recuadro de que nada viene precargado. Sin valor, la pantalla dice «no está configurado» y no se puede registrar el anticipo. Semilla de desarrollo: 10.
- **Al cotizar:** la cotización muestra «10 % por pago anticipado» con el descuento y el total, o el motivo de que no aplique: el cliente tiene saldo pendiente (vencido o no), la orden ya pasó a producción, está cancelada o entregada, no tiene cotización completa o Caja rechazó el anticipo.
- **Al registrar el anticipo** (recepción, permiso de pago manual): se vuelve a revisar que el cliente no deba nada y que la cotización sea la vigente; el monto debe ser exacto, la orden completa ya con el descuento. El pago queda ligado a la orden (no se aplica a otras) y Caja recibe el aviso `finanzas.anticipo_por_validar`.
- **Al pasar a producción:** si hay anticipo no rechazado, el cargo nace con el descuento y el pago se aplica primero a esa orden, aunque Caja aún no valide.
- **Caja** (Logística › Caja, «Anticipos por validar»): valida o rechaza con motivo. Rechazar reversa el pago; antes de producción la orden pierde el 10 %; después, el cargo conserva el monto con descuento y queda con saldo pendiente.
- **Cliente técnico:** cuenta propia con la casilla «Es técnico con laboratorio propio» (`customer_profiles.is_technician`); su ficha de doctor lleva el mismo nombre. No es un tipo nuevo de cuenta. **Reemplazada por «Decisiones de David del 2026-11-27» (§ final): la casilla `is_technician` se borró (migración 232).**
- **Para que David lo sepa:** (a) si Caja rechaza después de producción, el cargo no se recalcula sin el 10 %: queda el saldo pendiente; (b) si la cotización cambia después de registrar el anticipo: si baja, el cargo nace con el 10 % sobre el total nuevo y el sobrante del pago queda ligado a esa orden (no se aplica a otras); si sube y el pago ya no cubre, el cargo nace sin el 10 % y el pago se aplica igual a la orden; (c) la importación de Excel y los tableros de inteligencia aún no distinguen al técnico.

### Decisiones de David del 2026-11-19 sobre grupos de pago (C11)

Sustituyen en esa parte a C5 (el descuento ya no se gana solo con pronto pago), son una excepción a ARR-02 («solo si no
tienen adeudo») y a C10 («No debe deber NADA») para el grupo «Volumen», y completan C4 y COB-02. Cada cambio cita «C11,
2026-11-19». Nada está construido: decidido el 2026-11-19, por construir.

**Texto aprobado por David el 2026-11-22**, completo, incluidas estas cinco filas: rige para las órdenes que pasen a producción
después de asignar el grupo; los días de crédito se confirman al asignar; sin anticipo de pronto pago para «Volumen»; el
descuento se ve en el portal; Dirección y Administración asignan ambos grupos con un mismo permiso. Sigue sin construirse.

| Tema | Respuesta de David | Qué queda decidido |
|---|---|---|
| Regla general | No cambia. | Cualquier cliente, clínica o doctor, paga precio de lista. Con pronto pago (pago completo antes de producción y sin adeudo) recibe el descuento configurado (C2, 2026-11-10 noche). |
| Grupos de pago | Asignados en Configuración. | Dirección o Administración eligen, de entre todas las clínicas y doctores, a qué grupo agregan a cada cliente. **Volumen:** cobro mensual y descuento fijo en todos sus trabajos, aunque tenga adeudo; mismo % (`comercial.pago_anticipado`) y mismo cálculo que el pronto pago; sin % configurado no hay descuento. **Pago semanal:** paga cada semana, sin descuento fijo. **Sin grupo** (lo normal): la regla general. |
| Un solo grupo | Un cliente está en un solo grupo a la vez. | Un doctor de pago semanal no tiene descuento fijo; solo lo obtiene si lo pasan al grupo «Volumen». Para el pago semanal el pronto pago no cambia: solo si paga completo antes de producción y no debe nada. |
| Quiénes son hoy | Clientes reales que da de alta el laboratorio. | «Volumen»: las dos clínicas de cobro mensual de C4 e I-2 (ahí aparecen como «dos dentistas»). «Pago semanal»: los dos doctores de COB-02. No son DOC-03, DOC-04 ni DOC-22 del oráculo. |
| Permiso y rastro | Permiso propio. | Para asignar grupos; de fábrica Dirección y Administración. No hay rol supervisor; los demás roles no cambian. Cada alta, cambio de grupo o baja queda en bitácora con quién, cuándo y motivo, y genera un aviso a quienes tienen el permiso de asignar grupos (de fábrica Dirección y Administración). |
| Recepción | Nunca dos descuentos. | Para un cliente del grupo «Volumen», Recepción no ve el cuadro de pronto pago. |
| Facultad de Recepción | Se queda delegada. | Administración da `payments.manual.record` a cada recepcionista desde Configuración. Es un paso obligatorio del arranque del laboratorio. No se cambian los roles de fábrica. |
| Desde qué órdenes | Las que pasen a producción después. | Rige para las órdenes que pasen a producción después del alta o del cambio de grupo; al dar de baja o cambiar, los cargos ya nacidos se quedan como están. |
| Nombre | No reutilizar «segmento de precio». | Ni el término ni las tablas o ajustes de segmentos que retiró C1. Confirmado por David (2026-11-19): concepto «Grupo de pago»; vista Configuración › Clientes › «Grupos de pago»; grupos «Volumen: cobro mensual y descuento fijo» y «Pago semanal». |
| Días de crédito | Ni el plazo del grupo ni ajustarlo aparte. | Al agregar a un cliente o cambiarlo de grupo, la misma pantalla muestra sus días de crédito (`customer_profiles.credit_days`, ya existe) y exige confirmarlos o cambiarlos antes de guardar. Sin valor de fábrica y sin plazo fijado por el grupo. |
| Anticipo en «Volumen» | Nunca dos descuentos. | Registrar un anticipo de pronto pago para un cliente del grupo «Volumen» responde 409. |
| Portal | El descuento se ve. | Quienes hoy ven precios en el portal (administrador de la clínica y dentista independiente) ven el descuento, su etiqueta y el total con descuento, en pronto pago y en «Volumen». Parte de la construcción. |

En la SPEC: R-253 (nueva), R-251, R-119, R-252, aviso inicial, glosario y CA-253, marcados «decidido el 2026-11-19, por
construir».

## Decisiones de David del 2026-11-27

Retiro de los segmentos, del descuento del dentista y del tipo de cliente «técnico». Reemplazan lo marcado arriba (C1, C5, C6, COB-03 y las líneas del «Técnico»).

| # | Decisión | Qué se hizo |
|---|---|---|
| D1 | Se borran por completo los segmentos de cliente y el descuento del dentista, de la base y del código. | Migración 231: tablas `customer_segments` y `customer_segment_scopes`; columnas `customer_profiles.segment_id`, `dentist_profiles.discount_pct`, los campos de segmento y de descuento del dentista en `order_quotes` y `order_quote_works`; la cotización, la hoja de producción y la impresión ya no los leen. Un precio histórico con origen «segmento» se muestra «sin precio». No se tocan el 10 % por pago anticipado, el descuento de la orden (`order_admin.discount_pct`) ni el de las repeticiones. |
| D2 | El técnico por cuenta propia ya no se distingue del dentista. | Migración 232: se borra `customer_profiles.is_technician` y todo su uso (casilla, etiqueta «(técnico)», tipo de cliente). No cambia el personal técnico del laboratorio (producción, pago por pieza, C9) ni la clasificación A/B/C del dentista. C6 y COB-03 quedan sin lista de precios ni tipo «técnico»: el técnico es un dentista más. |
| D3 | CAP-04: el instalador carga los valores iniciales de `clientes.estados`, `clientes.transiciones` y `finanzas.credito`. | `apps/api/src/ajustes-fabrica.js` guarda los valores; `instalar.js` los carga con el mismo patrón que `accesos.politica`, con el motivo «Valores iniciales CAP-04 (David, 2026-11-27); editables en Configuración». |
| D4 | La clave interna `inactivo` se conserva; en pantalla se dice «Baja». | Etiquetas cambiadas en dentistas, inteligencia y configuración. |
| D5 | «Quita precio viejo de segmento»: si una cotización arrastra un precio conservado cuya línea anterior tenía origen `segmento` o `segmento_excepcion`, ese precio se descarta; la línea queda sin precio y la orden se puede recotizar. Nunca se rechaza todo el guardado por esto ni se inventa otro precio. | `captura-cotizacion-registro.js` y `captura-cotizacion.js` descartan el precio y avisan con `PRECIO_SEGMENTO_RETIRADO`; prueba `captura-cotizacion-segmento-historico.test.js`. El CHECK de `price_origin` conserva los valores (historia). Fuente: David, 2026-11-27. |
| D6 | CAP-07 (decidido 2026-11-10, reafirmado 2026-11-27): Dirección cambia la política de nómina. AUD-23 deja de aplicar a Dirección. | `roles-propuestos.js`: Dirección ya no excluye `nomina.politica`. `finanzas.politica_pagos_manuales` (AUD-107) no se toca: queda como pregunta para David. Fuente: David, 2026-11-27. |
| D7 | El director 2 también administra usuarios (antes «solo el director 1»). | `configuracion.usuarios` se concede directo a personas, no por rol: no cambia ningún rol ni `instalar.js`. Fuente: David, 2026-11-27. |
