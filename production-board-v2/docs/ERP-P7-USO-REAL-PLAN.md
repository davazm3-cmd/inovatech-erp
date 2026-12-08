# P7 · Camino recomendado: prueba de uso real, opción 1 y, si no basta, opción 3 — plan

> **Días, horas y datos ficticios (David, 2026-12-07).** Las pruebas de carga de 26 000 órdenes parten de días, horarios y
> datos FICTICIOS: el laboratorio todavía no arranca. Lo que importa es medir la velocidad del sistema con esa carga, no el
> día de la semana ni la hora reales. Ninguna corrida se condiciona a un día hábil o a un horario real ni se invalida por
> ellos: `dev/erp/volumen/reanclar.mjs --al-reloj` desplaza la copia justo antes de medir para que «ahora» sea una mañana
> hábil de sus datos, a cualquier hora y cualquier día reales, y el arnés usa ese reloj ficticio (`reanclar.desfase_s`).
> Donde este documento diga «de miércoles a viernes», «entre 8:00 y 20:00» o «día hábil» para cuándo medir, se refiere
> al reloj ficticio de la copia, no al calendario real.

> **Sin tope de memoria ni de CPU (David, 2026-11-18).** Se elimina cualquier tope de memoria o de CPU para la API, PostgreSQL, Keycloak y el portal. La prioridad es el rendimiento de la aplicación: usa la RAM y la CPU que necesite. Ninguna prueba, puerta, plan ni revisión reprueba o pide optimizar por memoria o CPU; se miden e informan solo para dimensionar el servidor. Las metas que deciden son los tiempos de respuesta que nota el usuario. Sustituye D-A3 (512 MiB y luego 1,25 GiB) y los 2 vCPU usados como meta en P6/P7; esas cifras de los informes son históricas. No son topes de este tipo el máximo de 70 MiB por archivo (R-145), los límites por IP (H-32) ni la cuota del Docker del Mac, que solo protege el equipo compartido: un resultado medido con esa cuota no define un límite del producto. Las metas o umbrales de memoria y CPU de este documento quedan sin efecto; las cifras son históricas.

Decisión de David (2026-10-15, «camino recomendado»), sobre el análisis de fondo
(`../lab-inovatech-archivo/_analisis/p7-diagnostico-20261014/ANALISIS-DE-FONDO-P7.md` §6):
1. Paso 0: rehacer la prueba para que se parezca al uso real, con escrituras al ritmo que implican los datos de ejemplo
   hasta que el laboratorio conteste PRO-29 (D-A6).
2. Opción 1: recalcular solo cuando cambia algo visible.
3. Opción 3 (rediseño incremental) si la 1 no basta. La opción 2 queda fuera.

La regla para pasar de la 1 a la 3 se fija aquí, antes de medir (§4).

## 1. Hechos verificados que fijan el diseño de la prueba

Las sondas son de solo lectura sobre la copia anual (`innovatech_erp_local_test_p5_anual26000`, días hábiles del
2026-09-01 al 2026-09-24). La evidencia está en `analisis-de-fondo/` del archivo.

- **Escrituras de día:** ≈ 507 comandos por hora entre 8:00 y 16:00 (`comandos.jsonl`). Por hora:
  - avances de UP: 337;
  - inspecciones de Calidad: 61;
  - consumos: 52;
  - capturas: 12;
  - aprobaciones: 12;
  - surtidos: 12;
  - entregas: 12;
  - pagos: 9.
  - Cancelaciones (0,5) y recepciones (0,1) son el 0,1 % y no se modelan.
  - Un avance registra salida y entrada en una sola escritura. Con eso se corrigió la cifra anterior de ≈ 875 por hora,
    que contaba movimientos.
- **Lecturas de fondo del navegador:** el Dashboard (`useOperacion`) está en la estructura de toda la aplicación
  (`DashboardPage.jsx:85`). Por eso **cada sesión con la pestaña visible** consulta cada 60 s, en cualquier pantalla:
  - `/tablero/ordenes/resumen`, que lee el tablero de Órdenes con 60 días de historial (`tablero-ordenes.js:328`);
  - `/produccion/resumen` (`operacion.js:95`).
  - Además, la barra superior consulta `/avisos?limit=50` cada 60 s, aunque la pestaña no se vea
    (`NotificationsPanel.jsx:70`).
  - Son 3 consultas por minuto por persona. La prueba actual no hace ninguna de las tres.
- **La prueba actual:**
  - Escribe 30 veces por hora, ≈ 17 veces menos que los datos.
  - Sus 20 lectores leen a la vez cada 60 s, una ruta cada uno.
  - La copia termina el 2026-10-09 y desde el 2026-09-25 tiene un tercio de la actividad. Sus fronteras de 30 días solo
    son realistas hasta ≈ 2026-10-24.
- **Reservas de trabajo en la copia para las escrituras** (`candidatos.jsonl`):
  - 3 129 UP avanzables, con 20 383 pasos pendientes;
  - 850 UP con custodia por consumir;
  - 205 órdenes listas para entregar;
  - 186 órdenes por aprobar;
  - 6 519 cargos con saldo.
  - Alcanzan para más de una jornada de 10 h. Los surtidos dependen de las aprobaciones durante la prueba, como en el
    laboratorio.

## 2. Supuestos de prueba (no son reglas del negocio)

Valen hasta que el laboratorio conteste PRO-29:
- 20 personas a la vez, cada una con el ERP abierto y visible toda la jornada.
- Escrituras de día al ritmo y con la mezcla de los datos de ejemplo (§1). Fuera de 8:00–16:00, el perfil por hora de los
  mismos datos.
- Jornada (dato de David, 2026-10-15): el laboratorio trabaja de **8:00 a 20:00**, no de 8:00 a 16:00 como la copia de
  ejemplo. David eligió medir ambas variantes:
  - **Caso pesado** (la prueba tal como está): el volumen diario concentrado en 8 h, ≈507 escrituras/h. Es la línea base
    del sprint 0 y la referencia del sprint 1: si la opción 1 lo pasa, pasa la jornada real.
  - **Jornada real**: el mismo volumen diario repartido en 8:00–20:00, ≈340 escrituras/h. Requiere repartir de nuevo la
    copia en 12 h, y que el escritor, la guarda y el evaluador usen la jornada configurable en lugar de 8–16 fijo.
    Las lecturas de fondo no cambian: dependen de las personas con el ERP abierto, no de la hora.
  - Días, feriados y horas pico siguen pendientes de PRO-24 y PRO-29.
- Cada persona navega una ruta por minuto, con el mismo reparto de rutas de la prueba actual.
- Las rutas nuevas (`/tablero/ordenes/resumen`, `/avisos`) usan el presupuesto general del arnés, 2 000 ms. Los demás
  presupuestos no cambian.

## 3. Sprints

### Sprint 0 · Prueba de uso real y línea base (solo herramientas de prueba; no toca el producto)

1. **Escritor de uso real** (`dev/erp/volumen/uso-real.mjs`): una cadencia fija por tipo de comando con el ritmo de §1 y
   fases desfasadas, usando los comandos reales por HTTP con las identidades sembradas de cada rol.
   - Cada tipo elige su candidato al ejecutar: UP avanzables en orden de llegada, UP en Calidad, custodia por consumir,
     órdenes por aprobar, reservas por surtir, órdenes listas y cargos con saldo.
   - Un conflicto de revisión (409) se reintenta con otro candidato y se cuenta aparte.
   - Si un tipo no tiene candidato, se cuenta como «sin candidato» y no como escritura.
   - Antes de la fase sostenida se hace una recepción de material para tener lotes conocidos.
   - Lazo abierto: cada escritura sale a su hora aunque las anteriores sigan en curso, con un tope de 20 en vuelo; las que
     no caben se cuentan como «saturadas» (falla del sistema, no del arnés).
   - Sesiones por rol (construcción): la API atiende en serie las peticiones de una misma sesión, así que cada escritura
     en curso usa su propia sesión del rol; una sesión libre se reutiliza y se renueva tras 20 min sin uso. Con una sola
     sesión por rol el arnés habría creado una cola artificial.
2. **Lectores como el navegador** (`--uso-real` en `verificar-concurrencia.mjs`): cada uno de los 20 actores tiene su
   propia fase dentro del minuto.
   - Cada 60 s lanza el sondeo del Dashboard (Órdenes y Producción a la vez, según sus permisos) y el de avisos.
   - En otro instante de cada minuto lee una ruta de navegación, en la misma rotación que hoy.
   - Construcción: `--uso-real` exige `--modo mixto --primera-fria --pausa-ms 60000`, un `--resultado` nuevo y ninguna
     opción de las pruebas anteriores (`--escrituras`, cadencia fija, jornada, `--solo-rutas`). Tras la ronda fría no hay
     rondas: la fase sostenida empieza con las cachés y los contadores en cero. Se usa con `--preparar-cola`, como la
     puerta canónica, para no heredar el pendiente del outbox de la copia.
   - La atribución de marcas por tabla de las pruebas anteriores no se calcula en este modo (con miles de marcas por
     hora tardaría más que la prueba); las reconstrucciones se explican con los motivos de cada caché.
3. **Evaluador** (`aceptacion-uso-real.mjs`) y registro:
   - Por ruta: p95 de la fase completa y de cada ventana de 5 min.
   - Escrituras por tipo: previstas, hechas, conflictos, sin candidato, errores y p95 de latencia.
   - Por minuto, reconstrucciones de cada caché por motivo: vencimiento o cambio.
   - `VmHWM` en Linux.
   - Retraso del bucle de eventos del propio arnés, para comprobar que el cliente no es el cuello de botella.
4. **Guarda de antigüedad de la copia:** al empezar, cuenta los movimientos de estación de la hora que ahora cruza la
   frontera de 30 días. Si son menos de la mitad de la mediana diurna de régimen, la corrida falla como «copia
   envejecida».
   - Si la hora que cruza la frontera cayó en fin de semana de la copia, el mensaje lo dice y se reancla con `--al-reloj`
     (David, 2026-12-07: días y horas ficticios; nunca se espera a un día real). *(Antes: «correr de miércoles a viernes».)*
   - Verificación manual de `--al-reloj` (no hay suite: exige una copia con volumen): en el arnés, `generar.mjs --ordenes 60
     --abiertas 10`, `repartir.mjs --dias 90 --laborables` y `reanclar.mjs --al-reloj --horario 8-20` dos veces sobre la
     misma copia; las dos veces `now() − reanclar.desfase_s` debe dar miércoles a viernes a las 9:00 en la zona del
     laboratorio y ningún evento posterior a ahora (hecho el 2026-12-07).
   - `dev/erp/volumen/reanclar.mjs` desplaza la copia semanas completas, con el mismo recorrido de columnas que
     `repartir.sql`, y reconstruye las proyecciones.
     - Solo la copia desechable del arnés. No mueve la semilla anterior ni las filas que las migraciones crean al
       clonar, y falla si algún `created_at` queda en el futuro.
     - Vacía las cachés de lectura persistidas, calculadas con el reloj anterior.
     - Sin `--semanas`, desplaza las semanas completas que caben hasta una hora antes de ahora.
   - Hace falta antes del ≈ 2026-10-24.
5. **Línea base sobre `dev`, sin cambios del producto:**
   - Una prueba corta de 10 min para validar el arnés.
   - Después, 60 min con la API en el contenedor Linux y 60 min de control en el Mac.
   - Todo en horario activo, sin medir y probar a la vez.

Meta: el arnés sostiene **≥ 90 % de las escrituras previstas por hora** y el total queda a ±10 %.
- 0 errores inesperados.
- Cero lecturas omitidas.
- Retraso del arnés p99 < 100 ms.
- La línea base queda registrada con las reconstrucciones por motivo.

Precisión de construcción: el evaluador separa la **validez de la corrida** (esta meta: lo que depende del arnés) de la
**meta dura del sistema** (sprint 1, §4).
- Invalidan la corrida:
  - fuera de 8:00–16:00, o guarda de la copia fallida;
  - respuestas 4xx;
  - escrituras sin candidato o rechazadas por el protocolo del arnés;
  - lecturas omitidas por atraso del reloj del arnés;
  - plan de escrituras fuera de ±10 % del ritmo;
  - retraso del arnés p99 ≥ 100 ms;
  - contadores de la API faltantes.
- Son de la meta dura y no invalidan la corrida:
  - 5xx o sin respuesta;
  - escrituras saturadas;
  - lecturas omitidas porque la anterior no terminó en su minuto;
  - p95 sobre presupuesto;
  - `VmHWM` en Linux.
- Por eso «cero lecturas omitidas» se exige solo para las omisiones del arnés. Las que causa la lentitud de la API son la
  medición que busca la prueba.
- Las 5xx y las saturadas cuentan como sostenidas para el 90 %: el arnés sí las lanzó.

### Sprint 1 · Opción 1: recalcular solo cuando cambia algo visible

1. **1a · Movimientos de estación por día completo.**
   - En `leerHistorialCanonico` (`modulos/produccion.js:324-329`), `station_flow` y `station_times` cuentan desde el
     inicio del día hoy−29 en la zona del laboratorio, en vez de una ventana móvil de 30 días.
   - Los días que se muestran (hoy−29..hoy) ya son esos, así que la pantalla no cambia.
   - Se quita del vencimiento del tablero la frontera de movimientos de estación (`tablero-produccion.js:196-212`). Se
     conservan exactas el día siguiente, la hora siguiente y la frontera de 30 días de las UP entregadas (D-A3).
   - Prueba de igualdad: el tablero y el resumen son idénticos antes y después de un cruce de frontera de estación, como
     en la sonda `frontera.mjs`, más las suites de paridad existentes.
2. **1b · Otras cachés:** la sonda de fronteras se repite sobre las demás cachés con vencimiento por tiempo. Solo se
   quita una frontera si se comprueba que no cambia nada visible.
3. **1c · Invalidación por tablas (D-A7):** solo si la línea base muestra que las escrituras que no tocan Producción
   (consumos, surtidos, capturas, aprobaciones y pagos, ≈ 22 % de las escrituras) causan reconstrucciones del tablero
   que importan para la meta. Va en una migración nueva al estilo de la 096.

Meta dura (la regla «fijada desde hoy» de la recomendación): prueba de uso real de 60 min, dos veces en horario activo
con la API en Linux, más un control en el Mac.
- Todas las rutas con p95 dentro de su presupuesto en la hora completa: Órdenes 600 ms, Producción y Salud 2 000,
  Consumo 1 000, Diferencias 4 000, Rentabilidad 1 500, páginas y rutas nuevas 2 000.
- 0 errores y escrituras a ritmo (meta del sprint 0).
- `VmHWM` ≤ 1,25 GiB.

### Si la meta del sprint 1 se cumple

Aceptación final: la jornada de uso real de 10 h desde las 8:00, con el perfil por hora de los datos y la API en Linux.
Con ella se cierra la puerta diurna de P7.

### Opción 3 · Rediseño incremental (solo si §4 lo indica; se detalla con las mediciones del sprint 1)

Esbozo, cada parte con su meta y su puerta:
- **3.1 · Tablero por UP.** Una fila guardada por UP. Las marcas por alcance de `unit_changes` rehacen solo las UP
  cambiadas. Los totales se ajustan y las ventanas de tiempo se aplican al leer.
  - Meta: igualdad 100 % contra la reconstrucción completa en secuencias aleatorias de comandos y ≤ 20 ms por cambio.
- **3.2 · Resumen de Producción** sobre las filas por UP, con la misma igualdad.
- **3.3 · Órdenes** (`fuente_ordenes`/`corte_ordenes`, y con ellas el resumen del Dashboard) por orden, con las marcas
  de `history_changes`.
- **3.4 · Salud y Consumo,** solo si la prueba de uso real lo pide.
- **Puerta de cada parte:** si aparece una diferencia que no se puede cerrar, o el costo por cambio pasa de 50 ms, se
  detiene y se informa a David.

## 4. Puertas de abandono y regla de decisión

- **Sprint 0** (tope: dos días):
  - Si el arnés no sostiene el ritmo porque el cliente es el cuello de botella, o las escrituras fallan por el arnés, se
    detiene y se informa.
  - **Si la línea base en `dev` cumple la meta dura del sprint 1, se detiene y se informa a David:** el riesgo no aparece
    con el uso real supuesto y la decisión cambia.
- **Sprint 1** (tope: dos días):
  - Cualquier diferencia visible revierte esa parte.
  - Si la meta dura no se cumple, se clasifica la causa con las reconstrucciones por motivo:
    - Si los fallos coinciden con reconstrucciones del tablero por escrituras, sigue la **opción 3**, como ya decidió
      David.
    - Si la causa es otra (por ejemplo, el sondeo del resumen de Órdenes), se diagnostica con hipótesis verificadas y se
      llevan opciones a David. No se salta a la 3 por inercia.

## 5. Riesgos

- Cada corrida dura 60 min y cae dentro del horario de la copia en su reloj ficticio (`reanclar.mjs --al-reloj`), a
  cualquier hora real (David, 2026-12-07). Una a la vez.
- Las escrituras gastan la copia, pero cada corrida parte de un clon nuevo con el mismo estado inicial.
- Las rutas nuevas pueden mostrar un costo que hoy no se mide (el resumen de Órdenes lee 60 días cada minuto por persona).
  Eso es un hallazgo de la línea base, no un fallo del arnés.
- La API en el contenedor no tiene perfil de CPU. El control en el Mac da el perfil cuando haga falta.
- Las puertas y suites existentes no se modifican: la prueba de uso real se agrega a ellas.

## 6. Observaciones de las validaciones de 10 min (preliminares, 2026-10-15)

**Solo `ur_valida_1015d` es válida, y es una validación de 10 min en el Mac, no la línea base de 60 min.** Evidencia en
`../lab-inovatech-archivo/_analisis/p7-diagnostico-20261014/uso-real/` (`registro.txt`, `ur_valida_1015*.json` y sus
`.api.log`; lanzador `medir-uso-real.sh`).

Intentos y causa:

| Corrida | Hora | Resultado | Causa |
|---|---|---|---|
| `ur_valida_1015` | 15:03 | la API no arrancó | calentamiento de 10,5 s frente al límite de 10 s (pendiente de arranque ya conocido) |
| `ur_valida_1015b` | 15:06 | la fase no corrió | error de SQL del arnés en la guarda (`make_interval`); corregido |
| `ur_valida_1015c` | 15:08 | 10 min completos, inválida | 4 escrituras del arnés contra reglas del ERP y 5 inspecciones sin candidato; selectores corregidos |
| `ur_valida_1015d` | 15:22 | **válida**; no cumple la meta | arnés: 81/85 sostenidas (95 %), 0 rechazos, retraso p99 17 ms, guarda 553 frente a 866 |

El registro de la primera anotó `exit=0` por error: el `$(date)` del mismo `echo` pisaba el código de salida. Al
lanzador de la puerta diurna (`diurna-medir.sh`) le pasa lo mismo; esa evidencia se juzgó por el informe y no cambia.

En `ur_valida_1015c` el arnés no fue el límite:
- 85 de 85 escrituras salieron a su hora, sin saturación;
- retraso propio p99 de 11 a 14 ms;
- atraso máximo de los sondeos: 23 ms;
- guarda: 670 movimientos frente a 866 de régimen.

Observaciones del sistema en esa corrida (preliminares):

1. **Consultas canceladas.** La base canceló 128 consultas por su tiempo máximo de 10 s (`statement_timeout`), que la API
   devolvió como 503:
   - resumen de Producción: 77 de 234 peticiones;
   - consulta del tablero de Producción: 12;
   - Diferencias: 9;
   - lista de Consumo: 3;
   - Órdenes: 2 consultas y 1 resumen.

   También las cancelaron los refrescadores de fondo (tablero, Salud, auditoría de inventario).
2. **Salud sin respuesta.** De 17 lecturas, 16 no contestaron en 30 s (p95 de 30 s).
3. **Lentitud generalizada.** El p95 rebasó el presupuesto en 8 de 12 rutas, por ejemplo:
   - consultas de Órdenes: 25,1 s frente a 0,6 s;
   - resumen de Producción: 18,1 s;
   - Diferencias: 27,8 s.
4. ~~**No es falta de procesador.**~~ **Corrección 2026-10-19:** sí lo es. El contenedor de Postgres está limitado a
   2 CPU (`NanoCpus` 2·10⁹), así que 202 % era su tope; la corrida de diagnóstico ur_diagnostico_1019 mostró que las
   trabas coinciden con ese tope. Texto original: Postgres usó unos 2 de los 10 núcleos del Docker (p50 202 %), con 7 conexiones activas
   de mediana (19 de máximo) y a lo sumo 1 esperando bloqueo.
   - El tablero tuvo 96 reconstrucciones en 10 min: 77 por cambio de datos y 19 por vencimiento.
   - Las demás cachés se reconstruyeron una vez por cada cambio (`key_mismatch`) y muchas esperas se agotaron.

   La causa no está verificada; es el primer diagnóstico pendiente.

**`ur_valida_1015d` (válida) repite el cuadro, algo peor:**
- resumen de Producción: 87 fallas de 234 (85 con 503 y 2 sin respuesta), p95 22,2 s;
- Salud: 13 de 17 sin respuesta en 30 s;
- consulta del tablero de Producción: 15 con 503, p95 27,4 s;
- Diferencias: 12 con 503, p95 25,7 s;
- consultas de Órdenes: p95 23,4 s;
- Rentabilidad: p95 14 s;
- lista de Consumo: p95 30 s.

Escrituras y rutas ligeras:
- todas las escrituras resultaron bien;
- el resumen de Órdenes no falló (p95 8,3 s);
- avisos: p95 1,8 s;
- las páginas de un corte ya calculado tardaron de 0,3 a 1 s.

Postgres volvió a usar unos 2 núcleos. El tablero se reconstruyó 123 veces en 10 min: 81 por cambio de datos y 42 por
vencimiento.

Salvedades que pueden exagerarlo:
- otra sesión corría pruebas en el mismo Docker durante la medición;
- 20 personas con el ERP abierto todo el día es un supuesto (§2) que el laboratorio no ha confirmado (PRO-29). Las
  lecturas de fondo escalan con ese número.

Qué cambia: si la línea base válida lo confirma, el problema principal ya no es el congelamiento de ≈0,5 s sino que, con
carga realista, las pantallas fallan. La regla de §4 no cambia: línea base válida → sprint 1 (opción 1) → opción 3 solo si
§4 lo indica. La respuesta de PRO-29 pasa a ser la más importante del cuestionario para este tema.

### 6.1 Jornada real 8:00–20:00 (2026-10-15, tarde)

David: «¿por qué no de una vez?». Se construyó la variante de §2 el mismo día:
- `reanclar.mjs --semanas 0 --horario 8-20` estira la copia: de ≈20 000 movimientos por hora de 8 a 16 pasa a ≈13 500 de
  8 a 20, con el mismo total. Tardó 17 min.
- Origen conservado: `innovatech_erp_local_test_p7_jornada820`, en el clúster escala.
- El estiramiento dejó 264 336 marcas en `unit_changes`, que una copia recién clonada no tiene. Se retiraron y ahora
  `reanclar.mjs` las retira solo.

| Corrida | Hora | Resultado |
|---|---|---|
| `ur_jornada_1015_linux`, `_linux_b` | 17:28, 17:31 | no arrancó: calentamiento de 11,8 y 10,2 s (> 10 s) |
| `ur_jornada_1015_mac` | 17:33 | no arrancó: 10,4 s (con las marcas sobrantes) |
| `ur_jornada_1015_mac_b` | 17:35–18:37 | 60 min completos; **inválida por el arnés**, no cumple la meta |
| `ur_jornada_1015_linux_c`, `_mac_c`, `_mac_d` | 18:38–18:43 | no arrancaron: 12,5, 11,3 y 10,9 s; Captura corría su suite (36 % de CPU) |

`ur_jornada_1015_mac_b` es inválida porque 35 de 41 inspecciones no tuvieron candidato: en la copia solo 1 de 3 129 UP en
flujo tiene Calidad como siguiente nodo. El selector de avance ahora prioriza las UP más cercanas a Calidad cuando hay menos
de 3 por inspeccionar. Aparte de eso, el arnés estuvo sano:
- 339 de 339 escrituras lanzadas a su hora y 0 rechazos;
- retraso p99 de 18 ms;
- guarda 582 frente a 574,5.

El sistema, con un tercio menos de escrituras que el caso pesado, falló más que en la validación de 10 min:
- resumen de Producción: 1 025 de 1 404 consultas fallidas (73 %), p95 21,4 s;
- Salud: 103 de 109 sin respuesta;
- 9 de 12 rutas con errores 5xx o sin respuesta;
- resumen de Órdenes: 132 con 503, p95 10,9 s;
- avisos: p95 3,6 s.

Las escrituras resultaron casi todas bien (2 con 503), y las páginas de un corte ya calculado tardaron de 0,3 a 0,9 s.
Postgres usó unos 2 núcleos (p50 202 %, máximo 221 %), y el tablero se reconstruyó 368 veces por cambio de datos.

**Arranque:** 6 de 9 arranques de hoy fallaron, porque el calentamiento (9,3 a 12,5 s) rebasa los 10 s de `onReady`. Con
la copia de un año, la API no arranca de forma confiable, en Linux nunca. Esto ya no es una tarea aparte: bloquea la línea
base. Aplazar el plazo en el arnés cambiaría el producto, así que queda como decisión de David.

David eligió arreglarlo en el producto (2026-10-15): rama `fix/arranque-tope-calentamiento`, sin commit. La API espera el
calentamiento hasta 7 s y después arranca, mientras el calentamiento termina en segundo plano. Para medir, el arreglo se
aplicó sin commit en este worktree («solo en local», 2026-10-15).

### 6.2 Línea base, caso pesado (2026-10-16)

| Corrida | Hora | Resultado |
|---|---|---|
| `ur_pesado_1016_linux` | 10:50–11:52 | **válida**; no cumple la meta. Arrancó a la primera (8,5 s; calentamiento en segundo plano a los 7 s) |
| `ur_pesado_1016_mac` | 11:53–12:51 | **perdida**: a los 57 min el kernel mató un proceso de Postgres por memoria (contenedor de 3 GiB); Postgres entró en recuperación y el arnés cayó sin escribir el informe |
| `ur_pesado_1016_mac_b` | 12:53–13:55 | **inválida**: la Mac se quedó sin batería y durmió de 13:17 a 13:28 (676 s); 124 lecturas de navegación omitidas por atraso del reloj (hasta 671 s) y 78 escrituras omitidas |
| `ur_pesado_1016_mac_c` | 13:56–14:57 | **inválida por poco**: la Mac se suspendió ≈24 s hacia las 14:26 (pese a `caffeinate -i -s`; «Deep Idle»); 7 lecturas de navegación omitidas por atraso del reloj. Sin eso, arnés sano: 507/507 escrituras lanzadas, retraso p99 22 ms |

`ur_pesado_1016_linux` corrió 60 min en Linux sobre la copia original (8–16). Arnés sano: 507 de 507 escrituras lanzadas a
su hora, retraso p99 de 19 ms, guarda 928 frente a 863, sin motivos de invalidez.

Escrituras: 507 de 507 bien, ninguna con error. Avance p95 4,6 s, inspección p95 5,0 s.

Lecturas: 10 de 12 rutas fallan la meta.
- resumen de Producción: 992 de 1 404 consultas fallidas (71 %), p95 22,4 s;
- resumen de Órdenes: 104 errores, p95 11,0 s;
- Salud: 105 de 109 sin respuesta;
- Diferencias, Consumo por UP y las consultas del tablero y de Órdenes: p95 ≈30 s (el tope de la medición);
- Rentabilidad de órdenes: p95 11,9 s;
- avisos: p95 4,5 s, 9 errores;
- dentro del presupuesto: la lista de Órdenes (p95 1,0 s) y la de Consumo por UP (0,5 s); tablero p95 1,2 s con 1 error.

Postgres usó unos 2 núcleos (p50 202 %, máximo 311 %); la memoria máxima de la API pasó de 1,25 GiB. El tablero se calculó
481 veces (423 por cambio de datos). Coincidencias en la Mac: el portal de David se levantó a las 11:00 (API 3120 y web 3020
sobre la base de trabajo, sin uso medido) y Captura corría su suite al terminar (Postgres de Captura al 42 %).

**Postgres sin memoria (`ur_pesado_1016_mac`).** El contenedor de medición tiene 3 GiB, `shared_buffers` 768 MB y
`work_mem` 32 MB (×2 para hash) con hasta 8 trabajadores paralelos; su cgroup registró `oom_kill 1`. A las 12:51:50 se
cortaron todas las conexiones (`Connection terminated unexpectedly`) y la base entró en recuperación. En producción eso
sería una caída de unos segundos para todos los usuarios. Es un hallazgo del sistema bajo esta carga: falta acotar la
memoria por consulta pesada. El arnés no tenía oyente de `error` en sus pools y cayó sin escribir nada; ahora lo registra en
`errores_medicion` (cambio del arnés, no del producto).

En `ur_pesado_1016_mac_b` no hubo otro OOM (`oom_kill` siguió en 1), pero la memoria de Postgres llegó a 3,0 GiB de 3
(p50 2,4 GiB). Antes de la suspensión, el cuadro de lecturas fue el mismo que en Linux (resumen de Producción 990 de 1 365
fallidas; Salud 83 de 88 sin respuesta). No cuenta como línea base.

`ur_pesado_1016_mac_c` no cuenta como línea base (la regla no admite omisiones por reloj), pero repite el cuadro de Linux:
- escrituras: 501 de 507 bien, 6 con error del sistema; aprobación p95 33 s y captura p95 13,8 s;
- 10 de 12 rutas fallan la meta: resumen de Producción 914 de 1 403 fallidas (p95 21,5 s), Salud 105 de 109 sin respuesta,
  resumen de Órdenes 120 errores (p95 10,6 s), Diferencias y consultas de Consumo por UP y de Órdenes p95 ≈30 s;
- Postgres ≈2 núcleos (p50 202 %), memoria máxima 3,0 de 3 GiB (p50 2,5 GiB), sin nuevo OOM; tablero calculado 529 veces.

El caso pesado en Mac queda sin corrida válida hoy: la siguiente oportunidad es otro día hábil entre 8:00 y 16:00. *(Histórico: desde el 2026-12-07 se reancla con `--al-reloj` y se mide a cualquier hora y cualquier día reales.)*

### 6.3 Jornada real 8:00–20:00 (2026-10-16)

| Corrida | Hora | Resultado |
|---|---|---|
| `ur_jornada_1016_linux` | 14:58–15:59 | **válida**; no cumple la meta. Arranque 7,8 s |
| `ur_jornada_1016_mac` | 16:00–17:02 | **inválida**: la Mac sin corriente y con la tapa cerrada durmió a ratos de 16:11 a 16:37; 256 lecturas omitidas por reloj, retraso p99 282 ms, 29 escrituras omitidas |

`ur_jornada_1016_linux` (copia estirada, 339 escrituras/h): arnés sano, 339 de 339 lanzadas a su hora, retraso p99 de 19 ms,
0 inspecciones sin candidato (el selector corregido funcionó), guarda 425 frente a 569.

Escrituras: 333 de 339 bien, 6 con error del sistema. Aprobación p95 34,9 s; las demás de 2,4 a 8,1 s.

Lecturas: con un tercio menos de escrituras falla menos, pero 10 de 12 rutas siguen fuera de la meta.
- resumen de Producción: 416 de 1 404 fallidas (30 %, contra 71 % en el caso pesado), p95 21,2 s;
- Salud: 57 de 109 sin respuesta (52 %, contra 96 %);
- resumen de Órdenes: 38 errores, p95 10,0 s; avisos p95 2,9 s;
- consultas del tablero, de Órdenes, de Consumo por UP y Diferencias: p95 de 26,5 a 30 s; Rentabilidad p95 12,5 s;
- dentro del presupuesto: tablero (0,3 s), lista de Órdenes (0,5 s) y lista de Consumo por UP (0,4 s).

Postgres ≈2 núcleos (p50 200 %), memoria máxima 2,6 de 3 GiB; la API pasó de 1,25 GiB. Tablero calculado 402 veces (358 por
cambio de datos).
