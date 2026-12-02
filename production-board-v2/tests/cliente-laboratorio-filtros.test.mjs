import assert from 'node:assert/strict';
import { test } from 'node:test';
import { coincideOrden } from '../apps/api/src/dominio/filtros-ordenes.js';
import { coincideUnidad } from '../apps/api/src/dominio/tablero-produccion.js';

// CX-09 (David, 2026-11-30): el cliente «laboratorio» es solo una etiqueta; el filtro «independiente» solo devuelve independent_dentist.
const qOrden = { estado: 'all', categoria: 'all', prioridad: 'all', cobranza: 'all', clinica: 'independiente' };
const orden = kind => ({ estado_general: 'en_produccion', priority: 'normal', customer_kind: kind, customer_id: 'c1' });

test('coincideOrden: clinica=independiente solo acepta independent_dentist', () => {
  assert.equal(coincideOrden(orden('independent_dentist'), qOrden, '2026-11-30'), true);
  assert.equal(coincideOrden(orden('laboratorio'), qOrden, '2026-11-30'), false);
  assert.equal(coincideOrden(orden('clinic'), qOrden, '2026-11-30'), false);
});

const fUnidad = { clinica: 'independiente', categoria: 'all', prioridad: 'all', sla: 'all', entregadas: true };
const unidad = (kind) => ({ independiente: kind === 'independent_dentist', clinicaId: kind === 'clinic' ? 'c1' : null, category: 'x', priority: 'normal', sla: 'ok' });

test('coincideUnidad: clinica=independiente exige independent_dentist (un laboratorio no cuenta)', () => {
  assert.equal(coincideUnidad(unidad('independent_dentist'), fUnidad, '2026-11-30', null, 'America/Mexico_City'), true);
  assert.equal(coincideUnidad(unidad('laboratorio'), fUnidad, '2026-11-30', null, 'America/Mexico_City'), false);
  assert.equal(coincideUnidad(unidad('clinic'), fUnidad, '2026-11-30', null, 'America/Mexico_City'), false);
});
