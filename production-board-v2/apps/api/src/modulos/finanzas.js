import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {ApiError} from '../security.js';
import {parse, uuid} from '../contracts.js';
import {customerContext} from '../customer-access.js';
import {readRoute, commandRoute, receiptFrom, labScope, revision, shortText, optionalText, fail, guarded, audit, notify, isoDate,
  labToday, currentSettings, requireSettings, isoText, atText, cursorFor, page, AT, ID, cursorParam, limitParam} from '../comun.js';
import {registrarEntidadArchivo} from '../dominio/archivos.js';
import {anticipoDePagoBloqueado, exigirPagoLibre, ORDEN_DEL_ANTICIPO_SQL, rechazarAnticipoPorReverso} from '../dominio/pago-anticipado.js';
import {registrarTareaPlanificador} from '../planificador.js';
import {FACTURAS_CTE, RECEPCIONES_CTE} from '../dominio/finanzas-cxp.js';
import {SALDOS_CTE, PAGOS_CTE, ESTADO_PAGO_SQL, ESTADO_CARGO_SQL, DIAS_VENCIDO_SQL, TRAMO_SQL, patronBusqueda, revisionEsperada, avanzarCuenta,
  comprobarSaldos, clienteExiste, validarAplicaciones, insertarAplicaciones, estadoPago, tramosAging} from '../dominio/finanzas.js';
import {fechaDiaTexto} from '../../../../shared/fechas-texto.js';
import {porDecidir, ETIQUETA_POR_DECIDIR, ETIQUETA_SE_COBRA} from '../dominio/ingreso-neto.js';

// Finanzas (fase 1): resumen, cuentas por cobrar, antigüedad de saldos, estados de cuenta, pagos (registrar, aplicar,
// reversar), notas de crédito y de cargo y cobranza. Reutiliza 024 (cargos, notas, pagos y aplicaciones) y 029 (casos y
// gestiones de cobranza). Permisos (alcance laboratorio, evaluados en servidor en cada lectura y comando):
//  · leer todo: finanzas.leer (economía interna);
//  · registrar un pago manual: finanzas.leer + un contexto INTERNO propio con la concesión payments.manual.record
//    (ACC-04/H02.2); solo efectivo o transferencia; el contexto de recepción (lab_staff) limita al cliente del contexto;
//  · aplicar el remanente de un pago: finanzas.cobranza · reversar un pago: finanzas.reversar (motivo obligatorio);
//  · notas de crédito y de cargo (documentos internos, sin efecto fiscal): finanzas.facturar;
//  · casos y gestiones de cobranza: finanzas.cobranza;
//  · decisión de cobranza sobre el saldo de una orden cancelada «por decidir» (AUD-69): «se cobra», finanzas.cobranza; «se
//    acredita» emite la nota de crédito por el saldo con el mecanismo de las notas y pide cobranza Y facturar (AUD-74: quien emite
//    notas de crédito sigue siendo quien tiene ese permiso);
//  · revertir una decisión «se cobra» equivocada (AUD-81): finanzas.cobranza, con motivo; una «se acredita» no se revierte.
// Sin facturación fiscal: finanzas.facturar no autoriza CFDI, timbrado ni datos fiscales (no existen en este sistema).
// Fase 2 en módulos aparte: compras y cuentas por pagar (finanzas-cxp.js, migración 034) y análisis de solo lectura
// (finanzas-analisis.js: rentabilidad, valuación de inventario y activos). Aquí solo se agregan sus contadores.
const LEER = ['finanzas.leer'];
const INTERNOS = new Set(['lab_admin', 'lab_staff', 'technician']);
const PAGO_MANUAL = 'payments.manual.record';
const idParam = z.strictObject({id: uuid});
const clienteParam = z.strictObject({customerId: uuid});
// Importe con hasta 2 decimales (numeric(14,2)): nunca se redondea en silencio un tercer decimal. Lo reutiliza Dentistas
// para el límite de crédito (H-22).
export const MONEY2 = /^(0|[1-9][0-9]{0,11})(\.[0-9]{1,2})?$/;
const importe = z.string().max(15).regex(MONEY2).refine(v => /[1-9]/.test(v), 'importe no positivo');
const aplicaciones = z.array(z.strictObject({charge_id: uuid, amount: importe})).max(100)
  .refine(v => new Set(v.map(a => a.charge_id)).size === v.length, 'cargo repetido en las aplicaciones');
const busqueda = z.string().trim().max(120).optional();
const NIVEL_PRIORIDAD = {alta: 0, media: 1, baja: 2};

// Contextos internos propios con la concesión de pago manual (solo presentación; el comando vuelve a validarlos).
async function contextosDePago(c, config, auth) {
  return (await c.query(`SELECT oc.id AS context_id,oc.kind,oc.customer_id,cu.display_name AS customer_name FROM order_contexts oc
    JOIN order_context_grants g ON (g.laboratory_id,g.context_id,g.permission)=(oc.laboratory_id,oc.id,$3)
    LEFT JOIN customers cu ON (cu.laboratory_id,cu.id)=(oc.laboratory_id,oc.customer_id)
    WHERE oc.laboratory_id=$1 AND oc.user_id=$2 AND oc.active AND oc.kind IN ('lab_admin','lab_staff','technician')
      AND (oc.customer_id IS NULL OR cu.active) ORDER BY (oc.kind='lab_admin') DESC,cu.display_name NULLS FIRST,oc.id`,
  [config.labId, auth.user_id, PAGO_MANUAL])).rows;
}
// AUD-74 (David, 2026-10-08): «se acredita» pide cobranza y facturar; «se cobra» y revertir, solo cobranza.
const puedeAcreditar = auth => labScope(auth, 'finanzas.cobranza') && labScope(auth, 'finanzas.facturar');
const puede = auth => ({aplicar: labScope(auth, 'finanzas.cobranza'), reversar: labScope(auth, 'finanzas.reversar'),
  notas: labScope(auth, 'finanzas.facturar'), cobranza: labScope(auth, 'finanzas.cobranza'), acreditar: puedeAcreditar(auth),
  configurar: labScope(auth, 'finanzas.configurar'),
  comprobantes: labScope(auth, 'finanzas.cobranza'),
  // Fase 2: cuentas por pagar, activos y lectura de costos de otros módulos (solo presentación; el servidor vuelve a evaluar).
  cxp: labScope(auth, 'finanzas.cxp'), reversar_cxp: labScope(auth, 'finanzas.cxp') && labScope(auth, 'finanzas.reversar'),
  activos: labScope(auth, 'finanzas.activos'), costos_inventario: labScope(auth, 'inventario.costos'), nomina: labScope(auth, 'nomina.leer'),
  equipos: labScope(auth, 'equipos.leer')});

async function limitesAging(c, config) {
  return (await currentSettings(c, config, 'finanzas.aging'))?.payload?.limites_dias ?? null;
}

// Saldo de cada cargo (SALDOS_CTE, $1 = laboratorio) con la marca `por_decidir`: cargo con saldo de una orden cancelada antes de
// producción sobre el que cobranza aún no decidió «se cobra» (AUD-59, AUD-69). AUD-68 (David, 2026-10-07): lo por decidir sale de
// todos los vencidos (contadores, Resumen, Cuentas por cobrar, insignia de Aging, cobranza, estados de cuenta y el aviso «Saldo
// vencido») y se muestra aparte, como en la antigüedad; tampoco es «corriente». Así saldo = corriente + vencido + por decidir.
const SD_CTE = `${SALDOS_CTE}, sd AS (SELECT s.*,(s.balance>0 AND ${porDecidir('$1', 's.order_id', 's.id')}) AS por_decidir FROM saldos s)`;
// Estado del cargo para presentar (alias de `sd`): «por_decidir» en lugar de vencido o corriente (AUD-68).
const ESTADO_SD_SQL = (alias, hoy) => `CASE WHEN ${alias}.por_decidir THEN 'por_decidir' ELSE ${ESTADO_CARGO_SQL(alias, hoy)} END`;
// AUD-69 y AUD-81: decisión «se cobra» vigente (sin revertir) del cargo `alias` (con su id), como LEFT JOIN LATERAL `dv` (id,
// cobro_decidido_el, decision_amount; NULL si no tiene), y fecha de su última reversión (`revertida_el`, si alguna se revirtió).
// $1 = laboratorio; `tz` = marcador de la zona del laboratorio. A lo más hay una vigente por cargo (guarda y llave de 070). AUD-84:
// `revertible` dice si «Revertir decisión» procede: no hay pagos aplicados, reversos ni notas de crédito sobre el cargo después de la
// decisión (MOVIMIENTOS_POSTERIORES_SQL, la misma condición del comando).
const MOVIMIENTOS_POSTERIORES_SQL = (chargeId, decidedAt) => `(EXISTS(SELECT 1 FROM payment_applications a_p WHERE a_p.laboratory_id=$1 AND a_p.charge_id=${chargeId}
      AND a_p.created_at>${decidedAt}) OR EXISTS(SELECT 1 FROM charge_credits x_p WHERE x_p.laboratory_id=$1 AND x_p.charge_id=${chargeId} AND x_p.created_at>${decidedAt}))`;
const DECISION_VIGENTE_JOIN = (alias, tz) => `LEFT JOIN LATERAL (SELECT cd.id AS decision_id,(cd.decided_at AT TIME ZONE ${tz})::date::text AS cobro_decidido_el,
    cd.amount::numeric(14,2)::text AS decision_amount,NOT ${MOVIMIENTOS_POSTERIORES_SQL('cd.charge_id', 'cd.decided_at')} AS revertible
    FROM collection_decisions cd WHERE cd.laboratory_id=$1 AND cd.charge_id=${alias}.id AND cd.decision='se_cobra'
      AND NOT EXISTS(SELECT 1 FROM collection_decision_reversals cr WHERE cr.laboratory_id=cd.laboratory_id AND cr.decision_id=cd.id)
    ORDER BY cd.decided_at DESC LIMIT 1) dv ON true`;
const REVERTIDA_EL_SQL = (alias, tz) => `(SELECT (max(cr.reversed_at) AT TIME ZONE ${tz})::date::text FROM collection_decision_reversals cr
    JOIN collection_decisions cd ON (cd.laboratory_id,cd.id)=(cr.laboratory_id,cr.decision_id) WHERE cr.laboratory_id=$1 AND cd.charge_id=${alias}.id)`;

// Antigüedad de saldos a la fecha del laboratorio: tramo por cargo según días vencidos; por cliente y por tramo.
// AUD-59 (David, 2026-10-07): el saldo del cargo de una orden cancelada antes de producción (D28 no puso la nota porque había un
// pago aplicado; cobranza decide, FIN-04) va aparte, como «orden cancelada · por decidir», y no en sus tramos, para que cobranza
// lo vea. El total sigue siendo todo el saldo por cobrar: total = Σ tramos + por decidir, en el laboratorio y en cada cliente
// (el vencido del cliente es el de sus tramos). En la CTE `t`, tramo NULL = por decidir. AUD-68: `por_decidir.vencido` es la
// parte con vencimiento pasado, la que antes contaba en los vencidos. AUD-69: con «se cobra» vuelve a su tramo (por su
// vencimiento, que no cambia) y el cargo lo dice (`cobro_decidido_el`, con su decisión vigente: `decision_id`). AUD-81: esos cargos
// también se listan en `se_cobra` (su saldo ya está en los tramos; la lista es para revertir la decisión desde su línea), y al
// revertirla el cargo vuelve a por decidir y lo dice (`revertida_el`). AUD-84: cada decidida dice si se puede revertir (`revertible`).
async function aging(c, config, today, limites) {
  const tramos = tramosAging(limites);
  const T = `WITH ${SD_CTE}, t AS (SELECT s.*,${DIAS_VENCIDO_SQL('s', '$2::date')} AS dias,
      CASE WHEN s.por_decidir THEN NULL ELSE ${TRAMO_SQL(DIAS_VENCIDO_SQL('s', '$2::date'), '$3')} END AS tramo
    FROM sd s WHERE s.balance>0)`;
  const cargos = (await c.query(`${T}
    SELECT t.id,t.folio,t.kind,t.concept,t.customer_id,t.balance::text AS balance,t.due_date::text AS due_date,t.dias,t.tramo,t.tramo IS NULL AS por_decidir,
      oa.folio AS order_folio,CASE WHEN t.tramo IS NULL THEN (oa.cancelled_at AT TIME ZONE $4)::date::text END AS cancelada_el,
      dv.cobro_decidido_el,dv.decision_id,dv.decision_amount,dv.revertible,CASE WHEN t.tramo IS NULL THEN ${REVERTIDA_EL_SQL('t', '$4')} END AS revertida_el
    FROM t LEFT JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=($1,t.order_id) ${DECISION_VIGENTE_JOIN('t', '$4')} ORDER BY t.due_date,t.charge_number`,
  [config.labId, today, limites, config.laboratoryTimezone])).rows;
  // Por tramo; el grupo sin tramo es lo por decidir.
  const porTramo = (await c.query(`${T}
    SELECT tramo,sum(balance)::text AS monto,count(*)::int AS cargos,count(DISTINCT customer_id)::int AS clientes,
      coalesce(sum(balance) FILTER (WHERE dias>0),0)::numeric(14,2)::text AS vencido,count(*) FILTER (WHERE dias>0)::int AS cargos_vencidos FROM t GROUP BY tramo`,
  [config.labId, today, limites])).rows;
  const pd = porTramo.find(r => r.tramo === null);
  const porDecidir = {monto: pd?.monto ?? '0.00', cargos: pd?.cargos ?? 0, clientes: pd?.clientes ?? 0,
    vencido: {monto: pd?.vencido ?? '0.00', cargos: pd?.cargos_vencidos ?? 0}};
  const porCliente = (await c.query(`${T}
    SELECT t.customer_id,cu.display_name AS name,cu.kind,cp.code,t.tramo,sum(t.balance)::text AS monto,
      (SELECT sum(x.balance) FROM t x WHERE x.customer_id=t.customer_id)::text AS total,
      (SELECT coalesce(sum(x.balance),0) FROM t x WHERE x.customer_id=t.customer_id AND x.tramo>0)::text AS vencido
    FROM t JOIN customers cu ON (cu.laboratory_id,cu.id)=($1,t.customer_id) LEFT JOIN customer_profiles cp ON (cp.laboratory_id,cp.customer_id)=($1,t.customer_id)
    GROUP BY t.customer_id,cu.display_name,cu.kind,cp.code,t.tramo ORDER BY cu.display_name,t.tramo`, [config.labId, today, limites])).rows;
  const total = (await c.query(`WITH ${SALDOS_CTE} SELECT coalesce(sum(balance),0)::text AS t FROM saldos WHERE balance>0`, [config.labId])).rows[0].t;
  const clientes = new Map();
  for (const r of porCliente) {
    if (!clientes.has(r.customer_id)) clientes.set(r.customer_id, {customer_id: r.customer_id, name: r.name, kind: r.kind, code: r.code, total: r.total,
      vencido: r.vencido, por_tramo: tramos.map(() => '0.00'), por_decidir: '0.00', cargos: []});
    if (r.tramo === null) clientes.get(r.customer_id).por_decidir = r.monto;
    else clientes.get(r.customer_id).por_tramo[r.tramo] = r.monto;
  }
  for (const x of cargos) clientes.get(x.customer_id)?.cargos.push({id: x.id, folio: x.folio, kind: x.kind, concept: x.concept, order_folio: x.order_folio,
    balance: x.balance, due_date: x.due_date, dias: x.dias, tramo: x.tramo, por_decidir: x.por_decidir, cancelada_el: x.cancelada_el,
    cobro_decidido_el: x.cobro_decidido_el, decision_id: x.decision_id, decision_amount: x.decision_amount, revertible: x.revertible, revertida_el: x.revertida_el});
  const agregados = new Map(porTramo.map(r => [r.tramo, r]));
  const nombre = x => clientes.get(x.customer_id)?.name ?? null;
  return {corte: today, limites_dias: limites, total, tramos: tramos.map(t => ({...t, monto: agregados.get(t.indice)?.monto ?? '0.00',
    cargos: agregados.get(t.indice)?.cargos ?? 0, clientes: agregados.get(t.indice)?.clientes ?? 0})),
  por_decidir: {etiqueta: ETIQUETA_POR_DECIDIR, ...porDecidir, items: cargos.filter(x => x.por_decidir).map(x => ({id: x.id, folio: x.folio, order_folio: x.order_folio,
    customer_id: x.customer_id, name: nombre(x), balance: x.balance, due_date: x.due_date, dias: x.dias, cancelada_el: x.cancelada_el, revertida_el: x.revertida_el}))},
  se_cobra: {etiqueta: ETIQUETA_SE_COBRA, items: cargos.filter(x => x.decision_id).map(x => ({id: x.id, folio: x.folio, order_folio: x.order_folio,
    customer_id: x.customer_id, name: nombre(x), balance: x.balance, due_date: x.due_date, dias: x.dias, tramo: x.tramo, decision_id: x.decision_id,
    cobro_decidido_el: x.cobro_decidido_el, decision_amount: x.decision_amount, revertible: x.revertible}))},
  clientes: [...clientes.values()].sort((a, b) => b.vencido.localeCompare(a.vencido, 'en', {numeric: true}) || a.name.localeCompare(b.name))};
}
// Resumen de «por decidir» para los resúmenes con la antigüedad (contadores del panel y Resumen de Finanzas), sin la lista.
const resumenPorDecidir = ({items, ...r}) => r;
// AUD-68: lo por decidir con vencimiento pasado, que sale de los vencidos y se muestra aparte (contadores y Resumen). Con él las
// cifras cuadran con las de antes: vencido + vencido por decidir = todo lo vencido; cargos vencidos + sus cargos = todos.
const vencidoPorDecidir = r => ({etiqueta: ETIQUETA_POR_DECIDIR, monto: r.vpd_monto, cargos: r.vpd_cargos, cuentas: r.vpd_cuentas});

export async function registrar({app, pool, config}) {
  const read = readRoute(app, pool, config), command = commandRoute(app, pool, config);

  // Comprobantes de pago (archivo comercial): se adjuntan al pago ya registrado; la descarga se vuelve a autorizar.
  registrarEntidadArchivo('pago', {modulo: 'finanzas', leer: ['finanzas.leer'], subir: ['finanzas.cobranza'], retirar: ['finanzas.reversar'],
    existe: async (c, cfg, id) => (await c.query('SELECT 1 FROM payments WHERE laboratory_id=$1 AND id=$2', [cfg.labId, id])).rowCount === 1,
  });

  // ── Lecturas ────────────────────────────────────────────────────────────────────────────────────────────────────
  // Contadores de pestañas y del panel lateral (todo derivado del estado vigente) y facultades del actor. AUD-68: los vencidos
  // (cuentas, cargos, importe y cuentas vencidas sin caso; la insignia de Aging) no cuentan lo por decidir, que va aparte en
  // `vencido_por_decidir` (su parte vencida) y en `aging_por_decidir` (todo, como en la antigüedad).
  read('/api/v1/finanzas/contadores', LEER, async (c, req, auth) => {
    const today = await labToday(c, config);
    const r = (await c.query(`WITH ${SD_CTE}, ${PAGOS_CTE},
      cxc AS (SELECT customer_id,sum(balance) AS saldo,sum(balance) FILTER (WHERE due_date<$2::date AND NOT por_decidir) AS vencido,
        sum(balance) FILTER (WHERE due_date<$2::date AND por_decidir) AS vencido_pd FROM sd WHERE balance>0 GROUP BY customer_id),
      ult AS (SELECT DISTINCT ON (a.case_id) a.case_id,a.next_action_date FROM collection_activities a WHERE a.laboratory_id=$1 ORDER BY a.case_id,a.created_at DESC,a.id DESC)
      SELECT (SELECT count(*) FROM cxc)::int AS cuentas_con_saldo,
        (SELECT count(*) FROM cxc WHERE vencido>0)::int AS cuentas_vencidas,
        (SELECT count(*) FROM saldos WHERE balance>0)::int AS cargos_abiertos,
        (SELECT count(*) FROM sd WHERE balance>0 AND due_date<$2::date AND NOT por_decidir)::int AS cargos_vencidos,
        (SELECT coalesce(sum(saldo),0) FROM cxc)::text AS saldo_total,
        (SELECT coalesce(sum(vencido),0) FROM cxc)::text AS vencido_total,
        (SELECT coalesce(sum(vencido_pd),0) FROM cxc)::numeric(14,2)::text AS vpd_monto,
        (SELECT count(*) FROM sd WHERE balance>0 AND due_date<$2::date AND por_decidir)::int AS vpd_cargos,
        (SELECT count(*) FROM cxc WHERE vencido_pd>0)::int AS vpd_cuentas,
        (SELECT count(*) FROM pagos WHERE unapplied>0)::int AS pagos_con_remanente,
        (SELECT coalesce(sum(unapplied),0) FROM pagos)::text AS anticipos_total,
        (SELECT count(*) FROM collection_cases cc JOIN cxc ON cxc.customer_id=cc.customer_id WHERE cc.laboratory_id=$1)::int AS casos_activos,
        (SELECT count(*) FROM cxc WHERE vencido>0 AND NOT EXISTS(SELECT 1 FROM collection_cases cc WHERE cc.laboratory_id=$1 AND cc.customer_id=cxc.customer_id))::int AS vencidas_sin_caso,
        (SELECT count(*) FROM collection_cases cc JOIN ult ON ult.case_id=cc.id JOIN cxc ON cxc.customer_id=cc.customer_id
          WHERE cc.laboratory_id=$1 AND ult.next_action_date<=$2::date)::int AS acciones_pendientes,
        (SELECT count(*) FROM charge_credits x WHERE x.laboratory_id=$1)::int AS notas_credito,
        (SELECT count(*) FROM charges ch WHERE ch.laboratory_id=$1 AND ch.kind='nota_cargo')::int AS notas_cargo`, [config.labId, today])).rows[0];
    // Fase 2: cuentas por pagar (034) y efectivo de Logística entregado por mensajeros y aún no recibido en Caja.
    const cxp = (await c.query(`WITH ${FACTURAS_CTE}, ${RECEPCIONES_CTE}
      SELECT (SELECT coalesce(sum(balance),0.00) FROM facturas WHERE balance>0)::text AS saldo,
        (SELECT coalesce(sum(balance),0.00) FROM facturas WHERE balance>0 AND due_date<$2::date)::text AS vencido,
        (SELECT count(*) FROM facturas WHERE balance>0)::int AS facturas_abiertas,
        (SELECT count(*) FROM facturas WHERE balance>0 AND due_date<$2::date)::int AS facturas_vencidas,
        (SELECT count(*) FROM facturas WHERE balance>0 AND due_date BETWEEN $2::date AND $2::date+7)::int AS vencen_7_dias,
        (SELECT count(*) FROM recepciones WHERE invoice_id IS NULL)::int AS recepciones_sin_factura`, [config.labId, today])).rows[0];
    const efectivo = (await c.query(`SELECT coalesce(sum(amount),0.00)::text AS monto,count(*)::int AS registros FROM logistics_cash_custody
      WHERE laboratory_id=$1 AND status='entregado'`, [config.labId])).rows[0];
    const limites = await limitesAging(c, config);
    let agingResumen = null, porDecidir = null;
    if (limites) {
      const a = await aging(c, config, today, limites);
      agingResumen = a.tramos.map(t => ({indice: t.indice, etiqueta: t.etiqueta, monto: t.monto, clientes: t.clientes}));
      // AUD-59: lo «por decidir» va aparte de los tramos; tramos + por decidir = saldo total por cobrar.
      porDecidir = resumenPorDecidir(a.por_decidir);
    }
    const {vpd_monto, vpd_cargos, vpd_cuentas, ...k} = r;
    return {hoy: today, ...k, vencido_por_decidir: vencidoPorDecidir(r), aging: agingResumen, aging_por_decidir: porDecidir,
      configuracion_pendiente: limites ? [] : ['finanzas.aging'], puede: puede(auth), contextos_pago: await contextosDePago(c, config, auth), cxp,
      efectivo_por_recibir: efectivo};
  });

  // Resumen: saldos, vencido, pagos del mes en curso, cuentas con saldo, tendencia de 6 meses y pagos recientes. AUD-68: el saldo
  // vencido, las cuentas vencidas y su porcentaje (sobre todo el saldo por cobrar) no cuentan lo por decidir, que va aparte.
  read('/api/v1/finanzas/resumen', LEER, async (c) => {
    const today = await labToday(c, config);
    const r = (await c.query(`WITH ${SD_CTE}, ${PAGOS_CTE}
      SELECT (SELECT coalesce(sum(balance),0) FROM saldos WHERE balance>0)::text AS saldo_total,
        (SELECT coalesce(sum(balance),0) FROM sd WHERE balance>0 AND due_date<$2::date AND NOT por_decidir)::text AS vencido_total,
        (SELECT count(DISTINCT customer_id) FROM saldos WHERE balance>0)::int AS cuentas_con_saldo,
        (SELECT count(DISTINCT customer_id) FROM sd WHERE balance>0 AND due_date<$2::date AND NOT por_decidir)::int AS cuentas_vencidas,
        (SELECT coalesce(sum(balance),0) FROM sd WHERE balance>0 AND due_date<$2::date AND por_decidir)::numeric(14,2)::text AS vpd_monto,
        (SELECT count(*) FROM sd WHERE balance>0 AND due_date<$2::date AND por_decidir)::int AS vpd_cargos,
        (SELECT count(DISTINCT customer_id) FROM sd WHERE balance>0 AND due_date<$2::date AND por_decidir)::int AS vpd_cuentas,
        (SELECT coalesce(sum(unapplied),0) FROM pagos)::text AS anticipos_total,
        (SELECT coalesce(sum(amount),0) FROM pagos WHERE reversed_at IS NULL AND received_on>=date_trunc('month',$2::date)::date AND received_on<=$2::date)::text AS pagos_mes,
        (SELECT count(*) FROM pagos WHERE reversed_at IS NULL AND received_on>=date_trunc('month',$2::date)::date AND received_on<=$2::date)::int AS pagos_mes_n,
        date_trunc('month',$2::date)::date::text AS mes_desde,
        CASE WHEN (SELECT coalesce(sum(balance),0) FROM saldos WHERE balance>0)>0
          THEN round(100*(SELECT coalesce(sum(balance),0) FROM sd WHERE balance>0 AND due_date<$2::date AND NOT por_decidir)/(SELECT sum(balance) FROM saldos WHERE balance>0))::int
          END AS pct_vencido`,
    [config.labId, today])).rows[0];
    const {vpd_monto, vpd_cargos, vpd_cuentas, ...k} = r;
    k.vencido_por_decidir = vencidoPorDecidir(r);
    // Movimientos netos de la cuenta por fecha de negocio (misma definición que el estado de cuenta).
    const tendencia = (await c.query(`WITH mov AS (
        SELECT ch.issued_on AS fecha,ch.amount AS cargos,0::numeric AS creditos,0::numeric AS pagos FROM charges ch WHERE ch.laboratory_id=$1
        UNION ALL SELECT (x.created_at AT TIME ZONE $3)::date,0,x.amount,0 FROM charge_credits x WHERE x.laboratory_id=$1
        UNION ALL SELECT p.received_on,0,0,p.amount FROM payments p WHERE p.laboratory_id=$1
        UNION ALL SELECT (p.reversed_at AT TIME ZONE $3)::date,0,0,-p.amount FROM payments p WHERE p.laboratory_id=$1 AND p.reversed_at IS NOT NULL),
      meses AS (SELECT generate_series(date_trunc('month',$2::date)-interval '5 months',date_trunc('month',$2::date),interval '1 month')::date AS mes)
      SELECT to_char(m.mes,'YYYY-MM') AS mes,
        (SELECT coalesce(sum(cargos),0) FROM mov WHERE fecha>=m.mes AND fecha<(m.mes+interval '1 month')::date)::text AS cargos,
        (SELECT coalesce(sum(creditos),0) FROM mov WHERE fecha>=m.mes AND fecha<(m.mes+interval '1 month')::date)::text AS notas_credito,
        (SELECT coalesce(sum(pagos),0) FROM mov WHERE fecha>=m.mes AND fecha<(m.mes+interval '1 month')::date)::text AS pagos,
        (SELECT coalesce(sum(cargos-creditos-pagos),0) FROM mov WHERE fecha<(m.mes+interval '1 month')::date AND fecha<=$2::date)::text AS saldo_cierre
      FROM meses m ORDER BY m.mes`, [config.labId, today, config.laboratoryTimezone])).rows;
    const recientes = (await c.query(`WITH ${PAGOS_CTE} SELECT p.id,p.folio,p.received_on::text AS received_on,cu.display_name AS customer_name,p.method,
      p.amount::text AS amount,p.unapplied::text AS unapplied,${ESTADO_PAGO_SQL('p')} AS status FROM pagos p JOIN customers cu ON (cu.laboratory_id,cu.id)=($1,p.customer_id)
      ORDER BY p.created_at DESC,p.id DESC LIMIT 5`, [config.labId])).rows;
    const limites = await limitesAging(c, config);
    const a = limites ? await aging(c, config, today, limites) : null;
    // AUD-59: lo «por decidir» va aparte de los tramos; tramos + por decidir = saldo total por cobrar.
    return {hoy: today, ...k, tendencia, recientes, aging: a?.tramos ?? null, aging_por_decidir: a ? resumenPorDecidir(a.por_decidir) : null,
      configuracion_pendiente: limites ? [] : ['finanzas.aging']};
  });

  // Cuentas (clientes responsables) con saldo por cobrar, vencido, anticipos y revisión de la cuenta. AUD-68: el vencido, los
  // cargos vencidos y los días de mora no cuentan lo por decidir, que va aparte (`por_decidir`, `cargos_por_decidir`); tampoco
  // es corriente: saldo = corriente + vencido + por decidir.
  read('/api/v1/finanzas/cuentas', LEER, async (c, req) => {
    const q = parse(z.strictObject({todas: z.enum(['0', '1']).optional(), q: busqueda}), req.query ?? {});
    const today = await labToday(c, config);
    const credito = (await currentSettings(c, config, 'finanzas.credito'))?.payload ?? null;
    const items = (await c.query(`WITH ${SD_CTE}, ${PAGOS_CTE},
      cxc AS (SELECT customer_id,sum(balance) FILTER (WHERE balance>0) AS saldo,sum(balance) FILTER (WHERE balance>0 AND due_date<$2::date AND NOT por_decidir) AS vencido,
        sum(balance) FILTER (WHERE por_decidir) AS por_decidir,count(*) FILTER (WHERE por_decidir) AS cargos_pd,
        count(*) FILTER (WHERE balance>0) AS abiertos,count(*) FILTER (WHERE balance>0 AND due_date<$2::date AND NOT por_decidir) AS vencidos,
        max($2::date-due_date) FILTER (WHERE balance>0 AND due_date<$2::date AND NOT por_decidir) AS max_dias,count(*) AS cargos FROM sd GROUP BY customer_id),
      ant AS (SELECT customer_id,sum(unapplied) AS anticipos,count(*) FILTER (WHERE unapplied>0) AS con_remanente,count(*) AS pagos FROM pagos GROUP BY customer_id)
      SELECT cu.id AS customer_id,cu.display_name AS name,cu.kind,cu.active,cp.code,cp.status,cp.credit_days,cp.credit_limit::text AS credit_limit,
        coalesce(cxc.saldo,0)::text AS saldo,coalesce(cxc.vencido,0)::text AS vencido,
        (coalesce(cxc.saldo,0)-coalesce(cxc.vencido,0)-coalesce(cxc.por_decidir,0))::text AS corriente,
        coalesce(cxc.por_decidir,0)::numeric(14,2)::text AS por_decidir,coalesce(cxc.cargos_pd,0)::int AS cargos_por_decidir,
        coalesce(ant.anticipos,0)::text AS anticipos,coalesce(ant.con_remanente,0)::int AS pagos_con_remanente,
        coalesce(cxc.abiertos,0)::int AS cargos_abiertos,coalesce(cxc.vencidos,0)::int AS cargos_vencidos,cxc.max_dias::int AS max_dias_vencido,
        coalesce(cas.revision,0)::text AS revision,(cp.credit_limit IS NOT NULL AND coalesce(cxc.saldo,0)>cp.credit_limit) AS excede_limite,
        (SELECT si.display_name FROM sites si WHERE si.laboratory_id=cp.laboratory_id AND si.id=cp.site_id) AS site_name
      FROM customers cu LEFT JOIN customer_profiles cp ON (cp.laboratory_id,cp.customer_id)=(cu.laboratory_id,cu.id)
      LEFT JOIN cxc ON cxc.customer_id=cu.id LEFT JOIN ant ON ant.customer_id=cu.id
      LEFT JOIN customer_account_state cas ON (cas.laboratory_id,cas.customer_id)=(cu.laboratory_id,cu.id)
      WHERE cu.laboratory_id=$1 AND (coalesce(cxc.cargos,0)>0 OR coalesce(ant.pagos,0)>0 OR ($3::boolean AND cu.active))
        AND ($4::text IS NULL OR concat_ws(' ',cu.display_name,cp.code,cp.legal_name) ILIKE $4)
      ORDER BY coalesce(cxc.saldo,0) DESC,cu.display_name LIMIT 1000`, [config.labId, today, q.todas === '1', patronBusqueda(q.q)])).rows;
    // El aviso de tope de crédito solo se muestra si la política del laboratorio lo pide.
    const avisar = credito?.avisar_tope_credito === true;
    return {hoy: today, items: items.map(i => ({...i, excede_limite: avisar && i.excede_limite})), credit_policy: credito};
  });

  // Cuenta de un cliente: cargos abiertos (orden FIFO por vencimiento) y pagos con remanente, con la revisión vigente. AUD-68: el
  // cargo por decidir tiene estado «por_decidir» (no es vencido ni corriente) y su saldo va aparte del vencido (`por_decidir`).
  // AUD-81: el cargo con una decisión «se cobra» vigente la dice (`decision_id`, `cobro_decidido_el`), para revertirla; AUD-84:
  // `revertible`, si se puede (sin pagos ni notas después de la decisión). AUD-94 (David, 2026-10-08): Pagos usa esta lista para
  // «Distribuir automáticamente» y la marca `por_decidir` del servidor para no proponer importes a lo por decidir.
  read('/api/v1/finanzas/cuentas/:customerId', LEER, async (c, req) => {
    const {customerId} = parse(clienteParam, req.params);
    const today = await labToday(c, config);
    const cliente = (await c.query(`SELECT cu.id AS customer_id,cu.display_name AS name,cu.kind,cu.active,cp.code,cp.status,cp.credit_days,cp.credit_limit::text AS credit_limit,
      coalesce((SELECT cas.revision FROM customer_account_state cas WHERE cas.laboratory_id=cu.laboratory_id AND cas.customer_id=cu.id),0)::text AS revision
      FROM customers cu LEFT JOIN customer_profiles cp ON (cp.laboratory_id,cp.customer_id)=(cu.laboratory_id,cu.id) WHERE cu.laboratory_id=$1 AND cu.id=$2`,
    [config.labId, customerId])).rows[0];
    if (!cliente) throw new ApiError(404, 'NO_ENCONTRADO');
    const cargos = (await c.query(`WITH ${SD_CTE}
      SELECT s.id,s.folio,s.kind,s.concept,oa.folio AS order_folio,h.patient_reference,s.amount::text AS amount,s.applied::text AS applied,
        s.credited::text AS credited,s.balance::text AS balance,s.issued_on::text AS issued_on,s.due_date::text AS due_date,
        ${DIAS_VENCIDO_SQL('s', '$3::date')} AS dias_vencido,${ESTADO_SD_SQL('s', '$3::date')} AS estado,s.por_decidir,
        CASE WHEN s.por_decidir THEN (oa.cancelled_at AT TIME ZONE $4)::date::text END AS cancelada_el,dv.decision_id,dv.cobro_decidido_el,dv.decision_amount,dv.revertible
      FROM sd s LEFT JOIN orders o ON (o.laboratory_id,o.id)=($1,s.order_id) LEFT JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=($1,s.order_id)
      LEFT JOIN order_header_versions h ON (h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision)
      ${DECISION_VIGENTE_JOIN('s', '$4')}
      WHERE s.customer_id=$2 AND s.balance>0 ORDER BY s.due_date,s.issued_on,s.charge_number`, [config.labId, customerId, today, config.laboratoryTimezone])).rows;
    const pagos = (await c.query(`WITH ${PAGOS_CTE} SELECT p.id,p.folio,p.received_on::text AS received_on,p.method,p.reference,p.amount::text AS amount,
      p.applied::text AS applied,p.unapplied::text AS unapplied,${ORDEN_DEL_ANTICIPO_SQL} AS anticipo_de FROM pagos p WHERE p.customer_id=$2 AND p.unapplied>0 ORDER BY p.received_on,p.payment_number`,
    [config.labId, customerId])).rows;
    const tot = (await c.query(`SELECT coalesce(sum(x::numeric),0)::text AS saldo FROM unnest($1::text[]) x`, [cargos.map(x => x.balance)])).rows[0];
    const ven = (await c.query(`SELECT coalesce(sum(x::numeric),0)::text AS v FROM unnest($1::text[]) x`, [cargos.filter(x => x.estado === 'vencido').map(x => x.balance)])).rows[0];
    const pd = (await c.query(`SELECT coalesce(sum(x::numeric),0)::numeric(14,2)::text AS v FROM unnest($1::text[]) x`, [cargos.filter(x => x.por_decidir).map(x => x.balance)])).rows[0];
    const ant = (await c.query(`SELECT coalesce(sum(x::numeric),0)::text AS a FROM unnest($1::text[]) x`, [pagos.map(x => x.unapplied)])).rows[0];
    return {hoy: today, ...cliente, saldo: tot.saldo, vencido: ven.v, por_decidir: pd.v, anticipos: ant.a, cargos_abiertos: cargos, pagos_con_remanente: pagos};
  });

  // Cargos (órdenes y notas de cargo) con su saldo derivado. Filtros: estado, cliente y búsqueda (cliente, folio de
  // cargo u orden, dentista, referencia del paciente). Límite de 500 filas por consulta (truncated=true si hay más).
  // AUD-68: el cargo por decidir tiene estado «por_decidir»: no sale en «vencidos» ni en «corrientes», sino en su propio filtro.
  // AUD-81: el cargo con una decisión «se cobra» vigente la dice (`decision_id`, `cobro_decidido_el`, `decision_amount`) y su línea
  // lleva «Revertir decisión», con saldo o sin él; el por decidir dice si se revirtió una decisión anterior (`revertida_el`). AUD-84:
  // `revertible` es false si después de la decisión hubo pagos aplicados, reversos o notas de crédito sobre el cargo.
  read('/api/v1/finanzas/cargos', LEER, async (c, req) => {
    const q = parse(z.strictObject({estado: z.enum(['abiertos', 'vencidos', 'corrientes', 'por_decidir', 'pagados', 'todos']).optional().default('abiertos'),
      customer_id: uuid.optional(), q: busqueda}), req.query ?? {});
    const today = await labToday(c, config);
    const rows = (await c.query(`WITH ${SD_CTE}
      SELECT s.id,s.folio,s.kind,s.concept,s.customer_id,cu.display_name AS customer_name,cu.kind AS customer_kind,cp.code AS customer_code,
        s.order_id,oa.folio AS order_folio,h.patient_reference,d.id AS dentist_id,d.display_name AS dentist_name,
        s.amount::text AS amount,s.applied::text AS applied,s.credited::text AS credited,s.balance::text AS balance,
        s.issued_on::text AS issued_on,s.due_date::text AS due_date,${DIAS_VENCIDO_SQL('s', '$2::date')} AS dias_vencido,${ESTADO_SD_SQL('s', '$2::date')} AS estado,
        s.por_decidir,CASE WHEN s.por_decidir THEN (oa.cancelled_at AT TIME ZONE $6)::date::text END AS cancelada_el,
        dv.decision_id,dv.cobro_decidido_el,dv.decision_amount,dv.revertible,CASE WHEN s.por_decidir THEN ${REVERTIDA_EL_SQL('s', '$6')} END AS revertida_el
      FROM sd s JOIN customers cu ON (cu.laboratory_id,cu.id)=($1,s.customer_id)
      LEFT JOIN customer_profiles cp ON (cp.laboratory_id,cp.customer_id)=($1,s.customer_id)
      LEFT JOIN orders o ON (o.laboratory_id,o.id)=($1,s.order_id) LEFT JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=($1,s.order_id)
      LEFT JOIN order_header_versions h ON (h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision)
      LEFT JOIN dentists d ON (d.laboratory_id,d.id)=(h.laboratory_id,h.requesting_dentist_id)
      ${DECISION_VIGENTE_JOIN('s', '$6')}
      WHERE ($3='todos' OR ($3='abiertos' AND s.balance>0) OR ($3='vencidos' AND s.balance>0 AND s.due_date<$2::date AND NOT s.por_decidir)
          OR ($3='corrientes' AND s.balance>0 AND s.due_date>=$2::date AND NOT s.por_decidir) OR ($3='por_decidir' AND s.por_decidir)
          OR ($3='pagados' AND s.balance<=0))
        AND ($4::uuid IS NULL OR s.customer_id=$4)
        AND ($5::text IS NULL OR concat_ws(' ',s.folio,s.concept,cu.display_name,cp.code,oa.folio,h.patient_reference,d.display_name) ILIKE $5)
      ORDER BY s.due_date,s.charge_number LIMIT 501`, [config.labId, today, q.estado, q.customer_id ?? null, patronBusqueda(q.q), config.laboratoryTimezone])).rows;
    return {hoy: today, items: rows.slice(0, 500), truncated: rows.length > 500};
  });

  // Antigüedad de saldos (aging) por tramo y por cliente, a la fecha del laboratorio. Tramos configurados. AUD-59: las órdenes
  // canceladas antes de producción con saldo van aparte, en `por_decidir` (con su lista), no en los tramos. AUD-69:
  // `puede_decidir` dice si la sesión registra la decisión de cobranza (solo presentación; el comando vuelve a evaluarlo). AUD-74:
  // `puede_acreditar`, si además puede elegir «se acredita» (cobranza y facturar). AUD-81: quien decide también revierte una «se
  // cobra» (`se_cobra`, la lista de las decididas con saldo).
  read('/api/v1/finanzas/aging', LEER, async (c, req, auth) => {
    const today = await labToday(c, config);
    const limites = (await requireSettings(c, config, 'finanzas.aging')).payload.limites_dias;
    return {...(await aging(c, config, today, limites)), puede_decidir: labScope(auth, 'finanzas.cobranza'), puede_acreditar: puedeAcreditar(auth)};
  });

  // Estado de cuenta de un cliente por periodo: saldo inicial, movimientos con signo (cargos y notas de cargo +, notas de
  // crédito y pagos −, reversos de pago +), saldo corrido, saldo final y aplicaciones de pagos del periodo. El servidor
  // comprueba el invariante saldo_final = saldo_inicial + Σ movimientos.
  read('/api/v1/finanzas/estados-cuenta/:customerId', LEER, async (c, req) => {
    const {customerId} = parse(clienteParam, req.params);
    const q = parse(z.strictObject({desde: isoDate.optional(), hasta: isoDate.optional()}), req.query ?? {});
    const today = await labToday(c, config);
    const hasta = q.hasta ?? today, desde = q.desde ?? null;
    if (desde && desde > hasta) throw new ApiError(400, 'DATOS_INVALIDOS', 'El periodo es inválido: «desde» es posterior a «hasta».');
    const cliente = (await c.query(`SELECT cu.id AS customer_id,cu.display_name AS name,cu.kind,cp.code,cp.legal_name,cp.credit_days,cp.credit_limit::text AS credit_limit,
      cp.address,cp.email,cp.phone FROM customers cu LEFT JOIN customer_profiles cp ON (cp.laboratory_id,cp.customer_id)=(cu.laboratory_id,cu.id)
      WHERE cu.laboratory_id=$1 AND cu.id=$2`, [config.labId, customerId])).rows[0];
    if (!cliente) throw new ApiError(404, 'NO_ENCONTRADO');
    const MOV = `mov AS (
      SELECT ch.issued_on AS fecha,CASE ch.kind WHEN 'orden' THEN 'cargo' ELSE 'nota_cargo' END AS tipo,ch.folio,ch.concept AS concepto,ch.amount AS importe,ch.created_at AS orden_at,ch.id AS ref_id
        FROM charges ch WHERE ch.laboratory_id=$1 AND ch.customer_id=$2
      UNION ALL SELECT (x.created_at AT TIME ZONE $3)::date,'nota_credito',x.folio,'Nota de crédito sobre '||ch.folio||' · '||x.reason,-x.amount,x.created_at,x.id
        FROM charge_credits x JOIN charges ch ON (ch.laboratory_id,ch.id)=(x.laboratory_id,x.charge_id) WHERE x.laboratory_id=$1 AND ch.customer_id=$2
      UNION ALL SELECT p.received_on,'pago',p.folio,'Pago en '||p.method||coalesce(' · ref. '||p.reference,''),-p.amount,p.created_at,p.id
        FROM payments p WHERE p.laboratory_id=$1 AND p.customer_id=$2
      UNION ALL SELECT (p.reversed_at AT TIME ZONE $3)::date,'reverso_pago',p.folio,'Reverso del pago '||p.folio||' · '||p.reversal_reason,p.amount,p.reversed_at,p.id
        FROM payments p WHERE p.laboratory_id=$1 AND p.customer_id=$2 AND p.reversed_at IS NOT NULL)`;
    const args = [config.labId, customerId, config.laboratoryTimezone, desde, hasta];
    const saldos = (await c.query(`WITH ${MOV} SELECT
        (SELECT coalesce(sum(importe),0) FROM mov WHERE $4::date IS NOT NULL AND fecha<$4::date)::text AS saldo_inicial,
        (SELECT coalesce(sum(importe),0) FROM mov WHERE fecha<=$5::date)::text AS saldo_final,
        (SELECT coalesce(sum(importe),0) FROM mov WHERE ($4::date IS NULL OR fecha>=$4::date) AND fecha<=$5::date)::text AS neto,
        (SELECT coalesce(sum(importe),0) FROM mov WHERE tipo='cargo' AND ($4::date IS NULL OR fecha>=$4::date) AND fecha<=$5::date)::text AS cargos,
        (SELECT coalesce(sum(importe),0) FROM mov WHERE tipo='nota_cargo' AND ($4::date IS NULL OR fecha>=$4::date) AND fecha<=$5::date)::text AS notas_cargo,
        (SELECT coalesce(sum(importe),0) FROM mov WHERE tipo='nota_credito' AND ($4::date IS NULL OR fecha>=$4::date) AND fecha<=$5::date)::text AS notas_credito,
        (SELECT coalesce(sum(importe),0) FROM mov WHERE tipo='pago' AND ($4::date IS NULL OR fecha>=$4::date) AND fecha<=$5::date)::text AS pagos,
        (SELECT coalesce(sum(importe),0) FROM mov WHERE tipo='reverso_pago' AND ($4::date IS NULL OR fecha>=$4::date) AND fecha<=$5::date)::text AS reversos`, args)).rows[0];
    const cuadra = (await c.query('SELECT $1::numeric+$2::numeric=$3::numeric AS ok', [saldos.saldo_inicial, saldos.neto, saldos.saldo_final])).rows[0].ok;
    const movimientos = (await c.query(`WITH ${MOV}
      SELECT m.fecha::text AS fecha,m.tipo,m.folio,m.concepto,m.importe::text AS importe,m.ref_id,
        ((SELECT coalesce(sum(importe),0) FROM mov WHERE $4::date IS NOT NULL AND fecha<$4::date)
          +sum(m.importe) OVER (ORDER BY m.fecha,m.orden_at,m.folio,m.tipo ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW))::text AS saldo
      FROM mov m WHERE ($4::date IS NULL OR m.fecha>=$4::date) AND m.fecha<=$5::date ORDER BY m.fecha,m.orden_at,m.folio,m.tipo LIMIT 2001`, args)).rows;
    const aplicacionesPeriodo = (await c.query(`SELECT p.folio AS pago_folio,ch.folio AS cargo_folio,a.amount::text AS importe,(a.created_at AT TIME ZONE $3)::date::text AS fecha
      FROM payment_applications a JOIN payments p ON (p.laboratory_id,p.id)=(a.laboratory_id,a.payment_id) JOIN charges ch ON (ch.laboratory_id,ch.id)=(a.laboratory_id,a.charge_id)
      WHERE a.laboratory_id=$1 AND p.customer_id=$2 AND ($4::date IS NULL OR (a.created_at AT TIME ZONE $3)::date>=$4::date) AND (a.created_at AT TIME ZONE $3)::date<=$5::date
      ORDER BY a.created_at,p.folio,ch.folio LIMIT 2000`, args)).rows;
    // AUD-68: «a hoy», el vencido no cuenta lo por decidir, que va aparte.
    const aHoy = (await c.query(`WITH ${SD_CTE}, ${PAGOS_CTE}
      SELECT (SELECT coalesce(sum(balance),0) FROM saldos WHERE customer_id=$2 AND balance>0)::text AS saldo_por_cobrar,
        (SELECT coalesce(sum(balance),0) FROM sd WHERE customer_id=$2 AND balance>0 AND due_date<$3::date AND NOT por_decidir)::text AS vencido,
        (SELECT coalesce(sum(balance),0) FROM sd WHERE customer_id=$2 AND por_decidir)::numeric(14,2)::text AS por_decidir,
        (SELECT coalesce(sum(unapplied),0) FROM pagos WHERE customer_id=$2)::text AS anticipos`, [config.labId, customerId, today])).rows[0];
    return {hoy: today, cliente, periodo: {desde, hasta}, ...saldos, cuadra, movimientos: movimientos.slice(0, 2000), truncated: movimientos.length > 2000,
      aplicaciones: aplicacionesPeriodo, a_hoy: aHoy};
  });

  // Pagos con lo aplicado, el remanente y el estado derivado (cursor por fecha de registro, más reciente primero).
  // AUD-02: `efectivo_conciliado` es el folio del efectivo de Caja que el pago concilia (null si ninguno): mientras lo esté, el
  // pago no se reversa y la pantalla lo dice antes de intentarlo.
  read('/api/v1/finanzas/pagos', LEER, async (c, req) => {
    const q = parse(z.strictObject({estado: z.enum(['aplicado', 'parcial', 'sin_aplicar', 'reversado']).optional(), customer_id: uuid.optional(),
      q: busqueda, cursor: cursorParam, limit: limitParam(200, 100)}), req.query ?? {});
    const codec = cursorFor({route: 'finanzas.pagos', estado: q.estado, customer: q.customer_id, q: q.q});
    const after = codec.decode(q.cursor, [AT, ID]);
    const rows = (await c.query(`WITH ${PAGOS_CTE}
      SELECT p.id,p.folio,p.received_on::text AS received_on,p.customer_id,cu.display_name AS customer_name,cp.code AS customer_code,p.method,p.reference,
        p.amount::text AS amount,p.applied::text AS applied,p.unapplied::text AS unapplied,${ESTADO_PAGO_SQL('p')} AS status,
        u.display_name AS recorded_by,${isoText('p.created_at')} AS created_at,${isoText('p.reversed_at')} AS reversed_at,ru.display_name AS reversed_by,p.reversal_reason,
        (SELECT count(*) FROM attachments at WHERE at.laboratory_id=p.laboratory_id AND at.entity='pago' AND at.entity_id=p.id AND at.withdrawn_at IS NULL)::int AS comprobantes,
        (SELECT string_agg(x.folio,', ' ORDER BY x.folio) FROM (SELECT ch.folio FROM payment_applications a JOIN charges ch ON (ch.laboratory_id,ch.id)=(a.laboratory_id,a.charge_id)
          WHERE a.laboratory_id=p.laboratory_id AND a.payment_id=p.id GROUP BY ch.folio HAVING sum(a.amount)>0) x) AS cargos,
        (SELECT x.folio FROM logistics_cash_custody x WHERE x.laboratory_id=p.laboratory_id AND x.payment_id=p.id AND x.status='conciliado') AS efectivo_conciliado,
        ${atText('p.created_at')} AS k_at
      FROM pagos p JOIN customers cu ON (cu.laboratory_id,cu.id)=($1,p.customer_id) LEFT JOIN customer_profiles cp ON (cp.laboratory_id,cp.customer_id)=($1,p.customer_id)
      JOIN users u ON (u.laboratory_id,u.id)=($1,p.recorded_by) LEFT JOIN users ru ON (ru.laboratory_id,ru.id)=($1,p.reversed_by)
      WHERE ($2::text IS NULL OR ${ESTADO_PAGO_SQL('p')}=$2) AND ($3::uuid IS NULL OR p.customer_id=$3)
        AND ($4::text IS NULL OR concat_ws(' ',p.folio,cu.display_name,cp.code,p.reference,p.method) ILIKE $4)
        AND ($5::timestamptz IS NULL OR (p.created_at,p.id)<($5::timestamptz,$6::uuid))
      ORDER BY p.created_at DESC,p.id DESC LIMIT $7`,
    [config.labId, q.estado ?? null, q.customer_id ?? null, patronBusqueda(q.q), after?.[0] ?? null, after?.[1] ?? null, q.limit + 1])).rows;
    const totales = (await c.query(`WITH ${PAGOS_CTE} SELECT count(*)::int AS total,count(*) FILTER (WHERE unapplied>0)::int AS con_remanente,
      coalesce(sum(unapplied),0)::text AS remanente FROM pagos`, [config.labId])).rows[0];
    return {...page(rows, q.limit, codec, r => [r.k_at, r.id], ['k_at']), totales};
  });

  read('/api/v1/finanzas/pagos/:id', LEER, async (c, req) => {
    const {id} = parse(idParam, req.params);
    const pago = (await c.query(`WITH ${PAGOS_CTE}
      SELECT p.id,p.folio,p.received_on::text AS received_on,p.customer_id,cu.display_name AS customer_name,p.method,p.reference,p.amount::text AS amount,
        p.applied::text AS applied,p.unapplied::text AS unapplied,${ESTADO_PAGO_SQL('p')} AS status,p.context_id,oc.kind AS context_kind,
        u.display_name AS recorded_by,${isoText('p.created_at')} AS created_at,${isoText('p.reversed_at')} AS reversed_at,ru.display_name AS reversed_by,p.reversal_reason,
        coalesce((SELECT cas.revision FROM customer_account_state cas WHERE cas.laboratory_id=p.laboratory_id AND cas.customer_id=p.customer_id),0)::text AS account_revision,
        (SELECT x.folio FROM logistics_cash_custody x WHERE x.laboratory_id=p.laboratory_id AND x.payment_id=p.id AND x.status='conciliado') AS efectivo_conciliado
      FROM pagos p JOIN customers cu ON (cu.laboratory_id,cu.id)=($1,p.customer_id) JOIN order_contexts oc ON (oc.laboratory_id,oc.id)=($1,p.context_id)
      JOIN users u ON (u.laboratory_id,u.id)=($1,p.recorded_by) LEFT JOIN users ru ON (ru.laboratory_id,ru.id)=($1,p.reversed_by) WHERE p.id=$2`, [config.labId, id])).rows[0];
    if (!pago) throw new ApiError(404, 'NO_ENCONTRADO');
    const aplicacionesPago = (await c.query(`SELECT a.id,a.charge_id,ch.folio AS charge_folio,ch.concept,a.amount::text AS amount,${isoText('a.created_at')} AS created_at,
      u.display_name AS applied_by FROM payment_applications a JOIN charges ch ON (ch.laboratory_id,ch.id)=(a.laboratory_id,a.charge_id)
      JOIN users u ON (u.laboratory_id,u.id)=(a.laboratory_id,a.applied_by) WHERE a.laboratory_id=$1 AND a.payment_id=$2 ORDER BY a.created_at,ch.folio`, [config.labId, id])).rows;
    return {...pago, aplicaciones: aplicacionesPago};
  });

  // Notas de crédito (sobre un cargo) y notas de cargo (cargo sin orden). Documentos internos, sin efecto fiscal.
  read('/api/v1/finanzas/notas', LEER, async (c, req) => {
    const q = parse(z.strictObject({tipo: z.enum(['credito', 'cargo', 'todas']).optional().default('todas'), customer_id: uuid.optional(), q: busqueda}), req.query ?? {});
    const today = await labToday(c, config);
    const rows = (await c.query(`WITH ${SALDOS_CTE}, notas AS (
        SELECT x.id,'credito' AS tipo,x.folio,(x.created_at AT TIME ZONE $4)::date AS fecha,ch.customer_id,ch.folio AS cargo_folio,x.amount,x.reason AS concepto,
          NULL::date AS due_date,NULL::numeric AS balance,x.created_by,x.created_at FROM charge_credits x JOIN charges ch ON (ch.laboratory_id,ch.id)=(x.laboratory_id,x.charge_id)
          WHERE x.laboratory_id=$1
        UNION ALL SELECT s.id,'cargo',s.folio,s.issued_on,s.customer_id,NULL,s.amount,s.concept,s.due_date,s.balance,s.created_by,s.created_at FROM saldos s WHERE s.kind='nota_cargo')
      SELECT n.id,n.tipo,n.folio,n.fecha::text AS fecha,n.customer_id,cu.display_name AS customer_name,n.cargo_folio,n.amount::text AS amount,n.concepto,
        n.due_date::text AS due_date,n.balance::text AS balance,CASE WHEN n.tipo='cargo' THEN CASE WHEN n.balance<=0 THEN 'pagado' WHEN n.due_date<$5::date THEN 'vencido' ELSE 'corriente' END END AS estado,
        u.display_name AS created_by,${isoText('n.created_at')} AS created_at
      FROM notas n JOIN customers cu ON (cu.laboratory_id,cu.id)=($1,n.customer_id) JOIN users u ON (u.laboratory_id,u.id)=($1,n.created_by)
      WHERE ($2='todas' OR n.tipo=$2) AND ($3::uuid IS NULL OR n.customer_id=$3)
        AND ($6::text IS NULL OR concat_ws(' ',n.folio,n.cargo_folio,n.concepto,cu.display_name) ILIKE $6)
      ORDER BY n.created_at DESC,n.folio DESC LIMIT 501`, [config.labId, q.tipo, q.customer_id ?? null, config.laboratoryTimezone, today, patronBusqueda(q.q)])).rows;
    return {hoy: today, items: rows.slice(0, 500), truncated: rows.length > 500};
  });

  // Cobranza: clientes con saldo por cobrar o con caso abierto, su caso (prioridad, responsable), la última gestión,
  // el compromiso de pago (vigente, cumplido o incumplido, derivado de los pagos) y la próxima acción. AUD-68: el vencido, los
  // días de mora y los cargos vencidos no cuentan lo por decidir, que va aparte (`por_decidir`).
  read('/api/v1/finanzas/cobranza', LEER, async (c) => {
    const today = await labToday(c, config);
    const rows = (await c.query(`WITH ${SD_CTE},
      cxc AS (SELECT customer_id,sum(balance) AS saldo,sum(balance) FILTER (WHERE due_date<$2::date AND NOT por_decidir) AS vencido,
        max($2::date-due_date) FILTER (WHERE due_date<$2::date AND NOT por_decidir) AS max_dias,
        count(*) FILTER (WHERE due_date<$2::date AND NOT por_decidir) AS cargos_vencidos,count(*) AS cargos_abiertos,
        sum(balance) FILTER (WHERE por_decidir) AS por_decidir FROM sd WHERE balance>0 GROUP BY customer_id),
      ult AS (SELECT DISTINCT ON (a.case_id) a.* FROM collection_activities a WHERE a.laboratory_id=$1 ORDER BY a.case_id,a.created_at DESC,a.id DESC)
      SELECT cu.id AS customer_id,cu.display_name AS name,cu.kind,cp.code,cp.status AS customer_status,
        coalesce(cxc.saldo,0)::text AS saldo,coalesce(cxc.vencido,0)::text AS vencido,coalesce(cxc.max_dias,0)::int AS max_dias_vencido,
        coalesce(cxc.por_decidir,0)::numeric(14,2)::text AS por_decidir,
        coalesce(cxc.cargos_vencidos,0)::int AS cargos_vencidos,coalesce(cxc.cargos_abiertos,0)::int AS cargos_abiertos,
        cc.id AS case_id,cc.folio AS case_folio,cc.priority,cc.responsible_id,ru.display_name AS responsible_name,cc.revision::text AS case_revision,
        ult.kind AS ultima_gestion_tipo,tc.label AS ultima_gestion_tipo_label,ult.outcome AS ultimo_resultado,ult.note AS ultima_nota,ult.contact_on::text AS ultimo_contacto,
        ult.promise_date::text AS promesa_fecha,ult.promise_amount::text AS promesa_importe,ult.next_action AS proxima_accion,ult.next_action_date::text AS proxima_accion_fecha,
        pr.pagado::text AS promesa_pagado,pr.estado AS promesa_estado,
        (SELECT count(*) FROM collection_activities a WHERE a.laboratory_id=$1 AND a.case_id=cc.id)::int AS gestiones,
        CASE WHEN coalesce(cxc.saldo,0)<=0 THEN 'pagado' WHEN ult.outcome='incobrable' THEN 'incobrable' WHEN pr.estado='vigente' THEN 'promesa' ELSE 'pendiente' END AS estado
      FROM customers cu LEFT JOIN customer_profiles cp ON (cp.laboratory_id,cp.customer_id)=(cu.laboratory_id,cu.id)
      LEFT JOIN cxc ON cxc.customer_id=cu.id LEFT JOIN collection_cases cc ON (cc.laboratory_id,cc.customer_id)=(cu.laboratory_id,cu.id)
      LEFT JOIN users ru ON (ru.laboratory_id,ru.id)=(cc.laboratory_id,cc.responsible_id) LEFT JOIN ult ON ult.case_id=cc.id
      LEFT JOIN tech_catalog_items tc ON (tc.laboratory_id,tc.catalog_key,tc.code)=($1,'tipos_gestion_cobranza',ult.kind)
      LEFT JOIN LATERAL (SELECT x.pagado,CASE WHEN ult.outcome IS DISTINCT FROM 'promesa' THEN NULL WHEN x.pagado>=ult.promise_amount THEN 'cumplida'
          WHEN ult.promise_date<$2::date THEN 'incumplida' ELSE 'vigente' END AS estado
        FROM (SELECT coalesce(sum(p.amount),0) AS pagado FROM payments p WHERE p.laboratory_id=$1 AND p.customer_id=cu.id AND p.reversed_at IS NULL
          AND ult.outcome='promesa' AND p.received_on>=ult.contact_on AND p.received_on<=ult.promise_date) x) pr ON true
      WHERE cu.laboratory_id=$1 AND (coalesce(cxc.saldo,0)>0 OR cc.id IS NOT NULL)`, [config.labId, today])).rows;
    rows.sort((a, b) => (NIVEL_PRIORIDAD[a.priority] ?? 3) - (NIVEL_PRIORIDAD[b.priority] ?? 3) || b.max_dias_vencido - a.max_dias_vencido || a.name.localeCompare(b.name));
    return {hoy: today, items: rows};
  });

  read('/api/v1/finanzas/cobranza/casos/:id/gestiones', LEER, async (c, req) => {
    const {id} = parse(idParam, req.params);
    if (!(await c.query('SELECT 1 FROM collection_cases WHERE laboratory_id=$1 AND id=$2', [config.labId, id])).rowCount) throw new ApiError(404, 'NO_ENCONTRADO');
    const items = (await c.query(`SELECT a.id,a.kind,tc.label AS kind_label,a.outcome,a.note,a.contact_on::text AS contact_on,a.promise_date::text AS promise_date,
      a.promise_amount::text AS promise_amount,a.next_action,a.next_action_date::text AS next_action_date,u.display_name AS created_by,${isoText('a.created_at')} AS created_at
      FROM collection_activities a JOIN users u ON (u.laboratory_id,u.id)=(a.laboratory_id,a.created_by)
      LEFT JOIN tech_catalog_items tc ON (tc.laboratory_id,tc.catalog_key,tc.code)=(a.laboratory_id,a.kind_catalog,a.kind)
      WHERE a.laboratory_id=$1 AND a.case_id=$2 ORDER BY a.created_at DESC,a.id DESC LIMIT 201`, [config.labId, id])).rows;
    return {items: items.slice(0, 200), truncated: items.length > 200};
  });

  // Personas que pueden ser responsables de un caso: usuarios activos que pueden gestionar cobranza (finanzas.cobranza,
  // alcance laboratorio, directo o por rol); así el responsable puede registrar las gestiones de su caso.
  const RESPONSABLES_SQL = `SELECT u.id,u.display_name FROM users u WHERE u.laboratory_id=$1 AND u.active AND (
      EXISTS(SELECT 1 FROM user_grants g WHERE g.laboratory_id=u.laboratory_id AND g.user_id=u.id AND g.permission='finanzas.cobranza' AND g.scope='laboratorio')
      OR EXISTS(SELECT 1 FROM user_roles ur JOIN role_permissions rp ON (rp.laboratory_id,rp.role_id)=(ur.laboratory_id,ur.role_id)
        WHERE ur.laboratory_id=u.laboratory_id AND ur.user_id=u.id AND rp.permission='finanzas.cobranza' AND rp.scope='laboratorio'))`;
  read('/api/v1/finanzas/cobranza/responsables', LEER, async (c) => {
    const items = (await c.query(`${RESPONSABLES_SQL} ORDER BY u.display_name`, [config.labId])).rows;
    return {items};
  });

  // ── Comandos ────────────────────────────────────────────────────────────────────────────────────────────────────
  const reciboPago = receiptFrom({operation_id: z.string(), payment_id: z.string(), folio: z.string(), customer_id: z.string(), amount: z.string(),
    applied: z.string(), unapplied: z.string(), status: z.string(), account_revision: z.string()});

  // Registrar un pago manual (efectivo o transferencia) con aplicaciones opcionales. Lo no aplicado queda como
  // anticipo del cliente y se aplica (FIFO por fecha) al nacer el siguiente cargo de orden (dominio/ordenes.js).
  // Aviso de saldo vencido (regla «Saldo vencido», finanzas.vencido), evaluado bajo demanda como las alertas de Logística:
  // un aviso por cliente y día del laboratorio, para la audiencia de la regla, y nada si la regla o el canal están apagados.
  // Vencido: cargo con saldo cuyo vencimiento (fecha del cargo + días de crédito, fijado al crearlo) es anterior a hoy. El
  // aviso no lleva importes: su audiencia es configurable y los importes solo se ven con economía (Cuentas por cobrar).
  // AUD-68: lo por decidir no es vencido; no avisa por él.
  // AUD-100: la misma evaluación la corre el planificador (planificador.js); AUD-121: a nombre de la cuenta del sistema, y su
  // auditoría lleva además `origen: planificador` y quién lo encendió (`bitacora`).
  // Verificador de la etapa 6: el botón y el planificador a la vez no repiten el aviso del día: la evaluación toma el mismo bloqueo
  // consultivo que usa Equipos (equipos.alertas) antes de buscar los avisos ya emitidos; la segunda espera y los ve.
  const evaluarSaldosVencidos = async ({client: c, actor, key, bitacora = null}) => {
    await c.query("SELECT pg_advisory_xact_lock(hashtext('finanzas.vencidos'))");
    const today = await labToday(c, config);
    const clientes = (await c.query(`WITH ${SD_CTE}
      SELECT s.customer_id,cu.display_name AS name,count(*)::int AS vencidos,min(s.due_date)::text AS mas_antiguo
      FROM sd s JOIN customers cu ON (cu.laboratory_id,cu.id)=($1,s.customer_id)
      WHERE s.balance>0 AND s.due_date<$2::date AND NOT s.por_decidir GROUP BY s.customer_id,cu.display_name ORDER BY min(s.due_date),cu.display_name`,
    [config.labId, today])).rows;
    let n = 0;
    for (const x of clientes) {
      const ya = (await c.query(`SELECT 1 FROM notifications WHERE laboratory_id=$1 AND kind='finanzas.vencido' AND entity_id=$2
        AND (created_at AT TIME ZONE $3)::date=$4::date LIMIT 1`, [config.labId, x.customer_id, config.laboratoryTimezone, today])).rowCount;
      if (ya) continue;
      const id = await notify(c, config, {kind: 'finanzas.vencido', severity: 'advertencia', module: 'finanzas', title: `Saldo vencido: ${x.name}`.slice(0, 200),
        body: `${x.vencidos} cargo(s) vencido(s); el más antiguo venció el ${fechaDiaTexto(x.mas_antiguo)}.`, entity: 'cliente', entityId: x.customer_id, audience: 'finanzas.leer'});
      if (id) n += 1;
    }
    await audit(c, config, {actor, operation: key, module: 'finanzas', entity: 'aviso', action: 'vencidos_evaluados',
      data: {evaluados: String(clientes.length), notificados: String(n), ...(bitacora ?? {})}});
    return {evaluados: String(clientes.length), notificados: String(n)};
  };
  registrarTareaPlanificador(app, {id: 'finanzas.vencidos', etiqueta: 'Saldos vencidos (Finanzas)', comando: 'evaluarSaldosVencidos', ejecutar: evaluarSaldosVencidos});
  command('/api/v1/finanzas/avisos-vencidos/evaluacion', {
    name: 'evaluarSaldosVencidos', permissions: ['finanzas.cobranza'],
    schema: z.strictObject({}),
    receipt: receiptFrom({operation_id: z.string(), evaluados: z.string(), notificados: z.string()}),
    execute: async ({client, auth, key}) => ({status: 200, result: {operation_id: key, ...(await evaluarSaldosVencidos({client, actor: auth.user_id, key}))}}),
  });

  command('/api/v1/finanzas/pagos', {
    name: 'registrarPago', permissions: LEER,
    schema: z.strictObject({context_id: uuid, customer_id: uuid, amount: importe, method: z.enum(['efectivo', 'transferencia']),
      reference: optionalText(120), received_on: isoDate, expected_account_revision: revision, applications: aplicaciones.optional().default([])})
      .refine(v => v.method !== 'transferencia' || v.reference, 'la transferencia exige referencia'),
    receipt: reciboPago,
    // Facultad de pago manual: contexto propio, interno, con la concesión vigente (se vuelve a leer bajo bloqueo).
    authorize: async ({client: c, auth, body, lock}) => {
      const {context} = await customerContext(c, auth, body.context_id, {lock});
      if (!INTERNOS.has(context.kind) || !context.permissions.includes(PAGO_MANUAL)) throw new ApiError(403, 'FACULTAD_PAGO_REQUERIDA');
      if (context.customer_id && context.customer_id !== body.customer_id) throw new ApiError(403, 'CLIENTE_FUERA_DE_CONTEXTO');
    },
    execute: async ({client: c, auth, key, body}) => {
      const today = await labToday(c, config);
      if (body.received_on > today) fail(422, 'FECHA_FUTURA', 'la fecha de recepción no puede ser posterior a hoy (fecha del laboratorio)');
      await clienteExiste(c, config, body.customer_id);
      await revisionEsperada(c, config, body.customer_id, body.expected_account_revision);
      await validarAplicaciones(c, config, {customerId: body.customer_id, aplicaciones: body.applications, disponible: body.amount});
      const paymentId = randomUUID();
      await c.query(`INSERT INTO payments(laboratory_id,id,customer_id,amount,method,reference,received_on,context_id,recorded_by,operation_id)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`, [config.labId, paymentId, body.customer_id, body.amount, body.method, body.reference, body.received_on,
        body.context_id, auth.user_id, key]);
      await insertarAplicaciones(c, config, {paymentId, aplicaciones: body.applications, actor: auth.user_id, operation: key});
      await comprobarSaldos(c);
      const accountRevision = await avanzarCuenta(c, config, body.customer_id);
      const p = await estadoPago(c, config, paymentId);
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'finanzas', entity: 'pago', entityId: paymentId, action: 'pago_registrado',
        data: {folio: p.folio, customer_id: body.customer_id, amount: p.amount, method: body.method, applied: p.applied, context_id: body.context_id}});
      return {status: 201, result: {operation_id: key, payment_id: paymentId, folio: p.folio, customer_id: body.customer_id, amount: p.amount,
        applied: p.applied, unapplied: p.unapplied, status: p.status, account_revision: accountRevision}};
    },
  });

  // Aplicar el remanente de un pago existente a cargos abiertos del mismo cliente.
  command('/api/v1/finanzas/pagos/:id/aplicacion', {
    name: 'aplicarPago', params: idParam, permissions: ['finanzas.cobranza'],
    schema: z.strictObject({expected_account_revision: revision, applications: aplicaciones.refine(v => v.length > 0, 'indica al menos una aplicación')}),
    receipt: reciboPago,
    execute: async ({client: c, auth, key, params, body}) => {
      const base = (await c.query('SELECT customer_id FROM payments WHERE laboratory_id=$1 AND id=$2', [config.labId, params.id])).rows[0];
      if (!base) fail(404, 'NO_ENCONTRADO');
      await revisionEsperada(c, config, base.customer_id, body.expected_account_revision);
      const pago = (await c.query('SELECT folio,reversed_at FROM payments WHERE laboratory_id=$1 AND id=$2', [config.labId, params.id])).rows[0];
      if (pago.reversed_at) fail(409, 'PAGO_REVERSADO', `el pago ${pago.folio} está reversado`);
      await exigirPagoLibre(c, config, params.id);
      const antes = await estadoPago(c, config, params.id);
      await validarAplicaciones(c, config, {customerId: base.customer_id, aplicaciones: body.applications, disponible: antes.unapplied});
      await insertarAplicaciones(c, config, {paymentId: params.id, aplicaciones: body.applications, actor: auth.user_id, operation: key});
      await comprobarSaldos(c);
      const accountRevision = await avanzarCuenta(c, config, base.customer_id);
      const p = await estadoPago(c, config, params.id);
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'finanzas', entity: 'pago', entityId: params.id, action: 'pago_aplicado',
        data: {folio: p.folio, applied: p.applied, unapplied: p.unapplied, cargos: String(body.applications.length)}});
      return {status: 200, result: {operation_id: key, payment_id: params.id, folio: p.folio, customer_id: base.customer_id, amount: p.amount,
        applied: p.applied, unapplied: p.unapplied, status: p.status, account_revision: accountRevision}};
    },
  });

  // Reversar un pago: contramovimiento (aplicaciones negativas que restituyen el saldo de cada cargo) y marca única de
  // reverso con motivo. Nunca se borra ni se edita el pago (024).
  command('/api/v1/finanzas/pagos/:id/reverso', {
    name: 'reversarPago', params: idParam, permissions: ['finanzas.reversar'],
    schema: z.strictObject({expected_account_revision: revision, reason: shortText(500)}),
    receipt: receiptFrom({operation_id: z.string(), payment_id: z.string(), folio: z.string(), reversed: z.boolean(), cargos_restituidos: z.string(),
      account_revision: z.string(), anticipo: z.literal('rechazado').optional()}),
    execute: async ({client: c, auth, key, params, body}) => {
      const base = (await c.query('SELECT customer_id FROM payments WHERE laboratory_id=$1 AND id=$2', [config.labId, params.id])).rows[0];
      if (!base) fail(404, 'NO_ENCONTRADO');
      // Si el pago es anticipo de una orden, la orden se bloquea antes que la cuenta, como en la revisión de Caja.
      const anticipo = await anticipoDePagoBloqueado(c, config, params.id);
      // Orden de bloqueo común a todos los comandos de dinero: primero la cuenta del cliente, después el pago.
      await revisionEsperada(c, config, base.customer_id, body.expected_account_revision);
      const pago = (await c.query('SELECT folio,amount::text AS amount,reversed_at FROM payments WHERE laboratory_id=$1 AND id=$2 FOR NO KEY UPDATE',
        [config.labId, params.id])).rows[0];
      if (pago.reversed_at) fail(409, 'YA_REVERSADO', `el pago ${pago.folio} ya fue reversado`);
      // AUD-02 (David, 2026-10-06): mientras el efectivo de Caja esté conciliado con este pago, el reverso se rechaza; Finanzas
      // primero usa «Reabrir conciliación» (con motivo) en Logística › Caja. Conciliar y reabrir bloquean la misma cuenta antes,
      // así que esta lectura ve el estado vigente. La base lo repite (073: guard_payment_cash_reconciled).
      const efectivo = (await c.query("SELECT folio FROM logistics_cash_custody WHERE laboratory_id=$1 AND payment_id=$2 AND status='conciliado'",
        [config.labId, params.id])).rows[0];
      if (efectivo) {
        fail(409, 'EFECTIVO_CONCILIADO', `el pago ${pago.folio} concilia el efectivo ${efectivo.folio} de Caja: primero reabre la conciliación (Logística › Caja), con motivo, y después reverse el pago`);
      }
      const netos = (await c.query(`SELECT a.charge_id,sum(a.amount)::text AS neto FROM payment_applications a WHERE a.laboratory_id=$1 AND a.payment_id=$2
        GROUP BY a.charge_id HAVING sum(a.amount)>0 ORDER BY a.charge_id`, [config.labId, params.id])).rows;
      for (const n of netos) {
        await c.query('INSERT INTO payment_applications(laboratory_id,id,payment_id,charge_id,amount,applied_by,operation_id) VALUES($1,$2,$3,$4,-($5::numeric),$6,$7)',
          [config.labId, randomUUID(), params.id, n.charge_id, n.neto, auth.user_id, key]);
      }
      await c.query(`UPDATE payments SET reversed_at=clock_timestamp(),reversed_by=$3,reversal_reason=$4,reversal_operation_id=$5 WHERE laboratory_id=$1 AND id=$2`,
        [config.labId, params.id, auth.user_id, body.reason, key]);
      const anticipoEstado = await rechazarAnticipoPorReverso(c, config, {auth, key, base: anticipo, reason: body.reason});
      await comprobarSaldos(c);
      const accountRevision = await avanzarCuenta(c, config, base.customer_id);
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'finanzas', entity: 'pago', entityId: params.id, action: 'pago_reversado',
        data: {folio: pago.folio, amount: pago.amount, reason: body.reason, cargos_restituidos: String(netos.length)}});
      await notify(c, config, {kind: 'finanzas.pago_reversado', severity: 'advertencia', module: 'finanzas', title: `Pago ${pago.folio} reversado`,
        body: body.reason.slice(0, 200), entity: 'pago', entityId: params.id, audience: 'finanzas.leer'});
      return {status: 200, result: {operation_id: key, payment_id: params.id, folio: pago.folio, reversed: true, cargos_restituidos: String(netos.length),
        account_revision: accountRevision, ...(anticipoEstado ? {anticipo: anticipoEstado} : {})}};
    },
  });

  // Nota de crédito sobre un cargo: reduce su saldo; motivo obligatorio; no excede el saldo vigente.
  // AUD-15 (David, 2026-10-06): su folio lleva el prefijo propio «NCR-» (073), distinto del «NC-» de Calidad; los ya emitidos no
  // cambian. Los folios internos (CAR-, NCA-, NCR-, PAG-) salen de una secuencia de la base y pueden saltarse números cuando una
  // operación se rechaza o se reintenta: se aceptan porque no son fiscales.
  command('/api/v1/finanzas/notas-credito', {
    name: 'registrarNotaCredito', permissions: ['finanzas.facturar'],
    schema: z.strictObject({charge_id: uuid, amount: importe, reason: shortText(500), expected_account_revision: revision}),
    receipt: receiptFrom({operation_id: z.string(), credit_id: z.string(), folio: z.string(), charge_folio: z.string(), amount: z.string(),
      charge_balance: z.string(), account_revision: z.string()}),
    execute: async ({client: c, auth, key, body}) => {
      const cargo = (await c.query('SELECT id,folio,customer_id FROM charges WHERE laboratory_id=$1 AND id=$2', [config.labId, body.charge_id])).rows[0];
      if (!cargo) fail(404, 'NO_ENCONTRADO', 'cargo inexistente');
      await revisionEsperada(c, config, cargo.customer_id, body.expected_account_revision);
      const saldo = (await c.query(`WITH ${SALDOS_CTE} SELECT balance::text AS balance,$3::numeric>balance AS excede FROM saldos WHERE id=$2`,
        [config.labId, cargo.id, body.amount])).rows[0];
      if (saldo.excede) fail(422, 'NOTA_EXCEDE_SALDO', `${cargo.folio}: la nota (${body.amount}) excede el saldo del cargo (${saldo.balance})`);
      const creditId = randomUUID();
      const folio = (await c.query(`INSERT INTO charge_credits(laboratory_id,id,charge_id,amount,reason,created_by,operation_id) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING folio`,
        [config.labId, creditId, cargo.id, body.amount, body.reason, auth.user_id, key])).rows[0].folio;
      await comprobarSaldos(c);
      const accountRevision = await avanzarCuenta(c, config, cargo.customer_id);
      const despues = (await c.query(`WITH ${SALDOS_CTE} SELECT balance::text AS balance FROM saldos WHERE id=$2`, [config.labId, cargo.id])).rows[0];
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'finanzas', entity: 'nota_credito', entityId: creditId, action: 'nota_credito_registrada',
        data: {folio, charge: cargo.folio, amount: body.amount, reason: body.reason}});
      return {status: 201, result: {operation_id: key, credit_id: creditId, folio, charge_folio: cargo.folio, amount: body.amount,
        charge_balance: despues.balance, account_revision: accountRevision}};
    },
  });

  // AUD-69 (David, 2026-10-07): cobranza registra su decisión sobre el saldo de una orden cancelada «por decidir» (AUD-59: cancelada
  // antes de producción con saldo porque tenía un pago aplicado; D28 no puso la nota), con motivo obligatorio:
  //  · «se cobra»: el cargo deja de estar por decidir y su saldo vuelve a los tramos, a los vencidos y al DSO desde este instante; el
  //    cargo no cambia (importe y vencimiento) y sigue fuera de ventas, pero lo que se decide cobrar (el saldo) es venta desde hoy
  //    (AUD-71, en dominio/ingreso-neto.js: «cancelada · se cobra (decisión de cobranza)», aparte de las ventas normales);
  //  · «se acredita»: nota de crédito por todo el saldo con el mecanismo de las notas (charge_credits, folio NCR-… desde 073 por AUD-15, documento interno
  //    sin efecto fiscal y su entrada «nota_credito_registrada»), en la misma operación; con saldo cero ya no está por decidir.
  //    AUD-74 (David, 2026-10-08): pide cobranza Y facturar, porque emite la nota; sin facturar, 403 antes de reservar la clave (no
  //    se escribe nada). «Se cobra» sigue solo con cobranza.
  // Quién, cuándo y por qué quedan en la decisión (collection_decisions, 069) y en la bitácora. La devolución de dinero sigue fuera
  // (FIN-04): el pago aplicado queda como está. Como todo comando de dinero, bloquea primero la cuenta del cliente (revisión
  // esperada) y la avanza; la base repite las reglas (guard_collection_decision, que 070 reemplaza para AUD-81: un cargo cuya
  // «se cobra» se revirtió vuelve a estar por decidir y admite otra decisión).
  command('/api/v1/finanzas/cargos/:id/decision', {
    name: 'registrarDecisionCobranza', params: idParam, permissions: ['finanzas.cobranza'],
    schema: z.strictObject({decision: z.enum(['se_cobra', 'se_acredita']), reason: shortText(500), expected_account_revision: revision}),
    receipt: receiptFrom({operation_id: z.string(), decision_id: z.string(), charge_id: z.string(), charge_folio: z.string(), order_folio: z.string().nullable(),
      decision: z.string(), amount: z.string(), credit_id: z.string().nullable(), credit_folio: z.string().nullable(), charge_balance: z.string(),
      decided_at: z.string(), account_revision: z.string()}),
    authorize: async ({auth, body}) => {
      if (body.decision === 'se_acredita' && !puedeAcreditar(auth)) {
        throw new ApiError(403, 'NO_AUTORIZADO', 'NO_AUTORIZADO: «se acredita» emite una nota de crédito: pide también el permiso de facturar (finanzas.facturar)');
      }
    },
    execute: async ({client: c, auth, key, params, body}) => {
      const cargo = (await c.query(`SELECT ch.id,ch.folio,ch.customer_id,oa.folio AS order_folio FROM charges ch
        LEFT JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(ch.laboratory_id,ch.order_id) WHERE ch.laboratory_id=$1 AND ch.id=$2`, [config.labId, params.id])).rows[0];
      if (!cargo) fail(404, 'NO_ENCONTRADO', 'cargo inexistente');
      await revisionEsperada(c, config, cargo.customer_id, body.expected_account_revision);
      const s = (await c.query(`WITH ${SD_CTE} SELECT balance::numeric(14,2)::text AS balance,por_decidir FROM sd WHERE id=$2`, [config.labId, cargo.id])).rows[0];
      if (!s.por_decidir) {
        fail(409, 'NO_POR_DECIDIR', `${cargo.folio}: no está por decidir (solo el cargo con saldo de una orden cancelada antes de producción sin decisión «se cobra» vigente)`);
      }
      let credito = null;
      if (body.decision === 'se_acredita') {
        // La nota de crédito por todo el saldo, como registrarNotaCredito; su motivo nombra la decisión (máximo 500 caracteres).
        const id = randomUUID();
        const motivo = [...`Cobranza decide acreditar el saldo: ${body.reason}`].slice(0, 500).join('');
        const folio = (await c.query(`INSERT INTO charge_credits(laboratory_id,id,charge_id,amount,reason,created_by,operation_id) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING folio`,
          [config.labId, id, cargo.id, s.balance, motivo, auth.user_id, key])).rows[0].folio;
        await comprobarSaldos(c);
        credito = {id, folio, motivo};
      }
      const decisionId = randomUUID();
      const d = (await guarded({collection_decisions_se_cobra_ronda: [409, 'NO_POR_DECIDIR', `${cargo.folio}: cobranza ya decidió cobrarlo`]},
        async () => c.query(`INSERT INTO collection_decisions(laboratory_id,id,charge_id,decision,amount,reason,credit_id,decided_by,operation_id)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING ${isoText('decided_at')} AS decided_at`,
        [config.labId, decisionId, cargo.id, body.decision, s.balance, body.reason, credito?.id ?? null, auth.user_id, key]))).rows[0];
      const accountRevision = await avanzarCuenta(c, config, cargo.customer_id);
      const despues = (await c.query(`WITH ${SALDOS_CTE} SELECT balance::numeric(14,2)::text AS balance FROM saldos WHERE id=$2`, [config.labId, cargo.id])).rows[0];
      if (credito) {
        await audit(c, config, {actor: auth.user_id, operation: key, module: 'finanzas', entity: 'nota_credito', entityId: credito.id, action: 'nota_credito_registrada',
          data: {folio: credito.folio, charge: cargo.folio, amount: s.balance, reason: credito.motivo}});
      }
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'finanzas', entity: 'cargo', entityId: cargo.id,
        action: body.decision === 'se_cobra' ? 'por_decidir_se_cobra' : 'por_decidir_se_acredita',
        data: {decision_id: decisionId, charge: cargo.folio, order: cargo.order_folio, decision: body.decision, amount: s.balance, reason: body.reason,
          credit_folio: credito?.folio ?? null, decided_at: d.decided_at}});
      return {status: 201, result: {operation_id: key, decision_id: decisionId, charge_id: cargo.id, charge_folio: cargo.folio, order_folio: cargo.order_folio,
        decision: body.decision, amount: s.balance, credit_id: credito?.id ?? null, credit_folio: credito?.folio ?? null, charge_balance: despues.balance,
        decided_at: d.decided_at, account_revision: accountRevision}};
    },
  });

  // AUD-81 (David, 2026-10-08): «Revertir decisión» de una «se cobra» equivocada, con motivo obligatorio:
  //  · el saldo vuelve a «por decidir» desde este instante: sale otra vez de los tramos, de los vencidos y del DSO (decididoSeCobra
  //    deja de contar la decisión desde su reversión) y cobranza decide de nuevo («se cobra» o «se acredita»);
  //  · la venta que nació de la decisión (AUD-71) deja de contar desde la fecha de la reversión: la reversión la resta en su propia
  //    fecha, sin reexpresar el periodo de la decisión (dominio/ingreso-neto.js);
  //  · la decisión original no se borra ni se edita (069): la reversión es su propio registro (collection_decision_reversals, 070) y
  //    las dos quedan en la bitácora (la de la decisión, «por_decidir_se_cobra», y la de la reversión, «decision_cobranza_revertida»);
  //  · una «se acredita» no se revierte: ya emitió su nota de crédito (409 NO_REVERSIBLE). Una decisión se revierte una sola vez.
  // AUD-84 (David, 2026-10-08): solo si después de la decisión no hay pagos aplicados, reversos de pago ni notas de crédito sobre ese
  // cargo (el saldo sigue igual al decidido). Si los hay, 409 MOVIMIENTOS_POSTERIORES sin escribir nada: así la reversión nunca borra
  // venta cobrada (AUD-83) y quien revierte corrige primero esos movimientos. Como todo comando de dinero, bloquea primero la cuenta
  // del cliente (revisión esperada), así que ningún pago, reverso o nota del cargo se cuela entre la comprobación y la reversión
  // (todos bloquean esa misma cuenta), y la avanza; la base repite las demás reglas (guard_collection_decision_reversal).
  command('/api/v1/finanzas/decisiones-cobranza/:id/reversion', {
    name: 'revertirDecisionCobranza', params: idParam, permissions: ['finanzas.cobranza'],
    schema: z.strictObject({reason: shortText(500), expected_account_revision: revision}),
    receipt: receiptFrom({operation_id: z.string(), reversal_id: z.string(), decision_id: z.string(), charge_id: z.string(), charge_folio: z.string(),
      order_folio: z.string().nullable(), amount: z.string(), decided_at: z.string(), reversed_at: z.string(), charge_balance: z.string(), por_decidir: z.boolean(),
      account_revision: z.string()}),
    execute: async ({client: c, auth, key, params, body}) => {
      const dec = (await c.query(`SELECT cd.id,cd.decision,cd.amount::numeric(14,2)::text AS amount,${isoText('cd.decided_at')} AS decided_at,ch.id AS charge_id,
          ch.folio,ch.customer_id,oa.folio AS order_folio,x.folio AS credit_folio
        FROM collection_decisions cd JOIN charges ch ON (ch.laboratory_id,ch.id)=(cd.laboratory_id,cd.charge_id)
        LEFT JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(ch.laboratory_id,ch.order_id)
        LEFT JOIN charge_credits x ON (x.laboratory_id,x.id)=(cd.laboratory_id,cd.credit_id)
        WHERE cd.laboratory_id=$1 AND cd.id=$2`, [config.labId, params.id])).rows[0];
      if (!dec) fail(404, 'NO_ENCONTRADO', 'decisión de cobranza inexistente');
      await revisionEsperada(c, config, dec.customer_id, body.expected_account_revision);
      if (dec.decision !== 'se_cobra') {
        fail(409, 'NO_REVERSIBLE', `${dec.folio}: una decisión «se acredita» no se revierte: ya emitió su nota de crédito ${dec.credit_folio}`);
      }
      // B1: el día y la hora del laboratorio (no los de UTC: de 18:00 a 24:00 en México ya sería el día siguiente).
      const ya = (await c.query(`SELECT to_char(reversed_at AT TIME ZONE $3,'YYYY-MM-DD') AS dia,to_char(reversed_at AT TIME ZONE $3,'HH24:MI') AS hora
        FROM collection_decision_reversals WHERE laboratory_id=$1 AND decision_id=$2`, [config.labId, dec.id, config.laboratoryTimezone])).rows[0];
      if (ya) fail(409, 'YA_REVERTIDA', `${dec.folio}: esa decisión «se cobra» ya se revirtió (${fechaDiaTexto(ya.dia)}, ${ya.hora})`);
      const posteriores = (await c.query(`SELECT ${MOVIMIENTOS_POSTERIORES_SQL('cd.charge_id', 'cd.decided_at')} AS hay FROM collection_decisions cd
        WHERE cd.laboratory_id=$1 AND cd.id=$2`, [config.labId, dec.id])).rows[0].hay;
      if (posteriores) fail(409, 'MOVIMIENTOS_POSTERIORES', `${dec.folio}: Ya tiene pagos o notas después de la decisión; corrígelos primero`);
      const reversalId = randomUUID();
      const r = (await guarded({collection_decision_reversals_laboratory_id_decision_id_key: [409, 'YA_REVERTIDA', `${dec.folio}: esa decisión «se cobra» ya se revirtió`]},
        async () => c.query(`INSERT INTO collection_decision_reversals(laboratory_id,id,decision_id,reason,reversed_by,operation_id) VALUES($1,$2,$3,$4,$5,$6)
          RETURNING ${isoText('reversed_at')} AS reversed_at`, [config.labId, reversalId, dec.id, body.reason, auth.user_id, key]))).rows[0];
      const accountRevision = await avanzarCuenta(c, config, dec.customer_id);
      const s = (await c.query(`WITH ${SD_CTE} SELECT balance::numeric(14,2)::text AS balance,por_decidir FROM sd WHERE id=$2`, [config.labId, dec.charge_id])).rows[0];
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'finanzas', entity: 'cargo', entityId: dec.charge_id, action: 'decision_cobranza_revertida',
        data: {reversal_id: reversalId, decision_id: dec.id, charge: dec.folio, order: dec.order_folio, decision: dec.decision, amount: dec.amount, reason: body.reason,
          decided_at: dec.decided_at, reversed_at: r.reversed_at, balance: s.balance}});
      return {status: 201, result: {operation_id: key, reversal_id: reversalId, decision_id: dec.id, charge_id: dec.charge_id, charge_folio: dec.folio,
        order_folio: dec.order_folio, amount: dec.amount, decided_at: dec.decided_at, reversed_at: r.reversed_at, charge_balance: s.balance, por_decidir: s.por_decidir,
        account_revision: accountRevision}};
    },
  });

  // Nota de cargo: cargo sin orden a un cliente. Vencimiento = hoy + días de crédito del cliente (o el valor de la
  // política finanzas.credito), la misma regla del cargo de orden. No aplica anticipos automáticamente: se aplican
  // desde Pagos (decisión documentada; el FIFO automático confirmado es el del cargo de orden).
  command('/api/v1/finanzas/notas-cargo', {
    name: 'registrarNotaCargo', permissions: ['finanzas.facturar'],
    schema: z.strictObject({customer_id: uuid, concept: shortText(300), amount: importe, expected_account_revision: revision}),
    receipt: receiptFrom({operation_id: z.string(), charge_id: z.string(), folio: z.string(), amount: z.string(), issued_on: z.string(), due_date: z.string(),
      account_revision: z.string()}),
    execute: async ({client: c, auth, key, body}) => {
      const cliente = await clienteExiste(c, config, body.customer_id);
      const credito = (await requireSettings(c, config, 'finanzas.credito')).payload;
      const dias = cliente.credit_days ?? credito.dias_credito_default;
      await revisionEsperada(c, config, body.customer_id, body.expected_account_revision);
      const today = await labToday(c, config);
      const chargeId = randomUUID();
      const cargo = (await c.query(`INSERT INTO charges(laboratory_id,id,customer_id,order_id,kind,concept,amount,issued_on,due_date,created_by,operation_id)
        VALUES($1,$2,$3,NULL,'nota_cargo',$4,$5,$6::date,$6::date+$7::int,$8,$9) RETURNING folio,issued_on::text AS issued_on,due_date::text AS due_date`,
      [config.labId, chargeId, body.customer_id, body.concept, body.amount, today, dias, auth.user_id, key])).rows[0];
      const accountRevision = await avanzarCuenta(c, config, body.customer_id);
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'finanzas', entity: 'nota_cargo', entityId: chargeId, action: 'nota_cargo_registrada',
        data: {folio: cargo.folio, customer_id: body.customer_id, amount: body.amount, due_date: cargo.due_date}});
      return {status: 201, result: {operation_id: key, charge_id: chargeId, folio: cargo.folio, amount: body.amount, issued_on: cargo.issued_on,
        due_date: cargo.due_date, account_revision: accountRevision}};
    },
  });

  // Caso de cobranza de un cliente: alta (expected_revision '0') o cambio de prioridad y responsable.
  command('/api/v1/finanzas/cobranza/casos', {
    name: 'guardarCasoCobranza', permissions: ['finanzas.cobranza'],
    schema: z.strictObject({customer_id: uuid, priority: z.enum(['alta', 'media', 'baja']), responsible_id: uuid, expected_revision: revision}),
    receipt: receiptFrom({operation_id: z.string(), case_id: z.string(), folio: z.string(), revision: z.string(), created: z.boolean()}),
    execute: async ({client: c, auth, key, body}) => {
      await clienteExiste(c, config, body.customer_id);
      if (!(await c.query(`${RESPONSABLES_SQL} AND u.id=$2`, [config.labId, body.responsible_id])).rowCount) {
        fail(422, 'RESPONSABLE_INVALIDO', 'el responsable debe ser un usuario activo con permiso de cobranza');
      }
      const actual = (await c.query('SELECT id,folio,revision::text AS revision FROM collection_cases WHERE laboratory_id=$1 AND customer_id=$2 FOR UPDATE',
        [config.labId, body.customer_id])).rows[0];
      let caso, created = false;
      if (!actual) {
        if (body.expected_revision !== '0') fail(409, 'REVISION_CAMBIO', 'el caso de cobranza no existe (revisión vigente 0)');
        caso = await guarded({collection_cases_laboratory_id_customer_id_key: [409, 'REVISION_CAMBIO', 'otro usuario abrió el caso de este cliente']},
          async () => (await c.query(`INSERT INTO collection_cases(laboratory_id,id,customer_id,priority,responsible_id,created_by,operation_id)
            VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id,folio,revision::text AS revision`,
          [config.labId, randomUUID(), body.customer_id, body.priority, body.responsible_id, auth.user_id, key])).rows[0]);
        created = true;
      } else {
        if (actual.revision !== body.expected_revision) fail(409, 'REVISION_CAMBIO', `el caso cambió (revisión vigente ${actual.revision})`);
        caso = (await c.query(`UPDATE collection_cases SET priority=$3,responsible_id=$4,revision=revision+1 WHERE laboratory_id=$1 AND id=$2
          RETURNING id,folio,revision::text AS revision`, [config.labId, actual.id, body.priority, body.responsible_id])).rows[0];
      }
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'finanzas', entity: 'caso_cobranza', entityId: caso.id,
        action: created ? 'caso_cobranza_abierto' : 'caso_cobranza_actualizado', data: {folio: caso.folio, priority: body.priority, responsible_id: body.responsible_id}});
      return {status: created ? 201 : 200, result: {operation_id: key, case_id: caso.id, folio: caso.folio, revision: caso.revision, created}};
    },
  });

  // Gestión de cobranza (solo alta): tipo del catálogo técnico, resultado, nota, compromiso de pago y próxima acción.
  // No envía nada: registra que la gestión ocurrió.
  command('/api/v1/finanzas/cobranza/casos/:id/gestiones', {
    name: 'registrarGestionCobranza', params: idParam, permissions: ['finanzas.cobranza'],
    schema: z.strictObject({expected_revision: revision, kind: z.string().regex(/^[a-z0-9][a-z0-9_.-]{0,39}$/), outcome: z.enum(['pendiente', 'promesa', 'incobrable']),
      note: shortText(2000), promise_date: isoDate.optional(), promise_amount: importe.optional(), next_action: shortText(300).optional(), next_action_date: isoDate.optional()})
      .refine(v => (v.outcome === 'promesa') === (v.promise_date !== undefined && v.promise_amount !== undefined), 'la promesa de pago exige fecha e importe (y solo con resultado «promesa»)')
      .refine(v => (v.next_action === undefined) === (v.next_action_date === undefined), 'la próxima acción exige descripción y fecha'),
    receipt: receiptFrom({operation_id: z.string(), case_id: z.string(), activity_id: z.string(), revision: z.string()}),
    execute: async ({client: c, auth, key, params, body}) => {
      const caso = (await c.query('SELECT id,folio,customer_id,revision::text AS revision FROM collection_cases WHERE laboratory_id=$1 AND id=$2 FOR UPDATE',
        [config.labId, params.id])).rows[0];
      if (!caso) fail(404, 'NO_ENCONTRADO');
      if (caso.revision !== body.expected_revision) fail(409, 'REVISION_CAMBIO', `el caso cambió (revisión vigente ${caso.revision})`);
      if (!(await c.query("SELECT 1 FROM tech_catalog_items WHERE laboratory_id=$1 AND catalog_key='tipos_gestion_cobranza' AND code=$2 AND active",
        [config.labId, body.kind])).rowCount) fail(422, 'TIPO_GESTION_INVALIDO', 'tipo de gestión inexistente o inactivo en el catálogo');
      const today = await labToday(c, config);
      if (body.promise_date && body.promise_date < today) fail(422, 'FECHA_INVALIDA', 'la fecha del compromiso de pago no puede ser anterior a hoy');
      if (body.next_action_date && body.next_action_date < today) fail(422, 'FECHA_INVALIDA', 'la fecha de la próxima acción no puede ser anterior a hoy');
      const activityId = randomUUID();
      await c.query(`INSERT INTO collection_activities(laboratory_id,id,case_id,kind,outcome,note,contact_on,promise_date,promise_amount,next_action,next_action_date,created_by,operation_id)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`, [config.labId, activityId, caso.id, body.kind, body.outcome, body.note, today,
        body.promise_date ?? null, body.promise_amount ?? null, body.next_action ?? null, body.next_action_date ?? null, auth.user_id, key]);
      const rev = (await c.query('UPDATE collection_cases SET revision=revision+1 WHERE laboratory_id=$1 AND id=$2 RETURNING revision::text AS revision',
        [config.labId, caso.id])).rows[0].revision;
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'finanzas', entity: 'caso_cobranza', entityId: caso.id, action: 'gestion_cobranza_registrada',
        data: {folio: caso.folio, kind: body.kind, outcome: body.outcome, promise_date: body.promise_date ?? null, promise_amount: body.promise_amount ?? null}});
      return {status: 201, result: {operation_id: key, case_id: caso.id, activity_id: activityId, revision: rev}};
    },
  });
}
