import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, nuevaApp, cliente, sesion} from './helpers.js';
import {cotizarCaptura} from '../src/dominio/captura-cotizacion.js';
import {textoDescuentoLineaRetirado} from '../../../shared/captura-textos-cotizacion.mjs';

let app, http, tech;
before(async () => { app = await nuevaApp({dispatcher: false}); http = cliente(app); tech = await sesion('tecnico'); });
after(async () => { if (app) await app.close(); await owner.end(); });
const line = (changes = {}) => ({id: 'l1', concepto_id: 'c1', nombre: 'Corona', concepto_revision: '1',
  clase: 'principal', unidad: 'pieza', cantidad: '1', precio_lista: '1400.00',
  precio_especial: null, sin_cargo: false, referencias: {lista_id: 'lista', lista_revision: '1'}, ...changes});
const input = (l = line()) => ({politicas: {precios:{revision: '1'}},
  dentista: {id: 'd1'}, segmento: null,
  trabajos: [{id: 'w1', revision: '1', tipo: 'fija', urgente: false, urgencia_pct: null, lineas: [l]}]});

// C5 (David, 2026-11-10): se quitaron V-082, V-083 y V-084 con sus variantes: el descuento por línea ya no se valida, no se aplica y avisa.
const avisoRetirado = async (l) => {
  const r = await cotizarCaptura(owner, input(l)), a = r.avisos.find(x => x.codigo === 'DESCUENTO_RETIRADO');
  assert.ok(a, JSON.stringify(r.avisos)); assert.equal(a.mensaje, textoDescuentoLineaRetirado({linea: 'Corona'}));
  assert.equal(r.total, '1400.00', 'la línea conserva su precio');
};
test('C5: el descuento propio avisa con el texto de retiro y no rebaja la línea', () =>
  avisoRetirado(line({descuento: {monto: '1500.00', motivo: 'Ensayo'}})));
test('C5: el descuento heredado avisa con el texto de retiro y no rebaja la línea', () =>
  avisoRetirado(line({descuento_heredado: {objetivo: {id: 'l1', concepto_id: 'c1'}, monto: '1500.00', motivo: 'Ensayo'}})));
test('usuario sin economía: 403 NO_AUTORIZADO', async () => {
  const r = await http.post(tech, `/api/v1/captura/ordenes/${randomUUID()}/comercial`, {bad: true});
  assert.equal(r.status, 403);
  assert.equal(r.body.code, 'NO_AUTORIZADO');
});
// V-080 por la aceptación con precio faltante se ejerce en orden-aprobar-sin-economia.test.js (ruta de aprobación).
