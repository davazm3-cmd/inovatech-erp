# Decisiones de David sobre discrepancias SPEC–código

Registro único de lo que David decide cuando la SPEC (`docs/specs/`) y el código se contradicen y ninguna decisión
anotada lo resuelve. Tiene la misma autoridad que `docs/DECISIONES-RESPUESTAS-LABORATORIO-*.md` (AGENTS.md, §Dominio y
seguridad). La regla completa está en `REVIEW.md`, §Discrepancias SPEC–código.

- Antes de preguntarle a David por una discrepancia, buscar aquí si ya la decidió.
- Una fila por decisión. Si la salida cambia la SPEC, la SPEC se actualiza en el mismo PR.
- Salidas posibles:
  - prevalece la SPEC;
  - prevalece el código y se actualiza la SPEC;
  - manda el levantamiento, con la respuesta que dicta David;
  - manda el levantamiento, pendiente, con la fila de `docs/PREGUNTAS-LABORATORIO.md`. En este caso no se cambia la SPEC
    ni el código mientras tanto.

| Fecha | PR | Qué chocaba (SPEC y código, con cita) | Salida elegida |
|---|---|---|---|
