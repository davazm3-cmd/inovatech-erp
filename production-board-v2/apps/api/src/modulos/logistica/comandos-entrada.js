import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {uuid} from '../../contracts.js';
import {receiptFrom, revision, shortText, optionalText, fail, audit, isoDate} from '../../comun.js';
import {eventoOrden} from '../../dominio/ordenes.js';
import {OPERAR, hora, idParam, hoy, mensajeroValido, recoleccionBloqueada} from './base.js';

// Recolecciones: entrada física de impresiones/modelos desde la clínica al laboratorio. Registrar una recolección NUNCA
// crea una orden (la captura vive en /ordenes): se vincula a órdenes existentes del mismo cliente o queda pendiente.
const r = (extra = {}) => receiptFrom({operation_id: z.string(), ...extra});
const casos = z.number().int().min(0).max(500);
const ventanaOk = v => (v.window_start == null) === (v.window_end == null) && (v.window_start == null || v.window_start < v.window_end);

export function registrarComandosEntrada({command, config}) {
  command('/api/v1/logistica/recolecciones', {
    name: 'crearRecoleccion', permissions: OPERAR,
    schema: z.strictObject({customer_id: uuid, pickup_date: isoDate, window_start: hora.optional(), window_end: hora.optional(), courier_staff_id: uuid.optional(),
      expected_cases: z.number().int().min(1).max(500).optional(), address: z.string().trim().min(1).max(500).optional(), notes: optionalText(1000)})
      .refine(ventanaOk, 'ventana incompleta o inválida'),
    receipt: r({pickup_id: z.string(), pickup_code: z.string()}),
    execute: async ({client: c, auth, key, body}) => {
      if (body.pickup_date < await hoy(c, config)) fail(422, 'DATOS_INVALIDOS', 'la recolección no puede programarse en una fecha pasada');
      const cu = (await c.query(`SELECT cu.display_name,cu.active,cp.address,cp.zone_code FROM customers cu
        LEFT JOIN customer_profiles cp ON (cp.laboratory_id,cp.customer_id)=(cu.laboratory_id,cu.id) WHERE cu.laboratory_id=$1 AND cu.id=$2`, [config.labId, body.customer_id])).rows[0];
      if (!cu || !cu.active) fail(422, 'DATOS_INVALIDOS', 'cliente inexistente o inactivo');
      if (body.courier_staff_id) await mensajeroValido(c, config, body.courier_staff_id);
      const row = (await c.query(`INSERT INTO logistics_pickups(laboratory_id,id,customer_id,origin_name,address,zone_code,pickup_date,window_start,window_end,courier_staff_id,
        expected_cases,notes,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id,code`, [config.labId, randomUUID(), body.customer_id, cu.display_name,
        body.address ?? cu.address, cu.zone_code, body.pickup_date, body.window_start ?? null, body.window_end ?? null, body.courier_staff_id ?? null,
        body.expected_cases ?? null, body.notes, auth.user_id])).rows[0];
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'logistica', entity: 'recoleccion', entityId: row.id, action: 'recoleccion_programada',
        data: {code: row.code, customer: cu.display_name, date: body.pickup_date}});
      return {status: 201, result: {operation_id: key, pickup_id: row.id, pickup_code: row.code}};
    },
  });

  command('/api/v1/logistica/recolecciones/:id/datos', {
    name: 'actualizarRecoleccion', params: idParam, permissions: OPERAR,
    schema: z.strictObject({expected_revision: revision, pickup_date: isoDate.optional(), window_start: hora.nullable().optional(), window_end: hora.nullable().optional(),
      courier_staff_id: uuid.nullable().optional(), expected_cases: z.number().int().min(1).max(500).nullable().optional(),
      address: z.string().trim().min(1).max(500).nullable().optional(), notes: optionalText(1000)})
      .refine(v => Object.keys(v).some(k => k !== 'expected_revision' && v[k] !== undefined && !(k === 'notes' && v[k] === null)), 'sin cambios'),
    receipt: r({pickup_id: z.string(), revision: z.string()}),
    execute: async ({client: c, auth, key, params, body}) => {
      const p = await recoleccionBloqueada(c, config, params.id, body.expected_revision);
      if (p.status !== 'programada') fail(409, 'RECOLECCION_NO_EDITABLE', `la recolección está ${p.status}`);
      if (body.pickup_date && body.pickup_date < await hoy(c, config)) fail(422, 'DATOS_INVALIDOS', 'la recolección no puede programarse en una fecha pasada');
      if (body.courier_staff_id) await mensajeroValido(c, config, body.courier_staff_id);
      const next = {window_start: body.window_start !== undefined ? body.window_start : p.window_start_text, window_end: body.window_end !== undefined ? body.window_end : p.window_end_text};
      if (!ventanaOk(next)) fail(422, 'DATOS_INVALIDOS', 'ventana incompleta o inválida');
      const rev = (await c.query(`UPDATE logistics_pickups SET pickup_date=$3,window_start=$4,window_end=$5,courier_staff_id=$6,expected_cases=$7,address=$8,notes=$9,revision=revision+1
        WHERE laboratory_id=$1 AND id=$2 RETURNING revision::text`, [config.labId, p.id, body.pickup_date ?? p.pickup_date_text, next.window_start, next.window_end,
        body.courier_staff_id !== undefined ? body.courier_staff_id : p.courier_staff_id, body.expected_cases !== undefined ? body.expected_cases : p.expected_cases,
        body.address !== undefined ? body.address : p.address, body.notes !== null && body.notes !== undefined ? body.notes : p.notes])).rows[0].revision;
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'logistica', entity: 'recoleccion', entityId: p.id, action: 'recoleccion_actualizada', data: {code: p.code}});
      return {status: 200, result: {operation_id: key, pickup_id: p.id, revision: rev}};
    },
  });

  // Estados: programada → en_ruta (mensajero sale) → recolectada (casos recogidos) → recibida (casos contados en el
  // laboratorio). «recibida» también desde programada cuando la clínica la entrega en mostrador. Cancelar exige motivo.
  command('/api/v1/logistica/recolecciones/:id/estado', {
    name: 'cambiarEstadoRecoleccion', params: idParam, permissions: OPERAR,
    schema: z.strictObject({expected_revision: revision, status: z.enum(['en_ruta', 'recolectada', 'recibida', 'cancelada']), cases: casos.optional(),
      motivo: shortText(500).optional()}),
    receipt: r({pickup_id: z.string(), status: z.string(), revision: z.string()}),
    execute: async ({client: c, auth, key, params, body}) => {
      const p = await recoleccionBloqueada(c, config, params.id, body.expected_revision);
      const permitidas = {programada: ['en_ruta', 'recibida', 'cancelada'], en_ruta: ['recolectada', 'cancelada'], recolectada: ['recibida']};
      if (!permitidas[p.status]?.includes(body.status)) fail(409, 'TRANSICION_INVALIDA', `${p.status} → ${body.status} no permitido`);
      let sql, args;
      if (body.status === 'en_ruta') {
        if (!p.courier_staff_id) fail(409, 'MENSAJERO_REQUERIDO', 'asigne un mensajero antes de iniciar la recolección');
        await mensajeroValido(c, config, p.courier_staff_id);
        sql = "status='en_ruta'"; args = [];
      } else if (body.status === 'recolectada') {
        if (body.cases === undefined) fail(422, 'CASOS_REQUERIDOS', 'indique cuántos casos recogió el mensajero');
        sql = "status='recolectada',collected_cases=$3,collected_at=clock_timestamp()"; args = [body.cases];
      } else if (body.status === 'recibida') {
        if (body.cases === undefined) fail(422, 'CASOS_REQUERIDOS', 'indique cuántos casos se recibieron en el laboratorio');
        const esperado = p.collected_cases ?? p.expected_cases;
        if (esperado != null && esperado !== body.cases && !body.motivo) fail(422, 'MOTIVO_REQUERIDO', `se esperaban ${esperado} caso(s): explique la diferencia`);
        sql = "status='recibida',received_cases=$3,received_at=clock_timestamp(),received_by=$4,notes=coalesce($5,notes)";
        args = [body.cases, auth.user_id, body.motivo ? `${p.notes ? `${p.notes} · ` : ''}Recepción: ${body.motivo}`.slice(0, 1000) : null];
      } else {
        if (!body.motivo) fail(422, 'MOTIVO_REQUERIDO', 'cancelar exige motivo');
        sql = "status='cancelada',cancelled_at=clock_timestamp(),cancel_reason=$3"; args = [body.motivo];
      }
      const rev = (await c.query(`UPDATE logistics_pickups SET ${sql},revision=revision+1 WHERE laboratory_id=$1 AND id=$2 RETURNING revision::text`,
        [config.labId, p.id, ...args])).rows[0].revision;
      if (body.status === 'recibida' || body.status === 'cancelada') {
        const links = (await c.query('SELECT order_id FROM logistics_pickup_orders WHERE laboratory_id=$1 AND pickup_id=$2 AND unlinked_at IS NULL', [config.labId, p.id])).rows;
        for (const l of links) await eventoOrden(c, config, {orderId: l.order_id, actor: auth.user_id, type: body.status === 'recibida' ? 'recoleccion_recibida' : 'recoleccion_cancelada',
          title: body.status === 'recibida' ? `Caso recibido en el laboratorio (${p.code})` : `Recolección ${p.code} cancelada`, detail: body.motivo ?? null});
      }
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'logistica', entity: 'recoleccion', entityId: p.id, action: `recoleccion_${body.status}`,
        data: {code: p.code, cases: body.cases === undefined ? null : String(body.cases), motivo: body.motivo ?? null}});
      return {status: 200, result: {operation_id: key, pickup_id: p.id, status: body.status, revision: rev}};
    },
  });

  // Vincular / desvincular una orden YA CAPTURADA del mismo cliente (desvincular exige motivo; el vínculo queda en historia).
  command('/api/v1/logistica/recolecciones/:id/ordenes', {
    name: 'vincularRecoleccion', params: idParam, permissions: OPERAR,
    schema: z.strictObject({expected_revision: revision, order_id: uuid, accion: z.enum(['vincular', 'desvincular']), motivo: shortText(500).optional()})
      .refine(v => v.accion === 'vincular' || v.motivo, 'desvincular exige motivo'),
    receipt: r({pickup_id: z.string(), order_id: z.string(), folio: z.string(), linked: z.boolean(), revision: z.string()}),
    execute: async ({client: c, auth, key, params, body}) => {
      const p = await recoleccionBloqueada(c, config, params.id, body.expected_revision);
      if (p.status === 'cancelada') fail(409, 'RECOLECCION_CANCELADA', 'la recolección está cancelada');
      const o = (await c.query(`SELECT o.customer_id,o.submitted_at,oa.cancelled_at,oa.folio FROM orders o JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(o.laboratory_id,o.id)
        WHERE o.laboratory_id=$1 AND o.id=$2`, [config.labId, body.order_id])).rows[0];
      if (!o) fail(422, 'DATOS_INVALIDOS', 'orden inexistente (las órdenes se capturan en Órdenes)');
      if (body.accion === 'vincular' && (o.submitted_at === null || o.cancelled_at !== null))
        fail(422, 'DATOS_INVALIDOS', 'orden inexistente (las órdenes se capturan en Órdenes)');
      const actual = (await c.query('SELECT id FROM logistics_pickup_orders WHERE laboratory_id=$1 AND pickup_id=$2 AND order_id=$3 AND unlinked_at IS NULL',
        [config.labId, p.id, body.order_id])).rows[0];
      if (body.accion === 'vincular') {
        if (o.customer_id !== p.customer_id) fail(422, 'CLIENTE_DISTINTO', `${o.folio} pertenece a otro cliente`);
        if (actual) fail(409, 'YA_VINCULADA', `${o.folio} ya está vinculada a ${p.code}`);
        await c.query('INSERT INTO logistics_pickup_orders(laboratory_id,id,pickup_id,order_id,linked_by) VALUES($1,$2,$3,$4,$5)',
          [config.labId, randomUUID(), p.id, body.order_id, auth.user_id]);
        await eventoOrden(c, config, {orderId: body.order_id, actor: auth.user_id, type: 'recoleccion_vinculada',
          title: `Recolección ${p.code} vinculada (${p.status === 'recibida' ? `${p.received_cases} caso(s) recibidos` : p.status})`});
      } else {
        if (!actual) fail(404, 'NO_ENCONTRADO', 'la orden no está vinculada a la recolección');
        await c.query('UPDATE logistics_pickup_orders SET unlinked_at=clock_timestamp(),unlinked_by=$3,unlink_reason=$4 WHERE laboratory_id=$1 AND id=$2',
          [config.labId, actual.id, auth.user_id, body.motivo]);
        await eventoOrden(c, config, {orderId: body.order_id, actor: auth.user_id, type: 'recoleccion_desvinculada', title: `Recolección ${p.code} desvinculada`, detail: body.motivo});
      }
      const rev = (await c.query('UPDATE logistics_pickups SET revision=revision+1 WHERE laboratory_id=$1 AND id=$2 RETURNING revision::text', [config.labId, p.id])).rows[0].revision;
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'logistica', entity: 'recoleccion', entityId: p.id, action: `recoleccion_${body.accion === 'vincular' ? 'vinculada' : 'desvinculada'}`,
        data: {code: p.code, folio: o.folio, motivo: body.motivo ?? null}});
      return {status: 200, result: {operation_id: key, pickup_id: p.id, order_id: body.order_id, folio: o.folio, linked: body.accion === 'vincular', revision: rev}};
    },
  });
}
