import {randomUUID} from 'node:crypto';
import {fail, notify} from '../comun.js';
import {bloquearClaves} from './inventarios.js';
import {bloquearCustodias, anotar, moverCustodia} from './custodia.js';

// Reemplazo de la demanda de material de trabajos ya enviados. Lo usan la corrección de una orden devuelta
// (correccion-ordenes.js) y la actualización de una aceptación de Captura (D-CAP-79, decisión de David del 2026-10-21:
// ambas rutas con el mismo mecanismo).
// - Las reservas pendientes de los trabajos afectados se cancelan con su acción registrada. Con la demanda anterior aún sin
//   procesar no se cambia nada (409 DEMANDA_PENDIENTE), salvo en el retiro: ahí no hay demanda nueva y el despachador ya
//   omite los trabajos retirados (H-13, inventory.js), así que la demanda pendiente se queda congelada sin reservar.
// - Material ya entregado (política aprobada el 2026-10-04, migración 040): queda «por resolver» por entrega y cantidad
//   (conservar, consumido, perdido o devolución, en Inventarios). La demanda nueva que ese material aún cubre no se reserva
//   otra vez (cobertura provisional). Nada se consume, restituye ni cobra por este cambio.

// Cancela las reservas pendientes de `afectados` ([{id, motivo}]) y bloquea su custodia, en el orden de bloqueo de
// Inventarios (custodias → coberturas → claves → reservas). Devuelve cuántas canceló y la custodia bloqueada.
export async function liberarDemanda(c, config, auth, key, {orderId, folio, accion, afectados, reemplaza = true}) {
  if (!afectados.length) return {canceladas: 0, custodia: []};
  const ids = afectados.map(x => x.id);
  const pendiente = reemplaza && (await c.query(`SELECT 1 FROM business_events e WHERE e.laboratory_id=$1 AND e.order_id=$2 AND e.type='orden_enviada' AND e.published_at IS NULL
    AND EXISTS(SELECT 1 FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(e.content->'work_ids')='array' THEN e.content->'work_ids' ELSE '[]'::jsonb END) w
      WHERE w=ANY($3::text[])) LIMIT 1`, [config.labId, orderId, ids])).rowCount;
  if (pendiente) fail(409, 'DEMANDA_PENDIENTE', 'Inventarios aún no procesa la demanda de material de esta orden (en curso o en cuarentena)');
  const custodia = await bloquearCustodias(c, config, ids);
  await c.query('SELECT 1 FROM inventory_work_material_coverage WHERE laboratory_id=$1 AND work_id=ANY($2::uuid[]) ORDER BY work_id,sku_id FOR UPDATE', [config.labId, ids]);
  const claves = (await c.query(`SELECT sku_id,warehouse_id FROM stock_reservations WHERE laboratory_id=$1 AND work_id=ANY($2::uuid[])
    AND status IN ('reservada','faltante')`, [config.labId, ids])).rows;
  await bloquearClaves(c, config, claves);
  const reservas = (await c.query(`SELECT r.id,r.work_id,r.status,w.position FROM stock_reservations r
    JOIN works w ON (w.laboratory_id,w.id)=(r.laboratory_id,r.work_id)
    WHERE r.laboratory_id=$1 AND r.work_id=ANY($2::uuid[]) AND r.status IN ('reservada','faltante') ORDER BY r.id FOR UPDATE OF r`, [config.labId, ids])).rows;
  const motivo = new Map(afectados.map(x => [x.id, x.motivo]));
  for (const r of reservas) {
    await c.query("UPDATE stock_reservations SET status='cancelada' WHERE laboratory_id=$1 AND id=$2", [config.labId, r.id]);
    await c.query(`INSERT INTO inventory_reservation_actions(laboratory_id,id,reservation_id,action,previous_status,reason,actor_id,operation_id)
      VALUES($1,$2,$3,'cancelada',$4,$5,$6,$7)`, [config.labId, randomUUID(), r.id, r.status,
      `${accion} de la orden ${folio} (trabajo ${r.position}): ${motivo.get(r.work_id)}`, auth.user_id, key]);
  }
  return {canceladas: reservas.length, custodia};
}

// Material ya entregado a los afectados ([{id, motivo, position, work_revision, retirado}]; `work_revision` es la versión
// vigente después del cambio): todo lo que sigue con el trabajo pasa a «por resolver». De la demanda nueva, la parte que
// ese material aún cubre es cobertura provisional y no se reserva otra vez; el resto se reserva. Un retirado no tiene
// demanda: todo su material es sobrante.
export async function materialAfectado(c, config, auth, key, {afectados, demand, custodia, folio, reason}) {
  const porReservar = new Map(), cubierto = new Map(), pendiente = [];
  for (const {id, motivo, position, work_revision: rev, retirado} of afectados) {
    const filas = custodia.filter(r => r.work_id === id);
    const coberturas = (await c.query('SELECT sku_id FROM inventory_work_material_coverage WHERE laboratory_id=$1 AND work_id=$2', [config.labId, id])).rows;
    if (!filas.length && !coberturas.length) continue;
    const pedida = new Map(retirado ? [] : (demand.find(d => d.work_id === id)?.lines ?? []).map(l => [l.sku_id, l]));
    for (const r of filas) {
      if (r.assigned === '0.0000') continue;
      await anotar(c, config, {delivery: r.delivery_movement_id, kind: 'por_resolver', quantity: r.assigned, cause: retirado ? 'retiro' : 'correccion',
        workRevision: rev, note: `Orden ${folio}: ${motivo} · ${reason}`, auth, key});
      await moverCustodia(c, config, r.delivery_movement_id, {assigned: `-${r.assigned}`, pending: r.assigned});
    }
    const porArticulo = (await c.query(`SELECT k.sku_id,s.code AS sku_code,s.unit,sum(k.pending)::numeric(14,4)::text AS pendiente FROM inventory_delivery_custody k
      JOIN skus s ON (s.laboratory_id,s.id)=(k.laboratory_id,k.sku_id) WHERE k.laboratory_id=$1 AND k.work_id=$2 GROUP BY k.sku_id,s.code,s.unit ORDER BY k.sku_id`,
    [config.labId, id])).rows;
    const skus = [...new Set([...porArticulo.map(x => x.sku_id), ...coberturas.map(x => x.sku_id)])].sort();
    for (const sku of skus) {
      const a = porArticulo.find(x => x.sku_id === sku);
      const d = pedida.get(sku);
      const q = (await c.query(`SELECT least($1::numeric,$2::numeric)::numeric(14,4)::text AS p,($2::numeric-least($1::numeric,$2::numeric))::numeric(14,4)::text AS n,
        ($2::numeric-least($1::numeric,$2::numeric))>0 AS reservar,$2::numeric(14,4)::text AS d`, [a?.pendiente ?? '0', d?.quantity ?? '0'])).rows[0];
      await c.query(`INSERT INTO inventory_work_material_coverage(laboratory_id,work_id,sku_id,order_id,work_revision,demand,provisional)
        SELECT $1,$2,$3,w.order_id,$4,$5::numeric,$6::numeric FROM works w WHERE w.laboratory_id=$1 AND w.id=$2
        ON CONFLICT (laboratory_id,work_id,sku_id) DO UPDATE SET work_revision=EXCLUDED.work_revision,demand=EXCLUDED.demand,provisional=EXCLUDED.provisional,
          revision=inventory_work_material_coverage.revision+1,updated_at=clock_timestamp()`, [config.labId, id, sku, rev, q.d, q.p]);
      if (d) porReservar.set(`${id}|${sku}`, q.reservar ? q.n : null);
      if (q.p !== '0.0000') cubierto.set(id, [...(cubierto.get(id) ?? []), {sku_id: sku, sku_code: d?.sku_code ?? a.sku_code, quantity: q.p}]);
      if (a && a.pendiente !== '0.0000') pendiente.push({work_id: id, position, sku_code: a.sku_code, quantity: a.pendiente, unit: a.unit, covered: q.p});
    }
  }
  return {porReservar, cubierto, pendiente};
}

// Demanda que lleva el evento orden_enviada nuevo: `lines` es lo que se reserva; `material_coverage`, la parte que cubre
// material entregado por resolver (informativa: el despachador no la reserva). Juntas son la demanda nueva del trabajo.
export function demandaPorReservar(demand, material) {
  const ajustada = (d, l) => (material.porReservar.has(`${d.work_id}|${l.sku_id}`) ? material.porReservar.get(`${d.work_id}|${l.sku_id}`) : l.quantity);
  return demand.map(d => {
    const cubiertas = (material.cubierto.get(d.work_id) ?? []).map(cv => {
      const l = d.lines.find(x => x.sku_id === cv.sku_id);
      return {sku_id: cv.sku_id, sku_code: cv.sku_code, quantity: cv.quantity, unit: l.unit, per_unit: l.per_unit, route_node: l.route_node};
    });
    return {...d, lines: d.lines.map(l => ({...l, quantity: ajustada(d, l)})).filter(l => l.quantity !== null),
      ...(cubiertas.length ? {material_coverage: cubiertas} : {})};
  });
}

export async function avisarMaterialPendiente(c, config, {orderId, folio, pendiente}) {
  if (!pendiente.length) return;
  await notify(c, config, {kind: 'inventario.material_por_resolver', module: 'inventarios', title: `Material entregado por resolver · ${folio}`,
    body: pendiente.map(m => `trabajo ${m.position}: ${m.quantity} ${m.unit} de ${m.sku_code}`).join(', ').slice(0, 200),
    entity: 'orden', entityId: orderId, audience: 'inventario.surtir'});
}
