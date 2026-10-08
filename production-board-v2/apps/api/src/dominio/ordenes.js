import {randomUUID} from 'node:crypto';
import {fail, currentSettings, requireSettings, labToday} from '../comun.js';
import {porDecidir} from './ingreso-neto.js';

// Estado general de la orden para el tablero, DERIVADO (SPEC-02:412-457): revisión → aprobación → UP en flujo →
// todas listas (liberadas por Calidad y en Entrega) → entrega registrada. `u` es el agregado lateral de sus UP.
export const ESTADO_GENERAL_SQL = `CASE
 WHEN oa.cancelled_at IS NOT NULL THEN 'cancelada'
 WHEN oa.review_status<>'revisada_conforme' THEN 'en-revision'
 WHEN oa.delivered_at IS NOT NULL THEN 'entregada'
 WHEN coalesce(u.total,0)=0 THEN 'aprobada'
 WHEN oa.incorporation_status='incorporada' AND u.listas+u.entregadas=u.total THEN 'terminada'
 ELSE 'en-proceso' END`;
export const UNIDADES_LATERAL = `LEFT JOIN LATERAL (SELECT count(*)::int AS total,
  count(*) FILTER (WHERE pu.status='entregada')::int AS entregadas, count(*) FILTER (WHERE pu.status='lista')::int AS listas,
  count(*) FILTER (WHERE pu.status='en_flujo')::int AS en_flujo, count(*) FILTER (WHERE pu.status='cancelada')::int AS canceladas,
  (array_agg(DISTINCT st.code) FILTER (WHERE pu.status IN ('en_flujo','lista'))) AS estaciones
 FROM production_units pu JOIN stations st ON (st.laboratory_id,st.id)=(pu.laboratory_id,pu.station_id)
 WHERE pu.laboratory_id=o.laboratory_id AND pu.order_id=o.id) u ON true`;

// AUD-04 (David, 2026-10-06; migración 072): la orden llegó alguna vez a «Terminada» (marca order_terminations, que pone la base
// cuando su última unidad queda lista). Ya no se cancela aunque una unidad haya vuelto a producción.
export async function llegoATerminada(c, config, orderId) {
  return (await c.query('SELECT 1 FROM order_terminations WHERE laboratory_id=$1 AND order_id=$2', [config.labId, orderId])).rowCount === 1;
}
// H-105 (auditoría del 2026-10-06): tope del motivo de una cancelación. Con su prefijo («Orden <folio> cancelada: », y el código de la
// unidad en la custodia del bulto, o el trabajo en la acción de la reserva: menos de 100 caracteres con el folio más largo posible)
// cabe entero en cada registro de 500 caracteres donde se copia; antes se aceptaban 1000 y se recortaban en silencio.
export const MOTIVO_CANCELACION_MAX = 400;

// V-050 y V-051 (SPEC R-122 y R-123; H-92): la fecha deseada no puede ser anterior a hoy y la de recepción no puede ser posterior a
// hoy, las dos en la zona del laboratorio. Se comprueban al capturar (orders.js) y al cambiarlas (registrarCambioCabecera).
export async function validarFechasCabecera(c, config, {requestedDueDate, receivedAt}) {
  if (requestedDueDate == null && receivedAt == null) return;
  const hoy = await labToday(c, config);
  if (requestedDueDate != null && requestedDueDate < hoy) {
    fail(422, 'FECHA_DESEADA_PASADA', `La fecha deseada (${requestedDueDate}) ya pasó. Elija hoy o una fecha posterior.`);
  }
  if (receivedAt != null) {
    const dia = (await c.query('SELECT ($1::timestamptz AT TIME ZONE $2)::date::text AS d', [receivedAt, config.laboratoryTimezone])).rows[0].d;
    if (dia > hoy) fail(422, 'FECHA_FUTURA', `La fecha de recepción no puede ser posterior a hoy (${hoy}).`);
  }
}

// Saldo y estado de cobro por orden (sin cargo = la orden aún no se aprueba). Fecha de corte = hoy del laboratorio.
export const COBRO_LATERAL = `LEFT JOIN LATERAL (SELECT ch.id AS charge_id,ch.folio AS charge_folio,ch.amount,ch.due_date,
  ch.amount-coalesce((SELECT sum(a.amount) FROM payment_applications a WHERE a.laboratory_id=ch.laboratory_id AND a.charge_id=ch.id),0)
   -coalesce((SELECT sum(x.amount) FROM charge_credits x WHERE x.laboratory_id=ch.laboratory_id AND x.charge_id=ch.id),0) AS balance
 FROM charges ch WHERE ch.laboratory_id=o.laboratory_id AND ch.order_id=o.id AND ch.kind='orden') cx ON true`;
// AUD-87 (David, 2026-10-08): el cargo de la orden (alias cx de COBRO_LATERAL, orden o) está «por decidir»: orden cancelada antes
// de producción con saldo y sin decisión «se cobra» vigente (porDecidir, AUD-59, AUD-69 y AUD-81; la misma definición de Finanzas
// y Dentistas). La lista de Órdenes lo usa para su estado administrativo propio y la vista previa del portal para «en revisión».
export const POR_DECIDIR_SQL = `coalesce(cx.balance>0 AND ${porDecidir('o.laboratory_id', 'o.id', 'cx.charge_id')},false)`;
// Estado administrativo de cobro de la orden: sin-cargo | pagado | por-decidir | vencido | pendiente. AUD-87: lo por decidir
// (row.por_decidir, POR_DECIDIR_SQL) tiene su propio estado, nunca «vencido» ni «pendiente»; tras «se cobra» deja de estarlo y
// vuelve a su estado normal (vencido si ya venció).
export function estadoCobro(row, today) {
  if (!row.charge_id) return 'sin-cargo';
  if (Number(row.balance) <= 0) return 'pagado';
  if (row.por_decidir) return 'por-decidir';
  return String(row.due_date) < today ? 'vencido' : 'pendiente';
}

// Lista de precios aplicable y origen del precio (`price_source`, de dónde salen la lista y el descuento; R-99):
//  · 'cliente': la lista propia del cliente, si la tiene. Su precio especial gana sobre el segmento y en sus líneas no se
//    aplican ni la lista ni el descuento del segmento (R-98, DEC-CAP-51 b: no se acumulan dos rebajas que nadie pactó);
//  · 'segmento': si no, la lista y el descuento de su segmento, salvo que `comercial.precios.precio_por_segmento` esté
//    apagado o el segmento inactivo. Un segmento sin lista propia aplica su descuento sobre la lista por defecto (R-96: el
//    segmento es un % sobre la lista); también es 'segmento', porque de él sale el descuento;
//  · 'predeterminada': si no, la lista por defecto activa, sin descuento (también con un segmento sin lista ni descuento).
// Un precio retirado de la lista (037) no cotiza: cuenta como faltante.
export async function cotizar(c, config, orderId) {
  const ctx = (await c.query(`SELECT o.customer_id,cp.price_list_id AS customer_list,cs.price_list_id AS segment_list,
    coalesce(cs.discount_pct,0)::text AS discount_pct,coalesce(cs.discount_pct,0)>0 AS segment_discount,cs.name AS segment_name,cs.active AS segment_active,
    (SELECT pl.id FROM price_lists pl WHERE pl.laboratory_id=o.laboratory_id AND pl.is_default AND pl.active) AS default_list
    FROM orders o LEFT JOIN customer_profiles cp ON (cp.laboratory_id,cp.customer_id)=(o.laboratory_id,o.customer_id)
    LEFT JOIN customer_segments cs ON (cs.laboratory_id,cs.id)=(cp.laboratory_id,cp.segment_id)
    WHERE o.laboratory_id=$1 AND o.id=$2`, [config.labId, orderId])).rows[0];
  if (!ctx) fail(404, 'NO_ENCONTRADO');
  const reglas = (await currentSettings(c, config, 'comercial.precios'))?.payload ?? null;
  // El segmento solo cotiza si el cliente no tiene lista propia (R-98).
  const usarSegmento = ctx.customer_list === null && reglas?.precio_por_segmento !== false && ctx.segment_active !== false;
  const listId = ctx.customer_list ?? (usarSegmento ? ctx.segment_list : null) ?? ctx.default_list;
  const discount = usarSegmento ? ctx.discount_pct : '0';
  // El origen nombra a quien fija el precio, sin cambiar importes (R3 de la revisión de la etapa 3): un segmento sin lista pero
  // con descuento rebaja la lista por defecto y es 'segmento', no 'predeterminada'.
  const priceSource = !listId ? null : ctx.customer_list !== null ? 'cliente'
    : usarSegmento && (ctx.segment_list !== null || ctx.segment_discount) ? 'segmento' : 'predeterminada';
  // Toda la aritmética en numeric de PostgreSQL. AUD-26 (David, 2026-10-06; R4 de la revisión de la etapa 3): manda la SPEC
  // (R-96, §7.0). El precio unitario con el descuento del segmento se redondea al centavo, mitad hacia arriba (round de
  // numeric redondea las mitades alejándose de cero), y se multiplica por la cantidad; con una cantidad con decimales
  // (AUD-01, hasta dos) el importe de la línea también se redondea al centavo, mitad hacia arriba (DP1). Sin descuento, el
  // precio unitario es el de la lista. El total es la suma exacta de las líneas y no se redondea (FIN-16 b sustituida; H-73).
  // Así cotización, order_price_lines, cargo y el oráculo (tests/oraculo/calc-spec.mjs, precioPorRegla) coinciden, y el
  // ingreso de cada UP (su línea congelada) suma el cargo de la orden (H-71). `unit_price` sigue siendo el precio de la lista
  // (el que se congela en order_price_lines, con el descuento en order_admin); `discounted_unit_price` es el que se
  // multiplica por la cantidad. `added`: el trabajo se agregó al corregir la orden (039; AUD-28 lo dice del que no tiene precio).
  const lines = (await c.query(`SELECT w.id AS work_id,w.position,v.catalog_item_id,cv.display_name,v.quantity::text AS quantity,v.unit,
    pli.price::text AS unit_price,n.precio::text AS discounted_unit_price,round(n.precio*v.quantity,2)::text AS line_amount,
    EXISTS(SELECT 1 FROM order_events e WHERE e.laboratory_id=w.laboratory_id AND e.order_id=w.order_id AND e.type='orden_corregida'
      AND e.data->'added_works' @> jsonb_build_array(jsonb_build_object('work_id',w.id))) AS added
    FROM works w JOIN work_versions v ON (v.laboratory_id,v.work_id,v.work_revision)=(w.laboratory_id,w.id,w.work_revision)
    JOIN catalog_items ci ON (ci.laboratory_id,ci.id)=(v.laboratory_id,v.catalog_item_id)
    JOIN catalog_item_versions cv ON (cv.laboratory_id,cv.item_id,cv.version)=(v.laboratory_id,v.catalog_item_id,v.catalog_item_version)
    LEFT JOIN price_list_items pli ON (pli.laboratory_id,pli.price_list_id,pli.catalog_item_id)=(w.laboratory_id,$3,v.catalog_item_id) AND pli.retired_at IS NULL
    CROSS JOIN LATERAL (SELECT round(pli.price*(1-$4::numeric/100),2) AS precio) n
    WHERE w.laboratory_id=$1 AND w.order_id=$2 AND w.retired_at IS NULL ORDER BY w.position`, [config.labId, orderId, listId, discount])).rows;
  // AUD-28 (David, 2026-10-06; R7): la cotización dice qué concepto no tiene precio: su trabajo (o trabajo agregado al
  // corregir) y su variante. Sin lista aplicable, ninguno tiene precio.
  const sinPrecio = l => ({work_id: l.work_id, position: l.position, display_name: l.display_name, added: l.added});
  const missing = lines.filter(l => !listId || l.unit_price === null).map(sinPrecio);
  let total = null;
  if (!missing.length && listId) {
    total = (await c.query('SELECT coalesce(sum(x::numeric),0)::numeric(14,2)::text AS total FROM unnest($1::text[]) x', [lines.map(l => l.line_amount)])).rows[0].total;
  }
  return {customer_id: ctx.customer_id, price_list_id: listId, price_source: priceSource, discount_pct: discount, segment_name: ctx.segment_name,
    lines, missing_prices: missing, total, reglas_configuradas: !!reglas};
}

// Fecha compromiso sugerida a partir de `produccion.plazos` (días por línea × factor de prioridad). Solo sugerencia.
export async function sugerirCompromiso(c, config, orderId, priority) {
  const plazos = (await currentSettings(c, config, 'produccion.plazos'))?.payload;
  if (!plazos) return null;
  const lines = (await c.query(`SELECT DISTINCT pl.code FROM works w JOIN work_versions v ON (v.laboratory_id,v.work_id,v.work_revision)=(w.laboratory_id,w.id,w.work_revision)
    JOIN catalog_item_routing r ON (r.laboratory_id,r.catalog_item_id)=(v.laboratory_id,v.catalog_item_id)
    JOIN production_lines pl ON (pl.laboratory_id,pl.id)=(r.laboratory_id,r.line_id) WHERE w.laboratory_id=$1 AND w.order_id=$2 AND w.retired_at IS NULL`,
  [config.labId, orderId])).rows.map(r => r.code);
  const dias = Math.max(...(lines.length ? lines : ['otros']).map(l => plazos.dias_por_linea[l] ?? plazos.dias_por_linea.otros ?? 0));
  if (!dias) return null;
  const factor = plazos.factor_prioridad[priority] ?? 1;
  const today = await labToday(c, config);
  return (await c.query('SELECT ($1::date + ceil($2::numeric*$3::numeric)::int)::text AS d', [today, dias, factor])).rows[0].d;
}

// Cuenta del cliente: ficha de concurrencia; se crea la primera vez que se necesita.
export async function bloquearCuenta(c, config, customerId) {
  await c.query('INSERT INTO customer_account_state(laboratory_id,customer_id) VALUES($1,$2) ON CONFLICT DO NOTHING', [config.labId, customerId]);
  return (await c.query('SELECT revision::text AS revision FROM customer_account_state WHERE laboratory_id=$1 AND customer_id=$2 FOR UPDATE', [config.labId, customerId])).rows[0];
}
export async function avanzarCuenta(c, config, customerId) {
  await c.query('UPDATE customer_account_state SET revision=revision+1 WHERE laboratory_id=$1 AND customer_id=$2', [config.labId, customerId]);
}

// Cargo de la orden al aprobar (decisión 2026-10-02) y aplicación automática de anticipos por antigüedad. Las aplicaciones
// automáticas llevan la operación y la persona que crean el cargo: así las reconoce la cancelación antes de producción para
// desaplicarlas (AUD-07, modulos/tablero-ordenes.js, cancelarOrden). DEC-CAP-36 moverá el cargo y esta aplicación al paso a
// producción (F3 de la captura); entonces antes de producción no habrá cargo ni anticipo que desaplicar (H-100).
export async function crearCargoDeOrden(c, config, {orderId, customerId, folio, amount, actor, operation}) {
  const credito = (await requireSettings(c, config, 'finanzas.credito')).payload;
  const perfil = (await c.query('SELECT credit_days FROM customer_profiles WHERE laboratory_id=$1 AND customer_id=$2', [config.labId, customerId])).rows[0];
  const dias = perfil?.credit_days ?? credito.dias_credito_default;
  const today = await labToday(c, config);
  await bloquearCuenta(c, config, customerId);
  const chargeId = randomUUID();
  const charge = (await c.query(`INSERT INTO charges(laboratory_id,id,customer_id,order_id,kind,concept,amount,issued_on,due_date,created_by,operation_id)
    VALUES($1,$2,$3,$4,'orden',$5,$6,$7::date,$7::date+$8::int,$9,$10) RETURNING folio,due_date::text AS due_date`,
    [config.labId, chargeId, customerId, orderId, `Orden ${folio}`, amount, today, dias, actor, operation])).rows[0];
  let restante = amount;
  const anticipos = (await c.query(`SELECT p.id,(p.amount-coalesce(sum(a.amount),0))::text AS disponible FROM payments p
    LEFT JOIN payment_applications a ON (a.laboratory_id,a.payment_id)=(p.laboratory_id,p.id)
    WHERE p.laboratory_id=$1 AND p.customer_id=$2 AND p.reversed_at IS NULL GROUP BY p.id,p.amount,p.received_on,p.payment_number
    HAVING p.amount-coalesce(sum(a.amount),0)>0 ORDER BY p.received_on,p.payment_number`, [config.labId, customerId])).rows;
  const aplicados = [];
  for (const anticipo of anticipos) {
    if (Number(restante) <= 0) break;
    const monto = (await c.query('SELECT least($1::numeric,$2::numeric)::text AS m', [restante, anticipo.disponible])).rows[0].m;
    await c.query('INSERT INTO payment_applications(laboratory_id,id,payment_id,charge_id,amount,applied_by,operation_id) VALUES($1,$2,$3,$4,$5,$6,$7)',
      [config.labId, randomUUID(), anticipo.id, chargeId, monto, actor, operation]);
    restante = (await c.query('SELECT ($1::numeric-$2::numeric)::text AS r', [restante, monto])).rows[0].r;
    aplicados.push({payment_id: anticipo.id, amount: monto});
  }
  await avanzarCuenta(c, config, customerId);
  return {charge_id: chargeId, folio: charge.folio, due_date: charge.due_date, anticipos_aplicados: aplicados, credit_days: String(dias)};
}

export async function eventoOrden(c, config, {orderId, actor = null, type, title, detail = null, stationId = null, unitId = null, data = {}, kind = 'ocurrido'}) {
  await c.query(`INSERT INTO order_events(laboratory_id,id,order_id,actor_id,kind,type,title,detail,station_id,unit_id,data) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
    [config.labId, randomUUID(), orderId, actor, kind, type, title, detail, stationId, unitId, data]);
}
