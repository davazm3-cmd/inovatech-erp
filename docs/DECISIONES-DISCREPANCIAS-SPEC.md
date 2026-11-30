# Decisiones de David sobre discrepancias SPEC–código

Registro único de lo que David decide cuando la SPEC (`docs/specs/`) y el código se contradicen y ninguna decisión
anotada lo resuelve. Tiene la misma autoridad que `docs/DECISIONES-RESPUESTAS-LABORATORIO-*.md` (AGENTS.md, §Dominio y
seguridad). La regla completa está en `REVIEW.md`, §Discrepancias SPEC–código.

- Antes de preguntarle a David por una discrepancia, buscar aquí si ya la decidió.
- Una fila por decisión. Si la salida cambia la SPEC, la SPEC se actualiza en el mismo PR.
- «Regla dictada» es lo que queda decidido en palabras de David: la regla que manda desde ese día, incluida la respuesta
  que dicta cuando el levantamiento ya la tiene. Si la salida es solo elegir entre SPEC y código, basta decir cuál.
- Salidas posibles:
  - prevalece la SPEC;
  - prevalece el código y se actualiza la SPEC;
  - manda el levantamiento, con la respuesta que dicta David;
  - manda el levantamiento, pendiente, con la fila de `docs/PREGUNTAS-LABORATORIO.md`. En este caso no se cambia la SPEC
    ni el código mientras tanto.

## Cierre de un punto pendiente del laboratorio
Cuando el laboratorio contesta un punto que quedó pendiente con fila en `docs/PREGUNTAS-LABORATORIO.md`:
1. La respuesta se anota en el archivo de decisiones del laboratorio (`docs/DECISIONES-RESPUESTAS-LABORATORIO-<fecha>.md`).
2. La fila de `docs/PREGUNTAS-LABORATORIO.md` pasa de las abiertas a «Ya resuelto» de su área, con la fecha y, en
   «Dónde consta», la referencia a esa respuesta (convención del propio archivo, «Cómo se actualiza»). En «Estado», los
   valores que el archivo ya usa: «por construir» hasta que la SPEC y el código se ajusten, y «hecho» después.
3. Se agrega aquí una fila nueva con la salida «manda el levantamiento» y la respuesta del laboratorio como regla dictada.
   La fila de esta tabla que dejó el punto pendiente (no la de `PREGUNTAS-LABORATORIO.md`) se conserva sin editar, como registro de cuándo se abrió (David, 2026-11-24).
4. La SPEC y el código se ajustan en un PR.

## Decisiones

| Fecha | PR | Qué chocaba (SPEC y código, con cita) | Salida elegida | Regla dictada |
|---|---|---|---|---|
| 2026-11-26 | rama `docs/cuestionarios-1126` | Respuesta del laboratorio INV-12 (d), 2026-11-19: avisar de una orden aprobada sin avance «Después de 1 día habil» (`DECISIONES-RESPUESTAS-LABORATORIO-20261123.md` §1 y §3, D-1). El código cuenta días naturales: `inventario.reservas.dias_sin_avance` (`production-board-v2/apps/api/src/ajustes/inventarios.js:58`) se compara con la fecha del laboratorio menos la del último avance (`production-board-v2/apps/api/src/dominio/reservas.js:130`); D2 (b) solo lo hizo configurable. | Manda el levantamiento | El aviso de orden aprobada sin avance cuenta días hábiles, reusando el calendario hábil que ya existe en Captura (`leerCalendarioCaptura`, `production-board-v2/apps/api/src/dominio/captura-fechas.js`). El aviso de LOG-07 (48 horas sin sábados ni domingos) usa el mismo calendario. Se construye en su propio PR cuando David lo diga (`production-board-v2/docs/ERP-PENDIENTES.md`). |
| 2026-11-27 | rama `fix/segmento-historico-direccion` | SPEC `SPEC-CAPTURA-ORDEN.md` (§5.15, `price_origin`): `segmento` y `segmento_excepcion` solo en lo histórico. Código: `captura-cotizacion.js` (`precio_conservado`) rechazaba con 400 `DATOS_INVALIDOS` toda la cotización si la línea anterior venía de segmento y el concepto estaba inactivo. | Decisión de David | «Quita precio viejo de segmento»: el precio conservado de origen segmento se descarta, la línea queda sin precio y la orden se puede recotizar; nunca se rechaza el guardado ni se inventa otro precio (D5 de `DECISIONES-RESPUESTAS-LABORATORIO-20261109.md`). |
| 2026-11-27 | A1 (`feat/a1-dinero`) | Tarea A1 de la auditoría a6d120d: «una sola retención activa por lote y motivo»; migración `234_retencion_activa_unica.sql`: única por (laboratorio, lote, `kind`, almacén) con `released_at IS NULL AND recall_id IS NULL`, así que una retención de recall convive con una manual del mismo lote | Prevalece el código | Una sola retención activa por lote, motivo y almacén; las retenciones de un recall no cuentan para ese límite. |
| 2026-11-27 | A1 (`feat/a1-dinero`) | Sin regla anotada: `reversarPago` (`modulos/finanzas.js`) reversaba el pago de un anticipo sin tocarlo, y `revisarAnticipo` (`dominio/pago-anticipado.js`) podía validarlo después (anticipo «validado» con pago reversado) | Manda el levantamiento, con la respuesta que dicta David (decisión C11 aplicada en los dos sentidos) | Al reversar a mano en Finanzas un pago que es anticipo de una orden, en la misma transacción el anticipo por validar pasa a «rechazado», con motivo «Pago reversado en Finanzas: <motivo del reverso>», el mismo evento en la orden y el mismo aviso que el rechazo de Caja (`finanzas.anticipo_rechazado`). Validar un anticipo cuyo pago ya está reversado da 409 con mensaje claro. Rechazarlo no sobrescribe un reverso anterior. El anticipo ya «validado» cuyo pago se reversa: ver la fila siguiente (David, 2026-11-27). |
| 2026-11-27 | A1 (`feat/a1-dinero`) | Sin regla anotada: con el anticipo ya «validado», el reverso manual de su pago lo dejaba «validado» (la cotización seguía mostrando el descuento y no se podía registrar otro anticipo); `guard_order_prepayment` (225) solo dejaba revisar una vez | Decide David | Al reversar a mano el pago de un anticipo ya «validado», el anticipo pasa a «rechazado» igual que el que estaba por validar (motivo, evento y aviso). La base solo permite validado → rechazado con el pago ya reversado (`233_anticipo_validado_reversado.sql`). El cargo ya emitido con el descuento no se toca: el aviso dice que lo conserva para que Dirección decida si corresponde un ajuste; el aviso del rechazo de Caja lo dice igual cuando el cargo ya salió con el descuento. Ese cargo sigue valiendo para incorporar el resto de la orden aunque el anticipo quede rechazado. |
| 2026-11-28 | rama `docs/spec-produccion` (parte 3 de `feat/ui-produccion-v2`) | SPEC `SPEC-PRODUCCION.md` RP-24: el pronóstico de la semana resta a la capacidad las unidades frenadas en el cuello de botella, materiales y calidad. Código: `shared/flujo/motor.js` (`computeForecast`, `pasos`) resta retrabajo y carga insuficiente en la estación limitante. | Manda el levantamiento, pendiente: `PREGUNTAS-LABORATORIO.md` PRO-67 | Sin regla hasta que conteste el laboratorio; no se cambia la SPEC ni el motor, la pantalla muestra los pasos actuales del motor. |
