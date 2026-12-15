import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {ApiError} from '../security.js';
import {parse, uuid} from '../contracts.js';
import {readRoute, commandRoute, receiptFrom, labScope, revision, shortText, optionalText, fail, guarded, audit, isoDate, labToday,
  notify, marcarLeidoParaTodos, currentSettings, requireSettings, isoText, atText, cursorFor, page, AT, ID, cursorParam, limitParam} from '../comun.js';
import {registrarEntidadArchivo, entidadArchivo} from '../dominio/archivos.js';
import {FACTURAS_CTE, PAGOS_PROVEEDOR_CTE, RECEPCIONES_CTE, ESTADO_FACTURA_SQL, ESTADO_PAGO_PROVEEDOR_SQL, DIAS_VENCIDA_SQL, OC_FACTURABLES,
  revisionProveedor, avanzarProveedor, bloquearProveedor, comprobarSaldosProveedor, proveedor, diasCredito, validarAplicacionesProveedor, insertarAplicacionesProveedor,
  estadoPagoProveedor, resumenCxp, aplicarNotasCredito, comprobarNotasCredito, NOTAS_CTE} from '../dominio/finanzas-cxp.js';
import {patronBusqueda, tramosAging, TRAMO_SQL} from '../dominio/finanzas.js';
import {folio} from '../dominio/inventarios.js';

// Finanzas · Compras y cuentas por pagar (fase 2, migración 034). Las compras (solicitudes, OC, recepciones con costo y
// proveedores) son de Inventarios (026) y aquí solo se leen; Finanzas captura la factura del proveedor contra la OC o sus
// recepciones, la paga (aplicaciones con signo) y la reversa con motivo. Sin cálculo fiscal: el importe de la factura es
// el del documento. Permisos (alcance laboratorio, evaluados en el servidor):
//  · leer: finanzas.leer o finanzas.cxp · capturar/anular facturas y registrar/aplicar pagos: finanzas.cxp;
//  · reversar un pago a proveedor: finanzas.cxp y finanzas.reversar (motivo obligatorio).
const LEER = ['finanzas.leer', 'finanzas.cxp'];
const CXP = ['finanzas.cxp'];
// AUD-40 (David, 2026-10-07; R18): otra excepción acotada de DEC-5, como AUD-21. Quien tiene el permiso de cuentas por pagar ve
// el precio de lo que paga: los precios de compra que vienen de Inventarios (costo unitario de cada línea de la OC y de cada
// línea recibida) y lo que se calcula con ellos (valor pedido, valor recibido, comprometido, recibido sin factura y la
// conciliación contra lo recibido). También quien tiene el permiso de costos. Quien solo lee Finanzas (p. ej. Dirección) los
// recibe vacíos, con `precios_visibles: false`; los importes de facturas, pagos y saldos del proveedor siguen con la lectura de
// Finanzas. No abre nada más: los costos de lotes, la valuación y el kardex siguen solo con inventario.costos.
const verPreciosCompra = auth => labScope(auth, 'finanzas.cxp') || labScope(auth, 'inventario.costos');
const idParam = z.strictObject({id: uuid});
const MONEY2 = /^(0|[1-9][0-9]{0,11})(\.[0-9]{1,2})?$/;
const importe = z.string().max(15).regex(MONEY2).refine(v => /[1-9]/.test(v), 'importe no positivo');
const aplicaciones = z.array(z.strictObject({invoice_id: uuid, amount: importe})).max(100)
  .refine(v => new Set(v.map(a => a.invoice_id)).size === v.length, 'factura repetida en las aplicaciones');
const busqueda = z.string().trim().max(120).optional();
const FOLIO_OC = col => folio('OC', col);

// AUD-14 (b) (David, 2026-10-06; H-96, migración 074): conciliación a tres vías. La factura se registra siempre y se compara, al
// registrarse, con lo recibido que ampara y con el total neto de la OC (sus líneas a su costo, más lo ya facturado de esa OC en
// facturas vigentes), con la tolerancia (%) de finanzas.cxp. La tolerancia viene vacía: mientras el laboratorio no la fije, toda
// diferencia cuenta. Lo que excede (el mayor de los dos excesos; toda la factura si la OC tiene líneas sin costo) no se paga sin
// la autorización de otra persona, con motivo: quien registró la factura no la autoriza. AUD-14 no dice con qué permiso se
// autoriza: se usa el de cuentas por pagar (finanzas.cxp), sin permiso nuevo. La base repite la regla
// (check_supplier_application_excess). Una factura anterior a la 074 no tiene comparación guardada y se paga como antes.
// AUD-110 (David, 2026-10-08; migración 075): la tolerancia sigue siendo un porcentaje vacío de fábrica. Si llegan recepciones de la
// OC después de registrar la factura y se amparan en ella (ampararRecepcionesFactura), el excedente se recalcula con lo recibido que
// ampara ahora y puede dejar de pedir autorización. «Lo autoriza otra persona» se puede apagar en Configuración (finanzas.cxp,
// excedente_autoriza_otra_persona) con motivo y bitácora, como AUD-09: apagada, quien registró la factura también autoriza su
// excedente y queda escrito como excepción. La base repite las dos cosas (075). AUD-116: apagarla exige «Política de pagos manuales».
// AUD-117 (David, 2026-10-08; migración 078): se confirma «Amparar recepciones» (quien concilia elige) y la tolerancia guardada al
// registrar. El excedente se recalcula con lo vigente (recalcularExcedentes): lo recibido que ampara (sus recepciones, netas de
// correcciones) y lo facturado antes de ella en facturas vigentes de su OC, con el total de la OC y la tolerancia guardados; puede
// subir o bajar. Se recalcula al amparar recepciones, al anular otra factura de la misma OC y al corregir una recepción que ampara
// (Inventarios). Cada autorización cubre el excedente que la factura tenía al autorizarse; si sube por encima de lo autorizado, lo
// nuevo vuelve a pedir autorización (otra autorización, con las mismas reglas). La base lo repite (078).
const EXCEDENTE_SQL = `round(greatest(0,$1::numeric-$2::numeric*(1+coalesce($5::numeric,0)/100),
  CASE WHEN $3::numeric IS NULL THEN $1::numeric ELSE least($1::numeric,$4::numeric+$1::numeric-$3::numeric*(1+coalesce($5::numeric,0)/100)) END),2)::numeric(14,2)::text`;
// AUD-117: lo cubierto por las autorizaciones de una factura (el mayor excedente autorizado; 0 sin autorización).
const CUBIERTO_SQL = a => `coalesce((SELECT max(z.authorized_excess) FROM supplier_invoice_excess_authorizations z WHERE z.laboratory_id=${a}.laboratory_id
  AND z.invoice_id=${a}.id),0)`;
// Lo aplicado a una factura no pasa de su importe menos lo que excede sin autorizar (el excedente menos lo cubierto).
async function exigirExcedenteAutorizado(c, config, aplicaciones) {
  const positivas = aplicaciones.filter(a => /[1-9]/.test(a.amount));
  if (!positivas.length) return;
  const rows = (await c.query(`SELECT i.id,i.folio,(i.excess-${CUBIERTO_SQL('i')})::numeric(14,2)::text AS sin_autorizar,
      (i.amount-(i.excess-${CUBIERTO_SQL('i')}))::numeric(14,2)::text AS pagable,
      (coalesce((SELECT sum(a.amount) FROM supplier_payment_applications a WHERE a.laboratory_id=i.laboratory_id AND a.invoice_id=i.id),0)
      +coalesce((SELECT sum(a.amount) FROM supplier_credit_note_applications a WHERE a.laboratory_id=i.laboratory_id AND a.invoice_id=i.id),0))::numeric(14,2)::text AS aplicado
    FROM supplier_invoices i WHERE i.laboratory_id=$1 AND i.id=ANY($2::uuid[]) AND i.excess>${CUBIERTO_SQL('i')}`, [config.labId, positivas.map(a => a.invoice_id)])).rows;
  for (const f of rows) {
    const a = positivas.find(x => x.invoice_id === f.id);
    const excede = (await c.query('SELECT $1::numeric+$2::numeric>$3::numeric AS x', [f.aplicado, a.amount, f.pagable])).rows[0].x;
    if (excede) {
      fail(409, 'EXCEDENTE_SIN_AUTORIZACION', `${f.folio} excede lo recibido o la OC en ${f.sin_autorizar} sin autorizar: sin la autorización de otra persona se pagan hasta ${f.pagable} `
        + `(ya aplicado ${f.aplicado}). Pide que otra persona con cuentas por pagar autorice el excedente`);
    }
  }
}

// AUD-117: recalcula con lo vigente el excedente de facturas vigentes con comparación guardada (074) de UNA orden de compra; las
// demás (anuladas o anteriores a la 074) no cambian. `invoiceIds` limita a esas facturas; sin él, todas las de la OC. Bloquea la
// cuenta del proveedor antes que las facturas (el orden de los comandos de CxP) y las facturas por id. Si alguna cambia, deja en la
// bitácora si pedía y si pide autorización, sin importes (AUD-40), con el motivo del recálculo, y devuelve las que cambiaron
// [{invoice_id, folio, excess_before, excess, pedia, pide}]. Quien llama avanza la revisión del proveedor si cambió alguna.
// Con `auditar: false`, la bitácora es la del comando que llama (p. ej. amparar, que ya anota si pedía y si pide).
// AUD-126 (2026-10-08): si el excedente sube y lo nuevo pide autorización, avisa a quien autoriza excedentes (finanzas.cxp; con «lo
// autoriza otra persona» encendida, menos quien registró la factura) con su propio tipo de aviso, sin importes (AUD-40: la
// audiencia de la regla se puede cambiar en Configuración › Avisos y el aviso no lleva lo que sale de los precios de compra). Si
// deja de pedir autorización, ese aviso queda resuelto.
// AUD-127 (2026-10-08; 079): si además lo ya aplicado pasa de lo que ahora se paga sin autorización, no se revierte ningún pago:
// la factura queda marcada «pagada por encima de lo autorizado» (supplier_invoice_overpayment_marks, con su bitácora). Con la regla
// encendida pide una autorización posterior de otra persona con cuentas por pagar (la de siempre); apagada, solo queda la marca.
// La marca exige `actor` y `operation` (la operación del comando que recalcula).
export async function recalcularExcedentes(c, config, {purchaseOrderId, invoiceIds = null, actor = null, operation = null, motivo = null, auditar = true}) {
  const oc = (await c.query('SELECT supplier_id FROM inventory_purchase_orders WHERE laboratory_id=$1 AND id=$2', [config.labId, purchaseOrderId])).rows[0];
  if (!oc) return [];
  await bloquearProveedor(c, config, oc.supplier_id);
  const facturas = (await c.query(`SELECT i.id,i.folio,i.created_by,i.amount::text AS amount,i.order_total::text AS order_total,i.tolerance_pct::text AS tolerance_pct,
      i.received_value::text AS received_value,i.invoiced_before::text AS invoiced_before,i.excess::text AS excess,${CUBIERTO_SQL('i')}::text AS cubierto
    FROM supplier_invoices i WHERE i.laboratory_id=$1 AND i.purchase_order_id=$2 AND i.cancelled_at IS NULL AND i.excess IS NOT NULL
      AND ($3::uuid[] IS NULL OR i.id=ANY($3::uuid[])) ORDER BY i.id FOR UPDATE`, [config.labId, purchaseOrderId, invoiceIds])).rows;
  const cambios = [];
  for (const f of facturas) {
    const v = (await c.query(`SELECT
        (SELECT round(coalesce(sum(rl.quantity*rl.unit_cost),0),2) FROM supplier_invoice_receipts s
          JOIN inventory_purchase_receipt_lines_net rl ON (rl.laboratory_id,rl.receipt_id)=(s.laboratory_id,s.receipt_id)
          WHERE s.laboratory_id=$1 AND s.invoice_id=$2)::numeric(14,2)::text AS recibido,
        (SELECT coalesce(sum(o.amount),0) FROM supplier_invoices o WHERE o.laboratory_id=$1 AND o.purchase_order_id=i.purchase_order_id
          AND o.cancelled_at IS NULL AND o.invoice_number<i.invoice_number)::numeric(14,2)::text AS antes
      FROM supplier_invoices i WHERE i.laboratory_id=$1 AND i.id=$2`, [config.labId, f.id])).rows[0];
    const excedente = (await c.query(`SELECT ${EXCEDENTE_SQL} AS e`, [f.amount, v.recibido, f.order_total, v.antes, f.tolerance_pct])).rows[0].e;
    if (v.recibido === f.received_value && v.antes === f.invoiced_before && excedente === f.excess) continue;
    await guarded({P0001: [409, 'EXCEDENTE_RECALCULO', 'las recepciones o las facturas de la orden de compra cambiaron mientras se recalculaba; vuelve a intentarlo']},
      () => c.query('UPDATE supplier_invoices SET received_value=$3::numeric,invoiced_before=$4::numeric,excess=$5::numeric WHERE laboratory_id=$1 AND id=$2',
        [config.labId, f.id, v.recibido, v.antes, excedente]));
    const pide = (await c.query('SELECT $1::numeric>$2::numeric AS p, $3::numeric>$2::numeric AS antes', [excedente, f.cubierto, f.excess])).rows[0];
    cambios.push({invoice_id: f.id, folio: f.folio, excess_before: f.excess, excess: excedente, pedia: pide.antes, pide: pide.p});
    const sube = (await c.query('SELECT $1::numeric>$2::numeric AS s', [excedente, f.excess])).rows[0].s;
    if (auditar) await audit(c, config, {actor, operation, module: 'finanzas', entity: 'factura_proveedor', entityId: f.id, action: 'excedente_factura_recalculado',
      data: {folio: f.folio, motivo, requires_authorization_before: pide.antes, requires_authorization: pide.p, sube}});
    if (!pide.p) {
      await marcarLeidoParaTodos(c, config, {kind: 'finanzas.excedente_subio', entity: 'factura_proveedor', entityId: f.id});
      continue;
    }
    if (!sube) continue;
    const regla = await reglaOtraPersona(c, config);
    // AUD-127: lo aplicado contra lo que se paga sin autorización (su importe menos lo que excede sin autorizar).
    const pagada = actor && operation && (await c.query(`SELECT (SELECT coalesce(sum(a.amount),0) FROM supplier_payment_applications a WHERE a.laboratory_id=$1 AND a.invoice_id=$5)
      +(SELECT coalesce(sum(a.amount),0) FROM supplier_credit_note_applications a WHERE a.laboratory_id=$1 AND a.invoice_id=$5)>$2::numeric-($3::numeric-$4::numeric) AS x`, [config.labId, f.amount, excedente, f.cubierto, f.id])).rows[0].x;
    let marca = null;
    if (pagada) {
      // El excedente, lo cubierto, lo aplicado y la regla los fija la base (079); una marca por excedente.
      marca = (await c.query(`INSERT INTO supplier_invoice_overpayment_marks(laboratory_id,invoice_id,excess,covered,applied,rule_active,reason,marked_by,operation_id)
        VALUES($1,$2,$3::numeric,0,0,true,$4,$5,$6) ON CONFLICT DO NOTHING RETURNING rule_active`,
      [config.labId, f.id, excedente, String(motivo ?? 'recálculo del excedente').slice(0, 500), actor, operation])).rows[0] ?? null;
      if (marca) {
        // Sin importes (AUD-40): la bitácora la lee también quien solo ve Finanzas.
        await audit(c, config, {actor, operation, module: 'finanzas', entity: 'factura_proveedor', entityId: f.id, action: 'factura_pagada_por_encima_de_lo_autorizado',
          data: {folio: f.folio, motivo, regla: 'El excedente lo autoriza otra persona', regla_encendida: marca.rule_active,
            autorizacion_posterior: marca.rule_active ? 'pendiente' : 'no_requerida', pagos_revertidos: false}});
      }
    }
    // AUD-130: con «lo autoriza otra persona» apagada, una factura ya pagada y sin saldo no tiene nada que autorizar (Facturas de
    // proveedor no la pide, requiere_autorizacion): no hay aviso; si quedó por encima de lo autorizado, la marca de AUD-127 queda.
    if (!regla.activa && (await c.query(`SELECT $2::numeric-(SELECT coalesce(sum(a.amount),0) FROM supplier_payment_applications a WHERE a.laboratory_id=$1 AND a.invoice_id=$3)
      -(SELECT coalesce(sum(a.amount),0) FROM supplier_credit_note_applications a WHERE a.laboratory_id=$1 AND a.invoice_id=$3)<=0 AS s`, [config.labId, f.amount, f.id])).rows[0].s) continue;
    const quien = regla.activa ? ' de una persona con cuentas por pagar distinta de quien la registró' : '';
    const pagadaTexto = !marca ? ''
      : ` Ya estaba pagada por encima de lo que ahora se paga sin autorización: no se revierte ningún pago y queda marcada «pagada por encima de lo autorizado»${marca.rule_active
        ? '; pide una autorización posterior de otra persona con cuentas por pagar.' : ' («El excedente lo autoriza otra persona» está apagada: solo queda la marca).'}`;
    await notify(c, config, {kind: 'finanzas.excedente_subio', severity: 'advertencia', module: 'finanzas', title: `Excedente de ${f.folio} subió`.slice(0, 200),
      body: `El excedente de la factura ${f.folio} subió al recalcularse con lo vigente${motivo ? ` (${motivo})` : ''} y lo nuevo pide autorización${quien}: mientras no se autorice, lo que excede no se paga.${pagadaTexto} Revisa la factura en Finanzas › Compras y CxP › Facturas.`.slice(0, 2000),
      entity: 'factura_proveedor', entityId: f.id, audience: 'finanzas.cxp', exceptUserId: regla.activa ? f.created_by : null});
  }
  return cambios;
}
// AUD-110: «lo autoriza otra persona» de la versión vigente de finanzas.cxp (sin versión o sin la clave: encendida).
async function reglaOtraPersona(c, config) {
  const s = await currentSettings(c, config, 'finanzas.cxp');
  return {activa: s?.payload?.excedente_autoriza_otra_persona !== false, revision: s?.revision ?? '0'};
}
const comprobarExcedente = c => guarded({P0001: [409, 'EXCEDENTE_SIN_AUTORIZACION', 'lo aplicado excede lo que se paga sin autorización del excedente']},
  () => c.query('SET CONSTRAINTS public.check_supplier_application_excess IMMEDIATE'));

export async function registrar({app, pool, config}) {
  const read = readRoute(app, pool, config), command = commandRoute(app, pool, config);

  // Documentos adjuntos (PDF o imagen de la factura del proveedor y del comprobante de pago). Sin lectura de XML/CFDI.
  for (const [entity, tabla] of [['factura_proveedor', 'supplier_invoices'], ['pago_proveedor', 'supplier_payments']]) {
    if (!entidadArchivo(entity)) registrarEntidadArchivo(entity, {modulo: 'finanzas', leer: LEER, subir: CXP, retirar: CXP,
      existe: async (c, cfg, id) => (await c.query(`SELECT 1 FROM ${tabla} WHERE laboratory_id=$1 AND id=$2`, [cfg.labId, id])).rowCount === 1});
  }

  // ── Lecturas ────────────────────────────────────────────────────────────────────────────────────────────────────
  // Indicadores de compras y CxP. «Comprometido» = lo pendiente de recibir de OC enviadas o parciales (cantidad × costo de
  // la OC); «recibido sin factura» = valor de recepciones que ninguna factura vigente ampara; «por conciliar» = facturas
  // con saldo sin recepción amparada o cuyo importe difiere del valor recibido (informativo: puede incluir impuestos).
  // AUD-40: sin el permiso de cuentas por pagar ni el de costos, sin lo que sale de los precios de compra: comprometido, recibido
  // sin factura y «por conciliar» (compara cada factura con lo recibido) llegan nulos; con el permiso nunca lo son. La forma es la
  // misma que el bloque de cuentas por pagar de Inteligencia › Finanzas.
  read('/api/v1/finanzas/cxp/resumen', LEER, async (c, req, auth) => {
    const today = await labToday(c, config);
    const r = await resumenCxp(c, config, today);
    return {hoy: today, ...r, ...(verPreciosCompra(auth) ? {} : {comprometido: null, recibido_sin_factura: null, por_conciliar: null})};
  });

  // Órdenes de compra de Inventarios con su valor pedido, recibido y facturado (solo lectura). AUD-40: el valor pedido y el
  // recibido son precios de compra; lo facturado es el importe de las facturas del proveedor.
  read('/api/v1/finanzas/cxp/compras', LEER, async (c, req, auth) => {
    const q = parse(z.strictObject({estado: z.enum(['borrador', 'enviada', 'parcial', 'recibida', 'cerrada', 'cancelada']).optional(), supplier_id: uuid.optional(),
      q: busqueda}), req.query ?? {});
    const items = (await c.query(`WITH ${RECEPCIONES_CTE}
      SELECT o.id,${FOLIO_OC('o.number')} AS folio,o.status,o.supplier_id,sup.code AS supplier_code,sup.name AS supplier_name,w.code AS warehouse_code,
        ${isoText('o.created_at')} AS created_at,${isoText('o.sent_at')} AS sent_at,o.expected_date::text AS expected_date,
        (SELECT CASE WHEN bool_or(l.unit_cost IS NULL) THEN NULL ELSE round(sum(l.quantity*l.unit_cost),2) END FROM inventory_purchase_order_lines l WHERE l.laboratory_id=o.laboratory_id AND l.purchase_order_id=o.id)::text AS ordered_value,
        (SELECT coalesce(sum(x.valor),0.00) FROM recepciones x WHERE x.purchase_order_id=o.id)::text AS received_value,
        (SELECT coalesce(sum(i.amount),0.00) FROM supplier_invoices i WHERE i.laboratory_id=o.laboratory_id AND i.purchase_order_id=o.id AND i.cancelled_at IS NULL)::text AS invoiced_amount,
        (SELECT count(*) FROM recepciones x WHERE x.purchase_order_id=o.id)::int AS receipts,
        (SELECT count(*) FROM recepciones x WHERE x.purchase_order_id=o.id AND x.invoice_id IS NULL)::int AS receipts_without_invoice,
        (SELECT count(*) FROM supplier_invoices i WHERE i.laboratory_id=o.laboratory_id AND i.purchase_order_id=o.id AND i.cancelled_at IS NULL)::int AS invoices,
        (SELECT string_agg(${folio('SOL', 'r.number')},', ' ORDER BY r.number) FROM inventory_purchase_requests r
          WHERE r.laboratory_id=o.laboratory_id AND r.purchase_order_id=o.id) AS requests,
        (o.status=ANY($5::text[])) AS facturable
      FROM inventory_purchase_orders o JOIN inventory_suppliers sup ON (sup.laboratory_id,sup.id)=(o.laboratory_id,o.supplier_id)
      JOIN warehouses w ON (w.laboratory_id,w.id)=(o.laboratory_id,o.warehouse_id)
      WHERE o.laboratory_id=$1 AND ($2::text IS NULL OR o.status=$2) AND ($3::uuid IS NULL OR o.supplier_id=$3)
        AND ($4::text IS NULL OR concat_ws(' ',${FOLIO_OC('o.number')},sup.code,sup.name) ILIKE $4)
      ORDER BY o.created_at DESC LIMIT 300`, [config.labId, q.estado ?? null, q.supplier_id ?? null, patronBusqueda(q.q), OC_FACTURABLES])).rows;
    const precios = verPreciosCompra(auth);
    return {items: precios ? items : items.map(o => ({...o, ordered_value: null, received_value: null})), precios_visibles: precios};
  });

  // AUD-40: sin el permiso, ni el costo ni el importe de cada línea, ni el valor ni el costo de lo recibido; las facturas, sí.
  read('/api/v1/finanzas/cxp/compras/:id', LEER, async (c, req, auth) => {
    const {id} = parse(idParam, req.params);
    const o = (await c.query(`SELECT o.id,${FOLIO_OC('o.number')} AS folio,o.status,o.supplier_id,sup.code AS supplier_code,sup.name AS supplier_name,
      w.code AS warehouse_code,w.display_name AS warehouse_name,o.expected_date::text AS expected_date,${isoText('o.sent_at')} AS sent_at,(o.status=ANY($3::text[])) AS facturable,
      coalesce((SELECT s.revision FROM supplier_account_state s WHERE s.laboratory_id=o.laboratory_id AND s.supplier_id=o.supplier_id),0)::text AS supplier_revision
      FROM inventory_purchase_orders o JOIN inventory_suppliers sup ON (sup.laboratory_id,sup.id)=(o.laboratory_id,o.supplier_id)
      JOIN warehouses w ON (w.laboratory_id,w.id)=(o.laboratory_id,o.warehouse_id) WHERE o.laboratory_id=$1 AND o.id=$2`, [config.labId, id, OC_FACTURABLES])).rows[0];
    if (!o) throw new ApiError(404, 'NO_ENCONTRADO');
    o.lines = (await c.query(`SELECT l.line,s.code AS sku_code,s.display_name AS sku_name,l.unit,l.quantity::text AS quantity,l.unit_cost::text AS unit_cost,
      round(l.quantity*l.unit_cost,2)::text AS amount,l.received_qty::text AS received_qty FROM inventory_purchase_order_lines l
      JOIN skus s ON (s.laboratory_id,s.id)=(l.laboratory_id,l.sku_id) WHERE l.laboratory_id=$1 AND l.purchase_order_id=$2 ORDER BY l.line`, [config.labId, id])).rows;
    o.receipts = (await c.query(`WITH ${RECEPCIONES_CTE}
      SELECT x.id,${isoText('x.created_at')} AS created_at,sr.reference,x.valor::text AS value,i.folio AS invoice_folio,
        (SELECT json_agg(json_build_object('sku_code',s.code,'quantity',rl.quantity::text,'unit_cost',rl.unit_cost::text,'captured',rl.captured_quantity::text,
            'corrected',rl.corrected_quantity::text) ORDER BY rl.line)
          FROM inventory_purchase_receipt_lines_net rl JOIN skus s ON (s.laboratory_id,s.id)=(rl.laboratory_id,rl.sku_id) WHERE rl.laboratory_id=$1 AND rl.receipt_id=x.id) AS lines
      FROM recepciones x JOIN inventory_purchase_receipts pr ON (pr.laboratory_id,pr.id)=($1,x.id) JOIN stock_receptions sr ON (sr.laboratory_id,sr.id)=(pr.laboratory_id,pr.reception_id)
      LEFT JOIN supplier_invoices i ON (i.laboratory_id,i.id)=($1,x.invoice_id) WHERE x.purchase_order_id=$2 ORDER BY x.created_at`, [config.labId, id])).rows;
    o.invoices = (await c.query(`WITH ${FACTURAS_CTE} SELECT f.id,f.folio,f.supplier_folio,f.invoice_date::text AS invoice_date,f.amount::text AS amount,f.credited::text AS credited,f.balance::text AS balance,
      ${ESTADO_FACTURA_SQL('f', '$3::date')} AS estado FROM facturas f WHERE f.purchase_order_id=$2 ORDER BY f.invoice_number`,
    [config.labId, id, await labToday(c, config)])).rows;
    o.precios_visibles = verPreciosCompra(auth);
    if (!o.precios_visibles) {
      o.lines = o.lines.map(l => ({...l, unit_cost: null, amount: null}));
      o.receipts = o.receipts.map(r => ({...r, value: null, lines: (r.lines ?? []).map(l => ({...l, unit_cost: null}))}));
    }
    return o;
  });

  // Facturas de proveedor con saldo, vencimiento y conciliación informativa contra el valor recibido que amparan. AUD-40: el
  // valor recibido, la diferencia y la conciliación salen de los precios de compra (con el importe de la factura a la vista,
  // «cuadra» diría el valor recibido): sin el permiso llegan vacíos.
  read('/api/v1/finanzas/cxp/facturas', LEER, async (c, req, auth) => {
    const q = parse(z.strictObject({estado: z.enum(['abierta', 'vencida', 'pagada', 'anulada', 'con_saldo', 'todas']).optional().default('todas'),
      supplier_id: uuid.optional(), q: busqueda}), req.query ?? {});
    const today = await labToday(c, config);
    const rows = (await c.query(`WITH ${FACTURAS_CTE}, ${RECEPCIONES_CTE},
      amparo AS (SELECT s.invoice_id,count(*)::int AS receipts,sum(x.valor) AS valor FROM supplier_invoice_receipts s JOIN recepciones x ON x.id=s.receipt_id
        WHERE s.laboratory_id=$1 GROUP BY s.invoice_id)
      SELECT f.id,f.folio,f.supplier_id,sup.code AS supplier_code,sup.name AS supplier_name,f.supplier_folio,f.invoice_date::text AS invoice_date,
        f.credit_days,f.due_date::text AS due_date,f.amount::text AS amount,f.applied::text AS applied,f.credited::text AS credited,f.balance::text AS balance,
        ${ESTADO_FACTURA_SQL('f', '$2::date')} AS estado,${DIAS_VENCIDA_SQL('f', '$2::date')} AS dias_vencida,
        f.purchase_order_id,${FOLIO_OC('o.number')} AS purchase_order_folio,coalesce(a.receipts,0) AS receipts,a.valor::text AS received_value,
        CASE WHEN a.valor IS NULL THEN NULL ELSE (f.amount-a.valor)::text END AS difference,
        CASE WHEN a.valor IS NULL THEN 'sin_recepcion' WHEN f.amount=a.valor THEN 'cuadra' ELSE 'diferencia' END AS conciliacion,
        f.notes,u.display_name AS created_by,${isoText('f.created_at')} AS created_at,${isoText('f.cancelled_at')} AS cancelled_at,f.cancel_reason,
        f.order_total::text AS order_total,f.invoiced_before::text AS invoiced_before,f.tolerance_pct::text AS tolerance_pct,f.excess::text AS excess,
        (z.invoice_id IS NOT NULL) AS excess_authorized,zu.display_name AS excess_authorized_by,${isoText('z.authorized_at')} AS excess_authorized_at,z.reason AS excess_reason,
        z.authorized_excess::text AS excess_authorized_amount,
        (CASE WHEN f.excess IS NULL THEN NULL ELSE greatest(0,f.excess-coalesce(z.authorized_excess,0)) END)::numeric(14,2)::text AS excess_pending,
        -- AUD-127: pagada por encima de lo autorizado con la regla apagada y sin saldo: solo la marca, no pide autorización.
        (coalesce(f.excess,0)>coalesce(z.authorized_excess,0) AND f.cancelled_at IS NULL AND NOT coalesce(NOT m.rule_active AND f.balance<=0,false)) AS requiere_autorizacion,
        (m.invoice_id IS NOT NULL) AS pagada_sobre_autorizado,${isoText('m.marked_at')} AS pagada_sobre_autorizado_at,
        m.rule_active AS pagada_sobre_autorizado_regla,
        (CASE WHEN m.invoice_id IS NULL OR NOT m.rule_active OR f.cancelled_at IS NOT NULL THEN NULL
          WHEN coalesce(f.excess,0)>coalesce(z.authorized_excess,0) THEN 'pendiente'
          -- Revisión del cierre de la undécima tanda: «autorizada» solo si alguien autorizó después de la marca; si el excedente bajó
          -- (p. ej. se ampararon más recepciones) y ya no pide autorización sin que nadie la diera, no se dice que se autorizó.
          WHEN EXISTS(SELECT 1 FROM supplier_invoice_excess_authorizations z2 WHERE z2.laboratory_id=$1 AND z2.invoice_id=f.id
            AND z2.authorized_at>=m.marked_at) THEN 'autorizada' ELSE 'ya_no_se_requiere' END) AS autorizacion_posterior,
        (f.created_by=$6::uuid) AS registrada_por_mi,
        (SELECT count(*) FROM inventory_purchase_receipts r WHERE r.laboratory_id=$1 AND r.purchase_order_id=f.purchase_order_id AND NOT EXISTS(
          SELECT 1 FROM supplier_invoice_receipts s2 JOIN supplier_invoices i2 ON (i2.laboratory_id,i2.id)=(s2.laboratory_id,s2.invoice_id)
          WHERE s2.laboratory_id=$1 AND s2.receipt_id=r.id AND i2.cancelled_at IS NULL))::int AS recepciones_sin_factura,
        (CASE WHEN f.cancelled_at IS NOT NULL THEN 0 WHEN coalesce(f.excess,0)<=coalesce(z.authorized_excess,0) THEN f.balance
          ELSE greatest(0,f.amount-(f.excess-coalesce(z.authorized_excess,0))-f.applied-f.credited) END)::numeric(14,2)::text AS pagable,
        (SELECT count(*) FROM attachments t WHERE t.laboratory_id=f.laboratory_id AND t.entity='factura_proveedor' AND t.entity_id=f.id AND t.withdrawn_at IS NULL)::int AS documentos
      FROM facturas f JOIN inventory_suppliers sup ON (sup.laboratory_id,sup.id)=($1,f.supplier_id)
      JOIN inventory_purchase_orders o ON (o.laboratory_id,o.id)=($1,f.purchase_order_id) JOIN users u ON (u.laboratory_id,u.id)=($1,f.created_by)
      LEFT JOIN amparo a ON a.invoice_id=f.id
      LEFT JOIN LATERAL (SELECT z1.* FROM supplier_invoice_excess_authorizations z1 WHERE z1.laboratory_id=$1 AND z1.invoice_id=f.id
        ORDER BY z1.authorized_excess DESC LIMIT 1) z ON true
      LEFT JOIN users zu ON (zu.laboratory_id,zu.id)=($1,z.authorized_by)
      LEFT JOIN LATERAL (SELECT m1.* FROM supplier_invoice_overpayment_marks m1 WHERE m1.laboratory_id=$1 AND m1.invoice_id=f.id
        ORDER BY m1.excess DESC LIMIT 1) m ON true
      WHERE ($3='todas' OR ($3='con_saldo' AND f.balance>0) OR ${ESTADO_FACTURA_SQL('f', '$2::date')}=$3) AND ($4::uuid IS NULL OR f.supplier_id=$4)
        AND ($5::text IS NULL OR concat_ws(' ',f.folio,f.supplier_folio,sup.code,sup.name,${FOLIO_OC('o.number')}) ILIKE $5)
      ORDER BY f.due_date,f.invoice_number LIMIT 501`, [config.labId, today, q.estado, q.supplier_id ?? null, patronBusqueda(q.q), auth.user_id])).rows;
    const precios = verPreciosCompra(auth);
    // AUD-14 (b): el total de la OC, lo facturado antes, el excedente y lo que se paga sin autorización salen de los precios de
    // compra (AUD-40): sin el permiso llegan vacíos; que la factura pide autorización, sí se ve.
    // AUD-117: también lo autorizado (el excedente que cubre la última autorización) y lo que falta por autorizar.
    // AUD-127: la marca «pagada por encima de lo autorizado» y si pide autorización posterior no llevan importes: las ve quien lee.
    const items = rows.slice(0, 500).map(f => (precios ? f : {...f, received_value: null, difference: null, conciliacion: null, order_total: null, invoiced_before: null,
      excess: null, pagable: null, excess_authorized_amount: null, excess_pending: null}));
    // AUD-110: si «lo autoriza otra persona» está encendida, quien registró la factura no autoriza su excedente.
    return {hoy: today, items, truncated: rows.length > 500, precios_visibles: precios, excedente_autoriza_otra_persona: (await reglaOtraPersona(c, config)).activa};
  });

  // Proveedores con su saldo por pagar, vencido, anticipos y días de crédito vigentes (finanzas.cxp).
  read('/api/v1/finanzas/cxp/proveedores', LEER, async (c, req, auth) => {
    const today = await labToday(c, config);
    const politica = (await currentSettings(c, config, 'finanzas.cxp'))?.payload ?? null;
    const items = (await c.query(`WITH ${FACTURAS_CTE}, ${PAGOS_PROVEEDOR_CTE}, ${NOTAS_CTE}
      SELECT s.id AS supplier_id,s.code,s.name,s.active,
        (SELECT coalesce(sum(balance),0.00) FROM facturas f WHERE f.supplier_id=s.id AND f.balance>0)::text AS saldo,
        (SELECT coalesce(sum(balance),0.00) FROM facturas f WHERE f.supplier_id=s.id AND f.balance>0 AND f.due_date<$2::date)::text AS vencido,
        (SELECT coalesce(sum(unapplied),0.00) FROM pagos_prov p WHERE p.supplier_id=s.id)::text AS anticipos,
        (SELECT count(*) FROM facturas f WHERE f.supplier_id=s.id AND f.balance>0)::int AS facturas_abiertas,
        (SELECT coalesce(sum(pendiente),0.00) FROM notas_cr nc WHERE nc.supplier_id=s.id)::text AS saldo_favor,
        coalesce((SELECT a.revision FROM supplier_account_state a WHERE a.laboratory_id=s.laboratory_id AND a.supplier_id=s.id),0)::text AS revision
      FROM inventory_suppliers s WHERE s.laboratory_id=$1 ORDER BY s.code`, [config.labId, today])).rows;
    // El saldo a favor viene de los precios de compra de la devolución: solo con verPreciosCompra (AUD-40).
    const precios = verPreciosCompra(auth);
    return {hoy: today, politica, precios_visibles: precios, items: items.map(i => ({...i, saldo_favor: precios ? i.saldo_favor : null, dias_credito: politica ? diasCredito(politica, i.code) : null}))};
  });

  // Cuenta de un proveedor: facturas con saldo (vencimiento más antiguo primero) y pagos con remanente, con su revisión.
  read('/api/v1/finanzas/cxp/proveedores/:id', LEER, async (c, req, auth) => {
    const {id} = parse(idParam, req.params);
    const today = await labToday(c, config);
    const s = (await c.query(`SELECT s.id AS supplier_id,s.code,s.name,s.active,
      coalesce((SELECT a.revision FROM supplier_account_state a WHERE a.laboratory_id=s.laboratory_id AND a.supplier_id=s.id),0)::text AS revision
      FROM inventory_suppliers s WHERE s.laboratory_id=$1 AND s.id=$2`, [config.labId, id])).rows[0];
    if (!s) throw new ApiError(404, 'NO_ENCONTRADO');
    const facturas = (await c.query(`WITH ${FACTURAS_CTE} SELECT f.id,f.folio,f.supplier_folio,f.invoice_date::text AS invoice_date,f.due_date::text AS due_date,
      f.amount::text AS amount,f.balance::text AS balance,${ESTADO_FACTURA_SQL('f', '$3::date')} AS estado,${DIAS_VENCIDA_SQL('f', '$3::date')} AS dias_vencida
      FROM facturas f WHERE f.supplier_id=$2 AND f.balance>0 ORDER BY f.due_date,f.invoice_date,f.invoice_number`, [config.labId, id, today])).rows;
    const pagos = (await c.query(`WITH ${PAGOS_PROVEEDOR_CTE} SELECT p.id,p.folio,p.paid_on::text AS paid_on,p.method,p.reference,p.amount::text AS amount,
      p.unapplied::text AS unapplied FROM pagos_prov p WHERE p.supplier_id=$2 AND p.unapplied>0 ORDER BY p.paid_on,p.payment_number`, [config.labId, id])).rows;
    const t = (await c.query(`SELECT coalesce(sum(x::numeric),0.00)::text AS saldo FROM unnest($1::text[]) x`, [facturas.map(f => f.balance)])).rows[0];
    const politica = (await currentSettings(c, config, 'finanzas.cxp'))?.payload ?? null;
    // D16: el saldo a favor (notas de crédito sin aplicar ni reembolsar) va aparte del saldo de las facturas; solo con precios de compra (AUD-40).
    const favor = verPreciosCompra(auth) ? (await c.query(`WITH ${NOTAS_CTE} SELECT coalesce(sum(pendiente),0.00)::text AS v FROM notas_cr WHERE supplier_id=$2`, [config.labId, id])).rows[0].v : null;
    return {hoy: today, ...s, saldo: t.saldo, saldo_favor: favor, dias_credito: politica ? diasCredito(politica, s.code) : null, facturas_abiertas: facturas, pagos_con_remanente: pagos};
  });

  read('/api/v1/finanzas/cxp/pagos', LEER, async (c, req) => {
    const q = parse(z.strictObject({estado: z.enum(['aplicado', 'parcial', 'sin_aplicar', 'reversado']).optional(), supplier_id: uuid.optional(), q: busqueda,
      cursor: cursorParam, limit: limitParam(200, 100)}), req.query ?? {});
    const codec = cursorFor({route: 'finanzas.cxp.pagos', estado: q.estado, supplier: q.supplier_id, q: q.q});
    const after = codec.decode(q.cursor, [AT, ID]);
    const rows = (await c.query(`WITH ${PAGOS_PROVEEDOR_CTE}
      SELECT p.id,p.folio,p.paid_on::text AS paid_on,p.supplier_id,sup.code AS supplier_code,sup.name AS supplier_name,p.method,p.reference,
        p.amount::text AS amount,p.applied::text AS applied,p.unapplied::text AS unapplied,${ESTADO_PAGO_PROVEEDOR_SQL('p')} AS status,p.notes,
        u.display_name AS recorded_by,${isoText('p.created_at')} AS created_at,${isoText('p.reversed_at')} AS reversed_at,ru.display_name AS reversed_by,p.reversal_reason,
        (SELECT string_agg(x.folio,', ' ORDER BY x.folio) FROM (SELECT i.folio FROM supplier_payment_applications a JOIN supplier_invoices i ON (i.laboratory_id,i.id)=(a.laboratory_id,a.invoice_id)
          WHERE a.laboratory_id=p.laboratory_id AND a.payment_id=p.id GROUP BY i.folio HAVING sum(a.amount)>0) x) AS facturas,
        (SELECT count(*) FROM attachments t WHERE t.laboratory_id=p.laboratory_id AND t.entity='pago_proveedor' AND t.entity_id=p.id AND t.withdrawn_at IS NULL)::int AS documentos,
        ${atText('p.created_at')} AS k_at
      FROM pagos_prov p JOIN inventory_suppliers sup ON (sup.laboratory_id,sup.id)=($1,p.supplier_id) JOIN users u ON (u.laboratory_id,u.id)=($1,p.recorded_by)
      LEFT JOIN users ru ON (ru.laboratory_id,ru.id)=($1,p.reversed_by)
      WHERE ($2::text IS NULL OR ${ESTADO_PAGO_PROVEEDOR_SQL('p')}=$2) AND ($3::uuid IS NULL OR p.supplier_id=$3)
        AND ($4::text IS NULL OR concat_ws(' ',p.folio,sup.code,sup.name,p.reference,p.method) ILIKE $4)
        AND ($5::timestamptz IS NULL OR (p.created_at,p.id)<($5::timestamptz,$6::uuid))
      ORDER BY p.created_at DESC,p.id DESC LIMIT $7`,
    [config.labId, q.estado ?? null, q.supplier_id ?? null, patronBusqueda(q.q), after?.[0] ?? null, after?.[1] ?? null, q.limit + 1])).rows;
    return page(rows, q.limit, codec, r => [r.k_at, r.id], ['k_at']);
  });

  read('/api/v1/finanzas/cxp/pagos/:id', LEER, async (c, req) => {
    const {id} = parse(idParam, req.params);
    const p = (await c.query(`WITH ${PAGOS_PROVEEDOR_CTE} SELECT p.id,p.folio,p.paid_on::text AS paid_on,p.supplier_id,sup.name AS supplier_name,p.method,p.reference,
      p.amount::text AS amount,p.applied::text AS applied,p.unapplied::text AS unapplied,${ESTADO_PAGO_PROVEEDOR_SQL('p')} AS status,p.notes,u.display_name AS recorded_by,
      ${isoText('p.created_at')} AS created_at,${isoText('p.reversed_at')} AS reversed_at,ru.display_name AS reversed_by,p.reversal_reason,
      coalesce((SELECT a.revision FROM supplier_account_state a WHERE a.laboratory_id=p.laboratory_id AND a.supplier_id=p.supplier_id),0)::text AS supplier_revision
      FROM pagos_prov p JOIN inventory_suppliers sup ON (sup.laboratory_id,sup.id)=($1,p.supplier_id) JOIN users u ON (u.laboratory_id,u.id)=($1,p.recorded_by)
      LEFT JOIN users ru ON (ru.laboratory_id,ru.id)=($1,p.reversed_by) WHERE p.id=$2`, [config.labId, id])).rows[0];
    if (!p) throw new ApiError(404, 'NO_ENCONTRADO');
    p.aplicaciones = (await c.query(`SELECT a.id,a.invoice_id,i.folio AS invoice_folio,i.supplier_folio,a.amount::text AS amount,${isoText('a.created_at')} AS created_at,
      u.display_name AS applied_by FROM supplier_payment_applications a JOIN supplier_invoices i ON (i.laboratory_id,i.id)=(a.laboratory_id,a.invoice_id)
      JOIN users u ON (u.laboratory_id,u.id)=(a.laboratory_id,a.applied_by) WHERE a.laboratory_id=$1 AND a.payment_id=$2 ORDER BY a.created_at,i.folio`, [config.labId, id])).rows;
    return p;
  });

  // Antigüedad de cuentas por pagar: tramo por factura según días vencidos (finanzas.aging), por proveedor y tramo.
  read('/api/v1/finanzas/cxp/aging', LEER, async (c) => {
    const today = await labToday(c, config);
    const limites = (await requireSettings(c, config, 'finanzas.aging')).payload.limites_dias;
    const tramos = tramosAging(limites);
    const rows = (await c.query(`WITH ${FACTURAS_CTE}, t AS (SELECT f.id,f.folio,f.supplier_folio,f.supplier_id,f.balance,f.due_date,
        ${DIAS_VENCIDA_SQL('f', '$2::date')} AS dias,${TRAMO_SQL(DIAS_VENCIDA_SQL('f', '$2::date'), '$3')} AS tramo FROM facturas f WHERE f.balance>0)
      SELECT t.id,t.folio,t.supplier_folio,t.supplier_id,s.code AS supplier_code,s.name AS supplier_name,t.balance::text AS balance,t.due_date::text AS due_date,t.dias,t.tramo
      FROM t JOIN inventory_suppliers s ON (s.laboratory_id,s.id)=($1,t.supplier_id) ORDER BY s.code,t.due_date`, [config.labId, today, limites])).rows;
    const agg = (await c.query(`WITH ${FACTURAS_CTE}, t AS (SELECT f.supplier_id,f.balance,${TRAMO_SQL(DIAS_VENCIDA_SQL('f', '$2::date'), '$3')} AS tramo FROM facturas f WHERE f.balance>0)
      SELECT tramo,sum(balance)::text AS monto,count(*)::int AS facturas,count(DISTINCT supplier_id)::int AS proveedores FROM t GROUP BY tramo`,
    [config.labId, today, limites])).rows;
    const porProveedor = (await c.query(`WITH ${FACTURAS_CTE}, t AS (SELECT f.supplier_id,f.balance,${TRAMO_SQL(DIAS_VENCIDA_SQL('f', '$2::date'), '$3')} AS tramo FROM facturas f WHERE f.balance>0)
      SELECT supplier_id,tramo,sum(balance)::text AS monto,(SELECT sum(x.balance) FROM t x WHERE x.supplier_id=t.supplier_id)::text AS total,
        (SELECT coalesce(sum(x.balance),0.00) FROM t x WHERE x.supplier_id=t.supplier_id AND x.tramo>0)::text AS vencido FROM t GROUP BY supplier_id,tramo`,
    [config.labId, today, limites])).rows;
    const total = (await c.query(`WITH ${FACTURAS_CTE} SELECT coalesce(sum(balance),0.00)::text AS t FROM facturas WHERE balance>0`, [config.labId])).rows[0].t;
    const proveedores = new Map();
    for (const r of rows) {
      if (!proveedores.has(r.supplier_id)) proveedores.set(r.supplier_id, {supplier_id: r.supplier_id, code: r.supplier_code, name: r.supplier_name,
        total: '0.00', vencido: '0.00', por_tramo: tramos.map(() => '0.00'), facturas: []});
      proveedores.get(r.supplier_id).facturas.push({id: r.id, folio: r.folio, supplier_folio: r.supplier_folio, balance: r.balance, due_date: r.due_date, dias: r.dias, tramo: r.tramo});
    }
    for (const p of porProveedor) {
      const x = proveedores.get(p.supplier_id);
      if (!x) continue;
      x.por_tramo[p.tramo] = p.monto; x.total = p.total; x.vencido = p.vencido;
    }
    const m = new Map(agg.map(a => [a.tramo, a]));
    return {corte: today, limites_dias: limites, total, tramos: tramos.map(t => ({...t, monto: m.get(t.indice)?.monto ?? '0.00', facturas: m.get(t.indice)?.facturas ?? 0,
      proveedores: m.get(t.indice)?.proveedores ?? 0})), proveedores: [...proveedores.values()]};
  });

  // ── Comandos ────────────────────────────────────────────────────────────────────────────────────────────────────
  // Factura del proveedor capturada contra una OC (y, si se indican, las recepciones que ampara). El proveedor sale de la
  // OC; el vencimiento, de los días de crédito de finanzas.cxp. Una recepción se ampara en una sola factura vigente.
  command('/api/v1/finanzas/cxp/facturas', {
    name: 'registrarFacturaProveedor', permissions: CXP,
    schema: z.strictObject({purchase_order_id: uuid, receipt_ids: z.array(uuid).max(50).optional().default([]), supplier_folio: z.string().trim().min(1).max(60),
      invoice_date: isoDate, amount: importe, notes: optionalText(1000), expected_supplier_revision: revision})
      .refine(v => new Set(v.receipt_ids).size === v.receipt_ids.length, 'recepción repetida'),
    receipt: receiptFrom({operation_id: z.string(), invoice_id: z.string(), folio: z.string(), supplier_id: z.string(), amount: z.string(), credit_days: z.string(),
      due_date: z.string(), received_value: z.string().nullable(), difference: z.string().nullable(), supplier_revision: z.string(), order_total: z.string().nullable(),
      invoiced_before: z.string().nullable(), tolerance_pct: z.string().nullable(), excess: z.string().nullable(), requires_authorization: z.boolean()}),
    execute: async ({client: c, auth, key, body}) => {
      // H-102 (AUD-14 b): la OC se lee con bloqueo compartido; cancelarla (Inventarios) espera a que la factura se confirme y la ve.
      const o = (await c.query(`SELECT o.id,${FOLIO_OC('o.number')} AS folio,o.status,o.supplier_id FROM inventory_purchase_orders o WHERE o.laboratory_id=$1 AND o.id=$2
        FOR SHARE`, [config.labId, body.purchase_order_id])).rows[0];
      if (!o) fail(404, 'NO_ENCONTRADO', 'orden de compra inexistente');
      if (!OC_FACTURABLES.includes(o.status)) fail(409, 'OC_NO_FACTURABLE', `la ${o.folio} está ${o.status}: solo se factura una OC enviada, con recepciones o cerrada`);
      const today = await labToday(c, config);
      if (body.invoice_date > today) fail(422, 'FECHA_FUTURA', 'la fecha de la factura no puede ser posterior a hoy (fecha del laboratorio)');
      const sup = await proveedor(c, config, o.supplier_id);
      const politica = (await requireSettings(c, config, 'finanzas.cxp')).payload;
      await revisionProveedor(c, config, sup.id, body.expected_supplier_revision);
      if (body.receipt_ids.length) {
        const propias = (await c.query('SELECT id FROM inventory_purchase_receipts WHERE laboratory_id=$1 AND purchase_order_id=$2 AND id=ANY($3::uuid[])',
          [config.labId, o.id, body.receipt_ids])).rowCount;
        if (propias !== body.receipt_ids.length) fail(422, 'RECEPCION_AJENA', `alguna recepción no pertenece a la ${o.folio}`);
        const facturada = (await c.query(`SELECT i.folio FROM supplier_invoice_receipts s JOIN supplier_invoices i ON (i.laboratory_id,i.id)=(s.laboratory_id,s.invoice_id)
          WHERE s.laboratory_id=$1 AND s.receipt_id=ANY($2::uuid[]) AND i.cancelled_at IS NULL LIMIT 1`, [config.labId, body.receipt_ids])).rows[0];
        if (facturada) fail(409, 'RECEPCION_YA_FACTURADA', `la recepción ya está amparada por la factura ${facturada.folio}`);
      }
      const dias = diasCredito(politica, sup.code);
      const invoiceId = randomUUID();
      const conc = (await c.query(`SELECT (SELECT round(sum(rl.quantity*rl.unit_cost),2) FROM inventory_purchase_receipt_lines_net rl WHERE rl.laboratory_id=$1 AND rl.receipt_id=ANY($2::uuid[]))::text AS valor`,
        [config.labId, body.receipt_ids])).rows[0].valor;
      const diferencia = conc === null ? null : (await c.query('SELECT ($1::numeric-$2::numeric)::text AS d', [body.amount, conc])).rows[0].d;
      // AUD-14 (b): comparación a tres vías guardada con la factura (total neto de la OC, lo ya facturado de ella, tolerancia y excedente).
      const tres = (await c.query(`SELECT (SELECT CASE WHEN bool_or(l.unit_cost IS NULL) THEN NULL ELSE round(sum(l.quantity*l.unit_cost),2) END
          FROM inventory_purchase_order_lines l WHERE l.laboratory_id=$1 AND l.purchase_order_id=$2)::numeric(14,2)::text AS order_total,
        (SELECT coalesce(sum(i.amount),0) FROM supplier_invoices i WHERE i.laboratory_id=$1 AND i.purchase_order_id=$2 AND i.cancelled_at IS NULL)::numeric(14,2)::text AS invoiced_before`,
      [config.labId, o.id])).rows[0];
      const tolerancia = politica.tolerancia_factura_pct ?? null;
      const recibido = conc ?? '0.00';
      const excedente = (await c.query(`SELECT ${EXCEDENTE_SQL} AS e`, [body.amount, recibido, tres.order_total, tres.invoiced_before, tolerancia])).rows[0].e;
      const f = await guarded({supplier_invoices_supplier_folio: [409, 'FOLIO_PROVEEDOR_DUPLICADO', `el folio del proveedor ya está capturado en otra factura vigente de ${sup.name}`]},
        async () => (await c.query(`INSERT INTO supplier_invoices(laboratory_id,id,supplier_id,purchase_order_id,supplier_folio,invoice_date,credit_days,due_date,amount,notes,created_by,operation_id,
            order_total,received_value,invoiced_before,tolerance_pct,excess)
          VALUES($1,$2,$3,$4,$5,$6::date,$7::int,$6::date+$7::int,$8,$9,$10,$11,$12,$13,$14,$15,$16) RETURNING folio,due_date::text AS due_date`,
        [config.labId, invoiceId, sup.id, o.id, body.supplier_folio, body.invoice_date, dias, body.amount, body.notes, auth.user_id, key,
          tres.order_total, recibido, tres.invoiced_before, tolerancia, excedente])).rows[0]);
      for (const rid of body.receipt_ids) {
        await c.query('INSERT INTO supplier_invoice_receipts(laboratory_id,invoice_id,purchase_order_id,receipt_id) VALUES($1,$2,$3,$4)', [config.labId, invoiceId, o.id, rid]);
      }
      if (body.receipt_ids.length) {
        await guarded({P0001: [409, 'RECEPCION_YA_FACTURADA', 'la recepción ya está amparada por otra factura vigente']},
          () => c.query('SET CONSTRAINTS public.check_supplier_invoice_receipt IMMEDIATE'));
      }
      // D16: las notas de crédito por aplicar de esta OC (devoluciones de material) se aplican solas a la factura nueva.
      const notasAplicadas = await aplicarNotasCredito(c, config, {purchaseOrderId: o.id, actor: auth.user_id, operation: key});
      if (notasAplicadas.aplicaciones.length) await comprobarNotasCredito(c);
      const rev = await avanzarProveedor(c, config, sup.id);
      // AUD-14 (b) con AUD-40 y AUD-03: el total de la OC, lo recibido, lo ya facturado y el excedente salen de los precios de compra.
      // La bitácora los mostraría a quien solo lee Finanzas (Dirección), que no los ve en CxP: quedan en la factura (lectura con
      // permiso) y aquí solo se anota si pide autorización y la tolerancia aplicada.
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'finanzas', entity: 'factura_proveedor', entityId: invoiceId, action: 'factura_proveedor_registrada',
        data: {folio: f.folio, supplier_id: sup.id, supplier_folio: body.supplier_folio, purchase_order: o.folio, amount: body.amount, receipts: String(body.receipt_ids.length),
          tolerance_pct: tolerancia === null ? null : String(tolerancia), requires_authorization: /[1-9]/.test(excedente),
          ...(notasAplicadas.aplicaciones.length ? {credit_note_applications: String(notasAplicadas.aplicaciones.length)} : {})}});
      // AUD-40: lo recibido (y la diferencia, que lo deja ver), el total de la OC, lo ya facturado y el excedente salen de los precios
      // de compra; como «Amparar recepciones» y la lista, solo a quien los ve (verPreciosCompra). La rama sin precios hoy no se alcanza: el permiso de este comando
      // (finanzas.cxp) ya los incluye; la guarda queda escrita para que no dependa de eso.
      const precios = verPreciosCompra(auth);
      return {status: 201, result: {operation_id: key, invoice_id: invoiceId, folio: f.folio, supplier_id: sup.id, amount: body.amount, credit_days: String(dias),
        due_date: f.due_date, received_value: precios ? conc : null, difference: precios ? diferencia : null, supplier_revision: rev, order_total: precios ? tres.order_total : null,
        invoiced_before: precios ? tres.invoiced_before : null, tolerance_pct: tolerancia === null ? null : String(tolerancia), excess: precios ? excedente : null,
        requires_authorization: /[1-9]/.test(excedente)}};
    },
  });

  // AUD-14 (b): autorizar el pago de lo que una factura excede. Otra persona con cuentas por pagar (nunca quien la registró), con
  // motivo, una sola vez; la factura sigue vigente y desde ahí se paga completa. AUD-110: con «lo autoriza otra persona» apagada
  // en Configuración, también quien la registró, y la bitácora lo deja como excepción con la revisión de la regla.
  command('/api/v1/finanzas/cxp/facturas/:id/autorizacion-excedente', {
    name: 'autorizarExcedenteFactura', params: idParam, permissions: CXP,
    schema: z.strictObject({reason: shortText(500), expected_supplier_revision: revision}),
    receipt: receiptFrom({operation_id: z.string(), invoice_id: z.string(), folio: z.string(), excess: z.string(), supplier_revision: z.string()}),
    execute: async ({client: c, auth, key, params, body}) => {
      const base = (await c.query('SELECT supplier_id FROM supplier_invoices WHERE laboratory_id=$1 AND id=$2', [config.labId, params.id])).rows[0];
      if (!base) fail(404, 'NO_ENCONTRADO');
      await revisionProveedor(c, config, base.supplier_id, body.expected_supplier_revision);
      // AUD-117: autorizada es que lo autorizado cubre el excedente vigente; si el excedente subió después, lo nuevo se autoriza otra vez.
      const f = (await c.query(`SELECT i.folio,i.created_by,i.cancelled_at,i.excess::text AS excess,(i.excess<=${CUBIERTO_SQL('i')}) AS autorizada,
          EXISTS(SELECT 1 FROM supplier_invoice_excess_authorizations z WHERE z.laboratory_id=i.laboratory_id AND z.invoice_id=i.id) AS con_autorizacion,
          EXISTS(SELECT 1 FROM supplier_invoice_overpayment_marks m WHERE m.laboratory_id=i.laboratory_id AND m.invoice_id=i.id AND m.rule_active
            AND m.excess>${CUBIERTO_SQL('i')}) AS posterior
        FROM supplier_invoices i WHERE i.laboratory_id=$1 AND i.id=$2`, [config.labId, params.id])).rows[0];
      if (f.cancelled_at) fail(409, 'YA_ANULADA', `la factura ${f.folio} está anulada`);
      if (f.excess === null || !/[1-9]/.test(f.excess)) fail(409, 'SIN_EXCEDENTE', `la factura ${f.folio} no excede lo recibido ni la OC: no hay nada que autorizar`);
      if (f.autorizada) fail(409, 'YA_AUTORIZADA', `el excedente de la factura ${f.folio} ya está autorizado`);
      const propia = f.created_by === auth.user_id;
      const regla = propia ? await reglaOtraPersona(c, config) : null;
      if (propia && regla.activa) fail(409, 'AUTORIZA_OTRA_PERSONA', `el excedente de ${f.folio} lo autoriza una persona distinta de quien registró la factura`);
      // El excedente que cubre la autorización lo fija la base (078: el de la factura al autorizarse).
      await guarded({P0001: [409, 'AUTORIZA_OTRA_PERSONA', 'el excedente lo autoriza otra persona, sobre una factura vigente que excede']},
        () => c.query('INSERT INTO supplier_invoice_excess_authorizations(laboratory_id,invoice_id,reason,authorized_by,operation_id) VALUES($1,$2,$3,$4,$5)',
          [config.labId, params.id, body.reason, auth.user_id, key]));
      const rev = await avanzarProveedor(c, config, base.supplier_id);
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'finanzas', entity: 'factura_proveedor', entityId: params.id, action: 'excedente_factura_autorizado',
        // Sin el excedente (sale de los precios de compra, AUD-40): la bitácora la lee también quien solo ve Finanzas. AUD-117: si ya
        // había una autorización, esta es la de lo que subió después.
        // AUD-127: la autorización posterior de una factura pagada por encima de lo autorizado lo dice.
        data: {folio: f.folio, reason: body.reason, ...(f.con_autorizacion ? {autoriza_lo_nuevo: true} : {}), ...(f.posterior ? {autorizacion_posterior: true} : {})}});
      // AUD-126: el aviso «Excedente de … subió» ya no pide nada.
      await marcarLeidoParaTodos(c, config, {kind: 'finanzas.excedente_subio', entity: 'factura_proveedor', entityId: params.id});
      // AUD-110: con la regla apagada, la autorización de quien registró la factura queda escrita como excepción (sin importes).
      if (propia) {
        await audit(c, config, {actor: auth.user_id, operation: key, module: 'finanzas', entity: 'factura_proveedor', entityId: params.id,
          action: 'excedente_autorizado_con_regla_apagada', data: {folio: f.folio, regla: 'El excedente lo autoriza otra persona', revision_regla: regla.revision,
            reason: body.reason}});
      }
      return {status: 200, result: {operation_id: key, invoice_id: params.id, folio: f.folio, excess: f.excess, supplier_revision: rev}};
    },
  });

  // AUD-110: amparar en una factura vigente recepciones de su OC que llegaron después de registrarla (AUD-117 lo confirma: quien
  // concilia elige). Si la factura tiene comparación guardada (074), el excedente se recalcula con lo vigente (recalcularExcedentes:
  // todas sus recepciones, netas de correcciones, y lo facturado antes en facturas vigentes de su OC) con el total de la OC y la
  // tolerancia guardados al registrar; AUD-117: puede subir o bajar. Una factura anterior a la 074 solo ampara. La base repite el
  // recálculo (078: guard_supplier_invoice).
  command('/api/v1/finanzas/cxp/facturas/:id/recepciones', {
    name: 'ampararRecepcionesFactura', params: idParam, permissions: CXP,
    schema: z.strictObject({receipt_ids: z.array(uuid).min(1).max(50), expected_supplier_revision: revision})
      .refine(v => new Set(v.receipt_ids).size === v.receipt_ids.length, 'recepción repetida'),
    receipt: receiptFrom({operation_id: z.string(), invoice_id: z.string(), folio: z.string(), receipts: z.string(), received_value: z.string().nullable(),
      excess_before: z.string().nullable(), excess: z.string().nullable(), requires_authorization: z.boolean(), supplier_revision: z.string()}),
    execute: async ({client: c, auth, key, params, body}) => {
      const base = (await c.query('SELECT supplier_id FROM supplier_invoices WHERE laboratory_id=$1 AND id=$2', [config.labId, params.id])).rows[0];
      if (!base) fail(404, 'NO_ENCONTRADO');
      await revisionProveedor(c, config, base.supplier_id, body.expected_supplier_revision);
      const f = (await c.query(`SELECT i.folio,i.purchase_order_id,i.cancelled_at,i.excess::text AS excess,${FOLIO_OC('o.number')} AS oc_folio,
          (i.excess<=${CUBIERTO_SQL('i')}) AS autorizada
        FROM supplier_invoices i JOIN inventory_purchase_orders o ON (o.laboratory_id,o.id)=(i.laboratory_id,i.purchase_order_id)
        WHERE i.laboratory_id=$1 AND i.id=$2 FOR UPDATE OF i`, [config.labId, params.id])).rows[0];
      if (f.cancelled_at) fail(409, 'YA_ANULADA', `la factura ${f.folio} está anulada`);
      const propias = (await c.query('SELECT id FROM inventory_purchase_receipts WHERE laboratory_id=$1 AND purchase_order_id=$2 AND id=ANY($3::uuid[])',
        [config.labId, f.purchase_order_id, body.receipt_ids])).rowCount;
      if (propias !== body.receipt_ids.length) fail(422, 'RECEPCION_AJENA', `alguna recepción no pertenece a la ${f.oc_folio}`);
      const facturada = (await c.query(`SELECT i.folio FROM supplier_invoice_receipts s JOIN supplier_invoices i ON (i.laboratory_id,i.id)=(s.laboratory_id,s.invoice_id)
        WHERE s.laboratory_id=$1 AND s.receipt_id=ANY($2::uuid[]) AND i.cancelled_at IS NULL LIMIT 1`, [config.labId, body.receipt_ids])).rows[0];
      if (facturada) fail(409, 'RECEPCION_YA_FACTURADA', `la recepción ya está amparada por la factura ${facturada.folio}`);
      for (const rid of body.receipt_ids) {
        await c.query('INSERT INTO supplier_invoice_receipts(laboratory_id,invoice_id,purchase_order_id,receipt_id) VALUES($1,$2,$3,$4)', [config.labId, params.id, f.purchase_order_id, rid]);
      }
      await guarded({P0001: [409, 'RECEPCION_YA_FACTURADA', 'la recepción ya está amparada por otra factura vigente']},
        () => c.query('SET CONSTRAINTS public.check_supplier_invoice_receipt IMMEDIATE'));
      const amparo = (await c.query(`SELECT count(DISTINCT s.receipt_id)::text AS n,round(coalesce(sum(rl.quantity*rl.unit_cost),0),2)::numeric(14,2)::text AS valor
        FROM supplier_invoice_receipts s LEFT JOIN inventory_purchase_receipt_lines_net rl ON (rl.laboratory_id,rl.receipt_id)=(s.laboratory_id,s.receipt_id)
        WHERE s.laboratory_id=$1 AND s.invoice_id=$2`, [config.labId, params.id])).rows[0];
      // AUD-117: recálculo con lo vigente (puede subir o bajar); su bitácora es la de este comando.
      const [cambio] = await recalcularExcedentes(c, config, {purchaseOrderId: f.purchase_order_id, invoiceIds: [params.id], auditar: false,
        actor: auth.user_id, operation: key, motivo: `recepciones amparadas en ${f.folio}`});
      const excedente = cambio ? cambio.excess : f.excess;
      const pedia = cambio ? cambio.pedia : f.excess !== null && /[1-9]/.test(f.excess) && !f.autorizada;
      const pide = cambio ? cambio.pide : pedia;
      const rev = await avanzarProveedor(c, config, base.supplier_id);
      // Como el registro (AUD-40): sin lo que sale de los precios de compra (lo recibido y el excedente); solo si pedía y si pide autorización.
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'finanzas', entity: 'factura_proveedor', entityId: params.id,
        action: 'factura_proveedor_recepciones_amparadas', data: {folio: f.folio, purchase_order: f.oc_folio, receipts: String(body.receipt_ids.length),
          requires_authorization_before: pedia, requires_authorization: pide}});
      // AUD-40: lo recibido y el excedente salen de los precios de compra; como la lista, solo a quien los ve (verPreciosCompra). Hoy
      // el permiso de este comando (finanzas.cxp) ya los incluye; la regla queda escrita aquí para que no dependa de eso.
      const precios = verPreciosCompra(auth);
      return {status: 200, result: {operation_id: key, invoice_id: params.id, folio: f.folio, receipts: amparo.n,
        received_value: precios && f.excess !== null ? amparo.valor : null, excess_before: precios ? f.excess : null, excess: precios ? excedente : null,
        requires_authorization: pide, supplier_revision: rev}};
    },
  });

  // Anular una factura capturada por error (una vez, con motivo, sin pagos aplicados). Libera sus recepciones. AUD-117: recalcula
  // el excedente de las otras facturas vigentes de su OC.
  command('/api/v1/finanzas/cxp/facturas/:id/anulacion', {
    name: 'anularFacturaProveedor', params: idParam, permissions: CXP,
    schema: z.strictObject({reason: shortText(500), expected_supplier_revision: revision}),
    receipt: receiptFrom({operation_id: z.string(), invoice_id: z.string(), folio: z.string(), cancelled: z.boolean(), supplier_revision: z.string()}),
    execute: async ({client: c, auth, key, params, body}) => {
      const base = (await c.query('SELECT supplier_id FROM supplier_invoices WHERE laboratory_id=$1 AND id=$2', [config.labId, params.id])).rows[0];
      if (!base) fail(404, 'NO_ENCONTRADO');
      await revisionProveedor(c, config, base.supplier_id, body.expected_supplier_revision);
      const f = (await c.query(`WITH ${FACTURAS_CTE} SELECT folio,purchase_order_id,cancelled_at,applied::text AS applied FROM facturas WHERE id=$2`, [config.labId, params.id])).rows[0];
      if (f.cancelled_at) fail(409, 'YA_ANULADA', `la factura ${f.folio} ya está anulada`);
      if (Number(f.applied) !== 0) fail(409, 'FACTURA_CON_PAGOS', `la factura ${f.folio} tiene ${f.applied} aplicado; reverse los pagos antes de anularla`);
      await guarded({P0001: [409, 'FACTURA_CON_PAGOS', 'la factura tiene pagos aplicados']}, () => c.query(`UPDATE supplier_invoices SET cancelled_at=clock_timestamp(),cancelled_by=$3,
        cancel_reason=$4,cancel_operation_id=$5 WHERE laboratory_id=$1 AND id=$2`, [config.labId, params.id, auth.user_id, body.reason, key]));
      // AUD-117: las facturas vigentes de la misma OC registradas después ya no cuentan esta en lo facturado antes: su excedente se
      // recalcula (puede bajar), con su bitácora.
      await recalcularExcedentes(c, config, {purchaseOrderId: f.purchase_order_id, actor: auth.user_id, operation: key, motivo: `anulación de ${f.folio}`});
      // AUD-126: una factura anulada ya no pide autorización de su excedente.
      await marcarLeidoParaTodos(c, config, {kind: 'finanzas.excedente_subio', entity: 'factura_proveedor', entityId: params.id});
      // D16: lo que las notas de crédito tenían aplicado a esta factura queda libre y pasa a otra factura vigente de la OC, si la hay.
      const reaplicadas = await aplicarNotasCredito(c, config, {purchaseOrderId: f.purchase_order_id, actor: auth.user_id, operation: key});
      if (reaplicadas.aplicaciones.length) await comprobarNotasCredito(c);
      const rev = await avanzarProveedor(c, config, base.supplier_id);
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'finanzas', entity: 'factura_proveedor', entityId: params.id, action: 'factura_proveedor_anulada',
        data: {folio: f.folio, reason: body.reason, credit_notes_reapplied: String(new Set(reaplicadas.aplicaciones.map(a => a.note_id)).size)}});
      return {status: 200, result: {operation_id: key, invoice_id: params.id, folio: f.folio, cancelled: true, supplier_revision: rev}};
    },
  });

  const reciboPago = receiptFrom({operation_id: z.string(), payment_id: z.string(), folio: z.string(), supplier_id: z.string(), amount: z.string(),
    applied: z.string(), unapplied: z.string(), status: z.string(), supplier_revision: z.string()});

  // Pago a proveedor (transferencia con referencia o efectivo) con aplicaciones opcionales; lo no aplicado queda como
  // anticipo al proveedor y se aplica después.
  command('/api/v1/finanzas/cxp/pagos', {
    name: 'registrarPagoProveedor', permissions: CXP,
    schema: z.strictObject({supplier_id: uuid, amount: importe, method: z.enum(['transferencia', 'efectivo']), reference: optionalText(120), paid_on: isoDate,
      notes: optionalText(1000), expected_supplier_revision: revision, applications: aplicaciones.optional().default([])})
      .refine(v => v.method !== 'transferencia' || v.reference, 'la transferencia exige referencia'),
    receipt: reciboPago,
    execute: async ({client: c, auth, key, body}) => {
      const today = await labToday(c, config);
      if (body.paid_on > today) fail(422, 'FECHA_FUTURA', 'la fecha del pago no puede ser posterior a hoy (fecha del laboratorio)');
      await proveedor(c, config, body.supplier_id);
      await revisionProveedor(c, config, body.supplier_id, body.expected_supplier_revision);
      await validarAplicacionesProveedor(c, config, {supplierId: body.supplier_id, aplicaciones: body.applications, disponible: body.amount});
      await exigirExcedenteAutorizado(c, config, body.applications);
      const paymentId = randomUUID();
      await c.query(`INSERT INTO supplier_payments(laboratory_id,id,supplier_id,amount,method,reference,paid_on,notes,recorded_by,operation_id)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`, [config.labId, paymentId, body.supplier_id, body.amount, body.method, body.reference, body.paid_on, body.notes, auth.user_id, key]);
      await insertarAplicacionesProveedor(c, config, {paymentId, aplicaciones: body.applications, actor: auth.user_id, operation: key});
      await comprobarSaldosProveedor(c);
      await comprobarExcedente(c);
      const rev = await avanzarProveedor(c, config, body.supplier_id);
      const p = await estadoPagoProveedor(c, config, paymentId);
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'finanzas', entity: 'pago_proveedor', entityId: paymentId, action: 'pago_proveedor_registrado',
        data: {folio: p.folio, supplier_id: body.supplier_id, amount: p.amount, method: body.method, applied: p.applied}});
      return {status: 201, result: {operation_id: key, payment_id: paymentId, folio: p.folio, supplier_id: body.supplier_id, amount: p.amount, applied: p.applied,
        unapplied: p.unapplied, status: p.status, supplier_revision: rev}};
    },
  });

  command('/api/v1/finanzas/cxp/pagos/:id/aplicacion', {
    name: 'aplicarPagoProveedor', params: idParam, permissions: CXP,
    schema: z.strictObject({expected_supplier_revision: revision, applications: aplicaciones.refine(v => v.length > 0, 'indica al menos una aplicación')}),
    receipt: reciboPago,
    execute: async ({client: c, auth, key, params, body}) => {
      const base = (await c.query('SELECT supplier_id FROM supplier_payments WHERE laboratory_id=$1 AND id=$2', [config.labId, params.id])).rows[0];
      if (!base) fail(404, 'NO_ENCONTRADO');
      await revisionProveedor(c, config, base.supplier_id, body.expected_supplier_revision);
      const antes = await estadoPagoProveedor(c, config, params.id);
      if (antes.status === 'reversado') fail(409, 'PAGO_REVERSADO', `el pago ${antes.folio} está reversado`);
      await validarAplicacionesProveedor(c, config, {supplierId: base.supplier_id, aplicaciones: body.applications, disponible: antes.unapplied});
      await exigirExcedenteAutorizado(c, config, body.applications);
      await insertarAplicacionesProveedor(c, config, {paymentId: params.id, aplicaciones: body.applications, actor: auth.user_id, operation: key});
      await comprobarSaldosProveedor(c);
      await comprobarExcedente(c);
      const rev = await avanzarProveedor(c, config, base.supplier_id);
      const p = await estadoPagoProveedor(c, config, params.id);
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'finanzas', entity: 'pago_proveedor', entityId: params.id, action: 'pago_proveedor_aplicado',
        data: {folio: p.folio, applied: p.applied, unapplied: p.unapplied}});
      return {status: 200, result: {operation_id: key, payment_id: params.id, folio: p.folio, supplier_id: base.supplier_id, amount: p.amount, applied: p.applied,
        unapplied: p.unapplied, status: p.status, supplier_revision: rev}};
    },
  });

  // Reverso de un pago a proveedor (contramovimiento; una vez; motivo obligatorio): restituye el saldo de cada factura.
  command('/api/v1/finanzas/cxp/pagos/:id/reverso', {
    name: 'reversarPagoProveedor', params: idParam, permissions: ['finanzas.reversar'],
    authorize: async ({auth}) => {if (!labScope(auth, 'finanzas.cxp')) throw new ApiError(403, 'NO_AUTORIZADO');},
    schema: z.strictObject({expected_supplier_revision: revision, reason: shortText(500)}),
    receipt: receiptFrom({operation_id: z.string(), payment_id: z.string(), folio: z.string(), reversed: z.boolean(), facturas_restituidas: z.string(), supplier_revision: z.string()}),
    execute: async ({client: c, auth, key, params, body}) => {
      const base = (await c.query('SELECT supplier_id FROM supplier_payments WHERE laboratory_id=$1 AND id=$2', [config.labId, params.id])).rows[0];
      if (!base) fail(404, 'NO_ENCONTRADO');
      await revisionProveedor(c, config, base.supplier_id, body.expected_supplier_revision);
      const p = (await c.query('SELECT folio,amount::text AS amount,reversed_at FROM supplier_payments WHERE laboratory_id=$1 AND id=$2 FOR NO KEY UPDATE', [config.labId, params.id])).rows[0];
      if (p.reversed_at) fail(409, 'YA_REVERSADO', `el pago ${p.folio} ya fue reversado`);
      const netos = (await c.query(`SELECT a.invoice_id,sum(a.amount)::text AS neto FROM supplier_payment_applications a WHERE a.laboratory_id=$1 AND a.payment_id=$2
        GROUP BY a.invoice_id HAVING sum(a.amount)>0 ORDER BY a.invoice_id`, [config.labId, params.id])).rows;
      for (const n of netos) {
        await c.query('INSERT INTO supplier_payment_applications(laboratory_id,id,payment_id,invoice_id,amount,applied_by,operation_id) VALUES($1,$2,$3,$4,-($5::numeric),$6,$7)',
          [config.labId, randomUUID(), params.id, n.invoice_id, n.neto, auth.user_id, key]);
      }
      await c.query(`UPDATE supplier_payments SET reversed_at=clock_timestamp(),reversed_by=$3,reversal_reason=$4,reversal_operation_id=$5 WHERE laboratory_id=$1 AND id=$2`,
        [config.labId, params.id, auth.user_id, body.reason, key]);
      await comprobarSaldosProveedor(c);
      // D16: una nota que quedó como saldo a favor se aplica sola al saldo que el reverso devolvió a las facturas de su OC.
      const ordenes = (await c.query(`SELECT DISTINCT i.purchase_order_id FROM supplier_invoices i WHERE i.laboratory_id=$1 AND i.id=ANY($2::uuid[])`,
        [config.labId, netos.map(n => n.invoice_id)])).rows;
      for (const o of ordenes) await aplicarNotasCredito(c, config, {purchaseOrderId: o.purchase_order_id, actor: auth.user_id, operation: key});
      await comprobarNotasCredito(c);
      const rev = await avanzarProveedor(c, config, base.supplier_id);
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'finanzas', entity: 'pago_proveedor', entityId: params.id, action: 'pago_proveedor_reversado',
        data: {folio: p.folio, amount: p.amount, reason: body.reason, facturas_restituidas: String(netos.length)}});
      return {status: 200, result: {operation_id: key, payment_id: params.id, folio: p.folio, reversed: true, facturas_restituidas: String(netos.length), supplier_revision: rev}};
    },
  });
}

