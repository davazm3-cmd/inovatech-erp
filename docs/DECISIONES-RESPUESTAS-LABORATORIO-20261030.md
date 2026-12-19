# Respuestas guardadas el 2026-10-30 y el 2026-10-31 en cuatro artefactos

Este documento pasa al repositorio 59 respuestas (51 + 8) que quedaron guardadas solo en cuatro artefactos (páginas web) y que se perderían al retirarlos. Las de §1 a §3 son del 2026-10-30 y las de §6, del 2026-10-31:

- «Decisiones de David Inovatech», https://claude.ai/artifact/XPC6b65YPB1mTSoG8Z7gt4: 25 respuestas de David (PLA-01..12, CAP-03..12 y PRO-01..03).
- «Decisiones pendientes Inovatech», https://claude.ai/artifact/Agt36UZC21SJmQVHRXQP2S: 13 respuestas con rol laboratorio (PLA-01..12 y CAP-01).
- «Inventario Inovatech · David», https://claude.ai/artifact/6NpKXA8MawahNSKNmrta6g: 13 respuestas de David (D4, D5, D6, D10, D12, D13, D14, D16, D19, D21, D22, D23, D25).
- «Producción Inovatech · Laboratorio», https://claude.ai/artifact/BpfTq2fpkr9nkrYTD9PR5t: 8 respuestas del laboratorio del 2026-10-31 (PRO-01 C, PRO-03 A, PRO-04 C, PRO-28 A, PRO-33 C, PRO-37 A, PRO-53 B, PRO-57 A).

Se rescataron el 2026-11-10 en una auditoría, antes de retirar esos artefactos. Ninguna llevaba comentario; todas son una opción A, B o C (D16 y varias de §6 traen texto libre).

Los 9 choques de §4 quedaron resueltos por David el 2026-11-10 (ver columna «Respuesta de David»); §7 trae sus otras 6 decisiones de ese día.

## Regla de aplicación

- **Cuando choquen con `DECISIONES-RESPUESTAS-LABORATORIO-20261109.md`, manda el del 2026-11-09 por ser posterior.**
- Los choques se listan en §4 «Decide David» y no se programan hasta que David responda.
- Las personas del laboratorio se nombran por su puesto; sus nombres están en `_privado/`, que no se versiona.
- Los veredictos de «Estado» salen de la auditoría del 2026-11-10 sobre la rama dev (commit 0890935).

## 1. Respuestas de David del 2026-10-30 (artefacto «Decisiones de David»)

Las 25 son de rol David, guardadas entre las 20:34 y las 21:44 UTC. Donde el informe de la auditoría no daba el texto literal de la opción, se copió del artefacto correspondiente.

| Punto | Responde | Respuesta | Qué implica | Estado |
|---|---|---|---|---|
| PLA-01 · Límite de archivo | David | A: dejar 70 MiB. | El código ya está en 70 MiB (migración 214). La SPEC de captura aún dice 60 MiB y hay que alinearla. | Hecha en el código; falta alinear la SPEC. |
| PLA-02 · Descuento del dentista | David | B: apagado y oculto. Texto de la opción: «Conservarlo apagado y ocultarlo. Queda en el código pero sin valor y sin mostrarse en pantalla.» | Otra respuesta del 2026-11-09 (C) y la C5 lo sustituyen por el 10% de pago anticipado. El código del PR #135 aún lo tiene. | Anulada por C1/C5 (ver §4). |
| PLA-03 · Segmento «pronto pago» | David | A: asignarlo a mano. Texto de la opción: «Segmento asignado a mano. Pronto pago es un segmento más; Administración pone o quita a cada clínica.» | C1 (PR #144) deja una sola lista de precios, sin segmentos Premium ni pronto pago. | Anulada por C1. |
| PLA-04 · Avisos solo en pantalla | David | A: avisos solo en pantalla. | No hay emisor de correo. La casilla de correo solo guarda la preferencia y lo avisa. | Hecha. |
| PLA-05 · Preferencias sin efecto | David | A: quitar las preferencias que no hacen nada. | Hay que ocultar tema, idioma, zona horaria y atajos en Mi cuenta. | Solo documentada; sin construir. |
| PLA-06 · «Cerrar otras sesiones» | David | A: que cierre también la sesión del proveedor de identidad. | Hoy solo se cierran las sesiones del ERP; el texto de la pantalla lo admite. | Solo documentada; sin construir. |
| PLA-07 · Invitaciones | David | A: dejar igual. | Nada que construir; la complementa N5 del 2026-11-09 (el director 2 también da de alta usuarios). | Hecha. |
| PLA-08 · Privacidad y retención | David | A: conservar todo, sin anonimizar. | El ajuste de retención no tiene función que lo aplique. La semilla de ejemplo trae 3 años; la instalación real no lleva valor. | Hecha. |
| PLA-09 · Segundo factor | David | A: sin segundo factor por ahora. | Mantiene la decisión del 2026-10-21. Falta una línea vieja de `ERP-DECISIONES-PENDIENTES.md` que aún pide el segundo factor para Administración. | Hecha; falta corregir esa línea. |
| PLA-10 · RFC informativo | David | A: el RFC es solo informativo. Texto de la opción: «Dejar informativo. Se guardan como texto, sin revisar.» | Nada que construir; los datos fiscales vendrán con el CFDI por API (ARR-07, ARR-08). | Hecha. |
| PLA-11 · Importar clientes | David | A: importar solo el Excel del laboratorio. | Importación de dentistas ya construida (PR #143, ARR-06). | Hecha. |
| PLA-12 · Vigencia de la invitación | David | A: 3 días. | El enlace vence a las 72 horas. | Hecha. |
| CAP-03 · «Aceptar y pasar a producción» | David | A: manda siempre la orden completa; se quitan las casillas por trabajo. (La opción recomendada era B.) | Contradice la decisión del 2026-10-21 (casilla por trabajo). La pantalla y la SPEC siguen con «Por trabajos». | Choca con la decisión del 2026-10-21; decide David (ver §4). |
| CAP-04 · Bloqueos por estado de cliente y adeudo | David | A: bloquear suspendido y baja; el adeudo solo avisa; cargar los valores iniciales; definir «prospecto». | Los valores solo están en `_privado/` y en la semilla; el instalador no los carga. | Construido (2026-11-27): `instalar.js` los carga. |
| CAP-05 · Quién ve las órdenes sin avance | David | A: como está. | Coincide con lo cerrado el 2026-11-09 (PR #139). | Hecha. |
| CAP-06 · Material de la línea en la reserva | David | A: agregarlo. | Depende del esquema 3 de la demanda (DEC-CAP-88, Inventarios). | Solo documentada; sin construir. |
| CAP-07 · Política de nómina | David | B: Dirección también cambia la política de nómina. (La opción recomendada era A.) | Contradice AUD-23 (2026-10-22); el código la excluye del rol Dirección. N5 del 2026-11-09 rediseña esos roles. | Choca con AUD-23; decide David (ver §4). |
| CAP-08 · Exportación a exocad | David | A: arrancar sin exportación. | Ningún valor de fábrica la activa. | Hecha. |
| CAP-09 · Agente de dictado con IA | David | A: después del arranque. | Sin impacto antes del arranque; solo existe una nota en el RELEVO. | Sin construir (diferida). |
| CAP-10 · Urgencia | David | B: las urgentes van primero y la fecha se adelanta N días fijos. (La opción recomendada era A.) N no está definido. | La SPEC (DEC-CAP-84) dice que la urgencia no cambia sola la fecha, y N1 del 2026-11-09 limita la urgencia a la casilla por cliente. | Choca con N1 y la SPEC; decide David (ver §4). |
| CAP-11 · Ayuda escrita de captura | David | A: diferir. | Coincide con el 2026-11-09: se decide cuando exista la ayuda escrita. | Hecha (nada que construir). |
| CAP-12 · Aprobación de la clínica | David | A: quitar la aprobación y dejar solo la casilla. | Construida en el PR #146 (migración 222). | Hecha. |
| PRO-01 · Pasos omitidos y paralelos | David | B: cambiar el motor de rutas para que tengan efecto real. | El motor ignora hoy el tipo de nodo. PRO-57 resolvió metal con rutas alternas, más cercano a la opción A. | Choca con PRO-57; decide David (ver §4). |
| PRO-02 · Calidad: arrancar estricto | David | B: bloquear material incompleto, exigir causa y retorno solo con supervisor. | La instalación arranca estricta: `exigir_causa: true`, `retrabajo_regresa_a_estacion: true`, `materiales_incompletos: 'bloquear'` (`production-board-v2/apps/api/src/ajustes-fabrica.js:38`); solo la semilla de desarrollo es permisiva. | Hecha (verificado 2026-12-04). |
| PRO-03 · Plazos de aviso | David | A: 1 y 2 días. | Ya decidido en HR-4 (`DECISIONES-HOJA-RUTA-20261021.md`). El artefacto dice «Pedidos en revisión»; el doc, «Por aceptar». | Hecha. |

## 2. Respuestas con rol laboratorio del 2026-10-30 (artefacto «Decisiones pendientes»)

Guardadas entre las 03:37 y las 03:46 UTC. **No consta quién las escribió:** eran preguntas para David y quedaron con rol laboratorio (pudo ser David probando ese rol). Se registran tal cual.

| Punto | Responde | Respuesta | Qué implica | Estado |
|---|---|---|---|---|
| PLA-01 · Tope de archivo | Rol laboratorio | A: mantener 70 MiB. | Igual que §1. Falta alinear la SPEC (26 apariciones de «60 MiB»). | Solo documentada. |
| PLA-02 · Descuento por dentista | Rol laboratorio | C: «Conservarlo apagado, y cuando se encienda, debe haber una opción para seleccionar si se maneja para todos y otra opción donde se pueda seleccionar solo a qué dentistas se les aplica descuento y qué tipo de descuento. Los descuentos serán básicamente dos: "Pronto pago" y "Dentistas Premium"» | Es la versión que el 2026-11-09 recogió §1 PLA-02 y que sustituye C5. El detalle de los dos tipos ya no aplica. | Anulada por C1/C5 (ver §4). |
| PLA-03 · Cómo se maneja «pronto pago» | Rol laboratorio | C: «Lo habilita a mano la recepcionista porque le pagan en efectivo  o lo aplica porque le transfirieron todo el pago del trabajo» | C1 elimina el segmento. La idea de efectivo contra transferencia reaparece en C3, C4 y N2 del 2026-11-09. | Anulada por C1. |
| PLA-04 · Avisos por WhatsApp o correo | Rol laboratorio | A: solo en pantalla. | La opción pedía marcar la casilla como no disponible; hoy sigue activable con aviso ámbar. | Hecha. |
| PLA-05 · Preferencias que no hacen nada | Rol laboratorio | A: retirar las que no funcionan. | Mi cuenta sigue mostrando tema, idioma, zona horaria y atajos. | Solo documentada; sin construir. |
| PLA-06 · «Cerrar otras sesiones» | Rol laboratorio | A: cerrar también en el servicio de identidad. | El código lo marca como pendiente. | Solo documentada; sin construir. |
| PLA-07 · Alta por invitación | Rol laboratorio | A: dejar tal cual. | Falta solo documentar qué puestos pueden invitar. | Hecha. |
| PLA-08 · Retención y borrado de datos | Rol laboratorio | A: conservar todo hasta que lo pida un criterio legal. | Nada se borra ni se anonimiza. ARR-09 (aviso de privacidad) se ata a esta respuesta. | Hecha. |
| PLA-09 · Segundo factor | Rol laboratorio | A: sin segundo factor, mantiene la decisión del 2026-10-21. (La opción recomendada era B.) | Falta que la documentación no diga que es obligatorio. | Hecha. |
| PLA-10 · RFC y razón social | Rol laboratorio | C: «Se guarda como texto sin revisar. Recordar que para la  facturación vamos a conectarnos por API a un proveedor externo que no validará RFC y demás cosas» | Coincide con el CFDI por API de un proveedor (2026-10-29) y con ARR-07 del 2026-11-09. El RFC queda sin validar. | Hecha. |
| PLA-11 · Importar clientes desde Excel | Rol laboratorio | A: solo un Excel propio del laboratorio. | Coincide con ARR-06 del 2026-11-09. | Hecha. |
| PLA-12 · Vigencia del enlace de invitación | Rol laboratorio | A: 3 días. | 72 horas en el código. | Hecha. |
| CAP-01 · Prueba en boca y fecha compromiso | Rol laboratorio | B: «La fecha se recorre los días que el trabajo estuvo en prueba». | Contraria a la opción recomendada y a la SPEC («ninguna prueba mueve la fecha compromiso»). No está en el documento del 2026-11-09. | Choca con la SPEC; decide David (ver §4). |

## 3. Decisiones de David sobre inventario del 2026-10-30 (artefacto «Inventario · David»)

Guardadas entre las 20:11 y las 20:33 UTC; sin comentarios. Ninguna estaba registrada en `production-board-v2/docs/ERP-INVENTARIOS-DECISIONES-ABIERTAS.md`. La columna «Punto del cuestionario viejo» da la equivalencia con el laboratorio viejo.

| Punto | Punto del cuestionario viejo | Responde | Respuesta | Qué implica | Estado |
|---|---|---|---|---|---|
| D4 · Modificar reservas | INV-33 | David | A. Texto de la opción: «Solo cancelar (como hoy). Nada cambia: para modificar una reserva se cancela la del trabajo y se crea la correcta por la vía normal.» | Nada cambia: hoy las reservas solo se cancelan. | Como hoy y construida. |
| D5 · Piezas enteras o fracciones | SUP-15 | David | B: marca «pieza entera» por artículo; fracción solo con unidad abierta. | Indicador por artículo y validaciones que rechacen fracciones fuera de unidad abierta. Con esto se puede cerrar SUP-15. | Decidida y por construir. |
| D6 · Roles de consumo, traspaso y devolución | INV-35 | David | B: el técnico consume libre; Coordinación devuelve pero no traspasa; traspaso solo Almacén. | Hoy Coordinación aún traspasa. Confirmar que no choca con N5 (roles de director, asistente y jefa de producción). | Decidida y por construir. |
| D10 · Corregir costo posterior | FIN-14 | David | A: corrección hacia adelante. | Registro de corrección con permiso específico y documento de respaldo; sin recalcular lo ya informado. | Decidida y por construir. |
| D12 · Cierre mensual | FIN-13 | David | B: cierre mensual. | Congela los reportes del periodo; las correcciones posteriores entran en el mes abierto. Falta saber quién cierra y qué día. | Decidida y por construir. |
| D13 · Quién carga la merma | FIN-15 | David | B: repartir entre los trabajos que usaron el disco. | La merma del disco se imputa a esas órdenes; el remanente reutilizable no (David, 2026-12-16). | Construida el 2026-12-16 (migración 278), por la fracción atribuida de cada trabajo. |
| D14 · Fletes e importación al costo | FIN-16 | David | B: sumarlos cuando son relevantes y hay documento. | Depende de que el laboratorio pague o importe flete relevante; no ha respondido eso. | Cerrada el 2026-12-16: el laboratorio no paga fletes ni importa (David); no se construye. |
| D16 · Devolución a proveedor | INV-30 | David | C: «El laboratorio no maneja devoluciones a proveedores». | Choca con el laboratorio del 2026-11-09 §5: el proveedor descuenta sobre la factura y la devolución queda registrada contra el pedido. | Choca (decide David; ver §4). |
| D19 · Sobrante devuelto de producción | INV-32 | David | A: elige Almacén, como hoy. | Nada cambia. | Como hoy y construida. |
| D21 · Diferencias al recibir | INV-29 | David | B: con efectos; lo dañado aceptado va a cuarentena; lo rechazado no entra y sigue pendiente hasta recibirse o cerrarse con motivo. | Va ligada a la nota de crédito y a D16. El laboratorio (2026-11-09) apunta a la opción 3 de la ficha. | Decidida y por construir. |
| D22 · Reposición: entrega y seguridad | INV-27 | David | B: mínimo calculado = consumo diario × tiempo de entrega + días de seguridad; Almacén acepta o ajusta. | La ficha recomendaba mantener la regla hasta tener consumo real. Se cruza con COM-01. | Decidida y por construir. |
| D23 · FEFO | INV-34 | David | A: solo sugerencia, como hoy. | Nada cambia. | Como hoy y construida. |
| D25 · Aceptación contradicha | INV-44 | David | B: revisión obligatoria, ratificar o revocar con motivo. | Registro nuevo; nada se borra; aviso a quien aceptó. | Construida el 2026-12-16 (migración 277). |

## 4. Decide David

Estos puntos no se programan hasta que David responda. Donde dice «Prevalece» se aplica la regla de arriba, pero igual se confirma con él.

| Punto | Postura 1 | Postura 2 | Respuesta de David |
|---|---|---|---|
| CAP-01 · Pruebas y fecha compromiso | B del 2026-10-30: la fecha se recorre los días en prueba. | SPEC (2026-10-05, DEC-CAP-84 y C15): las pruebas no mueven la fecha. |  2026-11-10: «B: la fecha compromiso se recorre los días que el trabajo estuvo en prueba. Cambiar SPEC y código.» Hecha el 2026-12-04 (migración 252). |
| CAP-03 · «Aceptar y pasar a producción» | A del 2026-10-30: siempre la orden completa, sin casillas por trabajo. | 2026-10-21: casilla por trabajo. |  2026-11-10: «A: manda siempre la orden completa (confirma la del 2026-10-30; sustituye la casilla por trabajo del 2026-10-21).» |
| CAP-07 · Política de nómina | B del 2026-10-30: Dirección también cambia la política de nómina. | AUD-23 del 2026-10-22: Dirección no la cambia. N5 del 2026-11-09 rediseña los roles. |  2026-11-10: «A: Dirección puede cambiarla desde el sistema (confirma la del 2026-10-30; AUD-23 deja de aplicar).» |
| CAP-10 · Urgencia | B del 2026-10-30: las urgentes van primero y la fecha se adelanta N días; N sin definir. | N1 del 2026-11-09: la urgencia solo sale de la casilla «Urgencia por cliente». La SPEC dice que no hay días de urgencia. |  2026-11-10: «A: con la casilla de urgencia (N1) basta; la fecha no se adelanta.» |
| PRO-01 · Rutas con pasos omitidos y paralelos | B del 2026-10-30: cambiar el motor de rutas. | PRO-57 (2026-11-01): metal resuelto con rutas alternas, sin cambiar el motor. |  2026-11-10: «A: seguir con rutas alternas (PRO-57); no se cambia el motor.» |
| D16 · Devolución a proveedor | David, 2026-10-30: «el laboratorio no maneja devoluciones a proveedores». | Laboratorio, 2026-11-09 §5: el proveedor descuenta sobre la factura y la devolución queda registrada contra el pedido. Prevalece el del 2026-11-09. D21 depende de esto. |  2026-11-10: «A: sí existen; el proveedor descuenta sobre la factura y el sistema lo registra (manda el laboratorio del 2026-11-09 §5).» |
| PLA-02 y PLA-03 · Descuento del dentista y pronto pago | Respuestas del 2026-10-30 (PLA-02 B de David, PLA-02 C y PLA-03 C con rol laboratorio) y del 2026-11-09 (PLA-02 C). | C1 y C5 del 2026-11-09 las anulan. Confirmar el retiro del código del descuento de dentista (PR #135). |  2026-11-10: «A: se retira el código.» |
| PRO-01 · Lista de precios (con PRO-33) | La lista de precios que entregó el laboratorio en PRO-01 (§6) incluye «Guarda acetato (rígida/blanda) $250» y «Guarda acetato termomolde $300». | PRO-33 (§6): el laboratorio responde que no maneja guardas. Hoy el script de carga y la migración 218 las omiten. ¿Se quedan en el catálogo? (Lo mismo con «Encerado para prótesis» y «Diseño diagnóstico», que siguen en la lista.) |  2026-11-10: «A: quitar «Guarda acetato» (rígida/blanda y termomolde) del catálogo.» |
| Quién respondió PLA-01..12 en «Decisiones pendientes» | Constan con rol laboratorio, el 2026-10-30. | Eran preguntas para David. Si las escribió David probando ese rol, son decisiones suyas (por ejemplo PLA-09 A, que no era la recomendada). |  2026-11-10: «Se toman como respuestas de David; punto cerrado.» |

Además, antes de construir D4 hay que confirmar el rótulo de su opción A (ver §3).

## 5. Qué queda por construir de estas respuestas

- **PLA-01:** alinear la SPEC de captura a 70 MiB (hoy dice 60 MiB).
- **PLA-05:** ocultar en Mi cuenta las preferencias que no hacen nada.
- **PLA-06:** que «Cerrar otras sesiones» cierre también la sesión del proveedor de identidad.
- **PRO-02:** cargar al instalar los valores estrictos de Calidad (bloquear material incompleto, exigir causa, retorno con supervisor).
- **CAP-09:** agente de dictado con IA; diferida hasta después del arranque.
- **D5:** marca de pieza entera por artículo y validaciones de fracción.
- **D6:** quitar el traspaso a Coordinación; traspaso solo Almacén.
- **D10:** corrección de costo hacia adelante con permiso y respaldo.
- **D12:** cierre mensual que congela reportes.
- **D13:** repartir la merma del disco entre los trabajos que lo usaron. Construida el 2026-12-16 (migración 278).
- **D14:** sumar fletes e importación al costo si son relevantes y hay documento. Cerrada el 2026-12-16: el laboratorio no los tiene.
- **D21:** diferencias al recibir con efectos (cuarentena, pendiente); espera D16.
- **D22:** mínimo calculado con consumo, entrega y días de seguridad.
- **D25:** revisión obligatoria de la aceptación contradicha. Construida el 2026-12-16 (migración 277).
- **PRO-04:** Barras como línea propia (filtros, plazos y catálogo); **PRO-03:** tabla área-puesto.
- También quedaron solo documentadas, sin construir: **CAP-04** (cargar los valores iniciales de bloqueo al instalar; construido el 2026-11-27) y **CAP-06** (material de la línea en la reserva).

## 6. Respuestas del laboratorio del 2026-10-31 (artefacto «Producción · Laboratorio»)

Las 8 son de rol laboratorio, guardadas el 2026-10-31 entre las 19:12 y las 19:54 UTC, sin comentario. Hasta hoy solo constaban en el RELEVO y en `_privado/` (no versionado).

| Punto | Responde | Respuesta | Qué implica | Estado |
|---|---|---|---|---|
| PRO-01 · Lista real de productos | Laboratorio | C: pegó su lista de precios completa, en 10 grupos (texto abajo, condensado). | Se cargó al portal local con un script de `_privado/` (fuera de Git); el script omite lo que el laboratorio negó después (MXP, carillas oclusales, estampados, carillas MP/resta, guardas). La lista no está en ningún documento versionado y la importación de Excel no funciona (ARR-04 del 2026-11-09: el director 1 entrega el archivo). | Hecha con reservas; choca con PRO-33 en guardas (ver §4). **(Sustituido el 2026-12-17: la lista de precios 2026 se cargó completa, guardas incluidas; ver `DECISIONES-DISCREPANCIAS-SPEC.md`)** |
| PRO-03 · Responsable por área | Laboratorio | A: un puesto por área. Texto de la opción: «Un responsable (puesto) por área. Cada área tiene un puesto que responde por ella.» | Hoy el responsable de la estación es un usuario, no un puesto; falta una tabla área-puesto con los puestos de la clave de puestos. | Solo documentada; por construir. |
| PRO-04 · Líneas de producción | Laboratorio | C: «Fija, Removible, Implantología y Barras». | Barras pasa a ser línea propia: es cambio de código (filtros de órdenes y plazos solo conocen fija, removible e implanto). Hoy Barras va dentro de Implantología. Esperaba a David desde el 2026-10-31. | Solo documentada; «Barras» sin construir. |
| PRO-28 · Retirar productos de uso | Laboratorio | A: retirar de uso sin borrar. Texto de la opción: «Retirar de uso sin borrar. El producto o su ruta se marca 'fuera de uso': ya no se ofrece al capturar, pero sigue visible en órdenes viejas. Práctica común en laboratorios dentales de México; no es un dato de este laboratorio.» | Las rutas ya se desactivan y exigen reasignar antes. Falta el estado «pendiente de enrutamiento» y sustituir Calidad y Entrega (D-RUT-08). | Hecha en rutas; faltan variantes. |
| PRO-33 · Productos por flujo | Laboratorio | C: «El laboratorio no maneja guardas ni ortodoncia. Modelos de in integrado dentro de Fija, Remo e Implanto» (el texto trae erratas; «in» probablemente «impresión» o «Implanto»). | Aplicada por la migración 218 (se quitan ortodoncia, guardas y servicios). Siguen sin respuesta: flujo de carilla de porcelana, inlay, totales, parciales, flexibles y rebases. | Hecha la parte de guardas y ortodoncia; el resto sigue abierto. **(Sustituido el 2026-12-17: la lista de precios 2026 del laboratorio trae guardas y David decidió darlas de alta; ver `DECISIONES-DISCREPANCIAS-SPEC.md`)** |
| PRO-37 · Copias idénticas | Laboratorio | A: no hay copias. Texto de la opción: «No hay copias idénticas. El laboratorio no hace copias idénticas; si alguna vez ocurre, se captura como un trabajo nuevo. Práctica común en laboratorios dentales de México; no es un dato de este laboratorio.» | No existe campo de copias; nada que construir. | Hecha. |
| PRO-53 · Entradas a Dados | Laboratorio | B: parte del mismo trabajo. Texto de la opción: «Parte del mismo trabajo. Cada entrada es un paso más dentro del mismo trabajo. Práctica común en laboratorios dentales de México; no es un dato de este laboratorio.» | Dados es una sola estación. | Hecha. |
| PRO-57 · Metal y prueba en Metal-Porcelana | Laboratorio | A: lo indica el dentista. Texto de la opción: «Lo indica el dentista en la orden. El dentista pide en la orden si quiere prueba de metal y, si le importa, el tipo de metal.» | La ruta se deduce de la aleación y el tipo que indica el dentista. | Hecha en el PR #142 (migración 220). |

Texto literal de PRO-01 (la lista original, condensada; el artefacto la guarda como tabla):

```
1. Barras
Barra de zirconio sobre implantes (all on x) P1 — Con provisional PMMA $29,300 | Con provisional Nylon $24,300
Barra de zirconio sobre implantes (all on x) P2-P3 — Con provisional PMMA $32,600 | Con provisional Nylon $27,300
Barra de zirconio con refuerzo metálico sobre implantes (all on x) P1 — Con provisional PMMA $35,600 | Con provisional Nylon $28,300
Barra de zirconio con refuerzo metálico sobre implantes (all on x) P2-P3 — Con provisional PMMA $36,600 | Con provisional Nylon $31,600
Barra metálica con acrílico (all on x) $8,300
Barra metálica con aditamentos de semiprecisión y removible (incluida la prueba de CI, resina, rodillos) $11,600
2. Zirconio: Unidad monolítica (corona o incrustación) $1,400 | Corona sobre implantes $2,100 | Unidad estratificada $1,750 | Carillas $3,350
3. Disilicato: Unidad monolítica (corona, carilla o incrustación) $1,400 | Unidad estratificada (corona o carilla) $1,750 | Carillas $3,350
4. Metal Porcelana: Unidad $840 | Corona sobre implantes $2,100 | Carillas / Resta $350
5. Removibles: metal cromo unilateral $1,350 | bilateral $2,670 | metal flexible unilateral $1,870 | bilateral $3,700 | Carillas oclusales $760
6. Placas: Unilateral $1,690 | Bilateral $2,100 | Placa total (PT) $2,550 | PT + caracterizado $4,600 | Provisional bilateral $1,900 | Provisional unilateral $940
7. Flexible: Unilateral $1,350 | Bilateral $2,700
8. Otros: Inyección cerómero $770 | MXP (3 dientes) incrustaciones, coronas, 3/4 piezas $500 | Encerado para prótesis $300 | Guarda acetato (rígida/blanda) $250 | Guarda acetato termomolde $300 | Estampados individuales $600
9. Impresiones 3D: Diseño diagnóstico $150 P/U | Modelo impreso bilateral $200 | unilateral $150 | Modelo impreso $150 | Mini modelo impreso $80
10. Provisionales: Impreso en resina $250 | Prótesis de resina (color gris) $210 | PMMA P/U $600
```

## 7. Respuestas de David del 2026-11-10

Además de los 9 choques de §4, David decidió ese día estos 6 puntos. Prevalecen sobre lo anterior donde lo contradigan.

| Punto | Respuesta | Qué implica | Estado |
|---|---|---|---|
| PRO-08 · Plazos por línea | «A: 5/7/10 días; ajustar la semilla (hoy 6/8/9).» | Los plazos de fábrica por línea pasan a 5, 7 y 10 días; se cambia la semilla (`010_base_erp.js`). PRO-08 ya no se pregunta al laboratorio. | Hecha (2026-12-04): semilla 5/7/10 y fila 22 del plan de carga. |
| Piloto del escáner | «B: el escáner se prueba al final, cuando ya pasaron todas las demás pruebas; es un piloto aparte del de Diseño (HR-5).» | El piloto del escáner va al final del plan de pruebas y no se junta con el piloto de Diseño. | Por construir. |
| ARR-07 / FIN-02 · Proveedor de timbrado CFDI | «Después; aún no decide.» | No se elige proveedor todavía; ARR-07 y FIN-02 siguen sin respuesta. | Pendiente (después). |
| Respaldos automáticos | «A: autorizados.» | Se pueden construir los respaldos automáticos (paso 7 de `DECISIONES-RESPUESTAS-LABORATORIO-20261109.md` §4). | Por construir. |
| LOG-03 + LOG-04 · Devoluciones | «A: unir en una sola pregunta («a dónde van las devoluciones»).» | Las dos preguntas de Logística se funden en una. Quién corrige un envío en ruta (LOG-01) queda sin respuesta. | Registro. |
| Quién da de alta usuarios | «Solo el director 1 (N5 queda corregido: el director 2 no).» | Corrige N5 de `DECISIONES-RESPUESTAS-LABORATORIO-20261109.md` §12: el director 2 no da de alta usuarios. Sustituida por D7 (David, 2026-11-27): el director 2 también administra usuarios. | Por construir. |
