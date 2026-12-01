---
status: migrated
fecha: 2026-11-27
fuente: commit 341697f (rama dev)
modulo: 14-produccion
---
# Plan migrado: Producción

`API` = `production-board-v2/apps/api/src`; `WEB` = `production-board-v2/apps/web/src`.

## Arquitectura
Cada archivo de `API/modulos/` registra rutas con `readRoute` y `commandRoute` (`API/comun.js`) y delega las reglas en `API/dominio/`. Los comandos reciben `expected_revision`, devuelven recibo y dejan evento y auditoría. Módulos: `produccion.js`, `rutas.js` (estaciones, líneas, rutas, ruteo), `escaneo.js`, `tiempos.js`, `calidad.js`, `tablero-produccion.js`. Dominio: `flujo.js`, `rutas.js`, `ruta-automatica.js`, `tablero-produccion.js`, `tiempos.js`, `unidades-elegibles.js`, `version-tablero.js`, `salud-cache.js`.

## Bloqueo de equipos (DEC-4)
`vigilarEstacionBloqueada` (`dominio/flujo.js`) se llama en `avanzarUnidad`, `adelantarUnidad` y `regresarUnidad` antes de mover la UP; los tres comandos aceptan `forzar_bloqueo` (permiso `produccion.supervisar`, validado en `authorize` y otra vez en el dominio). Migración 239 (`stations.block_stops` boolean NULL, sin valor de fábrica; Configuración › Estaciones elige «Detiene» o «Solo avisa» y avisa «Falta elegir si el bloqueo detiene esta estación» mientras sea NULL); `crearRetrabajo` (`modulos/calidad.js`) acepta también `forzar_bloqueo`. La bitácora es `production_unit_events` (tipo `excepcion`), `order_events` y `audit_entries`. Web: `ForzarBloqueoDialog` desde `comandoUP` en `DashboardPage.jsx`.

## Lecturas
`/api/v1/produccion/{estructura,unidades,unidades/:id/eventos,historial,eventos,trazabilidad,personal,resumen,rutas,estaciones,lineas,ruteo,tiempos,escaneo/estado}`, `/api/v1/produccion/rutas/:id` y partidas, `/api/v1/calidad/{checklists,unidades/:id/inspecciones,no-conformidades,retrabajos}`.

## Comandos
| Comando | Ruta | Permiso | Línea |
|---|---|---|---|
| avanzarUnidad | `/produccion/unidades/:id/avance` | operar (+destajo.registrar) | `produccion.js:523` |
| moverUnidad (adelanto) | `.../adelanto` | supervisar | `:546` |
| regresarUnidad | `.../regreso` | operar (supervisar según tipo) | `:559` |
| iniciarUnidad | `.../inicio` | operar | `:583` |
| ponerUnidadEnEspera | `.../espera` | operar | `:596` |
| liberarEsperaUnidad | `.../liberar-espera` | operar | `:609` |
| escaneo | `/produccion/escaneo` | operar | `escaneo.js:72` |
| registrarDispositivoEstacion | `/produccion/estaciones/:id/dispositivos` | configurar | `:147` |
| revocar dispositivo | `/produccion/dispositivos/:id/revocacion` | configurar | `:164` |
| guardarPinGafete | `/personal/:id/pin` | configuracion.gestionar | `:186` |
| crearEstacion / ordenar / guardar | `rutas.js` | configurar | `:424` / `:455` / `:483` |
| crearLinea / guardarLinea | `rutas.js` | configurar | `:528` / `:547` |
| crearRuta / guardarRuta | `rutas.js` | configurar | `:583` / `:615` |
| borrador / versión / publicar / archivar / descartar | `rutas.js` | configurar | `:631` / `:660` / `:681` / `:717` / `:734` |
| asignación de ruta / alterna / retiro | `/produccion/ruteo/...` | configurar | `:753` / `:796` / `:833` |
| guardarTiemposProduccion | `/produccion/tiempos/rutas/:id` | configurar | `tiempos.js:80` |
| guardarChecklist | `/calidad/checklists/:id/version` | calidad.configurar | `calidad.js:174` |
| inspeccionarUnidad | `/calidad/unidades/:id/inspeccion` | calidad.inspeccionar | `:200` |
| registrar / cambiar estado / reabrir NC | `/calidad/no-conformidades...` | inspeccionar o gestionar | `:278` / `:299` / `:323` |
| crearRetrabajo / cambiarEstadoRetrabajo | `/calidad/retrabajos...` | gestionar o inspeccionar / operar | `:345` / `:389` |
| consultas tablero y materiales | POST `/produccion/tablero/consultas`, `/materiales/consultas` | leer | `tablero-produccion.js:53`, `:116` |
| consultas NC y retrabajos | POST `/calidad/.../consultas` | leer | `calidad.js:101`, `:126` |

## Tablas y migraciones
022 flujo, 023 calidad, 032 rutas, 040 custodia, 050 rutas alternas, 052 cancelación en producción, 074 conteos de calidad y folios, 087 salud, 092 y 093 consultas, 094 índices de eventos, 102 versiones, 114 escaneo, 162 cambio productivo, 187 tiempos, 192 escáner por estación, 194 espera, 200 entrega y calidad, 220 ruta por metal y prueba. Privilegios del runtime en `API/privilegios/` (p. ej. `192_escaneo_estaciones.js`: dispositivo solo se revoca, PIN se reemplaza, lecturas solo alta).

## Permisos
Ver tabla de `spec.md` §6; roles propuestos en `API/roles-propuestos.js:12-17`.

## Ajustes
`produccion.tablero` (avance automático al liberar, permitir devolución, mostrar entregadas, medir tiempo por estación), `produccion.plazos` (días por línea, factor de prioridad, umbrales, jornada), `produccion.capacidad`, `produccion.costos`, `calidad.no_conformidades` (exigir causa, política de materiales incompletos). Semilla de desarrollo: `API/semillas/010_base_erp.js:121-122`.

## Planificador y avisos
Planificador apagado de fábrica, frecuencia 5 a 10080 min sin valor de fábrica, una ejecución por ventana (`API/planificador.js:25,34,64`); solo `ordenes.sin_avance` toca Producción (`API/modulos/tablero-ordenes.js:876-905`). Avisos: `API/avisos-catalogo.js:41-46` (`produccion.ruta_publicada`, `produccion.contenido_cambiado`, `calidad.rechazo`, `calidad.retrabajo`, `calidad.orden_cancelada`) y relacionados `:36,40,48,74-76`. Requisitos PRO-FR-140 a 142.

## Web (leída completa)
- Raíz `WEB/components/produccion/`: ProduccionPage (13 pestañas, LIS-30), ProduccionDestajo, Inspeccion, NoConformidades, CalidadDialogs, Retrabajos, RetrabajosResumen, Capacidad, Bottlenecks, SlaEngine, FlowAnalytics, ConsumoAlCompletar, estacion.mjs, etiquetaUnidad.js, imprimirEtiqueta.js (PRO-FR-080 a 089).
- `orden/` (Archivos, Actividad, ChatOrden, NotasInternas, Resumen) y `WEB/pages/EstacionPage.jsx` (PRO-FR-088, 089).
- `rutas/` (comun, constantes, DetallePartida, EditorRuta, EstacionesLineas, RecetasCatalogo, RutasLista, VersionesRuta, RuteoCatalogo, SupervisionRutas) y `WEB/components/configuracion/{Estaciones,Tiempos,Planificador}.jsx` (PRO-FR-090 a 097).

## Pruebas (qué afirman; archivos en `apps/api/test-erp`)
Detalle por archivo en `spec.md` §4.7 a §4.14: `rutas`, `escaneo`, `captura-escaneo`, `tiempos`, `calidad-entrega`, `consultas-produccion`, `consultas-calidad`, `produccion-concurrencia`, `rutas-alternas`, `ruta-metal-220`, `cancelacion-produccion`, `calidad-folios-cancelacion`, `custodia-produccion` (frontera con Inventarios: `CUSTODIA_INSUFICIENTE`, `LOTE_RETENIDO`, `LOTE_VENCIDO`, `INFORMACION_INSUFICIENTE`), `lineas-material-conjuntos`, `produccion-conteos-elegibles`, `tablero-autorizacion-productor`, `tablero-paridad-facetas`, `refrescador-tablero` (rendimiento, no reglas), `catalogo-dental-rutas`, `flujo`, `medicion-flujo-conjuntos`, `planificador`, `captura-cambio-productivo`, `captura-ruta-alterna-revision`, `captura-s34-aceptar-producir`, `captura-s46-produccion`, `captura-cancelacion-avisos`.

## Código del 11-27
PR #253 (fusionado en `origin/dev`): `lineas-fabrica.js`, `instalar.js`, `migrate.js` y `tests/instalacion-lineas.e2e.mjs` crean la línea Barras sin rutas (spec §9 D-9). PR #255 `origin/docs/entregas-laboratorio-1127` (sin fusionar): solo documentos (spec §9 D-10 a D-14).

## Verificación (no ejecutada)
Según AGENTS.md: desde `production-board-v2`, `npm run test:api` con el arnés `dev/erp/entorno-prueba.mjs`, `--caso` propio. Esta tarea solo escribió documentación.
