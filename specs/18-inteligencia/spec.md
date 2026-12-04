---
status: migrated
fecha: 2026-11-27
fuente: commit b52b470 (rama dev, incluye los PR #256 y #257), ingeniería inversa de production-board-v2; contraste con las respuestas del laboratorio del 2026-11-27 aún no fusionadas
modulo: 18-inteligencia (Inteligencia: indicadores, «Hoy», informes por área, rentabilidad, salud del dato, metas, estrategias y pronóstico semanal)
---

# Especificación migrada: Inteligencia

Completada 2026-11-27: lectura completa y contraste con 11-27.

Todas las rutas son relativas a `production-board-v2/`, salvo `docs/` (raíz del repositorio) y las citas `origin/<rama>:<ruta>:<línea>`, que son fuentes aún no en dev. Las rutas de la API cuelgan de `apps/api/src/` y las de la web de `apps/web/src/components/inteligencia/`. Describe lo que el código hace hoy; no agrega reglas.

## 1. Resumen

Inteligencia es una capa derivada y de solo lectura: calcula indicadores con lo que registran los demás módulos y nunca escribe en ellos. Lo único propio son tres entidades: estrategias (`bi_strategies` con su bitácora `bi_strategy_events`), instantáneas del pronóstico semanal (`bi_forecast_snapshots`) y tres ámbitos de ajustes versionados (`inteligencia.tablero`, `inteligencia.alertas`, `inteligencia.metas`).

Cifras:

- 60 indicadores en 12 grupos (`apps/api/src/dominio/inteligencia-kpis.js`): hoy 6, producción 6, calidad 4, productividad 4, rentabilidad 4, clientes 4, finanzas 4, inventario 10, logística 7, equipos 5, salud 4, operacional 2. De ellos, 11 admiten meta, 13 son económicos (10 de «ventas» y 3 de «costos») y 2 son estimados (`inventario.rotacion` y `operacional.pronostico_semana`); la lista de módulos pendientes está vacía (`apps/api/src/dominio/inteligencia-kpis.js:30`).
- 23 rutas en `apps/api/src/modulos/inteligencia.js` (649 líneas): 17 de lectura y 6 comandos (metas, crear, editar, avance, estado y pronóstico).
- 5 periodos (`hoy`, `semana`, `mes`, `30d`, `90d`; `apps/api/src/dominio/inteligencia-kpis.js:186-192`).
- 7 vistas web con subvistas en `apps/web/src/components/inteligencia/` (Hoy, Producción, Calidad, Ventas y clientes, Metas y estrategias, Áreas y Confianza; estructura en `docs/specs/SPEC-INTELIGENCIA.md`); el tablero principal ya no lleva el resumen de Inteligencia.
- 3 tablas propias (`apps/api/migrations/033_inteligencia.sql`, 100 líneas).
- Pruebas: 7 archivos de API en `apps/api/test-erp/` (31 casos más un auxiliar) y 2 de navegador (`tests/inteligencia-browser.mjs` y `tests/configuracion-browser/f3-inteligencia.mjs`; `tests/estimaciones-browser.mjs` también se asigna a la suite en `dev/erp/suites-por-cambio.mjs:42`).

Alcance: lo que la web llama Inteligencia. La clasificación A/B/C del dentista, el «riesgo por cliente» y las exportaciones **no existen en este módulo** (ver §10).

Qué no es de Inteligencia aunque se muestre ahí: el motor de flujo compartido (`shared/flujo/motor.js`, `shared/flujo/operacion.js`), la capacidad, los cuellos de botella y el SLA son de Producción (spec 14). La vista «Producción › Flujo» solo consume tendencias de restricción y de flujo de ese motor (§4.9; estructura en `docs/specs/SPEC-INTELIGENCIA.md`).

## 2. Actores

- Quien tiene `inteligencia.leer`: todas las rutas de lectura (`apps/api/src/modulos/inteligencia.js:222-451`).
- Quien tiene `inteligencia.gestionar`: metas, estrategias y pronóstico (`apps/api/src/modulos/inteligencia.js:471`, `:530-640`). **Dirección sí gestiona**: la prueba de navegador la hace crear estrategias (`tests/inteligencia-browser.mjs:77`, `:126-139`); Coordinación recibe 403 (`tests/inteligencia-browser.mjs:255-261`).
- Visibilidad económica «ventas»: `ordenes.economia` o `finanzas.leer`; «costos»: `inventario.costos`. Sin el permiso el servidor omite el valor (`apps/api/src/dominio/inteligencia.js:25-34`).
- Productividad por persona: solo con `destajo.leer` o `nomina.leer` (`apps/api/src/modulos/inteligencia.js:298`).
- Planificador: ejecuta la tarea `inteligencia.pronostico` bajo la cuenta del sistema, sin permisos concedidos (`apps/api/src/modulos/inteligencia.js:634-639`).

## 3. Escenarios de usuario

1. **Dirección abre «Hoy».** Ve los seis indicadores del día contra «ayer a la misma hora», la agenda (cuatro conteos) y las alertas ordenadas por severidad.
2. **Coordinación abre «Hoy» sin permiso económico.** Ve órdenes y producción; la cobranza del día sale `restringido` y la cartera vencida se omite de las alertas sin aviso (`apps/api/src/dominio/inteligencia.js:333`).
3. **Alguien abre el detalle de un indicador.** Pide `hechos` y recibe hasta 200 filas; si el indicador es económico y no lo ve, recibe 403.
4. **Dirección registra una estrategia** con responsable, indicador, línea base y meta; después ajusta el avance o cambia su estado.
5. **El planificador** (si está encendido) registra el pronóstico de la semana siguiente antes de que empiece.
6. **Quien revisa la salud del dato** ve cobertura por fuente, conflictos y brechas con hasta 5 ejemplos por regla; `actualizar=1` fuerza lectura exacta.

## 4. Requisitos funcionales

### 4.1 Lectura y degradación

- **INT-FR-001** Cada informe lee los demás módulos con `ctx.leer(url)`, que es `app.inject` con la cookie de quien consulta; hasta `INTENTOS_BI=4` intentos y mapa de rutas previstas con tope `MAX_PREVISTAS=200` (`apps/api/src/modulos/inteligencia.js:153-218`, `read()` en `:189`). Cada módulo origen conserva sus permisos. Hay 11 rutas de otros módulos: 5 de equipos y 6 de inventario (`apps/api/src/dominio/inteligencia-modulos.js:211-215`, `:222-235`); el destajo se lee con `hechosDestajo`.
- **INT-FR-002** Cada indicador sale con uno de cuatro estados: `ok`, `restringido`, `configuracion_pendiente` o `sin_datos` (más `pendiente_modulo`, hoy sin uso). Orden de evaluación en `finalizar`: pendiente de módulo, restringido, estado que traiga la fuente, sin datos y por último ok (`apps/api/src/dominio/inteligencia.js:149-195`). Cuando la lectura de otro módulo falla (`error`), la sección sale con estado `no_disponible` (`apps/api/src/modulos/inteligencia.js:44-46`); en el detalle de una alerta y en `hechos` esa falla es 503 `FUENTE_NO_DISPONIBLE` (`apps/api/src/dominio/inteligencia.js:464`; `apps/api/src/dominio/inteligencia-hechos.js:277`). `no_disponible` aparece también en la lista `no_disponibles` de las alertas y como estado de sección en la web (`apps/web/src/components/inteligencia/shared.jsx:258-266`).
- **INT-FR-003** Periodos `hoy`, `semana`, `mes`, `30d`, `90d`, cada uno comparado con el mismo tramo transcurrido desplazado una duración (`apps/api/src/dominio/inteligencia.js:75-88`; `apps/api/src/dominio/inteligencia-kpis.js:186-192`). Periodo desconocido: 400 `DATOS_INVALIDOS`; `semana` sin inicio de semana `lunes` o `domingo` en `laboratorio.operacion`: 409 `CONFIGURACION_PENDIENTE` (`apps/api/src/dominio/inteligencia.js:77-78`). Periodo por defecto: `tablero.periodo_default`, o `30d` si no hay valor (`apps/api/src/dominio/inteligencia.js:92`). El comparador es un `delta`, un `delta_pct` (nulo si el previo es 0) y una dirección (`apps/api/src/dominio/inteligencia.js:177-192`).
- **INT-FR-004** `meta` de un indicador: solo si el catálogo lo permite, hay valor guardado y quien consulta puede verlo; `cumple` es `v <= meta` si el indicador es «bueno a la baja», y `v >= meta` en los demás. La meta de `logistica.entregas_a_tiempo` sale de `produccion.restricciones.meta_otd` y prevalece sobre `inteligencia.metas` (`apps/api/src/dominio/inteligencia.js:138-145`; `apps/api/src/modulos/inteligencia.js:467-468`).

### 4.2 Hoy, agenda y alertas

- **INT-FR-005** `resumen` y `hoy`: seis indicadores del día con ventana propia (de las 00:00 locales a ahora) y comparador «vs. ayer a la misma hora» (`apps/api/src/dominio/inteligencia.js:199-231`; `apps/api/src/modulos/inteligencia.js:222`, `:233`). `hoy.cobranza_dia` solo con economía (previo = promedio diario de los 7 días previos). `agendaHoy` da cuatro conteos (por revisar, compromisos de hoy, por inspeccionar, listas para entrega) y `cargos_vencen` solo con economía (`apps/api/src/dominio/inteligencia.js:234-255`).
- **INT-FR-006** Alertas por tipo (`alertas/:tipo`): 11 reglas, 5 de la fase 1 y 6 de la fase 2 (`apps/api/src/dominio/inteligencia.js:458-459`). Reglas de la fase 1: cartera vencida, clientes inactivos, clientes nuevos, órdenes vencidas, materiales faltantes; de la fase 2: equipos con falla, mantenimiento vencido, SKU bajo reorden, material por faltar, órdenes por vencer, revisión vieja.
  - `cartera_vencida` exige economía y `monto_minimo`; sin economía se **omite sin aviso** en la lista y el detalle exige permiso económico (`apps/api/src/dominio/inteligencia.js:333`, `:335-340`; `apps/api/src/modulos/inteligencia.js:250`).
  - `ordenes_vencidas` cuenta en días hábiles si hay calendario laboral; sin calendario, en días naturales (`apps/api/src/dominio/inteligencia.js:365-374`, `:453-457`).
  - `ordenes_revision_vieja` sin `ordenes.alertas.dias_por_aceptar` sale en `no_disponibles` con `configuracion_pendiente` (`apps/api/src/dominio/inteligencia.js:384-385`).
  - Las reglas de equipos e inventario degradan a `no_disponibles` con el estado que devuelva el módulo origen (`apps/api/src/dominio/inteligencia.js:403-406`, `:423-436`, `:439-447`).
  - Tope de filas por detalle: `TOPE_FILAS=200`, con `truncado` si hay más (`apps/api/src/dominio/inteligencia.js:39` (definición) y `:483-484` (uso en el detalle de cartera)).
- **INT-FR-007** Detalle de alerta (`detalleAlerta`): 409 `CONFIGURACION_PENDIENTE` solo para `cartera_vencida` y `clientes_inactivos` sin configuración; las de equipos y SKU usan `exigirLectura` (403 `NO_AUTORIZADO`, 409 o 503); `ordenes_por_vencer` exige regla configurada, no necesariamente activa; tipo desconocido, 400 (`apps/api/src/dominio/inteligencia.js:461-466`, `:470`, `:538-547`, `:583`).
- **INT-FR-008** Ajustes de alertas (`inteligencia.alertas`): 11 reglas, 5 obligatorias y 6 opcionales; los rangos de cartera son consecutivos, ascendentes y de 1 a 8 (`apps/api/src/ajustes/inteligencia.js:17-24`, `:43-68`). Sin valor de fábrica: severidades, umbrales y rangos (ver §10).

### 4.3 Informes por área

- **INT-FR-009** Informes `produccion`, `calidad`, `productividad`, `clientes`, `logistica`, `inventario`, `operacional` (`apps/api/src/modulos/inteligencia.js:256-443`). Detalles:
  - Productividad valida sus filtros (estación, línea, empleado, especialidad; 400) y `por_persona` queda `restringido` sin `destajo.leer` o `nomina.leer` (`apps/api/src/modulos/inteligencia.js:271`, `:298`).
  - Clientes: `top_criterio` es `ingreso_cargado` u `ordenes` (`apps/api/src/modulos/inteligencia.js:341`).
  - Logística: `bultos_en_ruta` se corta a 50 (`apps/api/src/modulos/inteligencia.js:364`).
  - Finanzas: los precios de las cuentas por pagar se anulan sin `finanzas.cxp` o `inventario.costos` (`apps/api/src/modulos/inteligencia.js:352-355`).
  - `rentabilidad` y `finanzas` exigen permiso económico (`apps/api/src/modulos/inteligencia.js:327`, `:344`).
- **INT-FR-010** Rentabilidad: margen = ingreso − material − mano de obra; el cálculo es compartido con Finanzas y Dentistas (`apps/api/src/dominio/rentabilidad.js:208-313`). Las canceladas **antes de producción no cuentan como ingreso**; las canceladas **en producción sí** (R-194, D28).
- **INT-FR-011** Fórmulas definidas por el código (`apps/api/src/dominio/inteligencia.js:740-1484`): DSO = (saldo − `fuera_dso`) / ingreso neto × días; rotación = consumo neto / valor apto × 365 / días (indicador estimado); cobertura global = promedio simple de las fuentes; retención y concentración top 5 (el neto negativo no cuenta); antigüedad de cartera por rangos. La entrega a tiempo usa `A_TIEMPO_SQL`.

### 4.4 Salud del dato y detalle

- **INT-FR-012** `salud`: sirve la última foto de una caché en memoria con ventana configurable (`config.frescura`: 60 s, 900 s y 30 s según el tablero; el de reportes se ajusta con `ERP_FRESCURA_REPORTES_S`; `apps/api/src/config.js:97-112`); `actualizar=1` fuerza lectura exacta y precarga `/api/v1/equipos` (`apps/api/src/modulos/inteligencia.js:402-424`). Orden de cálculo de `saludDato`: salidas, coberturas, conflictos, brechas, inventario, fuentes, kpis (`apps/api/src/dominio/inteligencia.js:1358-1403`).
- **INT-FR-013** Salud: 11 fuentes de cobertura; 8 conflictos fijos (6 de severidad alta y 2 media) más los dinámicos `inventario_<código>` e `inventario_conciliacion`; 13 brechas fijas sin severidad más las de Inventarios (`SOBRANTE_ENTREGADO`, `EVENTOS_PENDIENTES`); hasta 5 ejemplos por regla. Los conflictos de cuentas por cobrar solo con economía. Pedir solo `salud.conflictos` o `salud.brechas` dispara igualmente la conciliación completa (`apps/api/src/dominio/inteligencia.js:1358-1403`).
- **INT-FR-014** `hechos`: detalle de los registros detrás de un indicador del catálogo. Hay 60 manejadores (uno por indicador); id inexistente, 400; indicador económico no visible, 403; tope de 200 filas (`apps/api/src/dominio/inteligencia-hechos.js`; `apps/api/src/modulos/inteligencia.js:443`).

### 4.5 Metas

- **INT-FR-015** Las metas viven en `inteligencia.metas`, solo para indicadores con `meta: true`. Se escriben con `configuracion.*` (`apps/api/src/ajustes/inteligencia.js:72`) o por `POST /metas` con `inteligencia.gestionar` (`apps/api/src/modulos/inteligencia.js:471-505`): autoriza por visibilidad del indicador (403 `NO_AUTORIZADO`), fusiona con lo guardado (lo que quien guarda no ve se conserva), un valor nulo borra, revalida (422), convierte un 23505 en 409 `REVISION_CAMBIO` y audita `metas_guardadas`.

### 4.6 Estrategias

- **INT-FR-016** Una estrategia se crea con código `EST-NNN` (trigger de código), responsable usuario activo (422 `RESPONSABLE_INVALIDO`), meta distinta de la línea base (422 `META_IGUAL_A_BASE`) y avance manual o derivado de un indicador (`apps/api/migrations/033_inteligencia.sql:12-42`; `apps/api/src/modulos/inteligencia.js:103-110`).
- **INT-FR-017** Estados: `en_curso` pasa a `pausada`, `completada` o `cancelada`; `pausada` vuelve a `en_curso` o pasa a `completada` o `cancelada`; `completada` y `cancelada` son finales (`apps/api/src/modulos/inteligencia.js:101`; `apps/api/migrations/033_inteligencia.sql:45-57`). Cancelar exige nota (`apps/api/src/modulos/inteligencia.js:594`). Errores: 409 `ESTRATEGIA_CERRADA`, 409 `REVISION_CAMBIO`, 404 `NO_ENCONTRADO` y `TRANSICION_INVALIDA` (`apps/api/src/modulos/inteligencia.js:115-122` los tres primeros; `TRANSICION_INVALIDA` sale de `transition(TRANSICIONES, ...)` en `:597`; `apps/api/test-erp/inteligencia.test.js:380`).
- **INT-FR-018** El avance de una estrategia derivada no se captura (409 `AVANCE_DERIVADO`); el derivado es `least(100, greatest(0, round((valor − base) / (meta − base) × 100, 1)))` y es nulo si meta = base (`apps/api/src/modulos/inteligencia.js:83` la fórmula, `:580` el rechazo; la restricción de base de datos `bi_strategy_kpi_range` exige indicador, base y meta distintos en modo derivado: `apps/api/migrations/033_inteligencia.sql:29`). Editar una estrategia con indicador económico que quien edita no ve da 403 (`apps/api/src/modulos/inteligencia.js:560`).
- **INT-FR-019** Nunca se borran. Cada alta, edición, avance y cambio de estado deja un evento inmutable (`creada`, `editada`, `avance`, `estado`; `apps/api/migrations/033_inteligencia.sql:60-71`), consultable en `estrategias/:id/historial`; el historial da 404 si la estrategia no existe y anula línea base y meta si el indicador está oculto (`apps/api/src/modulos/inteligencia.js:518-526`). La lista se ordena por estado, fecha límite y código (`apps/api/src/modulos/inteligencia.js:511-512`).

### 4.7 Pronóstico semanal

- **INT-FR-020** Método `media_semanal_entregas`: promedio de unidades de producción entregadas por semana en las N semanas completas previas; `semanas_base_pronostico` de 1 a 26 (`apps/api/src/dominio/inteligencia.js:1407-1424`). No hay tendencia ni estacionalidad. Es **un** pronóstico distinto de la capacidad (`shared/flujo/motor.js:627-731`) y de la simulación de 14 días (`apps/web/src/lib/simulacion.js`).
- **INT-FR-021** Instantánea inmutable: `week_end = week_start + 6`, `week_start` posterior a `registered_on`, `base_weeks` 1 a 26, única por (laboratorio, método, semana) (`apps/api/migrations/033_inteligencia.sql:76-90`). Orden del registro: candado de asesoría `hashtext('inteligencia.pronostico')`; 409 `CONFIGURACION_PENDIENTE`; 409 `SEMANA_CAMBIO`; si ya existe, el planificador devuelve `registrado:false` y el botón 409 `PRONOSTICO_YA_REGISTRADO`; carrera de unicidad; `POST /pronosticos` (`apps/api/src/modulos/inteligencia.js:615-648`).
- **INT-FR-022** La tarea `inteligencia.pronostico` del planificador está apagada de fábrica (`apps/api/src/modulos/inteligencia.js:634-639`; `apps/api/src/planificador.js`). El planificador tiene 5 tareas (`inteligencia.pronostico`, `logistica.alertas`, `ordenes.sin_avance`, `equipos.alertas`, `finanzas.vencidos`), un ciclo de 60 s y frecuencia de 5 a 10 080 minutos.
- **INT-FR-023** Precisión: se mide en semanas cerradas, sobre las 26 instantáneas más recientes (`LIMITE_INSTANTANEAS`); si el pronóstico es 0 la precisión es nula con motivo `pronostico_cero` (`apps/api/src/dominio/inteligencia.js:1430-1448`).

### 4.8 Parámetros sin valor de fábrica

- **INT-FR-024** `inteligencia.tablero` guarda periodo por defecto, ventana de clientes activos (7–730 días), muestra mínima (1–1 000), semanas base (1–26) y cobertura mínima (0–100) (`apps/api/src/ajustes/inteligencia.js:27-42`). Ya no guarda «días por caducar»: se retiró con CX-01 (`docs/DECISIONES-DISCREPANCIAS-SPEC.md`, 2026-11-30). Sin versión guardada el indicador sale como `configuracion_pendiente` y no se usan valores supuestos (DEF-05; `docs/` INT-20 reclasificada). Las semillas de ejemplo (periodo `mes`, 90 días, muestra 5, 4 semanas, cobertura 90; reglas de alertas; rangos 1-30/31-60/61-90/91+; metas entregas por día 12 y margen 35; cuatro estrategias «(ejemplo)») viven en `apps/api/src/semillas/090_inteligencia.js` y `apps/api/src/semillas/096_inteligencia_f2.js`; no hay pronósticos pasados en la semilla.

### 4.9 Web

- **INT-FR-025** (actualizado 2026-12-03, `docs/specs/SPEC-INTELIGENCIA.md`) `InteligenciaPage.jsx` ofrece cinco vistas en la barra (Hoy, Producción, Calidad, Ventas y clientes, Metas y estrategias) y «Más» con Áreas y Confianza de los datos; ninguna se oculta por permiso; la inicial es «Hoy»; sin panel lateral, sin título y sin los distintivos «Con/Sin economía» y «Con/Sin costos» (el servidor sigue omitiendo importes y costos sin permiso); el selector de periodo solo aparece en las vistas con periodo. Las claves anteriores abren la vista nueva (SPEC-INTELIGENCIA RB-02).
- **INT-FR-026** (actualizado 2026-12-03) Detalle de indicador (`DrilldownPanel`): se abre con «Ver detalle» solo si el indicador trae `hechos`; muestra valor, periodo, nota y la tabla de registros con «primeros 200» solo si `data.truncado`; no muestra fórmula, definición ni cobertura (SPEC-INTELIGENCIA RB-31). Una hoja de alerta desconocida no muestra mensaje (`apps/web/src/components/inteligencia/Hoy.jsx`).
- **INT-FR-027** «Baja»: la clave interna `inactivo` de cliente se rotula «Baja» en pantalla (`apps/web/src/components/inteligencia/Clientes.jsx:5`, `apps/web/src/components/inteligencia/Hoy.jsx:24`).
- **INT-FR-028** Estrategias en la web: formulario y validaciones, transiciones y edición de metas (`apps/web/src/components/inteligencia/Estrategias.jsx:42-48`, `:73-84`, `:216`, `:307-409`).
- **INT-FR-029** (actualizado 2026-12-03) Producción › Flujo y pronóstico (antes `Operacional.jsx`) es la única vista que consume `constraintTrend` del motor de flujo; las tendencias de entregas y tiempo de ciclo (`flowTrends`) se muestran en Producción del periodo y la de retrabajo en Calidad (SPEC-INTELIGENCIA RB-11 a RB-13).

## 5. Entidades de datos

| Entidad | Qué guarda | Cita |
|---|---|---|
| `bi_strategies` | Estrategias; trigger de código `EST-NNN` y de transiciones; nunca se borra | `apps/api/migrations/033_inteligencia.sql:12`, `:42`, `:45-57` |
| `bi_strategy_events` | Eventos inmutables (`creada`, `editada`, `avance`, `estado`) | `apps/api/migrations/033_inteligencia.sql:60-71` |
| `bi_forecast_snapshots` | Pronósticos semanales inmutables | `apps/api/migrations/033_inteligencia.sql:76-90` |
| `settings_versions` / `settings_current` | Ámbitos `inteligencia.tablero`, `.alertas`, `.metas` | `apps/api/src/ajustes/inteligencia.js:27`, `:43`, `:72` |

Salud del dato (no son tablas de Inteligencia, las alimenta Salud): «proyecciones» en tablas normales mantenidas por triggers para producción (`apps/api/migrations/087_salud_produccion.sql`), custodia (`apps/api/migrations/088_salud_custodia.sql`) y material (`apps/api/migrations/090_salud_materiales.sql`); cada una con canónica, refresco, cambiado, huella, válida, reconstrucción e inicial. Las marcas de cambio viven en `health_changes` (`apps/api/migrations/086_salud_revisiones.sql`, inmutable), con los triggers `health_record_change` y `health_record_truncate` en cada tabla con `laboratory_id`; la migración 150 completa la cobertura y la 096 excluye 6 lecturas de «operaciones». **No hay vistas materializadas ni refrescadores en SQL**: los refrescadores son código JS (§8).

## 6. Permisos

| Permiso | Qué permite | Cita |
|---|---|---|
| `inteligencia.leer` | Todas las rutas de lectura | `apps/api/src/modulos/inteligencia.js:222-451` |
| `inteligencia.gestionar` | Metas, estrategias, pronóstico; la tienen Dirección y el rol de gestión, no Coordinación | `tests/inteligencia-browser.mjs:77`, `:255-261` |
| `ordenes.economia` o `finanzas.leer` | Indicadores de «ventas» | `apps/api/src/dominio/inteligencia.js:25-34` |
| `inventario.costos` | Indicadores de «costos» (3) | `apps/api/src/dominio/inteligencia-kpis.js:81`, `:125`, `:128` |
| `finanzas.cxp` | Precios de cuentas por pagar | `apps/api/src/modulos/inteligencia.js:352-355` |
| `destajo.leer` o `nomina.leer` | Productividad por persona | `apps/api/src/modulos/inteligencia.js:298` |
| `configuracion.leer` / `configuracion.gestionar` | Metas como ajuste | `apps/api/src/ajustes/inteligencia.js:72` |

Los permisos se crean en `apps/api/migrations/020_administracion_accesos.sql:28`; `apps/api/src/privilegios/033_inteligencia.js` solo transcribe los GRANT de tablas y columnas. No se localizó dónde se asignan a los roles.

## 7. Criterios de éxito (de aserciones de prueba)

- **INT-SC-001** Sin permiso económico, ninguna respuesta lleva importes de ventas; sin `inventario.costos`, ninguna lleva costos.
- **INT-SC-002** Una sección sin permiso o sin configuración no tumba el informe: sale con su estado.
- **INT-SC-003** Un segundo pronóstico de la misma semana se rechaza y el primero no cambia.
- **INT-SC-004** Dos personas que editan la misma estrategia o las metas: la segunda recibe 409 `REVISION_CAMBIO`.
- **INT-SC-005** Inteligencia no modifica filas de otros módulos.
- **INT-SC-006** El ingreso neto descuenta cancelaciones y notas de crédito (AUD-25, AUD-37, R-194, D28; `apps/api/test-erp/inteligencia-ingreso-neto.test.js`) y la concentración top 5 no cuenta el neto negativo (`apps/api/test-erp/inteligencia-concentracion.test.js`).
- **INT-SC-007** Un borrador privado de captura no entra a los indicadores (CA-002; `apps/api/test-erp/inteligencia.test.js:35`).

## 8. Límite con otros módulos y refrescadores

- Inteligencia lee de Órdenes, Producción, Calidad, Clientes, Inventarios, Finanzas, Destajo, Logística y Equipos; no escribe en ellos.
- Caché y refrescadores, todos en JS: `apps/api/src/dominio/salud-cache.js` (caché MVCC en memoria, importada por `apps/api/src/dominio/tablero-produccion.js`, `apps/api/src/dominio/finanzas-analisis.js`, `apps/api/src/dominio/inteligencia.js`, `apps/api/src/dominio/tablero-ordenes.js` y las diferencias y operaciones de Inventarios, entre otros; espera máxima de reserva 10 s, adelanto 0,75, ventana de 10 min, límite 32), `apps/api/src/dominio/salud-paralela.js`, `apps/api/src/refrescador-lecturas.js`, `apps/api/src/refrescador-tablero.js` (Producción), `apps/api/src/consultas-lectura.js`, `apps/api/src/cola-consultas.js` y `apps/api/src/planificador.js`.
- El motor de flujo compartido (Producción, spec 14) sirve a `Operacional.jsx`: `shared/flujo/motor.js`, `shared/flujo/operacion.js` y `shared/flujo/precisionPronostico.js`. El mapa de calor de capacidad solo se arma si `laboratorio.operacion.dia_inicio_semana` es `lunes` o `domingo` (`shared/flujo/operacion.js:170-185`); la tendencia de 14 días son dos ventanas de 7 + 7 (`shared/flujo/operacion.js:118-119`). Sin `produccion.plazos` no se supone nada (DEF-05).
- Sin tope de memoria ni CPU (D-A3, 2026-11-18): solo cuentan los tiempos de respuesta.

## 9. Diferencias con decisiones

### 9.1 Contra el 2026-11-09 (fuentes ya en dev)

| # | Qué dice la decisión | Qué hace el código | Cita |
|---|---|---|---|
| D-1 | D4: la clave `inactivo` se rotula «Baja» | Cumple | `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:448` |
| D-2 | D1: se retiran segmentos y descuento del dentista | Sin referencias a segmentos en Inteligencia | `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:445` |
| D-3 | D2 (técnico por cuenta propia): no cambia la clasificación A/B/C del dentista | Vive en Dentistas (`apps/api/src/dominio/crm.js:14`, `apps/api/src/modulos/dentistas.js:229`), no en Inteligencia | `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:446` |
| D-4 | `PEND` INT-11 dice registro manual con cita `modulos/inteligencia.js:513-514` | El código tiene además la tarea del planificador; la cita hoy es `:615-648` y la tarea `:634-639` | `production-board-v2/docs/ERP-DECISIONES-PENDIENTES.md:1541` |
| D-5 | FIN-05: el pronóstico parte de las órdenes nuevas desde el arranque | El código promedia las UP entregadas por semana en las `semanas_base_pronostico` previas, sin estaciones del año | `docs/PREGUNTAS-LABORATORIO.md:264`; `apps/api/src/dominio/inteligencia.js:1407-1424` |
| D-6 | D-A3: sin tope de memoria ni CPU | Coincide: no hay umbral de memoria; hay frescura de reportes y tiempos | `production-board-v2/docs/ERP-DECISIONES-PENDIENTES.md:4978` |

### 9.2 Contra las respuestas del 2026-11-27 (fuente aún no en dev)

Viven en `origin/docs/entregas-laboratorio-1127`, todavía sin fusionar. La respuesta de barras (BAR-11, `origin/dev:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127.md`) es solo de Captura y no toca Inteligencia. Las tres salidas de cada choque las elige David; aquí no se elige.

| # | Qué dice la respuesta (fuente aún no en dev) | Qué hace el código | Cita |
|---|---|---|---|
| PAG-01 / C-3 | Sueldo base para todos; FIN-06 pierde su premisa «nómina solo destajo» | Productividad por persona y costo directo parten de destajo (`apps/api/src/modulos/inteligencia.js:296-298`) | `origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:58`, `:124` |
| COB-01 | Retrabajos de 3 a 5 %, «Sin choque» | No hay meta ni indicador con ese porcentaje; `calidad.tasa_nc` admite meta (`apps/api/src/dominio/inteligencia-kpis.js:70`) y no se fija valor | `origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:72` |
| COB-02b / COB-06 / C-6 | Cambios en cobranza y grupos de pago | Alerta `cartera_vencida` con rangos y `monto_minimo` sin valor de fábrica (`apps/api/src/ajustes/inteligencia.js:43-68`) | `origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:107`, `:110`, `:127` |
| TIE-01 / PRO-09 | Tiempos por paso y ajuste de capacidad | Alimentan capacidad y plazos de Producción, no Inteligencia | `origin/docs/entregas-laboratorio-1127:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127-ENTREGAS.md:88`, `:89` |

Filas que ya están en dev (`docs/PREGUNTAS-LABORATORIO.md`) y por eso no llevan la marca: FIN-05 (`:264`), PRO-25 (`:175`), DES-16 (`:183`), CAP-04 (`:112`), CAP-07 (`:379`), PLA-07 (`:335`), PRO-08 (`:137`, `:161`) y COB-02 (`:68`). Ningún cambio del 2026-11-27 modifica un indicador, una alerta ni una meta en el código; la decisión de cada choque espera a David.

## 10. Dudas

1. Ninguna de las 22 preguntas INT-01 a INT-22 tiene respuesta de David: todas siguen como «Recomendación (no aprobada)» (`production-board-v2/docs/ERP-DECISIONES-PENDIENTES.md:1484-1551`). Son [M] INT-02, INT-03 e INT-17; [C] INT-04, INT-05 e INT-06; el resto [O].
2. No hay clasificación A/B/C ni «riesgo por cliente» en Inteligencia (INT-01; `apps/web/src/components/inteligencia/Clientes.jsx:63`).
3. No hay exportaciones en la web de Inteligencia.
4. Severidades de alertas, rangos y metas sin valor de fábrica (INT-04, INT-05).
5. Fórmulas definidas por el código y aún sin confirmar: DSO (INT-07, FIN-07), cobertura global como promedio simple, rotación estimada (INT-13), entrega anterior a la ventana (INT-09).
6. Sin evaluación de desempeño de proveedores (INT-15; `apps/web/src/components/inteligencia/InventarioCompras.jsx:104`).
7. Defecto de SQL confirmado por lectura del código y del esquema, no ejecutado: los manejadores `inventario.ot_consumo_pendiente` (FROM `stock_reservations sr JOIN order_admin oa`, `apps/api/src/dominio/inteligencia-hechos.js:225-228`) y `logistica.entregas_a_tiempo` (FROM `production_units pu JOIN order_admin oa`, `apps/api/src/dominio/inteligencia-hechos.js:241-244`) usan los alias `o.capture_schema` y `wa.committed_due_date` sin unir `orders o` ni `work_admin wa`; PostgreSQL lo rechazaría con «missing FROM-clause entry». Las columnas existen en otras tablas: `capture_schema` en `orders` (`apps/api/migrations/107_captura_ciclo.sql:4`) y `committed_due_date` en `work_admin` (`apps/api/migrations/109_captura_calendario.sql:7`). La consulta hermana `A_TIEMPO_SQL` sí une ambas tablas (`apps/api/src/dominio/inteligencia.js:1108-1112`). Ninguna prueba los nombra; `hechos` se prueba directo con 6 ids (`apps/api/test-erp/inteligencia.test.js:203-216`).
8. `SEV` tiene dos claves casi iguales, `critica` y `crítica` (con tilde) (`apps/web/src/components/inteligencia/shared.jsx:191-192`); `Hoy.jsx` no usa la propiedad `periodo`; «NC origen confirm.» sale siempre «sin dato» (`apps/web/src/components/inteligencia/ProductividadCalidad.jsx:127`, `:153`) y las fuentes salen fijas en «Conectado» (`apps/web/src/components/inteligencia/ProductividadCalidad.jsx:41-47`).
9. La tendencia de restricción está triplicada (Bottlenecks, FlowAnalytics y Operacional); el valor por defecto de `FORECAST_ESTADO` es `ok` en la web (`apps/web/src/data/flow.js:80`) y `sin_permiso` en el servidor (`shared/flujo/operacion.js:227`).
10. `kpiUtilizacion` se calcula en el cliente (`apps/web/src/components/inteligencia/Produccion.jsx:8-28`).
11. `docs/uml/10-inteligencia.md` está desactualizado (declara otro commit y el periodo `30d` frente a la semilla `mes`).

## 11. Preguntas propuestas al laboratorio

Solo propuestas; no se escribieron en `docs/PREGUNTAS-LABORATORIO.md`.

1. ¿La dirección necesita ver la clasificación A/B/C de dentistas dentro de Inteligencia › Clientes, o basta con verla en Dentistas?
2. ¿Necesitan descargar los informes de Inteligencia (a Excel o PDF)? ¿Cuáles?
3. ¿Quién debe registrar el pronóstico semanal: una persona o el sistema por su cuenta?
4. PAG-01 / C-3: con sueldo base para todos, ¿qué debe medir «productividad por persona» y de dónde sale el costo de mano de obra de la rentabilidad?
5. COB-01: ¿el retrabajo de 3 a 5 % es una meta que debe mostrarse en Calidad y con qué definición de retrabajo?

## 12. Límites de lectura

Solo lo que no existe en dev:

- Las respuestas del 2026-11-27 viven en una rama sin fusionar (`origin/docs/entregas-laboratorio-1127`, PR #255); se leyeron ahí. La de barras (PR #253) ya está en dev.
- No existe prueba de API para la ruta de metas con indicador económico, para la espera de reserva de la caché, ni para `cola-consultas`; los refrescadores y el planificador sí tienen pruebas (`apps/api/test-erp/refrescador-lecturas.test.js`, `apps/api/test-erp/refrescador-tablero.test.js`, `apps/api/test-erp/planificador.test.js`), y `consultas-lectura` no se comprobó.
- No existe prueba de FR-001 (lectura con cookie), de `actualizar=1` ni de la ventana de 900 s; no hay prueba de la inmutabilidad de eventos por trigger (solo el UPDATE de instantáneas) ni de TRUNCATE ni de los triggers de la migración 096.
- La capacidad, los cuellos de botella, el análisis de flujo, el SLA y la barra ejecutiva de Producción no tienen prueba de navegador en los archivos de Inteligencia.
- Las pruebas citadas se leyeron pero no se ejecutaron; el probable defecto de §10.7 no se ejecutó.
