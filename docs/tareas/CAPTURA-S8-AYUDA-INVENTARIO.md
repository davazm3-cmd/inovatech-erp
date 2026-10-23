# S8 · inventario de identificadores de ayuda

Fecha: 2026-10-14. Alcance: `CapturaOrdenPage.jsx` y los 42 componentes JSX de `apps/web/src/components/captura/`. Fuente de requisito: [R-227](../specs/SPEC-CAPTURA-ORDEN.md); estado de aceptación: [CA-227](../specs/CONCILIACION-CAPTURA-ORDEN.md).

Reproducir desde `production-board-v2` con Node 22 después de `npm ci --ignore-scripts --no-audit --no-fund`:

```sh
node dev/erp/inventariar-ayuda-captura.mjs
node dev/erp/inventariar-ayuda-captura.mjs --detalle
```

El [inventariador](../../production-board-v2/dev/erp/inventariar-ayuda-captura.mjs) usa `@babel/parser` 7.29.7 para recorrer JSX; no lee órdenes, datos de prueba, credenciales ni red. La cuenta es **estática**: `sinAnclaLocal` significa que el nodo no tiene `data-help-id` propio ni un ancestro JSX con él **dentro del mismo archivo**. Un componente puede recibir un ancla de su padre al renderizarse; eso no confiere automáticamente un id individual a cada campo, mensaje o estado.

| Categoría | Nodos JSX | Sin ancla local | Con `id` propio | Con código de validación propio |
|---|---:|---:|---:|---:|
| Campos `input`/`textarea`/`select` | 176 | 38 | 1 | 0 |
| Errores `role="alert"` | 49 | 13 | 0 | 0 |
| Estados `role="status"` | 40 | 7 | 1 | 1 |

Hay **60 declaraciones** de ancla de ayuda: **45 ids estáticos distintos** y una declaración dinámica. Los demás casos reutilizan ids; la reutilización puede ser correcta para un tipo de campo, pero una instancia repetida necesita además su clave de instancia cuando se la cita. El verificador de S7 comprueba que cada ancla declarada tiene una referencia exacta en el catálogo, no que los 265 nodos anteriores posean identificador propio.

La concentración que debe resolver la tarea 2 es concreta: una sola ancla de sección cubre **35 campos** en `OdontogramaCaptura.jsx`, **11** en `CotizacionCaptura.jsx`, **11** en `RepeticionOrdenPanel.jsx`, **9** en `AjustesAdministrativosPanel.jsx` y **9** en `RevisionOrdenPanel.jsx`. Esos campos no adquieren por ello identificadores individuales. Un id de tipo de campo podrá repetirse en trabajos o líneas, pero la instancia renderizada tendrá que aportar la clave del trabajo/línea/diente pertinente.

## Candidatos sin ancla local por archivo

| Archivo bajo `apps/web/src/components/captura/` | Campos | Errores | Estados |
|---|---:|---:|---:|
| `AltaRapidaDentista.jsx` | 2 | 1 | 2 |
| `ArchivoSolicitudCambioPanel.jsx` | 1 | 1 | 0 |
| `CambioProductivoOrdenPanel.jsx` | 9 | 1 | 0 |
| `CapturaArchivosPanel.jsx` | 0 | 1 | 0 |
| `ColoresTrabajoCaptura.jsx` | 3 | 2 | 0 |
| `CompromisoRestauracion.jsx` | 4 | 0 | 0 |
| `ConversionPortalPanel.jsx` | 0 | 1 | 1 |
| `CotizacionOrdenPanel.jsx` | 0 | 0 | 1 |
| `EdicionPublicaOrdenPanel.jsx` | 2 | 1 | 0 |
| `ExocadOrdenPanel.jsx` | 1 | 1 | 1 |
| `HistoriaAprobacionClinica.jsx` | 0 | 0 | 1 |
| `LineasClinicasCambioProductivo.jsx` | 13 | 0 | 0 |
| `PresupuestoAcciones.jsx` | 2 | 1 | 0 |
| `PruebasOrdenPanel.jsx` | 0 | 1 | 0 |
| `SolicitudAltaPortal.jsx` | 0 | 1 | 1 |
| `VistaCostoPortal.jsx` | 1 | 1 | 0 |

El inventario no incluye componentes importados desde otros directorios, mensajes sin `role="alert"`/`role="status"`, ni estados de servidor no renderizados en estos archivos. Esas superficies deben cotejarse antes de declarar CA-227 completa. La tarea 2 añade ids por nodo y una puerta de compilación; la tarea 3 contrasta las afirmaciones de las guías con el servidor. Este documento registra brechas, no aceptación.

## Corte de la tarea 2

Tras añadir ids literales por nodo y vincular los 58 nodos sin ayuda local, el mismo comando informa **176/176 campos, 49/49 alertas y 40/40 estados con `data-capture-id`**, sin nodos de esas categorías desprovistos de ancla local. La puerta de build detecta ausencia y duplicado de ids mediante el mismo inventario; sus pruebas de mutación pasan. Las cifras de la tabla anterior son la línea base previa al cambio. Sigue pendiente identificar de forma compuesta las instancias repetidas y ampliar el alcance a pantallas y mensajes fuera de las tres categorías, además de revisar que cada guía asignada sea semánticamente correcta.

`brechasInstanciaAyudaCaptura()` señala **67 nodos** dentro de `.map()` sin clave `data-capture-instance` en el JSX local. Esta cuenta es diagnóstica: el contenedor de un componente puede llevar la clave en otro archivo, y `key` de React no llega al DOM. La puerta aún no exige esa clave; la tarea 2 continúa abierta.

## Cierre del inventario ampliado · 2026-10-15

El inventario final incluye también `NotasInternas.jsx`, componente compartido que Captura renderiza, y clasifica mensajes condicionales `data-capture-kind="mensaje"` y superficies `data-capture-id` de pantalla. Los resultados reproducibles son **44 fuentes, 186 campos, 56 errores, 46 estados, 155 mensajes y 53 pantallas**; cada nodo clasificado tiene identificador literal y referencia de ayuda local o heredada. Hay **142 declaraciones de ancla**, 46 ids estáticos distintos y una declaración dinámica. `erroresIdentificadoresAyudaCaptura()` y `brechasInstanciaAyudaCaptura()` devuelven cero brechas. Las instancias repetidas aportan `data-capture-instance` junto al id de tipo; la puerta de build rechaza su ausencia. El navegador comprobó unicidad compuesta con dos trabajos, errores visibles y un borrador guardado, además del portal.

La clasificación JSX es estática y se limita a esas 44 fuentes. La prueba de navegador cubre los recorridos sintéticos indicados en el corte S8; no afirma que cada rama condicional se haya renderizado. Las guías declaradas se comprueban por referencia exacta; los contratos editoriales y validadores de límites aportan la comprobación semántica focal documentada en la matriz.
