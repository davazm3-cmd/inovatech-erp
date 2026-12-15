import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, sesion, nuevaApp, cliente, config, ALMACEN_PRINCIPAL} from './helpers.js';
import {loteEnRevision, MARCA_EN_REVISION} from '../src/dominio/inventarios.js';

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
