import {randomUUID} from 'node:crypto';
import {ADMIN_ID, FINANZAS_ID, sid, operacion, ajuste} from './_util.js';

// Semilla SINTÉTICA de Finanzas (fase 1). Corre después de 040 (órdenes con cargos y pagos de ejemplo) y añade, como
// lo harían los comandos (mismas tablas, operaciones y fechas pasadas):
//  · configuración de EJEMPLO: tramos de antigüedad y estimaciones de la economía de flujo (valores del prototipo);
//  · saldos de ejemplo previos al ensayo (notas de cargo) para que la antigüedad de saldos tenga todos sus tramos;
//  · una nota de crédito, un anticipo sin aplicar y un pago aplicado parcialmente;
//  · casos y gestiones de cobranza con compromisos de pago y próximas acciones.
// Ningún importe, persona o gestión es real; los textos llevan la marca «(ejemplo)» o «SINTÉTICO».
export async function sembrar(c, config) {
  const lab = config.labId, tz = config.laboratoryTimezone;
  await ajuste(c, config, 'finanzas.aging', {limites_dias: [30, 60, 90]});
  await ajuste(c, config, 'finanzas.estimaciones_flujo', {material_pct_por_linea: {fija: 34, removible: 28, implanto: 40, barras: 40, otros: 32}, mano_obra_por_minuto: 1.8});

  const hoy = (await c.query('SELECT (clock_timestamp() AT TIME ZONE $1)::date::text AS d', [tz])).rows[0].d;
  const dia = async n => (await c.query('SELECT ($1::date-$2::int)::text AS d', [hoy, n])).rows[0].d;
  // Instante de negocio pasado: día (hoy − n) a la hora indicada en la zona del laboratorio.
  const instante = async (n, hora = '10:30') => (await c.query('SELECT (($1::date-$2::int)::timestamp+$3::time) AT TIME ZONE $4 AS t', [hoy, n, hora, tz])).rows[0].t;
  const cuenta = async customerId => {
    await c.query('INSERT INTO customer_account_state(laboratory_id,customer_id) VALUES($1,$2) ON CONFLICT DO NOTHING', [lab, customerId]);
    await c.query('UPDATE customer_account_state SET revision=revision+1 WHERE laboratory_id=$1 AND customer_id=$2', [lab, customerId]);
  };
  const cliente = clave => sid(`cliente:${clave}`);

  // 1. Saldos de ejemplo previos al ensayo (notas de cargo con vencimiento pasado): tramos 31–60, 61–90 y más de 90.
  for (const [clave, importe, emitidoHace, venceHace] of [['CL-02', '2850.00', 80, 50], ['CL-03', '6400.00', 125, 80], ['CL-06', '3900.00', 160, 145]]) {
    const at = await instante(emitidoHace, '09:15');
    const op = await operacion(c, config, {actor: FINANZAS_ID, command: 'registrarNotaCargo', at});
    await c.query(`INSERT INTO charges(laboratory_id,id,customer_id,order_id,kind,concept,amount,issued_on,due_date,created_by,operation_id,created_at)
      VALUES($1,$2,$3,NULL,'nota_cargo',$4,$5,$6,$7,$8,$9,$10)`, [lab, sid(`nota-cargo:${clave}`), cliente(clave),
      'Saldo de ejemplo previo al ensayo · SINTÉTICO', importe, await dia(emitidoHace), await dia(venceHace), FINANZAS_ID, op, at]);
    await cuenta(cliente(clave));
  }

  // 2. Nota de crédito de ejemplo sobre el cargo abierto de mayor saldo de CL-01.
  const cargoCL01 = (await c.query(`SELECT ch.id,ch.amount-coalesce((SELECT sum(a.amount) FROM payment_applications a WHERE a.laboratory_id=ch.laboratory_id AND a.charge_id=ch.id),0) AS saldo
    FROM charges ch WHERE ch.laboratory_id=$1 AND ch.customer_id=$2 AND ch.kind='orden' ORDER BY 2 DESC,ch.charge_number LIMIT 1`, [lab, cliente('CL-01')])).rows[0];
  if (cargoCL01 && Number(cargoCL01.saldo) > 250) {
    const at = await instante(2, '12:00');
    const op = await operacion(c, config, {actor: FINANZAS_ID, command: 'registrarNotaCredito', at});
    await c.query(`INSERT INTO charge_credits(laboratory_id,id,charge_id,amount,reason,created_by,operation_id,created_at) VALUES($1,$2,$3,'250.00',$4,$5,$6,$7)`,
      [lab, sid('nota-credito:CL-01'), cargoCL01.id, 'Ajuste comercial de ejemplo por entrega fuera de compromiso (SINTÉTICO)', FINANZAS_ID, op, at]);
    await cuenta(cliente('CL-01'));
  }

  // 3. Anticipo sin aplicar (CL-04) y pago aplicado parcialmente (CL-02). El contexto es el de Finanzas (lab_admin
  //    con la concesión payments.manual.record de la semilla base).
  const ctxFinanzas = sid(`contexto:lab_admin:${FINANZAS_ID}`);
  {
    const at = await instante(1, '17:40');
    const op = await operacion(c, config, {actor: FINANZAS_ID, command: 'registrarPago', at});
    await c.query(`INSERT INTO payments(laboratory_id,id,customer_id,amount,method,reference,received_on,context_id,recorded_by,operation_id,created_at)
      VALUES($1,$2,$3,'1500.00','transferencia','SPEI-EJEMPLO-ANT-01',$4,$5,$6,$7,$8)`, [lab, sid('pago:anticipo-ejemplo:CL-04'), cliente('CL-04'),
      await dia(1), ctxFinanzas, FINANZAS_ID, op, at]);
    await cuenta(cliente('CL-04'));
  }
  const cargoCL02 = (await c.query(`SELECT ch.id FROM charges ch WHERE ch.laboratory_id=$1 AND ch.customer_id=$2 AND ch.kind='orden'
    AND ch.amount-coalesce((SELECT sum(a.amount) FROM payment_applications a WHERE a.laboratory_id=ch.laboratory_id AND a.charge_id=ch.id),0)>=1200
    ORDER BY ch.due_date,ch.charge_number LIMIT 1`, [lab, cliente('CL-02')])).rows[0];
  if (cargoCL02) {
    const at = await instante(3, '11:05');
    const op = await operacion(c, config, {actor: FINANZAS_ID, command: 'registrarPago', at});
    const pagoId = sid('pago:parcial-ejemplo:CL-02');
    await c.query(`INSERT INTO payments(laboratory_id,id,customer_id,amount,method,reference,received_on,context_id,recorded_by,operation_id,created_at)
      VALUES($1,$2,$3,'2000.00','efectivo','RECIBO-EJEMPLO-0042',$4,$5,$6,$7,$8)`, [lab, pagoId, cliente('CL-02'), await dia(3), ctxFinanzas, FINANZAS_ID, op, at]);
    await c.query(`INSERT INTO payment_applications(laboratory_id,id,payment_id,charge_id,amount,applied_by,operation_id,created_at) VALUES($1,$2,$3,$4,'1200.00',$5,$6,$7)`,
      [lab, randomUUID(), pagoId, cargoCL02.id, FINANZAS_ID, op, at]);
    await cuenta(cliente('CL-02'));
  }

  // 4. Cobranza: casos por cliente y gestiones (sin envíos: solo el registro de que la gestión ocurrió).
  const casos = [
    {clave: 'CL-06', prioridad: 'alta', responsable: FINANZAS_ID, abiertoHace: 22, gestiones: [
      {hace: 20, tipo: 'llamada', resultado: 'pendiente', nota: 'Sin respuesta en administración; se deja recado (ejemplo).',
        accion: 'Volver a llamar a administración (ejemplo)', accionEn: 15},
      {hace: 6, tipo: 'correo', resultado: 'promesa', nota: 'Confirma por correo un pago parcial por transferencia (ejemplo).', promesaEn: 1, promesaImporte: '1400.00',
        accion: 'Confirmar la recepción del depósito (ejemplo)', accionEn: 1}]},
    {clave: 'DOC-10', prioridad: 'media', responsable: FINANZAS_ID, abiertoHace: 3, gestiones: [
      {hace: 2, tipo: 'whatsapp', resultado: 'promesa', nota: 'Promete liquidar al cierre de la semana (ejemplo).', promesaEn: -5, promesaImporte: '4500.00',
        accion: 'Enviar recordatorio del compromiso (ejemplo)', accionEn: -4}]},
    {clave: 'CL-03', prioridad: 'alta', responsable: ADMIN_ID, abiertoHace: 12, gestiones: [
      {hace: 10, tipo: 'visita', resultado: 'pendiente', nota: 'Visita a la clínica; solicitan estado de cuenta actualizado (ejemplo).',
        accion: 'Entregar estado de cuenta impreso (ejemplo)', accionEn: -1}]},
  ];
  for (const caso of casos) {
    const caseId = sid(`caso-cobranza:${caso.clave}`);
    const at = await instante(caso.abiertoHace, '09:00');
    const op = await operacion(c, config, {actor: FINANZAS_ID, command: 'guardarCasoCobranza', at});
    await c.query(`INSERT INTO collection_cases(laboratory_id,id,customer_id,priority,responsible_id,created_by,operation_id,created_at,updated_at)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$8)`, [lab, caseId, cliente(caso.clave), caso.prioridad, caso.responsable, FINANZAS_ID, op, at]);
    for (const g of caso.gestiones) {
      const gAt = await instante(g.hace, '13:20');
      const gOp = await operacion(c, config, {actor: FINANZAS_ID, command: 'registrarGestionCobranza', at: gAt});
      // `promesaEn`/`accionEn` en días ANTES de hoy (negativo = días después de hoy).
      await c.query(`INSERT INTO collection_activities(laboratory_id,id,case_id,kind,outcome,note,contact_on,promise_date,promise_amount,next_action,next_action_date,
        created_by,operation_id,created_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`, [lab, randomUUID(), caseId, g.tipo, g.resultado, g.nota,
        await dia(g.hace), g.promesaEn === undefined ? null : await dia(g.promesaEn), g.promesaImporte ?? null, g.accion ?? null,
        g.accionEn === undefined ? null : await dia(g.accionEn), FINANZAS_ID, gOp, gAt]);
      await c.query('UPDATE collection_cases SET revision=revision+1 WHERE laboratory_id=$1 AND id=$2', [lab, caseId]);
    }
  }
}
