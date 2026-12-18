import test from 'node:test';
import assert from 'node:assert/strict';
import {coincideOrden, inicioPeriodo} from '../apps/api/src/dominio/filtros-ordenes.js';

// «Ingresadas esta semana» y «este mes» (David, 2026-12-18): la semana empieza el lunes; todo en días del laboratorio.
const base = {estado: 'all', categoria: 'all', prioridad: 'all', cobranza: 'all', q: ''};
const orden = submitted_day => ({estado_general: 'en-proceso', submitted_day, works: []});

test('inicio de la semana (lunes) y del mes', () => {
  assert.equal(inicioPeriodo('2026-12-18', 'semana'), '2026-12-14'); // viernes → lunes
  assert.equal(inicioPeriodo('2026-12-14', 'semana'), '2026-12-14'); // lunes
  assert.equal(inicioPeriodo('2026-12-20', 'semana'), '2026-12-14'); // domingo
  assert.equal(inicioPeriodo('2027-01-01', 'semana'), '2026-12-28'); // cruza el año
  assert.equal(inicioPeriodo('2026-12-18', 'mes'), '2026-12-01');
});

test('filtra por semana y por mes; sin periodo no filtra', () => {
  const hoy = '2026-12-18';
  assert.equal(coincideOrden(orden('2026-12-14'), {...base, ingreso: 'semana'}, hoy), true);
  assert.equal(coincideOrden(orden('2026-12-13'), {...base, ingreso: 'semana'}, hoy), false);
  assert.equal(coincideOrden(orden('2026-12-01'), {...base, ingreso: 'mes'}, hoy), true);
  assert.equal(coincideOrden(orden('2026-11-30'), {...base, ingreso: 'mes'}, hoy), false);
  assert.equal(coincideOrden(orden(null), {...base, ingreso: 'mes'}, hoy), false);
  assert.equal(coincideOrden(orden('2026-01-01'), {...base, ingreso: 'all'}, hoy), true);
});
