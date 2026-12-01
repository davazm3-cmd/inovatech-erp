import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {owner, sesion, nuevaApp, cliente, config, USERS} from './helpers.js';

// A3 (auditoría a6d120d): la exportación con nombres de pacientes (CSV de órdenes con la columna Paciente) deja su rastro:
// quién, cuándo, qué exportación, filtros y cuántas filas, sin copiar los datos. Si el rastro no se guarda, el archivo no sale.
let app, http;
before(async () => {app = await nuevaApp(); await app.ready(); http = cliente(app);});
after(async () => {await app?.close(); await owner.end();});

const rastros = async actor => (await owner.query(`SELECT export_name,filters,row_count,request_id,exported_at FROM patient_data_exports
  WHERE laboratory_id=$1 AND actor_id=$2 ORDER BY exported_at`, [config.labId, actor])).rows;

test('la exportación con la columna Paciente deja quién, cuándo, cuál, filtros y filas, sin los datos', async () => {
  const s = await sesion('admin'), antes = (await rastros(USERS.admin)).length;
  const r = await http.raw(s, {url: '/api/v1/tablero/ordenes.csv?dia_desde=2020-01-01'});
  assert.equal(r.status, 200, String(r.body).slice(0, 300));
  assert.match(String(r.body).split('\n')[0], /Paciente/);
  const filas = await rastros(USERS.admin);
  assert.equal(filas.length, antes + 1);
  const ultimo = filas.at(-1);
  assert.equal(ultimo.export_name, 'tablero_ordenes_csv');
  assert.deepEqual(ultimo.filters, {dia_desde: '2020-01-01'});
  assert.equal(ultimo.row_count, Number(r.headers['x-export-rows']));
  assert.ok(ultimo.request_id);
  // La tabla no tiene columnas de datos exportados: solo las de arriba.
  const columnas = (await owner.query(`SELECT column_name FROM information_schema.columns WHERE table_schema='public'
    AND table_name='patient_data_exports' ORDER BY ordinal_position`)).rows.map(x => x.column_name);
  assert.deepEqual(columnas, ['laboratory_id', 'id', 'actor_id', 'export_name', 'filters', 'row_count', 'request_id', 'exported_at']);
});

test('sin la columna Paciente no hay rastro', async () => {
  const s = await sesion('coordinador'), antes = (await rastros(USERS.coordinador)).length;
  const r = await http.raw(s, {url: '/api/v1/tablero/ordenes.csv'});
  assert.equal(r.status, 200, String(r.body).slice(0, 300));
  assert.doesNotMatch(String(r.body).split('\n')[0], /Paciente/);
  assert.equal((await rastros(USERS.coordinador)).length, antes);
});

test('si el rastro no se puede guardar, el archivo con pacientes no sale', async () => {
  const s = await sesion('admin'), antes = (await rastros(USERS.admin)).length;
  await owner.query('ALTER TABLE public.patient_data_exports ADD CONSTRAINT prueba_a3_falla CHECK (row_count < 0) NOT VALID');
  try {
    const r = await http.raw(s, {url: '/api/v1/tablero/ordenes.csv'});
    assert.ok(r.status >= 500, `status ${r.status}`);
    assert.doesNotMatch(String(r.body), /Paciente/);
  } finally {
    await owner.query('ALTER TABLE public.patient_data_exports DROP CONSTRAINT prueba_a3_falla');
  }
  assert.equal((await rastros(USERS.admin)).length, antes);
});

test('la API solo inserta y lee el rastro: no lo cambia ni lo borra', async () => {
  const p = (await owner.query(`SELECT privilege_type FROM information_schema.role_table_grants WHERE table_schema='public'
    AND table_name='patient_data_exports' AND grantee=$1 ORDER BY 1`, [config.db.user])).rows.map(x => x.privilege_type);
  assert.deepEqual(p, ['INSERT', 'SELECT']);
});
