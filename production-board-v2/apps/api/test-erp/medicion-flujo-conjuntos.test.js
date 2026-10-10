import {test, after} from 'node:test';
import assert from 'node:assert/strict';
import {owner, config} from './helpers.js';
import {listaUnidades, MEDICION_FLUJO_SQL} from '../src/modulos/produccion.js';
after(async () => {await owner.end();});

test('las ventanas de eventos conservan la medición canónica por visita y por UP', async () => {
  const c = await owner.connect();
  try {
    await c.query('BEGIN READ ONLY');
    const actual = (await listaUnidades(c, config, 3650)).rows;
    assert.ok(actual.length > 0);
    const expected = new Map((await c.query(`SELECT pu.id,${MEDICION_FLUJO_SQL} AS medicion FROM production_units pu
      WHERE pu.laboratory_id=$1 AND pu.status IN ('en_flujo','lista','entregada')`, [config.labId])).rows.map(r => [r.id, r.medicion]));
    for (const u of actual) assert.deepEqual(u.flow_measure, expected.get(u.unit_id), u.code);
    await c.query('ROLLBACK');
  } finally {c.release();}
});
