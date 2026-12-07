# SPEC · Pantallas de Dentistas (Inovatech)

**Fecha:** 2026-12-04 · **Versión:** 1.0, **maquetas aprobadas por David el 2026-12-04** («adelante») · **Base:** maquetas
del rediseño (vista Administrador, lienzo «Rediseño · Dentistas», 13 pantallas) y código de
`production-board-v2/apps/web/src/components/dentistas/`.

**Qué cubre.** Las pantallas del módulo Dentistas: qué vistas existen, qué muestra cada una, dónde vive cada cifra y qué
se retiró. **No cambia reglas de negocio**: ni la API (`apps/api/src/modulos/dentistas.js`, `apps/api/src/dominio/crm.js`),
ni las migraciones, ni los ajustes, ni los permisos. Lo que el servidor omite sin permiso (importes sin
`ordenes.economia`/`finanzas.leer`, pacientes sin `ordenes.leer`) se sigue omitiendo igual. Lo que esta SPEC no nombra
sigue como está en el código y en `specs/08-dentistas/spec.md`.

**Precedencia.** Las respuestas del laboratorio y las decisiones anotadas (`docs/DECISIONES-DISCREPANCIAS-SPEC.md`) mandan
sobre esta SPEC, y esta SPEC manda sobre el código (AGENTS.md). Lo que esta SPEC deduce va marcado **[I]**, con su
fundamento. Solo lo que David decidió lleva fecha.

## 1. Decisiones de David

| Clave | Fecha | Decisión |
|---|---|---|
| D-D1 | 2026-12-03 | Opción B, «sin duplicados». La barra muestra Clínicas, Doctores e Historial; «Más» lleva Notas internas y Archivos. A la derecha, «Resumen» y «Actualizar». |
| D-D2 | 2026-12-03 | Se retiran del módulo «Estadísticas» (vive en Inteligencia › Ventas y clientes › Clientes) y «Estado de cuenta» (vive en Finanzas › Estados de cuenta). Las fichas conservan el saldo de la cuenta con «Ver estado de cuenta en Finanzas». David lo eligió sabiendo que quien abre Dentistas sin Inteligencia ni Finanzas deja de ver esas cifras fuera de la ficha. |
| D-D3 | 2026-12-03 | La pestaña «Resumen» y el panel lateral se retiran: sus cifras van a la ventana «Resumen», como en Finanzas y Logística. «Preferencias» pasa a subvista de Doctores («Directorio \| Preferencias»). |
| D-D4 | 2026-12-03 | Fichas de clínica y de doctor en una sola columna, más cortas: arriba datos generales y acciones; el resto en secciones plegables con un resumen de una línea. |
| D-D5 | 2026-12-03 | La vista previa del portal de la clínica se rediseña completa: tres vistas (Inicio, Órdenes, Estado de cuenta) y el botón «Qué ve la clínica», que sustituye la pestaña «Permisos». |
| D-D7 | 2026-12-04 | DD-1: Estadísticas vuelve a Dentistas, en «Más» (Notas internas, Estadísticas y Archivos), con textos llanos y sin «Cómo se calcula». Estado de cuenta sigue fuera (Finanzas). |
| D-D6 | 2026-12-04 | Maquetas aprobadas («adelante»). Rigen las reglas de texto de los módulos anteriores (D-F7, D-I7, D-B5, D-B6): sin siglas ni nombres de permisos, «Quitar filtros» y «Mostrando N de M». |
| D-D8 | 2026-12-05 | «NINGUNA nota con fórmulas» (David, 2026-12-05, regla B5 del ERP): es ley para todo el ERP, sin excepciones. Ninguna pantalla explica con notas cómo se calcula un importe, una cifra, una fecha o un estado: ni abierta, ni plegable, ni en un `title`, ni como «¿Cómo se calcula?» o «¿Cómo funciona?». Como máximo, una línea de uso en lenguaje llano. Prevalece sobre cualquier otra parte de esta SPEC. |

**No cambian:** los permisos (`dentistas.leer` para ver, `dentistas.gestionar` para altas y ediciones, `dentistas.notas`
para notas y alertas, importes con `ordenes.economia` o `finanzas.leer`), la vista previa del portal como herramienta
interna sin acceso externo, la configuración del portal (`PortalConfigDialog`), el alta de clínica, la importación desde
Excel (vive en Configuración), los enlaces «Ver en Órdenes» y «Ver en Producción» (AUD-65) y lo por decidir aparte del
vencido (AUD-73, AUD-89).

## 2. Estructura del módulo

**RD-01.** La barra muestra **Clínicas**, **Doctores** e **Historial**. «Más» (`dentistas-mas`) lleva **Estadísticas**,
**Notas internas** y **Archivos** (D-D7). Si la vista abierta está en «Más», se muestra también en la barra, marcada. La vista inicial es Clínicas.

**RD-02.** Claves internas: `clinicas`, `doctores`, `historial`, `estadisticas`, `notas`, `archivos`. Subvistas: `doctores` › `directorio`
| `preferencias`. Las claves anteriores siguen funcionando (direcciones guardadas, avisos): `resumen` → `clinicas`;
`preferencias` → `doctores` › `preferencias`; `cuenta` → `clinicas` **[I]**: llevarla a Finanzas sacaría del módulo a
quien no puede abrirlo; dentro de Clínicas cada ficha dice dónde ver el estado de cuenta.

**RD-03 · Un solo renglón.** (sin «← Órdenes»: AUD-66 anulada por David el 2026-12-05; el logo lleva al inicio) Dentistas no tiene título, subtítulo, insignia «Gestión de clínicas y doctores / Solo
lectura / con importes» ni panel lateral. En el renglón de la barra: en el centro las vistas; a la derecha **Resumen** y **Actualizar**.

**RD-04 · Permisos.** Sin cambios. Los botones de alta, edición y notas solo aparecen con su permiso; el servidor vuelve a
autorizar cada comando.

## 3. Vistas

**RD-10 · Resumen (ventana).** Sustituye la pestaña «Resumen» y el panel lateral. Lee `/dentistas/resumen` al abrirse y
muestra, cada cifra con su enlace a la vista: clínicas (activas, prospectos, suspendidas), doctores (en clínicas activas,
independientes, en riesgo), órdenes activas, alertas abiertas y, solo con permiso económico, «Facturado en el año» y
«Saldo por cobrar» (con lo por decidir aparte, AUD-73). «Ver estados de cuenta en Finanzas» solo si la sesión puede abrir
Finanzas › Estados de cuenta (AUD-65). Lista «En riesgo o con alertas abiertas» con enlace a cada ficha. Se retiran el aviso
«Gobierno del módulo», «Clínica como cuenta matriz», «Doctores por especialidad», «Clínicas por estado» (el directorio ya
filtra por estado) y «Top doctores» (el ranking de clientes vive en Inteligencia › Clientes; ver DD-1) **[I]**: duplican otras vistas o son texto de
explicación (D-D6).

**RD-11 · Clínicas.** El directorio actual con «Mostrando N de M clínicas» y «Quitar filtros».

**RD-12 · Doctores.** «Directorio | Preferencias». El directorio actual y las preferencias actuales, con «Mostrando N de M»
y «Quitar filtros».

**RD-13 · Historial.** El historial actual con «Mostrando N de M» y «Quitar filtros»; «Ver en Órdenes» con AUD-65.

**RD-14 · Estadísticas, Notas internas y Archivos.** Las vistas actuales; Estadísticas sin el recuadro «Cómo se calcula»
(sin fórmulas en pantalla) y con «Quitar filtros». En Archivos no se muestra la huella «SHA-256» **[I]** (D-D6:
texto técnico; el servidor la sigue guardando y verificando).

**RD-20 · Ficha de clínica.** Cajón de una columna. Arriba: código, nombre, estado, canales, aviso de suspensión o saldo
vencido, datos generales y el pie de acciones actual. Secciones plegables, cerradas al abrir, cada una con su resumen de
una línea: **Contacto y horarios**, **Contactos** («N contactos»), **Doctores asociados** («N doctores · N casos
activos»), **Cuenta matriz** (solo clínicas), **Saldo** (solo con permiso económico: «$X por cobrar»; dentro el detalle
actual y «Ver estado de cuenta en Finanzas» si la sesión puede abrirlo), **Notas internas** y **Archivos**. «Saldo por
cobrar» sustituye «Saldo por cobrar (CxC)».

**RD-21 · Ficha de doctor.** Igual: arriba datos generales y acciones; plegables para el resto de sus secciones actuales.

**RD-30 · Vista previa del portal.** Pantalla completa con tres vistas:
- **Inicio:** une «Dashboard» y «Alertas»: cifras (órdenes activas, requieren corrección, entregados, saldo con el
  laboratorio), órdenes por estado, alertas operativas, correcciones solicitadas y, si la clínica lo tiene habilitado,
  tipos de trabajo y el resumen de su cuenta.
- **Órdenes:** une «Por doctor», «Por paciente», «Tipos de trabajo» e «Historial» en una lista: «En el laboratorio |
  Historial», con filtros por doctor, tipo de trabajo, estado y búsqueda (folio, paciente o doctor), «Quitar filtros» y
  «Mostrando N de M». Con un doctor elegido y la cuenta visible, su saldo (y su saldo en revisión, AUD-89).
- **Estado de cuenta:** la vista actual.
- **«Qué ve la clínica»:** ventana con lo que la clínica ve y no ve, el responsable financiero y quién crea y aprueba;
  con `dentistas.gestionar`, «Cambiar» abre la configuración actual (`PortalConfigDialog`).
- Lo no habilitado por la clínica sigue mostrando «La clínica no tiene habilitada esta vista»; lo bloqueado por permiso
  interno, «Tu sesión no puede ver importes».

## 4. Reglas de texto

**RD-40.** Sin «CxC» («Saldo por cobrar»), «SHA-256», «servidor», «datos del servidor», nombres de permisos
(`ordenes.economia`, `finanzas.leer`, `dentistas.gestionar`…) ni «ACC-03». Sin «Limpiar» en filtros: «Quitar filtros».
Las listas dicen «Mostrando N de M».

## 5. Duplicados retirados (D-D2, D-D3)

**RD-50.**

| Qué | Estaba en | Queda en |
|---|---|---|
| Cifras del módulo | Pestaña Resumen y panel lateral | Ventana Resumen |
| Estadísticas | Pestaña de la barra | Dentistas › Más › Estadísticas (D-D7); el ranking de clientes sigue también en Inteligencia › Clientes |
| Estado de cuenta por cliente (movimientos, antigüedad) | Dentistas › Estado de cuenta | Finanzas › Estados de cuenta (la ficha conserva el saldo) |
| Clínicas por estado | Resumen | Clínicas (filtro por estado) |
| Preferencias como pestaña | Barra | Doctores › Preferencias |
| Permisos del portal como pestaña | Vista previa del portal | Botón «Qué ve la clínica» |

## 6. Afecta a otros módulos

- `pages/DashboardPage.jsx`: Dentistas pasa a `sinPanel` y `tituloOculto`.
- `components/layout/ContextualSidebar.jsx` y `layout/summaries/DentistasSummary.jsx`: se retira el panel.
- `lib/navegacion.js`: claves nuevas y alias de RD-02.

## 7. Criterios de aceptación

- **CA-D01.** La barra muestra Clínicas, Doctores e Historial y «Más» con Estadísticas, Notas internas y Archivos; la inicial es Clínicas.
- **CA-D02.** Cada clave anterior de RD-02 abre su vista nueva.
- **CA-D03.** No hay panel lateral, título ni insignia de permisos en Dentistas.
- **CA-D04.** Sin permiso económico, ni el Resumen ni las fichas ni el portal muestran importes.
- **CA-D05.** Sin `dentistas.gestionar` no hay botones de alta ni edición; sin `dentistas.notas`, no hay «Agregar nota».
- **CA-D06.** Las fichas abren con las secciones plegadas y cada una muestra su resumen.
- **CA-D07.** La vista previa del portal tiene Inicio, Órdenes y Estado de cuenta, y «Qué ve la clínica».
- **CA-D08.** Ninguna pantalla muestra los textos de RD-40.

## 8. Discrepancias

**DD-1 · Resuelta (David, 2026-12-04): «Volver a Dentistas, en "Más"».** D-D2 suponía que Estadísticas duplicaba
Inteligencia › Clientes; la revisión R1 encontró que Clientes solo trae el ranking de clientes y que las cifras por periodo y
por cliente se quedaban sin pantalla. Estadísticas regresa a «Más» (D-D7) con textos llanos; Estado de cuenta sigue fuera.

`specs/08-dentistas/spec.md` (pestañas, Resumen, Estadísticas, Estado de cuenta y pestañas del portal) se actualiza con
esta SPEC (fila en `docs/DECISIONES-DISCREPANCIAS-SPEC.md`).
