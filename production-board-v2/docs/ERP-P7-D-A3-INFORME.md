# P7 · D-A3: memoria de la API en Linux (2026-10-15, mañana)

> **Sin tope de memoria ni de CPU (David, 2026-11-18).** Se elimina cualquier tope de memoria o de CPU para la API, PostgreSQL, Keycloak y el portal. La prioridad es el rendimiento de la aplicación: usa la RAM y la CPU que necesite. Ninguna prueba, puerta, plan ni revisión reprueba o pide optimizar por memoria o CPU; se miden e informan solo para dimensionar el servidor. Las metas que deciden son los tiempos de respuesta que nota el usuario. Sustituye D-A3 (512 MiB y luego 1,25 GiB) y los 2 vCPU usados como meta en P6/P7; esas cifras de los informes son históricas. No son topes de este tipo el máximo de 70 MiB por archivo (R-145), los límites por IP (H-32) ni la cuota del Docker del Mac, que solo protege el equipo compartido: un resultado medido con esa cuota no define un límite del producto. Las metas o umbrales de memoria y CPU de este documento quedan sin efecto; las cifras son históricas.

Decisión de David (2026-10-15): medir `VmRSS` de la API en un contenedor Linux local con la imagen de `Dockerfile.api` antes de producción. Código medido: `dev` con P7 fusionado (bf91c8f; la API no cambia hasta 5afd267). Evidencia: `../lab-inovatech-archivo/_analisis/p7-diagnostico-20261014/d-a3-vmrss/` (JSON, registros y `tabla.md`).

## 1. Cómo se midió

- **Modo nuevo del arnés:** `verificar-concurrencia.mjs --api-contenedor <imagen>`.
  - `api-contenedor.mjs` (lado del Mac) habla con el arnés por el mismo IPC.
  - `relevo-contenedor.mjs` (dentro del contenedor) lanza `api-concurrente.mjs`. Reenvía al contenedor real de PostgreSQL y al de OIDC los puertos de `127.0.0.1` que espera la configuración de desarrollo, y publica la API en un puerto libre.
  - Añade al informe `VmRSS` y `VmHWM` de `/proc/<pid>/status` del proceso de la API.
  - La imagen es la de `Dockerfile.api`: Node 22.23.3, dependencias de producción y usuario `node`. Se montan solo, de lectura, `dev/` y `apps/api/test-erp/`.
  - Sin límites de CPU ni memoria en el contenedor.
- **Protocolo:** el de siempre sobre la copia anual (`innovatech_erp_local_test_p5_anual26000`).
  - Puerta mixta: tres rondas y 300 s sostenidos con escrituras.
  - Solo Producción con valles de GC.
  - Controles en el Mac a la misma hora.
- **Comprobaciones del puente:**
  - Prueba de humo: `VmHWM` 220 MB frente a 219 MB de la sonda del arnés.
  - El reenvío de la base no añade latencia medible: las consultas triviales tardan 0,3–0,4 ms, igual que en el Mac.

## 2. Resultados (todas las corridas entre las 08:09 y las 08:59, horario activo de los datos sintéticos)

Latencias: p95 de la ventana sostenida en ms. «VmHWM / RSS» es el pico; en el Mac solo existe la sonda RSS.

| corrida | arranque s | VmHWM / RSS MiB | heap MB | RSS tras GC MiB | fronteras | produccion/resumen | tablero/consultas | ordenes/consultas | inteligencia/salud | inventario/diferencias | rentabilidad/ordenes | lista/consultas | fallos sostenida |
| linux_mixto_1 | 8.7 | 946 | 711 | — | 14 | 709 | 1059 | 812 | 1321 | 617 | 965 | 1745 | ordenes/consultas, lista/consultas · RSS |
| linux_mixto_2 | 8.9 | 913 | 706 | — | 5 | 603 | 1049 | 824 | 1086 | 394 | 623 | 890 | ordenes/consultas · RSS |
| linux_mixto_arena2 | 7.7 | 1233 | 881 | — | 10 | 895 | 4892 | 1007 | 1770 | 403 | 559 | 4887 | tablero/consultas, ordenes/consultas, lista/consultas · RSS |
| mac_mixto_control | 9.1 | — / 497 | 650 | — | 10 | 1400 | 1532 | 559 | 1888 | 306 | 1465 | 1432 | lista/consultas |
| linux_solo_1 | 8.5 | 1410 | 770 | 841–1317 | 11 | 6341 | 16072 | — | — | — | — | — | produccion/resumen, tablero/consultas, produccion/tablero |
| linux_solo_2 | 8.0 | 1015 | 801 | 442–659 | 11 | 683 | 1029 | — | — | — | — | — | ninguna |
| linux_solo_arena2 | 7.0 | 789 | 610 | 388–467 | 5 | 5647 | 1061 | — | — | — | — | — | produccion/resumen |
| mac_solo_control | 8.4 | — / 570 | 836 | 298–360 | 18 | 427 | 487 | — | — | — | — | — | ninguna |

## 3. Hallazgos

1. **La memoria real de la API en Linux es de 0,8–1,4 GiB en la puerta, no de 441–513 MiB.**
   - Pico de `VmHWM`: 913–1 233 MiB en la mixta y 789–1 410 MiB en solo Producción.
   - El heap de JavaScript solo ya llega a 610–881 MB, así que **512 MiB no es alcanzable con el diseño actual**, se ajuste como se ajuste el asignador.
2. **La cifra de RSS del Mac subestima la memoria.**
   - macOS comprime la memoria inactiva y no la cuenta en el RSS. En el control de solo Producción el heap llegó a 836 MB con un RSS de 570 MiB.
   - En las corridas finales de P7 el heap llegó a 996–1 005 MB con un RSS de 471–559 MiB.
   - **Todas las comprobaciones «RSS ≤ 512 MiB» hechas en el Mac durante P6/P7 no acreditan memoria.**
3. **Linux retiene memoria fuera del heap.**
   - Tras `gc()` el heap baja a 229–329 MB, pero el RSS se queda en 442–1 317 MiB. En el Mac la diferencia es de ~50 MB.
   - `MALLOC_ARENA_MAX=2` recorta esa retención (388–467 MiB tras GC en solo Producción) y un pico (789 MiB), pero no cambia el orden de magnitud. En su única corrida mixta la latencia fue la peor de la serie. Con una corrida por caso no se separa el efecto del ruido.
4. **Las mediciones nocturnas de P7 eran optimistas: la hora del día cambia la carga.**
   - De día, en los datos sintéticos, un evento sale de la ventana móvil de 30 días cada ~12 s. El temporizador de fronteras (D-A5c) regenera el tablero 5–18 veces por corrida.
   - Las corridas de P7 se hicieron entre la 01:00 y las 07:30, con 0 fronteras (todavía 0 a las 07:18; el horario activo de los datos empieza hacia las 08:00).
   - Mismo código en el Mac, 05:13 (`p7_fin2_mixto_1`) frente a 08:22: Resumen 492 → 1 400 ms, Salud 826 → 1 888, rentabilidad 539 → 1 465, Consumo corte 620 → **1 432 (presupuesto 1 000)**, Órdenes corte 590 → 559.
   - En Linux, de día, el corte de Órdenes queda en 812–1 007 ms (presupuesto 600).
   - **La puerta mixta diurna no está en verde ni en el Mac.**
5. **Episodio de colapso en solo Producción (Linux, una de dos corridas, no se repitió).**
   - Una oleada llegó a 16 s de corte y 7,5 s de Resumen.
   - Se construyeron 24 versiones del tablero y 20 cortes tuvieron que recargarla desde la tabla, porque la LRU de 2 versiones expulsó las vigentes entre fronteras.
6. **Formateo de fechas con zona por fila (fuera de la puerta).**
   - `toLocaleDateString` o `toLocaleString` con opciones crea un formateador ICU por llamada.
   - En 52 000 fechas cuesta ~1 s de CPU y deja **+600–680 MiB retenidos** que el GC no libera, en Mac y en Linux. Un formateador reutilizado tarda 18–21 ms y suma +10 MiB.
   - Ocurre en las exportaciones CSV de Diferencias (`diferencias.js:460`), Órdenes (`tablero-ordenes.js:1110`) e Inventarios (`exportaciones.js:65`), con hasta 50 000 filas.
   - Arreglarlo es mecánico, con paridad exacta: un `Intl.DateTimeFormat` reutilizado por exportación. No se hizo, porque queda fuera de lo autorizado.
7. **Arranque en Linux:** 7,0–8,9 s, dentro de la regla nueva de 10 s.

## 4. Opciones para David (D-A3)

- **(a) Aceptar la memoria medida.**
  - Tope del contenedor de la API ≥ 1,5 GiB en el host.
  - La puerta pasa a medir `VmHWM` en Linux con umbral de 1,25 GiB.
  - Deja de usarse la sonda del Mac para memoria.
  - Es lo más barato y no toca la API.
- **(b) Bajar el heap hacia ~600 MiB.**
  - Modelo del tablero más compacto, LRU de versiones y cachés por módulo acotadas.
  - Es trabajo de arquitectura, con resultado incierto, y compite con (c).
- **(c) Cerrar primero la puerta diurna:**
  - Latencia de Consumo y Órdenes de día.
  - Frecuencia de fronteras, por ejemplo agrupando las salidas de la ventana de 30 días por minuto; eso cambia la frescura y lo decide David.
  - La memoria se revisa después con la cifra de Linux.

Recomendación: **(a) ahora**, porque la máquina de producción se dimensiona con la cifra real, **y (c) como siguiente sprint**, con la puerta medida siempre en horario activo.

**Decisión de David (2026-10-15):** (a) y (c). Se acepta la memoria medida (tope ≥ 1,5 GiB, puerta `VmHWM` en Linux ≤ 1,25 GiB) y el siguiente sprint cierra la puerta diurna con 4b/4c (D-A9). La frontera de 30 días sigue exacta. Registro en `ERP-DECISIONES-PENDIENTES.md` §4.14.
