# P7 · Opción A · Sprint 3: frescura, arranque en caliente e hilo de Node — informe

> **Nota (2026-11-26):** las cifras de memoria de este documento (512 MiB, 1,25 GiB, `VmHWM` como puerta) son
> históricas. Desde el 2026-11-18 no hay tope de memoria ni de CPU: la memoria se mide e informa, no reprueba (David;
> D-A3 en [ERP-DECISIONES-PENDIENTES.md](ERP-DECISIONES-PENDIENTES.md)).

Plan: [ERP-P7-PLAN-OPCION-A.md](ERP-P7-PLAN-OPCION-A.md) §3 «Sprint 3». Se ejecutó después del 4a y el 4b porque sus mediciones mostraron qué faltaba. Rama `feat/p7-s3-arranque` (sale de `feat/p7-s4a`, 41bf58c).

## 1. Puntos del plan

| Punto | Estado | Evidencia |
|---|---|---|
| 1. D-A1 (frescura). Por omisión, estricta: medir el peor caso con la escritura con UP | **Hecho en el sprint 1.** Con el COMMIT de un avance de UP 0,5 s antes de la oleada, el Resumen quedó en 1 040 ms (presupuesto 2 000) con un solo productor y 20 esperas de reserva | Informe del sprint 1, §2.2 |
| 2. D-A5c (temporizador en la frontera) | **Hecho en el sprint 1** (aplicada por omisión, revisable) | Informe del sprint 1, §2.3 |
| 3. `worker_thread` solo si el bucle de eventos sigue saturado | **No se adopta.** Con el modelo compartido por segundo (9de8fd6) el retraso del bucle por oleada quedó en 47–97 ms p95 (antes 100–1 212), por debajo de los 100 ms que el plan fija como meta del worker | Informe del 4a, §2 |
| 4. Cadencia fija mixta de 6 000 s | **No ejecutada.** Con D-A4 sin respuesta se aplica su valor por omisión (GO = cinco minutos), y el plan dice que entonces se omite | Plan §3, punto 4 |

## 2. Trabajo añadido por lo que mostraron las mediciones

- **Arranque en caliente** (0e6c797, 7bc5de9). Con `calentarConexiones` (servidor y arnés), antes de escuchar: el refrescador produce la preparación del tablero; el refrescador de lecturas produce las semillas (auditoría de inventario) y los calentadores de los módulos (corte de Órdenes y corte de Consumo con sus filtros por defecto, con y sin la faceta económica). Motivo: la ronda fría de la puerta (primera lectura de cada módulo tras arrancar la API) falló en todas las corridas desde B0. Costo: el arranque tarda ≈6 s más; un fallo de calentamiento no impide arrancar.
- **Salud refrescable** (2d73ac6). El refresco reutiliza las lecturas de otros módulos que hizo la petición original (su lector solo sirve lo ya leído) y aborta sin guardar si falta alguna; la clave de Salud incluye el estado de Equipos, así que si Equipos cambió el lector no usa la entrada refrescada. Motivo: en el 4b, el recálculo de Salud (≈1,7 s) en la oleada posterior a la escritura era el principal competidor en la base del corte de Órdenes.
- **Limpieza de cortes vencidos** a lo sumo cada 30 s por proceso (9a9bb6e): con 20 cortes simultáneos todos borraban las mismas filas y chocaban en REPEATABLE READ (un 40001 en la suite completa del 4b).

**Pruebas nuevas:** arranque del tablero (el primer lector no produce), semilla de la auditoría (Salud la reutiliza), calentadores de Órdenes y Consumo (el primer corte no produce), Salud refrescada igual a la calculada por una aplicación sin refrescador salvo la hora de la respuesta.

**Error de procedimiento registrado:** la primera puerta mixta de este sprint arrancó su API mientras yo editaba el código del mismo worktree; se detuvo, se descartó (`sprint-3/descartadas/`) y las mediciones se repitieron desde un worktree fijo en el commit medido (`/private/tmp/inovatech-p7-medicion`).

## 3. Mediciones (copia anual, 2 vCPU, configuración de D-A5a; `_analisis/p7-diagnostico-20261014/sprint-3/`)

**Diagnóstico en frío con trazas (7bc5de9, `P7_PHASE_TRACE=1`):** el arranque en caliente tarda 6,1 s antes de escuchar; en la ronda fría el corte de Producción bajó de 3,6–4,2 s a 742–788 ms y Salud de 7,7 s a 2,6–2,8 s. Fases de Salud en frío: salidas 405, coberturas 508, conflictos 302, brechas 457, fuentes 126 ms, auditoría 0,6 ms (caliente); la sonda de la cola de eventos (791 ms) solo corre con las trazas activadas.

**Puerta mixta de cinco minutos (p95 / presupuesto, ms):**

| Ruta | Ronda b, 7bc5de9 (mixto 1 / 2) | Ronda c, 8d3dec6 (mixto 1 / 2) |
|---|---|---|
| Ronda fría: Producción corte (2 000) | 816 / 862 | 611 / 784 |
| Ronda fría: Órdenes corte (600) | 209 / 120 | 124 / 107 |
| Ronda fría: Consumo corte (1 000) | 837 / 511 | 602 / 430 |
| Ronda fría: Diferencias (4 000) | 2 697 / 2 505 | 2 878 / 3 227 |
| Ronda fría: **Salud** (2 000) | 1 964 / 1 815 | **2 027 / 2 174** |
| Rondas 2 y 3 | todas en presupuesto | todas en presupuesto |
| Sostenida: **Órdenes corte** (600) | **698 / 729** | 462 / 419 |
| Sostenida: Salud (2 000) | 642 / 839 | 915 / 865 |
| Sostenida: Consumo corte (1 000) | 717 / 781 | 521 / 456 |
| Sostenida: Producción corte (2 000) | 717 / 841 | 405 / 448 |
| **Arranque de la API** (regla del arnés: 8 s) | **9 295 / 9 192** | 7 226 / 7 434 |
| RSS máximo (512 MiB) | 435 / 441 | 441 / 488 |
| Fallos de la puerta | arranque; Órdenes sostenida | solo Salud en la ronda fría |

En la ronda b la oleada posterior a la escritura subía todas las rutas a la vez (retraso del bucle 132 ms): el primer corte de Producción de la generación serializaba la versión (≈340 ms de hilo) y la insertaba. En la ronda c el refrescador deja la versión lista a los ≈5 s del COMMIT (si hubo cortes en los últimos diez minutos y no hay otro refresco esperando) y el arranque calienta en paralelo: el corte de Órdenes en esa oleada bajó a 462 / 419 ms y el arranque a 7,2–7,4 s. Con eso, **la ventana sostenida y las rondas 2 y 3 quedan en presupuesto en las dos repeticiones**; la única falla es el primer cálculo de Salud tras arrancar (27 y 174 ms sobre 2 000).

Salud es el único productor que no puede precalcularse al arrancar para los usuarios reales: su clave depende de la visibilidad del perfil y del estado de Equipos, que se lee con la sesión de quien consulta. La ronda d prueba un calentador que ejecuta una vez el cálculo de Salud con un perfil sintético, sin guardarlo, solo para calentar la base y los planes (e50e27f).

**Ronda d (e50e27f, calentador de Salud con perfil sintético y sin caché):** arranque 8 451 ms (regla de 8 s) y Salud en la ronda fría 2 258 ms, sin mejora frente a la ronda c. **Se revirtió** (5749cd8; el código final es el de 8d3dec6) y se detuvieron las corridas restantes de esa ronda.

## 4. Cierre del sprint 3 (2026-10-15 04:50)

| Meta dura (plan) | Resultado |
|---|---|
| Solo Producción: Resumen, corte y página dentro de presupuesto en ronda fría, oleada posterior a la escritura (orden y UP) y oleadas calientes | **Cumplida.** Ronda fría: corte 611–862 ms (antes 4 199–4 978); oleadas: corte ≤ 841, Resumen ≤ 571, página ≤ 212 ms (presupuesto 2 000) en las cuatro puertas mixtas de las rondas b y c; la corrida dedicada de solo Producción sobre el código final está en la verificación final |
| Meta blanda: cadencia fija | No ejecutada (D-A4 por omisión: GO = cinco minutos) |
| Regla: si D-A1 estricta y la espera tras la escritura con UP supera 2 000 ms, decisión de David | No se activa (1 040 ms en el sprint 1) |
| Regla: si el worker no baja el retraso del bucle de 100 ms, se revierte | No se construyó: el retraso ya quedó en 21–132 ms sin él |

**Decisión:** queda como código final el de la ronda c. La única falla de la puerta mixta es el primer cálculo de Salud tras arrancar la API (2 027 / 2 174 ms frente a 2 000); se entrega a David con D-A4.
