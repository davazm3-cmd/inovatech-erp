# Registro del 2026-12-06: respuestas del laboratorio y decisiones de David que solo estaban en `PREGUNTAS-LABORATORIO.md`

Al limpiar `docs/PREGUNTAS-LABORATORIO.md` el 2026-12-06 (David: las filas contestadas se borran del registro y su respuesta
queda en un archivo de decisiones), se pasaron aquí las respuestas y decisiones que no constaban en ningún otro
`docs/DECISIONES-RESPUESTAS-LABORATORIO-*.md` ni en `docs/DECISIONES-DISCREPANCIAS-SPEC.md`. Tiene cuatro partes:

1. **Respuestas del laboratorio** (sección 1): las filas informativas de Inventario que citaban «Laboratorio · …» y la
   respuesta INV-54, que el laboratorio contestó el 2026-12-04.
2. **Decisiones de David que solo constaban en el registro** (sección 2): las filas «Ya resuelto» que citaban a David o una
   referencia que no existe. Se copian con su texto íntegro, tal como estaban (incluida su referencia original). Las
   respuestas de la sección 1 y las decisiones de David de la sección 2 tienen el valor que ya tenían en el registro; las
   notas sobre lo que hacía el sistema el 2026-11-19 son descripción de ese día, no reglas nuevas.
3. **Lo que no se pasa** (sección 3): PRO-21, D-DES-10, PRO-36, INV-24, REC-15/16/17/X6/X11, PRO-T5 y D-DES-05 citaban un archivo que no las contiene y volvieron a «Decide David» (D-DES-05 como valor aplicado por omisión).
4. **Notas informativas y de estado** (sección 4): filas «informativo» de Producción, Finanzas y Logística que describían lo que hacía el sistema; no son decisiones, se guardan porque las SPEC las citan.

## 1. Respuestas del laboratorio

### 1.1 Filas copiadas tal cual del registro

| id | Qué se decidió | Dónde constaba | Estado |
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

### 1.2 Respuesta sin comentario

| id | Pregunta | Respuesta | Fecha | Estado |
|---|---|---|---|---|
| INV-54 | **Máximos y mínimos.** El laboratorio escribió «el sistema no tiene máximos ni mínimos» (INV-28 b). ¿Hablan del sistema que usan hoy, o no quieren mínimos en el ERP? | **A**: hablan del sistema de hoy; sí quieren mínimos. Contestó en el cuestionario de Inventario, sin comentario. | 2026-12-04 | por construir con D22 (el mínimo calculado ya existe; INV-08, `DECISIONES-RESPUESTAS-LABORATORIO-20261030.md` §3) |

Origen de la pregunta: `DECISIONES-RESPUESTAS-LABORATORIO-20261123.md` §1 (INV-28). Con esta respuesta se cierra la duda abierta
de INV-28 que el registro dejaba como INV-54, y el posible choque D-3 de ese archivo no se da: quieren mínimos, que es lo que
el ERP ya calcula (D22), así que no cambia nada en la SPEC ni en el código.

## 2. Decisiones de David que solo constaban en el registro

Texto íntegro de las filas «Ya resuelto» tal como estaban el 2026-12-05 (`git show origin/dev:docs/PREGUNTAS-LABORATORIO.md`).
La columna «Dónde constaba» es la que traía la fila; donde dice «10-30», «11-09» o «ERP-DECISIONES-PENDIENTES.md» y el id no
aparece en ese archivo, esta sección es su única constancia.

| id | Qué se decidió | Dónde constaba | Estado |
|---|---|---|---|
| INV-01 | Dónde guardan el material: en una sola bodega (lo dijo el laboratorio; David, 2026-11-19). La instalación crea el almacén «Bodega»; el material en revisión se aparta con la retención por lote (cuarentena). | registro, David 2026-11-19 | resuelta en código |
| INV-18 | Material devuelto o sobrante: espera retenido por lote en la bodega (INV-01); quién decide se asigna con roles (David, 2026-11-19). | registro, David 2026-11-19 | no aplica |
| INV-25 | Quién hace qué en el almacén: no se pregunta (David, 2026-11-19). Lo asigna el administrador del laboratorio con los roles de Configuración; el rol «Almacén» ya recibe, ajusta, surte y resuelve, y quien contó no aprueba su propio conteo. Relacionadas: INV-15, INV-36, INV-28 | registro, David 2026-11-19 | no aplica |
| SUP-1 | Unidad de cobro: la da su lista de precios (por pieza, por arcada, unilateral y bilateral) (David, 2026-11-19). | registro, David 2026-11-19 | no aplica |
| SUP-14 | Pesar y medir: la equivalencia va en la plantilla de artículos; báscula y anotar a mano no configuran nada (David, 2026-11-19). | registro, David 2026-11-19 | no aplica |
| INV-39 | Códigos y anaquel: pide funciones que no existen; el material está en una sola bodega (INV-01) (David, 2026-11-19). | registro, David 2026-11-19 | no aplica |
| SUP-18 | Materiales especiales: pide funciones que no existen (vida útil de fresas, caducidad al abrir, material por máquina) (David, 2026-11-19). | registro, David 2026-11-19 | no aplica |
| PRO-35 | Quién empaca y quién entrega: no se pregunta, se asigna con los roles de Configuración. Ya se sabe que todas las líneas pasan por la misma Área de logística (David, 2026-11-19). | registro, David 2026-11-19 | no aplica |
| PRO-38 | Tablets, gafetes y wifi: no se pregunta, es compra e instalación del piloto. El sistema funciona con lector, cámara o tecleando el código y no tiene ajuste para esto (David, 2026-11-19). | registro, David 2026-11-19 | no aplica |
| PRO-45 | Pantalla del tablero: no se pregunta, el tablero ya existe y no hay nada que configurar (David, 2026-11-19). | registro, David 2026-11-19 | no aplica |
| PRO-15 | Hornos: la respuesta ya se tiene (sinterizado de 7 a 7.5 h, el horno trabaja solo de noche); contarlo como tiempo de máquina queda en «Decide David» (David, 2026-11-19). | registro, David 2026-11-19 | no aplica |
| CAL-12 | Reclamos: construir el registro de reclamos es diseño del producto; pasó a «Decide David» (David, 2026-11-19). | registro, David 2026-11-19 | no aplica |
| 3.3-01 | Foto de la etiqueta: «si caduca» ya es columna de la plantilla de artículos; temperatura y humedad no configuran nada (David, 2026-11-19). | registro, David 2026-11-19 | no aplica |
| BAR-05 | Barra metálica con acrílico: la pregunta BAR-02 ya pide cómo casa cada nombre de la lista con el flujo (David, 2026-11-19). | registro, David 2026-11-19 | no aplica |
| ESC-C1 | Etiquetas: no se pregunta (David, 2026-11-19). La impresora la maneja el sistema operativo de cada equipo y el sistema solo arma la etiqueta e imprime con el cuadro del navegador; impresora, papel y lugar donde se pega no cambian nada que el sistema configure. El laboratorio tiene impresora de tickets y de inyección a color. Relacionadas: ESC-C2, ESC-C3, LOG-05 | registro, David 2026-11-19 | no aplica |
| ESC-C4 | Colores por día y por ruta: ya los dio el laboratorio (Notion A1–A4, 2026-10-19, y foto de su calendario de reparto, `_privado/Calendario de zonas y colores de reparto (laboratorio, foto 2026-11-19).png`). Días: lunes naranja, martes rosa, miércoles azul cielo, jueves verde, viernes morado. Zonas por día: lunes Atlacomulco/Ixtlahuaca, Jilotepec, Metepec, CDMX, Ixtapan y Centro; martes Santiago, Lerma, Metepec, Centro, Valle y Zina; miércoles Atlacomulco/Ixtlahuaca, Jilotepec, Metepec, CDMX, Tenancingo, Centro y Zumpango; jueves Santiago, Lerma, Metepec, Centro, Xona y Zina; viernes Atlacomulco/Ixtlahuaca, Jilotepec, Metepec, CDMX, Tenancingo y Centro. Color por zona: Atlacomulco/Ixtlahuaca y Jilotepec rojo; Santiago y Lerma naranja; Metepec morado; CDMX rosa; Centro verde; Ixtapan y Tenancingo azul marino; Valle, Xona y Zumpango amarillo; Zina gris. Se construye el color por día y la etiqueta por ruta (David, 2026-11-19: «Constrúyelo»). Construido el 2026-11-19: las 13 zonas con su color y sus días quedan de fábrica (editables en Configuración › Zonas de entrega) y Empaque imprime la etiqueta del bulto con el color del día y el de la zona. Dónde y en qué se imprime no lo configura el sistema (como ESC-C1). La última fila, cortada en la foto, es Zumpango (solo miércoles; David, 2026-11-19); su color se toma de la franja amarilla visible y se cambia en Configuración si no es. Relacionadas: LOG-05, LOG-21, ESC-C1 | Notion A1–A4 (2026-10-19); foto 2026-11-19; David, 2026-11-19 | construido |
| ESC-G1 | El escáner se prueba al final, cuando ya pasaron todas las demás pruebas; es un piloto aparte del de Diseño (HR-5) (David, 2026-11-10). Técnico, acompañante y fecha se fijan cuando llegue ese momento. Relacionadas: ESC-G2, ESC-G3 | David, 2026-11-10 | por construir |
| PRO-T3 | Decidido (HR-4) | DECISIONES-HOJA-RUTA-20261021.md (HR-4) | hecho |
| PRO-T4 | Se aplica el turno de 9.5 h (N9) | 11-09 §12 | por construir |
| FIN-03 | Anulada por C3, C4 y C5 | 11-09 §3 | hecho |

## 3. Lo que no se pasa (volvió a «Decide David»)

Estas filas constaban como decididas con referencia a `DECISIONES-RESPUESTAS-LABORATORIO-20261030.md` o `…20261109.md`, pero el id no está en ese archivo y no se sabe qué se decidió, así que no se copian como decisiones: PRO-21, D-DES-10, PRO-36, INV-24 (D8), REC-15/16/17/X6/X11 (migración 218), PRO-T5 y D-DES-05 (cantidad del trabajo, valor por omisión). Están en la tabla «Decide David» de `docs/PREGUNTAS-LABORATORIO.md`. En la sección 2 quedan las filas cuyo origen sí es una decisión de David de la fecha que dice la fila, PRO-T3 y LOG-02 (HR-4 y HR-3 constan en `DECISIONES-HOJA-RUTA-20261021.md`), PRO-T4 (N9 consta en `DECISIONES-RESPUESTAS-LABORATORIO-20261109.md`) y FIN-03 (C3, C4 y C5 constan en `DECISIONES-RESPUESTAS-LABORATORIO-20261109.md` §3).

## 4. Notas informativas y de estado que traía el registro

Texto íntegro. Describen lo que hacía el sistema el 2026-11-19 o un estado de código; no son reglas.

| id | Qué se decidió | Dónde constaba | Estado |
|---|---|---|---|
| PRO-23 | Informativo: hoy el sistema rechaza las fechas compromiso que ya pasaron. Avísenos si necesitan registrarlas (por ejemplo, al regularizar órdenes viejas). | PL·PRO-23 | informativo |
| PRO-25 | Informativo: el KPI «Entregas a tiempo» cuenta como a tiempo una entrega antes de la fecha prometida. Avísenos si la quieren aparte como «antes». | PL·PRO-25 | informativo |
| PRO-27 | Informativo: el margen sobre el tiempo estándar para marcar un paso como lento es 10 % (fijo hoy). Avísenos si quieren otro. | PL·PRO-27; PD·D-RUT-10 | informativo |
| D-PRO-03 | Informativo: el tablero trae meta de 95 % de entregas a tiempo, saturación en 60, 85 y 100 % y pesos 45/25/15/15 (valores de ejemplo). Avísenos si la meta es otra. | PD·D-PRO-03; PL·PRO-10 | informativo |
| PRO-07 | Informativo: al aprobar Calidad el caso avanza solo, se puede regresar a un área anterior y lo entregado no se muestra en el tablero. Avísenos si quieren confirmación o ver lo entregado unas horas. | PL·PRO-07; DG·PRO-02; PL·CAL-02; PD·PRO-T2 | informativo |
| PRO-39 | Informativo: el PIN (4 a 8 dígitos) se pide solo cuando el código del gafete se teclea a mano; con lector o cámara basta el gafete. Lo de compartir tablet va en PRO-38. | PL·PRO-39 | informativo |
| PRO-52 | Informativo: las corridas de modelos siguen en la lista en papel; el sistema registra los pasos de cada orden, no las corridas. Avísenos si quieren registrarlas. | PL·PRO-52 | informativo |
| PRO-49, CAL-01, CAL-03 | Informativo: la lista de revisión de Calidad de ejemplo es ajuste, oclusión (mordida), color, acabado, identificación y observaciones, igual para todos los productos; el STL se revisa antes de Diseño sin lista formal; no hay condiciones técnicas por material registradas. Avísenos si la lista cambia por producto o si existen reglas escritas (mándelas). | PL·PRO-49; PL·CAL-01; PL·CAL-03 | informativo |
| CAL-10 | Informativo: al mandar a rehacer, el sistema pide elegir el área a la que regresa la pieza (la elige Calidad). Avísenos si debe volver siempre al área de origen. | PL·CAL-10 | informativo |
| DES-16 | Informativo: los indicadores de productividad por persona solo los ve quien tiene el permiso «Pagos y costos» y el sistema pide un mínimo de 5 trabajos. Avísenos si quieren otro mínimo. | PL·DES-16 | informativo |
| FIN-04 | Resuelta (`ajustes/base.js:46`) | dev | hecho |
| FIN-05 | Informativo: el pronóstico promedia las unidades entregadas por semana (`semanas_base_pronostico`, configurable) y no usa temporadas; parte de las órdenes nuevas desde el arranque (ARR-03). Si quieren temporadas desde el primer día, manden 12 meses de órdenes entregadas en Excel. | DG·FIN-05; `dominio/inteligencia.js:1404` | informativo |
| FIN-07 | El costeo ya lo hace el sistema | dev | hecho |
| LOG-02 | Decidido (HR-3) | DECISIONES-HOJA-RUTA-20261021.md (HR-3) | hecho |
| LOG-06 | Reabrir la conciliación de efectivo (`reabrirConciliacionEfectivo`, `comandos-caja.js`, con pruebas) | dev | hecho |
