import {fechaDiaTexto} from '../../../../shared/fechas-texto.js';
import {ocultosInventario} from './inventarios.js';
import {fail, labScope, isoText} from '../comun.js';
import {SEDES_ACTIVAS} from './sedes.js';
import {leerCalendarioPlazos} from './captura-fechas.js';
import {diasHabilesAtrasoCaptura} from '../../../../shared/captura-fechas.mjs';
import {visibilidad as visibilidadRentabilidad, costoDirectoPeriodo} from './rentabilidad.js';
import {movimientosIngreso, netoPorCliente, resumenCanceladas, porDecidir, fueraDelDso, ETIQUETA_POR_DECIDIR, KIND_SE_COBRA, ETIQUETA_SE_COBRA} from './ingreso-neto.js';
import {metodoCosteo} from './inventarios.js';
import {trazaSalud} from './salud-trace.js';
import {auditarInventario} from './consistencia-inventario.js';
import {KPIS, FUENTES, MODULOS_PENDIENTES, PERIODOS} from './inteligencia-kpis.js';
import {PERSONAS, bultosEnRuta, equiposAlertas, equiposResumen, equiposBloqueos, equiposLista, inventarioReorden, inventarioValor, inventarioProveedores, inventarioReportes,
  esAlertaFalla, esAlertaMantenimiento, esReordenAlerta, inventarioPorFaltar, conteosDestajo, hechosLogistica} from './inteligencia-modulos.js';

// Inteligencia de Negocios: capa DERIVADA de solo lectura. Cada cifra sale de una consulta agregada sobre hechos
// registrados por los módulos fuente (órdenes, producción, calidad, cuentas por cobrar, clientes, inventario y, desde la
// fase 2, Destajo, Inventarios, Logística y Equipos; ver inteligencia-modulos.js) o de la configuración versionada. Reglas:
//  - Fechas y ventanas en la zona horaria del laboratorio (config.laboratoryTimezone), calculadas en PostgreSQL.
//  - Valores numéricos como texto calculados en numeric; nunca aritmética de dinero en JavaScript.
//  - La información económica solo se calcula con el permiso que corresponde a su tipo: ventas (cargos, pagos, saldos)
//    con ordenes.economia o finanzas.leer; costos (valuación de inventario, compras) con inventario.costos. Sin él, el
//    indicador se devuelve «restringido» y sin valor (no se calcula, así no puede filtrarse).
//  - Lo que depende de un módulo aún no conectado se informa como «pendiente de módulo»; lo que depende de una
//    política no configurada, como «configuración pendiente». Nada se rellena con valores supuestos.
//  - Las listas de detalle no incluyen datos del paciente.

export const ECONOMIA = ['ordenes.economia', 'finanzas.leer'];
export const COSTOS = ['inventario.costos'];
export const verEconomia = auth => ECONOMIA.some(p => labScope(auth, p));
export const verCostos = auth => COSTOS.some(p => labScope(auth, p));
// Permisos que habilitan un indicador económico según su tipo, y si el contexto actual puede verlo.
export const permisosEconomia = id => (KPIS[id]?.economico === 'costos' ? COSTOS : ECONOMIA);
export const puedeVer = (ctx, id) => {
  const e = KPIS[id]?.economico;
  return !e || (e === 'costos' ? ctx.costos : ctx.economia);
};
const RESTRINGIDO = {
  ventas: 'Información económica: requiere permiso de economía de órdenes o de lectura de finanzas.',
  costos: 'Costos de inventario: requiere el permiso de costos de Inventarios.',
};
export const TOPE_FILAS = 200;
const AMBITOS_LEIDOS = ['inteligencia.tablero', 'inteligencia.alertas', 'inteligencia.metas', 'laboratorio.operacion', 'produccion.restricciones', 'ordenes.alertas'];
const fila = async (c, sql, args) => (await c.query(sql, args)).rows[0];
const filas = async (c, sql, args) => (await c.query(sql, args)).rows;

// ── Contexto y ventanas ────────────────────────────────────────────────────────────────────────────
// `leer` (opcional): lector de la API de otros módulos con la sesión de quien consulta (lo arma la ruta HTTP).
export async function contexto(c, config, auth, leer = null) {
  const s=Object.fromEntries(AMBITOS_LEIDOS.map(scope=>[scope,null]));
  const ajustes=await filas(c,`SELECT s.scope,v.revision::text AS revision,v.payload,v.created_at FROM settings_current s
    JOIN settings_versions v ON (v.laboratory_id,v.scope,v.revision)=(s.laboratory_id,s.scope,s.revision)
    WHERE s.laboratory_id=$1 AND s.scope=ANY($2::text[])`,[config.labId,AMBITOS_LEIDOS]);
  for(const {scope,...version} of ajustes)s[scope]=version;
  const b = await fila(c, `SELECT (clock_timestamp() AT TIME ZONE $1)::date::text AS hoy,${isoText('clock_timestamp()')} AS ahora`, [config.laboratoryTimezone]);
  const dia = s['laboratorio.operacion']?.payload?.dia_inicio_semana;
  // Costo directo y margen: misma visibilidad que Finanzas · Rentabilidad (material con inventario.costos y método de
  // costeo configurado; mano de obra con nomina.leer).
  const rent = visibilidadRentabilidad(auth, await metodoCosteo(c, config, auth));
  return {
    lab: config.labId, tz: config.laboratoryTimezone, hoy: b.hoy, ahora: b.ahora, rent,
    cxp: labScope(auth, 'finanzas.leer') || labScope(auth, 'finanzas.cxp'),
    economia: verEconomia(auth), costos: verCostos(auth), gestionar: labScope(auth, 'inteligencia.gestionar'),
    personas: PERSONAS.some(p => labScope(auth, p)), inventario: labScope(auth, 'inventario.leer'), leer,
    tablero: s['inteligencia.tablero']?.payload ?? null,
    alertasCfg: s['inteligencia.alertas']?.payload ?? null,
    // Umbral de «Por aceptar» de Órdenes (sin valor de fábrica): la misma cifra que marca la pantalla de Órdenes.
    diasPorAceptar: s['ordenes.alertas']?.payload?.dias_por_aceptar ?? null,
    metas: s['inteligencia.metas']?.payload?.metas ?? {},
    metasRevision: s['inteligencia.metas']?.revision ?? '0',
    metaOtd: s['produccion.restricciones']?.payload?.meta_otd ?? null,
    inicioSemana: dia === 'lunes' ? 1 : dia === 'domingo' ? 7 : null,
  };
}

// Ventana del periodo y su comparador: la ventana anterior es la actual desplazada exactamente su duración, de modo
// que se compara el mismo tramo transcurrido (p. ej., del 1 al 3 de octubre contra del 1 al 3 de septiembre).
export async function ventana(c, ctx, id) {
  const def = PERIODOS[id];
  if (!def) fail(400, 'DATOS_INVALIDOS', 'periodo desconocido');
  if (id === 'semana' && !ctx.inicioSemana) fail(409, 'CONFIGURACION_PENDIENTE', 'el laboratorio no ha configurado laboratorio.operacion (día de inicio de semana)');
  const r = await fila(c, `WITH b AS (SELECT clock_timestamp() AS ahora,(clock_timestamp() AT TIME ZONE $1) AS ahora_l,(clock_timestamp() AT TIME ZONE $1)::date AS hoy),
    w AS (SELECT b.*,(CASE $2 WHEN 'hoy' THEN b.hoy WHEN 'semana' THEN b.hoy-((extract(isodow FROM b.hoy)::int-$3::int+7)%7)
      WHEN 'mes' THEN date_trunc('month',b.hoy::timestamp)::date WHEN '30d' THEN b.hoy-29 ELSE b.hoy-89 END)::timestamp AS ini_l,$4::interval AS d FROM b)
    SELECT ${isoText('w.ini_l AT TIME ZONE $1')} AS ini,${isoText('w.ahora')} AS fin,
      ${isoText('(w.ini_l-w.d) AT TIME ZONE $1')} AS pini,${isoText('(w.ahora_l-w.d) AT TIME ZONE $1')} AS pfin,
      ${isoText('(w.ini_l-2*w.d) AT TIME ZONE $1')} AS ppini,${isoText('(w.ahora_l-2*w.d) AT TIME ZONE $1')} AS ppfin,
      w.ini_l::date::text AS desde,w.hoy::text AS hasta,(w.ini_l-w.d)::date::text AS pdesde,(w.ahora_l-w.d)::date::text AS phasta,
      (w.hoy-w.ini_l::date+1) AS dias FROM w`, [ctx.tz, id, ctx.inicioSemana ?? 1, def.desplazamiento]);
  return {id, etiqueta: def.etiqueta, comparador: def.comparador, ...r};
}
export const periodoPublico = w => w && ({id: w.id, etiqueta: w.etiqueta, desde: w.desde, hasta: w.hasta, dias: w.dias,
  comparador: {etiqueta: w.comparador, desde: w.pdesde, hasta: w.phasta}});
// Periodo por defecto: el configurado; sin configuración, 30 días (preferencia de presentación, no regla de negocio).
export const periodoPorDefecto = ctx => ctx.tablero?.periodo_default ?? '30d';

// Conteo (u otra agregación) en la ventana actual y en la anterior sobre una columna de instante. `desde`, `col`,
// `agg` y `donde` son fragmentos del código (nunca de la petición); `%F` marca dónde va el FILTER de cada ventana.
async function dosVentanas(c, ctx, w, {desde, col, agg = 'count(*) %F', donde = 'true', args = []}) {
  const f = (a, b) => `FILTER (WHERE ${col}>=$${a}::timestamptz AND ${col}<$${b}::timestamptz)`;
  return fila(c, `SELECT (${agg.replaceAll('%F', f(2, 3))})::text AS v,(${agg.replaceAll('%F', f(4, 5))})::text AS p
    FROM ${desde} WHERE ${donde} AND ${col}>=$4::timestamptz AND ${col}<$3::timestamptz`, [ctx.lab, w.ini, w.fin, w.pini, w.pfin, ...args]);
}
const r = (id, valor, previo, extra = {}) => ({id, valor: valor ?? null, previo, ...extra});

// Último hecho registrado por fuente (frescura). BI lee en línea: no hay sincronización, solo antigüedad del dato.
// Finanzas cuenta también las decisiones de cobranza y sus reversiones: mueven el ingreso, la cartera y el DSO (AUD-71, AUD-81).
export async function fuentes(c, ctx) {
  const x = await fila(c, `SELECT
    (SELECT ${isoText('max(at)')} FROM order_events WHERE laboratory_id=$1) AS ordenes,
    (SELECT ${isoText('max(at)')} FROM production_unit_events WHERE laboratory_id=$1) AS produccion,
    ${isoText(`greatest((SELECT max(at) FROM quality_inspections WHERE laboratory_id=$1),(SELECT max(created_at) FROM nonconformities WHERE laboratory_id=$1),
      (SELECT max(created_at) FROM reworks WHERE laboratory_id=$1))`)} AS calidad,
    ${isoText(`greatest((SELECT max(created_at) FROM customers WHERE laboratory_id=$1),(SELECT max(updated_at) FROM customer_profiles WHERE laboratory_id=$1),
      (SELECT max(created_at) FROM crm_notes WHERE laboratory_id=$1))`)} AS clientes,
    ${isoText(`greatest((SELECT max(created_at) FROM stock_movements WHERE laboratory_id=$1),(SELECT max(updated_at) FROM stock_reservations WHERE laboratory_id=$1))`)} AS inventario,
    CASE WHEN $2::boolean THEN ${isoText(`greatest((SELECT max(created_at) FROM charges WHERE laboratory_id=$1),(SELECT max(created_at) FROM payments WHERE laboratory_id=$1),
      (SELECT max(created_at) FROM payment_applications WHERE laboratory_id=$1),(SELECT max(created_at) FROM charge_credits WHERE laboratory_id=$1),
      (SELECT max(decided_at) FROM collection_decisions WHERE laboratory_id=$1),(SELECT max(reversed_at) FROM collection_decision_reversals WHERE laboratory_id=$1))`)} END AS finanzas,
    (SELECT ${isoText('max(created_at)')} FROM piecework_participation_versions WHERE laboratory_id=$1) AS destajo,
    ${isoText(`greatest((SELECT max(created_at) FROM inventory_purchase_orders WHERE laboratory_id=$1),(SELECT max(created_at) FROM inventory_purchase_receipts WHERE laboratory_id=$1),
      (SELECT max(updated_at) FROM inventory_reorder_points WHERE laboratory_id=$1),(SELECT max(created_at) FROM inventory_consumptions WHERE laboratory_id=$1))`)} AS inventario_ext,
    ${isoText(`greatest((SELECT max(at) FROM logistics_custody_events WHERE laboratory_id=$1),(SELECT max(loaded_at) FROM logistics_dispatches WHERE laboratory_id=$1),
      (SELECT max(created_at) FROM logistics_shipments WHERE laboratory_id=$1))`)} AS logistica,
    (SELECT ${isoText('max(at)')} FROM equipment_events WHERE laboratory_id=$1) AS equipos,
    CASE WHEN $3::boolean THEN ${isoText(`greatest((SELECT max(created_at) FROM supplier_invoices WHERE laboratory_id=$1),
      (SELECT max(created_at) FROM supplier_payments WHERE laboratory_id=$1))`)} END AS cxp,
    CASE WHEN $4::boolean THEN ${isoText(`greatest((SELECT max(created_at) FROM charges WHERE laboratory_id=$1),(SELECT max(created_at) FROM stock_movements WHERE laboratory_id=$1),
      (SELECT max(calculated_at) FROM payroll_runs WHERE laboratory_id=$1))`)} END AS finanzas_f2`,
  [ctx.lab, ctx.economia, Boolean(ctx.cxp), verMargen(ctx)]);
  const out = {};
  const restringida = {finanzas: !ctx.economia, cxp: !ctx.cxp, finanzas_f2: !verMargen(ctx)};
  for (const id of ['ordenes', 'produccion', 'calidad', 'clientes', 'inventario', 'finanzas', 'destajo', 'inventario_ext', 'logistica', 'equipos', 'cxp', 'finanzas_f2']) {
    out[id] = {label: FUENTES[id], conectada: true, ultimo_hecho: x[id] ?? null, restringida: Boolean(restringida[id])};
  }
  for (const id of Object.keys(MODULOS_PENDIENTES)) out[id] = {label: FUENTES[id], conectada: false, ultimo_hecho: null, pendiente: MODULOS_PENDIENTES[id]};
  return out;
}

// ── Metas y cierre de cada indicador ───────────────────────────────────────────────────────────────
function metaDe(ctx, id) {
  if (id === 'logistica.entregas_a_tiempo' && ctx.metaOtd !== null && ctx.metaOtd !== undefined) {
    return {valor: String(ctx.metaOtd), fuente: 'produccion.restricciones', etiqueta: 'Meta de entregas a tiempo (configuración de Producción)'};
  }
  if (!KPIS[id]?.meta || ctx.metas[id] === undefined || ctx.metas[id] === null) return null;
  if (!puedeVer(ctx, id)) return null;
  return {valor: String(ctx.metas[id]), fuente: 'inteligencia.metas', etiqueta: 'Meta configurada en Inteligencia'};
}

// Convierte resultados crudos en indicadores publicables: definición, estado (pendiente/restringido/sin datos),
// comparador (delta absoluto o en puntos porcentuales) y cumplimiento de meta, todo calculado en PostgreSQL.
export async function finalizar(c, ctx, crudos, periodo) {
  const out = [], calc = [];
  for (const raw of crudos) {
    const def = KPIS[raw.id];
    const base = {id: raw.id, label: def.label, unidad: def.unidad, formula: def.formula, fuente: def.fuente, fuente_label: FUENTES[def.fuente],
      bueno: def.bueno, economico: def.economico, estimado: def.estimado, periodo: raw.periodo ?? periodo?.etiqueta ?? null, valor: null,
      comparador: null, cobertura: raw.cobertura ?? null, nota: raw.nota ?? null, estado: 'ok', detalle_estado: null, meta: null, hechos: true};
    if (def.pendiente) {
      out.push({...base, estado: 'pendiente_modulo', detalle_estado: `Pendiente de ${MODULOS_PENDIENTES[def.pendiente]}.`,
        cobertura: null, hechos: false});
      continue;
    }
    if (!puedeVer(ctx, raw.id)) {
      out.push({...base, estado: 'restringido', detalle_estado: RESTRINGIDO[def.economico], cobertura: null, nota: null, hechos: false});
      continue;
    }
    if (raw.estado) {
      out.push({...base, estado: raw.estado, detalle_estado: raw.detalle_estado ?? null, hechos: false});
      continue;
    }
    const meta = metaDe(ctx, raw.id);
    if (raw.valor === null || raw.valor === undefined) {
      out.push({...base, estado: 'sin_datos', detalle_estado: raw.sin_datos ?? 'Sin hechos registrados en el periodo.', meta: meta ? {...meta, cumple: null} : null});
      continue;
    }
    calc.push({i: out.length, v: raw.valor, p: raw.previo ?? null, m: meta?.valor ?? null, b: def.bueno});
    out.push({...base, valor: raw.valor, meta, _comparador: raw.previo === undefined ? null : (raw.comparador ?? periodo?.comparador ?? null), _previo: raw.previo});
  }
  if (calc.length) {
    const rows = await filas(c, `SELECT x.i,
      CASE WHEN x.p IS NULL THEN NULL ELSE (x.v::numeric-x.p::numeric)::text END AS delta,
      CASE WHEN x.p IS NULL OR x.p::numeric=0 THEN NULL ELSE round((x.v::numeric-x.p::numeric)/abs(x.p::numeric)*100,1)::text END AS delta_pct,
      CASE WHEN x.p IS NULL THEN NULL WHEN x.v::numeric>x.p::numeric THEN 'up' WHEN x.v::numeric<x.p::numeric THEN 'down' ELSE 'flat' END AS direccion,
      CASE WHEN x.m IS NULL THEN NULL WHEN x.b='down' THEN x.v::numeric<=x.m::numeric ELSE x.v::numeric>=x.m::numeric END AS cumple
      FROM json_to_recordset($1::json) AS x(i int,v text,p text,m text,b text)`, [JSON.stringify(calc)]);
    for (const row of rows) {
      const k = out[row.i];
      if (k._comparador) {
        k.comparador = {etiqueta: k._comparador, valor_anterior: k._previo ?? null, delta: row.delta, delta_pct: row.delta_pct,
          tipo_delta: k.unidad === '%' ? 'pp' : 'abs', direccion: row.direccion, bueno: k.bueno};
      }
      if (k.meta) k.meta = {...k.meta, cumple: row.cumple};
    }
  }
  for (const k of out) {delete k._comparador; delete k._previo;}
  return out;
}

// ── Hoy ───────────────────────────────────────────────────────────────────────────────────────────
// Ventana del día: desde las 00:00 del laboratorio hasta ahora; comparador: ayer hasta la misma hora.
const DIA_SQL = `WITH b AS (SELECT clock_timestamp() AS ahora,(clock_timestamp() AT TIME ZONE $2) AS ahora_l,(clock_timestamp() AT TIME ZONE $2)::date AS hoy),
  v AS (SELECT b.ahora,(b.ahora_l-interval '1 day') AT TIME ZONE $2 AS ayer_ahora,b.hoy::timestamp AT TIME ZONE $2 AS ini_hoy,
    (b.hoy-1)::timestamp AT TIME ZONE $2 AS ini_ayer,b.hoy FROM b)`;
export async function kpisHoy(c, ctx) {
  const t = await fila(c, `${DIA_SQL} SELECT
    (SELECT count(*) FROM orders o JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(o.laboratory_id,o.id)
      WHERE o.laboratory_id=$1 AND oa.cancelled_at IS NULL AND o.submitted_at>=v.ini_hoy AND o.submitted_at<=v.ahora)::text AS ing,
    (SELECT count(*) FROM orders o JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(o.laboratory_id,o.id)
      WHERE o.laboratory_id=$1 AND oa.cancelled_at IS NULL AND o.submitted_at>=v.ini_ayer AND o.submitted_at<=v.ayer_ahora)::text AS ing_p,
    (SELECT count(*) FROM order_admin oa WHERE oa.laboratory_id=$1 AND oa.delivered_at>=v.ini_hoy AND oa.delivered_at<=v.ahora)::text AS ent,
    (SELECT count(*) FROM order_admin oa WHERE oa.laboratory_id=$1 AND oa.delivered_at>=v.ini_ayer AND oa.delivered_at<=v.ayer_ahora)::text AS ent_p,
    (SELECT count(DISTINCT pu.order_id) FROM production_units pu WHERE pu.laboratory_id=$1 AND pu.delivered_at IS NULL AND pu.cancelled_at IS NULL)::text AS prod,
    (SELECT count(DISTINCT pu.order_id) FROM production_units pu WHERE pu.laboratory_id=$1 AND pu.created_at<=v.ayer_ahora
      AND (pu.delivered_at IS NULL OR pu.delivered_at>v.ayer_ahora) AND (pu.cancelled_at IS NULL OR pu.cancelled_at>v.ayer_ahora))::text AS prod_p,
    (SELECT count(*) FROM production_units pu WHERE pu.laboratory_id=$1 AND pu.delivered_at IS NULL AND pu.cancelled_at IS NULL)::int AS up_flujo
    FROM v`, [ctx.lab, ctx.tz]);
  const cmp = 'vs. ayer a la misma hora';
  const out = [
    r('hoy.ordenes_ingresadas', t.ing, t.ing_p, {periodo: 'Hoy', comparador: cmp, cobertura: 'Todas las órdenes enviadas (todos los canales de captura)'}),
    r('hoy.ordenes_entregadas', t.ent, t.ent_p, {periodo: 'Hoy', comparador: cmp, cobertura: 'Entregas registradas en el tablero o por Logística',
      nota: 'El acuse del cliente (receptor del despacho) se consulta en Logística/Activos.'}),
    r('hoy.ot_en_produccion', t.prod, t.prod_p, {periodo: 'Ahora', comparador: cmp, cobertura: `${t.up_flujo} UP no entregadas`}),
  ];
  if (ctx.economia) {
    const p = await fila(c, `SELECT coalesce(sum(amount) FILTER (WHERE received_on=$2::date),0)::numeric(14,2)::text AS hoy,
      round(coalesce(sum(amount) FILTER (WHERE received_on BETWEEN $2::date-7 AND $2::date-1),0)/7,2)::text AS prom7,
      count(*) FILTER (WHERE received_on=$2::date)::int AS n
      FROM payments WHERE laboratory_id=$1 AND reversed_at IS NULL AND received_on BETWEEN $2::date-7 AND $2::date`, [ctx.lab, ctx.hoy]);
    out.push(r('hoy.cobranza_dia', p.hoy, p.prom7, {periodo: 'Hoy', comparador: 'vs. promedio diario de los 7 días previos', cobertura: `${p.n} pago(s) registrados hoy`}));
  } else out.push(r('hoy.cobranza_dia', null, undefined));
  out.push(r('hoy.bultos_transito', await bultosEnRuta(c, ctx), undefined, {periodo: 'Ahora', cobertura: 'Bultos «en ruta» en Logística'}));
  return out;
}

// Agenda del día: pendientes con fecha de hoy derivados de los hechos (no hay horarios inventados).
export async function agendaHoy(c, ctx) {
  const x = await fila(c, `SELECT
    (SELECT count(*) FROM order_admin oa JOIN orders o ON (o.laboratory_id,o.id)=(oa.laboratory_id,oa.order_id)
      WHERE oa.laboratory_id=$1 AND o.submitted_at IS NOT NULL AND oa.review_status<>'revisada_conforme' AND oa.cancelled_at IS NULL)::int AS por_revisar,
    (SELECT count(*) FROM order_admin WHERE laboratory_id=$1 AND review_status='revisada_conforme' AND delivered_at IS NULL AND cancelled_at IS NULL
      AND committed_due_date=$2::date)::int AS compromisos_hoy,
    (SELECT count(*) FROM production_units pu JOIN stations s ON (s.laboratory_id,s.id)=(pu.laboratory_id,pu.station_id)
      WHERE pu.laboratory_id=$1 AND pu.status='en_flujo' AND s.kind='calidad' AND pu.quality_status='pendiente')::int AS por_inspeccionar,
    (SELECT count(*) FROM production_units WHERE laboratory_id=$1 AND status='lista')::int AS listas_entrega,
    CASE WHEN $3::boolean THEN (SELECT count(*) FROM charges ch WHERE ch.laboratory_id=$1 AND ch.due_date=$2::date
      AND ch.amount>coalesce((SELECT sum(a.amount) FROM payment_applications a WHERE a.laboratory_id=ch.laboratory_id AND a.charge_id=ch.id),0)
        +coalesce((SELECT sum(x.amount) FROM charge_credits x WHERE x.laboratory_id=ch.laboratory_id AND x.charge_id=ch.id),0))::int END AS cargos_vencen`,
  [ctx.lab, ctx.hoy, ctx.economia]);
  const items = [
    {id: 'por_revisar', titulo: 'Órdenes pendientes de revisión', conteo: x.por_revisar, modulo: 'Órdenes'},
    {id: 'compromisos_hoy', titulo: 'Órdenes con fecha compromiso hoy sin entregar', conteo: x.compromisos_hoy, modulo: 'Órdenes'},
    {id: 'por_inspeccionar', titulo: 'UP en Calidad pendientes de decisión', conteo: x.por_inspeccionar, modulo: 'Producción · Calidad'},
    {id: 'listas_entrega', titulo: 'UP liberadas listas para entregar', conteo: x.listas_entrega, modulo: 'Órdenes · Entregas'},
  ];
  if (ctx.economia) items.push({id: 'cargos_vencen', titulo: 'Cargos con saldo que vencen hoy', conteo: x.cargos_vencen, modulo: 'Finanzas'});
  return items;
}

// ── Alertas ejecutivas (reglas configuradas en `inteligencia.alertas`) ─────────────────────────────
const SEVERIDAD_ORDEN = {critica: 0, advertencia: 1, info: 2};
// Saldo vigente de cada cargo y su marca `por_decidir` (AUD-59, AUD-69: orden cancelada antes de producción sin decisión «se
// cobra» vigente; AUD-81: si se revirtió, otra vez por decidir; quien la usa exige saldo > 0). AUD-68 (David, 2026-10-07): lo por
// decidir no cuenta en ningún vencido (KPI «Saldo vencido», alerta «Cartera vencida» y su hoja, saldo vencido del top de clientes):
// se muestra aparte, como en la antigüedad.
export const SALDOS_SQL = `SELECT ch.id,ch.folio,ch.customer_id,ch.order_id,ch.kind,ch.amount,ch.issued_on,ch.due_date,ch.created_at,
  ch.amount-coalesce((SELECT sum(a.amount) FROM payment_applications a WHERE a.laboratory_id=ch.laboratory_id AND a.charge_id=ch.id),0)
   -coalesce((SELECT sum(x.amount) FROM charge_credits x WHERE x.laboratory_id=ch.laboratory_id AND x.charge_id=ch.id),0) AS saldo,
  ${porDecidir('ch.laboratory_id', 'ch.order_id', 'ch.id')} AS por_decidir
  FROM charges ch WHERE ch.laboratory_id=$1`;
// Ingreso cargado NETO: el cálculo único de dominio/ingreso-neto.js (AUD-25), el mismo de Dentistas y de Finanzas ›
// Rentabilidad. Cada cargo cuenta en su fecha de emisión y cada nota de crédito en su propia fecha (zona del laboratorio),
// atribuida al cliente, la orden y la sede de su cargo; una nota no reexpresa el periodo ya informado de su cargo. La orden
// cancelada antes de producción no cuenta en ningún periodo, ni su cargo ni sus notas (R-194): se informa aparte
// («canceladas»). La cancelada en producción cuenta como cualquier orden y también se informa aparte (AUD-37). AUD-71: lo que
// cobranza decide cobrar de una cancelada antes de producción («se cobra») cuenta desde el día de la decisión y la reversión lo
// resta en la suya (AUD-81); con la decisión vigente, una nota de crédito posterior resta en su fecha y un reverso de pago posterior
// suma en la suya (AUD-83). En sede y línea va en su propio renglón, «cancelada · se cobra (decisión de cobranza)», sin mezclarlo
// con las ventas normales. Todo desglose (sede, línea, clientes, DSO, mensual) suma lo mismo que el KPI. `desde`, `hasta` y `tz`
// son marcadores de parámetro ($n) del código, nunca texto de la petición; $1 es el laboratorio.
const ingresoEn = (desde, hasta, tz) => movimientosIngreso({lab: '$1', tz, desde, hasta});
// La concentración top 5 solo toma a los clientes con neto POSITIVO (R2 de la revisión de la etapa 3): un neto negativo sale de
// notas de crédito del periodo sobre cargos de periodos anteriores, y en el denominador llevaba la concentración por encima de
// 100 % y daba participaciones negativas. Esos clientes se informan aparte, en la cobertura.
const netoClientesEn = (desde, hasta, tz) => netoPorCliente({lab: '$1', tz, desde, hasta});
// Órdenes canceladas en la ventana (fecha de su cancelación): {canceladas} antes de producción, cuántas y el importe de su
// cargo, que salió del ingreso; {en_produccion}, cuántas y su neto, que cuenta como venta en la fecha de cada documento (AUD-37);
// {se_cobra} (AUD-71, AUD-81, AUD-83), los movimientos de las decisiones «se cobra» registrados en la ventana (decisiones,
// reversiones y, con la decisión vigente, notas de crédito y reversos de pago) y lo que suman al ingreso.
export const canceladasEn = (c, ctx, desde, hasta) => resumenCanceladas(c, {lab: ctx.lab, tz: ctx.tz, desde, hasta});
// Nota de las canceladas del periodo para el ingreso cargado (KPI y sus hechos). La cancelada en producción se informa en el
// periodo de su cancelación, pero su cargo cuenta en el de su emisión, que puede ser anterior (AUD-37): la nota no dice que su
// neto esté en el ingreso de este periodo. Lo decidido «se cobra» (AUD-71) sí está en el ingreso de este periodo: es de la fecha de
// cada decisión y de cada reversión; AUD-83: también las notas de crédito y los reversos de pago posteriores a la decisión, cada uno
// en su fecha, dentro de «cancelada · se cobra».
export function notaCanceladas(k) {
  const a = k.canceladas, p = k.en_produccion, s = k.se_cobra;
  const partes = s ? [`${s.decisiones} decisión(es)`, s.reversiones ? `${s.reversiones} reversión(es)` : null,
    s.notas_credito ? `${s.notas_credito} nota(s) de crédito posteriores a la decisión` : null,
    s.reversos_pago ? `${s.reversos_pago} reverso(s) de pago posteriores a la decisión` : null].filter(Boolean) : [];
  const lista = partes.length > 1 ? `${partes.slice(0, -1).join(', ')} y ${partes.at(-1)}` : partes[0];
  return [a.ordenes ? `Fuera del ingreso: ${a.ordenes} orden(es) cancelada(s) antes de producción en el periodo ($${a.importe}).` : null,
    p.ordenes ? `Cuentan como venta, con su cargo en su fecha y cada nota de crédito en la suya: ${p.ordenes} orden(es) cancelada(s) en producción en el periodo ($${p.neto} neto de notas de crédito).` : null,
    s?.movimientos ? `Suma a la venta de este periodo, aparte: ${ETIQUETA_SE_COBRA.toLowerCase()}, $${s.importe} de ${lista} registrados en el periodo.` : null]
    .filter(Boolean).join(' ');
}
export const ULTIMAS_SQL = `SELECT o.customer_id,max(o.submitted_at) AS ultima,min(o.submitted_at) AS primera,count(*) AS total
  FROM orders o JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(o.laboratory_id,o.id)
  WHERE o.laboratory_id=$1 AND o.customer_id IS NOT NULL AND o.submitted_at IS NOT NULL AND oa.cancelled_at IS NULL GROUP BY o.customer_id`;
const enRango = (dias, rg) => dias >= rg.min && (rg.max === null || dias <= rg.max);
const rangoDe = (lista, dias) => lista.find(rg => enRango(dias, rg)) ?? null;
// Alertas que aún dependen de un módulo sin conectar (ninguna desde la fase 2; se conserva la clave en la respuesta).
export const ALERTAS_PENDIENTES = [];
// Reglas añadidas en la fase 2 (opcionales en `inteligencia.alertas`: una versión anterior sin ellas sigue siendo válida
// y la regla se informa «sin configurar», nunca se evalúa con valores supuestos).
export const REGLAS_FASE2 = {
  equipos_falla: 'Equipos con falla abierta o bloqueados',
  mantenimiento_vencido: 'Mantenimiento de equipos vencido',
  skus_reorden: 'SKU bajo punto de reorden',
  material_por_faltar: 'Material por faltar para órdenes sin aprobar',
  ordenes_por_vencer: 'Órdenes por vencer',
  ordenes_revision_vieja: 'Pedidos en revisión sin aceptar',
};
// Hechos de la bandeja «Necesita atención» que nacen en Órdenes (mismos filtros en el conteo y en el detalle).
const POR_VENCER_SQL = `oa.laboratory_id=$1 AND oa.review_status='revisada_conforme' AND oa.delivered_at IS NULL AND oa.cancelled_at IS NULL
  AND oa.committed_due_date BETWEEN $2::date AND $2::date+$3::int`;
const REVISION_VIEJA_SQL = `oa.laboratory_id=$1 AND oa.review_status='en_revision' AND oa.cancelled_at IS NULL AND o.submitted_at IS NOT NULL
  AND $2::date-(o.submitted_at AT TIME ZONE $3)::date>=$4::int`;
const distintos = (lista, campo) => new Set(lista.map(x => x[campo])).size;
export async function alertas(c, ctx) {
  const cfg = ctx.alertasCfg;
  if (!cfg) return {configurada: false, items: [], pendientes: ALERTAS_PENDIENTES, sin_configurar: [], no_disponibles: []};
  const reglas = cfg.reglas, items = [], noDisponibles = [];
  const sinConfigurar = Object.entries(REGLAS_FASE2).filter(([id]) => !reglas[id]).map(([id, titulo]) => ({id, titulo}));
  const cartera = reglas.cartera_vencida;
  if (cartera.activa && ctx.economia) {
    // AUD-68: lo por decidir no es cartera vencida; con la misma mora se informa aparte en el detalle y en `por_decidir`.
    const x = await fila(c, `WITH s AS (${SALDOS_SQL}) SELECT count(*) FILTER (WHERE NOT por_decidir)::int AS cargos,
      count(DISTINCT customer_id) FILTER (WHERE NOT por_decidir)::int AS clientes,coalesce(sum(saldo) FILTER (WHERE NOT por_decidir),0)::numeric(14,2)::text AS monto,
      coalesce(sum(saldo) FILTER (WHERE NOT por_decidir),0)>=$4::numeric AS supera,count(*) FILTER (WHERE por_decidir)::int AS pd_cargos,
      coalesce(sum(saldo) FILTER (WHERE por_decidir),0)::numeric(14,2)::text AS pd_monto
      FROM s WHERE saldo>0 AND $2::date-due_date>=$3::int`, [ctx.lab, ctx.hoy, cartera.dias_minimos, String(cartera.monto_minimo)]);
    if (x.cargos > 0 && x.supera) {
      const aparte = x.pd_cargos ? ` · aparte, ${x.pd_cargos} orden(es) cancelada(s) · por decidir con esa mora ($${x.pd_monto}), fuera de la cartera vencida` : '';
      items.push({id: 'cartera_vencida', tipo: 'cartera_vencida', severidad: cartera.severidad, modulo: 'Finanzas', accion: 'Revisar cobranza', economico: true,
        titulo: `Cartera vencida con ${cartera.dias_minimos} días o más de mora`, monto: x.monto, conteo: x.cargos,
        detalle: `${x.cargos} cargo(s) de ${x.clientes} cliente(s) · umbral configurado: ${cartera.dias_minimos} días y $${cartera.monto_minimo}${aparte}`,
        por_decidir: {etiqueta: ETIQUETA_POR_DECIDIR, monto: x.pd_monto, cargos: x.pd_cargos},
        rango: rangoDe(cfg.rangos_cartera, cartera.dias_minimos)?.id ?? cfg.rangos_cartera[0].id});
    }
  }
  const inactivos = reglas.clientes_inactivos;
  if (inactivos.activa) {
    const rg = cfg.rangos_inactividad.find(x => x.id === inactivos.rango);
    const x = await fila(c, `WITH u AS (${ULTIMAS_SQL}) SELECT count(*)::int AS n FROM u
      WHERE ($2::date-(u.ultima AT TIME ZONE $3)::date)>=$4::int AND ($5::int IS NULL OR ($2::date-(u.ultima AT TIME ZONE $3)::date)<=$5::int)
        AND (u.primera AT TIME ZONE $3)::date<date_trunc('month',$2::date::timestamp)::date`, [ctx.lab, ctx.hoy, ctx.tz, rg.min, rg.max]);
    if (x.n > 0) items.push({id: 'clientes_inactivos', tipo: 'clientes_inactivos', severidad: inactivos.severidad, modulo: 'Clientes', accion: 'Ver inactivos',
      titulo: `${x.n} cliente(s) sin órdenes desde hace ${rg.etiqueta}`, conteo: x.n, detalle: 'Última orden registrada; excluye clientes nuevos del mes.', rango: rg.id});
  }
  const nuevos = reglas.clientes_nuevos;
  if (nuevos.activa) {
    const x = await fila(c, `WITH u AS (${ULTIMAS_SQL}) SELECT count(*)::int AS n FROM u
      WHERE (u.primera AT TIME ZONE $3)::date>=date_trunc('month',$2::date::timestamp)::date`, [ctx.lab, ctx.hoy, ctx.tz]);
    if (x.n > 0) items.push({id: 'clientes_nuevos', tipo: 'clientes_nuevos', severidad: nuevos.severidad, modulo: 'Clientes', accion: 'Seguimiento',
      titulo: `${x.n} cliente(s) nuevo(s) este mes`, conteo: x.n, detalle: 'Clientes cuya primera orden es de este mes.'});
  }
  const vencidas = reglas.ordenes_vencidas;
  if (vencidas.activa) {
    // Respuesta 18 del cuestionario (David 2026-10-22): con calendario laboral el vencimiento se cuenta en días hábiles
    // (al menos un día hábil después de la fecha compromiso); sin calendario se conserva «anterior a hoy».
    const calendario = await leerCalendarioPlazos(c, {labId: ctx.lab}, ctx.hoy);
    const x = {n: (await vencidasHabiles(c, ctx, calendario)).length};
    if (x.n > 0) items.push({id: 'ordenes_vencidas', tipo: 'ordenes_vencidas', severidad: vencidas.severidad, modulo: 'Órdenes', accion: 'Ver órdenes',
      titulo: `${x.n} orden(es) con fecha compromiso vencida sin entregar`, conteo: x.n,
      detalle: 'Fecha compromiso vencida.'});
  }
  const porVencer = reglas.ordenes_por_vencer;
  if (porVencer?.activa) {
    const x = await fila(c, `SELECT count(*)::int AS n FROM order_admin oa WHERE ${POR_VENCER_SQL}`, [ctx.lab, ctx.hoy, porVencer.dias]);
    if (x.n > 0) items.push({id: 'ordenes_por_vencer', tipo: 'ordenes_por_vencer', severidad: porVencer.severidad, modulo: 'Órdenes', accion: 'Ver órdenes',
      titulo: `${x.n} orden(es) con fecha compromiso ${porVencer.dias ? `en los próximos ${porVencer.dias} día(s)` : 'hoy'} sin entregar`, conteo: x.n,
      detalle: `Fecha compromiso entre hoy y ${porVencer.dias} día(s) naturales · umbral configurado en Inteligencia.`});
  }
  const revisionVieja = reglas.ordenes_revision_vieja;
  if (revisionVieja?.activa) {
    if (ctx.diasPorAceptar == null) noDisponibles.push({id: 'ordenes_revision_vieja', titulo: REGLAS_FASE2.ordenes_revision_vieja, estado: 'configuracion_pendiente',
      detalle: 'Órdenes no tiene configurados los días en «Por aceptar» antes de avisar (ordenes.alertas).'});
    else {
      const x = await fila(c, `SELECT count(*)::int AS n FROM order_admin oa JOIN orders o ON (o.laboratory_id,o.id)=(oa.laboratory_id,oa.order_id) WHERE ${REVISION_VIEJA_SQL}`,
        [ctx.lab, ctx.hoy, ctx.tz, ctx.diasPorAceptar]);
      if (x.n > 0) items.push({id: 'ordenes_revision_vieja', tipo: 'ordenes_revision_vieja', severidad: revisionVieja.severidad, modulo: 'Órdenes', accion: 'Ver por aceptar',
        titulo: `${x.n} pedido(s) en revisión con ${ctx.diasPorAceptar} día(s) o más sin aceptar`, conteo: x.n,
        detalle: `Días desde el envío sin aceptar (límite: ${ctx.diasPorAceptar} día(s)).`});
    }
  }
  const faltantes = reglas.materiales_faltantes;
  if (faltantes.activa) {
    const x = await fila(c, `SELECT count(*)::int AS n,count(DISTINCT sr.order_id)::int AS ordenes,count(DISTINCT sr.sku_id)::int AS skus
      FROM stock_reservations sr JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(sr.laboratory_id,sr.order_id)
      WHERE sr.laboratory_id=$1 AND sr.status='faltante' AND oa.delivered_at IS NULL AND sr.sku_id<>ALL($2::uuid[])`, [ctx.lab, ocultosInventario(ctx)]);
    if (x.n > 0) items.push({id: 'materiales_faltantes', tipo: 'materiales_faltantes', severidad: faltantes.severidad, modulo: 'Inventarios', accion: 'Ver faltantes',
      titulo: `${x.skus} material(es) sin existencia para ${x.ordenes} orden(es)`, conteo: x.n, detalle: 'Reservas en estado faltante de órdenes no entregadas.'});
  }
  // Equipos: alertas que calcula el módulo Equipos (su API), clasificadas por su origen y tipo.
  if (reglas.equipos_falla?.activa || reglas.mantenimiento_vencido?.activa) {
    const al = await equiposAlertas(ctx);
    if (al.estado !== 'ok') {
      for (const id of ['equipos_falla', 'mantenimiento_vencido'].filter(x => reglas[x]?.activa)) noDisponibles.push({id, titulo: REGLAS_FASE2[id], estado: al.estado, detalle: al.detalle});
    } else {
      const fallas = al.datos.items.filter(esAlertaFalla), mttos = al.datos.items.filter(esAlertaMantenimiento);
      if (reglas.equipos_falla?.activa && fallas.length) {
        const bloqueos = fallas.filter(a => a.origin === 'bloqueo').length;
        items.push({id: 'equipos_falla', tipo: 'equipos_falla', severidad: reglas.equipos_falla.severidad, modulo: 'Equipos', accion: 'Ver equipos',
          titulo: `${distintos(fallas, 'equipment_id')} equipo(s) con falla abierta o bloqueados`, conteo: fallas.length,
          detalle: `${fallas.length - bloqueos} falla(s) o incidencia(s) abiertas · ${bloqueos} bloqueo(s) vigentes (alertas de Equipos)`});
      }
      if (reglas.mantenimiento_vencido?.activa && mttos.length) {
        items.push({id: 'mantenimiento_vencido', tipo: 'mantenimiento_vencido', severidad: reglas.mantenimiento_vencido.severidad, modulo: 'Equipos', accion: 'Ver mantenimiento',
          titulo: `${distintos(mttos, 'equipment_id')} equipo(s) con mantenimiento vencido`, conteo: mttos.length,
          detalle: 'Plan vencido por calendario o por uso al 100 % de su umbral (alertas de Equipos).'});
      }
    }
  }
  // Inventarios: puntos de reorden en estado crítico o de reorden según su propio cálculo.
  if (reglas.skus_reorden?.activa) {
    const ro = await inventarioReorden(ctx);
    if (ro.estado !== 'ok') noDisponibles.push({id: 'skus_reorden', titulo: REGLAS_FASE2.skus_reorden, estado: ro.estado, detalle: ro.detalle});
    else if (!ro.datos.configurado) noDisponibles.push({id: 'skus_reorden', titulo: REGLAS_FASE2.skus_reorden, estado: 'configuracion_pendiente',
      detalle: 'Inventarios no tiene configurada su política de reorden (inventario.reorden).'});
    else {
      const enAlerta = ro.datos.items.filter(esReordenAlerta);
      if (enAlerta.length) {
        const criticos = enAlerta.filter(x => x.status === 'critico').length;
        items.push({id: 'skus_reorden', tipo: 'skus_reorden', severidad: reglas.skus_reorden.severidad, modulo: 'Inventarios', accion: 'Ver reorden',
          titulo: `${distintos(enAlerta, 'sku_id')} SKU bajo punto de reorden`, conteo: enAlerta.length,
          detalle: `${criticos} punto(s) crítico(s) · ${enAlerta.length - criticos} en reorden (cálculo de Inventarios: existencia libre + pedido vs. mínimo)`});
      }
    }
  }
  // Inventarios: la necesidad (órdenes enviadas sin aprobar + faltantes) rebasa lo libre más lo pedido.
  if (reglas.material_por_faltar?.activa) {
    const pf = await inventarioPorFaltar(ctx);
    if (pf.estado !== 'ok') noDisponibles.push({id: 'material_por_faltar', titulo: REGLAS_FASE2.material_por_faltar, estado: pf.estado, detalle: pf.detalle});
    else if (pf.datos.items.length) {
      const folios = new Set(pf.datos.items.flatMap(x => x.folios));
      items.push({id: 'material_por_faltar', tipo: 'material_por_faltar', severidad: reglas.material_por_faltar.severidad, modulo: 'Inventarios', accion: 'Ver material por faltar',
        titulo: `${distintos(pf.datos.items, 'sku_id')} material(es) no alcanzan para ${folios.size} orden(es)`, conteo: pf.datos.items.length,
        detalle: 'Necesidad (órdenes enviadas sin aprobar + faltantes) mayor que lo libre más lo pedido en OC abiertas (cálculo de Inventarios).'});
    }
  }
  items.sort((a, b) => SEVERIDAD_ORDEN[a.severidad] - SEVERIDAD_ORDEN[b.severidad]);
  return {configurada: true, items, pendientes: ALERTAS_PENDIENTES, sin_configurar: sinConfigurar, no_disponibles: noDisponibles};
}

async function vencidasHabiles(c, ctx, calendario) {
  const rows = await filas(c, `SELECT committed_due_date::text AS compromiso FROM order_admin WHERE laboratory_id=$1 AND review_status='revisada_conforme'
    AND delivered_at IS NULL AND cancelled_at IS NULL AND committed_due_date<$2::date`, [ctx.lab, ctx.hoy]);
  return calendario ? rows.filter(r => diasHabilesAtrasoCaptura({vencimiento: r.compromiso, hoy: ctx.hoy, calendar: calendario}) > 0) : rows;
}
export const TIPOS_ALERTA = ['cartera_vencida', 'clientes_inactivos', 'clientes_nuevos', 'ordenes_vencidas', 'materiales_faltantes', 'equipos_falla',
  'mantenimiento_vencido', 'skus_reorden', 'material_por_faltar', 'ordenes_por_vencer', 'ordenes_revision_vieja'];
// Lectura de un módulo para el detalle de una alerta: sin acceso o sin configuración se responde como el módulo dueño.
function exigirLectura(res, modulo) {
  if (res.estado === 'restringido') fail(403, 'NO_AUTORIZADO', `requiere permiso de lectura de ${modulo}`);
  if (res.estado === 'configuracion_pendiente') fail(409, 'CONFIGURACION_PENDIENTE', res.detalle ?? `${modulo} sin configuración`);
  if (res.estado !== 'ok') fail(503, 'FUENTE_NO_DISPONIBLE', `${modulo} no respondió (${res.detalle ?? 'sin detalle'})`);
  return res.datos;
}
// Una lista de detalle se entrega hasta TOPE_FILAS; `registros` dice cuántos hay en total, para no presentar un recorte como completo.
const acotar = rows => ({items: rows.slice(0, TOPE_FILAS), registros: rows.length, truncado: rows.length > TOPE_FILAS});
// Lo mismo cuando la consulta ya viene acotada (LIMIT) y trae el total de la lista en `registros`.
const acotada = rows => ({items: rows.map(({registros: _r, ...x}) => x), registros: rows[0]?.registros ?? 0, truncado: (rows[0]?.registros ?? 0) > rows.length});
// Detalle de una alerta (hoja lateral). Sin datos del paciente; los importes solo con permiso de economía.
export async function detalleAlerta(c, ctx, tipo, rangoId) {
  const cfg = ctx.alertasCfg;
  if (!cfg && ['cartera_vencida', 'clientes_inactivos'].includes(tipo)) fail(409, 'CONFIGURACION_PENDIENTE', 'el laboratorio no ha configurado inteligencia.alertas');
  if (tipo === 'cartera_vencida') {
    // Hoja «Antigüedad de mora». AUD-68: los cargos por decidir no van en los rangos de mora; se informan aparte (`por_decidir`).
    const todas = await filas(c, `WITH s AS (${SALDOS_SQL}) SELECT s.folio,s.saldo::numeric(14,2)::text AS saldo,s.due_date::text AS vence,($2::date-s.due_date) AS dias,
      cu.display_name AS cliente,cu.kind AS tipo_cliente,oa.folio AS orden,s.por_decidir FROM s JOIN customers cu ON (cu.laboratory_id,cu.id)=($1,s.customer_id)
      LEFT JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=($1,s.order_id) WHERE s.saldo>0 AND s.due_date<$2::date ORDER BY dias DESC,s.folio`, [ctx.lab, ctx.hoy]);
    const rows = todas.filter(x => !x.por_decidir).map(({por_decidir, ...x}) => x);
    const aparte = todas.filter(x => x.por_decidir).map(({por_decidir, ...x}) => x);
    const rangos = cfg.rangos_cartera.map(rg => ({...rg, conteo: rows.filter(x => enRango(x.dias, rg)).length}));
    const rg = rangos.find(x => x.id === rangoId) ?? rangos.find(x => x.id === rangoDe(cfg.rangos_cartera, cfg.reglas.cartera_vencida.dias_minimos)?.id) ?? rangos[0];
    const lista = rows.filter(x => enRango(x.dias, rg));
    const suma = async v => (await fila(c, 'SELECT coalesce(sum(x::numeric),0)::numeric(14,2)::text AS t FROM unnest($1::text[]) x', [v])).t;
    const total = await suma(lista.map(x => x.saldo));
    const pd = {etiqueta: ETIQUETA_POR_DECIDIR, monto: await suma(aparte.map(x => x.saldo)), cargos: aparte.length, items: aparte.slice(0, TOPE_FILAS)};
    return {tipo, rangos, rango: rg.id, total, ...acotar(lista), por_decidir: pd,
      nota: `${pd.cargos ? `Aparte, fuera de los rangos de mora: ${pd.cargos} cargo(s) de órdenes canceladas · por decidir ($${pd.monto}); cobranza los decide en Finanzas › Antigüedad de saldos. `
        : ''}El estado de gestión de cobranza (seguimiento, promesa de pago) se conectará con el módulo Finanzas.`};
  }
  if (tipo === 'clientes_inactivos') {
    const ventanaDias = ctx.tablero?.ventana_clientes_activos_dias ?? null;
    // Histórico = ingreso neto de toda la vida del cliente con el cálculo único (AUD-25): sin las órdenes canceladas antes de
    // producción (la cancelada en producción cuenta, AUD-37).
    const rows = await filas(c, `WITH u AS (${ULTIMAS_SQL}),
      hist AS (SELECT customer_id,sum(importe) AS s FROM (${ingresoEn('NULL', 'NULL', '$3')}) m WHERE $5::boolean GROUP BY customer_id)
      SELECT cu.id,cu.display_name AS cliente,cu.kind AS tipo_cliente,cp.status AS estado,
      ${isoText('u.ultima')} AS ultima_orden_at,($2::date-(u.ultima AT TIME ZONE $3)::date) AS dias,u.total::int AS ordenes_total,
      (SELECT oa.folio FROM orders o JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(o.laboratory_id,o.id) WHERE o.laboratory_id=$1 AND o.customer_id=u.customer_id
        AND o.submitted_at IS NOT NULL AND oa.cancelled_at IS NULL
        ORDER BY o.submitted_at DESC LIMIT 1) AS ultima_orden,
      CASE WHEN $4::int IS NULL THEN NULL ELSE (SELECT count(*) FROM orders o JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(o.laboratory_id,o.id)
        WHERE o.laboratory_id=$1 AND o.customer_id=u.customer_id AND oa.cancelled_at IS NULL
        AND o.submitted_at>=(($2::date-($4::int-1))::timestamp AT TIME ZONE $3))::int END AS ordenes_ventana,
      CASE WHEN $5::boolean THEN coalesce(hist.s,0)::numeric(14,2)::text END AS historico
      FROM u JOIN customers cu ON (cu.laboratory_id,cu.id)=($1,u.customer_id) LEFT JOIN customer_profiles cp ON (cp.laboratory_id,cp.customer_id)=(cu.laboratory_id,cu.id)
      LEFT JOIN hist ON hist.customer_id=u.customer_id
      WHERE (u.primera AT TIME ZONE $3)::date<date_trunc('month',$2::date::timestamp)::date ORDER BY dias DESC,cu.display_name`,
    [ctx.lab, ctx.hoy, ctx.tz, ventanaDias, ctx.economia]);
    const rangos = cfg.rangos_inactividad.map(rg => ({...rg, conteo: rows.filter(x => enRango(x.dias, rg)).length}));
    const rg = rangos.find(x => x.id === rangoId) ?? rangos.find(x => x.id === cfg.reglas.clientes_inactivos.rango) ?? rangos[0];
    return {tipo, rangos, rango: rg.id, ventana_dias: ventanaDias, ...acotar(rows.filter(x => enRango(x.dias, rg))),
      nota: 'La acción comercial sugerida, el canal de adquisición y el responsable comercial no se registran aún (pendiente de Dentistas/CRM).'};
  }
  if (tipo === 'clientes_nuevos') {
    const rows = await filas(c, `WITH u AS (${ULTIMAS_SQL}), p AS (SELECT DISTINCT ON (o.customer_id) o.customer_id,o.id AS order_id,oa.folio,o.submitted_at,oa.amount
        FROM orders o JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(o.laboratory_id,o.id) WHERE o.laboratory_id=$1 AND o.customer_id IS NOT NULL
          AND o.submitted_at IS NOT NULL AND oa.cancelled_at IS NULL
        ORDER BY o.customer_id,o.submitted_at,o.id)
      SELECT cu.display_name AS cliente,cu.kind AS tipo_cliente,${isoText('cu.created_at')} AS alta,p.folio AS primera_orden,${isoText('p.submitted_at')} AS primera_orden_at,
        (SELECT string_agg(DISTINCT ci.category,', ') FROM works w JOIN work_versions wv ON (wv.laboratory_id,wv.work_id,wv.work_revision)=(w.laboratory_id,w.id,w.work_revision)
          JOIN catalog_items ci ON (ci.laboratory_id,ci.id)=(wv.laboratory_id,wv.catalog_item_id) WHERE w.laboratory_id=$1 AND w.order_id=p.order_id AND w.retired_at IS NULL) AS tipo_trabajo,
        CASE WHEN $4::boolean THEN p.amount::text END AS importe_primera
      FROM u JOIN p ON p.customer_id=u.customer_id JOIN customers cu ON (cu.laboratory_id,cu.id)=($1,u.customer_id)
      WHERE (u.primera AT TIME ZONE $3)::date>=date_trunc('month',$2::date::timestamp)::date ORDER BY p.submitted_at`, [ctx.lab, ctx.hoy, ctx.tz, ctx.economia]);
    return {tipo, items: rows, nota: 'El canal de adquisición y el responsable comercial no se registran aún (pendiente de Dentistas/CRM).'};
  }
  if (tipo === 'ordenes_vencidas') {
    const rows = await filas(c, `SELECT oa.folio,cu.display_name AS cliente,oa.priority AS prioridad,oa.committed_due_date::text AS compromiso,($2::date-oa.committed_due_date) AS dias_atraso,
      (SELECT count(*) FROM production_units pu WHERE pu.laboratory_id=oa.laboratory_id AND pu.order_id=oa.order_id AND pu.status IN ('en_flujo','lista'))::int AS up_pendientes,
      (SELECT string_agg(DISTINCT s.label,', ') FROM production_units pu JOIN stations s ON (s.laboratory_id,s.id)=(pu.laboratory_id,pu.station_id)
        WHERE pu.laboratory_id=oa.laboratory_id AND pu.order_id=oa.order_id AND pu.status IN ('en_flujo','lista')) AS estaciones
      FROM order_admin oa JOIN orders o ON (o.laboratory_id,o.id)=(oa.laboratory_id,oa.order_id) LEFT JOIN customers cu ON (cu.laboratory_id,cu.id)=(o.laboratory_id,o.customer_id)
      WHERE oa.laboratory_id=$1 AND oa.review_status='revisada_conforme' AND oa.delivered_at IS NULL AND oa.cancelled_at IS NULL AND oa.committed_due_date<$2::date
      ORDER BY oa.committed_due_date,oa.folio`, [ctx.lab, ctx.hoy]);
    // Respuesta 18 (David 2026-10-22): atraso en días hábiles del calendario del laboratorio; sin calendario, naturales.
    const calendario = await leerCalendarioPlazos(c, {labId: ctx.lab}, ctx.hoy);
    const items = calendario ? rows.map(r => ({...r, dias_atraso: diasHabilesAtrasoCaptura({vencimiento: r.compromiso, hoy: ctx.hoy, calendar: calendario})})).filter(r => r.dias_atraso > 0) : rows;
    return {tipo, ...acotar(items), atraso_habiles: Boolean(calendario)};
  }
  if (tipo === 'ordenes_por_vencer') {
    const regla = cfg?.reglas?.ordenes_por_vencer;
    if (!regla) fail(409, 'CONFIGURACION_PENDIENTE', 'la regla «Órdenes por vencer» no está configurada en inteligencia.alertas');
    const rows = await filas(c, `SELECT count(*) OVER ()::int AS registros,oa.folio,cu.display_name AS cliente,oa.priority AS prioridad,oa.committed_due_date::text AS compromiso,(oa.committed_due_date-$2::date) AS dias_restantes,
      (SELECT count(*) FROM production_units pu WHERE pu.laboratory_id=oa.laboratory_id AND pu.order_id=oa.order_id AND pu.status IN ('en_flujo','lista'))::int AS up_pendientes,
      (SELECT string_agg(DISTINCT s.label,', ') FROM production_units pu JOIN stations s ON (s.laboratory_id,s.id)=(pu.laboratory_id,pu.station_id)
        WHERE pu.laboratory_id=oa.laboratory_id AND pu.order_id=oa.order_id AND pu.status IN ('en_flujo','lista')) AS estaciones
      FROM order_admin oa JOIN orders o ON (o.laboratory_id,o.id)=(oa.laboratory_id,oa.order_id) LEFT JOIN customers cu ON (cu.laboratory_id,cu.id)=(o.laboratory_id,o.customer_id)
      WHERE ${POR_VENCER_SQL} ORDER BY oa.committed_due_date,oa.folio LIMIT ${TOPE_FILAS}`, [ctx.lab, ctx.hoy, regla.dias]);
    return {tipo, ...acotada(rows), dias: regla.dias};
  }
  if (tipo === 'ordenes_revision_vieja') {
    if (ctx.diasPorAceptar == null) fail(409, 'CONFIGURACION_PENDIENTE', 'Órdenes no tiene configurados los días en «Por aceptar» antes de avisar (ordenes.alertas)');
    const rows = await filas(c, `SELECT count(*) OVER ()::int AS registros,oa.folio,cu.display_name AS cliente,oa.priority AS prioridad,${isoText('o.submitted_at')} AS enviada,
      ($2::date-(o.submitted_at AT TIME ZONE $3)::date) AS dias_en_revision
      FROM order_admin oa JOIN orders o ON (o.laboratory_id,o.id)=(oa.laboratory_id,oa.order_id) LEFT JOIN customers cu ON (cu.laboratory_id,cu.id)=(o.laboratory_id,o.customer_id)
      WHERE ${REVISION_VIEJA_SQL} ORDER BY o.submitted_at,oa.folio LIMIT ${TOPE_FILAS}`, [ctx.lab, ctx.hoy, ctx.tz, ctx.diasPorAceptar]);
    return {tipo, ...acotada(rows), dias: ctx.diasPorAceptar};
  }
  if (tipo === 'materiales_faltantes') {
    const rows = await filas(c, `SELECT count(*) OVER ()::int AS registros,oa.folio,sk.code AS sku,sk.display_name AS material,(sr.quantity-sr.fulfilled)::text AS pendiente,sr.unit AS unidad,wh.display_name AS almacen
      FROM stock_reservations sr JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(sr.laboratory_id,sr.order_id)
      JOIN skus sk ON (sk.laboratory_id,sk.id)=(sr.laboratory_id,sr.sku_id) JOIN warehouses wh ON (wh.laboratory_id,wh.id)=(sr.laboratory_id,sr.warehouse_id)
      WHERE sr.laboratory_id=$1 AND sr.status='faltante' AND oa.delivered_at IS NULL AND sr.sku_id<>ALL($2::uuid[]) ORDER BY sk.code,oa.folio LIMIT ${TOPE_FILAS}`,
      [ctx.lab, ocultosInventario(ctx)]);
    return {tipo, ...acotada(rows)};
  }
  if (tipo === 'equipos_falla' || tipo === 'mantenimiento_vencido') {
    const datos = exigirLectura(await equiposAlertas(ctx), 'Equipos');
    const lista = datos.items.filter(tipo === 'equipos_falla' ? esAlertaFalla : esAlertaMantenimiento);
    return {tipo, items: lista.map(a => ({equipo: a.equipment_code, nombre: a.equipment_name, origen: a.origin, tipo_alerta: a.kind, nivel: a.level, fecha: a.date, texto: a.text,
      uso_pct: a.uso_pct ?? null})), nota: 'Alertas calculadas por Equipos (estado, calendario, uso y bloqueos); se gestionan en ese módulo.'};
  }
  if (tipo === 'skus_reorden') {
    const datos = exigirLectura(await inventarioReorden(ctx), 'Inventarios');
    if (!datos.configurado) fail(409, 'CONFIGURACION_PENDIENTE', 'Inventarios no tiene configurada su política de reorden');
    return {tipo, items: datos.items.filter(esReordenAlerta).map(x => ({sku: x.sku_code, material: x.sku_name, almacen: x.warehouse_name, estado: x.status, libre: x.l,
      minimo: x.min, maximo: x.max, pedido: x.on_order, sugerido: x.suggestion, unidad: x.unit, cobertura_dias: x.coverage_days, proveedor: x.default_supplier ?? null})),
    nota: 'Estado de reorden calculado por Inventarios; las solicitudes y compras se gestionan en ese módulo.'};
  }
  if (tipo === 'material_por_faltar') {
    const datos = exigirLectura(await inventarioPorFaltar(ctx), 'Inventarios');
    return {tipo, items: datos.items.map(x => ({sku: x.sku_code, material: x.sku_name, almacen: x.warehouse_name, necesidad: x.need, disponible: x.available,
      falta: x.missing, unidad: x.unit, folios: x.folios})),
    nota: 'Proyección sin fechas calculada por Inventarios: necesidad = órdenes enviadas sin aprobar (con pedidos de Captura en revisión) + faltantes; disponible = libre + OC abiertas.'};
  }
  fail(400, 'DATOS_INVALIDOS', 'tipo de alerta desconocido');
}

// ── Producción ────────────────────────────────────────────────────────────────────────────────────
export const PRIMERA_CALIDAD_SQL = `(SELECT e.unit_id,min(e.at) AS t FROM production_unit_events e JOIN stations s ON (s.laboratory_id,s.id)=(e.laboratory_id,e.to_station_id)
  WHERE e.laboratory_id=$1 AND e.type='entrada' AND s.kind='calidad' GROUP BY e.unit_id) f`;
export async function kpisProduccion(c, ctx, w) {
  const rec = await dosVentanas(c, ctx, w, {desde: 'orders o JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(o.laboratory_id,o.id)',
    col: 'o.submitted_at', donde: 'o.laboratory_id=$1 AND oa.cancelled_at IS NULL'});
  const prod = await dosVentanas(c, ctx, w, {desde: PRIMERA_CALIDAD_SQL, col: 'f.t'});
  const lib = await dosVentanas(c, ctx, w, {desde: 'quality_inspections qi', col: 'qi.at', agg: 'count(DISTINCT qi.unit_id) %F', donde: "qi.laboratory_id=$1 AND qi.outcome='aprobada'"});
  const ent = await dosVentanas(c, ctx, w, {desde: 'order_admin oa', col: 'oa.delivered_at', donde: 'oa.laboratory_id=$1'});
  const dia = await fila(c, 'SELECT round($1::numeric/$3::numeric,2)::text AS v,round($2::numeric/$3::numeric,2)::text AS p', [ent.v, ent.p, w.dias]);
  const ciclo = await dosVentanas(c, ctx, w, {desde: 'order_admin oa JOIN orders o ON (o.laboratory_id,o.id)=(oa.laboratory_id,oa.order_id)', col: 'oa.delivered_at',
    agg: 'round(avg(extract(epoch FROM oa.delivered_at-o.submitted_at)/86400) %F,1)', donde: 'oa.laboratory_id=$1'});
  return [
    r('produccion.ot_recibidas', rec.v, rec.p, {cobertura: 'Todas las órdenes enviadas en el periodo'}),
    r('produccion.up_producidas', prod.v, prod.p, {cobertura: 'UP con evento de entrada a la estación de Calidad'}),
    r('produccion.up_liberadas', lib.v, lib.p, {cobertura: 'Inspecciones aprobadas registradas'}),
    r('produccion.ot_entregadas', ent.v, ent.p, {cobertura: 'Entregas completas registradas'}),
    r('produccion.entregas_por_dia', dia.v, dia.p, {cobertura: `${ent.v} órdenes entregadas ÷ ${w.dias} día(s)`}),
    r('produccion.ciclo_promedio', ciclo.v, ciclo.p, {cobertura: `n = ${ent.v} órdenes entregadas`, sin_datos: 'Sin órdenes entregadas en el periodo.'}),
  ];
}
export async function embudoProduccion(c, ctx, w) {
  const inc = await dosVentanas(c, ctx, w, {desde: 'production_units pu', col: 'pu.created_at', donde: 'pu.laboratory_id=$1'});
  const prod = await dosVentanas(c, ctx, w, {desde: PRIMERA_CALIDAD_SQL, col: 'f.t'});
  const lib = await dosVentanas(c, ctx, w, {desde: 'quality_inspections qi', col: 'qi.at', agg: 'count(DISTINCT qi.unit_id) %F', donde: "qi.laboratory_id=$1 AND qi.outcome='aprobada'"});
  const ent = await dosVentanas(c, ctx, w, {desde: 'production_units pu', col: 'pu.delivered_at', donde: 'pu.laboratory_id=$1'});
  return [
    {etapa: 'Incorporadas', valor: inc.v, concepto: 'UP creadas al incorporar trabajos'},
    {etapa: 'Producidas', valor: prod.v, concepto: 'UP que llegaron a Calidad'},
    {etapa: 'Liberadas', valor: lib.v, concepto: 'UP con inspección aprobada'},
    {etapa: 'Entregadas', valor: ent.v, concepto: 'UP entregadas al cliente'},
  ];
}

// ── Calidad ───────────────────────────────────────────────────────────────────────────────────────
// Filtro opcional por línea de producción (código) para Productividad.
async function fpyPar(c, ctx, w, linea = null) {
  return fila(c, `SELECT
    CASE WHEN count(*) FILTER (WHERE qi.at>=$2::timestamptz AND qi.at<$3::timestamptz)>0 THEN round(100.0*count(*) FILTER (WHERE qi.at>=$2::timestamptz AND qi.at<$3::timestamptz AND qi.outcome='aprobada')
      /count(*) FILTER (WHERE qi.at>=$2::timestamptz AND qi.at<$3::timestamptz),1)::text END AS v,
    CASE WHEN count(*) FILTER (WHERE qi.at>=$4::timestamptz AND qi.at<$5::timestamptz)>0 THEN round(100.0*count(*) FILTER (WHERE qi.at>=$4::timestamptz AND qi.at<$5::timestamptz AND qi.outcome='aprobada')
      /count(*) FILTER (WHERE qi.at>=$4::timestamptz AND qi.at<$5::timestamptz),1)::text END AS p,
    count(*) FILTER (WHERE qi.at>=$2::timestamptz AND qi.at<$3::timestamptz)::int AS n
    FROM quality_inspections qi JOIN production_units pu ON (pu.laboratory_id,pu.id)=(qi.laboratory_id,qi.unit_id)
    JOIN production_lines pl ON (pl.laboratory_id,pl.id)=(pu.laboratory_id,pu.line_id)
    WHERE qi.laboratory_id=$1 AND qi.attempt=1 AND qi.at>=$4::timestamptz AND qi.at<$3::timestamptz AND ($6::text IS NULL OR pl.code=$6)`,
  [ctx.lab, w.ini, w.fin, w.pini, w.pfin, linea]);
}
const UNIDAD_LINEA = `JOIN production_units pu ON (pu.laboratory_id,pu.id)=(%T.laboratory_id,%T.unit_id) JOIN production_lines pl ON (pl.laboratory_id,pl.id)=(pu.laboratory_id,pu.line_id)`;
export async function kpisCalidad(c, ctx, w, {linea = null, estacion = null} = {}) {
  const fpy = await fpyPar(c, ctx, w, linea);
  const nc = await dosVentanas(c, ctx, w, {desde: `nonconformities x ${UNIDAD_LINEA.replaceAll('%T', 'x')} JOIN stations s ON (s.laboratory_id,s.id)=(x.laboratory_id,x.station_id)`,
    col: 'x.created_at', donde: 'x.laboratory_id=$1 AND ($6::text IS NULL OR pl.code=$6) AND ($7::text IS NULL OR s.code=$7)', args: [linea, estacion]});
  const rt = await dosVentanas(c, ctx, w, {desde: `reworks rw ${UNIDAD_LINEA.replaceAll('%T', 'rw')} JOIN stations s ON (s.laboratory_id,s.id)=(rw.laboratory_id,rw.station_id)`,
    col: 'rw.created_at', donde: 'rw.laboratory_id=$1 AND ($6::text IS NULL OR pl.code=$6) AND ($7::text IS NULL OR s.code=$7)', args: [linea, estacion]});
  const insp = await dosVentanas(c, ctx, w, {desde: `quality_inspections qi ${UNIDAD_LINEA.replaceAll('%T', 'qi')}`, col: 'qi.at',
    agg: 'count(DISTINCT qi.unit_id) %F', donde: 'qi.laboratory_id=$1 AND ($6::text IS NULL OR pl.code=$6)', args: [linea]});
  const tasa = await fila(c, `SELECT CASE WHEN $2::numeric>0 THEN round(100*$1::numeric/$2::numeric,1)::text END AS v,
    CASE WHEN $4::numeric>0 THEN round(100*$3::numeric/$4::numeric,1)::text END AS p`, [nc.v, insp.v, nc.p, insp.p]);
  const filtros = [linea ? `línea ${linea}` : null, estacion ? `estación ${estacion}` : null].filter(Boolean).join(' · ');
  return [
    r('calidad.fpy', fpy.v, fpy.p, {cobertura: `n = ${fpy.n} UP con primer intento de inspección`, sin_datos: 'Sin primeras inspecciones en el periodo.',
      nota: estacion ? 'El filtro de estación no aplica: el primer intento se mide en Calidad.' : 'Mide aprobación en el primer intento; no la ausencia total de observaciones.'}),
    r('calidad.nc', nc.v, nc.p, {cobertura: filtros ? `Filtrado por ${filtros} (estación donde se detectó)` : 'No conformidades registradas (estación donde se detectó)'}),
    r('calidad.retrabajos', rt.v, rt.p, {cobertura: filtros ? `Filtrado por ${filtros} (estación a la que regresó)` : 'Retrabajos registrados', nota: 'Detección ≠ causa; regreso ≠ retrabajo.'}),
    r('calidad.tasa_nc', tasa.v, tasa.p, {cobertura: `${nc.v} NC ÷ ${insp.v} UP inspeccionadas`, sin_datos: 'Sin UP inspeccionadas en el periodo.'}),
  ];
}
export async function tendenciaCalidad(c, ctx, semanas = 8) {
  if (!ctx.inicioSemana) return null;
  return filas(c, `WITH b AS (SELECT (clock_timestamp() AT TIME ZONE $2)::date AS hoy), s AS (SELECT b.hoy-((extract(isodow FROM b.hoy)::int-$3::int+7)%7) AS ini FROM b),
    w AS (SELECT (s.ini-7*g)::date AS inicio FROM s,generate_series(0,$4::int-1) g),
    m AS (SELECT w.inicio,(w.inicio::timestamp AT TIME ZONE $2) AS a,((w.inicio+7)::timestamp AT TIME ZONE $2) AS z FROM w)
    SELECT m.inicio::text AS inicio,(m.inicio+6)::text AS fin,m.inicio=(SELECT ini FROM s) AS en_curso,
      (SELECT count(*) FROM quality_inspections qi WHERE qi.laboratory_id=$1 AND qi.attempt=1 AND qi.at>=m.a AND qi.at<m.z)::int AS primeras,
      (SELECT CASE WHEN count(*)>0 THEN round(100.0*count(*) FILTER (WHERE qi.outcome='aprobada')/count(*),1)::text END FROM quality_inspections qi
        WHERE qi.laboratory_id=$1 AND qi.attempt=1 AND qi.at>=m.a AND qi.at<m.z) AS fpy,
      (SELECT count(*) FROM nonconformities x WHERE x.laboratory_id=$1 AND x.created_at>=m.a AND x.created_at<m.z)::int AS nc
    FROM m ORDER BY m.inicio`, [ctx.lab, ctx.tz, ctx.inicioSemana, semanas]);
}
export async function calidadPorLinea(c, ctx, w, linea = null) {
  return filas(c, `SELECT pl.code AS linea,pl.label,
    (SELECT count(DISTINCT qi.unit_id) FROM quality_inspections qi JOIN production_units pu ON (pu.laboratory_id,pu.id)=(qi.laboratory_id,qi.unit_id)
      WHERE qi.laboratory_id=$1 AND pu.line_id=pl.id AND qi.at>=$2::timestamptz AND qi.at<$3::timestamptz)::int AS inspeccionadas,
    (SELECT count(*) FROM nonconformities x JOIN production_units pu ON (pu.laboratory_id,pu.id)=(x.laboratory_id,x.unit_id)
      WHERE x.laboratory_id=$1 AND pu.line_id=pl.id AND x.created_at>=$2::timestamptz AND x.created_at<$3::timestamptz)::int AS nc,
    (SELECT count(*) FROM reworks rw JOIN production_units pu ON (pu.laboratory_id,pu.id)=(rw.laboratory_id,rw.unit_id)
      WHERE rw.laboratory_id=$1 AND pu.line_id=pl.id AND rw.created_at>=$2::timestamptz AND rw.created_at<$3::timestamptz)::int AS retrabajos
    FROM production_lines pl WHERE pl.laboratory_id=$1 AND ($4::text IS NULL OR pl.code=$4) ORDER BY pl.code`, [ctx.lab, w.ini, w.fin, linea])
    .then(async rows => {
      for (const x of rows) {
        const t = await fila(c, `SELECT CASE WHEN $1::int>0 THEN round(100.0*$2::int/$1::int,1)::text END AS tasa_nc,
          CASE WHEN $1::int>0 THEN round(100.0*$3::int/$1::int,1)::text END AS tasa_retrabajo`, [x.inspeccionadas, x.nc, x.retrabajos]);
        Object.assign(x, t);
      }
      return rows;
    });
}
export async function ncPorSeveridad(c, ctx, w) {
  return filas(c, `SELECT x.severity AS severidad,count(*)::int AS total,count(*) FILTER (WHERE x.status<>'cerrada')::int AS abiertas
    FROM nonconformities x WHERE x.laboratory_id=$1 AND x.created_at>=$2::timestamptz AND x.created_at<$3::timestamptz GROUP BY x.severity
    ORDER BY CASE x.severity WHEN 'critica' THEN 0 WHEN 'mayor' THEN 1 ELSE 2 END`, [ctx.lab, w.ini, w.fin]);
}

// ── Productividad (por estación; por persona depende de Destajo) ──────────────────────────────────
// Visita a una estación = salida del nodo + su entrada previa (+ inicio, si se registró): tiempo en estación y tiempo
// desde el inicio registrado. Sin inicio registrado, el tiempo en estación incluye la espera.
export const VISITAS_SQL = `WITH sal AS (SELECT e.unit_id,e.seq,e.at,e.from_station_id,e.technician_staff_id FROM production_unit_events e
    JOIN production_units pu ON (pu.laboratory_id,pu.id)=(e.laboratory_id,e.unit_id) JOIN production_lines pl ON (pl.laboratory_id,pl.id)=(pu.laboratory_id,pu.line_id)
    WHERE e.laboratory_id=$1 AND e.type='salida' AND e.at>=$2::timestamptz AND e.at<$3::timestamptz AND ($4::text IS NULL OR pl.code=$4)),
  v AS (SELECT sal.*,ent.at AS entrada_at,ini.at AS inicio_at FROM sal
    LEFT JOIN LATERAL (SELECT x.at,x.seq FROM production_unit_events x WHERE x.laboratory_id=$1 AND x.unit_id=sal.unit_id AND x.type='entrada' AND x.seq<sal.seq
      ORDER BY x.seq DESC LIMIT 1) ent ON true
    LEFT JOIN LATERAL (SELECT x.at FROM production_unit_events x WHERE x.laboratory_id=$1 AND x.unit_id=sal.unit_id AND x.type='inicio' AND x.seq<sal.seq
      AND x.seq>coalesce(ent.seq,0) ORDER BY x.seq DESC LIMIT 1) ini ON true)`;
export async function kpisProductividad(c, ctx, w, {linea = null, estacion = null} = {}) {
  const pasos = await dosVentanas(c, ctx, w, {desde: `production_unit_events e JOIN production_units pu ON (pu.laboratory_id,pu.id)=(e.laboratory_id,e.unit_id)
      JOIN production_lines pl ON (pl.laboratory_id,pl.id)=(pu.laboratory_id,pu.line_id) JOIN stations s ON (s.laboratory_id,s.id)=(e.laboratory_id,e.from_station_id)`,
  col: 'e.at', donde: "e.laboratory_id=$1 AND e.type='salida' AND ($6::text IS NULL OR pl.code=$6) AND ($7::text IS NULL OR s.code=$7)", args: [linea, estacion]});
  const cal = await kpisCalidad(c, ctx, w, {linea, estacion});
  const d = await conteosDestajo(c, ctx, w, {estacion, linea});
  return [
    r('productividad.pasos_completados', pasos.v, pasos.p, {cobertura: 'Salidas de estación registradas en el tablero'}),
    r('productividad.participaciones', d.v, d.p, {cobertura: `${d.con_tiempo} con tiempo registrado · ${d.anuladas} anulada(s) excluida(s)`}),
    r('productividad.personas_activas', d.personas, d.personas_p, {cobertura: 'Personas con participaciones (Destajo)'}),
    cal.find(x => x.id === 'calidad.fpy'),
    cal.find(x => x.id === 'calidad.retrabajos'),
    await consumoMaterial(c, ctx, w, {linea, estacion}),
  ];
}
// Estado de un indicador que depende de la lectura de otro módulo (sin acceso, sin configuración o sin respuesta).
const ESTADO_FUENTE = {restringido: 'restringido', configuracion_pendiente: 'configuracion_pendiente', error: 'sin_datos'};
const desdeFuente = (id, res, modulo) => r(id, null, undefined, {estado: ESTADO_FUENTE[res.estado] ?? 'sin_datos',
  detalle_estado: res.estado === 'restringido' ? `Requiere permiso de lectura de ${modulo}.` : res.estado === 'configuracion_pendiente'
    ? `${modulo}: ${res.detalle ?? 'configuración pendiente'}` : `${modulo} no respondió (${res.detalle ?? 'sin detalle'}).`});
const sumaTexto = async (c, valores) => (await fila(c, 'SELECT coalesce(sum(x::numeric),0)::numeric(14,2)::text AS t FROM unnest($1::text[]) x', [valores])).t;
// Costo neto de consumo del periodo según el reporte de Inventarios (su valuación y su definición de consumo neto).
async function consumoPeriodo(c, ctx, desde, hasta) {
  const res = await inventarioReportes(ctx, {desde, hasta});
  if (res.estado !== 'ok') return {res};
  if (res.datos.costs?.pending) return {res: {estado: 'configuracion_pendiente', detalle: 'sin método de costeo (inventario.costeo)'}};
  return {res, consumo: await sumaTexto(c, (res.datos.consumo_por_articulo ?? []).map(x => x.valor).filter(v => v !== null && v !== undefined)),
    valor: res.datos.valor ?? null, articulos: (res.datos.consumo_por_articulo ?? []).length};
}
async function consumoMaterial(c, ctx, w, {linea = null, estacion = null} = {}) {
  const id = 'productividad.consumo_material';
  if (!ctx.costos) return r(id, null, undefined);
  if (linea || estacion) return r(id, null, undefined, {estado: 'sin_datos', detalle_estado: 'Inventarios no desglosa el costo de consumo por línea o estación; quita los filtros para verlo.'});
  const [act, ant] = [await consumoPeriodo(c, ctx, w.desde, w.hasta), await consumoPeriodo(c, ctx, w.pdesde, w.phasta)];
  if (act.consumo === undefined) return desdeFuente(id, act.res, 'Inventarios');
  return r(id, act.consumo, ant.consumo, {cobertura: `${act.articulos} artículo(s) con consumo · reporte de Inventarios`});
}
export async function productividadPorEstacion(c, ctx, w, {linea = null} = {}) {
  const rows = await filas(c, `${VISITAS_SQL}
    SELECT s.code AS estacion,s.label,s.kind,s.ordinal,s.active,count(v.unit_id)::int AS pasos,count(DISTINCT v.unit_id)::int AS ups,
      round(avg(extract(epoch FROM v.at-v.entrada_at))/3600,2)::text AS horas_estacion,
      round(avg(extract(epoch FROM v.at-v.inicio_at)) FILTER (WHERE v.inicio_at IS NOT NULL)/3600,2)::text AS horas_desde_inicio,
      count(v.unit_id) FILTER (WHERE v.inicio_at IS NOT NULL)::int AS con_inicio,
      count(v.unit_id) FILTER (WHERE v.technician_staff_id IS NOT NULL)::int AS con_tecnico,
      (SELECT count(*) FROM nonconformities x JOIN production_units pu ON (pu.laboratory_id,pu.id)=(x.laboratory_id,x.unit_id)
        JOIN production_lines pl ON (pl.laboratory_id,pl.id)=(pu.laboratory_id,pu.line_id)
        WHERE x.laboratory_id=$1 AND x.station_id=s.id AND x.created_at>=$2::timestamptz AND x.created_at<$3::timestamptz AND ($4::text IS NULL OR pl.code=$4))::int AS nc_detectadas,
      (SELECT count(*) FROM reworks rw JOIN production_units pu ON (pu.laboratory_id,pu.id)=(rw.laboratory_id,rw.unit_id)
        JOIN production_lines pl ON (pl.laboratory_id,pl.id)=(pu.laboratory_id,pu.line_id)
        WHERE rw.laboratory_id=$1 AND rw.station_id=s.id AND rw.created_at>=$2::timestamptz AND rw.created_at<$3::timestamptz AND ($4::text IS NULL OR pl.code=$4))::int AS retrabajos
    FROM stations s LEFT JOIN v ON v.from_station_id=s.id WHERE s.laboratory_id=$1
    GROUP BY s.id,s.code,s.label,s.kind,s.ordinal,s.active ORDER BY s.ordinal,s.code`, [ctx.lab, w.ini, w.fin, linea]);
  const minima = ctx.tablero?.muestra_minima ?? null;
  return rows.filter(x => x.active || x.pasos > 0 || x.nc_detectadas > 0 || x.retrabajos > 0)
    .map(x => ({...x, muestra_suficiente: minima === null ? null : x.pasos >= minima}));
}
export async function regresosPorTipo(c, ctx, w, linea = null) {
  return filas(c, `SELECT e.return_type AS tipo,count(*)::int AS n FROM production_unit_events e JOIN production_units pu ON (pu.laboratory_id,pu.id)=(e.laboratory_id,e.unit_id)
    JOIN production_lines pl ON (pl.laboratory_id,pl.id)=(pu.laboratory_id,pu.line_id)
    WHERE e.laboratory_id=$1 AND e.type='regreso' AND e.at>=$2::timestamptz AND e.at<$3::timestamptz AND ($4::text IS NULL OR pl.code=$4) GROUP BY e.return_type ORDER BY 1`,
  [ctx.lab, w.ini, w.fin, linea]);
}
// Advertencias de interpretación generadas con los datos del periodo (no son rankings).
export function advertenciasProductividad(ctx, estaciones, regresos, ncDeteccion) {
  const adv = [];
  const minima = ctx.tablero?.muestra_minima ?? null;
  if (minima === null) adv.push({id: 'muestra', tipo: 'muestra', titulo: 'Muestra mínima no configurada',
    detalle: 'Sin `muestra_minima` en la configuración de Inteligencia no se publican destacados (más/menos productiva).'});
  else {
    const bajas = estaciones.filter(e => e.pasos > 0 && e.pasos < minima);
    if (bajas.length) adv.push({id: 'muestra', tipo: 'muestra', titulo: 'Muestra insuficiente para comparar',
      detalle: `${bajas.map(e => `${e.label} (${e.pasos})`).join(', ')} no alcanzan ${minima} pasos en el periodo: se muestran como referencia, no como posición.`});
  }
  const calidad = ncDeteccion.calidad ?? 0, otras = ncDeteccion.otras ?? 0;
  adv.push({id: 'deteccion-causa', tipo: 'deteccion-causa', titulo: 'Detección de NC ≠ causa confirmada',
    detalle: `${calidad} NC se detectaron en Calidad y ${otras} en otras estaciones. El registro de NC guarda la estación donde se detectó; la estación de origen confirmada aún no se captura, así que no se atribuye causa.`});
  const total = regresos.reduce((a, x) => a + x.n, 0);
  if (total) {
    const desc = {'retorno-operativo': 'retorno operativo', retrabajo: 'retrabajo', 'correccion-ubicacion': 'corrección de ubicación', 'movimiento-excepcional': 'movimiento excepcional'};
    adv.push({id: 'regreso-retrabajo', tipo: 'regreso-retrabajo', titulo: 'Regreso a estación ≠ retrabajo',
      detalle: `${total} regreso(s) en el periodo: ${regresos.map(x => `${desc[x.tipo] ?? x.tipo} ${x.n}`).join(', ')}. Solo los de tipo retrabajo cuentan como retrabajo.`});
  }
  const pasos = estaciones.reduce((a, e) => a + e.pasos, 0), conInicio = estaciones.reduce((a, e) => a + e.con_inicio, 0);
  if (pasos) adv.push({id: 'tiempo', tipo: 'tiempo', titulo: 'Tiempo en estación ≠ tiempo trabajado',
    detalle: `${pasos - conInicio} de ${pasos} pasos no tienen registro de inicio: su tiempo en estación incluye la espera. El tiempo trabajado solo se mide desde el inicio registrado.`});
  adv.push({id: 'personas', tipo: 'contexto', titulo: 'Por persona: contexto, no ranking',
    detalle: 'Las participaciones por persona vienen de Destajo (una persona por participación). El rendimiento a primera pasada de las UP en que participó alguien no implica que causara un defecto, y solo se compara entre personas con muestra suficiente.'});
  return adv;
}

// ── Rentabilidad (económico) ──────────────────────────────────────────────────────────────────────
export async function kpisRentabilidad(c, ctx, w) {
  if (!ctx.economia) return ['rentabilidad.ingreso_cargado', 'rentabilidad.costo_directo', 'rentabilidad.margen_contribucion', 'rentabilidad.margen_pct'].map(id => r(id, null, undefined));
  // Ventana actual ($2..$3) y anterior ($4..$5), ambas en fechas del laboratorio ($6 = zona) para cargos y notas (AUD-25). AUD-71:
  // los movimientos de las decisiones «se cobra» (y de sus reversiones) no son cargos ni notas: se cuentan aparte en la cobertura.
  const x = await fila(c, `WITH m AS (${ingresoEn('$2', '$3', '$6')}), p AS (${ingresoEn('$4', '$5', '$6')}) SELECT
    coalesce((SELECT sum(importe) FROM m),0)::numeric(14,2)::text AS v,coalesce((SELECT sum(importe) FROM p),0)::numeric(14,2)::text AS p,
    (SELECT count(*) FROM m WHERE es_cargo=1)::int AS n,(SELECT count(*) FROM m WHERE es_cargo=0 AND kind<>'${KIND_SE_COBRA}')::int AS nc,
    (SELECT count(*) FROM m WHERE kind='${KIND_SE_COBRA}')::int AS sc,coalesce((SELECT sum(importe) FROM m WHERE kind='${KIND_SE_COBRA}'),0)::numeric(14,2)::text AS sc_importe`,
  [ctx.lab, w.desde, w.hasta, w.pdesde, w.phasta, ctx.tz]);
  const k = notaCanceladas(await canceladasEn(c, ctx, w.desde, w.hasta));
  const seCobra = x.sc ? ` · ${ETIQUETA_SE_COBRA.toLowerCase()}: $${x.sc_importe} (${x.sc} movimiento(s))` : '';
  return [
    r('rentabilidad.ingreso_cargado', x.v, x.p, {cobertura: `${x.n} cargo(s) y ${x.nc} nota(s) de crédito en el periodo${seCobra}`,
      nota: `Cargos por su fecha de emisión y notas de crédito en su propia fecha. Las órdenes canceladas antes de producción no cuentan en ningún periodo; las canceladas en producción cuentan por lo que no se acredite. Lo que cobranza decide cobrar de una cancelada antes de producción cuenta desde el día de la decisión, aparte («${ETIQUETA_SE_COBRA.toLowerCase()}»), y una reversión lo resta desde la suya; ahí mismo, una nota de crédito posterior a la decisión resta en su fecha y un pago revertido después suma en la suya.${k ? ` ${k}` : ''}`}),
    ...(await kpisCostoDirecto(c, ctx, w)),
  ];
}
// El margen mezcla ventas y costos: exige economía, costos de inventario (con método de costeo) y nómina.
const verMargen = ctx => Boolean(ctx.economia && ctx.rent?.material && ctx.rent?.mano_obra);
// Costo directo y margen de contribución del periodo: el cálculo de Finanzas (dominio/rentabilidad.js) sobre las órdenes
// cuyo cargo se emitió en la ventana (sin las canceladas antes de producción y con las canceladas en producción, AUD-37; su
// ingreso resta las notas de crédito del periodo, AUD-25). El costo de las canceladas que salen de ventas no entra aquí: se
// muestra aparte (AUD-38). Solo
// cuentan las órdenes con costos completos (material con costo y mano de obra de destajo); la cobertura dice cuántas son. El
// margen mezcla ventas y costos: exige ambos permisos.
async function kpisCostoDirecto(c, ctx, w) {
  const ids = ['rentabilidad.costo_directo', 'rentabilidad.margen_contribucion', 'rentabilidad.margen_pct'];
  if (!ctx.rent.material || !ctx.rent.mano_obra) {
    const detalle = !ctx.rent.metodo && ctx.costos ? 'Configuración pendiente: método de costeo de Inventarios (inventario.costeo).'
      : 'Lo ve quien tiene «Pagos y costos» (lo asigna el administrador del laboratorio en Configuración).';
    return ids.map(id => r(id, null, undefined, {estado: !ctx.rent.metodo && ctx.costos ? 'configuracion_pendiente' : 'restringido', detalle_estado: detalle}));
  }
  const actual = await costoDirectoPeriodo(c, {lab: ctx.lab, tz: ctx.tz, desde: w.desde, hasta: w.hasta, vis: ctx.rent});
  const previo = await costoDirectoPeriodo(c, {lab: ctx.lab, tz: ctx.tz, desde: w.pdesde, hasta: w.phasta, vis: ctx.rent});
  const costo = async t => (t.con_margen ? (await fila(c, 'SELECT ($1::numeric+$2::numeric)::numeric(14,2)::text AS v', [t.material_con_margen, t.mano_obra_con_margen])).v : null);
  const extra = {cobertura: `${actual.con_margen} de ${actual.ordenes} orden(es) del periodo con costos completos`,
    nota: 'Material valorado con el método de costeo vigente + mano de obra de destajo (Finanzas · Rentabilidad). Sin indirectos ni prorrateos.',
    sin_datos: actual.ordenes ? 'Ninguna orden del periodo tiene todavía costos completos (material con costo y destajo calculado).' : undefined};
  return [
    r(ids[0], await costo(actual), previo.con_margen ? await costo(previo) : null, extra),
    r(ids[1], actual.con_margen ? actual.margen : null, previo.con_margen ? previo.margen : null, extra),
    r(ids[2], actual.margen_pct, previo.margen_pct, extra),
  ];
}
// Ingreso por sede: ingreso cargado neto (movimientos de ingreso, AUD-25) por la sede asignada a la orden al aprobarla; suma lo
// mismo que el KPI «ingreso cargado». AUD-71: lo decidido «se cobra» (y sus reversiones) va en su propio renglón, no en la sede de la
// orden cancelada; ahí `cargos` y `notas_credito` son null y `decisiones` cuenta sus movimientos.
export async function ingresoPorSede(c, ctx, w) {
  return filas(c, `WITH m AS (${ingresoEn('$2', '$3', '$4')})
    SELECT CASE WHEN m.kind='${KIND_SE_COBRA}' THEN 'cancelada_se_cobra' ELSE coalesce(si.code,CASE WHEN m.kind='nota_cargo' THEN 'notas_cargo' ELSE 'sin_sede' END) END AS id,
      CASE WHEN m.kind='${KIND_SE_COBRA}' THEN $5::text ELSE coalesce(si.display_name,CASE WHEN m.kind='nota_cargo' THEN 'Notas de cargo (sin orden)' ELSE 'Sin sede asignada' END) END AS etiqueta,
      sum(m.importe)::numeric(14,2)::text AS ingreso,
      CASE WHEN bool_and(m.kind='${KIND_SE_COBRA}') THEN NULL ELSE sum(m.es_cargo)::int END AS cargos,
      CASE WHEN bool_and(m.kind='${KIND_SE_COBRA}') THEN NULL ELSE count(*) FILTER (WHERE m.es_cargo=0)::int END AS notas_credito,
      CASE WHEN bool_and(m.kind='${KIND_SE_COBRA}') THEN count(*)::int END AS decisiones
    FROM m LEFT JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=($1,m.order_id) LEFT JOIN sites si ON (si.laboratory_id,si.id)=(oa.laboratory_id,oa.site_id)
    GROUP BY 1,2 ORDER BY sum(m.importe) DESC,1`, [ctx.lab, w.desde, w.hasta, ctx.tz, ETIQUETA_SE_COBRA]);
}
// Ingreso por línea: cada cargo de orden y cada nota de crédito sobre él (movimientos de ingreso, AUD-25) se reparten entre sus
// trabajos en proporción al importe de lista congelado al aprobar; los importes capturados manualmente (sin desglose) y las
// notas de cargo se informan aparte. AUD-71: lo decidido «se cobra» (y sus reversiones), también aparte, en su propio renglón; no se
// reparte entre los trabajos de la orden cancelada, y ahí `decisiones` cuenta sus movimientos (en los demás renglones es null). Suma lo mismo que el KPI «ingreso cargado» (salvo centavos del reparto).
export async function ingresoPorLinea(c, ctx, w) {
  return filas(c, `SELECT * FROM (WITH m AS (${ingresoEn('$2', '$3', '$4')}),
    l AS (SELECT opl.order_id,opl.line_amount,coalesce(pl.code,'sin_linea') AS code,coalesce(pl.label,'Sin línea asignada') AS label,
      sum(opl.line_amount) OVER (PARTITION BY opl.order_id) AS total_lineas
      FROM order_price_lines opl
      LEFT JOIN production_units pu ON (pu.laboratory_id,pu.work_id)=(opl.laboratory_id,opl.work_id)
      LEFT JOIN catalog_item_routing rt ON (rt.laboratory_id,rt.catalog_item_id)=(opl.laboratory_id,opl.catalog_item_id)
      LEFT JOIN production_lines pl ON (pl.laboratory_id,pl.id)=($1,coalesce(pu.line_id,rt.line_id))
      WHERE opl.laboratory_id=$1 AND opl.order_id IN (SELECT m.order_id FROM m WHERE m.kind='orden'))
    SELECT l.code AS id,l.label AS etiqueta,round(sum(m.importe*l.line_amount/l.total_lineas),2)::text AS ingreso,NULL::int AS decisiones
      FROM m JOIN l ON l.order_id=m.order_id WHERE m.kind='orden' AND l.total_lineas>0 GROUP BY l.code,l.label
    UNION ALL SELECT 'sin_desglose','Sin desglose (importe capturado manualmente)',sum(m.importe)::numeric(14,2)::text,NULL::int FROM m
      WHERE m.kind='orden' AND NOT EXISTS(SELECT 1 FROM order_price_lines opl WHERE opl.laboratory_id=$1 AND opl.order_id=m.order_id AND opl.line_amount>0)
      HAVING count(*)>0
    UNION ALL SELECT 'notas_cargo','Notas de cargo (sin orden)',sum(m.importe)::numeric(14,2)::text,NULL::int FROM m WHERE m.kind='nota_cargo' HAVING count(*)>0
    UNION ALL SELECT 'cancelada_se_cobra',$5::text,sum(m.importe)::numeric(14,2)::text,count(*)::int FROM m WHERE m.kind='${KIND_SE_COBRA}' HAVING count(*)>0) q
    ORDER BY q.ingreso::numeric DESC,q.id`, [ctx.lab, w.desde, w.hasta, ctx.tz, ETIQUETA_SE_COBRA]);
}

// ── Clientes ──────────────────────────────────────────────────────────────────────────────────────
export async function kpisClientes(c, ctx, w) {
  const out = [];
  const dias = ctx.tablero?.ventana_clientes_activos_dias;
  if (!dias) out.push(r('clientes.activos', null, undefined, {estado: 'configuracion_pendiente', detalle_estado: 'Configura la ventana de clientes activos (inteligencia.tablero).'}));
  else {
    const a = await fila(c, `WITH b AS (SELECT clock_timestamp() AS ahora,(clock_timestamp() AT TIME ZONE $2) AS ahora_l,(clock_timestamp() AT TIME ZONE $2)::date AS hoy),
      v AS (SELECT ((b.hoy-($3::int-1))::timestamp AT TIME ZONE $2) AS ini,b.ahora AS fin,(((b.hoy-($3::int-1))::timestamp-make_interval(days=>$3::int)) AT TIME ZONE $2) AS pini,
        ((b.ahora_l-make_interval(days=>$3::int)) AT TIME ZONE $2) AS pfin FROM b)
      SELECT count(DISTINCT o.customer_id) FILTER (WHERE o.submitted_at>=v.ini AND o.submitted_at<v.fin)::text AS v,
        count(DISTINCT o.customer_id) FILTER (WHERE o.submitted_at>=v.pini AND o.submitted_at<v.pfin)::text AS p,
        (SELECT count(*) FROM customers cu WHERE cu.laboratory_id=$1)::int AS total
      FROM v,orders o JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(o.laboratory_id,o.id)
      WHERE o.laboratory_id=$1 AND o.customer_id IS NOT NULL AND oa.cancelled_at IS NULL AND o.submitted_at>=v.pini`, [ctx.lab, ctx.tz, dias]);
    out.push(r('clientes.activos', a.v, a.p, {periodo: `Últimos ${dias} días`, comparador: `vs. ${dias} días previos`, cobertura: `De ${a.total} clientes registrados`}));
  }
  const n = await dosVentanas(c, ctx, w, {desde: `(SELECT o.customer_id,min(o.submitted_at) AS t FROM orders o
    JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(o.laboratory_id,o.id)
    WHERE o.laboratory_id=$1 AND o.customer_id IS NOT NULL AND o.submitted_at IS NOT NULL AND oa.cancelled_at IS NULL GROUP BY o.customer_id) f`, col: 'f.t'});
  out.push(r('clientes.nuevos', n.v, n.p, {cobertura: 'Primera orden registrada del cliente responsable'}));
  const ret = await fila(c, `WITH cw AS (SELECT DISTINCT o.customer_id,CASE WHEN o.submitted_at>=$2::timestamptz AND o.submitted_at<$3::timestamptz THEN 0
      WHEN o.submitted_at>=$4::timestamptz AND o.submitted_at<$5::timestamptz THEN 1 WHEN o.submitted_at>=$6::timestamptz AND o.submitted_at<$7::timestamptz THEN 2 END AS w
    FROM orders o JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(o.laboratory_id,o.id)
    WHERE o.laboratory_id=$1 AND o.customer_id IS NOT NULL AND oa.cancelled_at IS NULL
      AND o.submitted_at>=$6::timestamptz AND o.submitted_at<$3::timestamptz)
    SELECT n1,r0,n2,r1,CASE WHEN n1>0 THEN round(100.0*r0/n1,1)::text END AS v,CASE WHEN n2>0 THEN round(100.0*r1/n2,1)::text END AS p FROM (SELECT
      (SELECT count(*) FROM cw WHERE w=1)::int AS n1,(SELECT count(*) FROM cw a WHERE a.w=1 AND EXISTS(SELECT 1 FROM cw b WHERE b.w=0 AND b.customer_id=a.customer_id))::int AS r0,
      (SELECT count(*) FROM cw WHERE w=2)::int AS n2,(SELECT count(*) FROM cw a WHERE a.w=2 AND EXISTS(SELECT 1 FROM cw b WHERE b.w=1 AND b.customer_id=a.customer_id))::int AS r1) t`,
  [ctx.lab, w.ini, w.fin, w.pini, w.pfin, w.ppini, w.ppfin]);
  out.push(r('clientes.retencion', ret.v, ret.p, {cobertura: `${ret.r0} de ${ret.n1} clientes del periodo anterior`,
    sin_datos: 'Sin clientes con órdenes en el periodo anterior.', nota: 'Más significativa con periodos de 30 días o más.'}));
  if (ctx.economia) {
    // Sobre el ingreso cargado neto de cada cliente (cálculo único de ingreso neto, AUD-25), solo de los clientes con neto
    // positivo: ni el top ni el denominador cuentan a los de neto ≤ 0, y los negativos se nombran en la cobertura (R2).
    const conc = async (d, h) => (await fila(c, `WITH t AS (${netoClientesEn('$2', '$3', '$4')}),
      k AS (SELECT s,row_number() OVER (ORDER BY s DESC,customer_id) AS rn FROM t WHERE s>0)
      SELECT CASE WHEN sum(s)>0 THEN round(100*coalesce(sum(s) FILTER (WHERE rn<=5),0)/sum(s),1)::text END AS v,count(*)::int AS n,
        (SELECT count(*) FROM t WHERE s<0)::int AS negativos FROM k`, [ctx.lab, d, h, ctx.tz]));
    const cv = await conc(w.desde, w.hasta), cp = await conc(w.pdesde, w.phasta);
    const fuera = cv.negativos ? ` · fuera del cálculo: ${cv.negativos} cliente(s) con neto negativo (notas de crédito sobre cargos de periodos anteriores)` : '';
    out.push(r('clientes.concentracion_top5', cv.v, cp.v, {cobertura: `${cv.n} cliente(s) con ingreso cargado neto positivo en el periodo (cargos menos notas de crédito)${fuera}`,
      sin_datos: 'Sin ingreso cargado en el periodo.'}));
  } else out.push(r('clientes.concentracion_top5', null, undefined));
  return out;
}
export async function topClientes(c, ctx, w) {
  return filas(c, `WITH oc AS (SELECT o.customer_id,count(*) FILTER (WHERE o.submitted_at>=$2::timestamptz AND o.submitted_at<$3::timestamptz)::int AS ot_periodo,
      count(*)::int AS ot_total,max(o.submitted_at) AS ultima FROM orders o JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(o.laboratory_id,o.id)
      WHERE o.laboratory_id=$1 AND o.customer_id IS NOT NULL AND o.submitted_at IS NOT NULL AND oa.cancelled_at IS NULL GROUP BY o.customer_id),
    ch AS (SELECT customer_id,sum(importe) AS cargado FROM (${ingresoEn('$4', '$5', '$7')}) m WHERE $6::boolean GROUP BY customer_id),
    ve AS (SELECT s.customer_id,sum(s.saldo) AS vencido FROM (${SALDOS_SQL}) s WHERE $6::boolean AND s.saldo>0 AND s.due_date<$5::date AND NOT s.por_decidir
      GROUP BY s.customer_id)
    SELECT cu.id,cu.display_name AS cliente,cu.kind AS tipo_cliente,cp.status AS estado,oc.ot_periodo,oc.ot_total,${isoText('oc.ultima')} AS ultima_orden_at,
      CASE WHEN $6::boolean THEN coalesce(ch.cargado,0)::numeric(14,2)::text END AS ingreso_cargado,
      CASE WHEN $6::boolean THEN coalesce(ve.vencido,0)::numeric(14,2)::text END AS saldo_vencido
    FROM oc JOIN customers cu ON (cu.laboratory_id,cu.id)=($1,oc.customer_id) LEFT JOIN customer_profiles cp ON (cp.laboratory_id,cp.customer_id)=(cu.laboratory_id,cu.id)
    LEFT JOIN ch ON ch.customer_id=oc.customer_id LEFT JOIN ve ON ve.customer_id=oc.customer_id
    WHERE oc.ot_periodo>0 OR ch.cargado>0
    ORDER BY CASE WHEN $6::boolean THEN coalesce(ch.cargado,0) ELSE 0 END DESC,oc.ot_periodo DESC,oc.ultima DESC LIMIT 10`,
  [ctx.lab, w.ini, w.fin, w.desde, w.hasta, ctx.economia, ctx.tz]);
}

// ── Finanzas (económico) ──────────────────────────────────────────────────────────────────────────
// Saldo por cobrar y vencido a un instante: cargos creados hasta ese instante menos aplicaciones y notas de crédito
// registradas hasta ese instante (el libro es solo de alta, así que el saldo pasado se reconstruye exactamente). El saldo por
// cobrar cuenta todo: es la cuenta. Además, a ese instante:
//  · `por_decidir` (AUD-59, AUD-69): saldo de los cargos de órdenes ya canceladas antes de producción sin decisión «se cobra»;
//  · `vencido` sin lo por decidir y `vencido_por_decidir`, su parte vencida, aparte (AUD-68): cada corte, con lo por decidir de
//    ese corte;
//  · `fuera_dso` (AUD-67): saldo de los cargos de órdenes HOY canceladas antes de producción, aunque se cancelaran después de ese
//    instante, salvo que cobranza decidiera «se cobra» hasta entonces (AUD-69) y no la revirtiera hasta entonces (AUD-81). Su
//    venta salió del denominador de todos los periodos (R-194, AUD-25); así el numerador de un corte pasado tampoco la cuenta y el
//    comparador no se infla. En el corte de hoy es lo mismo que lo por decidir.
async function saldoAl(c, ctx, instante, fecha) {
  return fila(c, `SELECT coalesce(sum(s.saldo),0)::numeric(14,2)::text AS saldo,
    coalesce(sum(s.saldo) FILTER (WHERE s.due_date<$3::date AND NOT s.por_decidir),0)::numeric(14,2)::text AS vencido,
    coalesce(sum(s.saldo) FILTER (WHERE s.due_date<$3::date AND s.por_decidir),0)::numeric(14,2)::text AS vencido_por_decidir,
    count(*) FILTER (WHERE s.due_date<$3::date AND s.por_decidir)::int AS cargos_vencido_por_decidir,
    count(*)::int AS cargos,coalesce(sum(s.saldo) FILTER (WHERE s.por_decidir),0)::numeric(14,2)::text AS por_decidir,
    count(*) FILTER (WHERE s.por_decidir)::int AS cargos_por_decidir,coalesce(sum(s.saldo) FILTER (WHERE s.fuera_dso),0)::numeric(14,2)::text AS fuera_dso,
    count(*) FILTER (WHERE s.fuera_dso)::int AS cargos_fuera_dso FROM (SELECT ch.due_date,ch.amount
      -coalesce((SELECT sum(a.amount) FROM payment_applications a WHERE a.laboratory_id=ch.laboratory_id AND a.charge_id=ch.id AND a.created_at<=$2::timestamptz),0)
      -coalesce((SELECT sum(x.amount) FROM charge_credits x WHERE x.laboratory_id=ch.laboratory_id AND x.charge_id=ch.id AND x.created_at<=$2::timestamptz),0) AS saldo,
      ${porDecidir('ch.laboratory_id', 'ch.order_id', 'ch.id', '$2::timestamptz')} AS por_decidir,
      ${fueraDelDso('ch.laboratory_id', 'ch.order_id', 'ch.id', '$2::timestamptz')} AS fuera_dso
    FROM charges ch WHERE ch.laboratory_id=$1 AND ch.created_at<=$2::timestamptz) s WHERE s.saldo>0`, [ctx.lab, instante, fecha]);
}
export async function kpisFinanzas(c, ctx, w) {
  if (!ctx.economia) return ['finanzas.saldo_por_cobrar', 'finanzas.vencido', 'finanzas.cobrado', 'finanzas.dso'].map(id => r(id, null, undefined));
  const ahora = await saldoAl(c, ctx, w.fin, w.hasta), antes = await saldoAl(c, ctx, w.pfin, w.phasta);
  const cob = await fila(c, `SELECT coalesce(sum(amount) FILTER (WHERE received_on BETWEEN $2::date AND $3::date),0)::numeric(14,2)::text AS v,
    coalesce(sum(amount) FILTER (WHERE received_on BETWEEN $4::date AND $5::date),0)::numeric(14,2)::text AS p,
    count(*) FILTER (WHERE received_on BETWEEN $2::date AND $3::date)::int AS n
    FROM payments WHERE laboratory_id=$1 AND reversed_at IS NULL AND received_on BETWEEN $4::date AND $3::date`, [ctx.lab, w.desde, w.hasta, w.pdesde, w.phasta]);
  // Denominador: ingreso cargado neto del periodo (cálculo único, como el KPI; AUD-25). El numerador es saldo por cobrar: cuenta
  // todas las notas y no usa ese cálculo. AUD-59 (David, 2026-10-07): el numerador deja fuera lo «por decidir», que tampoco está en
  // el denominador (fuera de ventas). AUD-67: en cualquier corte, también el del comparador, la orden cancelada antes de producción
  // queda fuera del numerador y del denominador, aunque se cancelara después de ese corte (`fuera_dso`); vuelve al numerador desde
  // que cobranza decide «se cobra» (AUD-69) y, simétrico, lo decidido entra al denominador desde el mismo día (AUD-71: es venta en
  // la fecha de la decisión). Desde una reversión (AUD-81), el saldo vuelve a quedar fuera del numerador y la reversión resta lo
  // decidido del denominador del periodo en que ocurre. Así ventas, saldo y DSO cuadran y el comparador no se infla.
  const dso = await fila(c, `WITH g AS (SELECT coalesce(v.s,0) AS v,coalesce(v.sc,0) AS sc,
      coalesce((SELECT sum(importe) FROM (${ingresoEn('$4', '$5', '$9')}) m),0) AS p
      FROM (SELECT sum(importe) AS s,sum(importe) FILTER (WHERE m.kind='${KIND_SE_COBRA}') AS sc FROM (${ingresoEn('$2', '$3', '$9')}) m) v)
    SELECT CASE WHEN g.v>0 THEN round(($6::numeric-$10::numeric)/g.v*$8::numeric,1)::text END AS v,
      CASE WHEN g.p>0 THEN round(($7::numeric-$11::numeric)/g.p*$8::numeric,1)::text END AS p,
      g.v::numeric(14,2)::text AS cargos,($6::numeric-$10::numeric)::numeric(14,2)::text AS saldo,g.sc::numeric(14,2)::text AS se_cobra,g.sc<>0 AS con_se_cobra FROM g`,
  [ctx.lab, w.desde, w.hasta, w.pdesde, w.phasta, ahora.saldo, antes.saldo, w.dias, ctx.tz, ahora.fuera_dso, antes.fuera_dso]);
  const cmpCorte = `vs. corte del ${fechaDiaTexto(w.phasta)}`;
  const porDecidir = ahora.cargos_por_decidir ? `$${ahora.por_decidir} de ${ahora.cargos_por_decidir} orden(es) cancelada(s) · por decidir` : null;
  // En el corte de hoy, lo que el DSO deja fuera es lo por decidir (fuera_dso = por decidir).
  const fueraDso = ahora.cargos_fuera_dso ? `$${ahora.fuera_dso} de ${ahora.cargos_fuera_dso} orden(es) cancelada(s) · por decidir` : null;
  const vencidoAparte = ahora.cargos_vencido_por_decidir
    ? ` · sin $${ahora.vencido_por_decidir} de ${ahora.cargos_vencido_por_decidir} orden(es) cancelada(s) · por decidir, vencidas (aparte en la antigüedad)` : '';
  return [
    r('finanzas.saldo_por_cobrar', ahora.saldo, antes.saldo, {periodo: 'Al corte', comparador: cmpCorte,
      cobertura: `${ahora.cargos} cargo(s) con saldo${porDecidir ? `; incluye ${porDecidir} (aparte en la antigüedad)` : ''}`}),
    r('finanzas.vencido', ahora.vencido, antes.vencido, {periodo: 'Al corte', comparador: cmpCorte,
      cobertura: `Vencimiento = fecha del cargo + días de crédito${vencidoAparte}`}),
    r('finanzas.cobrado', cob.v, cob.p, {cobertura: `${cob.n} pago(s) recibidos en el periodo`, nota: 'Por fecha de recepción; incluye anticipos sin aplicar.'}),
    r('finanzas.dso', dso.v, dso.p, {cobertura: `Saldo al corte ($${dso.saldo}${fueraDso ? `, sin ${fueraDso}` : ''}) ÷ ingreso cargado del periodo ($${dso.cargos}, `
      + `cargos menos notas de crédito, sin canceladas antes de producción${dso.con_se_cobra ? `; incluye $${dso.se_cobra} de ${ETIQUETA_SE_COBRA.toLowerCase()}` : ''}) `
      + `× ${w.dias} día(s)`, sin_datos: 'Sin ingreso cargado en el periodo.'}),
  ];
}
// Antigüedad de la cartera al corte, por los rangos de inteligencia.alertas. AUD-59 (David, 2026-10-07): el saldo de los cargos
// de órdenes canceladas antes de producción (cobranza aún no decide; FIN-04) va aparte, como «orden cancelada · por decidir», y no
// en los rangos. Saldo al corte = Σ rangos + por decidir; cada porcentaje es sobre ese saldo. {tramos, por_decidir}. AUD-69: con
// «se cobra» vuelve a su rango; AUD-81: si se revierte, otra vez aparte.
export async function agingCartera(c, ctx) {
  const cfg = ctx.alertasCfg;
  if (!cfg) return null;
  const rangos = [{id: 'corriente', etiqueta: 'Corriente', min: null, max: 0}, ...cfg.rangos_cartera];
  // Una sola lectura de los saldos (b), de la que salen los rangos, lo por decidir y su lista.
  const x = await fila(c, `WITH s AS (${SALDOS_SQL}), b AS (SELECT s.folio,s.customer_id,s.order_id,s.saldo,($2::date-s.due_date) AS dias,
      s.por_decidir FROM s WHERE s.saldo>0),
    tot AS (SELECT sum(saldo) AS t FROM b),
    r AS (SELECT * FROM json_to_recordset($3::json) AS r(id text,etiqueta text,min int,max int,orden int)),
    t AS (SELECT r.id,r.etiqueta,r.orden,coalesce(sum(b.saldo),0)::numeric(14,2)::text AS monto,count(b.dias)::int AS cargos,
        CASE WHEN (SELECT t FROM tot)>0 THEN round(100*coalesce(sum(b.saldo),0)/(SELECT t FROM tot),1)::text ELSE '0.0' END AS pct
      FROM r LEFT JOIN b ON NOT b.por_decidir AND (r.min IS NULL OR b.dias>=r.min) AND (r.max IS NULL OR b.dias<=r.max) AND (r.id<>'corriente' OR b.dias<=0)
      GROUP BY r.id,r.etiqueta,r.orden),
    i AS (SELECT oa.folio AS orden,b.folio AS cargo,cu.display_name AS cliente,b.saldo::numeric(14,2)::text AS saldo,
        (oa.cancelled_at AT TIME ZONE $4)::date::text AS cancelada_el,row_number() OVER (ORDER BY oa.cancelled_at,oa.folio) AS n
      FROM b JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=($1,b.order_id) JOIN customers cu ON (cu.laboratory_id,cu.id)=($1,b.customer_id) WHERE b.por_decidir)
    SELECT (SELECT json_agg(json_build_object('id',t.id,'etiqueta',t.etiqueta,'monto',t.monto,'cargos',t.cargos,'pct',t.pct) ORDER BY t.orden) FROM t) AS tramos,
      (SELECT coalesce(sum(saldo),0)::numeric(14,2)::text FROM b WHERE por_decidir) AS monto,(SELECT count(*)::int FROM b WHERE por_decidir) AS cargos,
      (SELECT CASE WHEN (SELECT t FROM tot)>0 THEN round(100*coalesce(sum(saldo),0)/(SELECT t FROM tot),1)::text ELSE '0.0' END FROM b WHERE por_decidir) AS pct,
      coalesce((SELECT json_agg(json_build_object('orden',i.orden,'cargo',i.cargo,'cliente',i.cliente,'saldo',i.saldo,'cancelada_el',i.cancelada_el) ORDER BY i.n)
        FROM i WHERE i.n<=${TOPE_FILAS}),'[]') AS items,(SELECT count(*)>${TOPE_FILAS} FROM i) AS truncado`,
  [ctx.lab, ctx.hoy, JSON.stringify(rangos.map((v, n) => ({...v, orden: n}))), ctx.tz]);
  return {tramos: x.tramos, por_decidir: {id: 'por_decidir', etiqueta: ETIQUETA_POR_DECIDIR, monto: x.monto, cargos: x.cargos, pct: x.pct, items: x.items,
    truncado: x.truncado}};
}
// Cargado del mes = cargos emitidos en el mes menos notas de crédito registradas en el mes (fecha del laboratorio), sin órdenes
// canceladas antes de producción: el cálculo único del KPI «ingreso cargado» (AUD-25, AUD-37). AUD-71 y AUD-81: con lo decidido
// «se cobra» en el mes y menos lo revertido en él.
export async function cargadoCobradoMensual(c, ctx, meses = 6) {
  return filas(c, `WITH m AS (SELECT (date_trunc('month',$2::date::timestamp)-make_interval(months=>g))::date AS mes FROM generate_series(0,$3::int-1) g),
    mv AS (${ingresoEn("(date_trunc('month',$2::date::timestamp)-make_interval(months=>$3::int-1))::date", '$2', '$4')})
    SELECT to_char(m.mes,'YYYY-MM') AS mes,m.mes=date_trunc('month',$2::date::timestamp)::date AS en_curso,
      (SELECT coalesce(sum(mv.importe),0) FROM mv WHERE mv.fecha>=m.mes AND mv.fecha<(m.mes+interval '1 month')::date)::numeric(14,2)::text AS cargado,
      (SELECT coalesce(sum(amount),0) FROM payments WHERE laboratory_id=$1 AND reversed_at IS NULL AND received_on>=m.mes AND received_on<(m.mes+interval '1 month')::date)::numeric(14,2)::text AS cobrado
    FROM m ORDER BY m.mes`, [ctx.lab, ctx.hoy, meses, ctx.tz]);
}

// ── Inventario (heredado) ─────────────────────────────────────────────────────────────────────────
export async function kpisInventario(c, ctx, w = null) {
  const x = await fila(c, `WITH lot AS (SELECT b.lot_id,sum(b.on_hand) AS existencia FROM stock_balances b WHERE b.laboratory_id=$1 AND b.sku_id<>ALL($3::uuid[])
      GROUP BY b.lot_id HAVING sum(b.on_hand)>0)
    SELECT (SELECT count(*) FROM skus WHERE laboratory_id=$1 AND active)::text AS articulos,(SELECT count(*) FROM lot)::text AS lotes,
      (SELECT count(*) FROM lot JOIN stock_lots l ON (l.laboratory_id,l.id)=($1,lot.lot_id) WHERE l.expires_at<$2::date)::text AS caducados,
      (SELECT count(DISTINCT sr.order_id) FROM stock_reservations sr JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(sr.laboratory_id,sr.order_id)
        WHERE sr.laboratory_id=$1 AND sr.status IN ('reservada','faltante') AND oa.delivered_at IS NULL AND sr.sku_id<>ALL($3::uuid[]))::text AS ot_pendiente,
      (SELECT count(*) FROM stock_reservations sr JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(sr.laboratory_id,sr.order_id)
        WHERE sr.laboratory_id=$1 AND sr.status='faltante' AND oa.delivered_at IS NULL AND sr.sku_id<>ALL($3::uuid[]))::text AS faltantes,
      (SELECT count(*) FROM stock_reservations sr WHERE sr.laboratory_id=$1 AND sr.status IN ('reservada','faltante') AND sr.sku_id<>ALL($3::uuid[]))::int AS reservas_abiertas`,
  [ctx.lab, ctx.hoy, ocultosInventario(ctx)]);
  const ahora = {periodo: 'Al corte'};
  return [
    r('inventario.articulos', x.articulos, undefined, {...ahora, cobertura: 'Catálogo de SKUs del inventario'}),
    r('inventario.lotes', x.lotes, undefined, {...ahora, cobertura: 'Saldos físicos por lote y almacén'}),
    r('inventario.caducados', x.caducados, undefined, {...ahora, cobertura: 'Lotes con fecha de vencimiento registrada'}),
    r('inventario.ot_consumo_pendiente', x.ot_pendiente, undefined, {...ahora, cobertura: `${x.reservas_abiertas} reserva(s) abiertas`}),
    r('inventario.faltantes', x.faltantes, undefined, {...ahora, cobertura: 'Reservas en estado faltante'}),
    ...(await kpisInventarioExt(c, ctx, w)),
  ];
}
// Inventarios (fase 2): valuación, rotación, reorden y compras desde la API de Inventarios. `w` opcional: sin periodo,
// la rotación no se calcula (necesita el consumo de un periodo).
async function kpisInventarioExt(c, ctx, w) {
  const out = [], ahora = {periodo: 'Al corte'};
  if (!ctx.costos) out.push(r('inventario.valor', null, undefined), r('inventario.rotacion', null, undefined));
  else {
    const v = await inventarioValor(ctx);
    out.push(v.estado === 'ok' ? r('inventario.valor', v.datos.totals.apto, undefined, {...ahora,
      cobertura: `Método ${v.datos.method} · ${v.datos.totals.posiciones_sin_costo} posición(es) sin costo`, nota: `Valor en estados de pérdida: $${v.datos.totals.perdida}`})
      : desdeFuente('inventario.valor', v, 'Inventarios'));
    if (!w) out.push(r('inventario.rotacion', null, undefined, {estado: 'sin_datos', detalle_estado: 'La rotación necesita un periodo de consumo.'}));
    else {
      const p = await consumoPeriodo(c, ctx, w.desde, w.hasta);
      if (p.consumo === undefined) out.push(desdeFuente('inventario.rotacion', p.res, 'Inventarios'));
      else {
        const x = await fila(c, `SELECT CASE WHEN $2::numeric>0 THEN round($1::numeric/$2::numeric*365/$3::int,2)::text END AS v`, [p.consumo, p.valor?.apto ?? '0', w.dias]);
        out.push(r('inventario.rotacion', x.v, undefined, {periodo: w.etiqueta, cobertura: `Consumo neto $${p.consumo} en ${w.dias} día(s) · valor apto al corte $${p.valor?.apto ?? '—'}`,
          sin_datos: 'Sin valor de inventario apto para calcular la rotación.'}));
      }
    }
  }
  const ro = await inventarioReorden(ctx);
  if (ro.estado !== 'ok') out.push(desdeFuente('inventario.skus_criticos', ro, 'Inventarios'));
  else if (!ro.datos.configurado) out.push(r('inventario.skus_criticos', null, undefined, {estado: 'configuracion_pendiente',
    detalle_estado: 'Inventarios no tiene configurada su política de reorden (inventario.reorden).'}));
  else {
    const activos = ro.datos.items.filter(x => x.status !== 'inactivo'), enAlerta = activos.filter(esReordenAlerta);
    out.push(r('inventario.skus_criticos', String(enAlerta.length), undefined, {...ahora,
      cobertura: `${enAlerta.filter(x => x.status === 'critico').length} crítico(s) · ${activos.length} punto(s) activos · ${ro.datos.skus_sin_punto.length} SKU sin punto`}));
  }
  const pr = await inventarioProveedores(ctx);
  out.push(pr.estado === 'ok' ? r('inventario.oc_abiertas', String(pr.datos.items.reduce((a, x) => a + (x.open_orders ?? 0), 0)), undefined, {...ahora,
    cobertura: `${pr.datos.items.filter(x => x.open_orders > 0).length} proveedor(es) con OC abiertas`}) : desdeFuente('inventario.oc_abiertas', pr, 'Inventarios'));
  return out;
}
export async function existenciasPorAlmacen(c, ctx) {
  return filas(c, `SELECT wh.code,wh.display_name AS almacen,count(DISTINCT b.sku_id) FILTER (WHERE b.on_hand>0)::int AS skus,
    count(DISTINCT b.lot_id) FILTER (WHERE b.on_hand>0)::int AS lotes,wh.active
    FROM warehouses wh LEFT JOIN stock_balances b ON (b.laboratory_id,b.warehouse_id)=(wh.laboratory_id,wh.id) AND b.sku_id<>ALL($2::uuid[]) WHERE wh.laboratory_id=$1
    GROUP BY wh.id,wh.code,wh.display_name,wh.active ORDER BY wh.code`, [ctx.lab, ocultosInventario(ctx)]);
}

// ── Logística (fase 1: entregas registradas y cumplimiento de la fecha compromiso) ───────────────
const A_TIEMPO_SQL = `SELECT %S count(*) FILTER (WHERE pu.delivered_at>=$2::timestamptz AND pu.delivered_at<$3::timestamptz AND (CASE WHEN o.capture_schema='captura-v1' THEN wa.committed_due_date ELSE oa.committed_due_date END) IS NOT NULL)::int AS n,
  count(*) FILTER (WHERE pu.delivered_at>=$2::timestamptz AND pu.delivered_at<$3::timestamptz AND (pu.delivered_at AT TIME ZONE $6)::date<=(CASE WHEN o.capture_schema='captura-v1' THEN wa.committed_due_date ELSE oa.committed_due_date END))::int AS ok,
  count(*) FILTER (WHERE pu.delivered_at>=$4::timestamptz AND pu.delivered_at<$5::timestamptz AND (CASE WHEN o.capture_schema='captura-v1' THEN wa.committed_due_date ELSE oa.committed_due_date END) IS NOT NULL)::int AS pn,
  count(*) FILTER (WHERE pu.delivered_at>=$4::timestamptz AND pu.delivered_at<$5::timestamptz AND (pu.delivered_at AT TIME ZONE $6)::date<=(CASE WHEN o.capture_schema='captura-v1' THEN wa.committed_due_date ELSE oa.committed_due_date END))::int AS pok
  FROM production_units pu JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(pu.laboratory_id,pu.order_id) JOIN orders o ON (o.laboratory_id,o.id)=(pu.laboratory_id,pu.order_id) LEFT JOIN work_admin wa ON (wa.laboratory_id,wa.work_id)=(pu.laboratory_id,pu.work_id) LEFT JOIN sites si ON (si.laboratory_id,si.id)=(oa.laboratory_id,oa.site_id)
  WHERE pu.laboratory_id=$1 AND pu.delivered_at>=$4::timestamptz AND pu.delivered_at<$3::timestamptz`;
export async function kpisLogistica(c, ctx, w) {
  const ent = await dosVentanas(c, ctx, w, {desde: 'order_deliveries d', col: 'd.delivered_at', donde: 'd.laboratory_id=$1'});
  const t = await fila(c, A_TIEMPO_SQL.replace('%S', ''), [ctx.lab, w.ini, w.fin, w.pini, w.pfin, ctx.tz]);
  const pct = await fila(c, `SELECT CASE WHEN $1::int>0 THEN round(100.0*$2::int/$1::int,1)::text END AS v,CASE WHEN $3::int>0 THEN round(100.0*$4::int/$3::int,1)::text END AS p`,
    [t.n, t.ok, t.pn, t.pok]);
  const lg = await hechosLogistica(c, ctx, w);
  const pcts = await fila(c, `SELECT CASE WHEN $1::int>0 THEN round(100.0*$2::int/$1::int,1)::text END AS acuse,CASE WHEN $3::int>0 THEN round(100.0*$4::int/$3::int,1)::text END AS acuse_p,
      CASE WHEN $5::int>0 THEN round(100.0*$6::int/$5::int,1)::text END AS ventana,CASE WHEN $7::int>0 THEN round(100.0*$8::int/$7::int,1)::text END AS ventana_p`,
  [lg.entregas, lg.con_acuse, lg.entregas_p, lg.con_acuse_p, conVentana(lg.ventana), lg.ventana?.dentro ?? 0, conVentana(lg.ventana_p), lg.ventana_p?.dentro ?? 0]);
  const vt = lg.ventana ?? {};
  return [
    r('logistica.entregas_registradas', ent.v, ent.p, {cobertura: `Tablero y Logística · ${lg.con_acuse} con acuse de Logística`}),
    r('logistica.entregas_a_tiempo', pct.v, pct.p, {cobertura: `${t.ok} de ${t.n} UP entregadas a tiempo`, sin_datos: 'Sin UP entregadas en el periodo.',
      nota: 'Contra la fecha compromiso de la orden; la ventana acordada del envío se mide en «Entregas dentro de la ventana».'}),
    r('hoy.bultos_transito', lg.bultos_en_ruta, undefined, {periodo: 'Ahora', cobertura: 'Bultos «en ruta» en Logística'}),
    r('logistica.despachos', lg.despachos, lg.despachos_p, {cobertura: 'Acuses creados al cargar envíos en una ruta'}),
    r('logistica.acuses_abiertos', lg.acuses_abiertos, undefined, {periodo: 'Al corte', cobertura: 'Despachos sin cerrar en Logística'}),
    r('logistica.entregas_con_acuse', pcts.acuse, pcts.acuse_p, {cobertura: `${lg.con_acuse} de ${lg.entregas} entrega(s) del periodo`, sin_datos: 'Sin entregas registradas en el periodo.'}),
    r('logistica.entregas_en_ventana', pcts.ventana, pcts.ventana_p, {cobertura: `${vt.dentro ?? 0} dentro · ${vt.antes ?? 0} antes · ${vt.despues ?? 0} después · ${vt.sin_ventana ?? 0} sin ventana`,
      sin_datos: 'Sin despachos entregados con ventana registrada en el periodo.', nota: 'Si un despacho se entregó en partes, Logística conserva la hora de la última entrega.'}),
    r('logistica.devoluciones', lg.devueltos, lg.devueltos_p, {cobertura: 'Bultos devueltos al laboratorio (despachos con devolución)'}),
  ];
}
const conVentana = v => (v ? (v.dentro ?? 0) + (v.antes ?? 0) + (v.despues ?? 0) : 0);

// ── Equipos (fase 2): estado derivado, fallas, mantenimiento y bloqueos según la API de Equipos ─────────────────
export async function kpisEquipos(c, ctx) {
  const ids = ['equipos.disponibilidad', 'equipos.fuera_de_operacion', 'equipos.fallas_abiertas', 'equipos.mantenimientos_vencidos', 'equipos.bloqueos_vigentes'];
  const res = await equiposResumen(ctx);
  if (res.estado !== 'ok') return ids.map(id => desdeFuente(id, res, 'Equipos'));
  const x = res.datos, ahora = {periodo: 'Al corte'};
  const bl = await equiposBloqueos(ctx);
  const disp = await fila(c, 'SELECT CASE WHEN $2::int>0 THEN round(100.0*$1::int/$2::int,1)::text END AS v', [x.disponibilidad.disponibles, x.disponibilidad.operativos]);
  return [
    r('equipos.disponibilidad', disp.v, undefined, {...ahora, cobertura: `${x.disponibilidad.disponibles} de ${x.disponibilidad.operativos} equipos operativos · ${x.retirados} retirado(s)`,
      sin_datos: 'Sin equipos operativos registrados.'}),
    r('equipos.fuera_de_operacion', String(x.en_mantenimiento + x.con_falla + x.bloqueados), undefined, {...ahora,
      cobertura: `${x.en_mantenimiento} en mantenimiento · ${x.con_falla} con falla · ${x.bloqueados} bloqueado(s)`}),
    r('equipos.fallas_abiertas', String(x.fallas_abiertas), undefined, {...ahora, cobertura: `${x.ordenes_abiertas} orden(es) de mantenimiento abiertas en total`}),
    r('equipos.mantenimientos_vencidos', String(x.mttos_vencidos), undefined, {...ahora, cobertura: `${x.mttos_proximos} próximo(s) según el recordatorio de Equipos`}),
    r('equipos.bloqueos_vigentes', String(x.bloqueos_vigentes ?? (bl.estado === 'ok' ? bl.datos.activos : 0)), undefined, {...ahora,
      cobertura: bl.estado === 'ok' ? `${bl.datos.unidades_afectadas} UP en estaciones con bloqueo` : 'UP afectadas: sin lectura de bloqueos'}),
  ];
}
export async function entregasPorSede(c, ctx, w) {
  const rows = await filas(c, `${A_TIEMPO_SQL.replace('%S', "coalesce(si.code,'sin_sede') AS id,coalesce(si.display_name,'Sin sede asignada') AS etiqueta,")} GROUP BY 1,2 ORDER BY 2`,
    [ctx.lab, w.ini, w.fin, w.pini, w.pfin, ctx.tz]);
  for (const x of rows) x.a_tiempo_pct = (await fila(c, 'SELECT CASE WHEN $1::int>0 THEN round(100.0*$2::int/$1::int,1)::text END AS v', [x.n, x.ok])).v;
  return rows.filter(x => x.n > 0).map(({pn, pok, ...x}) => x);
}

// ── Salud del dato ────────────────────────────────────────────────────────────────────────────────
// Coberturas medidas (numerador / denominador) por fuente: qué tan completos están los registros que usan los KPI.
const COBERTURAS = [
  {id: 'ordenes_sede', fuente: 'ordenes', titulo: 'Órdenes aprobadas con sede asignada', afecta: 'Ingreso y entregas por sede',
    sql: `SELECT count(*) FILTER (WHERE site_id IS NOT NULL)::int AS num,count(*)::int AS den FROM order_admin
      WHERE laboratory_id=$1 AND review_status='revisada_conforme' AND cancelled_at IS NULL`},
  {id: 'pasos_tecnico', fuente: 'produccion', titulo: 'Salidas de estación con técnico registrado', afecta: 'Productividad por persona (Destajo)',
    salidas: 'tecnico'},
  {id: 'pasos_inicio', fuente: 'produccion', titulo: 'Salidas de estación con inicio registrado', afecta: 'Tiempo trabajado vs. espera',
    salidas: 'inicio'},
  {id: 'calidad_liberacion', fuente: 'calidad', titulo: 'UP liberadas o entregadas con inspección aprobada registrada', afecta: 'Rendimiento a primera pasada',
    sql: `SELECT count(*) FILTER (WHERE qi.unit_id IS NOT NULL)::int AS num,count(*)::int AS den
      FROM production_units pu LEFT JOIN (SELECT DISTINCT laboratory_id,unit_id FROM quality_inspections
        WHERE laboratory_id=$1 AND outcome='aprobada') qi ON (qi.laboratory_id,qi.unit_id)=(pu.laboratory_id,pu.id)
      WHERE pu.laboratory_id=$1 AND pu.status IN ('lista','entregada')`},
  {id: 'finanzas_cargo', fuente: 'finanzas', titulo: 'Órdenes aprobadas con importe que tienen cargo', afecta: 'Ingreso cargado y cartera',
    sql: `SELECT count(*) FILTER (WHERE EXISTS(SELECT 1 FROM charges ch WHERE ch.laboratory_id=oa.laboratory_id AND ch.order_id=oa.order_id AND ch.kind='orden'))::int AS num,
      count(*)::int AS den FROM order_admin oa WHERE oa.laboratory_id=$1 AND oa.review_status='revisada_conforme' AND oa.amount>0
      AND oa.cancelled_at IS NULL`},
  {id: 'entregas_evidencia', fuente: 'ordenes', titulo: 'Entregas con evidencia registrada', afecta: 'Confirmación de entrega',
    sql: `SELECT count(*) FILTER (WHERE evidence IS NOT NULL)::int AS num,count(*)::int AS den FROM order_deliveries WHERE laboratory_id=$1`},
  // Fase 2
  {id: 'destajo_participacion', fuente: 'destajo', titulo: 'Salidas de estación con participación en Destajo', afecta: 'Productividad por persona',
    salidas: 'participacion'},
  {id: 'destajo_tiempo', fuente: 'destajo', titulo: 'Participaciones con tiempo de trabajo registrado', afecta: 'Tiempo trabajado por persona',
    sql: `SELECT count(*) FILTER (WHERE v.work_minutes IS NOT NULL)::int AS num,count(*)::int AS den FROM piecework_participations p
      JOIN piecework_participation_versions v ON (v.laboratory_id,v.participation_id,v.revision)=(p.laboratory_id,p.id,p.revision) WHERE p.laboratory_id=$1 AND NOT v.voided`},
  {id: 'inventario_reorden', fuente: 'inventario_ext', titulo: 'SKU activos con punto de reorden activo', afecta: 'SKU bajo punto de reorden',
    sql: `SELECT count(*) FILTER (WHERE EXISTS(SELECT 1 FROM inventory_reorder_points rp WHERE rp.laboratory_id=s.laboratory_id AND rp.sku_id=s.id AND rp.active))::int AS num,
      count(*)::int AS den FROM skus s WHERE s.laboratory_id=$1 AND s.active`},
  {id: 'logistica_ventana', fuente: 'logistica', titulo: 'Envíos con ventana de entrega registrada', afecta: 'Entregas dentro de la ventana',
    sql: `SELECT count(*) FILTER (WHERE window_date IS NOT NULL)::int AS num,count(*)::int AS den FROM logistics_shipments WHERE laboratory_id=$1 AND status<>'cancelada'`},
  // Desde la API de Equipos (estado derivado del módulo): equipos operativos con estación asignada.
  {id: 'equipos_estacion', fuente: 'equipos', titulo: 'Equipos operativos con estación asignada', afecta: 'Disponibilidad de equipos por estación', api: true},
].filter(x => SEDES_ACTIVAS || x.id !== 'ordenes_sede'); // sedes apagadas (dominio/sedes.js): sin cobertura de sede
// Coberturas y brechas comparten el recorrido de salidas. UNIQUE(laboratory_id,source_event_id)
// impide multiplicar eventos al unir participaciones. Las FK validan unidad y estación;
// una estación nula cuenta en la cobertura, pero no en la brecha (antes era un INNER JOIN).
async function salidasSalud(c, ctx) {
  const {valida}=await fila(c,'SELECT public.health_production_valid($1) AS valida',[ctx.lab]);
  const desde=valida?'public.health_production_facts WHERE laboratory_id=$1':'public.health_production_canonical($1,NULL)';
  return fila(c,`SELECT coalesce(sum(den),0)::int AS den,coalesce(sum(tecnico),0)::int AS tecnico,
    coalesce(sum(participacion),0)::int AS participacion,coalesce(sum(inicio),0)::int AS inicio,
    coalesce(sum(salidas_sin_tecnico),0)::int AS salidas_sin_tecnico,
    coalesce(sum(salidas_sin_participacion),0)::int AS salidas_sin_participacion FROM ${desde}`,[ctx.lab]);
}
// Solo construye y ordena los cinco ejemplos; el conteo viene del recorrido compartido.
const hallazgoSalidas = condicion => {
  const seleccion = `FROM production_unit_events e JOIN production_units pu ON (pu.laboratory_id,pu.id)=(e.laboratory_id,e.unit_id)
    JOIN stations s ON (s.laboratory_id,s.id)=(e.laboratory_id,e.from_station_id)
    WHERE e.laboratory_id=$1 AND e.type='salida' AND ${condicion}`;
  return {sql: `SELECT pu.code||' · '||s.label AS ref ${seleccion} ORDER BY e.at DESC,e.id DESC`};
};
// Reglas de conciliación entre módulos: cada una es una consulta de registros contradictorios con ejemplos.
const CONFLICTOS = [
  {id: 'up_entregada_sin_registro', severidad: 'alta', fuentes: 'Producción ↔ Entregas', descripcion: 'UP marcadas como entregadas sin registro de entrega',
    sql: `SELECT pu.code AS ref FROM production_units pu WHERE pu.laboratory_id=$1 AND pu.status='entregada'
      AND NOT EXISTS(SELECT 1 FROM order_delivery_units du WHERE du.laboratory_id=pu.laboratory_id AND du.unit_id=pu.id) ORDER BY pu.unit_number`},
  {id: 'orden_entregada_con_up_pendientes', severidad: 'alta', fuentes: 'Órdenes ↔ Producción', descripcion: 'Órdenes entregadas con UP sin entregar',
    sql: `SELECT oa.folio AS ref FROM order_admin oa WHERE oa.laboratory_id=$1 AND oa.delivered_at IS NOT NULL
      AND EXISTS(SELECT 1 FROM production_units pu WHERE pu.laboratory_id=oa.laboratory_id AND pu.order_id=oa.order_id AND pu.status<>'entregada') ORDER BY oa.folio`},
  {id: 'orden_aprobada_sin_cargo', severidad: 'alta', fuentes: 'Órdenes ↔ Cuentas por cobrar', descripcion: 'Órdenes aprobadas con importe y sin cargo',
    sql: `SELECT oa.folio AS ref FROM order_admin oa WHERE oa.laboratory_id=$1 AND oa.review_status='revisada_conforme' AND oa.amount>0
      AND oa.cancelled_at IS NULL
      AND NOT EXISTS(SELECT 1 FROM charges ch WHERE ch.laboratory_id=oa.laboratory_id AND ch.order_id=oa.order_id AND ch.kind='orden') ORDER BY oa.folio`},
  {id: 'cargo_distinto_importe', severidad: 'alta', fuentes: 'Órdenes ↔ Cuentas por cobrar', descripcion: 'Cargos cuyo importe difiere del importe congelado de la orden',
    sql: `SELECT ch.folio AS ref FROM charges ch JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(ch.laboratory_id,ch.order_id)
      WHERE ch.laboratory_id=$1 AND ch.kind='orden' AND oa.cancelled_at IS NULL
      AND oa.amount IS DISTINCT FROM ch.amount
      -- C2: el cargo con el descuento del pago anticipado de su orden no es un importe distinto (se conserva aunque Caja lo rechace).
      AND NOT EXISTS(SELECT 1 FROM order_prepayments op WHERE op.laboratory_id=ch.laboratory_id AND op.order_id=ch.order_id
        AND ch.amount=oa.amount-round(oa.amount*op.pct/100,2)) ORDER BY ch.folio`},
  {id: 'liberada_sin_inspeccion', severidad: 'alta', fuentes: 'Calidad ↔ Producción', descripcion: 'UP liberadas sin inspección aprobada registrada',
    sql: `SELECT pu.code AS ref FROM production_units pu WHERE pu.laboratory_id=$1 AND (pu.quality_status='aprobada' OR pu.status IN ('lista','entregada'))
      AND NOT EXISTS(SELECT 1 FROM quality_inspections qi WHERE qi.laboratory_id=pu.laboratory_id AND qi.unit_id=pu.id AND qi.outcome='aprobada') ORDER BY pu.unit_number`},
  {id: 'nc_abierta_up_entregada', severidad: 'media', fuentes: 'Calidad ↔ Entregas', descripcion: 'No conformidades abiertas en UP ya entregadas',
    sql: `SELECT x.code AS ref FROM nonconformities x JOIN production_units pu ON (pu.laboratory_id,pu.id)=(x.laboratory_id,x.unit_id)
      WHERE x.laboratory_id=$1 AND x.status<>'cerrada' AND pu.status='entregada' ORDER BY x.code`},
  {id: 'retrabajo_abierto_up_entregada', severidad: 'media', fuentes: 'Calidad ↔ Entregas', descripcion: 'Retrabajos abiertos en UP ya entregadas',
    sql: `SELECT rw.code AS ref FROM reworks rw JOIN production_units pu ON (pu.laboratory_id,pu.id)=(rw.laboratory_id,rw.unit_id)
      WHERE rw.laboratory_id=$1 AND rw.status<>'completado' AND pu.status='entregada' ORDER BY rw.code`},
  {id: 'envio_entregado_up_pendiente', severidad: 'alta', fuentes: 'Logística ↔ Producción', descripcion: 'Envíos entregados con UP que no figuran como entregadas',
    sql: `SELECT s.code||' · '||pu.code AS ref FROM logistics_shipments s JOIN logistics_shipment_units su ON (su.laboratory_id,su.shipment_id)=(s.laboratory_id,s.id)
      JOIN production_units pu ON (pu.laboratory_id,pu.id)=(su.laboratory_id,su.unit_id)
      WHERE s.laboratory_id=$1 AND s.status='entregada' AND su.removed_at IS NULL AND pu.status<>'entregada' ORDER BY s.shipment_number,pu.unit_number`},
];
// Brechas de captura: registros incompletos que limitan un indicador (se corrigen en el módulo fuente).
const BRECHAS = [
  {id: 'inspeccion_pendiente', modulo: 'Calidad', detalle: 'UP en Calidad sin decisión de inspección registrada', afecta: 'Liberación y rendimiento a primera pasada',
    sql: `SELECT pu.code AS ref FROM production_units pu JOIN stations s ON (s.laboratory_id,s.id)=(pu.laboratory_id,pu.station_id)
      WHERE pu.laboratory_id=$1 AND pu.status='en_flujo' AND s.kind='calidad' AND pu.quality_status='pendiente' ORDER BY pu.unit_number`},
  {id: 'salidas_sin_tecnico', modulo: 'Producción', detalle: 'Salidas de estación sin técnico registrado', afecta: 'Productividad por persona y Destajo',
    ...hallazgoSalidas('e.technician_staff_id IS NULL')},
  {id: 'ordenes_sin_sede', modulo: 'Órdenes', detalle: 'Órdenes aprobadas sin sede asignada', afecta: 'Indicadores por sede',
    sql: `SELECT oa.folio AS ref FROM order_admin oa WHERE oa.laboratory_id=$1 AND oa.review_status='revisada_conforme'
      AND oa.cancelled_at IS NULL AND oa.site_id IS NULL ORDER BY oa.folio`},
  {id: 'entregas_sin_evidencia', modulo: 'Órdenes', detalle: 'Entregas registradas sin evidencia', afecta: 'Confirmación de entrega',
    sql: `SELECT oa.folio AS ref FROM order_deliveries d JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(d.laboratory_id,d.order_id)
      WHERE d.laboratory_id=$1 AND d.evidence IS NULL ORDER BY d.delivered_at DESC`},
  {id: 'liberadas_materiales_incompletos', modulo: 'Inventario ↔ Calidad', detalle: 'Inspecciones aprobadas con materiales incompletos (justificadas)',
    afecta: 'Trazabilidad de material por UP',
    sql: `SELECT pu.code AS ref FROM quality_inspections qi JOIN production_units pu ON (pu.laboratory_id,pu.id)=(qi.laboratory_id,qi.unit_id)
      WHERE qi.laboratory_id=$1 AND qi.outcome='aprobada' AND qi.materials_complete=false ORDER BY qi.at DESC`},
  // D20: diferencias entre lo estimado y lo consumido que esperan la revisión técnica (consumo cero, sustitución, requisito).
  {id: 'diferencias_en_revision', modulo: 'Inventario ↔ Calidad', detalle: 'Diferencias de material (estimado distinto de lo consumido) en revisión técnica',
    afecta: 'Trazabilidad de material por UP y liberación en Calidad',
    sql: `SELECT ('DIF-'||lpad(d.number::text,greatest(5,length(d.number::text)),'0'))||' · '||oa.folio AS ref FROM inventory_demand_differences d
      JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(d.laboratory_id,d.order_id) WHERE d.laboratory_id=$1 AND d.status='en_revision' ORDER BY d.requested_at`},
  {id: 'cobertura_duplicada', modulo: 'Inventario ↔ Producción', detalle: 'Diferencias aceptadas que un consumo posterior contradijo (cobertura duplicada; se ratifican o revocan en Diferencias, D25)',
    afecta: 'Exactitud de lo aceptado como no consumido; el costo de la orden ya es el real',
    sql: `SELECT oa.folio||' · trabajo '||w.position||' · '||s.code||' · '||ml.duplicated::text||' '||s.unit AS ref
      FROM (SELECT DISTINCT d.work_id,d.sku_id FROM inventory_demand_differences d JOIN works dw ON (dw.laboratory_id,dw.id)=(d.laboratory_id,d.work_id)
        WHERE d.laboratory_id=$1 AND d.status='aceptada' AND d.work_revision=dw.work_revision) x
      JOIN works w ON (w.laboratory_id,w.id)=($1,x.work_id) JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(w.laboratory_id,w.order_id)
      JOIN skus s ON (s.laboratory_id,s.id)=($1,x.sku_id) CROSS JOIN LATERAL inventory_material_line($1,x.work_id,x.sku_id) ml
      WHERE ml.duplicated>0 ORDER BY oa.folio,w.position,s.code`},
  // Fase 2
  {id: 'salidas_sin_participacion', modulo: 'Producción ↔ Destajo', detalle: 'Salidas de estación sin participación registrada en Destajo', afecta: 'Productividad por persona',
    ...hallazgoSalidas(`public.origen_sin_destajo(e.data) IS NULL
      AND NOT EXISTS(SELECT 1 FROM piecework_participations pp WHERE pp.laboratory_id=e.laboratory_id AND pp.source_event_id=e.id)`)},
  {id: 'participaciones_sin_tiempo', modulo: 'Destajo', detalle: 'Participaciones sin tiempo de trabajo registrado', afecta: 'Tiempo trabajado por persona',
    sql: `SELECT p.code AS ref FROM piecework_participations p JOIN piecework_participation_versions v ON (v.laboratory_id,v.participation_id,v.revision)=(p.laboratory_id,p.id,p.revision)
      WHERE p.laboratory_id=$1 AND NOT v.voided AND v.work_minutes IS NULL ORDER BY p.work_at DESC`},
  {id: 'participaciones_sin_complejidad', modulo: 'Destajo', detalle: 'Participaciones sin complejidad registrada', afecta: 'Comparación por complejidad',
    sql: `SELECT p.code AS ref FROM piecework_participations p JOIN piecework_participation_versions v ON (v.laboratory_id,v.participation_id,v.revision)=(p.laboratory_id,p.id,p.revision)
      WHERE p.laboratory_id=$1 AND NOT v.voided AND v.complexity IS NULL ORDER BY p.work_at DESC`},
  {id: 'personas_sin_especialidad', modulo: 'Destajo ↔ Configuración', detalle: 'Personas con participaciones y sin especialidad registrada', afecta: 'Filtro por especialidad',
    sql: `SELECT sm.employee_code AS ref FROM staff_members sm WHERE sm.laboratory_id=$1 AND cardinality(sm.specialties)=0
      AND EXISTS(SELECT 1 FROM piecework_participation_versions v WHERE v.laboratory_id=sm.laboratory_id AND v.responsible_staff_id=sm.id) ORDER BY sm.employee_code`},
  {id: 'skus_sin_punto', modulo: 'Inventarios', detalle: 'SKU activos sin punto de reorden activo', afecta: 'SKU bajo punto de reorden',
    sql: `SELECT s.code AS ref FROM skus s WHERE s.laboratory_id=$1 AND s.active
      AND NOT EXISTS(SELECT 1 FROM inventory_reorder_points rp WHERE rp.laboratory_id=s.laboratory_id AND rp.sku_id=s.id AND rp.active) ORDER BY s.code`},
  {id: 'envios_sin_ventana', modulo: 'Logística', detalle: 'Envíos abiertos o en ruta sin ventana de entrega', afecta: 'Entregas dentro de la ventana',
    sql: `SELECT code AS ref FROM logistics_shipments WHERE laboratory_id=$1 AND status IN ('abierta','resguardo','en_ruta') AND window_date IS NULL ORDER BY shipment_number`},
].filter(b => SEDES_ACTIVAS || b.id !== 'ordenes_sin_sede'); // sedes apagadas (dominio/sedes.js): sin brecha de sede
// Avisos de la auditoría de Inventarios que se muestran como brechas (qué indicador limitan).
const BRECHAS_INVENTARIO = {
  SOBRANTE_ENTREGADO: 'Valor en custodia y cierre del material de órdenes entregadas',
  EVENTOS_PENDIENTES: 'Reservas y disponibilidad de material',
};
async function hallazgos(c, ctx, reglas, conteos = {}) {
  const out = [];
  for (const regla of reglas) {
    let rows, total;
    if (Object.hasOwn(conteos, regla.id)) {
      total = conteos[regla.id];
      rows = total ? await filas(c, `${regla.sql} LIMIT 5`, [ctx.lab]) : [];
    } else {
      rows = await filas(c, `SELECT count(*) OVER ()::int AS total,ref FROM (${regla.sql}) q LIMIT 5`, [ctx.lab]);
      total = rows[0]?.total ?? 0;
    }
    const {sql, ...meta} = regla;
    out.push({...meta, conteo: total, ejemplos: rows.map(x => x.ref)});
  }
  return out;
}
// Coberturas medidas con su estado contra el umbral configurado (sin la conciliación de Inventarios).
export async function coberturasSalud(c, ctx, salidas = null) {
  salidas ??= await salidasSalud(c, ctx);
  const coberturas = [];
  for (const cb of COBERTURAS) {
    if (cb.fuente === 'finanzas' && !ctx.economia) {coberturas.push({id: cb.id, fuente: cb.fuente, titulo: cb.titulo, afecta: cb.afecta, restringida: true}); continue;}
    let x;
    if (cb.salidas) {
      x = await fila(c, 'SELECT $1::int AS num,$2::int AS den,CASE WHEN $2::int>0 THEN round(100.0*$1::int/$2::int,1)::text END AS pct', [salidas[cb.salidas], salidas.den]);
    } else if (cb.api) {
      // Equipos operativos (no retirados) con estación, según la lista de Equipos con la sesión de quien consulta.
      const eq = await equiposLista(ctx);
      if (eq.estado !== 'ok') {coberturas.push({id: cb.id, fuente: cb.fuente, titulo: cb.titulo, afecta: cb.afecta, restringida: eq.estado === 'restringido',
        sin_lectura: eq.estado !== 'restringido'}); continue;}
      const op = eq.datos.items.filter(i => i.status !== 'retirado');
      x = await fila(c, 'SELECT $1::int AS num,$2::int AS den,CASE WHEN $2::int>0 THEN round(100.0*$1::int/$2::int,1)::text END AS pct', [op.filter(i => i.station_id).length, op.length]);
    } else x = await fila(c, `SELECT q.num,q.den,CASE WHEN q.den>0 THEN round(100.0*q.num/q.den,1)::text END AS pct FROM (${cb.sql}) q`, [ctx.lab]);
    coberturas.push({id: cb.id, fuente: cb.fuente, titulo: cb.titulo, afecta: cb.afecta, num: x.num, den: x.den, pct: x.pct});
  }
  const minima = ctx.tablero?.cobertura_minima_pct ?? null;
  for (const cb of coberturas) {
    cb.estado = cb.restringida ? 'restringida' : cb.sin_lectura || cb.pct === null || cb.pct === undefined ? 'sin_datos' : minima === null ? 'sin_umbral'
      : (await fila(c, 'SELECT $1::numeric>=$2::numeric AS ok', [cb.pct, String(minima)])).ok ? 'ok' : 'advertencia';
  }
  return coberturas;
}
// Cobertura global (promedio simple de las medidas) y fuentes conectadas: los indicadores de salud que no necesitan la
// conciliación de Inventarios.
async function kpisCobertura(c, coberturas, fts) {
  const medidas = coberturas.filter(x => x.pct !== null && x.pct !== undefined);
  const global = medidas.length ? (await fila(c, 'SELECT round(avg(x::numeric),1)::text AS v FROM unnest($1::text[]) x', [medidas.map(x => x.pct)])).v : null;
  const conectadas = Object.values(fts).filter(f => f.conectada).length, totalFuentes = Object.keys(fts).length;
  return {conectadas, totalFuentes, kpis: [
    r('salud.cobertura_global', global, undefined, {periodo: 'Al corte', cobertura: `${medidas.length} cobertura(s) medida(s)`, sin_datos: 'Sin registros para medir cobertura.'}),
    r('salud.fuentes_conectadas', String(conectadas), undefined, {periodo: 'Al corte', cobertura: `${conectadas} de ${totalFuentes} fuentes previstas`}),
  ]};
}
export async function saludDato(c, ctx, {lecturasConcurrentes=false,auditoriaInventario=null}={}) {
  const traza=trazaSalud(ctx),medir=(nombre,fn)=>traza?traza.medir(nombre,fn):fn();
  const salidas = await medir('salidas',()=>salidasSalud(c, ctx));
  const coberturas = await medir('coberturas',()=>coberturasSalud(c, ctx, salidas));
  const conflictos = await medir('conflictos',()=>hallazgos(c, ctx, CONFLICTOS.filter(x => ctx.economia || !x.fuentes.includes('Cuentas por cobrar'))));
  const brechas = await medir('brechas',()=>hallazgos(c, ctx, BRECHAS, {salidas_sin_tecnico: salidas.salidas_sin_tecnico,
    salidas_sin_participacion: salidas.salidas_sin_participacion}));
  // Conciliación de Inventarios (auditoría de consistencia, dominio/consistencia-inventario.js): sus comprobaciones de error
  // son conflictos (libro ↔ saldo, custodia ↔ bitácora, reservas, devoluciones, cargos, costos congelados, bitácora de
  // comandos); el sobrante de trabajos entregados y la demanda sin procesar son brechas que se corrigen en Inventarios.
  // Cada comprobación con diferencias es su propio conflicto; si todas cuadran, una sola fila lo dice. Los ejemplos (folio,
  // artículo, lote, almacén) solo se muestran a quien consulta Inventarios.
  const inventario = await medir('inventario',()=>auditoriaInventario ? auditoriaInventario(c,{lab:ctx.lab})
    : auditarInventario(c, {labId: ctx.lab},{lecturasConcurrentes}));
  const errores = inventario.checks.filter(x => x.level === 'error');
  const refs = x => (ctx.inventario ? x.examples.map(e => e.ref) : []);
  for (const x of errores.filter(e => e.failures)) {
    conflictos.push({id: `inventario_${x.code.toLowerCase()}`, severidad: 'alta', fuentes: 'Inventarios (conciliación)', descripcion: x.description,
      conteo: x.failures, ejemplos: refs(x)});
  }
  if (errores.every(e => !e.failures)) {
    conflictos.push({id: 'inventario_conciliacion', severidad: 'alta', fuentes: 'Inventarios (conciliación)', conteo: 0, ejemplos: [],
      descripcion: `Conciliación de Inventarios: ${errores.length} comprobaciones sin diferencias (saldo ↔ libro, custodia ↔ bitácora, devoluciones, `
        + 'consumos, reservas, cargos, costos congelados y bitácora de comandos)'});
  }
  for (const x of inventario.checks.filter(e => BRECHAS_INVENTARIO[e.code])) {
    brechas.push({id: `inventario_${x.code.toLowerCase()}`, modulo: 'Inventarios', detalle: x.description, afecta: BRECHAS_INVENTARIO[x.code],
      conteo: x.failures, ejemplos: refs(x)});
  }
  const reglasConciliacion = conflictos.filter(x => !x.id.startsWith('inventario_')).length + errores.length;
  const fts = await medir('fuentes',()=>fuentes(c, ctx));
  const base = await medir('kpis',()=>kpisCobertura(c, coberturas, fts));
  const kpis = [
    ...base.kpis,
    r('salud.conflictos', String(conflictos.reduce((a, x) => a + x.conteo, 0)), undefined, {periodo: 'Al corte', cobertura: `${reglasConciliacion} regla(s) de conciliación evaluadas`}),
    r('salud.brechas', String(brechas.reduce((a, x) => a + x.conteo, 0)), undefined, {periodo: 'Al corte', cobertura: `${brechas.length} regla(s) de captura evaluadas`}),
  ];
  return {kpis, coberturas, conflictos, brechas, fuentes: fts, cobertura_minima_pct: ctx.tablero?.cobertura_minima_pct ?? null, total_fuentes: base.totalFuentes,
    conectadas: base.conectadas};
}
// Indicadores de salud pedidos (metas, portada, estrategias): la conciliación completa (conflictos y brechas) solo corre si se
// pide uno de esos dos; la cobertura global y las fuentes conectadas no la necesitan (H-09). Mismos valores que saludDato.
async function kpisSalud(c, ctx, ids) {
  if (ids.some(id => id === 'salud.conflictos' || id === 'salud.brechas')) return (await saludDato(c, ctx)).kpis;
  return (await kpisCobertura(c, await coberturasSalud(c, ctx), await fuentes(c, ctx))).kpis;
}

// ── Operacional: pronóstico semanal, precisión y retrabajos activos ──────────────────────────────
export const METODO_PRONOSTICO = 'media_semanal_entregas';
export async function pronostico(c, ctx) {
  const semanas = ctx.tablero?.semanas_base_pronostico ?? null;
  if (!semanas || !ctx.inicioSemana) {
    return {configurado: false, detalle: !semanas ? 'Configura las semanas base del pronóstico.' : 'Configura el día de inicio de semana (laboratorio.operacion).'};
  }
  const base = await filas(c, `WITH b AS (SELECT (clock_timestamp() AT TIME ZONE $2)::date AS hoy),s AS (SELECT b.hoy-((extract(isodow FROM b.hoy)::int-$3::int+7)%7) AS actual FROM b),
    w AS (SELECT (s.actual-7*g)::date AS inicio FROM s,generate_series(1,$4::int) g)
    SELECT w.inicio::text AS inicio,(w.inicio+6)::text AS fin,(SELECT count(*) FROM production_units pu WHERE pu.laboratory_id=$1
      AND pu.delivered_at>=(w.inicio::timestamp AT TIME ZONE $2) AND pu.delivered_at<((w.inicio+7)::timestamp AT TIME ZONE $2))::int AS entregadas
    FROM w ORDER BY w.inicio`, [ctx.lab, ctx.tz, ctx.inicioSemana, semanas]);
  const x = await fila(c, `WITH b AS (SELECT (clock_timestamp() AT TIME ZONE $1)::date AS hoy),s AS (SELECT b.hoy-((extract(isodow FROM b.hoy)::int-$2::int+7)%7) AS actual FROM b)
    SELECT (s.actual+7)::text AS proxima_inicio,(s.actual+13)::text AS proxima_fin,s.actual::text AS actual_inicio,
      round((SELECT avg(v) FROM unnest($3::int[]) v),2)::text AS promedio,round((SELECT avg(v) FROM unnest($3::int[]) v))::text AS proyectado FROM s`,
  [ctx.tz, ctx.inicioSemana, base.map(b => b.entregadas)]);
  return {configurado: true, metodo: METODO_PRONOSTICO, semanas_base: semanas, base, promedio: x.promedio, proyectado: x.proyectado,
    semana_actual: x.actual_inicio, proxima: {inicio: x.proxima_inicio, fin: x.proxima_fin},
    formula: `Promedio de UP entregadas por semana en las últimas ${semanas} semanas completas (estimación; la semana en curso no se incluye).`};
}
// Precisión del pronóstico (docs/ERP-ESTIMACIONES.md §1). Semana CERRADA = su último día es anterior a hoy (zona del
// laboratorio). Real = UP con entrega dentro de la semana. Precisión = máx(0, (1 − |real − pronóstico| ÷ pronóstico) × 100)
// con un decimal; con pronóstico 0 no hay precisión (motivo 'pronostico_cero') y la semana no cuenta. Promedio con un
// decimal de las semanas con precisión, entre las 26 instantáneas más recientes (incluidas las abiertas).
export const LIMITE_INSTANTANEAS = 26;
export async function precisionPronostico(c, ctx) {
  const rows = await filas(c, `SELECT f.id,f.week_start::text AS inicio,f.week_end::text AS fin,f.predicted_units::text AS pronostico,f.base_weeks AS semanas_base,
      ${isoText('f.created_at')} AS registrado_at,u.display_name AS registrado_por,f.week_end<$3::date AS cerrada,
      CASE WHEN f.week_end<$3::date THEN (SELECT count(*) FROM production_units pu WHERE pu.laboratory_id=f.laboratory_id
        AND pu.delivered_at>=(f.week_start::timestamp AT TIME ZONE $2) AND pu.delivered_at<((f.week_start+7)::timestamp AT TIME ZONE $2))::int END AS real
    FROM bi_forecast_snapshots f JOIN users u ON (u.laboratory_id,u.id)=(f.laboratory_id,f.created_by)
    WHERE f.laboratory_id=$1 AND f.method=$4 ORDER BY f.week_start DESC LIMIT ${LIMITE_INSTANTANEAS}`, [ctx.lab, ctx.tz, ctx.hoy, METODO_PRONOSTICO]);
  for (const x of rows) {
    if (!x.cerrada) {x.desvio = null; x.precision = null; x.motivo = 'abierta'; continue;}
    // Texto de numeric: la precisión acotada a 0 sale como '0' (escala de greatest), el resto con un decimal.
    const p = await fila(c, `SELECT ($1::int-$2::numeric)::text AS desvio,CASE WHEN $2::numeric>0 THEN greatest(0,round((1-abs($1::int-$2::numeric)/$2::numeric)*100,1))::text END AS precision`,
      [x.real, x.pronostico]);
    Object.assign(x, p, {motivo: p.precision === null ? 'pronostico_cero' : null});
  }
  const cerradas = rows.filter(x => x.precision !== null);
  const promedio = cerradas.length ? (await fila(c, 'SELECT round(avg(x::numeric),1)::text AS v FROM unnest($1::text[]) x', [cerradas.map(x => x.precision)])).v : null;
  return {historial: rows, semanas_cerradas: cerradas.length, semanas_excluidas: rows.filter(x => x.motivo === 'pronostico_cero').length,
    limite_instantaneas: LIMITE_INSTANTANEAS, promedio};
}
// `total` cuenta todos los activos; `items` trae hasta TOPE_FILAS, los más antiguos primero.
export async function retrabajosActivos(c, ctx) {
  const rows = await filas(c, `SELECT count(*) OVER ()::int AS total,rw.code,rw.origin AS origen,rw.reason AS motivo,rw.status AS estado,${isoText('rw.created_at')} AS creado_at,($2::date-(rw.created_at AT TIME ZONE $3)::date) AS dias,
    pu.code AS unidad,oa.folio,s.code AS estacion,s.label AS estacion_label
    FROM reworks rw JOIN production_units pu ON (pu.laboratory_id,pu.id)=(rw.laboratory_id,rw.unit_id) JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(rw.laboratory_id,rw.order_id)
    JOIN stations s ON (s.laboratory_id,s.id)=(rw.laboratory_id,rw.station_id) WHERE rw.laboratory_id=$1 AND rw.status<>'completado' ORDER BY rw.created_at
    LIMIT ${TOPE_FILAS}`, [ctx.lab, ctx.hoy, ctx.tz]);
  return {total: rows[0]?.total ?? 0, items: rows.map(({total: _t, ...x}) => x)};
}

// ── Valor vigente de indicadores sueltos (estrategias y observaciones de metas) ──────────────────
const CALCULADORES = {
  produccion: (c, ctx, w) => kpisProduccion(c, ctx, w), calidad: (c, ctx, w) => kpisCalidad(c, ctx, w), productividad: (c, ctx, w) => kpisProductividad(c, ctx, w),
  rentabilidad: (c, ctx, w) => kpisRentabilidad(c, ctx, w), clientes: (c, ctx, w) => kpisClientes(c, ctx, w), finanzas: (c, ctx, w) => kpisFinanzas(c, ctx, w),
  inventario: (c, ctx, w) => kpisInventario(c, ctx, w), logistica: (c, ctx, w) => kpisLogistica(c, ctx, w), equipos: (c, ctx) => kpisEquipos(c, ctx),
  salud: (c, ctx, w, ids) => kpisSalud(c, ctx, ids),
  operacional: async (c, ctx) => {
    const p = await precisionPronostico(c, ctx);
    return [r('operacional.precision_pronostico', p.promedio, undefined, {periodo: 'Semanas cerradas', cobertura: `${p.semanas_cerradas} semana(s) cerrada(s)`,
      sin_datos: 'Sin historial: aún no hay semanas cerradas con pronóstico registrado.'})];
  },
};
export async function indicadores(c, ctx, ids, w) {
  const grupos = [...new Set(ids.map(id => id.split('.')[0]))].filter(g => CALCULADORES[g]);
  const crudos = new Map();
  // Un indicador puede venir de dos grupos (p. ej., calidad.fpy también en productividad): se toma una sola vez.
  for (const g of grupos) for (const x of await CALCULADORES[g](c, ctx, w, ids)) if (ids.includes(x.id) && !crudos.has(x.id)) crudos.set(x.id, x);
  return finalizar(c, ctx, [...crudos.values()], w);
}
// Indicadores fuera de su meta configurada (observaciones derivadas; no son decisiones automáticas).
export async function fueraDeMeta(c, ctx, w) {
  const ids = Object.keys(ctx.metas).filter(id => KPIS[id]?.meta && !KPIS[id].pendiente && puedeVer(ctx, id));
  if (ctx.metaOtd !== null && ctx.metaOtd !== undefined) ids.push('logistica.entregas_a_tiempo');
  if (!ids.length) return {configuradas: false, items: []};
  const kpis = await indicadores(c, ctx, ids, w);
  return {configuradas: true, evaluadas: kpis.filter(k => k.meta && k.estado === 'ok').length,
    items: kpis.filter(k => k.meta && k.meta.cumple === false).map(k => ({id: k.id, label: k.label, valor: k.valor, unidad: k.unidad, meta: k.meta.valor, bueno: k.bueno, periodo: k.periodo}))};
}
