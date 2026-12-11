---
status: migrated
fecha: 2026-11-27
fuente: commit b52b470 (rama dev), ingeniería inversa de production-board-v2; contraste con las respuestas del laboratorio del 2026-11-27 aún no fusionadas
modulo: 18-inteligencia
---

# Plan técnico migrado: Inteligencia

Completada 2026-11-27: lectura completa y contraste con 11-27.

Todas las rutas son relativas a `production-board-v2/`, salvo `docs/` (raíz del repositorio). Describe lo que el código hace hoy; no agrega reglas.

## 1. Arquitectura

- Capa derivada de solo lectura. Cada informe lee otros módulos con `ctx.leer(url)` (`app.inject` con la cookie de quien consulta), con hasta 4 intentos y tope de 200 rutas previstas (`apps/api/src/modulos/inteligencia.js`).
- Dominio: `apps/api/src/dominio/inteligencia.js` (cálculo, ventanas, alertas, salud, pronóstico), `apps/api/src/dominio/inteligencia-kpis.js` (catálogo de 60 indicadores y 5 periodos), `apps/api/src/dominio/inteligencia-modulos.js` (11 rutas de equipos e inventario y estados de sección), `apps/api/src/dominio/inteligencia-hechos.js` (60 manejadores de detalle), `apps/api/src/dominio/rentabilidad.js` (compartido con Finanzas y Dentistas).
- Ajustes versionados: `apps/api/src/ajustes/inteligencia.js` con `inteligencia.tablero`, `inteligencia.alertas` e `inteligencia.metas`.
- Semillas de ejemplo: `apps/api/src/semillas/090_inteligencia.js` y `apps/api/src/semillas/096_inteligencia_f2.js`. Ningún dato de ejemplo vive en las migraciones.

## 2. Endpoints

Todas cuelgan de `apps/api/src/modulos/inteligencia.js`. Lectura requiere `inteligencia.leer`; comandos, `inteligencia.gestionar` (metas, además, autoriza por visibilidad del indicador).

| Ruta | Método | Permiso |
|---|---|---|
| resumen | GET | leer |
| hoy | GET | leer |
| alertas/:tipo | GET | leer (`cartera_vencida` exige economía) |
| produccion | GET | leer |
| calidad | GET | leer |
| productividad | GET | leer (por persona: destajo o nómina) |
| rentabilidad | GET | leer + economía |
| clientes | GET | leer |
| finanzas | GET | leer + economía |
| logistica | GET | leer |
| inventario | GET | leer |
| salud | GET | leer (`actualizar=1` fuerza lectura exacta) |
| operacional | GET | leer |
| hechos | GET | leer (económicos según visibilidad) |
| metas | GET | leer |
| metas | POST | gestionar |
| estrategias | GET | leer |
| estrategias/:id/historial | GET | leer |
| estrategias | POST | gestionar |
| estrategias/:id | PATCH | gestionar |
| estrategias/:id/avance | POST | gestionar |
| estrategias/:id/estado | POST | gestionar |
| pronosticos | POST | gestionar |

Códigos propios: 400 `DATOS_INVALIDOS`, 403 `NO_AUTORIZADO`, 404 `NO_ENCONTRADO`, 409 `CONFIGURACION_PENDIENTE`, `REVISION_CAMBIO`, `ESTRATEGIA_CERRADA`, `AVANCE_DERIVADO`, `SEMANA_CAMBIO`, `PRONOSTICO_YA_REGISTRADO`, 422 `RESPONSABLE_INVALIDO`, `META_IGUAL_A_BASE`, 503 `FUENTE_NO_DISPONIBLE`.

## 3. Tablas

- `apps/api/migrations/033_inteligencia.sql`: `bi_strategies` (triggers), `bi_strategy_events` (append-only), `bi_forecast_snapshots` (inmutable), comandos de permiso.
- Salud del dato (proyecciones en tablas normales, mantenidas por triggers): `apps/api/migrations/087_salud_produccion.sql`, `apps/api/migrations/088_salud_custodia.sql`, `apps/api/migrations/090_salud_materiales.sql`; marcas de cambio en `apps/api/migrations/086_salud_revisiones.sql` (inmutable); la 150 completa la cobertura y la 096 excluye 6 lecturas de «operaciones». La 054 reescribe funciones de costeo como `sql STABLE`; la 089 y la 091 solo agregan índices; la 103 crea `read_versions` y `read_version_items` (lecturas de Órdenes, no de Salud).
- **No hay vistas materializadas ni refrescadores en SQL.**

## 4. Permisos

`inteligencia.leer` e `inteligencia.gestionar` (creados en `apps/api/migrations/020_administracion_accesos.sql`; `apps/api/src/privilegios/033_inteligencia.js` solo transcribe GRANT de tablas; no se localizó la asignación a roles). Dirección gestiona; Coordinación no (`tests/inteligencia-browser.mjs`). Visibilidad económica por `ordenes.economia`, `finanzas.leer` e `inventario.costos` (`apps/api/src/dominio/inteligencia.js`).

## 5. Caché, refrescadores y planificador (todo JS)

- `apps/api/src/dominio/salud-cache.js`: caché MVCC en memoria, importada por `apps/api/src/dominio/tablero-produccion.js`, `apps/api/src/dominio/finanzas-analisis.js`, `apps/api/src/dominio/inteligencia.js`, `apps/api/src/dominio/tablero-ordenes.js` y las diferencias y operaciones de Inventarios, entre otros. Espera de reserva máxima 10 s, adelanto 0,75, 2 recientes, ventana de 10 min, límite 32.
- `apps/api/src/dominio/salud-paralela.js`, `apps/api/src/dominio/salud-trace.js` (solo con `P7_PHASE_TRACE==='1'`), `apps/api/src/refrescador-lecturas.js`, `apps/api/src/refrescador-tablero.js` (Producción), `apps/api/src/consultas-lectura.js`, `apps/api/src/cola-consultas.js`.
- `apps/api/src/planificador.js`: 5 tareas (`inteligencia.pronostico`, `logistica.alertas`, `ordenes.sin_avance`, `equipos.alertas`, `finanzas.vencidos`), apagado de fábrica, ciclo de 60 s, frecuencia de 5 a 10 080 minutos. La tarea del pronóstico se lanza en `apps/api/src/modulos/inteligencia.js` con cuenta del sistema y sin permisos.
- Frescura por defecto: 60 s, 900 s y 30 s (`apps/api/src/config.js`); los 900 s se ajustan con `ERP_FRESCURA_REPORTES_S`.

## 6. Motor de flujo compartido (Producción, spec 14)

`shared/flujo/motor.js`, `shared/flujo/operacion.js`, `shared/flujo/precisionPronostico.js`; espejos web `apps/web/src/lib/operacion.js`, `apps/web/src/lib/precisionPronostico.js`, `apps/web/src/lib/simulacion.js`, `apps/web/src/data/flow.js`. Inteligencia solo consume tendencias en `Operacional.jsx`. Capacidad, cuellos de botella, análisis de flujo, SLA y barra ejecutiva son de Producción.

## 7. Web

Carpeta `apps/web/src/components/inteligencia/`: 7 vistas con subvistas (`InteligenciaPage.jsx`, constantes `TABS` y `SUBVISTAS`), inicial «Hoy»; estructura y archivos según `docs/specs/SPEC-INTELIGENCIA.md` (sustituye las 12 pestañas y `InteligenciaSummary.jsx`).

## 8. Pruebas

- API (`apps/api/test-erp/`, 31 casos): `inteligencia.test.js` 14, `inteligencia-f2.test.js` 7, `inteligencia-atencion.test.js` 4, `inteligencia-finanzas.test.js` 3, `inteligencia-ingreso-neto.test.js` 2, `inteligencia-concentracion.test.js` 1 y el auxiliar `inteligencia-flujos.js`.
- Salud: `apps/api/test-erp/salud-hallazgos.test.js` (13 casos) y `apps/api/test-erp/salud-proyecciones.test.js` (8); caché y refrescadores: `apps/api/test-erp/lectura-cache.test.js` (18), `apps/api/test-erp/refrescador-lecturas.test.js` (9) y `apps/api/test-erp/refrescador-tablero.test.js` (9); planificador: `apps/api/test-erp/planificador.test.js` (11) y `apps/api/test-erp/cuenta-sistema-planificador.test.js` (4).
- Navegador: `tests/inteligencia-browser.mjs` (6 bloques) y `tests/configuracion-browser/f3-inteligencia.mjs` (4 escenarios).
- Comando: `npm run test:api` con el arnés aislado `dev/erp/entorno-prueba.mjs` (ver `AGENTS.md`, «Verificación»).

## 9. Diferencias con las respuestas del 2026-11-27

Ver `spec.md` §9.2. Resumen: PAG-01 / C-3 (decidida 2026-12-10: esquema de pago por colaborador), COB-01, COB-02b, COB-06 / C-6 (decidida 2026-12-10: los 8 con crédito son independientes del grupo «Pago semanal»), TIE-01 y PRO-09 (`docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md`) no cambian código de Inteligencia; la respuesta de barras BAR-11 es solo de Captura.

## 10. Límites

Solo lo que no existe en dev: no hay vistas materializadas ni refrescadores SQL; ninguna prueba nombra `cola-consultas` y no se comprobó `consultas-lectura`; no hay prueba del TRUNCATE ni de los triggers de la 096; la limpieza de `read_versions` no está en SQL.
