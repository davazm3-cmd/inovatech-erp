---
status: migrated
fecha: 2026-11-27
fuente: commit 341697f (rama dev), ingeniería inversa de production-board-v2
modulo: 15-inventarios
---

# Plan migrado: Inventarios

Describe cómo está construido hoy; no propone cambios. `API` = `production-board-v2/apps/api/src`, `WEB` = `production-board-v2/apps/web/src`, `MIG` = `production-board-v2/apps/api/migrations`.

## Arquitectura

- `API/modulos/inventarios.js` (50 líneas) ensambla 11 submódulos de `API/modulos/inventarios/`: lecturas 572 líneas, maestros 359, operaciones 1109, conteos 293, abastecimiento 922 (más `abastecimiento-sql.js` 163), recall 114, custodia 585, exportaciones 157, diferencias 494, carga-inicial 254, correcciones 344 (5 416 en total).
- 111 rutas bajo `/api/v1/inventario/`: 61 comandos y 50 lecturas.
- Patrón de comando: lectura sin bloqueo, `bloquearClaves` (orden global por artículo y almacén), fecha del laboratorio, validaciones definitivas, movimientos del libro mayor, bitácora; clave de operación para idempotencia; errores 409 y 422 con código (`API/modulos/inventarios/operaciones.js:21-23`).
- Dominios: `API/dominio/inventarios.js` (bloqueos, lectura), `reservas.js`, `caducidad.js`, `finanzas-cxp.js` (frontera, §Finanzas), `captura-fechas.js` (calendario del laboratorio, hoy sin uso en Inventarios).
- Web: 43 archivos en `WEB/components/inventarios/`.

## Comandos principales (ruta bajo `/api/v1/inventario/`)

| Ruta | Archivo:línea | Permiso |
|---|---|---|
| `POST transferencias` | `operaciones.js:184` | `inventario.ajustar` o `inventario.surtir` |
| `POST retenciones` / `retenciones/:id/liberacion` | `operaciones.js:233` / `258` | `inventario.ajustar` |
| `POST mermas` | `operaciones.js:277` | `inventario.ajustar` |
| `POST consumos` | `operaciones.js:339` | `inventario.surtir` o `produccion.operar` |
| `POST devoluciones` (producción a almacén) | `operaciones.js:394` | `inventario.surtir` |
| `POST trabajos/:id/inutilizacion` | `operaciones.js:457` | `calidad.gestionar` o supervisión |
| Conteos: abrir, líneas, enviar, decidir, cancelar, móvil | `conteos.js:132, 174, 201, 217, 245, 263` | `inventario.ajustar`; decidir con revisión esperada |
| Reorden (guardar) | `abastecimiento.js:193` | `inventario.comprar` |
| Proveedores | `abastecimiento.js:253, 268` | `inventario.comprar` |
| Solicitudes: crear, cotizar, elegir, decidir, cancelar | `abastecimiento.js:333, 343, 368, 400, 429` | `inventario.comprar`; decidir `inventario.aprobar_compras` |
| OC: crear, editar, precios, aprobar, enviar, cancelar, cerrar | `abastecimiento.js:504, 592, 672, 714, 748, 778, 801` | `comprar`, `costos`, `aprobar_compras` |
| `POST ordenes/:id/recepcion` | `abastecimiento.js:819` | `inventario.recibir` |
| Custodia: resolver, evaluar, devolución recibida | `custodia.js:191, 289, 393` | `surtir`, `calidad.*`, `recibir` |
| Recall: abrir, cerrar | `recall.js:34, 67` | `inventario.ajustar` o `calidad.gestionar` |
| Carga inicial: validar y cargar | `carga-inicial.js:180, 189` | `inventario.ajustar` |
| Correcciones | `correcciones.js:210, 270` | `inventario.ajustar` |
| Diferencias: aceptar, revisar | `diferencias.js` | `produccion.aceptar_diferencias`; revisar `calidad.revisar_diferencias` |
| Consumo por UP, lotes elegibles, surtido (lecturas) | `operaciones.js:593, 688, 711, 773` | `inventario.leer` |
| Reservas: cancelar, protección, revisión | `operaciones.js:818, 839, 868` | ver `spec.md` INV-FR-095 |
| Unidades abiertas: abrir, atribuir, remanente, cerrar | `operaciones.js:915, 948, 988, 1011` | cerrar con restante exige `inventario.ajustar` |
| Transferir y registrar pérdida (funciones de dominio) | `operaciones.js:1050, 1072` | `inventario.ajustar` |
| Maestros: almacenes, ubicaciones, artículos (10 comandos) | `maestros.js` | `inventario.configurar` |

## Lecturas principales

Existencias, kardex, lotes y detalle, saldos a fecha, valor y «por caducar» (`lecturas.js:321`); mermas (`operaciones.js:296`); transferencias y retenciones (`operaciones.js:208, 220`); lotes elegibles, surtido-consumo y órdenes de surtido (`operaciones.js:688, 711, 773`); reservas y unidades abiertas (`operaciones.js:788-1050`); conteos (`conteos.js:82, 108`); reorden y material por faltar (`abastecimiento.js:167`); solicitudes, OC y detalle (`abastecimiento.js:287, 462, 472`); diferencias (3 lecturas); recall (2); carga inicial (2); correcciones (2); exportaciones CSV (5). Todas con `inventario.leer`; los campos de costo solo con `inventario.costos`.

## Tablas

48 tablas `inventory_*`, `stock_*`, `skus`, `warehouses`; relación en `spec.md` §5. Máquinas de estado y restricciones en `MIG/026_inventarios.sql` (solicitud `:442`, OC `:478`, almacén `:58`). Las migraciones posteriores agregan reservas, demanda, custodia, evaluación, recall, carga inicial y correcciones. No hay archivo `privilegios/inventarios.js`.

## Permisos

Detallados en `spec.md` §6. Roles de fábrica en `API/roles-propuestos.js`: Almacén (`:23`) leer, surtir, recibir, ajustar, comprar, configurar y resolver; Coordinación (`:13`) leer y surtir; Técnico (`:15`) leer; Administración todo. Quien aprueba compras y quien ve costos son permisos aparte.

## Ajustes (`API/ajustes/inventarios.js`)

Ámbitos: costeo (`:14`), caducidad (`:21`), reorden (`:27-28`, `critico_pct_minimo`), conteos (`:37`, aprobador distinto y tolerancia), reutilización (`:39-53`), reservas (`:58`, `dias_sin_avance` entero 1 a 365) y compras (`:62`, tolerancia de recepción y política de aprobación). Los catálogos (motivos de merma, categorías «no caduca») son datos de Configuración.

## Frontera con Finanzas CxP

`API/dominio/finanzas-cxp.js` lee `inventory_purchase_receipt_lines_net` (recepción neta de correcciones, D15). Inventarios importa `avanzarProveedor` y `recalcularExcedentes`; cancelar una OC con factura vigente se rechaza (`abastecimiento.js:791`); una corrección de recepción avisa a `finanzas.cxp` (`correcciones.js:141-142`).

## Pruebas

21 archivos en `production-board-v2/apps/api/test-erp/` (no `test-erp/` en la raíz), 158 llamadas a `test()` (159 casos), ninguno con `skip`, `todo` ni `only`: avisos-compras 10, compras-aprobacion 10, compras-costos 11, compras-eleccion 5, compras-evidencias 2, configuracion-conteos-dos-lados 4, consistencia-inventario 6, conteos-politica 4, custodia-excedente-revision 11, custodia-excedente 3, custodia-produccion 11, exportaciones-inventario 4, inventarios-rendimiento 2, inventarios 31, produccion-conteos-elegibles 1 (2 casos), reservas-aprobacion 8, salud-reserva-atendida 2, carga-inicial 6, diferencias-consumo 16, correccion-capturas 5, correccion-oc-consumos 6. Cobertura ausente: ver `spec.md` INV-FR-147.

## Notas de lectura

- `EquiposMantenimiento.jsx` es de Equipos (`spec.md` INV-FR-138).
- Líneas de `operaciones.js` 470-1109, de lecturas, maestros, exportaciones, diferencias, conteos, abastecimiento, custodia, recall, carga inicial y correcciones: leídas; sus requisitos son INV-FR-091 a 134.
- Contraste con 11-27 (PR #253 ya en dev; PR #255 fuente aún no en dev): `spec.md` §9, filas 10 y 12 a 17.

## Verificación (no ejecutada en esta tarea)

Solo documentación. Para comprobar las citas: `grep -n` sobre cada ruta:línea. Las suites de este módulo corren únicamente con el arnés `production-board-v2/dev/erp/entorno-prueba.mjs` (`AGENTS.md`, §Verificación).
