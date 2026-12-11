# Plan de carga de lo que manda el laboratorio

**Propuesta para que David la apruebe.** Nada de esto está construido ni cargado. Creado el 2026-11-27.

Regla de David (2026-11-27): «Toda la información que mande el laboratorio se carga al ERP. "Arrancar en blanco" solo
significa no migrar su historial de trabajos ni lo que el propio laboratorio diga que no es confiable (por ejemplo, los
saldos de ARR-01 y ARR-02). Lo que el laboratorio manda, lo manda porque confía en que es fidedigno, y se carga.»

Las respuestas están en `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md` («11-27E»), `…-20261123.md`
(Barras e Inventario) y `…-20261109.md` («11-09»). Los archivos que mandó el laboratorio (PDF, Excel, imágenes) no se
versionan. Las rutas de código son relativas a `production-board-v2/apps/api/src/`, y `estructura.js` es
`apps/web/src/components/configuracion/estructura.js`. Todo se revisó contra el código de `dev` (04e760d) el 2026-11-27.

La columna «¿Hoy?» admite tres valores:
- **Sí:** hay pantalla o importación que lo admite tal como llegó.
- **A mano:** hay pantalla, pero hay que teclearlo dato por dato.
- **No:** falta construir algo.

Los choques C-1 a C-8 están en 11-27E §3 y los decide David. Mientras no decida, la fila que depende de uno de ellos no se
carga.

## 1. Bloquea el arranque

| # | Dato (punto) | Dónde vive en el ERP | ¿Hoy? | Qué falta para cargarlo | Quién lo carga |
|---|---|---|---|---|---|
| 1 | Lista de precios (ARR-04, PDF; COB-03, 4 imágenes) | `price_lists` y `price_list_items` (migración 021); precio por `price_key` (`dominio/captura-precios.js`). Configuración › Precios. | A mano. La matriz guarda hasta 200 cambios por vez (`modulos/configuracion.js:780`). | **Importar.** El botón «Importar Excel» está apagado a propósito (`apps/web/src/components/configuracion/Precios.jsx:227`). La prueba `f1-admin-3.mjs:59` exige que siga apagado y E-12 lo deja «alcance por confirmar». Para encenderlo hacen falta tres cosas: un endpoint con validación sin efectos y carga todo o nada, como las importaciones de clientes, reutilizando `xlsx-seguro.js`; una plantilla con concepto y precio; y cambiar esa prueba. **Además:** el PDF y las imágenes no se importan solos; alguien los pasa a la plantilla. Faltan los precios con IVA de dos apartados (ARR-04b). Antes de cargar hay que decidir el IVA (C-8). | Administración (`configuracion.gestionar` y el permiso de precios) |
| 2 | Dentistas y clínicas (ARR-06) | `customers` (`independent_dentist` o `clinic`), `customer_profiles`. | Sí. Hay alta uno por uno y dos importaciones `.xlsx` con plantilla, validación y carga todo o nada: `/api/v1/dentistas/clientes/importacion` (`modulos/clientes-importacion.js:173`) y `/api/v1/dentistas/doctores/importacion` (`modulos/dentistas-importacion.js:206`). | Nada. Según ARR-06 se cargan poco a poco, por ruta, con la vía que el laboratorio prefiera (C-2). | Atención a clientes o Administración (`dentistas.gestionar`) |
| 3 | Usuarios y accesos por puesto (ACC-01) | Roles y permisos (`roles-propuestos.js`), Configuración › Usuarios, roles y permisos (`estructura.js:191`). | A mano. Existe el alta simple de usuarios. | Faltan la lista de quién tiene cada rol y armar los roles por puesto que describe ACC-01: coordinación interna, logística, recepción, administrativa jr y gerencia. Si el técnico entra o no al ERP depende de C-7. | Dirección |
| 4 | Tiempos por paso (TIE-01, 11-27E §4) | Tiempos por paso de ruta (`modulos/tiempos.js`), Configuración › Estaciones y rutas (`estructura.js:317`). | A mano. | Pasar cada tiempo al paso de la ruta que corresponde: cocción, glaseado, cristalizado, fresado, sinterizado, enmuflado, recepción, revestido. No hay importación. Es paso 8 de la lista de arranque. | Producción (`produccion.configurar`) |
| 5 | Capacidad por área (PRO-09, 11-27E §4) | Ajuste `produccion.capacidad`, por estación: `capacidad_dia`, `minutos_estandar`, `espera_base_horas`, `personal`, `turno` (`ajustes/base.js:62`). | A mano; cabe en parte. | Relacionar las 8 áreas de PRO-09 con las estaciones y decidir qué valor entra: el esquema tiene una sola `capacidad_dia` y un solo `minutos_estandar` por estación, y PRO-09 trae capacidades por material en Fresado (60 disilicato, 90 zirconio, 10 modelos), el escaneo como cifra mensual y minutos en rangos. O se amplía el esquema. Si al cargar hace falta confirmar que la tercera lista (sin título) es «personas por área», se abre la duda (David, 2026-11-27). | Producción (`produccion.configurar`) o Dirección |
| 6 | Lista de artículos (INV-03, **no ha llegado**) | Artículos de Inventarios (`modulos/inventarios/maestros.js:253`) y su costo de referencia (`:262`, `:295`). | A mano, de uno en uno. | **Importador de artículos** con la plantilla de INV-03 (una fila por artículo y variante). Hoy no existe. | Inventario (`inventario.configurar`; el costo, con `inventario.costos`) |
| 7 | Existencias con costo (ARR-05: se cuentan el día del arranque; **los costos no han llegado**) | Carga inicial de Inventarios: `/api/v1/inventario/carga-inicial` y `/validacion` (`modulos/inventarios/carga-inicial.js`). Columnas: `articulo`, `almacen`, `lote`, `caducidad`, `cantidad`, `costo_unitario`, `documento`; hasta 2000 filas. | Sí, en CSV, si los artículos ya existen. | Los artículos primero (fila 6). El costo a la última compra (ARR-05b). Si el laboratorio cuenta en Excel, se pasa a CSV o se agrega la lectura de `.xlsx`. | Inventario (`inventario.ajustar`) |
| 8 | Proveedores con tiempo de entrega y forma de pago (COM-01) | `inventory_suppliers` (migración 026), pantalla de abastecimiento (`modulos/inventarios/abastecimiento.js:253`). Los días de crédito caben en `finanzas.cxp.dias_por_proveedor` (`ajustes/finanzas.js:38`). | A mano: los 10 proveedores, uno por uno. El crédito a 30 días, en el ajuste de CxP. | **«Pago antes del envío» y «contra entrega» no tienen dónde guardarse**: hace falta un campo de condición de pago en el proveedor (migración). Mientras tanto se pueden cargar el proveedor y su crédito. | Inventario (proveedores) y Administración o Finanzas (crédito) |
| 9 | Compras en depósito sin proveedor fijo (COM-02) | La solicitud, la orden de compra y la cuenta por pagar exigen proveedor (`supplier_id NOT NULL`, migraciones 026 y 034). | No como lo describen. | **Decidido por David (2026-11-30, DV-1130-09):** se da de alta un proveedor genérico «Depósito» y en la nota de cada compra se escribe dónde se compró; no hay construcción. | Inventario |
| 10 | Tarifas de destajo (ARR-10) | Ajuste `destajo.tarifas`: tarifa por estación, línea y nodo, con `vigente_desde` (`ajustes/destajo.js:49`). Configuración › Nómina por destajo (`estructura.js:407`). | A mano, pero la forma no coincide. | La lista llegó por tipo de trabajo y lado (unilateral o bilateral), sin estación. Depende de C-4: o se mapea cada tarifa a estación, línea y nodo, o se cambia el modelo. Faltan la vigencia y la periodicidad (ARR-10b). Hace falta antes de la primera nómina, no el primer día. | Administración o Dirección (escritura de `destajo.tarifas`; apagar reglas protegidas pide `nomina.politica`) |

## 2. Después del arranque

| # | Dato (punto) | Dónde vive en el ERP | ¿Hoy? | Qué falta para cargarlo | Quién lo carga |
|---|---|---|---|---|---|
| 11 | Consumos por trabajo (SUP-03, 11-27E §4) | Recetas por concepto (`modulos/recetas.js`, pantalla del catálogo de recetas). | A mano, receta por receta. | Pasar los consumos a la receta de cada concepto: discos (28 a 32 unidades por disco), cubo de disilicato, gramos de acrílico, flexible, opacador y cerámica por capa, y monómero. No hay importación. El metal de impresión no tiene dato. | Producción (`produccion.recetas`) |
| 12 | Datos fiscales de clientes (ARR-08, Excel de ASPEL en `.xls`) | **No hay dónde.** Los clientes solo tienen `legal_name`; la migración 021 dice «No hay datos fiscales». | No. | **Propuesta**, solo para guardar los datos, sin reglas fiscales; la facturación sigue esperando al proveedor de CFDI (ARR-07):<br>- tabla `customer_fiscal_profiles (laboratory_id, customer_id, …)`. Las columnas se fijan al abrir el Excel de ASPEL: van las que traiga (probablemente RFC, razón social, régimen, código postal fiscal, uso de CFDI) y no se agrega lo que no traiga, con clave `(laboratory_id, customer_id)` y triggers `health_record_*`, en una migración nueva después de A1 y A3;<br>- un importador `.xlsx` como el de clientes, que liga el cliente por su código.<br>`xlsx-seguro.js` rechaza `.xls`: el archivo se guarda como `.xlsx` antes de importarlo. | Administración |
| 13 | Tipo de cliente odontólogo o laboratorio (COB-03) | `customers.kind` solo admite `independent_dentist` y `clinic` (migración 002). Existe `customer_profiles.is_technician` (migración 224). `customer_segments` y `segment_id` existen, pero no tienen pantalla. | En parte: el cliente técnico ya se puede marcar. | Depende de C-5: el tipo «laboratorio» y si «solo diseño» cambia algo más. | Atención a clientes (`dentistas.gestionar`) |
| 14 | Lista propia de un cliente (C6) | `customer_profiles.price_list_id`, en las condiciones comerciales del cliente (`modulos/dentistas.js:870`, `:906`). | Sí, asignarla. Los precios, como en la fila 1. | Depende de C-5: si manda COB-03, no hay lista aparte. | Atención a clientes |
| 15 | Clientes con crédito de 15 a 30 días (COB-02, 8 clientes) | `customer_profiles.credit_days` (0 a 365, migración 021). | Sí, a mano, cliente por cliente. | Esperar la duda COB-06 y C-6 para saber si alguno va al grupo «Pago semanal», que no está construido (C11). | Administración |
| 15b | Quién compra qué (COM-03): el director 1, las compras directas a proveedores; la asistente de dirección, las de depósito y las no dentales | Permisos de compra (`inventario.comprar`, `inventario.aprobar_compras`) en Usuarios, roles y permisos. | A mano: dar los permisos a cada uno. | Ningún permiso distingue compra directa de compra en depósito; si hace falta separarlas, se construye. | Dirección |
| 16 | Hoja de cobro de Diseño (DES-20, foto) | No es dato de carga: muestra columnas y cómo revisan. | No. | Decide David: es la referencia de columnas para la pantalla de pago de Diseño cuando se construya; no hay dato que cargar hoy. | — |
| 17 | Retrabajos del 3 al 5 % (COB-01) | No hay ajuste que lo use. `calidad.no_conformidades` no lleva porcentaje (`ajustes/base.js:83`). | No. | Decide David: queda como referencia sin destino para medir el piloto, o se agrega como meta en `calidad.no_conformidades`. | Calidad o Dirección |
| 18 | Datos del laboratorio para el aviso de privacidad (ARR-09, **no ha llegado**) | `razon_social` y `rfc` en `laboratorio.general` (`ajustes/base.js:14`–`:15`), Configuración › Laboratorio (`estructura.js:140`). Paso 14 de la lista de arranque. | A mano, razón social y RFC. | El domicilio y el contacto del aviso no tienen campo, y el aviso aún no tiene dónde publicarse. | Administración |
| 19 | Barras (11-23 §1 y 11-27 BAR-11: nombres, PF1 y PF2/PF3, provisional como opción con precio, datos de la orden) | Catálogo de conceptos (Configuración › Catálogo) y campos sobre implante por concepto. El tipo `barras` existe (migración 226). | En parte. La línea y los conceptos van en el PR #253, sin fusionar. | Lo que espera respuesta (BAR-13, BAR-15, BAR-16, BAR-17, SUP-23) no se carga. Los datos de BAR-11 van según la propuesta del PR #253. | Producción y Administración (precios) |
| 20 | Inventario (11-23 §1: INV-11 costo por compra, INV-12 avisos, INV-19 motivos de merma, INV-28 conteos) | Ajustes de Inventarios (`ajustes/inventarios.js`). | Por revisar campo por campo al cargar; INV-19 ya es paso 16 de la lista de arranque (PR #253). | INV-11 (David, 2026-12-10): `inventario.costeo` con `metodo: identificado_por_lote` y `moneda: MXN`. INV-52 (David, 2026-12-10): `inventario.reorden.critico_pct_minimo = 10`; el ajuste exige también `dias_historial_consumo`, que espera INV-51, así que se carga cuando el laboratorio la conteste. | Inventario |
| 21 | Calendario y horario de trabajo del laboratorio (David, 2026-12-01: lunes a viernes, de 8:00 a 18:30) | Ajuste `laboratorio.calendario` (`ajustes/captura.js`): `dias_laborables`, `horario_inicio` y `horario_fin`, más los feriados (`dias_no_laborables`). Configuración › Captura de órdenes › Calendario laboral. | Sí: `npm run instalar` lo carga con la revisión 1 desde `apps/api/src/ajustes-fabrica.js` (`AJUSTES_DE_FABRICA`, mismo mecanismo que CAP-04); no va en migraciones ni en las semillas de ejemplo. | Los feriados del laboratorio, que se capturan en Configuración. Sin calendario y horario, el aviso de Resguardo de Logística no se manda. | Dirección o Administración (`configuracion.gestionar`) |
| 22 | Plazos por línea (PRO-08, David 2026-11-10: Fija 5 días, Removible 7, Implantología 10) | Ajuste `produccion.plazos`, campo `dias_por_linea` (`ajustes/base.js`). Configuración › Producción › Plazos. | A mano. El ajuste pide también los umbrales de riesgo e incumplimiento, la jornada y los días hábiles, que siguen abiertos (PRO-08 incisos b a d): se capturan cuando el laboratorio los dé. | Los demás campos del ajuste. | Administración del laboratorio |
| 23 | Nombre comercial del laboratorio: «Mancilla InovvaTech» (sus redes y su sitio web; David, 2026-12-04) | Ajuste `laboratorio.general`, campo `nombre` (`ajustes/base.js`). Configuración › Laboratorio. El portal lo muestra arriba a la izquierda; sin él muestra el mismo nombre por omisión. | A mano. | Nada. | Administración del laboratorio |

## Resumen

- **Ya se puede cargar:** dentistas y clínicas, por importación o uno por uno. Lo demás de esta lista, a mano:
  - usuarios y roles;
  - tiempos por paso;
  - capacidad por estación;
  - existencias en CSV, una vez dados de alta los artículos;
  - proveedores y su crédito a 30 días;
  - recetas;
  - días de crédito por cliente;
  - razón social y RFC del laboratorio;
  - plazos por línea, cuando lleguen los demás campos del ajuste (#22).
- **Hay que construir:**
  1. la importación de la lista de precios;
  2. el importador de artículos (INV-03);
  3. la condición de pago del proveedor;
  4. el lugar y el importador de los datos fiscales de clientes;
  5. el tipo de cliente «laboratorio», si gana C-5.
- **Decide David:**
  - C-1 a C-8;
  - la forma de las tarifas (C-4).
- **Ya decidido por David (2026-11-30, DV-1130-09):** COM-02, proveedor genérico «Depósito», con el lugar de compra en la nota de cada compra; no hay construcción.
- **Espera al laboratorio:**
  - ARR-04b, ARR-05b, ARR-09, ARR-10b, ACC-04b, COB-02b e INV-03;
  - la duda COB-06.
