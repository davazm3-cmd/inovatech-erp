import {test, after} from 'node:test';
import assert from 'node:assert/strict';
import {owner, config} from './helpers.js';
import {poolRuntime} from '../src/conexiones.js';
after(async () => {await owner.end();});

test('los consumos por conjuntos conservan todas las columnas y correcciones de la vista canónica',async()=>{
  const r=(await owner.query(`SELECT (SELECT count(*)::int FROM inventory_consumptions_net WHERE laboratory_id=$1) AS total,
    (SELECT count(*)::int FROM ((SELECT * FROM inventory_consumptions_net WHERE laboratory_id=$1 EXCEPT ALL SELECT * FROM inventory_consumptions_net_bulk($1))
      UNION ALL (SELECT * FROM inventory_consumptions_net_bulk($1) EXCEPT ALL SELECT * FROM inventory_consumptions_net WHERE laboratory_id=$1)) d) AS diferencias`,[config.labId])).rows[0];
  assert.ok(r.total>0);assert.equal(r.diferencias,0);
  assert.deepEqual((await owner.query('SELECT * FROM inventory_consumptions_net_bulk($1)',['bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'])).rows,[]);
});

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
  const duplicated=(await owner.query('SELECT * FROM inventory_material_lines($1,$2::uuid[]) ORDER BY work_id,sku_id',[config.labId,[id,id]])).rows;
  assert.deepEqual(duplicated,filtered,'repetir un trabajo en el filtro no multiplica cantidades');
  for(const ids of [[],['bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb']]) {
    assert.deepEqual((await owner.query('SELECT * FROM inventory_material_lines($1,$2::uuid[])',[config.labId,ids])).rows,[]);
  }
});

test('el runtime ejecuta la función sin concesiones a PUBLIC y conserva el filtro por laboratorio', async () => {
  const privileges = (await owner.query(`SELECT a.privilege_type FROM pg_proc p,
    LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
    WHERE p.oid IN ('public.inventory_material_lines(uuid,uuid[])'::regprocedure,'public.inventory_consumptions_net_bulk(uuid)'::regprocedure) AND a.grantee=0`)).rows;
  assert.deepEqual(privileges, [], 'PUBLIC no debe ejecutar la función');
  const pool = poolRuntime(config);
  try {
    // Con otro laboratorio que el de la sesión, la función falla cerrado (246) en lugar de devolver filas vacías.
    await assert.rejects(pool.query('SELECT * FROM inventory_material_lines($1,NULL)', ['bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb']),e=>e.code==='42501');
    assert.ok((await pool.query('SELECT * FROM inventory_material_lines($1,NULL)', [config.labId])).rowCount > 0);
    assert.ok((await pool.query('SELECT * FROM inventory_consumptions_net_bulk($1)',[config.labId])).rowCount>0);
  } finally {await pool.end();}
});
