import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {owner, sesion, nuevaApp, cliente, config, USERS} from './helpers.js';
import {capturarConfiguracion, restaurarConfiguracion} from './captura-configuracion-fixture.js';

// PLA-02 (David, 2026-11-09): el descuento del dentista sigue apagado y, encendido, solo lo recibe el doctor al que el
// laboratorio le da un porcentaje en su ficha. La ficha muestra el porcentaje y el estado de la política solo a quien puede
// guardarlo (configuracion.gestionar + economía); guardarlo usa guardarDescuentoDentistaCaptura con la revisión del perfil.
let app, http, admin, doctor, original, previa;
before(async () => {
  previa = await capturarConfiguracion(owner, config.labId, ['comercial.descuento_dentista']);
  app = await nuevaApp({dispatcher: false}); http = cliente(app); admin = await sesion('admin');
  const r = (await owner.query(`SELECT dentist_id,discount_pct::text AS pct FROM dentist_profiles WHERE laboratory_id=$1 ORDER BY dentist_id LIMIT 1`, [config.labId])).rows[0];
  assert.ok(r, 'Doctor SINTÉTICO con perfil requerido');
  doctor = r.dentist_id; original = r.pct;
});
after(async () => {
  try {
    const f = await http.get(admin, `/api/v1/dentistas/doctores/${doctor}`);
    if (f.status === 200 && f.body.descuento?.pct !== original)
      await http.post(admin, `/api/v1/captura/dentistas/${doctor}/descuento`, {expected_revision: f.body.revision, discount_pct: original, reason: 'Restaurar prueba SINTÉTICA'});
    await restaurarConfiguracion(owner, config.labId, USERS.admin, previa);
  } finally { await app?.close(); await owner.end(); }
});

test('PLA-02: la ficha del doctor muestra y guarda su descuento propio', async () => {
  const f = await http.get(admin, `/api/v1/dentistas/doctores/${doctor}`);
  assert.equal(f.status, 200, JSON.stringify(f.body));
  assert.ok(f.body.descuento, 'quien configura con economía ve el descuento');
  assert.equal(f.body.descuento.perfil, true);
  assert.equal(f.body.descuento.pct, original);
  assert.ok(f.body.descuento.politica === null || typeof f.body.descuento.politica.activo === 'boolean');

  const g = await http.post(admin, `/api/v1/captura/dentistas/${doctor}/descuento`, {expected_revision: f.body.revision, discount_pct: '7.5', reason: 'Prueba SINTÉTICA PLA-02'});
  assert.equal(g.status, 200, JSON.stringify(g.body));
  const f2 = await http.get(admin, `/api/v1/dentistas/doctores/${doctor}`);
  assert.equal(Number(f2.body.descuento.pct), 7.5);
  assert.notEqual(f2.body.revision, f.body.revision, 'la revisión del perfil avanza');

  const viejo = await http.post(admin, `/api/v1/captura/dentistas/${doctor}/descuento`, {expected_revision: f.body.revision, discount_pct: null, reason: 'Revisión vieja SINTÉTICA'});
  assert.equal(viejo.status, 409, 'una revisión vieja no pisa el cambio');

  const quitar = await http.post(admin, `/api/v1/captura/dentistas/${doctor}/descuento`, {expected_revision: f2.body.revision, discount_pct: null, reason: 'Quitar prueba SINTÉTICA'});
  assert.equal(quitar.status, 200, JSON.stringify(quitar.body));
  assert.equal((await http.get(admin, `/api/v1/dentistas/doctores/${doctor}`)).body.descuento.pct, null, 'vacío = sin descuento');
});

test('PLA-02: quien no puede guardar el descuento no lo ve en la ficha', async () => {
  const lectura = await sesion('lectura');
  const f = await http.get(lectura, `/api/v1/dentistas/doctores/${doctor}`);
  if (f.status !== 200) return assert.equal(f.status, 403);
  assert.equal(f.body.descuento, null);
});
