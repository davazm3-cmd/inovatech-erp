// 219 (David, 2026-10-30), sobre un laboratorio RECIÉN INSTALADO (npm run instalar): la instalación deja las terminaciones
// cervicales de fábrica (hombro, chaflán, filo de cuchillo), editables en Configuración, y la bitácora lo dice; una
// instalación que no las tiene (anterior a la 219) las recibe al actualizar, una sola vez, y nunca se reponen si el
// laboratorio ya tiene alguna. Solo con el arnés en modo instalación:
//   node dev/erp/entorno-prueba.mjs --caso f219_inst --sin-servidores --instalar -- node --test tests/instalacion-terminaciones.e2e.mjs
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import {cargarConfig, ownerDb} from '../apps/api/src/config.js';
import {migrarConReintento} from '../apps/api/src/migrate.js';
import {TERMINACIONES_CERVICALES_FABRICA} from '../apps/api/src/terminaciones-fabrica.js';

const config = cargarConfig();
if (config.environment !== 'desarrollo' || !/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(config.db.database)) {
  throw new Error('Exige APP_ENV=desarrollo y ERP_DB_NAME=innovatech_erp_local_test_<caso> (nunca la base de trabajo).');
}
const owner = new pg.Pool(ownerDb(config));
const q = async (sql, params = []) => (await owner.query(sql, params)).rows;
let lab;
const terminaciones = () => q("SELECT code,label,active FROM tech_catalog_items WHERE laboratory_id=$1 AND catalog_key='terminaciones_cervicales' ORDER BY ordinal,code", [lab]);
const actualizar = async () => {const log = console.log; console.log = () => {}; try {await migrarConReintento(config);} finally {console.log = log;}};

before(async () => {
  const [{personas, catalogo}] = await q('SELECT (SELECT count(*) FROM users WHERE system_kind IS NULL)::int AS personas,(SELECT count(*) FROM catalog_items)::int AS catalogo');
  if (personas !== 1 || catalogo !== 0) throw new Error('Esta suite exige un laboratorio recién instalado: arnés con --instalar.');
  [{id: lab}] = await q('SELECT id FROM laboratory_context');
});
after(async () => {await owner.end();});

test('219: la instalación crea las tres terminaciones de fábrica, activas, y la bitácora las cuenta', async () => {
  assert.deepEqual(await terminaciones(), TERMINACIONES_CERVICALES_FABRICA.map(([code, label]) => ({code, label, active: true})));
  const [inst] = await q("SELECT data FROM audit_entries WHERE laboratory_id=$1 AND action='laboratorio_instalado'", [lab]);
  assert.equal(inst.data.terminaciones_cervicales, '3');
});

test('219: actualizar no duplica; sin ninguna, el migrador las crea una vez y lo deja en la bitácora', async () => {
  await actualizar();
  assert.equal((await terminaciones()).length, 3, 'con terminaciones, actualizar no agrega');
  // Simula una instalación anterior a la 219 en esta base desechable: las versiones del catálogo son inmutables, así que el
  // borrado se hace en una transacción con su candado apagado y vuelto a encender.
  const c = await owner.connect();
  try {
    await c.query('BEGIN');
    await c.query('ALTER TABLE public.tech_catalog_versions DISABLE TRIGGER immutable_tech_catalog_version');
    await c.query("DELETE FROM tech_catalog_versions v USING tech_catalog_items i WHERE (v.laboratory_id,v.item_id)=(i.laboratory_id,i.id) AND i.laboratory_id=$1 AND i.catalog_key='terminaciones_cervicales'", [lab]);
    await c.query("DELETE FROM tech_catalog_items WHERE laboratory_id=$1 AND catalog_key='terminaciones_cervicales'", [lab]);
    await c.query('ALTER TABLE public.tech_catalog_versions ENABLE TRIGGER immutable_tech_catalog_version');
    await c.query('COMMIT');
  } catch (e) {await c.query('ROLLBACK'); throw e;} finally {c.release();}
  await actualizar();
  await actualizar();
  assert.deepEqual((await terminaciones()).map(t => t.code), TERMINACIONES_CERVICALES_FABRICA.map(([code]) => code));
  const altas = await q("SELECT data FROM audit_entries WHERE laboratory_id=$1 AND action='catalogo_alta' AND data->>'catalogo'='terminaciones_cervicales'", [lab]);
  assert.equal(altas.length, 1);
  assert.equal(altas[0].data.altas, '3');
});
