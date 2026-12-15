import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, sesion, nuevaApp, cliente, config, ALMACEN_PRINCIPAL} from './helpers.js';
import {loteEnRevision, MARCA_EN_REVISION} from '../src/dominio/inventarios.js';
import {poolRuntime} from '../src/conexiones.js';

// Cuarentena por lote en la Bodega única (270; David, 2026-12-14 y 2026-12-15; PEND-15-020): lo dañado entra como un lote propio
// «en revisión» del lote original. Sobre PostgreSQL real con datos sintéticos.
let app, http;
const S = {};
const lab = config.labId;
const sufijo = randomUUID().slice(0, 6).toUpperCase();
let seq = 0;
const codigo = p => `${p}-${sufijo}-${++seq}`;

before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  S.almacen = await sesion('almacen');
});
after(async () => {await app.close(); await owner.end();});

async function loteRecibido() {
  const a = await http.post(S.almacen, '/api/v1/inventario/articulos', {code: codigo('CL'), name: `Cuarentena por lote ${sufijo} · SINTÉTICO`, unit: 'unidad'});
  assert.equal(a.status, 201, JSON.stringify(a.body));
  const expira = (await owner.query("SELECT ((clock_timestamp() AT TIME ZONE 'America/Mexico_City')::date+365)::text AS d")).rows[0].d;
  const r = await http.post(S.almacen, '/api/v1/inventario/recepciones', {contract_version: '1', warehouse_id: ALMACEN_PRINCIPAL, reference: `PRUEBA ${sufijo}`,
    lines: [{sku_id: a.body.sku_id, new_lot: {code: codigo('L'), expires_at: expira}, quantity: '5'}]});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body.lines[0].lot_id;
}

test('el lote en revisión es uno por lote original, conserva código y caducidad, y nunca apunta a otro lote en revisión', async () => {
  const original = await loteRecibido();
  const o = (await owner.query('SELECT code,expires_at,sku_id FROM stock_lots WHERE laboratory_id=$1 AND id=$2', [lab, original])).rows[0];
  const r1 = await loteEnRevision(owner, config, original);
  assert.equal(r1.review_of_lot_id, original);
  assert.equal(r1.code, `${o.code}${MARCA_EN_REVISION}`);
  assert.equal(String(r1.expires_at), String(o.expires_at));
  const r2 = await loteEnRevision(owner, config, original);
  assert.equal(r2.id, r1.id, 'el mismo lote en revisión, sin duplicar');
  assert.equal((await loteEnRevision(owner, config, r1.id)).id, r1.id, 'un lote en revisión es su propio lote en revisión');
  await assert.rejects(owner.query('INSERT INTO stock_lots(laboratory_id,id,sku_id,code,expires_at,review_of_lot_id) VALUES($1,$2,$3,$4,$5,$6)',
    [lab, randomUUID(), o.sku_id, codigo('X'), o.expires_at, original]), /stock_lots_review_of_unico/);
  await assert.rejects(owner.query('INSERT INTO stock_lots(laboratory_id,id,sku_id,code,expires_at,review_of_lot_id) VALUES($1,$2,$3,$4,$5,$6)',
    [lab, randomUUID(), o.sku_id, codigo('X'), o.expires_at, r1.id]), /a review lot points to an ordinary lot/);
});

test('la evaluación apta acepta el regreso al lote original en lugar del traspaso', async () => {
  const c = (await owner.query(`SELECT conname FROM pg_constraint WHERE conrelid='public.inventory_material_evaluations'::regclass
    AND conname IN ('inventory_material_evaluations_apto_sale','inventory_material_evaluations_release_pair','inventory_material_evaluations_release_or_transfer')
    ORDER BY 1`)).rows.map(x => x.conname);
  assert.deepEqual(c, ['inventory_material_evaluations_apto_sale', 'inventory_material_evaluations_release_or_transfer', 'inventory_material_evaluations_release_pair']);
  const vieja = (await owner.query(`SELECT count(*)::int AS n FROM pg_constraint WHERE conrelid='public.inventory_material_evaluations'::regclass
    AND pg_get_constraintdef(oid) LIKE '%= (transfer_id IS NOT NULL)))'`)).rows[0].n;
  assert.equal(vieja, 0, 'ya no exige el traspaso');
});

test('bodega única (270): los almacenes que no son la Bodega se desactivan aunque tengan existencia (se desecha) y sin Bodega activa no se toca nada', async () => {
  const c = await owner.connect();
  try {
    await c.query('BEGIN');
    // Solo los almacenes de esta prueba cuentan: el resto de los no predeterminados se apaga dentro de la transacción (ROLLBACK al final).
    const nuevo = async (code) => (await c.query(`INSERT INTO warehouses(laboratory_id,id,code,display_name) VALUES($1,gen_random_uuid(),$2,'Heredado · SINTÉTICO') RETURNING id`,
      [lab, code])).rows[0].id;
    const vacio = await nuevo(codigo('HV')), conSaldo = await nuevo(codigo('HS'));
    await c.query('UPDATE warehouses SET active=false WHERE laboratory_id=$1 AND active AND NOT is_default AND id<>ALL($2::uuid[])', [lab, [vacio, conSaldo]]);
    const sku = (await c.query("SELECT id,unit FROM skus WHERE laboratory_id=$1 AND active ORDER BY code LIMIT 1", [lab])).rows[0];
    const lote = (await c.query("INSERT INTO stock_lots(laboratory_id,id,sku_id,code,expires_at) VALUES($1,gen_random_uuid(),$2,$3,'2099-12-31') RETURNING id", [lab, sku.id, codigo('LH')])).rows[0].id;
    // Los movimientos exigen una operación registrada de su actor: se reutiliza una de la semilla (todo se deshace al final).
    const op = (await c.query("SELECT actor_id,operation_id FROM operations WHERE laboratory_id=$1 ORDER BY operation_id LIMIT 1", [lab])).rows[0];
    await c.query(`INSERT INTO stock_movements(laboratory_id,id,sku_id,lot_id,warehouse_id,movement_type,quantity,unit,actor_id,operation_id,reason,created_at)
      VALUES($1,gen_random_uuid(),$2,$3,$4,'ajuste',2,$5,$6,$7,'Existencia heredada (prueba)',clock_timestamp())`, [lab, sku.id, lote, conSaldo, sku.unit, op.actor_id, op.operation_id]);
    const activos = async () => (await c.query('SELECT code FROM warehouses WHERE laboratory_id=$1 AND active AND NOT is_default ORDER BY code', [lab])).rows.map(r => r.code);
    // David (2026-12-15): no se detiene por la existencia; se desecha con el almacén y el aviso nombra solo al que la tenía.
    const avisos = [];
    c.on('notice', (n) => avisos.push(n.message));
    assert.equal((await c.query('SELECT public.inventory_retire_legacy_warehouses($1) AS n', [lab])).rows[0].n, 2);
    c.removeAllListeners('notice');
    assert.deepEqual(await activos(), []);
    const desecho = avisos.find(m => m.includes('se desechan'));
    assert.ok(desecho && desecho.includes('HS-') && !desecho.includes('HV-'), JSON.stringify(avisos));
    assert.ok(avisos.some(m => m.includes('desactivados') && m.includes('HS-') && m.includes('HV-')), JSON.stringify(avisos));
    // Sin Bodega activa no desactiva nada.
    await c.query('SAVEPOINT s');
    await c.query('UPDATE warehouses SET active=true WHERE laboratory_id=$1 AND id=ANY($2::uuid[])', [lab, [vacio, conSaldo]]);
    await c.query('UPDATE warehouses SET is_default=false WHERE laboratory_id=$1 AND is_default', [lab]); // una Bodega es siempre activa (CHECK): sin predeterminado
    await assert.rejects(c.query('SELECT public.inventory_retire_legacy_warehouses($1)', [lab]), /BODEGA_UNICA: el laboratorio no tiene Bodega/);
    await c.query('ROLLBACK TO SAVEPOINT s');
    assert.equal((await c.query('SELECT active FROM warehouses WHERE laboratory_id=$1 AND is_default', [lab])).rows[0].active, true);
  } finally {await c.query('ROLLBACK'); c.release();}
  // El runtime no la puede llamar.
  const runtime = poolRuntime(config, {max: 1});
  try {await assert.rejects(runtime.query('SELECT public.inventory_retire_legacy_warehouses($1)', [lab]), /permission denied/);}
  finally {await runtime.end();}
});
