# Respuestas del laboratorio que solo constaban en el registro de preguntas (pasadas el 2026-12-06)

Estas respuestas y notas solo constaban en las tablas «Ya resuelto» de `docs/PREGUNTAS-LABORATORIO.md` y no estaban en ningún
otro `docs/DECISIONES-RESPUESTAS-LABORATORIO-*.md`. Se pasaron aquí el 2026-12-06, al limpiar el registro (David,
2026-12-06: las filas contestadas se borran del registro y la respuesta queda en el archivo de decisiones del laboratorio).
Las filas de Inventario se copian tal cual estaban, con su redacción, su referencia y su estado; la respuesta de INV-54 no
constaba en ninguna parte del repositorio y se registra al final. Este archivo prevalece sobre la SPEC, el código, las
semillas y las pruebas, igual que los demás de su tipo.

## 1. Filas copiadas tal cual del registro

| id | Qué se decidió | Dónde consta | Estado |
|---|---|---|---|
| INV-16 | Informativo: las compras se aprueban por los directores (sin suplentes, 11-09 §5), el aprobador de otra persona ya está decidido y la tolerancia de recepción es 0 %, un solo porcentaje general. Avísenos si aceptan un pequeño excedente o si solo las compras grandes se aprueban (el criterio sale del archivo COM-03). | Laboratorio · INV-16; 11-09 §5 | informativo |
| INV-22, INV-23 | Informativo: hoy el material se rastrea solo por lote (sin disco por disco ni número de serie; D5 ya definió piezas enteras) y la atribución de unidades abiertas ya está construida (INV-24). Avísenos si necesitan identificar disco por disco o algún artículo con número de serie. | Laboratorio · INV-22; INV-23 | informativo |
| INV-26 (traslado) | Informativo: el traspaso entre almacenes es instantáneo. El laboratorio trabaja en un solo local: la pregunta de sedes no aplica (2026-11-19). | Laboratorio · INV-26 | informativo |
| INV-36 | Informativo: con sobrante, solo quien ajusta el inventario (Almacén) puede cerrar un disco o frasco abierto (D6). Avísenos si también el técnico debe poder cerrarlo. | Laboratorio · INV-36 | informativo |
| INV-37 | Informativo: ante el retiro de un lote por el fabricante (recall), el sistema calcula a quién afecta; el aviso a las clínicas es manual, con constancia. Avísenos si lo quieren desde el sistema. | Laboratorio · INV-37 | informativo |
| INV-42 | Informativo: no hay almacenes restringidos; el traspaso es solo de Almacén (D6). Avísenos si algún almacén debe ser de uso restringido. | Laboratorio · INV-42 | informativo |
| INV-43 | Informativo: se asume que no se guardan piezas fabricadas (modelos, aditamentos) como existencia. Avísenos si sí. | Laboratorio · INV-43 | informativo |
| INV-45, INV-48 | Informativo: la calificación de proveedores es manual A/B/C, sin evaluación por criterios; el flujo de solicitud, cotizaciones, selección y orden no exige un mínimo de cotizaciones. Las compras se piden y se siguen por WhatsApp y las hacen el director 1 (ordinarias) y la asistente de dirección (extraordinarias). Avísenos si quieren evaluación por criterios o un mínimo de cotizaciones. | Laboratorio · INV-45; INV-48; 11-09 §5 | informativo |
| INV-46 | Informativo: todo es en pesos (MXN). Avísenos si compran en dólares u otra moneda (se relaciona con D14, fletes). | Laboratorio · INV-46 | informativo |
| SUP-16 | Informativo: el sistema no tiene atributos técnicos; cada variante (tono, translucidez, espesor, cubos HT o LT) es un artículo distinto. En la plantilla de artículos, anótelas como renglones separados y diga cómo las nombran. | Laboratorio · SUP-16; DG·INV-03 | informativo |
| PRO-36 | Decidida (ver `ActualizadoHace.jsx`; el valor de 15 minutos del informe no se encontró en el código, parcial) | 10-30 | hecho |

## 2. Respuesta del laboratorio sin comentario

| id | Pregunta | Respuesta | Fecha | Estado |
|---|---|---|---|---|
| INV-54 | **Máximos y mínimos.** El laboratorio escribió «el sistema no tiene máximos ni mínimos» (INV-28 b). ¿Hablan del sistema que usan hoy, o no quieren mínimos en el ERP? | **A**: hablan del sistema de hoy; sí quieren mínimos. Contestó en el cuestionario de Inventario, sin comentario. | 2026-12-04 | por construir con D22 (el mínimo calculado ya existe; INV-08, `DECISIONES-RESPUESTAS-LABORATORIO-20261030.md` §3) |

Origen de la pregunta: `DECISIONES-RESPUESTAS-LABORATORIO-20261123.md` §1 (INV-28). Con esta respuesta se cierra la duda abierta
de INV-28 que el registro dejaba como INV-54, y el posible choque D-3 de ese archivo no se da: quieren mínimos, que es lo que
el ERP ya calcula (D22), así que no cambia nada en la SPEC ni en el código.
