---
status: migrated
fecha: 2026-11-27
fuente: commit 341697f (rama dev), ingeniería inversa de production-board-v2
modulo: 15-inventarios
---

# Plan migrado: Inventarios

Describe cómo está construido hoy; no propone cambios. `API` = `production-board-v2/apps/api/src`, `WEB` = `production-board-v2/apps/web/src`, `MIG` = `production-board-v2/apps/api/migrations`.

## Arquitectura

- `API/modulos/inventarios.js` ensambla 11 submódulos de `API/modulos/inventarios/`: lecturas, maestros, operaciones, conteos, abastecimiento (más `abastecimiento-sql.js`), recall, custodia, exportaciones, diferencias, carga-inicial y correcciones.
- 111 rutas bajo `/api/v1/inventario/`: 61 comandos y 50 lecturas.
- Patrón de comando: lectura sin bloqueo, `bloquearClaves` (orden global por artículo y almacén), fecha del laboratorio, validaciones definitivas, movimientos del libro mayor, bitácora; clave de operación para idempotencia; errores 409 y 422 con código (`API/modulos/inventarios/operaciones.js`).
- Dominios: `API/dominio/inventarios.js` (bloqueos, lectura), `reservas.js`, `caducidad.js`, `finanzas-cxp.js` (frontera, §Finanzas), `captura-fechas.js` (calendario del laboratorio, hoy sin uso en Inventarios).
- Web: 43 archivos en `WEB/components/inventarios/`.

## Comandos principales (ruta bajo `/api/v1/inventario/`)

| Ruta | Archivo:línea | Permiso |
|---|---|---|
| `POST transferencias` | `operaciones.js` | `inventario.ajustar` o `inventario.surtir` |
| `POST retenciones` / `retenciones/:id/liberacion` | `operaciones.js` / `258` | `inventario.ajustar` |
| `POST mermas` | `operaciones.js` | `inventario.ajustar` |
| `POST consumos` | `operaciones.js` | `inventario.surtir` o `produccion.operar` |
| `POST devoluciones` (producción a almacén) | `operaciones.js` | `inventario.surtir` |
| `POST trabajos/:id/inutilizacion` | `operaciones.js` | `calidad.gestionar` o supervisión |
| Conteos: abrir, líneas, enviar, decidir, cancelar, móvil | `conteos.js, 174, 201, 217, 245, 263` | `inventario.ajustar`; decidir con revisión esperada |
| Reorden (guardar) | `abastecimiento.js` | `inventario.comprar` |
| Proveedores | `abastecimiento.js, 268` | `inventario.comprar` |
| Solicitudes: crear, cotizar, elegir, decidir, cancelar | `abastecimiento.js, 343, 368, 400, 429` | `inventario.comprar`; decidir `inventario.aprobar_compras` |
| OC: crear, editar, precios, aprobar, enviar, cancelar, cerrar | `abastecimiento.js, 592, 672, 714, 748, 778, 801` | `comprar`, `costos`, `aprobar_compras` |
| `POST ordenes/:id/recepcion` | `abastecimiento.js` | `inventario.recibir` |
| Custodia: resolver, evaluar, devolución recibida | `custodia.js, 289, 393` | `surtir`, `calidad.*`, `recibir` |
| Recall: abrir, cerrar | `recall.js, 67` | `inventario.ajustar` o `calidad.gestionar` |
| Carga inicial: validar y cargar | `carga-inicial.js, 189` | `inventario.ajustar` |
| Correcciones | `correcciones.js, 270` | `inventario.ajustar` |
| Diferencias: aceptar, revisar | `diferencias.js` | `produccion.aceptar_diferencias`; revisar `calidad.revisar_diferencias` |
| Consumo por UP, lotes elegibles, surtido (lecturas) | `operaciones.js, 688, 711, 773` | `inventario.leer` |
| Reservas: cancelar, protección, revisión | `operaciones.js, 839, 868` | ver `spec.md` INV-FR-095 |
| Unidades abiertas: abrir, atribuir, remanente, cerrar | `operaciones.js, 948, 988, 1011` | cerrar con restante exige `inventario.ajustar` |
| Transferir y registrar pérdida (funciones de dominio) | `operaciones.js, 1072` | `inventario.ajustar` |
| Maestros: almacenes, ubicaciones, artículos (10 comandos) | `maestros.js` | `inventario.configurar` |

## Lecturas principales

Existencias, kardex, lotes y detalle, saldos a fecha, valor y «por caducar» (`lecturas.js`); mermas (`operaciones.js`); transferencias y retenciones (`operaciones.js, 220`); lotes elegibles, surtido-consumo y órdenes de surtido (`operaciones.js, 711, 773`); reservas y unidades abiertas (`operaciones.js`); conteos (`conteos.js, 108`); reorden y material por faltar (`abastecimiento.js`); solicitudes, OC y detalle (`abastecimiento.js, 462, 472`); diferencias (3 lecturas); recall (2); carga inicial (2); correcciones (2); exportaciones CSV (5). Todas con `inventario.leer`; los campos de costo solo con `inventario.costos`.

## Tablas

48 tablas `inventory_*`, `stock_*`, `skus`, `warehouses`; relación en `spec.md` §5. Máquinas de estado y restricciones en `MIG/026_inventarios.sql` (solicitud, OC, almacén). Las migraciones posteriores agregan reservas, demanda, custodia, evaluación, recall, carga inicial y correcciones. No hay archivo `privilegios/inventarios.js`.

## Permisos

Detallados en `spec.md` §6. Roles de fábrica en `API/roles-propuestos.js`: Almacén leer, surtir, recibir, ajustar, comprar, configurar y resolver; Coordinación leer y surtir; Técnico leer; Administración todo. Quien aprueba compras y quien ve costos son permisos aparte.

## Ajustes (`API/ajustes/inventarios.js`)

Ámbitos: costeo, caducidad, reorden (`critico_pct_minimo`), conteos (conteo ciego; toda diferencia la aprueba otra persona, sin interruptor ni tolerancia, desde el 2026-12-18), reutilización, reservas (`dias_sin_avance` entero 1 a 365) y compras (tolerancia de recepción y política de aprobación). Los catálogos (motivos de merma, categorías «no caduca») son datos de Configuración.

## Frontera con Finanzas CxP

`API/dominio/finanzas-cxp.js` lee `inventory_purchase_receipt_lines_net` (recepción neta de correcciones, D15). Inventarios importa `avanzarProveedor` y `recalcularExcedentes`; cancelar una OC con factura vigente se rechaza (`abastecimiento.js`); una corrección de recepción avisa a `finanzas.cxp` (`correcciones.js`).

## Pruebas

21 archivos en `production-board-v2/apps/api/test-erp/` (no `test-erp/` en la raíz), 158 llamadas a `test()` (159 casos), ninguno con `skip`, `todo` ni `only`: avisos-compras 10, compras-aprobacion 10, compras-costos 11, compras-eleccion 5, compras-evidencias 2, configuracion-conteos-dos-lados 4, consistencia-inventario 6, conteos-politica 4, custodia-excedente-revision 11, custodia-excedente 3, custodia-produccion 11, exportaciones-inventario 4, inventarios-rendimiento 2, inventarios 31, produccion-conteos-elegibles 1 (2 casos), reservas-aprobacion 8, salud-reserva-atendida 2, carga-inicial 6, diferencias-consumo 16, correccion-capturas 5, correccion-oc-consumos 6. Cobertura ausente: ver `spec.md` INV-FR-147.

## Notas de lectura

- `EquiposMantenimiento.jsx` es de Equipos (`spec.md` INV-FR-138).
- Leídos `operaciones.js`, lecturas, maestros, exportaciones, diferencias, conteos, abastecimiento, custodia, recall, carga inicial y correcciones; sus requisitos son INV-FR-091 a 134.
- Contraste con 11-27 (PR #253 y PR #255 ya en dev): `spec.md` §9, filas 10 y 12 a 17.

## Verificación (no ejecutada en esta tarea)

Solo documentación. Para comprobar las citas: `grep -n` sobre cada ruta:línea. Las suites de este módulo corren únicamente con el arnés `production-board-v2/dev/erp/entorno-prueba.mjs` (`AGENTS.md`, §Verificación).
