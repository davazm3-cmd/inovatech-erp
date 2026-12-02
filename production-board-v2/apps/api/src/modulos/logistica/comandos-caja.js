import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {uuid} from '../../contracts.js';
import {receiptFrom, revision, shortText, optionalText, fail, audit, notify, guarded, marcarLeidoParaTodos} from '../../comun.js';
import {OPERAR, CAJA, FINANZAS, idParam, ajuste, hoy, mensajeroValido, efectivoBloqueado, eventoEfectivo, efectivo, efectivoPositivo, saldoEsperadoDeOrden} from './base.js';
import {calcularAlertas} from './lecturas.js';
import {bloquearCuenta} from '../../dominio/finanzas.js';

// Caja = CUSTODIA DE EFECTIVO recibido por mensajeros y su entrega a Finanzas. No es un pago ni modifica saldos:
// los pagos los registra Finanzas con su contexto payments.manual.record; aquí Finanzas solo confirma lo recibido y,
// después, puede vincular el pago ya registrado (conciliación). Importes como texto y aritmética en numeric.
const r = (extra = {}) => receiptFrom({operation_id: z.string(), ...extra});

export function registrarComandosCaja({command, config}) {
  // AUD-02: cuenta del cliente de una custodia, bloqueada antes que la custodia (orden común de los comandos de dinero).
  const cuentaDeLaCustodia = async (c, id) => {
    const peek = (await c.query('SELECT customer_id FROM logistics_cash_custody WHERE laboratory_id=$1 AND id=$2', [config.labId, id])).rows[0];
    if (!peek) fail(404, 'NO_ENCONTRADO');
    await bloquearCuenta(c, config, peek.customer_id);
  };
  command('/api/v1/logistica/caja', {
    name: 'registrarEfectivo', permissions: CAJA,
    schema: z.strictObject({customer_id: uuid, courier_staff_id: uuid, amount: efectivoPositivo, shipment_id: uuid.optional(), order_id: uuid.optional(),
      receipt_reference: z.string().trim().min(1).max(60).optional(), note: optionalText(1000)}),
    receipt: r({custody_id: z.string(), folio: z.string(), status: z.string()}),
    execute: async ({client: c, auth, key, body}) => {
      if (!(await c.query('SELECT 1 FROM customers WHERE laboratory_id=$1 AND id=$2', [config.labId, body.customer_id])).rowCount) fail(422, 'DATOS_INVALIDOS', 'cliente inexistente');
      await mensajeroValido(c, config, body.courier_staff_id);
      if (body.order_id) {
        const orden = (await c.query(`SELECT o.customer_id,o.submitted_at,oa.cancelled_at FROM orders o
          JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(o.laboratory_id,o.id)
          WHERE o.laboratory_id=$1 AND o.id=$2 FOR SHARE OF oa`, [config.labId, body.order_id])).rows[0];
        // A1 (auditoría a6d120d): la orden queda con bloqueo compartido: una cancelación simultánea espera o ya se ve aquí.
        if (!orden || orden.customer_id !== body.customer_id) fail(422, 'CLIENTE_DISTINTO', 'la orden no pertenece al cliente');
        if (orden.submitted_at === null || orden.cancelled_at !== null)
          fail(409, 'ORDEN_NO_OPERATIVA', 'un borrador o una orden cancelada no se puede asociar a nuevo efectivo');
      }
      if (body.shipment_id && !(await c.query('SELECT 1 FROM logistics_shipments WHERE laboratory_id=$1 AND id=$2 AND customer_id=$3', [config.labId, body.shipment_id, body.customer_id])).rowCount) {
        fail(422, 'CLIENTE_DISTINTO', 'el envío no pertenece al cliente');
      }
      const id = randomUUID();
      const folio = (await c.query(`INSERT INTO logistics_cash_custody(laboratory_id,id,customer_id,order_id,shipment_id,courier_staff_id,amount,receipt_reference,note,
        collected_at,recorded_by,operation_id,expected_balance) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,clock_timestamp(),$10,$11,$12) RETURNING folio`, [config.labId, id, body.customer_id,
        body.order_id ?? null, body.shipment_id ?? null, body.courier_staff_id, body.amount, body.receipt_reference ?? null, body.note, auth.user_id, key,
        await saldoEsperadoDeOrden(c, config, body.order_id)])).rows[0].folio;
      await eventoEfectivo(c, config, {custodyId: id, type: 'registrado', amount: body.amount, note: body.note, actor: auth.user_id, operation: key});
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'logistica', entity: 'efectivo', entityId: id, action: 'efectivo_registrado',
        data: {folio, amount: body.amount}});
      return {status: 201, result: {operation_id: key, custody_id: id, folio, status: 'en_custodia'}};
    },
  });

  // Handoff: Logística entrega el efectivo a Finanzas (queda pendiente de que Finanzas confirme lo contado).
  command('/api/v1/logistica/caja/:id/entrega', {
    name: 'entregarEfectivo', params: idParam, permissions: CAJA,
    schema: z.strictObject({expected_revision: revision, note: optionalText(500)}),
    receipt: r({custody_id: z.string(), status: z.string(), revision: z.string()}),
    execute: async ({client: c, auth, key, params, body}) => {
      const x = await efectivoBloqueado(c, config, params.id, body.expected_revision);
      if (x.status !== 'en_custodia') fail(409, 'TRANSICION_INVALIDA', `${x.status} → entregado no permitido`);
      const rev = (await c.query(`UPDATE logistics_cash_custody SET status='entregado',handed_over_at=clock_timestamp(),handed_over_by=$3,handover_note=$4,revision=revision+1
        WHERE laboratory_id=$1 AND id=$2 RETURNING revision::text`, [config.labId, x.id, auth.user_id, body.note])).rows[0].revision;
      await eventoEfectivo(c, config, {custodyId: x.id, type: 'entregado_finanzas', amount: x.amount, note: body.note, actor: auth.user_id, operation: key});
      await notify(c, config, {kind: 'logistica.efectivo_por_recibir', module: 'finanzas', title: `${x.folio} · efectivo entregado a Finanzas`,
        body: `Confirma el conteo de $${x.amount}`, entity: 'efectivo', entityId: x.id, audience: 'finanzas.cobranza'});
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'logistica', entity: 'efectivo', entityId: x.id, action: 'efectivo_entregado', data: {folio: x.folio}});
      return {status: 200, result: {operation_id: key, custody_id: x.id, status: 'entregado', revision: rev}};
    },
  });

  // Finanzas confirma lo contado. Diferencia = contado − declarado (numeric); exige motivo. Quien entregó no confirma.
  command('/api/v1/logistica/caja/:id/recepcion', {
    name: 'recibirEfectivo', params: idParam, permissions: FINANZAS,
    schema: z.strictObject({expected_revision: revision, counted_amount: efectivo, difference_reason: shortText(500).optional()}),
    receipt: r({custody_id: z.string(), status: z.string(), difference: z.string(), revision: z.string()}),
    execute: async ({client: c, auth, key, params, body}) => {
      const x = await efectivoBloqueado(c, config, params.id, body.expected_revision);
      if (x.status !== 'entregado') fail(409, 'TRANSICION_INVALIDA', `${x.status} → recibido no permitido`);
      if (x.handed_over_by === auth.user_id) fail(409, 'SEGREGACION_FUNCIONES', 'quien entregó el efectivo no puede confirmar su recepción');
      const diff = (await c.query('SELECT ($1::numeric-$2::numeric)::numeric(14,2)::text AS d,($1::numeric=$2::numeric) AS igual', [body.counted_amount, x.amount])).rows[0];
      if (!diff.igual && !body.difference_reason) fail(422, 'MOTIVO_REQUERIDO', `diferencia de ${diff.d}: registra el motivo`);
      const status = diff.igual ? 'recibido' : 'diferencia';
      const rev = (await c.query(`UPDATE logistics_cash_custody SET status=$3,received_at=clock_timestamp(),received_by=$4,counted_amount=$5,difference_reason=$6,revision=revision+1
        WHERE laboratory_id=$1 AND id=$2 RETURNING revision::text`, [config.labId, x.id, status, auth.user_id, body.counted_amount, diff.igual ? null : body.difference_reason])).rows[0].revision;
      await eventoEfectivo(c, config, {custodyId: x.id, type: status === 'recibido' ? 'recibido' : 'diferencia', amount: body.counted_amount,
        note: diff.igual ? null : body.difference_reason, actor: auth.user_id, operation: key});
      if (!diff.igual) await notify(c, config, {kind: 'logistica.caja_diferencia', severity: 'advertencia', module: 'logistica', title: `${x.folio} · diferencia de caja ${diff.d}`,
        body: body.difference_reason, entity: 'efectivo', entityId: x.id, audience: 'logistica.caja'});
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'logistica', entity: 'efectivo', entityId: x.id, action: `efectivo_${status}`,
        data: {folio: x.folio, declarado: String(x.amount), contado: body.counted_amount, diferencia: diff.d}});
      return {status: 200, result: {operation_id: key, custody_id: x.id, status, difference: diff.d, revision: rev}};
    },
  });

  // Conciliación: vincula un pago en efectivo YA registrado por Finanzas (mismo cliente, no reversado, mismo importe
  // contado). No crea ni aplica pagos. AUD-02 (David, 2026-10-06): conciliar bloquea la cuenta del cliente, como los demás
  // comandos de dinero y en su mismo orden (primero la cuenta, después lo demás): así un reverso del mismo pago espera a esta
  // conciliación y la ve, o esta ve el pago ya reversado. La cuenta no avanza (los saldos no cambian). El cliente de la
  // custodia no cambia nunca (028), por eso se lee antes de bloquearla.
  command('/api/v1/logistica/caja/:id/conciliacion', {
    name: 'conciliarEfectivo', params: idParam, permissions: FINANZAS,
    schema: z.strictObject({expected_revision: revision, payment_id: uuid}),
    receipt: r({custody_id: z.string(), status: z.string(), payment_folio: z.string(), revision: z.string()}),
    execute: async ({client: c, auth, key, params, body}) => guarded({logistics_cash_custody_payment: [409, 'PAGO_YA_VINCULADO', 'el pago ya está vinculado a otro registro']}, async () => {
      await cuentaDeLaCustodia(c, params.id);
      const x = await efectivoBloqueado(c, config, params.id, body.expected_revision);
      if (!['recibido', 'diferencia'].includes(x.status)) fail(409, 'TRANSICION_INVALIDA', `${x.status} → conciliado no permitido`);
      const p = (await c.query(`SELECT id,folio,customer_id,method,reversed_at,(amount=$3::numeric) AS mismo_importe,
        (received_on>=($4::timestamptz AT TIME ZONE $5)::date) AS posterior FROM payments WHERE laboratory_id=$1 AND id=$2`,
        [config.labId, body.payment_id, x.counted_amount, x.collected_at, config.laboratoryTimezone])).rows[0];
      if (!p) fail(422, 'DATOS_INVALIDOS', 'pago inexistente (los pagos los registra Finanzas)');
      if ((await c.query('SELECT 1 FROM logistics_cash_custody WHERE laboratory_id=$1 AND payment_id=$2 AND id<>$3', [config.labId, p.id, x.id])).rowCount) {
        fail(409, 'PAGO_YA_VINCULADO', 'el pago ya está vinculado a otro registro de efectivo');
      }
      if (p.customer_id !== x.customer_id) fail(422, 'CLIENTE_DISTINTO', 'el pago es de otro cliente');
      if (p.method !== 'efectivo' || p.reversed_at) fail(422, 'PAGO_NO_VALIDO', 'solo un pago en efectivo vigente concilia efectivo en custodia');
      if (!p.mismo_importe) fail(422, 'IMPORTE_DISTINTO', 'el importe del pago debe ser igual al efectivo contado');
      if (!p.posterior) fail(422, 'PAGO_ANTERIOR', 'el pago es anterior a la fecha del cobro en custodia');
      const rev = (await c.query(`UPDATE logistics_cash_custody SET status='conciliado',payment_id=$3,reconciled_at=clock_timestamp(),reconciled_by=$4,revision=revision+1
        WHERE laboratory_id=$1 AND id=$2 RETURNING revision::text`, [config.labId, x.id, p.id, auth.user_id])).rows[0].revision;
      await eventoEfectivo(c, config, {custodyId: x.id, type: 'conciliado', note: `Pago ${p.folio}`, actor: auth.user_id, operation: key});
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'logistica', entity: 'efectivo', entityId: x.id, action: 'efectivo_conciliado', data: {folio: x.folio, pago: p.folio}});
      // AUD-115 (David, 2026-10-08): volver a conciliar este efectivo resuelve sus avisos «Conciliación de CJ-… reabierta» (AUD-108)
      // con el mecanismo de AUD-96: quedan leídos para todos, también para quien reciba el permiso después; no se borra nada.
      await marcarLeidoParaTodos(c, config, {kind: 'logistica.conciliacion_reabierta', entity: 'efectivo', entityId: x.id});
      return {status: 200, result: {operation_id: key, custody_id: x.id, status: 'conciliado', payment_folio: p.folio, revision: rev}};
    }),
  });

  // AUD-02 (David, 2026-10-06): «Reabrir conciliación». Mientras el efectivo esté conciliado, Finanzas no reversa el pago
  // vinculado (409 EFECTIVO_CONCILIADO en reversarPago); primero reabre la conciliación con motivo: la custodia vuelve a
  // «recibido» (o a «diferencia», si el conteo difirió: el estado que tenía antes de conciliar), queda sin pago y el evento
  // «conciliacion_reabierta» guarda el pago desvinculado y el motivo; la bitácora lo registra. Después Finanzas reversa el pago
  // y, si corresponde, concilia el efectivo con otro. Es de Finanzas (cobranza), como conciliar. Bloquea la cuenta del cliente
  // en el mismo orden que conciliar y reversar; la cuenta no avanza. La base lo repite (073: guard_logistics_cash).
  // AUD-108 (David, 2026-10-08): además de la bitácora, aviso «Conciliación de CJ-… reabierta» a quien concilia efectivo en Caja
  // (finanzas.cobranza, regla propia en el catálogo de avisos), con el motivo, quién la reabrió y el pago desvinculado; sin montos
  // (lo leen también quienes no ven importes). A quien la reabrió no se le avisa: ya lo sabe. AUD-115: el aviso queda resuelto
  // (leído para todos) al volver a conciliar ese efectivo (conciliarEfectivo, arriba).
  command('/api/v1/logistica/caja/:id/reapertura', {
    name: 'reabrirConciliacionEfectivo', params: idParam, permissions: FINANZAS,
    schema: z.strictObject({expected_revision: revision, reason: shortText(500)}),
    receipt: r({custody_id: z.string(), status: z.string(), payment_folio: z.string(), revision: z.string()}),
    execute: async ({client: c, auth, key, params, body}) => {
      await cuentaDeLaCustodia(c, params.id);
      const x = await efectivoBloqueado(c, config, params.id, body.expected_revision);
      if (x.status !== 'conciliado') fail(409, 'TRANSICION_INVALIDA', `${x.status}: solo se reabre una conciliación`);
      const p = (await c.query('SELECT id,folio FROM payments WHERE laboratory_id=$1 AND id=$2', [config.labId, x.payment_id])).rows[0];
      const seq = (await c.query('SELECT coalesce(max(seq),0)+1 AS s FROM logistics_cash_events WHERE laboratory_id=$1 AND custody_id=$2', [config.labId, x.id])).rows[0].s;
      await c.query(`INSERT INTO logistics_cash_events(laboratory_id,id,custody_id,seq,type,note,payment_id,actor_id,operation_id)
        VALUES($1,$2,$3,$4,'conciliacion_reabierta',$5,$6,$7,$8)`, [config.labId, randomUUID(), x.id, seq, body.reason, p.id, auth.user_id, key]);
      const rev = (await c.query(`UPDATE logistics_cash_custody SET status=(CASE WHEN counted_amount=amount THEN 'recibido' ELSE 'diferencia' END),payment_id=NULL,
        reconciled_at=NULL,reconciled_by=NULL,revision=revision+1 WHERE laboratory_id=$1 AND id=$2 RETURNING status,revision::text`, [config.labId, x.id])).rows[0];
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'logistica', entity: 'efectivo', entityId: x.id, action: 'conciliacion_reabierta',
        data: {folio: x.folio, pago: p.folio, motivo: body.reason, estado: rev.status}});
      const quien = (await c.query('SELECT display_name FROM users WHERE laboratory_id=$1 AND id=$2', [config.labId, auth.user_id])).rows[0].display_name;
      await notify(c, config, {kind: 'logistica.conciliacion_reabierta', severity: 'advertencia', module: 'finanzas', title: `Conciliación de ${x.folio} reabierta`,
        body: `Reabrió: ${quien}. Motivo: ${body.reason}. Pago desvinculado: ${p.folio}; el efectivo volvió a «${rev.status}».`.slice(0, 2000),
        entity: 'efectivo', entityId: x.id, audience: 'finanzas.cobranza', exceptUserId: auth.user_id});
      return {status: 200, result: {operation_id: key, custody_id: x.id, status: rev.status, payment_folio: p.folio, revision: rev.revision}};
    },
  });

  // Evaluación de alertas con umbrales (entregas atrasadas, bultos sin custodio formal, bultos en ruta sin acuse, efectivo
  // sin entregar, recolecciones sin vincular) → un aviso por entidad y día. La dispara una persona con logistica.operar desde
  // Alertas o el planificador (AUD-100, evaluarAlertasLogistica de abajo).
  command('/api/v1/logistica/alertas/evaluacion', {
    name: 'evaluarAlertasLogistica', permissions: OPERAR,
    schema: z.strictObject({}),
    receipt: r({evaluadas: z.string(), notificadas: z.string()}),
    execute: async ({client, auth, key}) => ({status: 200, result: {operation_id: key, ...(await evaluarAlertasLogistica({client, config, auth, key}))}}),
  });
}

// La evaluación de alertas de Logística, compartida por su comando y por el planificador (AUD-100, planificador.js). Con el
// planificador, `auth` es la cuenta del sistema (AUD-121; sin permisos: la evaluación ve todas las alertas, como ve las de caja
// quien la dispara) y la auditoría lleva además `bitacora` (origen planificador y quién lo encendió).
// Verificador de la etapa 6: el botón y el planificador a la vez no repiten el aviso del día: la evaluación toma el mismo bloqueo
// consultivo que usa Equipos (equipos.alertas) antes de buscar los avisos ya emitidos; la segunda espera y los ve.
export async function evaluarAlertasLogistica({client: c, config, auth, key, bitacora = null}) {
  await ajuste(c, config, 'logistica.alertas');
  await c.query("SELECT pg_advisory_xact_lock(hashtext('logistica.alertas'))");
  const today = await hoy(c, config);
  // La evaluación ve también las alertas de caja y de operación (el aviso va a su audiencia con ese permiso; el de Resguardo sale a Logística y a la jefa de producción).
  const lectura = await calcularAlertas(c, config, {...auth, grants: [...auth.grants, {permission: 'logistica.caja', scope: 'laboratorio'}, {permission: 'logistica.operar', scope: 'laboratorio'},
    {permission: 'produccion.supervisar', scope: 'laboratorio'}]}, {evaluacion: true});
  const candidatas = lectura.alertas.filter(a => a.notificable);
  let n = 0;
  for (const a of candidatas) {
    const ya = (await c.query(`SELECT 1 FROM notifications WHERE laboratory_id=$1 AND kind=$2 AND entity_id=$3 AND (created_at AT TIME ZONE $4)::date=$5::date LIMIT 1`,
      [config.labId, a.kind, a.entity_id, config.laboratoryTimezone, today])).rowCount;
    if (ya) continue;
    await notify(c, config, {kind: a.kind, severity: a.severidad, module: 'logistica', title: a.titulo.slice(0, 200), body: a.detalle?.slice(0, 2000) ?? null,
      entity: a.entity, entityId: a.entity_id, audience: a.audiencia ?? 'logistica.leer'});
    n += 1;
  }
  await audit(c, config, {actor: auth.user_id, operation: key, module: 'logistica', entity: 'alerta', action: 'alertas_evaluadas',
    data: {evaluadas: String(candidatas.length), notificadas: String(n), ...(bitacora ?? {})}});
  return {evaluadas: String(candidatas.length), notificadas: String(n)};
}
