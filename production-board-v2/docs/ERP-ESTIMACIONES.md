# Estimaciones e indicadores derivados de Producción e Inteligencia

Fecha: 2026-10-03. Alcance: precisión del pronóstico semanal, eficiencia de flujo y simulación/recomendaciones de
Inteligencia › Operacional (perfil `erp`). Este documento fija qué es **medición**, qué es **estimación por diseño**, con
qué fórmula, bajo qué supuestos y con qué límites. Los valores de configuración citados son los de la semilla: **ejemplos
sintéticos**, no reglas del laboratorio.

| Indicador | Naturaleza | Dónde se ve | Cálculo | Pruebas |
|---|---|---|---|---|
| Precisión del pronóstico | Medición del error de un pronóstico registrado antes de cada semana | `GET /api/v1/inteligencia/operacional` (`precision`), Inteligencia › Operacional (tarjeta y tabla), indicador ejecutivo `forecast` en Producción › Analítica de flujo | `dominio/inteligencia.js` (`precisionPronostico`), `lib/precisionPronostico.js` | API, unidad, navegador (§5) |
| Eficiencia de flujo | **Medida** cuando hay UP con «Iniciar» en todas sus visitas; si no, **estimación** rotulada «est.» | `GET /api/v1/produccion/unidades` (`flow_measure`, `delivered_day`), Producción › Analítica de flujo (tarjeta, cobertura y gráfica) | `modulos/produccion.js` (`MEDICION_FLUJO_SQL`), `lib/eficienciaFlujo.js`, `lib/flow.js` | API, unidad, navegador |
| Simulación (Ley de Little) | Estimación por diseño con entradas reales | Inteligencia › Operacional › Simulación | `lib/simulacion.js` (`entradasSimulacion`, `simular`) | unidad, navegador |
| Recomendaciones | Reglas sobre hechos y umbrales configurados (no ejecutan nada) | Inteligencia › Operacional › Recomendaciones | `lib/simulacion.js` (`recomendaciones`, `REGLAS_RECOMENDACION`) | unidad, navegador |

La barra ejecutiva fija (`components/layout/ExecutiveBar.jsx`) muestra **por diseño** solo Producción Diaria, Entregas a
Tiempo, Tiempo de Ciclo, Trabajo en Proceso, Riesgo de Entrega y el cuello de botella, que abre Producción › Capacidad
(SPEC-PRODUCCION D-P9). La precisión del pronóstico y la eficiencia de flujo pertenecen al mismo conjunto de indicadores
ejecutivos (`computeExecutiveKpis`, el arreglo que recibe la barra) y se muestran en Producción › Analítica de flujo;
mostrarlas en la barra fija sería un cambio de diseño del producto (§6). La barra ya no tiene botón Desplegar / Compactar
(D-P14) y ninguna de estas pantallas muestra fórmulas ni notas de cálculo (D-P7): las fórmulas viven solo en este documento.

## 1. Precisión del pronóstico

**Pronóstico** (estimación, método `media_semanal_entregas`): promedio de UP entregadas por semana en las últimas N semanas
completas, sin la semana en curso. N = `inteligencia.tablero.semanas_base_pronostico`; la semana empieza el día de
`laboratorio.operacion.dia_inicio_semana`. Sin cualquiera de los dos: «configuración pendiente».

**Registro ex ante**: `POST /api/v1/inteligencia/pronosticos` (permiso `inteligencia.gestionar`) solo admite la PRÓXIMA
semana (`409 SEMANA_CAMBIO` en otro caso) y una vez (`409 PRONOSTICO_YA_REGISTRADO`). La tabla `bi_forecast_snapshots`
lo sostiene: `week_end = week_start + 6`, `week_start > registered_on` (`bi_forecast_ex_ante`), una por método y semana, e
inmutable (`immutable_record`).

**Precisión** (servidor, `numeric`):
- semana **cerrada** = su último día es anterior a hoy (zona del laboratorio); las abiertas no cuentan (`motivo: 'abierta'`);
- real = UP con entrega dentro de la semana (`production_units.delivered_at`, zona del laboratorio);
- precisión = máx(0, (1 − |real − pronóstico| ÷ pronóstico) × 100), con un decimal;
- pronóstico 0: la fórmula divide entre el pronóstico, así que la semana no tiene precisión y no cuenta
  (`motivo: 'pronostico_cero'`, `semanas_excluidas`);
- indicador = promedio, con un decimal, de las semanas con precisión entre las **26 instantáneas más recientes**
  (`limite_instantaneas`, abiertas incluidas en ese tope). Sin ninguna: valor `null` («—»).

El indicador ejecutivo (`lib/precisionPronostico.js`) promedia los valores semanales del servidor en aritmética entera de
décimas: reproduce exactamente `round(avg(x), 1)` de PostgreSQL (probado con 5 000 combinaciones contra aritmética racional).
Sin valor, el indicador dice por qué (`lib/operacion.js` pasa el estado de la lectura de Inteligencia, al integrar la fase
3): «Sin historia» (no hay semanas cerradas con pronóstico registrado), «Sin permiso» (sin `inteligencia.leer` la lectura no
se hace) o «No disponible» (la lectura falló). Nunca presenta como «sin historia» una falta de permiso o un error
(`tests/estimaciones-pronostico.test.mjs` «sin valor, el indicador dice el motivo…»; recorrido: técnico «Sin permiso»).

**Límites**: no hay backtest ni monitoreo de deriva (el contrato de origen de BI los exige antes de publicar pronósticos:
este indicador es seguimiento, no validación del método); la precisión acotada a 0 no distingue errores mayores que el
pronóstico; una semana sin instantánea no se puede medir después (no se fabrican pronósticos retroactivos en producción);
el texto de una precisión acotada es `'0'` (escala de `greatest`) y el resto `'NN.N'` (se conserva por compatibilidad con
`inteligencia.test.js`).

**Historia sintética de las pruebas**: como el comando no puede fechar semanas pasadas (por su regla ex ante), las pruebas
insertan con el **rol propietario** y solo en su base de prueba instantáneas de las 4 semanas anteriores y de la semana en
curso, registradas el viernes previo a las 10:00 (`registered_on = week_start − 3`, `created_at` coherente, operación
`registrarPronostico` con la misma fecha, `inputs.sintetico = true`). Lo «real» son las UP entregadas por la semilla en esas
semanas. Escenarios: desvío 2 (precisión parcial), pronóstico 0 (excluida), real ≥ 2 × pronóstico (acotada a 0), pronóstico
exacto (100) y semana abierta; la próxima semana se registra con el comando real (y desde la interfaz en el recorrido).

## 2. Eficiencia de flujo

**Qué faltaba**: el indicador era solo una estimación (minutos estándar ÷ ciclo laboral) aunque el tablero registra eventos
`inicio` («Iniciar en estación») y `salida` por visita; el servidor no exponía la medición por UP; la estimación medía desde
el ingreso de la orden (no desde la incorporación de la UP que usa el Tiempo de Ciclo), agrupaba por día del navegador (no
del laboratorio) y suponía 8 h de jornada si faltaba la configuración. Ahora:

**Medición por UP** (servidor, `GET /api/v1/produccion/unidades` → `flow_measure`, microsegundos en `numeric`):
- **visita** = paso por un nodo que termina en `salida` (completar o adelantar); misma definición que Inteligencia
  (`VISITAS_SQL`) y Salud del dato («salidas con inicio registrado»);
- la visita **tiene inicio** si entre su `entrada` previa y su `salida` hubo `inicio` (a lo sumo uno: el comando responde
  `409 YA_INICIADA`);
- `visits`, `visits_started`, `process_seconds` = Σ (salida − inicio) de las visitas con inicio, `cycle_seconds` = entrega −
  incorporación (solo entregadas), `delivered_day` = día de entrega en la zona del laboratorio.

**Indicador del periodo** (`lib/eficienciaFlujo.js`, ventana = últimos 7 días del historial incluido hoy, y los 7 anteriores
para el delta): sobre las UP **entregadas** en la ventana con **medición completa** (≥ 1 visita y todas con inicio):

> Eficiencia medida = Σ segundos de proceso ÷ Σ segundos de ciclo × 100 (entero).

Es la fracción del tiempo transcurrido de esas UP con trabajo iniciado (no el promedio de cocientes por UP). Siempre se
acompaña de la **cobertura**: «k de n UP entregadas (7 días) con inicio en todas sus visitas · v de w visitas con inicio».

**Supuestos y límites de la medición**: tiempo calendario (no hay calendario laboral que permita descontar noches o fines de
semana); de «Iniciar» a «Completar» cuenta como proceso aunque haya pausas (no existe evento de pausa); la espera antes de
«Iniciar» es cola; un paso que termina en **regreso** no es visita: su tiempo cuenta en el ciclo y no en el proceso (subestima
si se trabajó); la estancia en Entrega hasta registrar la entrega es espera; las UP sin visitas (solo adelantos) quedan
fuera; la muestra no es aleatoria (solo UP con «Iniciar» en todas sus visitas); por construcción el proceso de una UP no
supera su ciclo (≤ 100 %).

**Estimación de respaldo** (solo si ninguna UP de la ventana tiene medición completa; se muestra «NN% est.» y la etiqueta
«Eficiencia de Flujo (estimada)»; nunca se mezcla con la medida): por UP, minutos estándar de su ruta (`estimated_minutes`
del nodo o, si falta, `minutos_estandar` de la estación en `produccion.capacidad`; un nodo sin estándar cuenta 0) ÷ ciclo
laboral, con ciclo laboral = máx(1 h, días naturales desde el ingreso de la orden × `produccion.plazos.jornada_horas`), tope
100 %; por día, promedio redondeado; por periodo, promedio redondeado de los días con entregas (cada día pesa igual). Supone
que todos los días naturales tienen la jornada configurada. **Sin jornada configurada no hay estimación** («—»).

La gráfica diaria de Producción › Analítica muestra ambas series por separado (medida continua, estimada discontinua).

**Por UP y por estación** (al integrar la fase 3): la hoja de cada UP muestra «Eficiencia (medida)» solo si la UP está
entregada con «Iniciar» en todas sus visitas (`eficienciaUPMedida`); si no, «Eficiencia (est.)» con «NN% est.» y la
fórmula en el título. En las columnas del tablero, «Proceso est.» son los minutos estándar del paso actual y
«Eficiencia est.» = minutos estándar ÷ (espera medida + minutos estándar): ambas son estimaciones y así se rotulan.

## 3. Simulación (Ley de Little con entradas reales) — estimación por diseño

**Entradas reales** (`entradasSimulacion`): producción = UP entregadas por día (promedio de los últimos 7 días del historial,
incluido hoy, el mismo de «Días de Trabajo en Proceso»); llegadas = UP incorporadas por día (mismo periodo); TEP = trabajo en
proceso; capacidad por estación (`produccion.capacidad.capacidad_dia`, solo > 0); % retrabajo del TEP; fracción de espera =
Σ espera promedio ÷ Σ (espera promedio + minutos estándar) de las estaciones con TEP; espera promedio por estación con TEP;
UP en riesgo de entrega.

**Fórmulas** (`simular`):
- capacidad efectiva = mín(capacidad de cada estación, con la capacidad extra sumada a la elegida) × (1 − % retrabajo);
- producción = mín(actual × mín(demanda, cap. efectiva) ÷ mín(demanda base, cap. efectiva base), cap. efectiva); si la base no
  tiene demanda ni capacidad efectiva, no se escala: mín(actual, cap. efectiva);
- tiempo de ciclo = TEP ÷ producción actual (Ley de Little) × (1 − reducción de espera × fracción de espera);
- TEP esperado = producción × tiempo de ciclo; UP en riesgo = actuales × tiempo de ciclo del escenario ÷ actual;
- costo de retraso = UP en riesgo × costo de demora por día + TEP × espera promedio × costo de espera (costos de referencia
  `produccion.costos`, solo con permiso);
- proyección 14 días = TEP del día anterior + llegadas − producción (sin bajar de 0).

**Supuestos**: línea en serie, todas las UP pasan por todas las estaciones con capacidad configurada (la de menor capacidad
limita); el retrabajo consume capacidad en la misma proporción que ocupa del TEP; la reducción de espera no cambia los
tiempos estándar; la producción del escenario se ancla a la observada (proporcional).

**Límites probados**: sin producción en 7 días no se simula (Little divide entre la producción); sin llegadas o sin capacidad
configurada tampoco; capacidad extra en una estación que **no** es la de menor capacidad no cambia nada; en la de menor
capacidad, el sistema sube solo hasta el siguiente cuello de botella; con demanda ≥ capacidad efectiva no hay régimen estable: no
se muestran tiempo de ciclo, TEP esperado, riesgo ni costo «después» y la proyección crece cada día (la producción no supera
la capacidad efectiva); si la producción del escenario es menor que las llegadas, la proyección crece aunque haya capacidad y
la interfaz advierte que los valores de Little son una cota optimista; retrabajo 100 % → capacidad 0; TEP 0 → ciclo 0.

## 4. Recomendaciones por reglas

Se evalúan en este orden y se muestran como máximo 6. Cada tarjeta indica sus hechos y el **escenario de partida** que
precarga «Simular» (editable; los valores fijos son de la interfaz, no estimaciones del impacto). Nada se ejecuta.

| Regla | Condición (hechos + configuración) | Escenario de partida |
|---|---|---|
| Elevar (`cap-constraint`) | Cuello de botella configurado con utilización ≥ `produccion.restricciones.saturacion.alta` | +sobrecapacidad de hoy en esa estación (mín. 1, máx. 8 UP/día) |
| Explotar (`resequence`) | ≥ 1 UP en riesgo de entrega (buffer < umbral configurado o compromiso incumplido) | espera −20 % |
| Subordinar (`wait`) | Estación con TEP cuya espera promedio supera su `espera_base_horas`; la de mayor exceso | espera −(exceso ÷ espera) en pasos de 5 % (5–50 %) |
| Explotar (`rework`) | % retrabajo del TEP > `inteligencia.tablero.umbrales.retrabajo_wip_pct` | retrabajo = umbral |
| Acciones TOC (`toc`) | Las 2 primeras acciones configuradas para el cuello de botella (`produccion.acciones_restriccion`) | elevar: +2 UP/día; otras: espera −15 % |

Sin umbral configurado la regla no se evalúa (no se supone ninguno). La simulación usa la estación de menor capacidad; elevar
una estación saturada hoy que no es la de menor capacidad no aumenta la producción simulada (puede reducir su espera).

## 5. Verificación

| Qué | Prueba |
|---|---|
| Precisión: historia sintética, límites, hechos, permisos, restricciones de la tabla | `apps/api/test-erp/estimaciones.test.js` «precisión del pronóstico: semanas pasadas registradas antes de empezar…» |
| Medición por UP y agregado de 7 días contra un recorrido independiente de los eventos (µs exactos) | `apps/api/test-erp/estimaciones.test.js` «eficiencia de flujo medida: UP iniciadas y completadas…» |
| Promedio de precisión, eficiencia (medida, estimada, cobertura, rótulo), simulación y reglas | `tests/estimaciones-pronostico.test.mjs`, `tests/estimaciones-eficiencia.test.mjs`, `tests/estimaciones-simulacion.test.mjs` (en `npm test`) |
| Interfaz → API → base con Keycloak real | `tests/estimaciones-browser.mjs` (13 pasos: dirección, admin-lab, coordinador, técnico) |

```sh
export ERP_COMPOSE_PROJECT=inovatech-erp-dev ERP_DB_PORT=55442 ERP_OIDC_PORT=58092
node dev/erp/entorno-prueba.mjs --caso estimaciones_f3_api --sin-servidores -- npm run erp:test
node dev/erp/entorno-prueba.mjs --caso estimaciones_f3 --web 3025 --api 3125 -- node tests/estimaciones-browser.mjs
npm test && npm run lint
```

## 6. Decisiones pendientes (no tomadas aquí)

- Mostrar o no la precisión del pronóstico y la eficiencia de flujo en la barra ejecutiva fija (hoy 5 indicadores por diseño).
- Si el tiempo de proceso debe medirse en horario laboral (requiere calendario laboral) y si se registran pausas.
- Si el trabajo de un paso que termina en regreso debe contar como proceso, y si la estancia en Entrega es espera.
- Validación del pronóstico (backtest, deriva) antes de usarlo para decisiones; tratamiento de semanas con pronóstico 0.
- ~~Valores por defecto en código cuando falta configuración (`lib/flow.js`: jornada 8 h, umbrales 18 h y 6 h, 5 días hábiles;
  `data/flow.js`: pesos y umbrales de saturación) y el factor ½ del costo de retraso por UP en riesgo.~~ Corregido en el
  bloque G (DEF-05, 2026-10-03): sin `produccion.plazos` o `produccion.restricciones`, esos valores quedan nulos y la
  interfaz muestra «configuración pendiente»; el costo de retraso ya no suma las UP en riesgo.
- `produccion.tablero.medir_tiempo_estacion` existe en Configuración pero ningún cálculo lo usa (desde la fase 3 lleva la
  marca «pendiente» en la pantalla; decisión INT-21 en `docs/ERP-DECISIONES-PENDIENTES.md`).
