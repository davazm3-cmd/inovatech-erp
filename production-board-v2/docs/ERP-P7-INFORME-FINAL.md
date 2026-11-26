# P7 · Opción A · Informe final (noche del 2026-10-14 al 15)

> **Sin tope de memoria ni de CPU (David, 2026-11-18).** Se elimina cualquier tope de memoria o de CPU para la API, PostgreSQL, Keycloak y el portal. La prioridad es el rendimiento de la aplicación: usa la RAM y la CPU que necesite. Ninguna prueba, puerta, plan ni revisión reprueba o pide optimizar por memoria o CPU; se miden e informan solo para dimensionar el servidor. Las metas que deciden son los tiempos de respuesta que nota el usuario. Sustituye D-A3 (512 MiB y luego 1,25 GiB) y los 2 vCPU usados como meta en P6/P7; esas cifras de los informes son históricas. No son topes de este tipo el máximo de 70 MiB por archivo (R-145), los límites por IP (H-32) ni la cuota del Docker del Mac, que solo protege el equipo compartido: un resultado medido con esa cuota no define un límite del producto. Las metas o umbrales de memoria y CPU de este documento quedan sin efecto; las cifras son históricas.

Para David. Plan: [ERP-P7-PLAN-OPCION-A.md](ERP-P7-PLAN-OPCION-A.md). Informes por sprint: [0](ERP-P7-SPRINT-0-INFORME.md), [1](ERP-P7-SPRINT-1-INFORME.md), [2](ERP-P7-SPRINT-2-INFORME.md), [4a](ERP-P7-SPRINT-4A-INFORME.md), [4b](ERP-P7-SPRINT-4B-INFORME.md), [3](ERP-P7-SPRINT-3-INFORME.md). Evidencia: `../lab-inovatech-archivo/_analisis/p7-diagnostico-20261014/`.

> **Corrección del 2026-10-15, mañana (después de este informe).** Las corridas de este informe se hicieron entre la 01:00
> y las 07:30, sin actividad en los datos sintéticos (0 fronteras de la ventana de 30 días). En horario activo (08:00 en
> adelante) el mismo código **no pasa la puerta mixta ni en el Mac**: Consumo corte 1 432 ms (presupuesto 1 000), y en
> Linux el corte de Órdenes 812–1 007 ms (600). La memoria «RSS ≤ 512 MiB» medida en el Mac no es válida: en Linux la API
> llega a 0,8–1,4 GiB (`VmHWM`). Detalle, cifras y opciones en [ERP-P7-D-A3-INFORME.md](ERP-P7-D-A3-INFORME.md). El GO de
> abajo vale solo para la puerta nocturna.
>
> **Sprint 5:** la jornada de 10 h no se ejecutó; su procedimiento (`ERP-VOLUMEN-JORNADA-10H.md`) exige antes una puerta
> de cinco minutos en verde sobre el mismo SHA, y la diurna no lo está. La aceptación en Railway no se ejecutó: la sesión
> de la CLI local no tiene acceso al proyecto de rendimiento y su volumen tenía 575 MB libres (el plan pide ≥ 1 GB).

## 1. Resultado

**La puerta mixta de cinco minutos pasa en todo salvo un punto:** el primer cálculo de Salud justo después de arrancar la API (ronda fría) queda en 2 027, 2 174 y 2 270 ms frente a 2 000. Todo lo demás está en presupuesto en las dos repeticiones de la ronda c (8d3dec6) y en la corrida sobre el código final (424029b): la ventana sostenida completa, incluida la oleada posterior a la escritura que antes fallaba en cuatro módulos; las rondas 2 y 3; el resto de la ronda fría; el arranque (6,7–7,4 s, regla de 8 s) y la memoria en la puerta mixta (RSS 441–488 MiB, tope 512). El corte de Órdenes pasa con poco margen (419–590 ms frente a 600).

En la línea base (B0), la misma puerta fallaba en la oleada posterior a la escritura en Salud (7,6–7,9 s), Consumo (5–6,4 s), corte de Producción (3–3,5 s), Órdenes (2,2–2,5 s) y Resumen (1,7–2,2 s), y en la ronda fría en cuatro rutas.

Sobre la meta de 2 000 ms que preguntaste antes de dormir: se cumple en todas las rutas en operación normal; el único caso que la excede es el primer cálculo de Salud tras un reinicio, por 27–270 ms.

## 2. La puerta P6 (mixta de cinco minutos, 20 actores, copia anual de 26 000 órdenes, PostgreSQL de 2 vCPU)

p95 en la ventana sostenida / presupuesto, ms. «Fría» es la ronda 1, la primera lectura de cada módulo tras arrancar la API.

| Ruta (presupuesto) | B0 (antes de A) | Sprint 2 | 4a | 4b | 3, ronda c | Final (424029b) |
|---|---|---|---|---|---|---|
| Producción Resumen (2 000) | 1 705–2 238 | 485 / 595 | 287 / 424 | 392 / 473 | 255 / 254 | 492 |
| Producción corte (2 000) | 2 972–3 524 | 706 / 919 | 729 / 774 | 736 / 828 | 405 / 448 | 687 |
| Órdenes corte (600) | 2 200–2 500 | 2 883 / 3 028 | 588 / **742** | **680 / 636** | 462 / 419 | 590 |
| Salud (2 000) | 7 600–7 900 | **8 787 / 7 380** | 1 439 / 1 781 | 1 737 / 1 716 | 915 / 865 | 826 |
| Consumo corte (1 000) | 5 000–6 400 | **4 682 / 4 709** | 669 / 857 | 766 / 790 | 521 / 456 | 620 |
| Diferencias (4 000) | — | **6 822 / 5 831** | 126 / 175 | 68 / 111 | 121 / 140 | 75 |
| Ronda fría: rutas fuera de presupuesto | 4 | 4 | 4–5 | 4 | **1 (Salud 2 027 / 2 174)** | **1 (Salud 2 270)** |
| Arranque de la API (≤ 8 s) | 0,3 s | 0,3 s | 0,3 s | 0,3 s | 7,2 / 7,4 s | 6,7 s |
| RSS máximo (512 MiB) | 558–820 | 488 / 499 | 472 / 446 | 418 / 434 | 441 / 488 | 475 |

## 3. Qué se construyó (todo en commits locales; nada subido)

1. **Productor único y refrescador del tablero** (sprint 1): una preparación por generación para todos los actores, proyectada por facetas; el refrescador la produce tras cada COMMIT con marca, con reserva para que ningún lector la recalcule; temporizador en las fronteras de hora, día y ventana de 30 días (D-A5c).
2. **Corte de Producción como descriptor sobre una versión por generación** (sprint 2, migración 102): ya no se copian ~100 páginas por actor; la página deriva las filas con el reloj del corte, con paridad exacta frente al canónico.
3. **Modelo compartido por segundo** (regla de cambio del sprint 2): los cortes y el Resumen del mismo segundo comparten un modelo; el transitorio de memoria bajó de ≈220 a ≈100 MB y el RSS quedó bajo 512 MiB.
4. **Refrescador de lecturas** (4a, extensión de D-A5b): Salud, auditoría de inventario, consumo, diferencias y corte de Órdenes se recalculan tras el COMMIT, fuera de las peticiones, solo para lo que alguien leyó en los últimos diez minutos. Esto es lo que eliminó la falla de la oleada posterior a la escritura.
5. **Consumo por conjuntos** (4a): paridad fila a fila en el clon anual; no movía la puerta pero baja el filtro «todas».
6. **Corte de Órdenes sobre versión de lectura compartida** (4b, migración 103).
7. **Arranque en caliente y versión precalculada** (sprint 3): la API prepara las lecturas compartidas antes de escuchar; el refrescador deja lista la versión del corte de Producción.

## 4. Lo que queda y lo que decide David

1. **D-A4: ¿la ronda fría decide el GO?** Es lo único que separa la puerta del verde. Opciones: (a) aceptar que el primer cálculo de Salud tras un reinicio supere 2 s por menos de 0,2 s; (b) pedir una optimización de las consultas propias de Salud (salidas 405, coberturas 508, conflictos 302, brechas 457 ms en frío); (c) mantener la ronda fría como decisiva y seguir. Probé esta noche calentar Salud al arrancar con un perfil sintético: no bajó Salud y subió el arranque a 8,45 s; se revirtió.
2. **Extensión de D-A5b (aplicada por omisión, revisable):** el refrescador de lecturas recalcula Salud, consumo, diferencias, auditoría y corte de Órdenes tras cada tanda de commits, solo para lo leído en los últimos diez minutos. Es la pieza que más movió la puerta; su costo es trabajo de fondo en la base con escrituras continuas.
3. **Cambios de diseño declarados:** el modelo del tablero se comparte por segundo entre cortes y Resumen (el reloj del modelo es el del primero de ese segundo; la hora del corte no cambia); el arranque de la API tarda ≈7 s más porque prepara las lecturas antes de escuchar.
4. **Hallazgo H-P7-01 (previo, no corregido):** un evento de orden malformado en cuarentena hace que la lista de Diferencias sin filtros responda 500 para todo el laboratorio. Hay que decidir qué demanda cuenta cuando el último evento está en cuarentena.
5. **`erp-tablero-barras` (navegador):** falla igual antes del sprint 2 («la barra horizontal queda al pie del área visible», 751 ≠ 800); previa y ajena a P7.
6. **Sin autorización, no ejecutado:** push, PR, fusión a `dev`, despliegue y el sprint 5 (jornada de 10 h y aceptación en Railway). D-A1 (estricta), D-A2 (estricta) y D-A3 (512 MiB) siguen con su valor por omisión; la cadencia fija de 6 000 s se omitió por D-A4.
7. **Memoria al límite en solo Producción:** 509–513 MiB de RSS con el código final (en la puerta mixta 441–488). Si D-A3 confirma 512 MiB como límite del host, conviene acotar los calentadores de arranque o el número de versiones en memoria.
8. **No hecho del plan:** pieza 8 del sprint 1 (instantánea anterior con comprobación de marcas; la revisión mostró que debe evaluarla el productor), Diferencias con base por generación (4a, punto 3; no cambia la puerta) y el sprint 4c (Consumo como descriptor; su corte ya cumple). Las metas internas del sprint 2 para la página de Producción (p95 ≤ 60 ms) no se cumplen: queda en 113–212 ms, dentro de su presupuesto de 2 000.

## 5. Ramas, commits y cómo verificar

- Todo está en la rama local **`feat/p7-version-compartida`** (worktree `/private/tmp/inovatech-p7-railway`), que sale de a99dd4b (origin/dev + 25 commits de la línea anterior) y llega a la punta de esta noche. Las ramas intermedias (`feat/p7-s2-descriptor`, `feat/p7-s4a`, `feat/p7-s3-arranque`) son prefijos de ella y pueden borrarse. Nada se subió.
- Migraciones nuevas: **102** (versión del tablero de Producción) y **103** (versiones de lectura de Órdenes), con sus contratos de privilegios; probadas con `test:db-isolation`.
- Verificación final sobre la punta: `npm test` 317/317; `npm run test:api` **1 028/1 028**; `npm run test:db-isolation` 37 + 4 + 31; `npm run build` y `npm run lint` verdes; navegador `erp-browser` 13/13, `erp-paginacion-produccion` 4/4, `erp-paginacion-ordenes` 1/1 y `erp-paginacion-consumo` 1/1 (estas cuatro sobre b8705ab, cuyo código difiere de la punta solo en el precálculo acotado y la marca «guardándose» de las versiones). Mediciones sobre la punta: puerta mixta (solo falla Salud fría), solo Producción sin fallos (RSS 513 MiB, al límite: en ese modo las cachés de los demás módulos se calientan al arrancar aunque nadie las use) y una escritura por segundo sin fallos (2 versiones precalculadas, RSS 471 MiB).
- Para repetir la puerta: `dev/erp/entorno-prueba.mjs --caso <caso> --sin-servidores -- node dev/erp/volumen/clonar-evidencia.mjs innovatech_erp_local_test_p5_anual26000 dev/erp/volumen/verificar-concurrencia.mjs --resultado <json> --modo mixto --rondas 3 --segundos 300 --pausa-ms 60000 --intervalo-escritura-ms 360000 --primera-fria --primero-corte-produccion --preparar-cola --escrituras --diagnostico-event-loop --perfil-cpu`, con `ERP_COMPOSE_PROJECT=inovatech-escala-20261009 ERP_DB_PORT=55465 ERP_OIDC_PORT=58092`.

## 6. Errores de procedimiento de esta noche

- Medí una corrida desde el mismo worktree que estaba editando (sprint 3): se detuvo, se descartó y desde entonces se mide desde un worktree fijo en el commit medido.
- Corrí pruebas mientras medía en dos ocasiones (primera corrida del sprint 2; dos corridas de solo Producción de la ronda c del sprint 3, que además arrancaron con el worktree de medición recién movido): quedan marcadas y no se usan para conclusiones.
- Probé un calentador de Salud (e50e27f) que empeoró el arranque; se revirtió (5749cd8) y la ronda d se detuvo.
