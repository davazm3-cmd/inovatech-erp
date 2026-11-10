# Decisiones para cerrar Captura

Fecha: 2026-10-21

Estado de la matriz ([conciliación](../specs/CONCILIACION-CAPTURA-ORDEN.md)): 197 de 244 criterios están verificados, 44
están parciales, 2 pendientes (CA-000 y CA-212b) y 1 es externo (CA-143). Esta hoja reúne lo que necesita una respuesta
de David para cerrarlos. Lo que depende de datos o pruebas del laboratorio está en el anexo, porque no se puede decidir
aquí.

**Cómo usarla:** la tabla resume todo. Cada punto dice primero qué hace hoy el sistema, después qué falta decidir y las
opciones. La recomendada va marcada. Se responde por número y letra, por ejemplo «1 a, 2 b, 3 a». Cuando un punto dice
«La SPEC ya lo dice», la opción a cumple la SPEC y basta confirmarla.

Antecedentes: [decisiones S24–S46](CAPTURA-DECISIONES-S24-S46.md). Lo ya resuelto ahí no se vuelve a preguntar:
D-CAP-32, 53, 60, 62, 66, 72, 79, 87 y 97, la mitad de D-CAP-61 sobre la fecha en terminada, CA-031 y las bajas de
textos de CA-010.

## Resumen

| N.º | Tema | CA | Una línea |
|---|---|---|---|
| 1 | Segundo factor y caducidad | CA-017 | La SPEC lo pide; ¿se construye ya o espera a TRV-04? |
| 2 | Cuentas agrupadas por dentista | CA-020 | Qué ve el administrador de la clínica |
| 3 | V-317 al crear la cuenta | CA-229 | Texto de la SPEC o el de la migración 166 |
| 4 | V-304 para el laboratorio | CA-026 | ¿Las políticas del portal bloquean también al laboratorio? |
| 5 | Atajo «Aceptar y pasar a producción» | CA-230 | Texto de la confirmación y elección de trabajos |
| 6 | «Quitar una estructura» | CA-049 | Qué es y si lleva acción propia |
| 7 | Cambio de tipo después de enviar | CA-061 | Rechazo en el servidor y con qué código |
| 8 | Nombre parecido de concepto | CA-062 | Cuándo avisa |
| 9 | Pantalla de alta de concepto | CA-062 | Mínima o completa |
| 10 | Conector mayor | CA-072, 079 | Forma de los datos y si es obligatorio |
| 11 | Pieza adicional y ganchos incluidos | CA-076 | De dónde sale el precio y cómo se reparte |
| 12 | Sobredentadura y aditamento | CA-078 | En qué tipo se captura y con qué unidad se cobra |
| 13 | Aviso unilateral sin ajuste | CA-079 | 409 o no avisar |
| 14 | Guarda con dientes de la otra arcada | CA-082 | Qué texto sale |
| 15 | Sitio planeado de la guía quirúrgica | CA-250 | Confirmar cómo se cobra |
| 16 | Formato de datos dentro de los mensajes | CA-250, 165, 041/043 | Listas, estados, papeles y fechas |
| 17 | Formato de importes | CA-090, 109, 116 | `$450.00` o `$450` |
| 18 | Orden de los dientes en textos | CA-090, 075 | Confirmar el orden de boca |
| 19 | Descuento y ajuste en la historia | CA-104, 215 | ¿Aparecen en «Historia»? |
| 20 | Textos de «sin cargo», ajuste y repetición | CA-103, 104, 109 | Redacción |
| 21 | Comparación de cotizaciones | CA-114 | Rótulos |
| 22 | Fijar el % de urgencia | CA-130 | ¿Recotiza? |
| 23 | Aviso de urgencia | CA-130 | Texto y destinatarios |
| 24 | Visita repetida en Destajo | CA-131 | Nombre |
| 25 | Convertir sin elementos | CA-133 | Código de error |
| 26 | Textos V-230 y V-235 | CA-136 | Formato de «tipo y subtipo» |
| 27 | Tiempos de prueba | CA-139 | Rótulo y formato |
| 28 | Decimales en precios | CA-222 | «Hasta 2» o «exactamente 2» |
| 29 | `WorkParams` | CA-151 | Vacío u omitido |
| 30 | MesialConnector | CA-154 | ¿Antes de DEC-CAP-59? |
| 31 | Dientes temporales en exocad | CA-155 | Omitirlos o rechazar todo |
| 32 | Evidencia de las pruebas piloto | CA-157 | Dónde se registra y quién la registra |
| 33 | Bandeja «Por aceptar» | CA-164 | Columnas y filtros de §10.21 |
| 34 | Publicar presupuesto sin permiso | CA-165 | 403 o 409 V-312 |
| 35 | `POST /orders` heredado | CA-178 | ¿Sigue emitiendo `orden_enviada` al crear? |
| 36 | Orden de las validaciones | CA-186, 187 | 403 antes que 409 |
| 37 | Acciones permitidas por orden | CA-187 | ¿Cada orden trae su lista? |
| 38 | Presupuesto con política «designada» | CA-231, 190 | 403 o 404 y documento impreso |
| 39 | Descancelar con pago aplicado | CA-194 | Qué pasa con el pago |
| 40 | Repetición con dentista de otro cliente | CA-204 | Código y texto |
| 41 | Marca «Difiere de la original» | CA-204 | Texto |
| 42 | Referencia a la orden original | CA-204 | Dónde se ve |
| 43 | Repeticiones en Calidad | CA-205 | Ubicación, periodo y agrupación |
| 44 | V-287 en el portal | CA-205 | ¿Se muestra a la clínica? |
| 45 | `cotizacion_guardada` como evento | CA-215, 216 | ¿Se escribe? |
| 46 | Eventos de borrador en la historia | CA-215 | ¿Quién los ve? |
| 47 | Duplicar sin cambios | CA-212b | Cuándo sale el 409 |
| 48 | Listas de motivos | CA-236 | Confirmar el contenido inicial |

## Actores y portal

**1 · Segundo factor y caducidad de la sesión** · CA-017 (R-17) · D-CAP-38
- Hoy: sin `Idempotency-Key` responde 400 y con CSRF ajeno 403. La sesión del portal caduca a los 31 minutos sin
  actividad, con un valor fijo. Nadie entra con segundo factor.
- La SPEC ya lo dice: el administrador de la clínica y el dentista independiente entran con segundo factor, y la
  vigencia de la sesión es configurable (DEC-CAP-39, AUD-18).
- Qué decidir: cuándo se construye.
- Opciones:
  - a) Ahora: segundo factor en Keycloak para los roles que ven dinero y caducidad como ajuste. Se prueba con el Keycloak
    local. **(recomendada)**
  - b) Esperar a conectar TRV-04. CA-017 queda parcial mientras tanto.
- Fuente: S33, S34.

**2 · «Cuentas por orden, agrupadas por dentista»** · CA-020 (R-20) · D-CAP-39
- Hoy: el administrador de la clínica ve el desglose, el total y su estado de cuenta. El personal y el dentista de la
  clínica no ven importes. No hay agrupación por dentista.
- Qué decidir: qué significa «agrupadas por dentista».
- Opciones:
  - a) En la cuenta del administrador, los cargos por orden se agrupan por el dentista solicitante, con un subtotal por
    dentista. **(recomendada)**
  - b) Solo un filtro por dentista en la misma lista.
  - c) Quitarlo de la SPEC.
- Fuente: S34.

**3 · Texto de V-317 al crear la cuenta del independiente** · CA-229 (R-229) · D-CAP-40
- Hoy: «Quién aprueba cargos» no aparece en el CRM. La SPEC la retiró el 2026-10-05, así que esa mitad ya cumple. Al
  crear la cuenta del portal de un independiente con el portal apagado, el mensaje sale con el texto de la migración 166.
- La SPEC ya lo dice: V-317 dice «Este laboratorio no ofrece el portal a sus dentistas independientes: el laboratorio
  captura sus pedidos.»
- Opciones:
  - a) Usar el texto de V-317. **(recomendada)**
  - b) Conservar el texto actual y corregir la SPEC.
- Fuente: S33, S34.

**4 · ¿Las políticas del portal bloquean al laboratorio?** · CA-026 (R-26) · D-CAP-81
- Hoy: si la clínica no ha elegido sus políticas, su personal recibe 409 V-304. El laboratorio captura para esa clínica
  sin bloqueo, así que el texto [L] de V-304 («Falta elegir en el portal de {clínica}: {políticas}.») nunca se emite.
- Qué decidir: si el laboratorio también se bloquea.
- Opciones:
  - a) No. Las políticas solo rigen quién pide desde el portal, y el laboratorio sigue capturando lo que llega por
    teléfono. V-304 [L] solo se usa como aviso en la ficha de la clínica. **(recomendada)**
  - b) Sí: el laboratorio recibe 409 V-304 hasta que la clínica elija.
- Fuente: S34.

**5 · Confirmación de «Aceptar y pasar a producción»** · CA-230 (R-230) · D-CAP-18
- Hoy: el atajo funciona en una sola transacción. En «Por trabajos» pasa todos los trabajos a producción.
- Qué decidir: el texto de la confirmación y si se pueden elegir trabajos.
- Opciones:
  - a) «Se acepta el pedido {folio} y pasan a producción sus {n} trabajos.» El atajo siempre lleva todos; para elegir,
    se acepta y luego se pasa por trabajos. **(recomendada)**
  - b) El atajo deja elegir qué trabajos pasan.
- Fuente: S34.

## Odontograma y removible

**6 · «Quitar una estructura»** · CA-049 (R-49) · D-CAP-34
- Hoy: solo existen «Limpiar esta línea» y «Quitar diente», y los dos dicen qué se borrará y permiten deshacer. La SPEC
  no define «estructura».
- Opciones:
  - a) «Estructura» es un puente o una férula, es decir, dientes unidos por conectores. Se agrega «Quitar puente», que
    borra la línea entera con confirmación y deshacer. **(recomendada)**
  - b) Es lo mismo que «Limpiar esta línea»: se corrige la SPEC y no se construye nada.
- Fuente: S23.

**7 · Cambiar el tipo de un trabajo después de enviar** · CA-061 (R-61) · D-CAP-27
- Hoy: la pantalla lo impide, pero el servidor acepta el cambio y responde 200.
- La SPEC ya lo dice: después de enviar el tipo no cambia; se retira el trabajo y se agrega otro.
- Opciones:
  - a) El servidor responde 422 › `TIPO_NO_EDITABLE` con «Después de enviar, el tipo de un trabajo no cambia: retire el
    trabajo y agregue otro.» **(recomendada)**
  - b) Dejar solo el bloqueo de la pantalla.
- Fuente: S25.

**8 · Cuándo un nombre de concepto es «parecido»** · CA-062 (R-62) · D-CAP-25
- Hoy: avisa «está en {tipo}» cuando el nombre normalizado se repite, sin bloquear. No hay umbral de «parecido».
- Opciones:
  - a) Avisa cuando el nombre es igual o cuando uno contiene al otro, sin contar acentos ni mayúsculas. **(recomendada)**
  - b) Avisa también si difieren en una o dos letras.
  - c) Solo con nombre igual, como hoy.
- Fuente: S25.

**9 · Pantalla de alta de concepto** · CA-062 (R-62) · D-CAP-26
- Hoy: la web no tiene alta de concepto. La SPEC no define la pantalla y son unos 25 campos, muchos de ellos datos que
  solo da el laboratorio.
- Opciones:
  - a) Mínima en dos pasos: primero nombre, tipo, unidad de cobro y precio; después el resto en Configuración, con el
    recuadro de que nada viene precargado. **(recomendada)**
  - b) Completa, en una sola pantalla.
- Fuente: S41.

**10 · Conector mayor del removible** · CA-072 (R-72), CA-079 (V-160, V-358) · D-CAP-28
- Hoy: no existe. La SPEC no fija qué datos lleva, y si es obligatorio está pendiente en ORD-01. Sin él no se pueden
  emitir V-160 ni V-358.
- Opciones:
  - a) Un catálogo de conectores mayores por arcada que da de alta el laboratorio (vacío de fábrica) y se elige en la
    línea. No es obligatorio hasta que ORD-01 lo diga. V-160 y V-358 se calculan con ese dato. **(recomendada)**
  - b) Texto libre en la línea, sin avisos.
  - c) No construirlo y retirar de la SPEC esa parte de CA-072 y CA-079.
- Fuente: S26.

**11 · Pieza adicional y reparto de los ganchos incluidos** · CA-076 (R-76) · D-CAP-29
- Hoy: los ganchos incluidos salen de la celda del concepto, y lo que sobra se reparte en el orden de las líneas.
- Qué decidir: de qué concepto sale el precio de una pieza adicional por encima de las incluidas, y cómo se reparte el
  saldo entre varias líneas.
- Opciones:
  - a) La pieza adicional usa el concepto «pieza adicional» que el laboratorio configura en el mismo tipo, y el saldo se
    reparte en orden de línea, como hoy. **(recomendada)**
  - b) El saldo se reparte en proporción a las piezas de cada línea.
- Fuente: S26.

**12 · Sobredentadura y unidad del aditamento** · CA-078 (R-78) · D-CAP-31
- Hoy: el catálogo de Removible aceptaba papeles que admiten Implante en cualquier concepto (comprobado el 2026-10-21 con
  una sonda en el arnés; la nota anterior de la matriz decía lo contrario). El aditamento se probó cobrando por `cantidad`.
- La SPEC ya lo dice: la sobredentadura se puede capturar en Removible o en Implantes.
- Opciones:
  - a) Se permite en Removible: el catálogo admite el papel Implante solo en conceptos de sobredentadura. El aditamento
    se cobra por `cantidad`, una línea por aditamento. **(recomendada)**
  - b) Solo en Implantes, y se corrige la SPEC.
- Fuente: S26.

**13 · Aviso unilateral cuando falta el ajuste** · CA-079 (R-79) · D-CAP-30
- Hoy: si `captura.removible.mostrar_aviso_unilateral` no tiene valor, no se avisa (V-162).
- Opciones:
  - a) Sin valor no avisa, como hoy. Es un aviso clínico y no debe frenar la captura. **(recomendada)**
  - b) Guardar responde 409 hasta que el laboratorio configure el ajuste (§5.12).
- Fuente: S26.

**14 · Guarda con dientes de la otra arcada** · CA-082 (R-82) · D-CAP-01
- Hoy: cuando la arcada elegida no coincide con la de los dientes marcados, se reutiliza el texto de sugerencia V-174.
- La SPEC ya lo dice: V-173 es un bloqueo, 422 › `DIENTE_DE_OTRA_ARCADA`, con «El diente {n} es {superior o inferior} y
  esta guarda es {la otra}. Quítelo o páselo a una guarda de esa arcada.»
- Opciones:
  - a) Usar V-173 y bloquear. **(recomendada)**
  - b) Dejar la sugerencia V-174.
- Fuente: S27, S45.

**15 · Sitio planeado de la guía quirúrgica** · CA-250 (R-250, R-88) · D-CAP-41
- Hoy: cada sitio planeado cuenta como pieza al cobrar (2 × 800) y no cuenta en R-46.
- Opciones:
  - a) Confirmar. **(recomendada)**
  - b) Otro criterio (dígame cuál).
- Fuente: S35.

**16 · Formato de los datos dentro de los mensajes** · CA-250, CA-165, CA-041/043 · D-CAP-12
- Hoy: V-101, V-356, V-106 y V-311 se emiten con un formato que eligió el sistema.
- Opciones:
  - a) Listas con comas e «y» («13, 14 y 15»); estado en minúscula («ausente»); papel con artículo («un póntico»);
    fecha escrita: «21 de octubre de 2026». **(recomendada)**
  - b) Igual, pero con la fecha en números: «21/10/2026».
- Fuente: S32, S35, S36.

## Cotización e historia

**17 · Formato de los importes** · CA-090, CA-109, CA-116 · D-CAP-04
- Hoy: siempre con dos decimales, por ejemplo «Urgencia 30 % sobre $1,900.00 = $570.00» y «1,100.00 → 1,150.00». Las
  palabras «al peso» y «al centavo» las eligió el sistema.
- Opciones:
  - a) Siempre `$1,900.00`, con dos decimales; «al peso» y «al centavo» se quedan. **(recomendada)**
  - b) Sin decimales cuando son cero: `$1,900`.
- Fuente: S28, S29.

**18 · Orden de los dientes en textos y avisos** · CA-090, CA-075 · D-CAP-05
- Hoy: van en orden de boca, del 18 al 28 y del 38 al 48.
- Opciones:
  - a) Confirmar el orden de boca. **(recomendada)**
  - b) Orden numérico.
- Fuente: S28, S45.

**19 · Descuento y ajuste en la historia** · CA-104 (R-104), CA-215 · D-CAP-52
- Hoy: el descuento y el ajuste dejan quién y cuándo en la bitácora de la cotización, pero no aparecen en «Historia».
- Opciones:
  - a) Aparecen en «Historia» solo para el laboratorio y para quien ve importes. **(recomendada)**
  - b) Se quedan solo en la bitácora de la cotización.
- Fuente: S40.

**20 · Textos de «sin cargo», del ajuste y de la repetición sin motivo** · CA-103, CA-104, CA-109 · D-CAP-02
- Hoy: el desglose muestra «$0.00 · sin cargo» y el ajuste sin motivo responde `MOTIVO_REQUERIDO` con un texto genérico.
  La SPEC no da estos textos.
- Opciones:
  - a) «Sin cargo» sin importe (R-76 pide no mostrar precio cero); «Escriba el motivo del ajuste.»; «Escriba el motivo
    de la repetición.» **(recomendada)**
  - b) Conservar «$0.00 · sin cargo».
- Fuente: S28.

**21 · Rótulos de la comparación de cotizaciones** · CA-114 (R-114) · D-CAP-08
- Hoy: cada línea muestra «· versión N» del concepto y la comparación entre la cotización inicial y la actual. El
  desglose ya tiene la columna «Repetición».
- Opciones:
  - a) «{concepto} · versión N»; «Cotización inicial» y «Cotización actual»; columnas «Trabajo» y «Repetición».
    **(recomendada)**
  - b) Otros rótulos (dígame cuáles).
- Fuente: S29, S41.

**22 · ¿Fijar el % de urgencia recotiza?** · CA-130 (R-130) · D-CAP-57
- Hoy: fijar el % deja evento, auditoría y aviso, y V-320 sale junto a «Urgente».
- La SPEC ya lo dice: con 30 % los totales pasan a 1,170 y 2,470, así que fijar el % recotiza.
- Opciones:
  - a) Sí: fijar el % guarda una cotización nueva. **(recomendada)**
  - b) No: solo registra el %.
- Fuente: S42.

**23 · Aviso de urgencia** · CA-130 · D-CAP-85
- Hoy: se avisa al fijar o cambiar el %.
- Opciones:
  - a) Título «Urgencia fijada · {folio}», cuerpo «{n} % en {trabajo}», enviado a quien ve los importes de esa orden.
    **(recomendada)**
  - b) Otro texto o filtro (dígame cuál).
- Fuente: S42.

**24 · Nombre de la visita repetida en Destajo** · CA-131 (R-131) · D-CAP-24
- Hoy: R-131 reserva «repetición» para la orden de repetición y pide nombrar de otra forma que un trabajo vuelva a pasar
  por el mismo paso. Ese nombre no está fijado.
- Opciones:
  - a) «Nueva pasada». **(recomendada)**
  - b) «Vuelta».
  - c) «Reproceso».
- Fuente: S30.

**25 · Convertir un presupuesto sin elementos** · CA-133 (R-133) · D-CAP-95
- Hoy: responde `ELEMENTO_REQUERIDO`. V-292 pide 422 `DATOS_INVALIDOS` con el mensaje de cada campo.
- Opciones:
  - a) 422 `DATOS_INVALIDOS` con subcódigo `ELEMENTO_REQUERIDO` en el campo; cumple V-292 y conserva el detalle.
    **(recomendada)**
  - b) Solo `ELEMENTO_REQUERIDO`, y se corrige la SPEC.
- Fuente: S31.

**26 · Textos V-230 y V-235** · CA-136 (R-136) · D-CAP-09
- Hoy: V-331 a V-336 son literales. V-230 y V-235 tienen redacción provisional.
- Opciones:
  - a) «tipo y subtipo» se escribe «Fija · Corona», y V-235 se usa tal como está en la SPEC. **(recomendada)**
  - b) «Fija, corona».
- Fuente: S31.

**27 · Rótulo de los tiempos de prueba** · CA-139 (R-139) · D-CAP-11
- Hoy: la lectura entrega el tiempo con el dentista y el tiempo en el laboratorio, pero la pantalla no los rotula.
- Opciones:
  - a) «Con el dentista: 3 días · En el laboratorio: 2 días». **(recomendada)**
  - b) En horas.
- Fuente: S31.

**28 · Decimales en precios** · CA-222 (R-222) · D-CAP-44
- Hoy: el motor exige exactamente 2 decimales. V-085 dice «hasta 2 decimales».
- Opciones:
  - a) «Hasta 2»: se aceptan 450, 450.5 y 450.50. **(recomendada)**
  - b) «Exactamente 2», y se corrige V-085.
- Fuente: S38.

## exocad

**29 · `WorkParams` vacío u omitido** · CA-151 (R-151) · D-CAP-77
- Hoy: sin datos, el bloque `WorkParams` sale con elementos vacíos.
- La SPEC ya lo dice: el bloque va solo si la prueba de apertura lo exige.
- Opciones:
  - a) Se omite hasta que la prueba con la DentalDB diga que hace falta. **(recomendada)**
  - b) Sale vacío.
- Fuente: S46.

**30 · MesialConnector** · CA-154 (R-154) · D-CAP-75
- Hoy: siempre es falso. Los puentes 12-11-21 y 16-15-14 no exportan estructuras y el rechazo dice por qué.
- Opciones:
  - a) Esperar a DEC-CAP-59 y al puente posterior real; es la recomendación anterior. **(recomendada)**
  - b) Implementarlo ya, oculto detrás de «pendiente de verificación».
- Fuente: S46.

**31 · Dientes temporales mezclados** · CA-155 (R-155) · D-CAP-74
- Hoy: rechaza todo con `DIENTE_TEMPORAL_SIN_MUESTRA` y no genera archivo.
- La SPEC ya lo dice: los temporales no se exportan.
- Opciones:
  - a) Se omiten los temporales, se exporta el resto y se avisa cuáles quedaron fuera. **(recomendada)**
  - b) Rechazo total, como hoy, y se corrige la SPEC.
- Fuente: S35.

**32 · Evidencia de las dos pruebas con el laboratorio piloto** · CA-157 (R-157) · D-CAP-76
- Hoy: la migración 139 fija `CHECK(pending_verification)`. Sin estructuras, el archivo sale «Pendiente de
  verificación».
- Opciones:
  - a) Una migración nueva donde Administración registra cada prueba con su archivo y resultado. Las estructuras se
    liberan cuando pasan las dos; las coronas sueltas siguen exportándose como hoy. **(recomendada)**
  - b) Se registra fuera del sistema y una migración retira la marca a mano.
- Fuente: S46.

## Bandeja y flujo

**33 · Bandeja «Por aceptar»** · CA-164 (R-164) · D-CAP-48 y D-CAP-49
- Hoy: muestra canal, remitente, fecha, dentista y faltantes, filtrada por el cliente del contexto.
- La SPEC ya lo dice: §10.21 pide además paciente, trabajos, urgentes y fecha deseada, con sus filtros.
- Opciones:
  - a) Construir las columnas y filtros de §10.21 y conservar el filtro por cliente del contexto. **(recomendada)**
  - b) Dejarla como está.
- Fuente: S36.

**34 · Publicar un presupuesto sin permiso** · CA-165 (R-165) · D-CAP-47
- Hoy: sin `ordenes.presupuestos` responde 403. V-312 se usa cuando falta configurar la vigencia (409
  `CONFIGURACION_PENDIENTE`).
- CA-165 dice «409 (V-312)» para la falta de permiso, pero V-312 está definido para la vigencia. La SPEC se contradice.
- Opciones:
  - a) 403 para la falta de permiso y 409 V-312 para la vigencia, como hoy. Se corrige CA-165. **(recomendada)**
  - b) 409 V-312 también para la falta de permiso.
- Fuente: S36.

**35 · `POST /orders` heredado** · CA-178 (R-178) · D-CAP-80
- Hoy: la ruta heredada emite `orden_enviada` al crear la orden, y con eso nace la demanda de material.
- La SPEC ya lo dice: la demanda nace una sola vez, al aceptar.
- Opciones:
  - a) La ruta heredada deja de emitirlo al crear; la demanda nace al aceptar, como en Captura. **(recomendada)**
  - b) Se queda así mientras exista la ruta heredada.
- Fuente: S36.

**36 · Orden de las validaciones** · CA-186, CA-187 · D-CAP-64
- Hoy: el 409 por estado sale antes que el 403 por permiso, así que alguien sin permiso puede saber en qué estado está
  la orden.
- Opciones:
  - a) Primero 403 y después 409, igual que el orden 401 → 403 → 400 → 404 de CA-012. **(recomendada)**
  - b) Primero 409, como hoy.
- Fuente: S37.

**37 · Acciones permitidas en cada orden** · CA-187 (R-187) · D-CAP-63
- Hoy: la orden no trae la lista de lo que el actor puede hacer.
- La SPEC ya lo dice: R-187 pide que cada actor lea sus acciones permitidas según §9.6.
- Opciones:
  - a) Cada orden trae `allowed_actions` según §9.6, y la pantalla solo ofrece esas. **(recomendada)**
  - b) La pantalla sigue deduciéndolas.
- Fuente: S43.

**38 · Presupuesto con política «una persona designada»** · CA-231 (R-231), CA-190 (R-190) · D-CAP-46
- **Sustituida en parte por decisión de David (2026-11-09, CAP-12):** ya no hay política «todos» ni «una persona designada»; el 403 (V-310) se queda y aplica al personal y a los dentistas de la clínica cuando la casilla «Mis dentistas ven los precios» está apagada (SPEC R-231).
- Hoy: quien no está autorizado y lo pide por id recibe 403. El presupuesto impreso muestra importes a quien tiene
  política «todos».
- La SPEC ya lo dice: CA-231 pide 403 (V-310), y CA-190 dice que quien no lo ve tampoco lo imprime.
- Opciones:
  - a) 403, y el documento impreso responde 403 a quien no está autorizado. **(recomendada)**
  - b) 404, para no revelar que existe.
- Fuente: S37, S39.

## Cancelación, repetición y Calidad

**39 · Descancelar una orden con pago aplicado** · CA-194 (R-194) · D-CAP-73
- Hoy: devuelve el importe y la cotización vigente. El cargo y la nota de crédito no se revierten (D28) y
  `amount_source` queda `lista`.
- La SPEC ya lo dice: el pago no se toca, se avisa a cobranza y vuelve la última cotización.
- Opciones:
  - a) El pago sigue aplicado como estaba, y `amount_source` vuelve al origen de la última cotización. **(recomendada)**
  - b) El pago se desaplica y queda como saldo a favor.
- Fuente: S37, S39.

**40 · Repetición con un dentista de otro cliente** · CA-204 (R-204) · D-CAP-67
- Hoy: responde 422 `CLIENTE_DISTINTO`, un código que eligió el sistema.
- La SPEC ya lo dice: CA-204 cita V-043, que para el laboratorio es 422 › `DENTISTA_NO_VINCULADO` con «{dentista} no
  está vinculado a {cliente} o está inactivo…».
- Opciones:
  - a) Usar V-043. **(recomendada)**
  - b) Conservar `CLIENTE_DISTINTO` y corregir la SPEC.
- Fuente: S37.

**41 · Marca de lo que difiere en la repetición** · CA-204 (R-204) · D-CAP-68
- Hoy: cada campo editado lleva «· Difiere de la original».
- Opciones:
  - a) Conservar «Difiere de la original». **(recomendada)**
  - b) «Cambiado».
- Fuente: S44.

**42 · Dónde se ve la referencia a la orden original** · CA-204, R-202 · D-CAP-69
- Hoy: solo en el desglose de la cotización.
- Opciones:
  - a) Junto al folio, en el encabezado de la orden; es la recomendación anterior. **(recomendada)**
  - b) También en el listado y en la hoja de producción.
  - c) Solo en el desglose.
- Fuente: S44.

**43 · Repeticiones en Calidad** · CA-205 (R-205) · D-CAP-70
- Hoy: Calidad › Retrabajos cuenta las repeticiones por motivo, aparte de los retrabajos.
- Opciones:
  - a) Se quedan en Calidad › Retrabajos, por mes y por motivo, sin pesar el trato de cobro. **(recomendada)**
  - b) Agrupadas por causa en lugar de motivo.
- Fuente: S44.

**44 · V-287 en el portal** · CA-205 · D-CAP-71
- Hoy: V-287 («Esta orden es parte de un caso con {n} órdenes más. Cancelarla no toca las demás.») sale al laboratorio,
  pero no en el portal.
- Opciones:
  - a) También sale en el portal cuando la clínica pide cancelar una orden que es parte de un caso. **(recomendada)**
  - b) Solo en el laboratorio.
- Fuente: S44.

## Historia y borradores

**45 · `cotizacion_guardada` como evento** · CA-215, CA-216 · D-CAP-88
- Hoy: no se escribe como evento, porque hacerlo dispararía los avisos de CA-216.
- Opciones:
  - a) No se escribe; «Historia» la lee de la bitácora de cotizaciones, y solo la ve quien ve importes.
    **(recomendada)**
  - b) Se escribe como evento, sin aviso.
- Fuente: S38.

**46 · Eventos de borrador en la historia** · CA-215 (R-215) · D-CAP-86
- Hoy: guardar un borrador ya no deja evento (decisión del 2026-10-21). `borrador_creado`, `borrador_descartado` y
  `borrador_restaurado` los ve siempre la clínica.
- Opciones:
  - a) La clínica ve solo los de sus propios borradores; los borradores del laboratorio no le aparecen nunca.
    **(recomendada)**
  - b) La clínica no ve ningún evento de borrador.
- Fuente: S38.

**47 · Duplicar una orden sin cambiar nada** · CA-212b (R-212b)
- Hoy: la copia no lleva archivos, enlaces, cotización, descuentos, fechas, elementos enviados, pruebas ni vínculo con
  la original. Si al enviar es igual a otra orden, responde 409 `DUPLICADO` con V-224; con otro paciente nace una orden
  nueva con folio y precio actual. Un borrador privado no tiene folio y no cuenta para duplicados (CA-163), así que
  guardarlo idéntico no da 409.
- Qué decidir: cuándo sale el 409 de una copia sin cambios.
- Opciones:
  - a) Al enviar, publicar o registrar; guardar la copia como borrador privado sí se permite. Es coherente con CA-163.
    **(recomendada)**
  - b) También al guardar el borrador.
- Fuente: fila CA-212b; evidencia `cap_dupportal_a197` y `cap_browser_edges_a54`.

**48 · Contenido inicial de las listas de motivos** · CA-236 (R-236)
- Hoy: la SPEC propone las listas, marcadas «por confirmar con David». Son cerradas en la base y «Otro» pide texto.
  - Descuento: «Cortesía», «Cliente frecuente», «Otro».
  - Cambio de fecha compromiso: «Urgencia», «Petición de la clínica», «Llegó el trabajo físico», «Falta de material»,
    «Cambio en el trabajo», «Otro».
- Opciones:
  - a) Confirmar las dos listas. **(recomendada)**
  - b) Cambiarlas (dígame cuáles motivos).
- Fuente: R-236.

## Anexo · lo que depende del laboratorio o de otro módulo

Estos criterios no se cierran con una decisión aquí: necesitan datos, archivos o pruebas que solo da el laboratorio, o
un acuerdo con otro módulo. Van al cuestionario de levantamiento.

| CA | Qué falta |
|---|---|
| CA-000 | Siete fuentes clínicas aprobadas (cinco de entrega y dos de aceptación); 44 sondas y 10 K por cotejar campo a campo |
| CA-006 | Catálogo real de unos 140 conceptos y la plantilla de removible |
| CA-065 | CASO-033 completo |
| CA-143 | Ciclo físico de prueba en Producción (DEC-1, RUT-04) |
| CA-151, 152, 153, 155 | DentalDB y mapeos de materiales reales del laboratorio |
| CA-154, 157 | Las dos pruebas piloto (DEC-CAP-58, DEC-CAP-59) |
| CA-178 | Esquema 3 de la demanda, por acordar con Inventarios (DEC-CAP-88) |
| CA-180 | Los 70 casos con fuente clínica completa |
| CA-199 | Catálogos de motivos del laboratorio |

## Respuestas de David (2026-10-21)

- **1:** sin segundo factor para nadie. La sesión no se cierra por inactividad: dura hasta que la computadora o la
  tablet se apaga o entra en suspensión. Que la duración sea configurable pasa a «Opcional» en la SPEC.
- **2:** a, grupos por dentista con subtotal.
- **3:** a, texto literal de V-317.
- **4:** a, las políticas no bloquean al laboratorio.
- **5:** b, el atajo deja elegir qué trabajos pasan a producción.
- **6:** a, «Quitar puente» con confirmación y deshacer.
- **7:** a, el servidor rechaza el cambio de tipo después de enviar.
- **8:** a, avisa con nombre igual o contenido, sin contar acentos ni mayúsculas.
- **9:** a, pantalla mínima en dos pasos con el recuadro de datos del laboratorio.
- **10:** a, catálogo configurable de conectores mayores por arcada, sin valores de fábrica; no obligatorio hasta ORD-01.
- **11:** a, la pieza adicional se cobra con su propio concepto; el saldo de incluidos sigue en orden de captura.
- **12:** a, Removible acepta implantes solo en conceptos de sobredentadura; aditamento por cantidad.
- **13:** mientras el ajuste no tenga valor, aparece un aviso muy visible de que el laboratorio no lo ha llenado; no frena
  la captura.
- **14:** a, V-173 bloquea (422 `DIENTE_DE_OTRA_ARCADA`).
- **15:** a, confirmado: cada sitio planeado es una pieza al cobrar y no ocupa el diente.
- **16:** a, listas con comas e «y», estado en minúscula, papel con artículo y fecha escrita.
- **17:** a, siempre `$1,900.00`.
- **18:** a, orden de boca.
- **19:** a, aparecen en «Historia» solo para el laboratorio y para quien ve importes.
- **20:** a, «Sin cargo» sin importe; «Escriba el motivo del ajuste.» y «Escriba el motivo de la repetición.».
- **21:** a, «{concepto} · versión N»; «Cotización inicial» y «Cotización actual»; columnas «Trabajo» y «Repetición».
- **22:** a, fijar el % de urgencia guarda una cotización nueva.
- **23:** a, «Urgencia fijada · {folio}» / «{n} % en {trabajo}», para quien ve los importes de esa orden.
- **24:** c, «Reproceso».
- **25:** a, 422 `DATOS_INVALIDOS` con subcódigo `ELEMENTO_REQUERIDO` en el campo.
- **26:** a, «Fija · Corona»; V-235 tal como está en la SPEC.
- **27:** a, «Con el dentista: 3 días · En el laboratorio: 2 días».
- **28:** a, hasta 2 decimales.
- **29:** a, `WorkParams` se omite hasta que la prueba con la DentalDB diga que hace falta.
- **30:** a, esperar a DEC-CAP-59 y al puente real.
- **31:** a, se omiten los temporales, se exporta el resto y se avisa cuáles quedaron fuera.
- **32:** a, Administración registra cada prueba en el sistema (migración nueva); las estructuras se liberan al pasar las dos.
- **33:** a, columnas y filtros de §10.21, conservando el filtro por cliente del contexto.
- **34:** a, 403 sin permiso y 409 V-312 sin vigencia; se corrige CA-165.
- **35:** a, la ruta heredada deja de emitir `orden_enviada` al crear; la demanda nace al aceptar.
- **36:** quien no tiene permiso solo recibe «No autorizado» (403); nunca se entera del estado de una orden que no le
  corresponde.
- **37:** a, cada orden trae `allowed_actions` según §9.6 y la pantalla solo ofrece esas.
- **38:** a, 403 al abrirlo y al imprimirlo.
- **39:** a, el pago sigue aplicado y `amount_source` vuelve al origen de la última cotización; aviso a cobranza.
- **40:** a, V-043 (422 `DENTISTA_NO_VINCULADO`).
- **41:** a, «Difiere de la original».
- **42:** a, junto al folio, en el encabezado de la orden.
- **43:** a, Calidad › Retrabajos por mes y por motivo, sin pesar el trato de cobro.
- **44:** a, V-287 también en el portal al pedir la cancelación.
- **45:** a, sin evento; «Historia» la lee de la bitácora de cotizaciones y solo la ve quien ve importes.
- **46:** a, la clínica ve solo los eventos de sus propios borradores.
- **47:** b, el 409 `DUPLICADO` (V-224) de una copia sin cambios sale también al guardarla como borrador. Alcance: solo la
  copia explícita se compara al guardar; los borradores siguen sin contar como orden existente para nadie (CA-163).
- **48:** a, se confirman las dos listas de motivos.
