# Contrato: módulo Inventario · compras y carga inicial (precios y costos)

Quién ve y quién captura precios de compra y costos de lotes. Decisiones de David: AUD-03 (2026-10-06, Almacén no ve costos de
compra), AUD-21 (compras: quien aprueba ve lo que aprueba; «Pagos y costos» entra a Compras) y AUD-22 (carga inicial sin
costos para Almacén); y del 2026-10-07: AUD-33 (quien eligió la cotización no aprueba la solicitud), AUD-34 (la excepción de
quien aprueba se queda en Compras), AUD-35 («Pagos y costos» fija el costo de referencia), AUD-36 (referencia cero = sin
referencia) y AUD-40 (precios de compra para cuentas por pagar). Laboratorio y actor salen siempre de la sesión; cada comando va
por `runCommand` con su clave de idempotencia y su `expected_revision`.

## Compras (`src/modulos/inventarios/abastecimiento.js`)

| Acción | Ruta | Permiso (alcance laboratorio) |
|---|---|---|
| Leer solicitudes, órdenes de compra y las opciones de sus formularios | `GET …/compras/solicitudes`, `GET …/compras/ordenes`, `GET …/compras/catalogos` | `inventario.comprar`, `inventario.costos` o `inventario.aprobar_compras` |
| Leer el detalle de una OC | `GET …/compras/ordenes/:id` | los anteriores o `inventario.recibir` |
| Ver precios, importes y totales (y el orden por precio de las cotizaciones) | en esas lecturas, `prices_visible` | `inventario.costos` o `inventario.aprobar_compras` (AUD-21) |
| Pedir (solicitud), armar, editar, enviar, cancelar y cerrar la OC | `POST …/compras/solicitudes`, `…/ordenes`, `…/ordenes/:id`, `…/envio`, `…/cancelacion`, `…/cierre` | `inventario.comprar`; un precio en el cuerpo exige además `inventario.costos` (403) |
| Registrar una cotización (lleva su precio) | `POST …/solicitudes/:id/cotizaciones` | `inventario.costos` |
| Elegir la cotización | `POST …/solicitudes/:id/seleccion` | `inventario.costos` o `inventario.aprobar_compras` (AUD-21; Almacén, 403); queda quién la eligió (`selected_by`) |
| Aprobar, devolver o rechazar la solicitud; aprobar la OC | `POST …/solicitudes/:id/decision`, `POST …/ordenes/:id/aprobacion` | `inventario.aprobar_compras`; con «aprobador distinto», no aprueba la solicitud quien la pidió ni quien eligió la cotización (AUD-33, 409 `APROBADOR_DISTINTO`) |
| Capturar los precios del borrador | `POST …/ordenes/:id/precios` | `inventario.costos` (`can_capture_prices`) |
| Recibir contra OC | `POST …/ordenes/:id/recepcion` | `inventario.recibir` |
| Fijar el costo de referencia de un artículo (solo ese dato) | `POST /api/v1/inventario/articulos/:id/costo-referencia` (`fijarCostoReferencia`) | `inventario.costos` (AUD-35; sin `inventario.configurar`) |

**Excepción acotada (AUD-21).** Quien aprueba compras ve el precio y el total de lo que aprueba: los precios y totales de las
cotizaciones de cada solicitud (y cuál está seleccionada) y el precio de cada línea y el total de cada OC, en las listas y en el
detalle. No abre nada más: la valuación, el costo de lotes, recepciones y kardex, el costo de referencia de los artículos, la
carga inicial y la bitácora siguen solo con `inventario.costos`. AUD-34: la excepción se queda en Compras; en Inteligencia ›
Inventario los totales de las órdenes de compra siguen exigiendo `inventario.costos` (llegan `null` sin él).

**Quien eligió la cotización (AUD-33).** La solicitud guarda `selected_by` al elegir la cotización y lo borra al devolverla a
cotización (la guarda de la 067 lo repite). La lista de solicitudes trae `selected_by` (nombre), `selected_by_id` y
`approval_blocked`: `solicitante` o `eligio_cotizacion` cuando, con «aprobador distinto», quien consulta no aprobaría esa solicitud
en aprobación; `null` si sí, o si la política no lo exige. Devolver y rechazar no cambian. Con la política apagada, quien eligió
aprueba como antes.

**Costo de referencia (AUD-35, AUD-36).** `fijarCostoReferencia` recibe `{expected_revision, reference_cost}` (la revisión del
perfil del artículo, la misma de `guardarArticulo`; `reference_cost` hasta 10 enteros y 4 decimales, o `null` para quitarlo). Solo
cambia ese dato (un artículo sin perfil tiene la revisión 0 y el comando le crea el perfil solo con la referencia); el acuse no
lleva el monto y la bitácora (`costo_referencia_fijado`) lo guarda con claves de costo. Las opciones de
Compras (`GET …/compras/catalogos`) traen `reference_cost` y `profile_revision` de cada artículo solo con `inventario.costos`
(`costs_visible`). Una referencia en cero cuenta como ninguna en la carga inicial y en la valuación: el costo congelado de cada
movimiento y el costo de cada lote la toman como ausente, el lote sale «sin costo» (con aviso en su detalle, solo a quien ve
costos) y no suma a los totales, que lo cuentan aparte.

**Precios de compra en cuentas por pagar (AUD-40).** Fuera de Inventarios, Finanzas › Compras y CxP muestra los precios de compra
(costo unitario e importe de cada línea de la OC, costo de cada línea recibida, valor pedido y recibido, conciliación contra lo
recibido y, en el resumen, comprometido, recibido sin factura y por conciliar) solo con `finanzas.cxp` o `inventario.costos`; a
quien solo tiene `finanzas.leer` le llegan `null` (las lecturas de compras y facturas traen `precios_visibles: false`). Facturas,
pagos y saldos siguen con la lectura de Finanzas. La bitácora muestra los precios de compra de solicitudes y OC también con
`finanzas.cxp`. Es otra excepción acotada de DEC-5: los costos de lotes, la valuación y el kardex siguen solo con
`inventario.costos`.

**«Pagos y costos» sin `inventario.leer`.** Lee y opera Compras por las rutas de arriba. Las lecturas del módulo que exigen
`inventario.leer` (existencias, lotes, kardex, conteos, mermas, resumen, reorden, proveedores, cargas iniciales,
`/inventario/catalogos`) le responden 403. Las de valuación (`/inventario/valor`, `/inventario/valor.csv` y
`/inventario/costos/procedencia`) exigen solo `inventario.costos` desde antes de AUD-21 y sí le responden, con el valor y la
existencia por artículo; AUD-21 no las cambió y cerrarlas queda como decisión pendiente. En la web, el módulo Inventarios
aparece con la pestaña Compras como única pestaña (la valuación la ve en Finanzas). El aviso `inventario.compra_precios`
(audiencia `inventario.costos`) le indica Inventarios › Compras › Órdenes de compra.

## Carga inicial (`src/modulos/inventarios/carga-inicial.js`)

- Validación (`POST …/carga-inicial/validacion`, sin efectos) y carga (`POST …/carga-inicial`): `inventario.ajustar`.
- Columnas obligatorias: `articulo, almacen, lote, caducidad, cantidad`; opcionales: `costo_unitario, documento`.
- Sin `inventario.costos`, un archivo con alguna celda de `costo_unitario` no vacía recibe **403** `NO_AUTORIZADO` en la
  validación y en la carga, antes de reservar la operación (nada queda registrado).
- Costo de cada lote, línea por línea (`cost_origin`):
  - `capturado`: el `costo_unitario` de la línea (solo con `inventario.costos`): mayor que cero, con hasta 10 enteros y 4
    decimales, lo que cabe en la línea; uno mayor es un error de esa línea y la carga responde 422;
  - `referencia`: sin costo en la línea, el costo de referencia del artículo, leído al registrar y guardado en
    `inventory_initial_load_lines.unit_cost` (congelado: no cambia si después cambia la referencia);
  - `sin_costo`: sin referencia (o con referencia cero, porque la carga nunca guarda cero) el lote queda sin costo (NULL), como
    cualquier lote sin costo en la valuación (AUD-36: también con la referencia en cero), y la línea lleva un aviso. El aviso es el
    mismo en los dos casos: quien no tiene el permiso de costos no distingue una referencia en cero de ninguna.
- Vista previa: `costs_visible`; `unit_cost` de cada línea solo con `inventario.costos` (a los demás, `null` y su `cost_origin`);
  `summary` con `without_cost`, `cost_captured` y `cost_from_reference`.
- Bitácora (`carga_inicial`): `procedencia` (cuántas líneas `capturado`, `referencia` y `desconocido`) y `procedencia_lineas`
  (sus números de línea), sin montos; las claves no son de costo, así que también las lee quien no tiene el permiso.
