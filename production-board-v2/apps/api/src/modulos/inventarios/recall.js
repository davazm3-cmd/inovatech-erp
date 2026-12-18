import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {ApiError} from '../../security.js';
import {parse, uuid} from '../../contracts.js';
import {receiptFrom, revision, shortText, fail, guarded, audit, notify, isoText} from '../../comun.js';
import {MODULO, LEER, folio, bloquearClaves, codigoCatalogo, verPacientes, ocultosPorConteo} from '../../dominio/inventarios.js';
import {registrarPerdida} from './operaciones.js';
import {degradarReservas} from '../../dominio/reservas.js';
import {usosDeLote} from './lecturas.js';

// Recall de lote: abrir el caso retiene el lote en TODOS los almacenes (retención 'bloqueo' ligada al recall), con lo que
// ni el surtido heredado ni el consumo pueden sacarlo. Los afectados (órdenes, pacientes, clientes) se derivan del libro
// mayor. Cerrar el caso exige una resolución: liberar el lote o darlo de baja (merma 'baja' de toda su existencia).
const idParam = z.strictObject({id: uuid});
const GESTIONAR = ['inventario.ajustar', 'calidad.gestionar'];

export function registrarRecall({read, command, config}) {
  read('/api/v1/inventario/recalls', LEER, async (c, req, auth) => {
    const q = parse(z.strictObject({estado: z.enum(['abierto', 'cerrado']).optional(), lot_id: uuid.optional()}), req.query ?? {});
    const items = (await c.query(`SELECT r.id,${folio('RC', 'r.number')} AS folio,r.status,r.severity,r.reason,r.resolution,r.resolution_note,r.revision::text AS revision,
        ${isoText('r.opened_at')} AS opened_at,ou.display_name AS opened_by,${isoText('r.closed_at')} AS closed_at,cu.display_name AS closed_by,
        l.id AS lot_id,l.code AS lot_code,l.expires_at::text AS expires_at,s.id AS sku_id,s.code AS sku_code,s.display_name AS sku_name,s.unit,
        coalesce((SELECT sum(b.on_hand) FROM stock_balances b WHERE b.laboratory_id=r.laboratory_id AND b.lot_id=r.lot_id),0)::text AS on_hand,
        (SELECT count(DISTINCT m.order_id) FROM stock_movements m JOIN stock_lots ml ON (ml.laboratory_id,ml.id)=(m.laboratory_id,m.lot_id)
          WHERE m.laboratory_id=r.laboratory_id AND (ml.id=r.lot_id OR ml.review_of_lot_id=r.lot_id)
          AND m.movement_type IN ('surtido','consumo','devolucion'))::int AS orders
      FROM inventory_recalls r JOIN stock_lots l ON (l.laboratory_id,l.id)=(r.laboratory_id,r.lot_id) JOIN skus s ON (s.laboratory_id,s.id)=(r.laboratory_id,r.sku_id)
      JOIN users ou ON (ou.laboratory_id,ou.id)=(r.laboratory_id,r.opened_by) LEFT JOIN users cu ON (cu.laboratory_id,cu.id)=(r.laboratory_id,r.closed_by)
      WHERE r.laboratory_id=$1 AND ($2::text IS NULL OR r.status=$2) AND ($3::uuid IS NULL OR r.lot_id=$3) ORDER BY r.opened_at DESC LIMIT 300`,
    [config.labId, q.estado ?? null, q.lot_id ?? null])).rows;
    // D6 (c): quien cuenta a ciegas el artículo ve el recall, pero no su existencia.
    const ocultos = await ocultosPorConteo(c, config, auth);
    return {items: items.map(r => (ocultos.visible(r.sku_id) ? r : {...r, on_hand: null})), partial_total: ocultos.parcial};
  });

  command('/api/v1/inventario/recalls', {
    name: 'iniciarRecall', permissions: GESTIONAR,
    schema: z.strictObject({lot_id: uuid, reason: shortText(1000), severity: z.enum(['baja', 'media', 'alta'])}),
    receipt: receiptFrom({operation_id: z.string(), recall_id: z.string(), folio: z.string(), hold_folio: z.string(), affected_orders: z.number()}),
    execute: async ({client: c, auth, key, body}) => {
      const lot = (await c.query('SELECT l.id,l.sku_id,l.code,s.code AS sku_code FROM stock_lots l JOIN skus s ON (s.laboratory_id,s.id)=(l.laboratory_id,l.sku_id) WHERE l.laboratory_id=$1 AND l.id=$2',
        [config.labId, body.lot_id])).rows[0];
      if (!lot) fail(422, 'DATOS_INVALIDOS', 'lote inexistente');
      const almacenes = (await c.query('SELECT warehouse_id FROM stock_balances WHERE laboratory_id=$1 AND lot_id=$2', [config.labId, lot.id])).rows;
      await bloquearClaves(c, config, almacenes.map(w => ({sku_id: lot.sku_id, warehouse_id: w.warehouse_id})));
      if ((await c.query("SELECT 1 FROM inventory_recalls WHERE laboratory_id=$1 AND lot_id=$2 AND status='abierto'", [config.labId, lot.id])).rowCount) {
        fail(409, 'RECALL_ABIERTO', `el lote ${lot.code} ya tiene un recall abierto`);
      }
      const id = randomUUID();
      // Un lote sin saldo no tiene clave que bloquear: dos recalls a la vez chocan aquí y el segundo recibe el mismo rechazo.
      const r = (await guarded({'23505': [409, 'RECALL_ABIERTO', `el lote ${lot.code} ya tiene un recall abierto`]}, () => c.query(`INSERT INTO inventory_recalls(laboratory_id,id,lot_id,sku_id,reason,severity,opened_by,operation_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8)
        RETURNING ${folio('RC', 'number')} AS folio`, [config.labId, id, lot.id, lot.sku_id, body.reason, body.severity, auth.user_id, key]))).rows[0];
      const h = (await c.query(`INSERT INTO inventory_lot_holds(laboratory_id,id,lot_id,sku_id,warehouse_id,kind,reason,recall_id,created_by,operation_id)
        VALUES($1,$2,$3,$4,NULL,'bloqueo',$5,$6,$7,$8) RETURNING ${folio('RET', 'number')} AS folio`,
      [config.labId, randomUUID(), lot.id, lot.sku_id, `Recall ${r.folio}: ${body.reason.slice(0, 400)}`, id, auth.user_id, key])).rows[0];
      // D3: el lote bloqueado deja de ser utilizable; las reservas que pierden cobertura pasan a faltante.
      await degradarReservas(c, config, {claves: almacenes.map(w => ({sku_id: lot.sku_id, warehouse_id: w.warehouse_id})), motivo: `recall ${r.folio} del lote ${lot.code}`,
        actor: auth.user_id, operation: key});
      // El lote y su lote «en revisión» (270) son el mismo material del proveedor: las órdenes afectadas cuentan los dos.
      const afectadas = (await c.query(`SELECT count(DISTINCT m.order_id)::int AS n FROM stock_movements m JOIN stock_lots l ON (l.laboratory_id,l.id)=(m.laboratory_id,m.lot_id)
        WHERE m.laboratory_id=$1 AND (l.id=$2 OR l.review_of_lot_id=$2) AND m.movement_type IN ('surtido','consumo','devolucion')`, [config.labId, lot.id])).rows[0].n;
      await notify(c, config, {kind: 'inventario.recall', severity: body.severity === 'alta' ? 'critica' : 'advertencia', module: MODULO,
        title: `Recall ${r.folio}: lote ${lot.code} (${lot.sku_code}) bloqueado`, body: `${afectadas} orden(es) con uso del lote. ${body.reason.slice(0, 150)}`,
        entity: 'lote', entityId: lot.id, audience: 'inventario.leer'});
      await audit(c, config, {actor: auth.user_id, operation: key, module: MODULO, entity: 'recall', entityId: id, action: 'recall_iniciado',
        data: {folio: r.folio, lot: lot.code, severity: body.severity, affected_orders: String(afectadas)}});
      return {status: 201, result: {operation_id: key, recall_id: id, folio: r.folio, hold_folio: h.folio, affected_orders: afectadas}};
    },
  });

  command('/api/v1/inventario/recalls/:id/cierre', {
    name: 'cerrarRecall', params: idParam, permissions: GESTIONAR,
    schema: z.strictObject({expected_revision: revision, resolution: z.enum(['liberado', 'baja']), note: shortText(1000),
      reason_code: z.string().regex(/^[a-z0-9][a-z0-9_.-]{0,39}$/).optional()})
      .refine(v => v.resolution !== 'baja' || v.reason_code, 'dar de baja exige el motivo del catálogo de merma'),
    receipt: receiptFrom({operation_id: z.string(), recall_id: z.string(), folio: z.string(), resolution: z.string(), losses: z.array(z.string()), released_holds: z.number()}),
    execute: async ({client: c, auth, key, params, body}) => {
      const r = (await c.query(`SELECT r.id,${folio('RC', 'r.number')} AS folio,r.lot_id,r.sku_id,r.status,r.revision::text AS revision FROM inventory_recalls r
        WHERE r.laboratory_id=$1 AND r.id=$2 FOR UPDATE`, [config.labId, params.id])).rows[0];
      if (!r) fail(404, 'NO_ENCONTRADO');
      if (r.revision !== body.expected_revision) fail(409, 'REVISION_CAMBIO', `el recall cambió (revisión vigente ${r.revision})`);
      if (r.status !== 'abierto') fail(409, 'TRANSICION_INVALIDA', 'el recall ya está cerrado');
      if (body.resolution === 'baja') await codigoCatalogo(c, config, 'motivos_merma', body.reason_code, 'motivo');
      // Se bloquea la clave del artículo en TODOS los almacenes antes de leer saldos: una recepción simultánea del lote a un
      // almacén donde aún no tenía saldo no queda fuera de la baja (observación de la auditoría, §4.1).
      const almacenes = (await c.query('SELECT id FROM warehouses WHERE laboratory_id=$1', [config.labId])).rows;
      await bloquearClaves(c, config, almacenes.map(w => ({sku_id: r.sku_id, warehouse_id: w.id})));
      const saldos = (await c.query(`SELECT b.warehouse_id,w.code,b.on_hand::text AS on_hand FROM stock_balances b JOIN warehouses w ON (w.laboratory_id,w.id)=(b.laboratory_id,b.warehouse_id)
        WHERE b.laboratory_id=$1 AND b.lot_id=$2 ORDER BY b.warehouse_id`, [config.labId, r.lot_id])).rows;
      const perdidas = [];
      if (body.resolution === 'baja') {
        for (const s of saldos) {
          const actual = (await c.query('SELECT on_hand::text AS q,(on_hand>0) AS hay FROM stock_balances WHERE laboratory_id=$1 AND sku_id=$2 AND lot_id=$3 AND warehouse_id=$4',
            [config.labId, r.sku_id, r.lot_id, s.warehouse_id])).rows[0];
          if (!actual?.hay) continue;
          const loss = await registrarPerdida(c, config, {kind: 'baja', lotId: r.lot_id, warehouse: {id: s.warehouse_id, code: s.code}, quantity: actual.q,
            reasonCode: body.reason_code, note: `Baja por recall ${r.folio}: ${body.note.slice(0, 300)}`, recallId: r.id, auth, key});
          perdidas.push(loss.folio);
        }
      }
      const liberadas = (await c.query(`UPDATE inventory_lot_holds SET released_at=clock_timestamp(),released_by=$3,release_reason=$4,release_operation_id=$5
        WHERE laboratory_id=$1 AND recall_id=$2 AND released_at IS NULL`, [config.labId, r.id, auth.user_id, `Cierre de ${r.folio} (${body.resolution}): ${body.note.slice(0, 400)}`, key])).rowCount;
      await c.query(`UPDATE inventory_recalls SET status='cerrado',resolution=$3,resolution_note=$4,closed_by=$5,closed_at=clock_timestamp(),close_operation_id=$6,revision=revision+1
        WHERE laboratory_id=$1 AND id=$2`, [config.labId, r.id, body.resolution, body.note, auth.user_id, key]);
      await audit(c, config, {actor: auth.user_id, operation: key, module: MODULO, entity: 'recall', entityId: r.id, action: 'recall_cerrado',
        data: {folio: r.folio, resolution: body.resolution, losses: perdidas, released_holds: String(liberadas)}});
      return {status: 200, result: {operation_id: key, recall_id: r.id, folio: r.folio, resolution: body.resolution, losses: perdidas, released_holds: liberadas}};
    },
  });

  // Trazabilidad de un lote para el recall: posiciones y usos con netos por orden (sin doble conteo de surtido y consumo).
  read('/api/v1/inventario/recalls/lote/:id', LEER, async (c, req, auth) => {
    const {id} = parse(idParam, req.params);
    if (!(await c.query('SELECT 1 FROM stock_lots WHERE laboratory_id=$1 AND id=$2', [config.labId, id])).rowCount) throw new ApiError(404, 'NO_ENCONTRADO');
    const u = await usosDeLote(c, config, auth, id);
    return {lot_id: id, uses: u.items, summary: u.resumen, patients_visible: verPacientes(auth)};
  });
}
