import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, nuevaApp, cliente, sesion} from './helpers.js';
import {cotizarCaptura} from '../src/dominio/captura-cotizacion.js';
import {textoDescuentoDoble, textoPorcentajeInvalido, textoDescuentoMayorQueLinea,
  textoDescuentoHeredadoMayorQueLinea} from '../../../shared/captura-textos-cotizacion.mjs';

let app, http, tech;
before(async () => { app = await nuevaApp({dispatcher: false}); http = cliente(app); tech = await sesion('tecnico'); });
after(async () => { if (app) await app.close(); await owner.end(); });
const line = (changes = {}) => ({id: 'l1', concepto_id: 'c1', nombre: 'Corona', concepto_revision: '1',
  clase: 'principal', unidad: 'pieza', cantidad: '1', precio_lista: '1400.00',
  precio_especial: null, sin_cargo: false, referencias: {lista_id: 'lista', lista_revision: '1'}, ...changes});
const input = (l = line()) => ({politicas: {precios: {precio_por_segmento: true, revision: '1'},
  descuento_dentista: {activo: false, aplica_sobre_precio_especial: false, tope_pct: '100', revision: '1'}},
  dentista: {id: 'd1', descuento_pct: null}, segmento: null,
  trabajos: [{id: 'w1', revision: '1', tipo: 'fija', urgente: false, urgencia_pct: null, lineas: [l]}]});
const rechaza = (i, code, message, status) => assert.rejects(cotizarCaptura(owner, i), e => {
  assert.equal(e.code, code);
  if (message) assert.equal(e.message, message);
  if (status) assert.equal(e.status, status);
  return true;
});

test('V-082: porcentaje y monto juntos', () =>
  rechaza(input(line({descuento: {pct: '10', monto: '20.00', motivo: 'Ensayo'}})), 'DESCUENTO_DOBLE', textoDescuentoDoble()));
test('V-084: 10.12345 % es FORMATO_INVALIDO (400)', () =>
  rechaza(input(line({descuento: {pct: '10.12345', motivo: 'Ensayo'}})), 'FORMATO_INVALIDO', textoPorcentajeInvalido(), 400));
test('descuento sin motivo: MOTIVO_REQUERIDO', () =>
  rechaza(input(line({descuento: {pct: '10'}})), 'MOTIVO_REQUERIDO'));
test('V-083: descuento 1,500 sobre 1,400', () =>
  rechaza(input(line({descuento: {monto: '1500.00', motivo: 'Ensayo'}})), 'DESCUENTO_MAYOR_QUE_LINEA',
    textoDescuentoMayorQueLinea({descuento: '1500.00', concepto: 'Corona', restante: '1400.00'})));
test('V-083 heredado: «Con el nuevo precio…»', () =>
  rechaza(input(line({descuento_heredado: {objetivo: {id: 'l1', concepto_id: 'c1'}, monto: '1500.00', motivo: 'Ensayo'}})),
    'DESCUENTO_MAYOR_QUE_LINEA', textoDescuentoHeredadoMayorQueLinea({descuento: '1500.00', concepto: 'Corona'})));
test('usuario sin economía: 403 NO_AUTORIZADO', async () => {
  const r = await http.post(tech, `/api/v1/captura/ordenes/${randomUUID()}/comercial`, {bad: true});
  assert.equal(r.status, 403);
  assert.equal(r.body.code, 'NO_AUTORIZADO');
});
// V-080 por la aceptación con precio faltante se ejerce en orden-aprobar-sin-economia.test.js (ruta de aprobación).
