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
