# P7 · Puerta diurna: fronteras temporales de las lecturas refrescables — plan

> **Sin tope de memoria ni de CPU (David, 2026-11-18).** Se elimina cualquier tope de memoria o de CPU para la API, PostgreSQL, Keycloak y el portal. La prioridad es el rendimiento de la aplicación: usa la RAM y la CPU que necesite. Ninguna prueba, puerta, plan ni revisión reprueba o pide optimizar por memoria o CPU; se miden e informan solo para dimensionar el servidor. Las metas que deciden son los tiempos de respuesta que nota el usuario. Sustituye D-A3 (512 MiB y luego 1,25 GiB) y los 2 vCPU usados como meta en P6/P7; esas cifras de los informes son históricas. No son topes de este tipo el máximo de 70 MiB por archivo (R-145), los límites por IP (H-32) ni la cuota del Docker del Mac, que solo protege el equipo compartido: un resultado medido con esa cuota no define un límite del producto. Las metas o umbrales de memoria y CPU de este documento quedan sin efecto; las cifras son históricas.

Decisión de David (2026-10-15, «vamos con la 1»): extender el temporizador de fronteras (D-A5c) del tablero al
refrescador de lecturas, sin cambiar la frescura. Antecedentes: decisiones D-A3 (a)+(c) y D-A9 en
`ERP-DECISIONES-PENDIENTES.md` §4.14; diagnóstico en `ERP-P7-D-A3-INFORME.md`.

## 1. Hipótesis verificadas (evidencia de la mañana del 2026-10-15, sin corridas nuevas)

- **Consumo (diurno, comprobado):** la caché `consumo` vence cuando una UP entregada sale de la ventana de N días
  (`operaciones.js`, `__vence_ms`). El temporizador D-A5c solo cubre el tablero, así que de día el primer lector tras
  esa frontera produce dentro de su petición. Misses `expired` de `consumo`: 0 en la corrida nocturna
  (`p7_fin2_mixto_1`) y 1–2 por corrida de día; el 1 432 ms del control del Mac es una lectura sola en t = 300 s.
- **Órdenes (no diurno):** `corte_ordenes` no tiene misses `expired`. Su máximo está siempre en la oleada posterior a
  la escritura: 590 ms de noche y 559 de día en el Mac, 812–824 en Linux (la escritura misma: 266 frente a 709 ms).
  Queda como diagnóstico aparte con desglose por fases en Linux.
- La 4c (Consumo como descriptor) no ataca ninguna de las dos: el costo es el recálculo, no la copia por actor.

## 2. Trabajo

1. `crearCacheLectura` (refrescables): cada clave reciente recuerda el vencimiento de la entrada que la sirvió y la
   caché expone `proximoVencimiento()` (mínimo entre las claves usadas en los últimos diez minutos) y avisa al
   registro cuando cambia.
2. `crearRefrescadorLecturas`: un temporizador al menor vencimiento; al dispararse refresca solo las cachés vencidas
   (sus claves recientes), en serie y con su conexión propia, con la misma coalescencia. Si el reloj de la base va por
   detrás del de Node, reintenta a los 500 ms. Contadores `fronteras` y `fronteras_programadas`.
3. Prueba en `refrescador-lecturas.test.js`: una UP entregada que sale de la ventana en ~1,5 s; tras la frontera el
   refrescador produce y el lector siguiente de consumo no produce.

## 3. Meta dura (puerta mixta ×2 en horario activo, ≥ 08:00, Linux `--api-contenedor` y control en el Mac)

- Lectores de `consumo`: 0 misses `expired`.
- Corte de Consumo p95 ≤ 1 000 ms en la ventana sostenida.
- Ninguna otra ruta sale de su presupuesto por el trabajo añadido; se reportan `fronteras` del refrescador de lecturas.
- `VmHWM` en Linux ≤ 1,25 GiB (D-A3 a).

## 4. Puerta de abandono

Si alguna otra ruta sale de presupuesto por los refrescos de frontera (comparado con las corridas de la mañana a la
misma hora), o el refrescador de lecturas dispara más de un refresco por minuto de media en Consumo, se revierte y se
propone a David la opción 2 (agrupar las salidas por minuto). Tope: un día.
