import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {ApiError} from '../../security.js';
import {parse, uuid} from '../../contracts.js';
import {receiptFrom, revision, shortText, optionalText, fail, audit, notify, isoText, quantity} from '../../comun.js';
import {usuarioSistema} from '../../usuario-sistema.js';
import {MODULO, LEER, folio, bloquearClaves, almacenActivo, compara, insertarMovimiento, ajustesRequeridos, ajustesOpcionales, exigirPiezaEntera} from '../../dominio/inventarios.js';

// Conteos cíclicos. La cantidad del sistema sale del saldo (no se captura). Al contar una línea se guarda el saldo de ese
// momento (book_qty_at_count) y la diferencia es conteo − saldo al contar. Al enviar (David, 2026-12-18):
//  · sin diferencias → aprobado: lo concilia el sistema (decided_by = cuenta «Sistema», usuario-sistema.js), sin movimientos;
//  · con cualquier diferencia → queda en revisión; los ajustes (un movimiento 'ajuste' por línea) se aplican al aprobarlo.
// Aprueba o rechaza siempre una persona distinta de quien contó o envió (409 APROBADOR_DISTINTO), sin interruptor: la
// tolerancia, «requiere aprobación» y «aprueba otra persona» de la política ya no aplican a conteos (antes AUD-09).
const idParam = z.strictObject({id: uuid});
const AJUSTAR = ['inventario.ajustar'];
const countReceipt = receiptFrom({operation_id: z.string(), count_id: z.string(), folio: z.string(), status: z.string(), revision: z.string(),
  adjustments: z.number(), differences: z.number()});

async function cabecera(c, config, id, lock = false) {
  return (await c.query(`SELECT k.id,${folio('CC', 'k.number')} AS folio,k.warehouse_id,k.scope,k.blind,k.status,k.created_by,k.submitted_by,k.revision::text AS revision
    FROM inventory_counts k WHERE k.laboratory_id=$1 AND k.id=$2 ${lock ? 'FOR UPDATE' : ''}`, [config.labId, id])).rows[0];
}

// Líneas con diferencia de un conteo.
async function diferencias(c, config, countId) {
  return (await c.query(`SELECT line,sku_id,lot_id,unit,(counted_qty-book_qty_at_count)::text AS diff
    FROM inventory_count_lines WHERE laboratory_id=$1 AND count_id=$2 AND counted_qty IS NOT NULL AND counted_qty<>book_qty_at_count ORDER BY line`,
  [config.labId, countId])).rows;
}

// Aplica los ajustes de las líneas con diferencia (bajo bloqueo en orden global). Un ajuste negativo que exceda el saldo
// actual (se movió existencia después del conteo) se rechaza: el conteo debe repetirse.
async function aplicarAjustes(c, config, k, auth, key) {
  const lineas = (await c.query(`SELECT line,sku_id,lot_id,unit,(counted_qty-book_qty_at_count)::text AS diff FROM inventory_count_lines
    WHERE laboratory_id=$1 AND count_id=$2 AND counted_qty IS NOT NULL AND counted_qty<>book_qty_at_count AND adjustment_movement_id IS NULL ORDER BY line`, [config.labId, k.id])).rows;
  await bloquearClaves(c, config, lineas.map(l => ({sku_id: l.sku_id, warehouse_id: k.warehouse_id})));
  for (const l of lineas) {
    await exigirPiezaEntera(c, config, {skuId: l.sku_id, lotId: l.lot_id, warehouseId: k.warehouse_id, quantity: l.diff}); // D5: defensa; la captura ya acota la fracción al resto de la unidad abierta
    let mov;
    try {
      mov = await insertarMovimiento(c, config, {type: 'ajuste', sku_id: l.sku_id, lot_id: l.lot_id, warehouse_id: k.warehouse_id, quantity: l.diff, unit: l.unit,
        actor: auth.user_id, operation: key, reason: `conteo ${k.folio} línea ${l.line}`});
    } catch (e) {
      if (e instanceof ApiError && e.code === 'EXISTENCIA_INSUFICIENTE') {
        fail(409, 'AJUSTE_SIN_EXISTENCIA', `${k.folio} línea ${l.line}: el saldo actual ya no admite el ajuste ${l.diff}; repite el conteo`);
      }
      throw e;
    }
    await c.query('UPDATE inventory_count_lines SET adjustment_movement_id=$4,revision=revision+1 WHERE laboratory_id=$1 AND count_id=$2 AND line=$3',
      [config.labId, k.id, l.line, mov.id]);
  }
  return lineas.length;
}

// ¿La persona contó o envió el conteo? «Contó» incluye a quien registró alguna línea aunque otra persona la haya vuelto a
// registrar (bitácora del conteo). Quien participó no lo decide (David, 2026-12-18).
async function participoEnConteo(c, config, k, userId) {
  if (k.submitted_by === userId) return true;
  return (await c.query(`SELECT 1 FROM inventory_count_lines WHERE laboratory_id=$1 AND count_id=$2 AND counted_by=$3
      UNION ALL SELECT 1 FROM audit_entries WHERE laboratory_id=$1 AND entity='conteo' AND entity_id=$2 AND action='conteo_registrado' AND actor_id=$3
      LIMIT 1`, [config.labId, k.id, userId])).rowCount > 0;
}

// Envío: sin diferencias lo concilia el sistema; con cualquier diferencia queda por aprobar (David, 2026-12-18).
async function enviar(c, config, k, auth, key) {
  const pend = (await c.query('SELECT count(*)::int AS n FROM inventory_count_lines WHERE laboratory_id=$1 AND count_id=$2 AND counted_qty IS NULL', [config.labId, k.id])).rows[0].n;
  if (pend) fail(422, 'LINEAS_SIN_CONTEO', `${pend} línea(s) sin conteo físico`);
  const difs = await diferencias(c, config, k.id);
  const status = difs.length ? 'en_revision' : 'aprobado';
  // La conciliación automática queda a nombre de la cuenta del sistema, no de quien contó; la base exige quién decidió un aprobado.
  const sistema = status === 'aprobado' ? await usuarioSistema(c, config.labId) : null;
  if (status === 'aprobado' && !sistema) fail(409, 'CUENTA_SISTEMA_FALTANTE', 'falta la cuenta del sistema (AUD-121): actualiza la instalación');
  const rev = (await c.query(`UPDATE inventory_counts SET status=$3,submitted_by=$4,submitted_at=clock_timestamp(),
      decided_by=$5::uuid,decided_at=CASE WHEN $5::uuid IS NULL THEN NULL ELSE clock_timestamp() END,
      decision_note=$6,revision=revision+1 WHERE laboratory_id=$1 AND id=$2 RETURNING revision::text AS r`,
  [config.labId, k.id, status, auth.user_id, sistema, sistema ? 'Conciliado automáticamente por el sistema: sin diferencias.' : null])).rows[0].r;
  if (status === 'en_revision') {
    // El aviso «por aprobar» no va a quien contó o envió: no lo puede decidir (mismo criterio que participoEnConteo). Los avisos
    // dejan fuera a dos personas como máximo (068): quien envió y otra que contó; si contaron más, el servidor igual les responde 409.
    const participantes = (await c.query(`SELECT counted_by AS u FROM inventory_count_lines WHERE laboratory_id=$1 AND count_id=$2 AND counted_by IS NOT NULL
        UNION SELECT actor_id FROM audit_entries WHERE laboratory_id=$1 AND entity='conteo' AND entity_id=$2 AND action='conteo_registrado'`,
    [config.labId, k.id])).rows.map(r => r.u);
    await notify(c, config, {kind: 'inventario.conteo', severity: 'advertencia', module: MODULO, title: `Conteo ${k.folio} con diferencias por aprobar`,
      body: `${difs.length} línea(s) con diferencia.`, entity: 'conteo', entityId: k.id, audience: 'inventario.ajustar',
      exceptUserIds: [...new Set([auth.user_id, ...participantes])].slice(0, 2)});
  }
  return {status, revision: rev, adjustments: 0, differences: difs.length};
}

export function registrarConteos({read, command, config}) {
  read('/api/v1/inventario/conteos', LEER, async (c, req, auth) => {
    const q = parse(z.strictObject({estado: z.enum(['abierto', 'en_revision', 'aprobado', 'rechazado', 'cancelado']).optional(), scope: z.enum(['almacen', 'articulo', 'lote', 'movil']).optional(),
      mios: z.enum(['0', '1']).optional(), q: z.string().trim().max(100).optional()}), req.query ?? {});
    const items = (await c.query(`SELECT k.id,${folio('CC', 'k.number')} AS folio,k.scope,k.blind,k.status,k.notes,k.revision::text AS revision,
        w.id AS warehouse_id,w.code AS warehouse_code,w.display_name AS warehouse_name,${isoText('k.created_at')} AS created_at,cu.display_name AS created_by,
        ${isoText('k.submitted_at')} AS submitted_at,su.display_name AS submitted_by,${isoText('k.decided_at')} AS decided_at,du.display_name AS decided_by,(du.system_kind IS NOT NULL) AS decided_auto,k.decision_note,
        (SELECT count(*) FROM inventory_count_lines x WHERE x.laboratory_id=k.laboratory_id AND x.count_id=k.id)::int AS lines,
        (SELECT count(*) FROM inventory_count_lines x WHERE x.laboratory_id=k.laboratory_id AND x.count_id=k.id AND x.counted_qty IS NOT NULL)::int AS counted,
        CASE WHEN k.blind AND k.status='abierto' THEN NULL ELSE
          (SELECT count(*) FROM inventory_count_lines x WHERE x.laboratory_id=k.laboratory_id AND x.count_id=k.id AND x.counted_qty<>x.book_qty_at_count)::int END AS differences,
        (SELECT count(*) FROM inventory_count_lines x WHERE x.laboratory_id=k.laboratory_id AND x.count_id=k.id AND x.adjustment_movement_id IS NOT NULL)::int AS adjusted,
        (SELECT count(*) FROM attachments a WHERE a.laboratory_id=k.laboratory_id AND a.entity='conteo' AND a.entity_id=k.id AND a.withdrawn_at IS NULL)::int AS evidence,
        (SELECT json_build_object('sku_code',s.code,'lot_code',l.code,'expected',CASE WHEN k.blind AND k.status='abierto' THEN NULL ELSE x.expected_qty::text END,
          'counted',x.counted_qty::text,'diff',CASE WHEN k.blind AND k.status='abierto' THEN NULL ELSE (x.counted_qty-x.book_qty_at_count)::text END,'unit',x.unit)
          FROM inventory_count_lines x JOIN skus s ON (s.laboratory_id,s.id)=(x.laboratory_id,x.sku_id) JOIN stock_lots l ON (l.laboratory_id,l.id)=(x.laboratory_id,x.lot_id)
          WHERE x.laboratory_id=k.laboratory_id AND x.count_id=k.id ORDER BY x.line LIMIT 1) AS first_line
      FROM inventory_counts k JOIN warehouses w ON (w.laboratory_id,w.id)=(k.laboratory_id,k.warehouse_id) JOIN users cu ON (cu.laboratory_id,cu.id)=(k.laboratory_id,k.created_by)
      LEFT JOIN users su ON (su.laboratory_id,su.id)=(k.laboratory_id,k.submitted_by) LEFT JOIN users du ON (du.laboratory_id,du.id)=(k.laboratory_id,k.decided_by)
      WHERE k.laboratory_id=$1 AND ($2::text IS NULL OR k.status=$2) AND ($3::text IS NULL OR k.scope=$3) AND ($4::boolean IS NOT TRUE OR k.created_by=$5)
        AND ($6::text IS NULL OR ${folio('CC', 'k.number')} ILIKE $6 OR w.code ILIKE $6 OR EXISTS(SELECT 1 FROM inventory_count_lines x JOIN skus s ON (s.laboratory_id,s.id)=(x.laboratory_id,x.sku_id)
          JOIN stock_lots l ON (l.laboratory_id,l.id)=(x.laboratory_id,x.lot_id) WHERE x.laboratory_id=k.laboratory_id AND x.count_id=k.id AND (s.code ILIKE $6 OR s.display_name ILIKE $6 OR l.code ILIKE $6)))
      ORDER BY k.created_at DESC LIMIT 300`, [config.labId, q.estado ?? null, q.scope ?? null, q.mios === '1', auth.user_id, q.q ? `%${q.q}%` : null])).rows;
    const ajustes = await ajustesOpcionales(c, config, 'inventario.conteos');
    return {items, settings: ajustes, configured: !!ajustes};
  });

  read('/api/v1/inventario/conteos/:id', LEER, async (c, req, auth) => {
    const {id} = parse(idParam, req.params);
    const k = (await c.query(`SELECT k.id,${folio('CC', 'k.number')} AS folio,k.scope,k.blind,k.status,k.notes,k.revision::text AS revision,k.created_by AS created_by_id,
        k.submitted_by AS submitted_by_id,w.id AS warehouse_id,w.code AS warehouse_code,w.display_name AS warehouse_name,${isoText('k.created_at')} AS created_at,
        cu.display_name AS created_by,${isoText('k.submitted_at')} AS submitted_at,su.display_name AS submitted_by,${isoText('k.decided_at')} AS decided_at,
        du.display_name AS decided_by,(du.system_kind IS NOT NULL) AS decided_auto,k.decision_note
      FROM inventory_counts k JOIN warehouses w ON (w.laboratory_id,w.id)=(k.laboratory_id,k.warehouse_id) JOIN users cu ON (cu.laboratory_id,cu.id)=(k.laboratory_id,k.created_by)
      LEFT JOIN users su ON (su.laboratory_id,su.id)=(k.laboratory_id,k.submitted_by) LEFT JOIN users du ON (du.laboratory_id,du.id)=(k.laboratory_id,k.decided_by)
      WHERE k.laboratory_id=$1 AND k.id=$2`, [config.labId, id])).rows[0];
    if (!k) throw new ApiError(404, 'NO_ENCONTRADO');
    const oculto = k.blind && k.status === 'abierto';
    const lines = (await c.query(`SELECT x.line,x.sku_id,s.code AS sku_code,s.display_name AS sku_name,x.lot_id,l.code AS lot_code,l.expires_at::text AS expires_at,x.unit,
        ${oculto ? 'NULL::text' : 'x.expected_qty::text'} AS expected_qty,x.counted_qty::text AS counted_qty,${oculto ? 'NULL::text' : 'x.book_qty_at_count::text'} AS book_qty_at_count,
        ${oculto ? 'NULL::text' : '(x.counted_qty-x.book_qty_at_count)::text'} AS diff,${isoText('x.counted_at')} AS counted_at,cu.display_name AS counted_by,x.note,
        x.adjustment_movement_id,x.revision::text AS revision,loc.code AS location_code
      FROM inventory_count_lines x JOIN skus s ON (s.laboratory_id,s.id)=(x.laboratory_id,x.sku_id) JOIN stock_lots l ON (l.laboratory_id,l.id)=(x.laboratory_id,x.lot_id)
      LEFT JOIN users cu ON (cu.laboratory_id,cu.id)=(x.laboratory_id,x.counted_by)
      LEFT JOIN inventory_lot_locations ll ON (ll.laboratory_id,ll.lot_id,ll.warehouse_id)=(x.laboratory_id,x.lot_id,x.warehouse_id)
      LEFT JOIN inventory_locations loc ON (loc.laboratory_id,loc.id)=(ll.laboratory_id,ll.location_id)
      WHERE x.laboratory_id=$1 AND x.count_id=$2 ORDER BY x.line`, [config.labId, id])).rows;
    const ajustes = await ajustesOpcionales(c, config, 'inventario.conteos');
    // Solo para la pantalla: si quien mira contó o envió el conteo en revisión, no ve «Aprobar» ni «Rechazar» (el servidor lo exige igual).
    const decide_otra_persona = k.status === 'en_revision' && await participoEnConteo(c, config, {id: k.id, submitted_by: k.submitted_by_id}, auth.user_id);
    return {...k, blind_hidden: oculto, lines, settings: ajustes, decide_otra_persona};
  });

  command('/api/v1/inventario/conteos', {
    name: 'crearConteo', permissions: AJUSTAR,
    schema: z.strictObject({warehouse_id: uuid, scope: z.enum(['almacen', 'articulo', 'lote']), sku_id: uuid.optional(), lot_id: uuid.optional(), notes: optionalText(1000)})
      .refine(v => (v.scope === 'articulo') === !!v.sku_id && (v.scope === 'lote') === !!v.lot_id, 'el alcance exige su artículo o su lote'),
    receipt: countReceipt,
    execute: async ({client: c, auth, key, body}) => {
      const ajustes = await ajustesRequeridos(c, config, 'inventario.conteos');
      const w = await almacenActivo(c, config, body.warehouse_id);
      let posiciones;
      if (body.scope === 'lote') {
        const lot = (await c.query(`SELECT l.id AS lot_id,l.sku_id,s.unit,coalesce(b.on_hand,0)::text AS on_hand FROM stock_lots l JOIN skus s ON (s.laboratory_id,s.id)=(l.laboratory_id,l.sku_id)
          LEFT JOIN stock_balances b ON (b.laboratory_id,b.sku_id,b.lot_id,b.warehouse_id)=(l.laboratory_id,l.sku_id,l.id,$3) WHERE l.laboratory_id=$1 AND l.id=$2`,
        [config.labId, body.lot_id, w.id])).rows[0];
        if (!lot) fail(422, 'DATOS_INVALIDOS', 'lote inexistente');
        posiciones = [lot];
      } else {
        posiciones = (await c.query(`SELECT b.lot_id,b.sku_id,s.unit,b.on_hand::text AS on_hand FROM stock_balances b JOIN skus s ON (s.laboratory_id,s.id)=(b.laboratory_id,b.sku_id)
          JOIN stock_lots l ON (l.laboratory_id,l.id)=(b.laboratory_id,b.lot_id) WHERE b.laboratory_id=$1 AND b.warehouse_id=$2 AND b.on_hand>0
          AND ($3::uuid IS NULL OR b.sku_id=$3) ORDER BY s.code,l.expires_at NULLS LAST,l.code`, [config.labId, w.id, body.sku_id ?? null])).rows;
      }
      if (!posiciones.length) fail(422, 'SIN_POSICIONES', 'no hay existencias que contar con ese alcance');
      await bloquearClaves(c, config, posiciones.map(p => ({sku_id: p.sku_id, warehouse_id: w.id})));
      const enCurso = (await c.query(`SELECT ${folio('CC', 'k.number')} AS folio FROM inventory_count_lines x JOIN inventory_counts k ON (k.laboratory_id,k.id)=(x.laboratory_id,x.count_id)
        WHERE x.laboratory_id=$1 AND x.warehouse_id=$2 AND x.lot_id=ANY($3::uuid[]) AND k.status IN ('abierto','en_revision') LIMIT 1`,
      [config.labId, w.id, posiciones.map(p => p.lot_id)])).rows[0];
      if (enCurso) fail(409, 'CONTEO_EN_CURSO', `hay un conteo en curso (${enCurso.folio}) sobre alguna de esas posiciones`);
      const id = randomUUID();
      const k = (await c.query(`INSERT INTO inventory_counts(laboratory_id,id,warehouse_id,scope,blind,notes,created_by,operation_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8)
        RETURNING ${folio('CC', 'number')} AS folio,revision::text AS revision`, [config.labId, id, w.id, body.scope, ajustes.conteo_ciego, body.notes, auth.user_id, key])).rows[0];
      let line = 0;
      for (const p of posiciones) {
        const saldo = (await c.query('SELECT coalesce((SELECT on_hand FROM stock_balances WHERE laboratory_id=$1 AND sku_id=$2 AND lot_id=$3 AND warehouse_id=$4),0)::text AS q',
          [config.labId, p.sku_id, p.lot_id, w.id])).rows[0].q;
        await c.query(`INSERT INTO inventory_count_lines(laboratory_id,count_id,line,warehouse_id,sku_id,lot_id,unit,expected_qty) VALUES($1,$2,$3,$4,$5,$6,$7,$8::numeric)`,
          [config.labId, id, line += 1, w.id, p.sku_id, p.lot_id, p.unit, saldo]);
      }
      await audit(c, config, {actor: auth.user_id, operation: key, module: MODULO, entity: 'conteo', entityId: id, action: 'conteo_creado',
        data: {folio: k.folio, warehouse: w.code, scope: body.scope, lines: String(line)}});
      return {status: 201, result: {operation_id: key, count_id: id, folio: k.folio, status: 'abierto', revision: k.revision, adjustments: 0, differences: 0}};
    },
  });

  command('/api/v1/inventario/conteos/:id/lineas', {
    name: 'registrarConteo', params: idParam, permissions: AJUSTAR,
    schema: z.strictObject({expected_revision: revision, lines: z.array(z.strictObject({line: z.number().int().min(1).max(100000), counted_qty: quantity, note: optionalText(500)}))
      .min(1).max(500)}).refine(v => new Set(v.lines.map(l => l.line)).size === v.lines.length, 'línea repetida'),
    receipt: countReceipt,
    execute: async ({client: c, auth, key, params, body}) => {
      const k = await cabecera(c, config, params.id, true);
      if (!k) fail(404, 'NO_ENCONTRADO');
      if (k.revision !== body.expected_revision) fail(409, 'REVISION_CAMBIO', `el conteo cambió (revisión vigente ${k.revision})`);
      if (k.status !== 'abierto') fail(409, 'CONTEO_CERRADO', `el conteo ${k.folio} está ${k.status}`);
      const lineas = (await c.query('SELECT line,sku_id,lot_id FROM inventory_count_lines WHERE laboratory_id=$1 AND count_id=$2 AND line=ANY($3::int[])',
        [config.labId, k.id, body.lines.map(l => l.line)])).rows;
      if (lineas.length !== body.lines.length) fail(422, 'DATOS_INVALIDOS', 'línea inexistente en el conteo');
      await bloquearClaves(c, config, lineas.map(l => ({sku_id: l.sku_id, warehouse_id: k.warehouse_id})));
      for (const l of body.lines) {
        const x = lineas.find(y => y.line === l.line);
        await exigirPiezaEntera(c, config, {skuId: x.sku_id, lotId: x.lot_id, warehouseId: k.warehouse_id, quantity: l.counted_qty}); // D5
        await c.query(`UPDATE inventory_count_lines SET counted_qty=$4::numeric,book_qty_at_count=coalesce((SELECT on_hand FROM stock_balances WHERE laboratory_id=$1
            AND sku_id=$5 AND lot_id=$6 AND warehouse_id=$7),0),counted_by=$8,counted_at=clock_timestamp(),note=$9,revision=revision+1
          WHERE laboratory_id=$1 AND count_id=$2 AND line=$3`, [config.labId, k.id, l.line, l.counted_qty, x.sku_id, x.lot_id, k.warehouse_id, auth.user_id, l.note]);
      }
      const rev = (await c.query('UPDATE inventory_counts SET revision=revision+1 WHERE laboratory_id=$1 AND id=$2 RETURNING revision::text AS r', [config.labId, k.id])).rows[0].r;
      await audit(c, config, {actor: auth.user_id, operation: key, module: MODULO, entity: 'conteo', entityId: k.id, action: 'conteo_registrado',
        data: {folio: k.folio, lines: body.lines.map(l => ({line: String(l.line), counted: l.counted_qty}))}});
      return {status: 200, result: {operation_id: key, count_id: k.id, folio: k.folio, status: k.status, revision: rev, adjustments: 0, differences: 0}};
    },
  });

  command('/api/v1/inventario/conteos/:id/envio', {
    name: 'enviarConteo', params: idParam, permissions: AJUSTAR,
    schema: z.strictObject({expected_revision: revision}),
    receipt: countReceipt,
    execute: async ({client: c, auth, key, params, body}) => {
      const k = await cabecera(c, config, params.id, true);
      if (!k) fail(404, 'NO_ENCONTRADO');
      if (k.revision !== body.expected_revision) fail(409, 'REVISION_CAMBIO', `el conteo cambió (revisión vigente ${k.revision})`);
      if (k.status !== 'abierto') fail(409, 'CONTEO_CERRADO', `el conteo ${k.folio} está ${k.status}`);
      const r = await enviar(c, config, k, auth, key);
      await audit(c, config, {actor: auth.user_id, operation: key, module: MODULO, entity: 'conteo', entityId: k.id, action: 'conteo_enviado',
        data: {folio: k.folio, status: r.status, differences: String(r.differences), adjustments: String(r.adjustments)}});
      return {status: 200, result: {operation_id: key, count_id: k.id, folio: k.folio, ...r}};
    },
  });

  command('/api/v1/inventario/conteos/:id/decision', {
    name: 'decidirConteo', params: idParam, permissions: AJUSTAR,
    schema: z.strictObject({expected_revision: revision, decision: z.enum(['aprobar', 'rechazar']), note: shortText(1000)}),
    receipt: countReceipt,
    execute: async ({client: c, auth, key, params, body}) => {
      const k = await cabecera(c, config, params.id, true);
      if (!k) fail(404, 'NO_ENCONTRADO');
      if (k.revision !== body.expected_revision) fail(409, 'REVISION_CAMBIO', `el conteo cambió (revisión vigente ${k.revision})`);
      if (k.status !== 'en_revision') fail(409, 'TRANSICION_INVALIDA', `el conteo ${k.folio} está ${k.status}`);
      // Decide una persona distinta de quien contó o envió, siempre (David, 2026-12-18): no hay interruptor que lo apague.
      if (await participoEnConteo(c, config, k, auth.user_id)) fail(409, 'APROBADOR_DISTINTO', 'decide una persona distinta de quien contó o envió el conteo');
      let aplicados = 0;
      if (body.decision === 'aprobar') aplicados = await aplicarAjustes(c, config, k, auth, key);
      const status = body.decision === 'aprobar' ? 'aprobado' : 'rechazado';
      const rev = (await c.query(`UPDATE inventory_counts SET status=$3,decided_by=$4,decided_at=clock_timestamp(),decision_note=$5,revision=revision+1
        WHERE laboratory_id=$1 AND id=$2 RETURNING revision::text AS r`, [config.labId, k.id, status, auth.user_id, body.note])).rows[0].r;
      const difs = (await diferencias(c, config, k.id)).length;
      await audit(c, config, {actor: auth.user_id, operation: key, module: MODULO, entity: 'conteo', entityId: k.id, action: `conteo_${status}`,
        data: {folio: k.folio, adjustments: String(aplicados), note: body.note}});
      return {status: 200, result: {operation_id: key, count_id: k.id, folio: k.folio, status, revision: rev, adjustments: aplicados, differences: difs}};
    },
  });

  command('/api/v1/inventario/conteos/:id/cancelacion', {
    name: 'cancelarConteo', params: idParam, permissions: AJUSTAR,
    schema: z.strictObject({expected_revision: revision, reason: shortText(1000)}),
    receipt: countReceipt,
    execute: async ({client: c, auth, key, params, body}) => {
      const k = await cabecera(c, config, params.id, true);
      if (!k) fail(404, 'NO_ENCONTRADO');
      if (k.revision !== body.expected_revision) fail(409, 'REVISION_CAMBIO', `el conteo cambió (revisión vigente ${k.revision})`);
      if (k.status !== 'abierto') fail(409, 'TRANSICION_INVALIDA', `solo se cancela un conteo abierto (está ${k.status})`);
      const rev = (await c.query(`UPDATE inventory_counts SET status='cancelado',decided_by=$3,decided_at=clock_timestamp(),decision_note=$4,revision=revision+1
        WHERE laboratory_id=$1 AND id=$2 RETURNING revision::text AS r`, [config.labId, k.id, auth.user_id, body.reason])).rows[0].r;
      await audit(c, config, {actor: auth.user_id, operation: key, module: MODULO, entity: 'conteo', entityId: k.id, action: 'conteo_cancelado', data: {folio: k.folio, reason: body.reason}});
      return {status: 200, result: {operation_id: key, count_id: k.id, folio: k.folio, status: 'cancelado', revision: rev, adjustments: 0, differences: 0}};
    },
  });

  // Almacén móvil: conteo rápido de un lote (código capturado a mano) que se registra y envía en un solo paso. Con «Conteo
  // ciego» se guarda como ciego; como se envía en el mismo paso, el resultado (esperado y diferencia) se ve después de contar.
  command('/api/v1/inventario/conteos/movil', {
    name: 'conteoMovil', permissions: AJUSTAR,
    schema: z.strictObject({lot_id: uuid, warehouse_id: uuid, counted_qty: quantity, note: optionalText(500)}),
    receipt: countReceipt,
    execute: async ({client: c, auth, key, body}) => {
      const ajustes = await ajustesRequeridos(c, config, 'inventario.conteos');
      const w = await almacenActivo(c, config, body.warehouse_id);
      const lot = (await c.query('SELECT l.id,l.sku_id,s.unit FROM stock_lots l JOIN skus s ON (s.laboratory_id,s.id)=(l.laboratory_id,l.sku_id) WHERE l.laboratory_id=$1 AND l.id=$2',
        [config.labId, body.lot_id])).rows[0];
      if (!lot) fail(422, 'DATOS_INVALIDOS', 'lote inexistente');
      await exigirPiezaEntera(c, config, {skuId: lot.sku_id, lotId: lot.id, warehouseId: body.warehouse_id, quantity: body.counted_qty}); // D5
      await bloquearClaves(c, config, [{sku_id: lot.sku_id, warehouse_id: w.id}]);
      const enCurso = (await c.query(`SELECT ${folio('CC', 'k.number')} AS folio FROM inventory_count_lines x JOIN inventory_counts k ON (k.laboratory_id,k.id)=(x.laboratory_id,x.count_id)
        WHERE x.laboratory_id=$1 AND x.warehouse_id=$2 AND x.lot_id=$3 AND k.status IN ('abierto','en_revision') LIMIT 1`, [config.labId, w.id, lot.id])).rows[0];
      if (enCurso) fail(409, 'CONTEO_EN_CURSO', `hay un conteo en curso (${enCurso.folio}) sobre esa posición`);
      const saldo = (await c.query('SELECT coalesce((SELECT on_hand FROM stock_balances WHERE laboratory_id=$1 AND sku_id=$2 AND lot_id=$3 AND warehouse_id=$4),0)::text AS q',
        [config.labId, lot.sku_id, lot.id, w.id])).rows[0].q;
      const id = randomUUID();
      // INV-11 (David, 2026-10-06): el conteo móvil sigue el ajuste «Conteo ciego», como el de Inventarios.
      const k = (await c.query(`INSERT INTO inventory_counts(laboratory_id,id,warehouse_id,scope,blind,notes,created_by,operation_id) VALUES($1,$2,$3,'movil',$7,$4,$5,$6)
        RETURNING ${folio('CC', 'number')} AS folio`, [config.labId, id, w.id, body.note, auth.user_id, key, ajustes.conteo_ciego])).rows[0];
      await c.query(`INSERT INTO inventory_count_lines(laboratory_id,count_id,line,warehouse_id,sku_id,lot_id,unit,expected_qty,counted_qty,book_qty_at_count,counted_by,counted_at,note)
        VALUES($1,$2,1,$3,$4,$5,$6,$7::numeric,$8::numeric,$7::numeric,$9,clock_timestamp(),$10)`, [config.labId, id, w.id, lot.sku_id, lot.id, lot.unit, saldo, body.counted_qty, auth.user_id, body.note]);
      const r = await enviar(c, config, {id, folio: k.folio, warehouse_id: w.id}, auth, key);
      await audit(c, config, {actor: auth.user_id, operation: key, module: MODULO, entity: 'conteo', entityId: id, action: 'conteo_movil',
        data: {folio: k.folio, lot_id: lot.id, warehouse: w.code, counted: body.counted_qty, system: saldo, status: r.status}});
      return {status: 201, result: {operation_id: key, count_id: id, folio: k.folio, ...r}};
    },
  });
}

void compara;
