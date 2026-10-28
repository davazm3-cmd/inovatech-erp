# 10 · Inteligencia de negocios — diseño UML

Estado del código: origin/dev 65353c0 (2026-10-25)

Rutas relativas a `production-board-v2/apps/api/src/` salvo que se indique otra. Lenguaje de notación y orden de
secciones: [README.md](README.md).

## 1. Propósito y alcance

Inteligencia calcula indicadores (KPI), alertas y observaciones sobre hechos que ya registran otros módulos. **No
escribe hechos de negocio**: lo único que guarda son metas, estrategias con su avance y pronósticos semanales. Un
indicador sin la fuente o el permiso necesarios se informa como «restringido», «pendiente» o «configuración pendiente»;
nunca se inventa un valor.

Dentro: catálogo de KPI, ventanas de periodo con comparador, instantánea «Hoy», bandeja «Necesita atención»,
pestañas por área, «Ver hechos autorizados» (filas fuente de cada indicador), salud del dato, metas, estrategias y
pronóstico. Fuera: cualquier cálculo propio de dinero (lo da Finanzas) y los datos del paciente (nunca se exponen).

## 2. Casos de uso

```mermaid
flowchart LR
  Lec((Persona con inteligencia.leer))
  Ges((Gestor de Inteligencia))
  Lec --> U1[Ver Hoy y Necesita atención]
  Lec --> U2[Ver pestaña por área y periodo]
  Lec --> U3[Ver hechos autorizados de un KPI]
  Lec --> U4[Ver salud del dato]
  Ges --> U5[Guardar metas]
  Ges --> U6[Crear, editar y avanzar estrategias]
  Ges --> U7[Registrar pronóstico semanal]
```

## 3. Componentes

| Archivo | Responsabilidad |
|---|---|
| `modulos/inteligencia.js` | Rutas: lecturas (`read` con dependencias para caché) y comandos de metas, estrategias y pronósticos |
| `dominio/inteligencia-kpis.js` | Catálogo `KPIS` (definición, fuente, unidad, dirección favorable, economico, meta, estimado), `FUENTES`, `PERIODOS` |
| `dominio/inteligencia.js` | Contexto, ventanas, `kpis*` por área, `alertas`, `detalleAlerta`, `agendaHoy`, salud, pronóstico, `fueraDeMeta` |
| `dominio/inteligencia-hechos.js` | `hechos(c, ctx, id, w, filtros)`: filas fuente por indicador, con el módulo dueño |
| `dominio/inteligencia-modulos.js` | Lectura de otros módulos: `leerModulo` (rutas internas de Equipos e Inventarios) y consultas de Destajo y Logística |
| `refrescador-lecturas.js` | Precalcula cachés de lecturas pedidas en los últimos 10 minutos tras un COMMIT con marca |
| `apps/web/src/components/inteligencia/` | InteligenciaPage, Hoy, Produccion, ProductividadCalidad, Calidad, Rentabilidad, Clientes, Finanzas, InventarioCompras, LogisticaActivos, Operacional, Estrategias, SaludDato |

Permisos: lectura `inteligencia.leer`; comandos con el permiso de gestión (`GESTIONAR`). Un KPI con
`economico: 'ventas'` exige `ordenes.economia` o `finanzas.leer`; con `economico: 'costos'`, `inventario.costos`. Sin el
permiso el servidor no calcula el valor.

Lecturas (GET `/api/v1/inteligencia/…`): `resumen`, `hoy`, `alertas/:tipo`, `produccion`, `calidad`, `productividad`,
`rentabilidad`, `clientes`, `finanzas`, `logistica`, `inventario`, `salud`, `operacional`, `hechos`, `metas`,
`estrategias`, `estrategias/:id/historial`. Comandos: `guardarMetasInteligencia` (POST `/metas`), `crearEstrategia`,
`editarEstrategia`, `registrarAvanceEstrategia` (`/estrategias/:id/avance`), `cambiarEstadoEstrategia`
(`/estrategias/:id/estado`), `registrarPronostico` (POST `/pronosticos`).

Catálogo (grupos de `KPIS`): hoy, produccion, calidad, productividad, rentabilidad, clientes, finanzas (saldo por
cobrar, vencido, cobrado, DSO), inventario, logistica, equipos, salud y operacional (pronóstico).

### De qué módulos lee

```mermaid
flowchart LR
  Ord[Órdenes: orders, order_admin] --> I
  Prod[Producción: eventos de UP] --> I
  Cal[Calidad: inspecciones, NC, retrabajos] --> I
  Fin[Finanzas: saldos, pagos, ingreso-neto, rentabilidad] --> I
  Cli[Dentistas y clientes] --> I
  Inv[Inventarios por API interna] --> I
  Log[Logística: envíos, bultos, rutas] --> I
  Eq[Equipos por API interna] --> I
  Des[Destajo y nómina] --> I
  Cfg[Configuración: inteligencia.tablero, alertas, metas] --> I
  I[Inteligencia] --> BI[(bi_strategies, bi_strategy_events, bi_forecast_snapshots)]
```

Fuentes declaradas en `FUENTES`: ordenes, produccion, calidad, finanzas (CxC), clientes, inventario, inteligencia,
logistica, equipos, destajo, inventario_ext, cxp, finanzas_f2. `MODULOS_PENDIENTES` está vacío: ninguna fuente espera
conexión.

## 4. Modelo de datos

Tablas propias: solo las de estrategias y pronóstico. Metas, tablero y reglas de alerta viven como ajustes versionados.

```mermaid
classDiagram
  class bi_strategies { id; indicador; estado; meta; revision }
  class bi_strategy_events { tipo (avance, edición, estado); nota }
  class bi_forecast_snapshots { semana_inicio; semana_fin; pronóstico; método }
  class settings_current { inteligencia.tablero; inteligencia.alertas; inteligencia.metas }
  bi_strategies "1" -- "*" bi_strategy_events
```

Los nombres de columna de `bi_*` se ven aquí solo de forma indicativa: no se leyó su migración.
Pronóstico: método `media_semanal_entregas` (estimado); se guardan instantáneas (máximo 26) para medir su precisión.

## 5. Estados

Alerta de la bandeja: vigente (regla activa y con hechos), sin configurar (regla opcional ausente en
`inteligencia.alertas`), no disponible (fuente caída o configuración pendiente). Severidad ordenada por
`SEVERIDAD_ORDEN`. Indicador: valor, restringido, pendiente, configuracion_pendiente.

```mermaid
stateDiagram-v2
  [*] --> SinEvaluar
  SinEvaluar --> SinConfigurar: regla no existe en la versión
  SinEvaluar --> NoDisponible: fuente con error o umbral sin valor
  SinEvaluar --> Vigente: regla activa y n mayor que 0
  SinEvaluar --> SinAlerta: regla activa y n igual a 0
```

Estrategia: el estado cambia con `cambiarEstadoEstrategia` (conjunto exacto de estados no confirmado).

## 6. Secuencias

Bandeja «Necesita atención» (paso 6, commit 48e0a7c, PR #79). Antes «alertas» de Hoy. Reglas de `alertas(c, ctx)`:
`cartera_vencida` (Finanzas, exige economía), `clientes_inactivos`, `clientes_nuevos`, `ordenes_vencidas`,
`ordenes_por_vencer` y `ordenes_revision_vieja` (Órdenes, nuevas), `materiales_faltantes`, `equipos_falla`,
`mantenimiento_vencido`, `skus_reorden`, `material_por_faltar`.

```mermaid
sequenceDiagram
  actor U as Persona
  participant R as GET /inteligencia/hoy
  participant A as alertas()
  participant DB as Base
  participant M as leerModulo
  U->>R: abrir Hoy
  R->>A: contexto con reglas de inteligencia.alertas
  A->>DB: cartera, clientes, órdenes por vencer, revisión vieja
  A->>M: equipos, reorden, material por faltar
  A->>A: reglas ausentes a sin_configurar, sin umbral a configuración pendiente
  A->>A: ordenar por severidad
  A-->>R: items, sin_configurar, no_disponibles
  R-->>U: KPI de hoy, alertas, agenda, observaciones fuera de meta
```

- `ordenes_por_vencer`: revisada conforme, no entregada ni cancelada, con compromiso entre hoy y hoy + N días. N no
  tiene valor de fábrica.
- `ordenes_revision_vieja`: en revisión, no cancelada y con antigüedad mayor o igual al umbral de Órdenes «Días en Por
  aceptar antes de avisar» (`ctx.diasPorAceptar`); sin umbral queda como configuración pendiente.
- El conteo y el detalle (`GET /alertas/:tipo`) usan los mismos filtros SQL. La alerta de cartera exige permisos de
  economía en el detalle.

Ver hechos autorizados.

```mermaid
sequenceDiagram
  actor U as Persona
  participant H as GET /hechos
  participant X as hechos()
  U->>H: id de indicador, periodo, filtros
  H->>H: puedeVer(ctx, id)
  H->>X: mismos filtros y ventana que el KPI
  X-->>U: columnas, filas (máx. TOPE_FILAS), módulo dueño
```

Refrescador: tras un COMMIT con marca produce con conexión propia las claves de lectura usadas en los últimos 10
minutos (Salud, consumo por UP, diferencias); si falla, el lector calcula como siempre. Se apaga con el interruptor del
refrescador del tablero.

## 7. Decisiones y pendientes

- Sin hechos propios: el valor de dinero sale de `ingreso-neto.js` y `rentabilidad.js` (Finanzas), el mismo cálculo
  que Dentistas y Rentabilidad.
- Configuración sin valor de fábrica: umbrales de alertas, N de órdenes por vencer, días en Por aceptar, metas y
  periodo por defecto (`inteligencia.tablero`, por defecto `30d` solo si hay configuración).
- No confirmado: estados exactos de estrategia, columnas de `bi_*`, parámetros de `GESTIONAR`, y el contenido de las
  pestañas de frontend, que se tomó de los nombres de archivo.

## 8. Fuentes

`modulos/inteligencia.js`, `dominio/inteligencia.js`, `dominio/inteligencia-hechos.js`, `dominio/inteligencia-kpis.js`,
`dominio/inteligencia-modulos.js`, `refrescador-lecturas.js`, `dominio/ingreso-neto.js`, `dominio/rentabilidad.js`,
`apps/web/src/components/inteligencia/`, commit 48e0a7c (PR #79).
