import {test, after} from 'node:test';
import assert from 'node:assert/strict';
import {owner, config} from './helpers.js';
import pg from 'pg';
after(async () => {await owner.end();});

test('la agregación por conjuntos coincide exactamente con D20 canónico, incluso para revisiones anteriores', async () => {
  const rows = (await owner.query('SELECT * FROM inventory_material_lines($1,NULL) ORDER BY work_id,sku_id', [config.labId])).rows;
  assert.ok(rows.length > 0);
  for (const {work_id, sku_id, ...actual} of rows) {
    const expected = (await owner.query('SELECT * FROM inventory_material_line($1,$2,$3)', [config.labId, work_id, sku_id])).rows[0];
    assert.deepEqual(actual, expected, `${work_id}/${sku_id}`);
  }
  const id = rows[0].work_id;
  const filtered = (await owner.query('SELECT * FROM inventory_material_lines($1,$2::uuid[]) ORDER BY work_id,sku_id', [config.labId, [id]])).rows;
  assert.deepEqual(filtered, rows.filter(r => r.work_id === id));
});

test('el runtime ejecuta la función sin concesiones a PUBLIC y conserva el filtro por laboratorio', async () => {
  const privileges = (await owner.query(`SELECT a.privilege_type FROM pg_proc p,
    LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
    WHERE p.oid='public.inventory_material_lines(uuid,uuid[])'::regprocedure AND a.grantee=0`)).rows;
  assert.deepEqual(privileges, [], 'PUBLIC no debe ejecutar la función');
  const pool = new pg.Pool(config.db);
  try {
    const rows = (await pool.query('SELECT * FROM inventory_material_lines($1,NULL)', ['bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'])).rows;
    assert.deepEqual(rows, []);
    assert.ok((await pool.query('SELECT * FROM inventory_material_lines($1,NULL)', [config.labId])).rowCount > 0);
  } finally {await pool.end();}
});
