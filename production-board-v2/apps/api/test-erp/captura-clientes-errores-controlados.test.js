// Errores controlados de Captura › Clientes (`controlada()` en modulos/captura-clientes.js; hallado por el lint de la API,
// 2026-11-18). El `for` no tenía llaves: el segundo `if` quedaba fuera del ciclo, donde `code` ya no existe, y lanzaba
// ReferenceError; la API respondía 503 SERVICIO_NO_DISPONIBLE en lugar de 409/404/422. Dos formas de llegar al 409
// REVISION_CAMBIO, en sucursal y en políticas: una revisión vieja inventada, y dos ediciones que parten de la misma
// revisión (la primera se guarda y la segunda responde 409). Datos SINTÉTICOS.
import {before, after, test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {config, owner, nuevaApp, cliente, sesion} from './helpers.js';

let app, http, admin, customer;
before(async () => {
  app = await nuevaApp({dispatcher: false}); http = cliente(app); admin = await sesion('admin');
  customer = (await owner.query("SELECT customer_id FROM customer_profiles WHERE laboratory_id=$1 AND code='CLN-001'", [config.labId])).rows[0].customer_id;
});
after(async () => {if (app) await app.close(); await owner.end();});

test('sucursal: dos ediciones con la misma revisión, la segunda responde 409 REVISION_CAMBIO (no 503)', async () => {
  const url = `/api/v1/captura/clientes/${customer}/sucursales`;
  const nombre = `Sucursal errores SINTÉTICA ${randomUUID().slice(0, 6)}`;
  const alta = await http.post(admin, url, {name: nombre, address: null, phone: null, email: null, active: false, expected_revision: '0', reason: 'Alta SINTÉTICA'});
  assert.equal(alta.status, 200, JSON.stringify(alta.body));
  const edicion = (name, reason) => http.post(admin, url, {branch_id: alta.body.branch_id, name, address: null, phone: null, email: null, active: false,
    expected_revision: alta.body.revision, reason});
  const primera = await edicion(`${nombre} A`, 'Primera edición SINTÉTICA');
  assert.equal(primera.status, 200, JSON.stringify(primera.body));
  const segunda = await edicion(`${nombre} B`, 'Segunda edición SINTÉTICA');
  assert.equal(segunda.status, 409, JSON.stringify(segunda.body));
  assert.equal(segunda.body.code, 'REVISION_CAMBIO');
});

test('políticas: dos ediciones con la misma revisión, la segunda responde 409 REVISION_CAMBIO (no 503)', async () => {
  const url = `/api/v1/captura/clientes/${customer}/politicas`;
  const leida = await http.get(admin, url);
  assert.equal(leida.status, 200, JSON.stringify(leida.body));
  const revision = leida.body.policy?.revision ?? '0';
  const edicion = (who, reason) => http.post(admin, url, {who_creates_orders: who, visibility: ['ordenes'], branch_required: false, expected_revision: revision, reason});
  const primera = await edicion('ambos', 'Primera edición SINTÉTICA');
  assert.equal(primera.status, 200, JSON.stringify(primera.body));
  const segunda = await edicion('dentistas', 'Segunda edición SINTÉTICA');
  assert.equal(segunda.status, 409, JSON.stringify(segunda.body));
  assert.equal(segunda.body.code, 'REVISION_CAMBIO');
});

test('políticas con una revisión vieja responden 409 REVISION_CAMBIO (no 503)', async () => {
  const url = `/api/v1/captura/clientes/${customer}/politicas`;
  const leida = await http.get(admin, url);
  assert.equal(leida.status, 200, JSON.stringify(leida.body));
  const vieja = String(Number(leida.body.policy?.revision ?? '0') + 50);
  const r = await http.post(admin, url, {who_creates_orders: 'ambos', visibility: ['ordenes'], branch_required: false, expected_revision: vieja, reason: 'Revisión vieja SINTÉTICA'});
  assert.equal(r.status, 409, JSON.stringify(r.body));
  assert.equal(r.body.code, 'REVISION_CAMBIO');
});

test('sucursal con una revisión vieja responde 409 REVISION_CAMBIO (no 503)', async () => {
  const url = `/api/v1/captura/clientes/${customer}/sucursales`;
  const alta = await http.post(admin, url, {name: `Sucursal errores SINTÉTICA ${randomUUID().slice(0, 6)}`, address: null, phone: null, email: null, active: false, expected_revision: '0', reason: 'Alta SINTÉTICA'});
  assert.equal(alta.status, 200, JSON.stringify(alta.body));
  const r = await http.post(admin, url, {branch_id: alta.body.branch_id, name: 'Sucursal errores SINTÉTICA', address: null, phone: null, email: null, active: false, expected_revision: '99', reason: 'Revisión vieja SINTÉTICA'});
  assert.equal(r.status, 409, JSON.stringify(r.body));
  assert.equal(r.body.code, 'REVISION_CAMBIO');
});
