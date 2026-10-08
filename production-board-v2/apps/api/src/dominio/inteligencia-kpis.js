// Catálogo de indicadores de Inteligencia de Negocios (fases 1 y 2). Solo definiciones: qué mide cada indicador, con qué
// fórmula, de qué fuente, en qué unidad, qué dirección es favorable y si es información económica. Los valores se
// calculan en dominio/inteligencia.js con consultas agregadas sobre los hechos registrados (nunca aquí).
//  - economico: 'ventas' (cargos, pagos, saldos, importes de órdenes) solo con ordenes.economia o finanzas.leer;
//    'costos' (valuación y costo de inventario, compras) solo con inventario.costos. Sin el permiso que corresponde el
//    servidor no calcula el valor («restringido»).
//  - pendiente: depende de un módulo que aún no entrega hechos a Inteligencia; se informa, no se inventa.
//  - meta: admite una meta en la configuración versionada `inteligencia.metas`.
//  - estimado: el valor es una estimación con fórmula declarada, no un hecho.

export const FUENTES = Object.freeze({
  ordenes: 'Órdenes de trabajo',
  produccion: 'Producción (eventos de la UP)',
  calidad: 'Calidad (inspecciones, NC, retrabajos)',
  finanzas: 'Cuentas por cobrar',
  clientes: 'Clientes y dentistas',
  inventario: 'Inventario (existencias, lotes y reservas)',
  inteligencia: 'Inteligencia (derivado de las fuentes)',
  logistica: 'Logística (envíos, bultos y acuses)',
  equipos: 'Equipos (estado, fallas y mantenimiento)',
  destajo: 'Destajo (participaciones por técnico)',
  inventario_ext: 'Inventarios (valuación, reorden y compras)',
  cxp: 'Finanzas (cuentas por pagar)',
  finanzas_f2: 'Finanzas (rentabilidad: costo directo y margen)',
});

// Fuentes que aún no entregan hechos a Inteligencia (texto mostrado tal cual en la interfaz). Hoy ninguna: Destajo,
// Inventarios, Logística y Equipos se conectaron en la fase 2 y Finanzas (CxP, costo directo y margen) al integrar su
// fase 2. Un indicador con `pendiente: '<fuente>'` vuelve a mostrarse como «Pendiente de módulo».
export const MODULOS_PENDIENTES = Object.freeze({});

const k = (label, unidad, fuente, bueno, formula, extra = {}) => Object.freeze({label, unidad, fuente, bueno, formula, economico: false,
  pendiente: null, meta: false, estimado: false, ...extra});

export const KPIS = Object.freeze({
  // ── Hoy ────────────────────────────────────────────────────────────────────────────────────────
  'hoy.ordenes_ingresadas': k('Órdenes ingresadas', 'OT', 'ordenes', 'up',
    'Órdenes recibidas hoy (fecha de envío en la zona horaria del laboratorio).'),
  'hoy.ordenes_entregadas': k('Órdenes entregadas', 'OT', 'ordenes', 'up',
    'Órdenes con entrega completa registrada hoy (todas sus UP entregadas).'),
  'hoy.ot_en_produccion': k('OT en producción', 'OT', 'produccion', 'flat',
    'Órdenes con al menos una UP incorporada y aún no entregada (en flujo o lista para entrega).'),
  'hoy.alertas_criticas': k('Alertas críticas', 'alertas', 'inteligencia', 'down',
    'Alertas ejecutivas vigentes de severidad crítica según las reglas configuradas (solo las que tu perfil puede ver).'),
  'hoy.cobranza_dia': k('Cobranza del día', 'MXN', 'finanzas', 'up',
    'Σ de pagos recibidos hoy (efectivo y transferencia, sin reversar). Cobrado ≠ cargado.', {economico: 'ventas'}),
  'hoy.bultos_transito': k('Bultos en tránsito', 'bultos', 'logistica', 'flat',
    'Bultos con estado «en ruta» en Logística: cargados a una ruta y aún sin entrega ni devolución.'),

  // ── Producción ─────────────────────────────────────────────────────────────────────────────────
  'produccion.ot_recibidas': k('Órdenes recibidas', 'OT', 'ordenes', 'up', 'Órdenes enviadas al laboratorio en el periodo.'),
  'produccion.up_producidas': k('UP producidas', 'UP', 'produccion', 'up',
    'UP que llegaron por primera vez a Calidad en el periodo (producción completada; no implica liberación).'),
  'produccion.up_liberadas': k('UP liberadas', 'UP', 'calidad', 'up',
    'UP con una inspección aprobada en el periodo (liberación de Calidad; no implica entrega).'),
  'produccion.ot_entregadas': k('Órdenes entregadas', 'OT', 'ordenes', 'up',
    'Órdenes con entrega completa registrada en el periodo (no implica cobro).'),
  'produccion.entregas_por_dia': k('Entregas por día', 'OT/día', 'ordenes', 'up',
    'Órdenes entregadas en el periodo ÷ días naturales del periodo.', {meta: true}),
  'produccion.ciclo_promedio': k('Tiempo de ciclo', 'días', 'ordenes', 'down',
    'Promedio de días entre el envío de la orden y su entrega completa, de las órdenes entregadas en el periodo.', {meta: true}),

  // ── Calidad ────────────────────────────────────────────────────────────────────────────────────
  'calidad.fpy': k('Rendimiento a primera pasada', '%', 'calidad', 'up',
    'UP aprobadas en su primer intento de inspección ÷ UP cuyo primer intento ocurrió en el periodo × 100.', {meta: true}),
  'calidad.nc': k('No conformidades', 'NC', 'calidad', 'down', 'No conformidades registradas en el periodo.'),
  'calidad.retrabajos': k('Retrabajos', 'retrabajos', 'calidad', 'down',
    'Retrabajos abiertos en el periodo (regreso por defecto; un regreso operativo o una corrección de ubicación no es retrabajo).'),
  'calidad.tasa_nc': k('Tasa de no conformidad', '%', 'calidad', 'down',
    'No conformidades del periodo ÷ UP inspeccionadas en el periodo × 100.', {meta: true}),

  // ── Productividad ──────────────────────────────────────────────────────────────────────────────
  'productividad.pasos_completados': k('Pasos completados', 'pasos', 'produccion', 'up',
    'Salidas de estación registradas en el periodo (cada salida completa un nodo de la ruta de la UP).'),
  'productividad.participaciones': k('Participaciones registradas', 'participaciones', 'destajo', 'up',
    'Visitas de UP a estación con responsable registradas en Destajo en el periodo (versión vigente, sin anuladas).'),
  'productividad.personas_activas': k('Personas con participación', 'personas', 'destajo', 'flat',
    'Personas con al menos una participación en el periodo, como responsable o como colaborador (Destajo).'),
  'productividad.consumo_material': k('Consumo de material', 'MXN', 'inventario_ext', 'flat',
    'Costo neto del material consumido en el periodo (consumo − devoluciones) con la valuación de Inventarios y su método configurado; la merma se valúa aparte.',
    {economico: 'costos'}),

  // ── Rentabilidad ───────────────────────────────────────────────────────────────────────────────
  // Ingreso: el cálculo único de dominio/ingreso-neto.js, el mismo de Dentistas y de Finanzas › Rentabilidad (AUD-25, AUD-37).
  'rentabilidad.ingreso_cargado': k('Ingreso cargado', 'MXN', 'finanzas', 'up',
    'Σ de cargos emitidos en el periodo − Σ de notas de crédito registradas en el periodo: cada nota cuenta en su propia fecha y no cambia un periodo ya informado. Las órdenes canceladas antes de producción no cuentan en ningún periodo (ni su cargo ni sus notas); las canceladas en producción cuentan por lo que no se acredite. Ambas se muestran aparte. Cargado ≠ cobrado.', {economico: 'ventas'}),
  'rentabilidad.costo_directo': k('Costo directo', 'MXN', 'finanzas_f2', 'down',
    'Material consumido con costo + mano de obra directa (destajo) de las órdenes del periodo con costos completos (sin las órdenes canceladas antes de producción, cuyo costo se muestra aparte).', {economico: 'ventas'}),
  'rentabilidad.margen_contribucion': k('Margen de contribución', 'MXN', 'finanzas_f2', 'up',
    'Ingreso − costo directo de las órdenes del periodo con costos completos; el ingreso de cada orden es su cargo menos las notas de crédito registradas en el periodo (las posteriores cuentan en su propio periodo). No es utilidad neta (excluye indirectos, impuestos y costos fijos).', {economico: 'ventas'}),
  'rentabilidad.margen_pct': k('Margen de contribución %', '%', 'finanzas_f2', 'up',
    'Margen de contribución ÷ ingreso de esas mismas órdenes × 100.', {economico: 'ventas', meta: true}),

  // ── Clientes ───────────────────────────────────────────────────────────────────────────────────
  'clientes.activos': k('Clientes activos', 'clientes', 'clientes', 'up',
    'Clientes responsables (clínicas o dentistas independientes) con al menos una orden en la ventana configurada.', {meta: true}),
  'clientes.nuevos': k('Clientes nuevos', 'clientes', 'clientes', 'up', 'Clientes cuya primera orden registrada cae en el periodo.'),
  'clientes.retencion': k('Retención', '%', 'clientes', 'up',
    'Clientes con órdenes en el periodo anterior que también ordenaron en este periodo ÷ clientes con órdenes en el periodo anterior × 100.', {meta: true}),
  'clientes.concentracion_top5': k('Concentración top 5', '%', 'finanzas', 'down',
    'Ingreso cargado de los 5 clientes con mayor ingreso ÷ ingreso cargado de los clientes con ingreso positivo en el periodo × 100. Ingreso cargado = cargos emitidos − notas de crédito del periodo, cada una en su fecha y sin órdenes canceladas antes de producción; un cliente con neto negativo (notas sobre cargos de periodos anteriores) no entra.', {economico: 'ventas', meta: true}),

  // ── Finanzas ───────────────────────────────────────────────────────────────────────────────────
  'finanzas.saldo_por_cobrar': k('Saldo por cobrar', 'MXN', 'finanzas', 'down',
    'Σ de saldos pendientes de los cargos al corte (importe − pagos aplicados − notas de crédito).', {economico: 'ventas'}),
  // AUD-68: lo por decidir no es vencido. AUD-67: en cualquier corte del DSO, la cancelada antes de producción queda fuera del saldo
  // y de la venta; AUD-69: con «se cobra» vuelve al saldo desde ese día.
  'finanzas.vencido': k('Saldo vencido', 'MXN', 'finanzas', 'down',
    'Σ de saldos pendientes de cargos con vencimiento anterior a la fecha de corte, sin los de órdenes canceladas antes de producción por decidir (se muestran aparte, en la antigüedad).', {economico: 'ventas'}),
  'finanzas.cobrado': k('Cobrado', 'MXN', 'finanzas', 'up', 'Σ de pagos recibidos en el periodo (sin reversar).', {economico: 'ventas'}),
  'finanzas.dso': k('Días de cobro (DSO)', 'días', 'finanzas', 'down',
    '(Saldo por cobrar al cierre, sin el de órdenes canceladas antes de producción, ÷ ingreso cargado del periodo: cargos emitidos − notas de crédito, sin órdenes canceladas antes de producción) × días del periodo. En cualquier corte, también el del comparador, la orden cancelada antes de producción queda fuera del saldo y de la venta; si cobranza decide cobrar su saldo, vuelve al saldo desde ese día.', {economico: 'ventas', meta: true}),

  // ── Inventario (heredado: existencias, lotes y reservas) ───────────────────────────────────────
  'inventario.articulos': k('Artículos activos', 'SKUs', 'inventario', 'flat', 'SKUs activos del catálogo de inventario.'),
  'inventario.lotes': k('Lotes con existencia', 'lotes', 'inventario', 'flat', 'Lotes con saldo físico mayor que cero en algún almacén.'),
  'inventario.por_caducar': k('Lotes por caducar', 'lotes', 'inventario', 'down',
    'Lotes con existencia que vencen dentro de los días configurados (incluye hoy).'),
  'inventario.caducados': k('Lotes caducados con existencia', 'lotes', 'inventario', 'down', 'Lotes vencidos que aún tienen saldo físico.'),
  'inventario.ot_consumo_pendiente': k('OT con material por surtir', 'OT', 'inventario', 'down',
    'Órdenes no entregadas con reservas de material pendientes de surtir (reservada o faltante).'),
  'inventario.faltantes': k('Materiales faltantes', 'reservas', 'inventario', 'down',
    'Reservas de material sin existencia para surtir (estado faltante) de órdenes no entregadas.'),
  'inventario.valor': k('Valor de inventario', 'MXN', 'inventario_ext', 'flat',
    'Valor del inventario apto (disponible, reservado y en cuarentena) según la valuación de Inventarios con el método configurado.', {economico: 'costos'}),
  'inventario.rotacion': k('Rotación', 'veces/año', 'inventario_ext', 'up',
    'Costo neto del consumo del periodo ÷ valor actual del inventario apto × 365 ÷ días del periodo. Estimación: Inventarios no conserva el valor histórico, así que se usa el valor al corte.',
    {economico: 'costos', estimado: true}),
  'inventario.skus_criticos': k('SKU bajo punto de reorden', 'puntos', 'inventario_ext', 'down',
    'Puntos de reorden (artículo y almacén) que Inventarios marca como críticos o en reorden: existencia libre más pedido pendiente frente al mínimo.'),
  'inventario.oc_abiertas': k('Órdenes de compra abiertas', 'OC', 'inventario_ext', 'flat', 'Órdenes de compra de Inventarios en borrador, enviadas o recibidas en parte.'),

  // ── Logística / activos ────────────────────────────────────────────────────────────────────────
  'logistica.entregas_registradas': k('Entregas registradas', 'entregas', 'ordenes', 'up',
    'Registros de entrega del periodo (tablero o Logística); una orden puede entregarse en partes.'),
  'logistica.entregas_a_tiempo': k('Entregas a tiempo', '%', 'ordenes', 'up',
    'UP entregadas en o antes de la fecha compromiso de su orden ÷ UP entregadas con fecha compromiso en el periodo × 100.'),
  'logistica.despachos': k('Despachos', 'despachos', 'logistica', 'flat', 'Despachos (acuses) cargados a una ruta de Logística en el periodo.'),
  'logistica.acuses_abiertos': k('Acuses abiertos', 'acuses', 'logistica', 'down',
    'Despachos de Logística sin cerrar: con bultos por entregar o devolver, o entregados y aún no cerrados.'),
  'logistica.entregas_con_acuse': k('Entregas con acuse de Logística', '%', 'logistica', 'up',
    'Entregas del periodo registradas por un despacho de Logística (con receptor del cliente) ÷ entregas registradas × 100.'),
  'logistica.entregas_en_ventana': k('Entregas dentro de la ventana', '%', 'logistica', 'up',
    'Despachos entregados dentro de la fecha y el horario de la ventana del envío (hora del laboratorio) ÷ despachos entregados con ventana registrada × 100.'),
  'logistica.devoluciones': k('Devoluciones', 'bultos', 'logistica', 'down', 'Bultos devueltos al laboratorio por despachos con devolución registrada en el periodo.'),

  // ── Equipos (estado derivado y alertas del módulo Equipos, leídos de su API) ──────────────────────────
  'equipos.disponibilidad': k('Disponibilidad de equipos', '%', 'equipos', 'up',
    'Equipos disponibles ÷ equipos operativos (no retirados) × 100, con el estado derivado que calcula Equipos.'),
  'equipos.fuera_de_operacion': k('Equipos fuera de operación', 'equipos', 'equipos', 'down',
    'Equipos en mantenimiento, con falla abierta o bloqueados según el estado derivado de Equipos.'),
  'equipos.fallas_abiertas': k('Fallas abiertas', 'órdenes', 'equipos', 'down', 'Órdenes correctivas abiertas por falla o incidencia en Equipos.'),
  'equipos.mantenimientos_vencidos': k('Mantenimientos vencidos', 'planes', 'equipos', 'down', 'Planes de mantenimiento activos con fecha programada vencida (Equipos).'),
  'equipos.bloqueos_vigentes': k('Bloqueos vigentes', 'bloqueos', 'equipos', 'down',
    'Bloqueos de equipo vigentes en Equipos. Son informativos: el tablero de producción no se detiene por ellos.'),

  // ── Salud del dato ─────────────────────────────────────────────────────────────────────────────
  'salud.cobertura_global': k('Cobertura global', '%', 'inteligencia', 'up',
    'Promedio simple de las coberturas medidas por fuente (sin ponderación definida por el laboratorio).', {meta: true}),
  'salud.fuentes_conectadas': k('Fuentes conectadas', 'fuentes', 'inteligencia', 'up',
    'Módulos fuente que ya entregan hechos a Inteligencia, del total previsto.'),
  'salud.conflictos': k('Conflictos de dato', 'registros', 'inteligencia', 'down',
    'Registros que se contradicen entre módulos. BI no corrige: se revisan en el módulo fuente.'),
  'salud.brechas': k('Brechas de captura', 'registros', 'inteligencia', 'down',
    'Registros incompletos que limitan un indicador (p. ej., salidas sin técnico o pasos sin inicio).'),

  // ── Operacional (complementa el modelo de flujo del tablero) ──────────────────────────────────
  'operacional.pronostico_semana': k('Producción proyectada', 'UP', 'produccion', 'up',
    'Promedio de UP entregadas por semana en las últimas N semanas completas (N configurado).', {estimado: true}),
  'operacional.precision_pronostico': k('Precisión del pronóstico', '%', 'inteligencia', 'up',
    'Promedio, en semanas cerradas con pronóstico registrado antes de empezar, de (1 − |real − pronóstico| ÷ pronóstico) × 100, acotado a 0. '
    + 'Las semanas abiertas y las de pronóstico 0 no cuentan; considera las 26 instantáneas más recientes.', {meta: true}),
});

export const KPI_IDS = Object.freeze(Object.keys(KPIS));
// Indicadores que admiten meta (configuración `inteligencia.metas`).
export const KPI_META = Object.freeze(KPI_IDS.filter(id => KPIS[id].meta));
// Indicadores que una estrategia puede vincular para medir su avance: calculables hoy y con valor de periodo o de corte.
export const KPI_ESTRATEGIA = Object.freeze(KPI_IDS.filter(id => !KPIS[id].pendiente && !id.startsWith('hoy.') && !id.startsWith('operacional.')
  && id !== 'salud.fuentes_conectadas'));
export const esEconomico = id => Boolean(KPIS[id]?.economico);
// Tipo de información económica del indicador: 'ventas' | 'costos' | null.
export const tipoEconomia = id => KPIS[id]?.economico || null;

// Periodos de análisis. La ventana anterior es la actual desplazada exactamente su duración (mismo tramo transcurrido).
export const PERIODOS = Object.freeze({
  hoy: {etiqueta: 'Hoy', comparador: 'vs. ayer a la misma hora', desplazamiento: '1 day'},
  semana: {etiqueta: 'Semana en curso', comparador: 'vs. mismo tramo de la semana anterior', desplazamiento: '7 days'},
  mes: {etiqueta: 'Mes en curso', comparador: 'vs. mismo tramo del mes anterior', desplazamiento: '1 month'},
  '30d': {etiqueta: 'Últimos 30 días', comparador: 'vs. 30 días previos', desplazamiento: '30 days'},
  '90d': {etiqueta: 'Últimos 90 días', comparador: 'vs. 90 días previos', desplazamiento: '90 days'},
});
export const PERIODO_IDS = Object.freeze(Object.keys(PERIODOS));
