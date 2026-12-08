# Respuestas del laboratorio · 2026-11-27

El laboratorio mandó a David, fuera del cuestionario y por mensaje, los datos que debe traer la orden de una barra. David
lo pasó el 2026-11-27 para anotarlo en el repositorio. Responde el rol laboratorio.

## Regla de aplicación

- Rige la misma regla que en `DECISIONES-RESPUESTAS-LABORATORIO-20261109.md`: esta respuesta prevalece sobre la SPEC, el
  código, las semillas y las pruebas que la contradigan.
- Para BAR-11 prevalece sobre la respuesta del 2026-11-23 (`DECISIONES-RESPUESTAS-LABORATORIO-20261123.md` §1) en lo
  que cambia. Lo que esa respuesta pedía y esta no contradice se queda.
- Cada cambio que la aplique cita el punto en su commit o PR, por ejemplo «BAR-11, 2026-11-27».
- La respuesta va tal como la escribió el laboratorio, entre comillas.

## 1. Respuesta

### Barras: datos de la orden de una barra (BAR-11)

Canal: mensaje del laboratorio a David, 2026-11-27. Texto literal:

> «1. Marca del implante y tipo de conexión
> 2. Aditamento, que para barras es un pilar que siempre se debe utilizar en las barras y de este pilar se debe saber la
> altura, el diámetro y de ser posible el código de referencia
> 3. El color de lo que se va a realizar
> 4. Tipo de barra que se va a realizar
> En caso de tener duda el dentista, debemos poner un botón que cuando lo oprima el dentista se convierta en un cuadro de
> texto donde el dentista pueda expresar libremente sus dudas.»

| Dato | Qué pide | Cambio frente a BAR-11 del 2026-11-23 |
|---|---|---|
| Marca y conexión del implante | Marca del implante y tipo de conexión. | Sin cambio. |
| Pilar | Toda barra lleva pilar. Del pilar se piden la altura y el diámetro. El código de referencia es opcional: «de ser posible». | El pilar es obligatorio en toda barra. Se pide el diámetro y ya no el «ancho»: el campo es «Diámetro». El código de referencia es nuevo y opcional. |
| Color | El color de lo que se va a realizar. | Dato nuevo. |
| Tipo de barra | El tipo de barra que se va a realizar. | Sin cambio. |
| Nombre del paciente | No lo menciona. | Se queda, porque esta respuesta no lo contradice. |
| Dudas del dentista | Un botón que, al oprimirlo, se convierte en un cuadro de texto libre donde el dentista escribe sus dudas. | Nuevo. |

Estado:
- **Hecho:** el campo del pilar se llama «Diámetro» (PR #253). Ya no se pide como «ancho».
- **Hecho (2026-12-06, rama `feat/barras-datos-orden`, migración 256):** David aprobó la propuesta («de acuerdo, aplica tu
  propuesta a Barras»). Pilar del implante por implante (altura y diámetro obligatorios, código de referencia opcional),
  color obligatorio, validación al enviar, registrar y aceptar, y botón de dudas que no bloquea. Ver
  `docs/DECISIONES-DISCREPANCIAS-SPEC.md`, fila del 2026-12-06.

## 2. Dudas nuevas

Ninguna. Lo escrito contesta lo que se preguntó en BAR-11.

## 3. Choques con la SPEC o el código

No hay choque: la SPEC deja los datos obligatorios de la barra para BAR-11 (`docs/specs/SPEC-CAPTURA-ORDEN.md`, Barras como
cuarto tipo de trabajo), y el código no pide «ancho». Lo que sí hay es una brecha entre esta respuesta y
el código, que queda «por construir»:
- Marca y conexión: un concepto con la política «obligatorio» ya impide aprobar la orden si faltan (CA-041,
  `docs/specs/CONCILIACION-CAPTURA-ORDEN.md`); los conceptos de Barras del catálogo real los tienen hoy como «aviso».
- Altura y diámetro del pilar y color: hoy se pueden pedir, pero no hay forma de hacerlos obligatorios.
- Código de referencia del pilar y botón de dudas: no existen.
