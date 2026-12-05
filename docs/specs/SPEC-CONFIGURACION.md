# SPEC · Pantallas de Configuración (Inovatech)

**Fecha:** 2026-12-04 · **Versión:** 1.0 · **Base:** instrucciones de David del 2026-12-04 (capturas del panel lateral y del
encabezado, vista Administrador) y código de `production-board-v2/apps/web/src/components/configuracion/` y
`components/layout/summaries/ConfiguracionSummary.jsx`.

**Qué cubre.** Solo pantallas: el panel lateral de Configuración, el encabezado del módulo, el menú de categorías y los
textos de las secciones. **No cambia reglas de negocio**: ni la API, ni los ajustes versionados, ni sus validaciones, ni
los permisos, ni el motivo obligatorio al guardar. Lo que esta SPEC no nombra sigue como está.

**Precedencia.** Las decisiones anotadas (`docs/DECISIONES-DISCREPANCIAS-SPEC.md`) mandan sobre esta SPEC y esta SPEC
sobre el código (AGENTS.md). Lo deducido va marcado **[I]** con su fundamento.

## 1. Decisiones de David

| Clave | Fecha | Decisión |
|---|---|---|
| D-C1 | 2026-12-04 | Configuración conserva el panel lateral. Se eliminan las cifras «Categorías visibles», «Usuarios activos» y «Roles». |
| D-C2 | 2026-12-04 | En el panel, «Navegación rápida», sus grupos (Cuenta y laboratorio, Acceso y relaciones, Catálogos y precios, Operación, Gobierno) y «Estado de la configuración» son plegables. |
| D-C3 | 2026-12-04 | En el menú de Configuración, todo lo que está debajo del buscador va en orden alfabético. |
| D-C4 | 2026-12-04 | Se quita el encabezado «Configuración · Cambios guardados en el servidor, versionados y auditados · Puedes modificar la configuración». |
| D-C5 | 2026-12-04 | Lo mismo que en los otros módulos: sin duplicados, sin fórmulas ni explicaciones internas, sin lo que está de más. Rigen las reglas de texto D-F7, D-I7, D-B5, D-B6 y D-D6. |
| D-C6 | 2026-12-04 | Auditoría de Configuración: «Causas de regreso de estación» se conecta; la ventana de regresar unidad ofrece las causas del catálogo (más «Otro» con la causa escrita) en lugar de la lista fija. |
| D-C7 | 2026-12-04 | Auditoría: el catálogo técnico «Materiales» sale de Configuración; nadie lo usaba (el material se elige del catálogo comercial). |
| D-C8 | 2026-12-04 | Auditoría: las pruebas que cambian un ajuste y comprueban su efecto, donde faltan, van en una rama aparte después del rediseño. |
| D-C9 | 2026-12-05 | «NINGUNA nota con fórmulas» (David, 2026-12-05, regla B5 del ERP): es ley para todo el ERP, sin excepciones. Ninguna pantalla explica con notas cómo se calcula un importe, una cifra, una fecha o un estado: ni abierta, ni plegable, ni en un `title`, ni como «¿Cómo se calcula?» o «¿Cómo funciona?». Como máximo, una línea de uso en lenguaje llano. Prevalece sobre cualquier otra parte de esta SPEC. |

## 2. Panel lateral (`ConfiguracionSummary`)

**RC-01.** Sin el rótulo «Centro de control» ni cifras (D-C1). **[I]** También sale «Secciones que puedes editar»: es
cifra del mismo bloque. Las sedes siguen apagadas, no eliminadas (fila «Sedes en todo el ERP», 2026-12-03): con
`SEDES_ACTIVAS` en `true` aparecen como una línea «N sedes activas» dentro de «Estado de la configuración».

**RC-02.** Plegables, cada uno con su botón y `aria-expanded` (D-C2): «Navegación rápida» (abierto), cada grupo dentro de
ella (abierto), «Estado de la configuración», «Secciones cambiadas recientemente» y «Últimos cambios» (cerrados) **[I]**:
el mismo trato para los bloques de información, cerrados para acortar el panel. Dentro de cada grupo, las categorías en
orden alfabético **[I]** (D-C3).

**RC-03.** Se retiran **[I]** por duplicados: «Tu acceso» (lo dice el aviso de solo lectura al pie de la página),
«Entorno» y «Datos del servidor · …» (el nombre del producto ya está al pie del menú global).

## 3. Página (`ConfiguracionPage`)

**RC-10.** Sin encabezado del módulo (D-C4). El menú de categorías empieza sin título ni «← Órdenes» (sin «← Órdenes»: AUD-66 anulada por David el 2026-12-05; el logo lleva al inicio), en lugar del título «Configuración · Parámetros, reglas y catálogos del sistema» **[I]** (es el mismo título
repetido).

**RC-11.** Las categorías del menú, en orden alfabético (D-C3), también al buscar. La categoría inicial sigue siendo «Mi
cuenta».

**RC-12.** Se retiran **[I]** (D-C5): la descripción bajo el nombre de la categoría (cada sección trae la suya) y la nota
final «Cada cambio se valida y autoriza en el servidor…». Los avisos del pie quedan cortos: «Solo lectura: puedes
consultar la configuración, pero no modificarla.» y «Las secciones que no puedes modificar llevan candado.»

**RC-13.** Se retiran **[I]** las secciones que no hacen nada («Alertas de cartera», «Facturación», «Acciones
peligrosas»): solo listaban opciones no disponibles. Su pendiente sigue en los documentos de cada módulo.

## 4. Textos de las secciones

**RC-20.** Cada ajuste muestra su nombre, su texto de ayuda y, si aplica, la insignia «Sin efecto todavía» (con su
explicación como título). Se retiran la línea verde «Lo aplica…» (validación interna) y el párrafo que repetía la
insignia.

**RC-21.** En pantalla no aparecen: claves de decisión o auditoría (AUD-…, DP…, C2…), «servidor» ni «base», nombres de
permisos (`configuracion.gestionar`…), «SHA-256», fórmulas ni «cómo se calcula». «Limpiar» en filtros es «Quitar
filtros». El texto de ayuda dice qué hace el ajuste, en una frase cuando se puede.

## 4b. Ajustes que no hacen lo que dicen (auditoría del 2026-12-04)

**RC-30.** Un ajuste que se guarda pero no tiene efecto lleva la insignia «Sin efecto todavía» (razón social y RFC
**[I]**: su ayuda ya lo decía sin la insignia). Un ajuste que hace menos de lo que su nombre sugiere lo dice en su ayuda
**[I]**: «Riesgo de entrega» no envía aviso, solo marca el Resumen de Logística (LOG-FR-081); la complejidad base de las
asignaciones de Nómina solo se muestra como referencia y no cambia el pago.

**RC-31.** «Causas de regreso de estación» alimenta la ventana de regresar unidad (D-C6); sin causas definidas, la
ventana lo avisa y deja «Otro». «Materiales» no aparece en Catálogos técnicos (D-C7); el catálogo del servidor no se
borra.

## 5. Criterios de aceptación

- **CA-C01.** El panel no muestra «Centro de control», cifras, «Tu acceso» ni «Entorno».
- **CA-C02.** «Navegación rápida», sus grupos, «Estado de la configuración» y los bloques de cambios se pliegan y despliegan.
- **CA-C03.** El menú de categorías y las categorías de cada grupo del panel están en orden alfabético.
- **CA-C04.** La página no tiene encabezado ni «← Órdenes»; el logo lleva al inicio (AUD-66 anulada, 2026-12-05).
- **CA-C05.** Ninguna pantalla de Configuración muestra los textos de RC-21 ni la línea «Lo aplica…».
- **CA-C06.** Guardar sigue pidiendo motivo; permisos y validaciones sin cambio.
- **CA-C07.** La ventana de regresar unidad ofrece exactamente las causas activas del catálogo más «Otro».
- **CA-C08.** Catálogos técnicos no muestra «Materiales»; razón social y RFC llevan «Sin efecto todavía».
