# P7 · Opción A · Informe final (noche del 2026-10-14 al 15)

Para David. Plan: [ERP-P7-PLAN-OPCION-A.md](ERP-P7-PLAN-OPCION-A.md). Informes por sprint: [0](ERP-P7-SPRINT-0-INFORME.md), [1](ERP-P7-SPRINT-1-INFORME.md), [2](ERP-P7-SPRINT-2-INFORME.md), [4a](ERP-P7-SPRINT-4A-INFORME.md), [4b](ERP-P7-SPRINT-4B-INFORME.md), [3](ERP-P7-SPRINT-3-INFORME.md). Evidencia: `../lab-inovatech-archivo/_analisis/p7-diagnostico-20261014/`.

## 1. Resultado

_RESULTADO_

## 2. La puerta P6 (mixta de cinco minutos, 20 actores, copia anual de 26 000 órdenes, PostgreSQL de 2 vCPU)

p95 en la ventana sostenida / presupuesto, ms. «Fría» es la ronda 1, la primera lectura de cada módulo tras arrancar la API.

| Ruta (presupuesto) | B0 (antes de A) | Sprint 2 | 4a | 4b | 3, ronda c | 3, ronda d |
|---|---|---|---|---|---|---|
| Producción Resumen (2 000) | 1 705–2 238 | 485 / 595 | 287 / 424 | 392 / 473 | 255 / 254 | _D_ |
| Producción corte (2 000) | 2 972–3 524 | 706 / 919 | 729 / 774 | 736 / 828 | 405 / 448 | _D_ |
| Órdenes corte (600) | 2 200–2 500 | 2 883 / 3 028 | 588 / **742** | **680 / 636** | 462 / 419 | _D_ |
| Salud (2 000) | 7 600–7 900 | **8 787 / 7 380** | 1 439 / 1 781 | 1 737 / 1 716 | 915 / 865 | _D_ |
| Consumo corte (1 000) | 5 000–6 400 | **4 682 / 4 709** | 669 / 857 | 766 / 790 | 521 / 456 | _D_ |
| Diferencias (4 000) | — | **6 822 / 5 831** | 126 / 175 | 68 / 111 | 121 / 140 | _D_ |
| Ronda fría: rutas fuera de presupuesto | 4 | 4 | 4–5 | 4 | **1 (Salud 2 027 / 2 174)** | _D_ |
| Arranque de la API (≤ 8 s) | 0,3 s | 0,3 s | 0,3 s | 0,3 s | 7,2 / 7,4 s | _D_ |
| RSS máximo (512 MiB) | 558–820 | 488 / 499 | 472 / 446 | 418 / 434 | 441 / 488 | _D_ |

## 3. Qué se construyó (todo en commits locales; nada subido)

1. **Productor único y refrescador del tablero** (sprint 1): una preparación por generación para todos los actores, proyectada por facetas; el refrescador la produce tras cada COMMIT con marca, con reserva para que ningún lector la recalcule; temporizador en las fronteras de hora, día y ventana de 30 días (D-A5c).
2. **Corte de Producción como descriptor sobre una versión por generación** (sprint 2, migración 102): ya no se copian ~100 páginas por actor; la página deriva las filas con el reloj del corte, con paridad exacta frente al canónico.
3. **Modelo compartido por segundo** (regla de cambio del sprint 2): los cortes y el Resumen del mismo segundo comparten un modelo; el transitorio de memoria bajó de ≈220 a ≈100 MB y el RSS quedó bajo 512 MiB.
4. **Refrescador de lecturas** (4a, extensión de D-A5b): Salud, auditoría de inventario, consumo, diferencias y corte de Órdenes se recalculan tras el COMMIT, fuera de las peticiones, solo para lo que alguien leyó en los últimos diez minutos. Esto es lo que eliminó la falla de la oleada posterior a la escritura.
5. **Consumo por conjuntos** (4a): paridad fila a fila en el clon anual; no movía la puerta pero baja el filtro «todas».
6. **Corte de Órdenes sobre versión de lectura compartida** (4b, migración 103).
7. **Arranque en caliente y versión precalculada** (sprint 3): la API prepara las lecturas compartidas antes de escuchar; el refrescador deja lista la versión del corte de Producción.

## 4. Lo que queda y lo que decide David

_PENDIENTES_

## 5. Ramas, commits y cómo verificar

_RAMAS_

## 6. Errores de procedimiento de esta noche

- Medí una corrida desde el mismo worktree que estaba editando (sprint 3): se detuvo, se descartó y desde entonces se mide desde un worktree fijo en el commit medido.
- Corrí pruebas mientras medía en dos ocasiones (primera corrida del sprint 2; dos corridas de solo Producción de la ronda c del sprint 3): esas corridas quedan marcadas y no se usan para conclusiones.
