# SPEC · Pantallas de Inventarios (Inovatech)

**Fecha:** 2026-12-03 · **Versión:** 1.0, **maquetas aprobadas por David el 2026-12-03** · **Base:** maquetas del
rediseño de Inventarios (vista Administrador, lienzo «Rediseño · Inventarios») y código de
`production-board-v2/apps/web/src/components/inventarios/`.

**Qué cubre.** Las pantallas del módulo Inventarios: qué vistas existen, qué muestra cada una, dónde vive cada acción y
qué se retiró. **No cambia reglas de negocio**: ni la API (`apps/api/src/modulos/inventarios/`), ni las migraciones, ni
los permisos, ni los ajustes, ni la SPEC funcional `specs/15-inventarios/spec.md`. Lo que esta SPEC no nombra sigue como
está en el código.

**Precedencia.** Las respuestas del laboratorio (`docs/DECISIONES-RESPUESTAS-LABORATORIO-*.md`) y las decisiones anotadas
(`docs/DECISIONES-DISCREPANCIAS-SPEC.md`) mandan sobre esta SPEC, y esta SPEC manda sobre el código (AGENTS.md). Lo que
esta SPEC deduce va marcado **[I]**, con su fundamento. Solo lo que David decidió lleva fecha.

## 1. Decisiones de David

| Clave | Fecha | Decisión |
|---|---|---|
| D-I1 | 2026-12-03 | La barra muestra cinco vistas: Existencias, Recepción, Consumo, Compras y Conteos. En «Más» van Movimientos, Reservas, Material entregado, Diferencias de consumo, Merma, Unidades y rendimiento, Retiro de lote, Valor y reportes, Refacciones de equipos y Carga inicial. A la derecha, «Resumen» y «Actualizar». |
| D-I2 | 2026-12-03 | Se quita la pestaña «Resumen» y el panel lateral de Inventarios: su contenido pasa al botón «Resumen», que abre una ventana (como en Órdenes, Producción, Equipos y Logística). |
| D-I3 | 2026-12-03 | Existencias y Catálogo son una sola vista, «Existencias», con el selector «Por artículo \| Por ubicación». El clic en un artículo abre su ficha (página con «← Existencias») con tres apartados: Datos, Existencias (por ubicación y lote) y Movimientos. «Nuevo artículo» y la edición solo aparecen a quien tiene el permiso; los permisos no cambian. |
| D-I4 | 2026-12-03 | Se unen: Consumo = «Surtido y consumo» + «Consumo por Unidad de Producción»; Compras = Compras + Reorden + Proveedores (ya contenía Solicitudes, Órdenes de compra y Costos de referencia); Conteos = «Conteos cíclicos» + «Almacén móvil»; Valor y reportes = «Valor inventario» + «Reportes». |
| D-I5 | 2026-12-03 | «Equipos y mantenimiento» pasa a «Refacciones de equipos»: refacciones, «Solicitar repuesto» y enlace a la ficha del equipo en Equipos (SPEC-EQUIPOS D-E9). |
| D-I6 | 2026-12-03 | Nombres llanos: «trabajo» (no «UP» ni «Unidad de Producción»), «Movimientos» (no «Kardex»), «Retiro de lote» (no «Recall»), «Clave» (no «SKU»). |
| D-I7 | 2026-12-03 | Ninguna pantalla muestra fórmulas, definiciones ni reglas internas («append-only», «FEFO», «Disponible + reservado + cuarentena», «el stock no se edita directamente», nombres de ajustes como `inventario.costeo`), ni la insignia de perfil («Operación de almacén», «Solo lectura»…). Se conservan los recuadros de datos que solo da el laboratorio y «Restricción vigente» de los lotes (D-P10, decisión del 2026-11-28). Misma regla que D-P7, D-E7 y D-L7. |
| D-I8 | 2026-12-03 | Filtros con nombre visible («Estado: Todos»), «Quitar filtros» cuando hay alguno puesto y «Mostrando N de M» en las listas. |
| D-I9 | 2026-12-05 | Auditoría de UX (A2), David: en «Por artículo» la columna principal es **Disponible**; lo reservado, en cuarentena, caducado, dañado o bloqueado y el total se ven al pasar el cursor. Los artículos bajo su mínimo llevan la marca «Bajo mínimo» y el filtro del mismo nombre, con la regla de reorden existente (estado crítico o por reordenar de «Por reordenar»); naranja, y rojo si no queda nada disponible. Se acepta el cambio de API; no cambian las reglas. |
| D-I10 | 2026-12-05 | «NINGUNA nota con fórmulas» (David, 2026-12-05, regla B5 del ERP): es ley para todo el ERP, sin excepciones. Ninguna pantalla explica con notas cómo se calcula un importe, una cifra, una fecha o un estado: ni abierta, ni plegable, ni en un `title`, ni como «¿Cómo se calcula?» o «¿Cómo funciona?». Como máximo, una línea de uso en lenguaje llano. Prevalece sobre cualquier otra parte de esta SPEC. |

**No cambian:** el conteo ciego (INV-FR-120), la caducidad tal como está en el código (INV-12 (a): sin aviso; la columna
«Caducidad» y «No caduca» siguen), AUD-03 (Almacén no ve costos), AUD-21 y AUD-76 (sin `inventario.leer` solo Compras),
AUD-35 (Costos de referencia en Compras), la segregación de aprobaciones y la ruta aparte `/inventario/cuarentena`.

## 2. Estructura del módulo

**RI-01.** La barra muestra **Existencias**, **Recepción**, **Consumo**, **Compras** y **Conteos**, cada una con su
conteo. Las demás van en **«Más»** (D-I1). Si la vista abierta está en «Más», se muestra también en la barra, marcada.
«Cuarentena de eventos» (`/inventario/cuarentena`, solo con `permisos.resolver`) va al final de «Más» como enlace **[I]**:
es una función existente que D-I1 no retira y ya no hay renglón de título donde estaba.

**RI-02.** Claves internas: `existencias`, `recepcion`, `consumo`, `compras`, `conteos`, `movimientos`, `reservas`,
`material`, `diferencias`, `merma`, `unidades`, `recall`, `reportes`, `equipos`, `carga-inicial`. Las claves anteriores
siguen funcionando (Inteligencia, Finanzas, Órdenes, Producción, notificaciones y direcciones guardadas) y abren la vista
y la subvista nuevas: `resumen` → `existencias`; `catalogo` → `existencias` › Por artículo; `surtido` → `consumo` › Por
surtir; `consumo-pu` → `consumo` › Consumo por trabajo (conserva el contexto de la orden); `reorden` → `compras` › Por
reordenar; `proveedores` → `compras` › Proveedores; `movil` → `conteos` › Contar desde el celular; `valor` → `reportes` ›
Valor del inventario. Una dirección guardada con clave anterior (`?pestana=reorden`) abre la vista nueva en su subvista inicial; los botones de otros módulos sí abren la subvista.

**RI-03 · Un solo renglón.** (sin «← Órdenes»: AUD-66 anulada por David el 2026-12-05; el logo lleva al inicio) Inventarios no tiene renglón de título ni subtítulo. En el renglón de la barra: en el centro las vistas; a la derecha «Resumen» y «Actualizar». Sin
insignia de perfil (D-I7): lo que la sesión no puede hacer no se ofrece o se muestra apagado, como hoy.

**RI-04 · Conteos de la barra** (de `GET /inventario/resumen`, sin cambios en la API): Recepción: órdenes de compra por
recibir (`alertas.ordenes_por_recibir`); Compras: solicitudes en proceso; Conteos: conteos por aprobar; Reservas, Merma,
Retiro de lote, Unidades y Material entregado conservan los suyos. Consumo no lleva conteo **[I]**: el resumen no trae
uno propio de lo que falta surtir y esta SPEC no cambia la API (la maqueta mostraba uno de ejemplo).

**RI-05 · Permisos.** No cambian (`pestanaVisible`, `lib/orderConfig.js`). Toda vista exige `inventario.leer`, salvo
Compras (AUD-21, AUD-76). Dentro de Compras, «Por reordenar» y «Proveedores» exigen además `inventario.leer` **[I]**:
hoy son pestañas con esa base. Por eso quien consulta el inventario sin permiso de compras también abre Compras, pero solo
ve «Por reordenar» y «Proveedores» (sin solicitudes, órdenes de compra ni costos), como hoy ve esas dos pestañas. Valor del inventario exige `inventario.costos` (AUD-03); quien no lo tiene ve en «Valor y
reportes» solo Reportes. Refacciones de equipos exige `equipos.leer`. Recepción y Carga inicial conservan sus reglas.
Quien solo ve Compras arranca en Compras; los demás, en Existencias.

## 3. Resumen

**RI-10.** El botón «Resumen» abre una ventana con las cifras del panel lateral y de la pestaña Resumen que se retiran,
de `GET /inventario/resumen` (y `GET /equipos/resumen` con `equipos.leer`): Valor apto y Pérdida potencial (solo con
costos y método configurado), Por reordenar y Reorden crítico, Disponibles, Reservados, En cuarentena, Reservas
faltantes, Merma del periodo, Compras en proceso, Órdenes de compra por recibir, Conteos por aprobar, Retiros de lote
abiertos, Unidades abiertas y Equipos no operativos. Cada cifra lleva a su vista (o subvista) y solo aparece si la
sesión puede abrirla (AUD-65). Sin método de costeo, un recuadro dice que el valor en pesos espera ese dato, sin nombrar
el ajuste. Quien solo ve Compras no tiene botón «Resumen» (AUD-21). Se recarga con «Actualizar».

## 4. Vistas de la barra

**RI-20 · Existencias** (D-I3). Selector «Por artículo | Por ubicación».
- **Por artículo** (lo que era Catálogo, ahora en tabla): Clave y artículo, Categoría, Disponible (D-I9: desglose por
  estado y total al pasar el cursor), Mín. / Máx. (o «Sin punto de reorden») con la marca «Bajo mínimo», Ubicaciones con existencia, Costo de referencia con su lápiz (solo con costos, AUD-35) y estado
  Inactivo cuando aplica. Filtros Categoría y Estado (Activos, Inactivos, Todos), buscador, «Quitar filtros», «Mostrando
  N de M», y la pastilla de filtro «Bajo mínimo» con su conteo (D-I9). «Nuevo artículo» solo con permiso de configurar.
  Con el catálogo vacío se conserva el recuadro de datos del laboratorio (INV-FR-137). `GET /inventario/articulos` trae
  por artículo `available`, `by_state` (misma definición que la ficha) y `reorder_status` (el peor de sus almacenes).
- **Por ubicación** (lo que era Existencias): artículo, almacén, ubicación, lote, estado, cantidad, reservado, valor (con
  costos), caducidad. Filtros Almacén y Estado, buscador, CSV. El clic en la fila abre el detalle del lote (panel); el
  clic en el artículo abre su ficha.
- Botón «Mover o ajustar» (antes «Registrar movimiento»; abre el registro en Movimientos, mismas condiciones).
- **Ficha del artículo**: página dentro de Existencias con «← Existencias». Encabezado con nombre, clave, estado y
  «Editar datos» / activar-desactivar (con permiso). Tres apartados: **Datos** (ficha técnica, costo de referencia,
  proveedor habitual, punto de reorden, compras abiertas, aviso de rendimiento distinto); **Existencias** (existencia y
  valor, por estado, por almacén, ubicación y lote, lotes asociados); **Movimientos** (movimientos recientes y órdenes
  donde se usó). Abre en Existencias. Desde otras vistas (Reservas, Compras, Valor, detalle de lote) «ver artículo» abre
  esta ficha en Existencias; si la sesión no puede abrir Existencias, no se ofrece.

**RI-21 · Recepción.** `RecepcionPanel` como está, con las reglas de texto de §6.

**RI-22 · Consumo** (D-I4). Selector «Por surtir | Consumo por trabajo»: «Por surtir» es «Surtido y consumo»; «Consumo
por trabajo» es «Consumo por Unidad de Producción» (con el contexto de la orden cuando llega desde Órdenes o
Producción).

**RI-23 · Compras** (D-I4). Selector: Solicitudes y cotizaciones · Órdenes de compra · Por reordenar · Proveedores ·
Costos de referencia (este último solo con costos, AUD-35). «Por reordenar» es Reorden y «Proveedores» es Proveedores,
sin cambios de función; sus recuadros de datos del laboratorio se conservan.

**RI-24 · Conteos** (D-I4). Selector «Conteos | Contar desde el celular»: el primero es «Conteos cíclicos», el segundo
«Almacén móvil».

## 5. Vistas de «Más»

**RI-30.** Movimientos (antes también «Kardex»), Reservas, Material entregado, Diferencias de consumo, Merma, Unidades y
rendimiento, Retiro de lote (`RecallLote`), Carga inicial: la misma función de hoy, con las reglas de §6.

**RI-31 · Valor y reportes** (D-I4). Selector «Valor del inventario | Reportes»; el primero solo con costos (RI-05) y
es el que abre si se puede. «Valor del inventario» incluye también el valor por categoría y almacén y los movimientos
valorados del periodo (con su filtro desde/hasta), traídos de la antigua valuación de Finanzas (SPEC-FINANZAS D-F5).

**RI-32 · Refacciones de equipos** (D-I5). Lista de equipos con sus refacciones registradas y «Solicitar repuesto»
(permiso `inventario.comprar`, mismo comando de hoy), y por equipo un enlace «Ver en Equipos» a su ficha
(Equipos › Equipos, si la sesión puede abrirla). Se quitan de esta vista las alertas, fallas e incidencias, el
mantenimiento y la liberación de bloqueos: viven en Equipos.

## 6. Reglas de texto y de estado

**RI-40 · Sin fórmulas (D-I7).** Ningún texto visible explica cómo se calcula algo ni nombra reglas internas o ajustes.
Los comentarios del código sí pueden explicarlas. Los títulos de botones apagados dicen qué falta en palabras llanas, no
el permiso técnico.

**RI-41 · Filtros (D-I8).** Nombre visible, «Quitar filtros» solo con filtros puestos (antes «Limpiar») y «Mostrando N de
M» en las listas.

**RI-42 · Nombres llanos (D-I6).** «trabajo» en lugar de «UP» / «Unidad de Producción», «Movimientos» en lugar de
«Kardex», «Retiro de lote» en lugar de «Recall», «Clave» en lugar de «SKU» en todo texto visible del módulo. Los códigos
y folios (RC, RET, CI, OC…) se conservan. Los nombres de campos del API y las claves internas no cambian.

## 7. Afecta a otros módulos

| Módulo | Qué cambia |
|---|---|
| Navegación | `lib/navegacion.js` lista las vistas de RI-02 y traduce las claves anteriores (`CLAVES_ANTERIORES.inventarios`). `lib/orderConfig.js` conserva las reglas de las claves anteriores que usan los enlaces (`valor`, `consumo-pu`…);  las vistas nuevas se resuelven traduciendo cada clave anterior (`vistaInventarios`), sin reglas nuevas. |
| Layout | Se retira el panel lateral de Inventarios (`layout/summaries/InventariosSummary.jsx`); `DashboardPage` deja Inventarios sin panel ni título, como Logística. |
| Inteligencia, Finanzas, Órdenes, Producción | Sus botones siguen usando las claves de hoy (`reservas`, `reorden`, `valor`, `compras`, `consumo-pu`); RI-02 las traduce. |
| Equipos | `SolicitarRepuestoDialog` y `datos` se siguen usando desde Refacciones de equipos; D-E9 queda hecho. |

**SPECs y documentos.** `specs/15-inventarios/spec.md` no cambia sus reglas; INV-FR-135 (23 pestañas) se lee con la
estructura de esta SPEC, y el pendiente de D-E9 (§ Equipos) queda construido. SPEC-EQUIPOS D-E9 pasa de pendiente a hecho.

## 8. Pruebas y criterios de aceptación

Se ajustan, sin perder aserciones de comportamiento, las pruebas que nombran pestañas anteriores: cada acción se prueba
en su nuevo lugar. Se conservan los `data-testid` existentes: las vistas usan `inv-tab-<clave>` y cada subvista que antes
era pestaña conserva el suyo (`inv-tab-catalogo`, `inv-tab-surtido`, `inv-tab-consumo-pu`, `inv-tab-reorden`,
`inv-tab-proveedores`, `inv-tab-movil`, `inv-tab-valor`). El que desaparezca se anota en el PR.

- CA-I01: la barra muestra Existencias, Recepción, Consumo, Compras y Conteos, y «Más» con las diez vistas de D-I1 según
  permisos.
- CA-I02: sin panel lateral ni renglón de título ni «← Órdenes»; «Resumen» y «Actualizar» en el renglón de la barra.
- CA-I03: el Resumen muestra las cifras de RI-10 y cada una abre su vista.
- CA-I04: Existencias tiene «Por artículo | Por ubicación»; el artículo abre su ficha con Datos, Existencias y
  Movimientos, y «← Existencias» regresa.
- CA-I05: las claves anteriores (RI-02) abren la vista y subvista nuevas.
- CA-I06: quien solo ve Compras sigue viendo solo Compras, sin Por reordenar ni Proveedores (AUD-21, AUD-76).
- CA-I07: Refacciones de equipos muestra refacciones, «Solicitar repuesto» y «Ver en Equipos».
- CA-I08: ningún texto visible contiene las frases prohibidas de D-I7 ni «UP», «Kardex», «Recall» o «SKU».

## 9. Discrepancias SPEC–código y con la maqueta

- **Consumo sin conteo en la barra** (RI-04).
- **Botones de ejemplo de la maqueta que no existen** («Recibir sin orden de compra», «Crear órdenes de compra con lo
  seleccionado», «Pedir que se vuelva a contar», el punto de reorden propio en la ficha): no se agregan.

**Fuera de alcance.** Reglas de negocio, API, migraciones, permisos y ajustes de Inventarios; la vista de Inteligencia.
