// PRO-04 (David, 2026-11-27), sobre un laboratorio RECIÉN INSTALADO (npm run instalar): la instalación deja la línea de
// producción «Barras», activa y sin rutas (las rutas esperan SUP-23), y la bitácora lo dice; una instalación que no la tiene
// la recibe al actualizar, una sola vez, y nunca se repone ni se reescribe si el laboratorio ya tiene una línea «barras»
// (aunque la haya renombrado o desactivado). Solo con el arnés en modo instalación:
//   node dev/erp/entorno-prueba.mjs --caso pro04_inst --sin-servidores --instalar -- node --test tests/instalacion-lineas.e2e.mjs
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import {cargarConfig, ownerDb} from '../apps/api/src/config.js';
import {migrarConReintento} from '../apps/api/src/migrate.js';
import {LINEA_BARRAS_FABRICA, LINEA_MODELOS_FABRICA} from '../apps/api/src/lineas-fabrica.js';

const config = cargarConfig();
if (config.environment !== 'desarrollo' || !/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(config.db.database)) {
  throw new Error('Exige APP_ENV=desarrollo y ERP_DB_NAME=innovatech_erp_local_test_<caso> (nunca la base de trabajo).');
}
const owner = new pg.Pool(ownerDb(config));
const q = async (sql, params = []) => (await owner.query(sql, params)).rows;
let lab;
const lineas = () => q('SELECT code,label,active FROM production_lines WHERE laboratory_id=$1 ORDER BY code', [lab]);
const actualizar = async () => {const log = console.log; console.log = () => {}; try {await migrarConReintento(config);} finally {console.log = log;}};

before(async () => {
  const [{personas, catalogo}] = await q('SELECT (SELECT count(*) FROM users WHERE system_kind IS NULL)::int AS personas,(SELECT count(*) FROM catalog_items)::int AS catalogo');
  if (personas !== 1 || catalogo !== 0) throw new Error('Esta suite exige un laboratorio recién instalado: arnés con --instalar.');
  [{id: lab}] = await q('SELECT id FROM laboratory_context');
});
after(async () => {await owner.end();});

const FABRICA = [{...LINEA_BARRAS_FABRICA, active: true}, {...LINEA_MODELOS_FABRICA, active: true}];

test('PRO-04 y 275: la instalación crea solo las líneas «Barras» y «Modelos», activas y sin rutas, y la bitácora las cuenta', async () => {
  assert.deepEqual(await lineas(), FABRICA);
  assert.equal((await q('SELECT count(*)::int AS n FROM production_routes WHERE laboratory_id=$1', [lab]))[0].n, 0, 'sin rutas: esperan SUP-23');
  const [inst] = await q("SELECT data FROM audit_entries WHERE laboratory_id=$1 AND action='laboratorio_instalado'", [lab]);
  assert.equal(inst.data.lineas_produccion, '2');
});

test('PRO-04: actualizar no duplica ni reescribe la línea del laboratorio; sin ella, el migrador la crea una vez', async () => {
  // El laboratorio la renombra y la desactiva: actualizar la respeta.
  await owner.query("UPDATE production_lines SET label='Barras All on X',active=false,revision=revision+1 WHERE laboratory_id=$1 AND code='barras'", [lab]);
  await actualizar();
  assert.deepEqual(await lineas(), [{code: 'barras', label: 'Barras All on X', active: false}, {...LINEA_MODELOS_FABRICA, active: true}]);
  // Simula una instalación anterior (sin la línea) en esta base desechable.
  await owner.query("DELETE FROM production_lines WHERE laboratory_id=$1 AND code='barras'", [lab]);
  await actualizar();
  await actualizar();
  assert.deepEqual(await lineas(), FABRICA);
  const altas = await q("SELECT data FROM audit_entries WHERE laboratory_id=$1 AND action='linea_creada' AND data->>'herramienta'='migrar'", [lab]);
  assert.equal(altas.length, 1);
  assert.equal(altas[0].data.code, 'barras');
});
