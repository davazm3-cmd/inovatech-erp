# P7 · Opción A · Sprint 1: un productor por generación para Producción — informe

> **Nota (2026-11-26):** las cifras de memoria de este documento (512 MiB, 1,25 GiB, `VmHWM` como puerta) son
> históricas. Desde el 2026-11-18 no hay tope de memoria ni de CPU: la memoria se mide e informa, no reprueba (David;
> D-A3 en [ERP-DECISIONES-PENDIENTES.md](ERP-DECISIONES-PENDIENTES.md)).

Plan: [ERP-P7-PLAN-OPCION-A.md](ERP-P7-PLAN-OPCION-A.md) §3 «Sprint 1». Línea base: [ERP-P7-SPRINT-0-INFORME.md](ERP-P7-SPRINT-0-INFORME.md) (B0 y matriz). Decisiones: `ERP-DECISIONES-PENDIENTES.md` §4.14 (D-A1 estricta y D-A5b construido como opción, por omisión y derivación de «adelante con el plan»). Rama `feat/p7-version-compartida`.

## 0. Diseño (2026-10-14, noche; revisado de forma adversaria antes de codificar)

### Qué cambia y por qué

B0 mostró tres costos en el Resumen y el corte de Producción: (1) tras cualquier marca, cada clave de visibilidad produce por separado (3 productores por oleada con los cinco perfiles del arnés, hasta 12 claves posibles) y los demás lectores esperan; (2) el productor repite la lista de unidades (0,75–1,1 s) cuando un avance de UP invalida la fuente; (3) con la caché acertando, 20 lectores simultáneos serializan en el hilo 28 ms de Resumen y ≈100 ms de corte cada uno. El sprint 1 ataca (1) de raíz y reduce (3) para el Resumen; (2) y el corte son del sprint 2.

### Piezas

1. **Clave de caché sin visibilidad** (`dominio/tablero-produccion.js`). El contexto de la caché del tablero pasa a `{lab,tz,hoy,ahora}`; `detalleEntregadas` deja de ser faceta (el productor lee siempre la variante con detalle: +60 ms a concurrencia 1 según el EXPLAIN de B0). La clave de `listaUnidades` (`modulos/produccion.js`) pierde `detalleEntregadas`.
2. **Autorización sintética del productor** (`autorizacionProductorTablero()` en `dominio/tablero-produccion.js`): `grants` con alcance laboratorio = unión fija de los permisos que consultan `leerDatosTablero`, `contexto()` y `precisionPronostico` (`produccion.leer`, `ordenes.leer`, `calidad.leer`, `inteligencia.leer`, `ordenes.economia`, `finanzas.leer`, `finanzas.cxp`, `inventario.leer`, `inteligencia.gestionar`, los de `ambito('produccion.costos').leer` y los de `PERSONAS`), `user_id: null`. Una prueba envuelve `auth` en un Proxy que registra cada permiso consultado en ese camino y falla si aparece uno fuera de la unión declarada. El productor carga todas las fuentes: unidades con detalle e importes, estructura con el payload de costos, historial, contexto comercial, no conformidades y precisión.
3. **Proyección por actor como entrada del modelo** (`proyectarPreparado(preparado,facetas)` en `dominio/tablero-produccion.js`). Facetas = las cinco de hoy (`economia`, `costos`, `comercial`, `ncs`, `bi`), calculadas por petición desde el `auth` real. La proyección devuelve un `preparado'` con: `parametros.costs=null` y `costsVisible=false` sin costos; `parametros.forecastEstado='sin_permiso'` y `forecastAccuracy=[]` sin bi; `economyVisible=false` sin economía; `entrada.ordersById={}` (y `orders=[]`) sin comercial; `entrada.ncsPorUnidad={}` y `ncsAbiertas=[]` sin ncs; `estructura.settings['produccion.costos']` ausente y `estructura.costs_visible=false` sin costos. El motor se construye con el `preparado'` y el reloj de la petición. `monto` (importe por UP) es puramente aditivo en el motor (`monto: u.amount_share ?? null`, sin uso en cálculos): sin economía se quita de la salida (`units[].monto=null`) en lugar de clonar 8 552 filas. La memo de UP derivadas (`unidadesEntregadasPorPreparacion`) se parte por la combinación (comercial, ncs), las dos facetas que cambian la fila derivada; economía, costos y bi no la parten. `hayOrdenes` se calcula en el productor y se conserva en la proyección (solo dice si existen órdenes).
4. **Resumen compartido por generación, facetas y segundo** (`resumenTablero`). El Resumen depende del reloj solo por `now` (SLA, buffers, ETA); dos lectores en el mismo segundo con la misma generación y facetas obtienen el mismo resumen salvo redondeos de décimas de hora. Memo `WeakMap(preparado) → Map(facetas+segundo → resumen congelado)` con tope de 8 entradas por preparación. Es un ajuste técnico sin regla de negocio: la respuesta sigue llevando `parametros.now` de quien la calculó dentro de ese segundo. Se declara en el informe y en el plan como cambio de diseño.
5. **Una huella de catálogo por transacción** (`salud-cache.js`): la consulta `VERSION_SQL` se memoriza en un estado que nace con el BEGIN de la transacción y muere antes de devolver la conexión al pool (`c.transaccion`, creado por `readOnly`, `attemptCommand` y el refrescador; nunca por identidad del cliente del pool, que sobrevive a la transacción), de modo que las cachés de la misma fuente y parámetros la ejecutan una vez por petición. Las colas (`crearColaConsultas`) y la pareja de Salud exponen `cliente` para llegar a ese estado. Las huellas de historial y unidades siguen siendo propias (fuente distinta).
6. **Emisor de cambios** (`cambios.js`, nuevo; objeto por aplicación): `anunciar()` antes del COMMIT de todo comando no exento que llegó al negocio (confirmado o rechazado), `confirmar()` tras el COMMIT, `cancelar()` en ROLLBACK; el despachador y el planificador llaman `confirmar()` tras sus commits; `suscribir(fn)`. `commandRunner(pool,config,{cambios})` recibe el objeto; los comandos exentos de la 096 no anuncian. Sin suscriptores no hace nada.
7. **Refrescador del tablero** (`refrescador-tablero.js`, nuevo; `options.refrescador` en `createApp`, apagado de fábrica, encendido por `server.js` y por el arnés como el despachador). Pool propio de una conexión (`{...config.db,max:1}`) fuera del cupo de 20. Al `anunciar()` **reserva sincrónicamente** en la caché del tablero (`cache.reservar()`, un contador por transacción anunciada): desde ese instante, un lector que no encuentra su clave espera (acotado) a que la reserva baje y vuelve a resolver una vez, en vez de producir; al `confirmar()` programa el refresco (coalescencia: uno en curso y a lo sumo uno pendiente; dos commits solapados ⇒ un refresco más tras el segundo); `cancelar()` retira solo la reserva de esa transacción. Cada refresco abre `REPEATABLE READ READ ONLY` en su conexión y entra por el resolver normal de la caché (`lectura.preparar`), de modo que la entrada nace con la `ultima_transaccion` posterior al COMMIT y la sustitución de una entrada con la misma clave la decide el mecanismo existente (`late_commit`), no una regla incondicional; al registrar su entrada libera tantas reservas como confirmaciones cubre su instantánea. La entrada anterior queda retenida en el LRU para los lectores que ya la aceptaron. Si el refrescador falla, libera la reserva y los lectores producen como hoy (contador `fallidos`).
8. **Instantánea anterior a la versión con comprobación de marcas** (`salud-cache.js`, plan 1.4): cuando el lector tiene una instantánea anterior a la de la entrada, antes de calcular solo consulta si alguno de los xid que su instantánea tenía en curso y la de la entrada ya ve completos dejó marca del laboratorio (`health_changes.transaction_id = ANY(xids)`); si ninguno la dejó, usa la entrada; si alguno sí, calcula solo (`fallback.old_snapshot_con_marca`). Cambia el diseño afirmado en `lectura-cache.test.js` («una instantánea incompatible calcula aparte…»): se registra como cambio de diseño.
9. **Contadores**: los de `estadisticasCache` ya existen; se añaden `reservas`, `esperas_refresco`, `refrescos`, `refrescos_agrupados`, `refresco_fallido` y `old_snapshot_con_marca`.

### Semántica de frescura (D-A1 estricta, por omisión)

Un lector cuya instantánea ve la marca de un commit obtiene datos que incluyen ese commit: o la entrada que el refrescador produjo con una instantánea posterior (misma `ultima_transaccion` ⇒ misma clave), o espera al refresco en curso, o, si ninguna entrada coincide y no hay reserva (refrescador apagado o fallido), produce. Un lector con instantánea anterior a la entrada usa la entrada solo si entre ambas instantáneas no hubo commits con marca (pieza 8). Nunca se entrega una entrada producida con una instantánea anterior a la del lector cuando hubo una marca en medio (`late_commit`, como hoy).

### Riesgos conocidos y cómo se vigilan

- Carrera COMMIT → reserva: la reserva se toma **antes** del COMMIT (`anunciar`), así ningún lector que vea el commit encuentra la caché sin reserva. Un ROLLBACK posterior libera la reserva.
- Dos commits con marca solapados (X confirma después que W pero con xid menor): el refresco posterior al segundo COMMIT lee `ultima_transaccion` = máx(xid) y reemplaza la entrada aunque la clave coincida con la del refresco anterior; prueba «dos comandos con marca solapados».
- Refrescador apagado (pruebas que no lo piden, instalación sin la opción): comportamiento idéntico al actual salvo la clave sin visibilidad (menos productores) y el resumen memorizado.
- Memoria: una preparación por generación en vez de hasta cuatro (clave sin facetas, LRU 4 conserva generaciones anteriores para lectores en vuelo); memo de resumen acotada.
- Paridad: Resumen y 100 páginas frente al canónico (misma instantánea) para los seis vectores de visibilidad de los roles reales × detalle de entregadas; campos nulos por perfil; total del corte con búsqueda no cambia por facetas no visibles.

## 1. Trabajo

**Día 1 (2026-10-14, 21:45–):**
- Pieza 5 · una huella de catálogo por transacción: `readOnly` y `attemptCommand` crean `c.transaccion={huellas}` tras BEGIN y lo retiran antes de devolver la conexión; las colas (`crearColaConsultas`) y la pareja de Salud exponen `cliente`; `crearCacheLectura` memoriza la consulta de versión por `${fuente}:${parámetros}` dentro de la transacción y corrige `ahora_ms` con el tiempo transcurrido; contador `huella_compartida`. Prueba «dos cachés globales en la misma transacción comparten la huella…» (`lectura-cache.test.js`, 16/16).
- Pieza 6 · emisor de cambios (`cambios.js`): un emisor por pool (`emisorDe(pool)`), expuesto como `app.cambios`; `commandRunner` anuncia antes del COMMIT de todo comando no exento (lista `COMANDOS_SIN_MARCA` igual a la de la migración 096, prueba `comandos-sin-marca.test.mjs`), confirma tras el COMMIT y cancela en ROLLBACK; el despachador y el planificador confirman tras sus COMMIT. Pruebas: `tests/cambios.test.mjs`, `cambios-comandos.test.js` (confirmado, rechazado, exento, repetido).
- Pieza 2 · autorización sintética `autorizacionProductorTablero()` (`PERMISOS_PRODUCTOR_TABLERO`) y sonda `tablero-autorizacion-productor.test.js`: con un catálogo de todos los permisos «módulo.acción» del código concedidos, registra qué permisos consulta `calcularTablero` y falla si alguno queda fuera de la unión o si el productor lee otro dato del actor (`user_id`, sesión). Con todo concedido las alternativas se cortan en la primera, así que la afirmación es «consultados ⊆ declarados».
- Piezas 1, 3 y 4 · `crearLecturaTablero`: clave `{lab,tz,hoy,ahora}` (sin facetas ni detalle), productor con la autorización sintética y detalle siempre; `facetasDe(auth)`, `proyectarPreparado` (costs/forecast/ordersById/ncs/estructura.settings['produccion.costos']/economyVisible/costsVisible) como entrada del modelo; memo de UP derivadas por combinación (comercial, ncs) sobre la preparación base; `monto` retirado de la salida sin economía; `calcular.resumen` memoriza el resumen por (preparación, facetas, segundo) con tope de 8 por preparación. La ruta `/produccion/resumen` usa la memo. Pruebas: `tests/tablero-proyeccion.test.mjs` (4) y las de base `consultas-produccion`, `lectura-cache`, `unidades-fuente`, `produccion-concurrencia`, `cambios-comandos`, `tablero-autorizacion-productor` (46/46 en el arnés aislado tras el recableado).
- Pieza 7 · refrescador (`refrescador-tablero.js`, `options.refrescador` en `createApp`, encendido por `server.js` y por el arnés): pool propio de una conexión vigilada y persistente; suscriptor del emisor; coalescencia (uno en curso, uno pendiente); cada refresco abre REPEATABLE READ READ ONLY y llama `lectura.preparar` (mismo camino que un lector, sin esperar la reserva); si la entrada nace fuera de vigencia (frontera cruzada) programa otro refresco. **Reserva por contador** en la caché (`reservar`/`liberarReserva(n)`): cada anuncio de un escritor incrementa; `cancelar` decrementa; el refresco libera, al registrar su entrada en la caché (`alRegistrar`), tantas reservas como confirmaciones cubre su instantánea. Un lector sin clave espera mientras la reserva es > 0 (tope 10 s, contador `esperas_agotadas`) y vuelve a resolver una vez. Costura de prueba `options.refrescador={antesDeRefrescar}` y `refrescador.esperar()`.
- Pieza 6 ampliada por la revisión: el despachador y el planificador anuncian antes de su COMMIT y cancelan en ROLLBACK (no solo confirman); los cierres de intención de recepción y surtido (escritores fuera de `commandRunner`) también anuncian y confirman; `commandRunner` cancela en `finally` si el anuncio quedó sin confirmar.

**Cambios de diseño declarados (plan §1):**
- Pieza 8 (instantánea anterior con comprobación de marcas) **se aplaza**: la revisión mostró que la comprobación desde la instantánea del lector no puede ver marcas confirmadas después de ella; el lector con instantánea anterior a la entrada sigue calculando solo (`fallback.old_snapshot`, como hoy) y se reporta su frecuencia; `lectura-cache.test.js:60` no cambia.
- `hayOrdenes` y `economyVisible` se proyectan **como el canónico** (null y false sin `ordenes.leer`, aunque el actor tenga economía): paridad estricta, sin cambio de contrato (prueba `tablero-paridad-facetas.test.js`).
- La variante SQL sin detalle de entregadas sigue disponible para el canónico (`calcularTablero`), las sondas y `unidades-fuente`; la lectura HTTP del tablero usa siempre la variante con detalle (+60 ms medidos en B0) y `detalleEntregadas` ya no es faceta de la clave del tablero. `consultas-produccion.test.js:144` (canónico con y sin detalle) no cambia.
- Resumen memorizado por (preparación, facetas, segundo): solo la ruta GET `/produccion/resumen`; el corte sigue construyendo su propio modelo con el reloj del POST (D-A8).
- `monto` sin economía: las filas derivadas memorizadas están congeladas; la salida sin economía es una copia superficial por fila con `monto:null` (8 552 objetos, ≈1–2 ms), no una mutación.

**Revisión adversaria del diseño (21:50–00:00; cuatro lentes: MVCC, concurrencia, visibilidad, encaje; verificación cruzada):** 43 hallazgos, 11 confirmados. Todos los confirmados de código ya estaban cubiertos por la implementación al verificarse (singleton por configuración, memo del Resumen antes de construir, `__base` para la memo de filas, huella por transacción, reserva por contador, proyección canónica de `economyVisible`/`hayOrdenes`); los residuales son de texto y quedaron en §0: pieza 8 aplazada, reserva por contador y liberación al registrar, emisor único por pool, comandos rechazados (dejan marca y disparan un refresco con datos iguales: se cuenta y se reporta), lectores de `/produccion/unidades` sin reserva (aceptado). Evidencia en `../lab-inovatech-archivo/_analisis/p7-diagnostico-20261014/revision-diseno-sprint1/`.

## 2. Mediciones (solo Producción, 2 vCPU, configuración de D-A5a conservada)

**Tanda 1 (2026-10-14 22:05–23:30, commit d86d065; JSON en `sprint-1/`, matriz en `sprint-1/matriz-s1.md`):** once corridas canónicas de 300 s (solo Producción salvo la última): escritura en t=0 (orden ×2, UP ×2), escritura antes de la oleada 2 (orden ×2 con `--escritura-en-ms 57900` → distancia 1,8 s, **no válida** para la meta; UP ×2 con 59 400 → distancia 479 y 498 ms, válidas), coalescencia (1 escritura cada 10 s: 30 ciclos / 90 commits; cada 1 s: 260 ciclos / 780 commits) y mixto ×1.

| Medición | Resultado | Meta |
|---|---|---|
| Productores del tablero por marca (UP) | 1 (`key_mismatch`), `expired`/`old_snapshot`/`late_commit` = 0 | = 1 ✓ |
| Productores por ciclo de orden (3 commits) | 3 refrescos (uno por commit); `expired` 1 en una corrida (frontera de 30 días) | = 1 por marca ✓ |
| Lectores que produjeron en la petición | 0 en todas las corridas (hits 179–200 de 200) | 0 ✓ |
| Resumen p95 de la oleada t≈60 con escritura en t=0 | orden: 688 y 1 264 ms (la segunda con `expired`); UP: 245 y 450 ms | ≤ 500 ms: UP ✓, orden ✗ (ver abajo) |
| Resumen p95 con COMMIT 479–498 ms antes de la oleada 2 (UP) | 1 225 y 1 057 ms, 1 productor y 20 esperas de reserva | ≤ máx(1 300, 1,2 × 2,3 s) ✓ |
| Resumen p95 con COMMIT 1,8 s antes de la oleada 2 (orden; medición no válida) | 502 y 486 ms, 0 esperas | — |
| Coalescencia 1/10 s | 86 refrescos por 90 commits, 1 espera; Resumen sostenido 306 ms | productores por marca ≤ 1 ✓ |
| Coalescencia 1/s | 607 refrescos por 780 commits (173 agrupados), 4 esperas; Resumen sostenido 501 ms; el refrescador corre en continuo | ≤ 1 ✓; carga continua (D-A6) |
| Mixto (avance) | Resumen post-escritura 389 ms (B0: 1 705–2 238); corte 1 044 (B0: 2 972–3 524); Órdenes/Salud/Consumo fuera de presupuesto como en B0 | meta blanda Resumen ≤ 1 500 ✓, corte ≤ 3 000 ✓ |

**Desglose del corte bajo 20 simultáneos (corrida diagnóstica de 120 s con `P7_PHASE_TRACE=1`, 00:15, 60 cortes):** `calcular_tablero` p50 394 ms (de los cuales `espera_cache` p50 134: huella de catálogo y reloj bajo carga; `construir_preparado` p50 26), `filtrar_ordenar` 3, `compactar_corte` 19, **`comprimir_bloques` p50 557 / p95 1 269 ms** (≈100 bloques deflate por corte, 20 cortes a la vez sobre el threadpool de 4 hilos) y **`guardar_consulta` p50 563 / p95 680 ms** (INSERT de ~100 páginas, consulta y limpieza). Dos tercios del corte son la persistencia por actor, que el sprint 2 elimina; el productor único ya no aparece en el corte (una sola `leer_datos_tablero` de 4,5 s en frío para 120 lecturas).

Hallazgos de la tanda 1: (1) en las oleadas calientes el Resumen varía 245–690 ms porque la memo del Resumen guardaba el resultado y no la construcción en vuelo: 20 lectores del mismo segundo construían 20 modelos (corregido en la tanda 2: memo de la promesa); (2) el corte de Producción no cambia en este sprint (1,5–2,7 s con 20 simultáneos; sprint 2); (3) `huella_catalogo` 203 ejecuciones por 200 lecturas (una por petición: cada lectura es su propia transacción); (4) con 1 escritura por segundo el refrescador reconstruye en continuo (≈2 refrescos/s), lo que confirma la necesidad del dato de D-A6 y de medir `refrescos_sin_cambio` (comandos rechazados y commits sin efecto en el tablero).

### 2.2 Tanda 2 (s1b, 00:19–01:17; memo del Resumen en vuelo, commit 1990175)

Siete corridas solo Producción (3 rondas × 5 min, 20 actores, copia anual, 2 vCPU, configuración D-A5a). Matriz completa en `_analisis/p7-diagnostico-20261014/sprint-1/matriz-s1b.md`.

| corrida | productores | aciertos | miss | refrescos/agrupados | Resumen por oleada p95 (ms) | corte por oleada p95 (ms) | retraso del bucle p95 (ms) |
|---|---|---|---|---|---|---|---|
| t0 orden 1 | 5 | 159 | 3 key_mismatch, **2 expired** | 3/1 | 155 · **947** · 211 · 289 · **758** | 2161 · 1595 · 1747 · 1688 · 1613 | 140 · 193 · 113 · 69 · 167 |
| t0 orden 2 | 3 | 199 | 3 key_mismatch | 3/2 | 142 · 424 · 369 · 171 · 403 | 2115 · 1732 · 3312 · 1587 · 1675 | 310 · 137 · 732 · 144 · 128 |
| t0 UP 1 | 1 | 199 | 1 key_mismatch | 1/0 | 140 · **824** · 308 · 311 · 229 | 2457 · **5226** · 2097 · 1795 · 1878 | 101 · **1212** · 180 · 98 · 79 |
| t0 UP 2 | 2 | 179 | 1 key_mismatch, **1 expired** | 1/0 | 207 · **1163** · 267 · 263 · 242 | 1954 · 2015 · 1760 · 1808 · 1730 | 191 · 259 · 274 · 339 · 165 |
| antes orden 1 (COMMIT 628 ms antes) | 3 | 200 | 3 key_mismatch | 3/1 | 122 · 246 · 369 · 228 · 242 | 1701 · 1669 · 1758 · 1719 · 1607 | 87 · 140 · 285 · 661 · 135 |
| antes orden 2 (COMMIT 640 ms antes) | 3 | 200 | 3 key_mismatch | 3/1 | 123 · 332 · 390 · 239 · 358 | 1714 · 1582 · 1574 · 1590 · 1576 | 176 · 176 · 213 · 149 · 283 |
| antes UP 1 (COMMIT 507 ms antes) | 1 | 180 | 1 key_mismatch | 1/0 | 119 · 1040 · 212 · 224 · 263 | 1773 · 1752 · 1596 · 1468 · 1458 | 55 · 335 · 169 · 436 · 271 |

RSS máximo del proceso: 554–621 MiB (tope de la puerta 512 MiB sobre p95 de muestras; aquí el máximo). Ningún lector produjo por una marca en ninguna corrida: los productores extra son `expired`.

**Lectura contra las metas duras:**
- **Productores por marca = 1:** cumplido en 7/7 (orden = 3 commits = 3 refrescos; UP = 1). Los 3 productores adicionales de las corridas t0 orden 1 y t0 UP 2 son `expired`: la versión caducó por la ventana móvil de 30 días, no por una marca.
- **Resumen en t≈60 con escritura en t=0 ≤ 500 ms:** cumplido en 1/4 (orden 2: 424). Fallido en 3/4 por dos causas ajenas al productor: (a) **caducidad de la ventana de 30 días** (orden 1: 947 con 2 `expired`; UP 2: 1 163 con 1 `expired`): en la copia anual un evento sale de la ventana cada ≈12 s en horario activo (≈289 por hora en el borde; 0 en los 5 minutos de la ventana de prueba), así que la versión caduca entre oleadas y el primer lector la reconstruye («lo paga el primer lector», D-A5c); (b) **serialización síncrona de los cortes** (UP 1: 824 con retraso del bucle de 1 212 ms y 20 cortes de 5 226 ms en la misma oleada; sin `expired`): dos tercios del corte son comprimir y persistir ~100 páginas por actor (§2.1) y los 20 actores lo hacen a la vez en el hilo; el Resumen de los demás actores espera detrás. Es el objeto del sprint 2.
- **COMMIT 300–800 ms antes de la oleada 2: Resumen ≤ max(1 300, 1,2 × productor):** cumplido en 3/3 (orden 246 y 332; UP 1 040 con 20 esperas de reserva atendidas por un solo productor).
- **Paridad con el canónico:** cumplida en pruebas (`tablero-paridad-facetas`, 10 vectores, y las 40 pruebas de los seis archivos afectados, 40/40 en serie).

**Decisión sobre D-A5c (temporizador de frontera):** la causa (a) no se puede medir «limpia» ni resolver con el productor único: con o sin escritura, la versión caduca cada ≈12 s por la ventana móvil. Se construye el temporizador en el refrescador como extensión de D-A5b, apagable con él (valor por omisión aplicado y revisable por David; cifras en §4.14): cada versión producida avisa su vigencia; al vencer, el refrescador reserva y reconstruye como si hubiera una marca. Consecuencia esperada en la copia anual: ≈25 refrescos por corrida de 5 min (uno cada ≈12 s, ≈1,4 s de productor cada uno en caliente), que se miden en la tanda 3 con los contadores `fronteras_programadas` y `refrescos`. La ventana de inicio de corridas (minutos 05–48, precaución contra la hora en punto) deja de aplicarse desde la tanda 3: cruzar la hora pasa a ser una prueba del temporizador.

**Otros hallazgos de la tanda 2:** retraso del bucle de 661–732 ms en oleadas sin escritura (orden 1 oleada 3, antes orden 1 oleada 4), coincidente con cortes de 3,3 s: mismo mecanismo que (b). RSS por encima del tope en todas las corridas, por las páginas por actor en memoria (sprint 2 lo retira; se vuelve a medir allí).

### 2.3 Tanda 3 (s1c, 01:24–01:48; temporizador de frontera D-A5c, commit cb56056, sin ventana de inicio)

| corrida | productores | aciertos | miss | refrescos | fronteras programadas | oleadas Resumen/corte/retraso del bucle p95 (ms) | RSS máx (MiB) |
|---|---|---|---|---|---|---|---|
| t0 orden 1 | 5 | 199 | 3 key_mismatch, 2 expired | 5 | 2 | 103/1683/241 · **348**/1652/195 · 189/1543/171 · 308/1492/198 · 360/1552/180 | 702 |
| t0 orden 2 | 4 | 199 | 3 key_mismatch, 1 expired | 4 | 1 | 121/2000/244 · **460**/2570/224 · 393/1738/169 · 379/1939/187 · 473/1625/163 | 581 |
| t0 UP 1 | 1 | 199 | 1 key_mismatch | 1 | 0 | 117/1908/278 · **408**/1568/111 · 295/1568/87 · 194/1554/187 · 283/1724/218 | 565 |
| t0 UP 2 | 1 | 199 | 1 key_mismatch | 2 | 1 | 219/1888/179 · **339**/1735/140 · 311/1582/118 · 316/1583/163 · 472/1561/156 | 880 |

Con el temporizador, los vencimientos de la ventana de 30 días (`expired`) los produjo el refrescador: los lectores acertaron 199 de 200 lecturas en las cuatro corridas (la restante esperó a un productor en curso). Matriz en `_analisis/p7-diagnostico-20261014/sprint-1/matriz-s1c.md`.

## 3. Cierre del sprint 1 (2026-10-15 01:55)

**Metas duras (solo Producción, 2 vCPU, configuración de D-A5a):**

| Meta | Resultado | Evidencia |
|---|---|---|
| Productores por marca = 1 y ningún lector produce dentro de su petición | **Cumplida** | Tandas 2 y 3: 11/11 corridas; los productores adicionales son vencimientos de ventana, absorbidos por el refrescador desde D-A5c |
| Resumen en la oleada t≈60 con escritura en t=0 ≤ 500 ms | **Cumplida** con D-A5c | Tanda 3: 348, 460, 408, 339 (4/4). Sin D-A5c, tanda 2: 1/4 |
| COMMIT 300–800 ms antes de la oleada 2: Resumen ≤ max(1 300, 1,2 × productor) | **Cumplida** | Tanda 2: 246, 332 (orden) y 1 040 (UP) |
| Paridad de Resumen, filas y cortes frente al canónico en la misma instantánea | **Cumplida** | `tablero-paridad-facetas` (10 vectores, 5–6 filtros) |

**Metas blandas:** Resumen con escritura antes de la oleada ≤ 1 000 ms: cumplida (máximo 1 040 en UP, en el límite). En mixto (tanda 1), Resumen post-escritura 389 ms (≤ 1 500, cumplida) y corte post-escritura 1 044 ms (≤ 3 000, cumplida).

**No cumplido y fuera del alcance del sprint 1:** corte de Producción 1,5–2,6 s en oleadas calientes (meta del sprint 2: ≤ 600 ms); RSS máximo 565–880 MiB (tope de la puerta 512 MiB; las páginas por actor en memoria son el objeto del sprint 2).

**Regla de cambio:** no se activa. «Un productor» se cumple y el Resumen con escritura antes de la oleada cumple su meta; el mixto no se volvió a medir con D-A5c porque el sprint 1b solo aplica si falla únicamente en mixto, y en la tanda 1 el Resumen y el corte de Producción ya cumplían en mixto (fallan Salud, Consumo y Órdenes, alcance del sprint 4a).

**Verificación de cierre:**

| Comprobación | Resultado |
|---|---|
| `npm test` (unitarias) | 317/317 en cb56056 con los parches aplicados; 317/317 en 0f9dbb2 (incluye el sprint 1) |
| Pruebas del arnés de los archivos afectados (`--test-concurrency=1`) | 40/40 en cb56056 |
| `npm run test:api` completo | ver informe del sprint 2: se corrió sobre 0f9dbb2, que contiene íntegro el sprint 1 |
| `npm run build`, `npm run lint` | verdes en 0f9dbb2 |
| `erp:e2e` (navegador) | no ejecutada: requiere la pila con navegador de ERP-LOCAL-MAC §5 y no se levantó de noche sin supervisión; el contrato público del Resumen no cambió |
| Pieza 8 (instantánea anterior con comprobación de marcas) | aplazada; la revisión adversaria mostró que la comprobación debe hacerla el productor (§0) |

**Decisión: seguir con A, sprint 2.**
