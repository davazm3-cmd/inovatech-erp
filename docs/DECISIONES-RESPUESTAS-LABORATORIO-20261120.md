# Decisiones de David · 2026-11-20

Decisión de David sobre la frescura de cuatro listas, tomada tras la repetición de la jornada 26k en el entorno de
rendimiento. Prevalece sobre la SPEC, el código, las pruebas y los documentos que la contradigan, según la regla de
`DECISIONES-RESPUESTAS-LABORATORIO-20261109.md`. Cada cambio que la aplique cita «LIS-30, 2026-11-20» en su commit o PR.

Fuente de los datos: `inovatech-resultados-rendimiento/repeticion-jornada-26k/` (fuera del repositorio):
`INFORME-REPETICION-20261120.md` y `PROPUESTA-LECTURAS-30S-20261120.md`.

## 1. Decisión

| Punto | Decide | Decisión | Estado |
|---|---|---|---|
| LIS-30 · Frescura de cuatro listas | David | Las listas de **Órdenes, Tablero de producción, Consumo UP y Diferencias** pueden mostrar datos de hasta **30 s** de antigüedad. | Decidido el 2026-11-20, por construir |
| LIS-30a · El autor | David | Quien hizo el cambio lo ve de inmediato en su propia sesión. | Decidido el 2026-11-20, por construir |
| LIS-30b · Panel | David | El resumen del panel se queda en **60 s**, la decisión del 2026-10-17. | Vigente, sin cambio |
| LIS-30c · Diseño | David | Se construye la opción 3a con N = 30 s, más la parte de 3c: la consulta de Diferencias y el precalentado al arrancar. La opción 3b, invalidar solo lo que depende de cada escritura, queda en espera hasta medir 3a. | Aprobado el 2026-11-20, por construir |
| LIS-30d · Respuestas al plan (2026-11-26) | David | `ERP_FRESCURA_LISTAS_S` acepta de 1 a 30 s, 30 de fábrica; 31 se rechaza. Para el autor: lectura exacta y, en pantalla, la fila con la respuesta del comando, solo en la web y sin ampliar la API (se parchea donde la respuesta trae lo que muestra la fila: Tablero de producción). Solo las cuatro listas: corregir orden y abrir la entrega quedan como están. El precalentado se queda en 7 s. El recálculo por tandas queda fuera, con 3b. La meta de Diferencias es su presupuesto vigente, 4 s de p95. Fuera de producción `ERP_FRESCURA_LISTAS_S` también acepta 0 (listas siempre exactas); con `APP_ENV=produccion`, 0 no arranca. El arnés de pruebas arranca la API con 0, porque sus suites siembran datos sin pasar por ella; la suite de LIS-30 pide 30 s y prueba que lo escrito sin pasar por la API aparece en 30 s o menos. | Construido en `feat/lis-30` (2026-11-26) |

## 2. Qué implica

- **Sustituye en parte** la decisión del 2026-10-18 de que Diferencias y Consumo por UP «se quedan exactos, al momento».
  También sustituye en parte la regla del 2026-10-17 de que el tablero de Producción y las listas de trabajo «siguen al
  momento», solo para estas cuatro listas (`production-board-v2/docs/ERP-P7-FRESCURA-PLAN.md`).
- **El límite de 30 s es un tope, no un promedio.** Ninguna lectura de esas listas recibe una foto de más de 30 s.
  La edad se mide desde la hora de la foto. Si no hay foto de 30 s o menos, se lee el dato exacto.
- **Se quedan exactas** las pantallas que no son esas cuatro listas: estación y escaneo, detalle de orden, cotización y
  aprobación, avance e inspección de unidad, surtido, existencias y registro de consumo, pagos, estado de cuenta, saldos
  y crédito, y entregas y logística.
- **Toda escritura se sigue validando contra la base viva.** Una lista atrasada no permite escribir sobre un dato viejo:
  el ERP responde 409. Que la pantalla se refresque sola tras ese 409 y lo diga ya ocurre en el Tablero de producción y en
  las acciones de la orden; en **Diferencias y Consumo UP está por construir** (hoy solo muestran un aviso genérico).
- **Las pantallas de las cuatro listas mostrarán la hora de la foto** con «Actualizado hace…»: **por construir** en las
  cuatro, incluidas Diferencias y Consumo UP.

## 3. Pendiente

- La construcción espera la orden de David: rama base y plan por pasos en
  `PROPUESTA-LECTURAS-30S-20261120.md` §9 y §10.
- Los documentos que hoy afirman que estas listas son exactas se listan ahí, en §11. No se editaron.
