---
status: migrated
fecha: 2026-11-27
fuente: commit b52b470 (rama dev)
modulo: 18-inteligencia
---

# Tareas migradas: Inteligencia

Completada 2026-11-27: lectura completa y contraste con 11-27.

Rutas relativas a `production-board-v2/`, salvo `docs/`.

## Hecho

- [x] Catálogo de 60 indicadores en 12 grupos y 5 periodos (`apps/api/src/dominio/inteligencia-kpis.js`).
- [x] 23 rutas, 17 de lectura y 6 comandos (`apps/api/src/modulos/inteligencia.js`).
- [x] 11 reglas de alerta con detalle y tope de 200 filas (`apps/api/src/dominio/inteligencia.js`).
- [x] Visibilidad económica por permiso en servidor (`apps/api/src/dominio/inteligencia.js`).
- [x] Estrategias con bitácora inmutable y transiciones por trigger (`apps/api/migrations/033_inteligencia.sql`).
- [x] Pronóstico semanal inmutable, registro manual y por planificador (`apps/api/src/modulos/inteligencia.js`).
- [x] Ajustes versionados `inteligencia.tablero`, `.alertas` y `.metas` (`apps/api/src/ajustes/inteligencia.js`).
- [x] Salud del dato con 11 coberturas, conflictos y brechas (`apps/api/src/dominio/inteligencia.js`).
- [x] 7 vistas web con subvistas (`apps/web/src/components/inteligencia/InteligenciaPage.jsx`, `TABS`; ver `docs/specs/SPEC-INTELIGENCIA.md`).
- [x] 31 casos de API y 2 archivos de navegador (`apps/api/test-erp/inteligencia.test.js`; `tests/inteligencia-browser.mjs`).

## Huecos

| # | Hueco | Cita |
|---|---|---|
| H-1 | Sin clasificación A/B/C ni riesgo por cliente en Inteligencia | `apps/web/src/components/inteligencia/Clientes.jsx` |
| H-2 | Sin exportaciones | `apps/web/src/components/inteligencia/InteligenciaPage.jsx` |
| H-3 | Defecto de SQL confirmado por lectura (alias `o` y `wa` sin JOIN) en dos manejadores de `hechos`, sin prueba (no ejecutado) | `apps/api/src/dominio/inteligencia-hechos.js` |
| H-4 | Sin prueba de lectura con cookie (FR-001), de `actualizar=1` ni de la ventana de 900 s | `apps/api/src/modulos/inteligencia.js` |
| H-5 | Ninguna prueba nombra `cola-consultas`; `consultas-lectura` no se comprobó (refrescadores y planificador sí tienen pruebas) | `apps/api/src/planificador.js` |
| H-6 | Inmutabilidad de eventos por trigger sin prueba directa (solo el UPDATE de instantáneas) | `apps/api/migrations/033_inteligencia.sql` |
| H-7 | Sin prueba de TRUNCATE ni de los triggers de la 096; limpieza de `read_versions` fuera de SQL | `apps/api/migrations/096_marcas_lecturas_temporales.sql` |
| H-8 | La prueba del pronóstico tolera dos caminos (`if (existe)`) | `apps/api/test-erp/inteligencia.test.js` |
| H-9 | `SEV` con dos claves casi iguales (`critica` y `crítica`); `Hoy.jsx` no usa `periodo`; «NC origen confirm.» siempre «sin dato»; fuentes fijas «Conectado» | `apps/web/src/components/inteligencia/shared.jsx`; `apps/web/src/components/inteligencia/ProductividadCalidad.jsx` |
| H-10 | Tendencia de restricción triplicada; `FORECAST_ESTADO` distinto en web y servidor | `apps/web/src/data/flow.js`; `shared/flujo/operacion.js` |
| H-11 | `docs/uml/10-inteligencia.md` desactualizado | `docs/uml/10-inteligencia.md` |
| H-12 | Las 22 preguntas INT-01 a INT-22 siguen sin respuesta de David | `production-board-v2/docs/ERP-DECISIONES-PENDIENTES.md` |

## Contraste con las respuestas del 2026-11-27

- [x] BAR-11 (`docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127.md`): solo Captura; sin efecto aquí.
- [ ] PAG-01 / C-3 (esquema de pago por colaborador, decidido por David el 2026-12-10; PAG-01 sin efecto): choque con productividad por persona; el esquema por colaborador está por construir (`docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md`).
- [ ] COB-01 (retrabajos 3 a 5 %): sin meta ni indicador equivalente; no se fija valor (`docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md`).
- [ ] COB-02b, COB-06 y C-6: tocan cartera y grupos de pago; los 8 clientes con crédito son independientes del grupo «Pago semanal» y COB-06 queda cerrada (David, 2026-12-10, C-6) (`docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md`).
- [x] TIE-01 y PRO-09: son de Producción (`docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md`).
- Filas ya en dev, sin marca: FIN-05, PRO-25, DES-16, CAP-04, CAP-07, PLA-07, PRO-08 y COB-02 (`docs/PREGUNTAS-LABORATORIO.md`).

## Límites de lectura

Solo lo que no existe en dev: no hay vistas materializadas ni refrescadores SQL; no existen las pruebas listadas en H-4 a H-8. Las pruebas se leyeron, no se ejecutaron.
