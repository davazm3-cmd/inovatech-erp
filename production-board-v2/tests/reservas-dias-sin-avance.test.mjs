import {test} from 'node:test';
import assert from 'node:assert/strict';
import {diasSinAvance} from '../apps/api/src/dominio/reservas.js';

// INV-12 (d) (laboratorio, 2026-11-19: «Después de 1 día habil»; D-1, David, 2026-11-26): «Órdenes sin avance» cuenta los días
// hábiles del calendario del laboratorio; sin calendario válido, los naturales.
const lunesAViernes = {vigente_desde: '2026-01-01', dias_laborables: [1, 2, 3, 4, 5], dias_no_laborables: [], dias_abiertos_extraordinarios: []};

test('INV-12 (d): con calendario cuenta solo los días hábiles después del último avance, hasta hoy', () => {
  // Último avance el viernes 2026-12-04; hoy lunes 2026-12-07: sábado y domingo no cuentan.
  assert.deepEqual(diasSinAvance({ultimoDia: '2026-12-04', hoy: '2026-12-07', naturales: 3, calendario: lunesAViernes}), {dias: 1, habiles: true});
  // Mismo día: ningún día hábil.
  assert.deepEqual(diasSinAvance({ultimoDia: '2026-12-07', hoy: '2026-12-07', naturales: 0, calendario: lunesAViernes}), {dias: 0, habiles: true});
  // Avance el sábado; hoy domingo: 1 día natural, 0 hábiles (no se avisa con plazo de 1 día hábil).
  assert.deepEqual(diasSinAvance({ultimoDia: '2026-12-05', hoy: '2026-12-06', naturales: 1, calendario: lunesAViernes}), {dias: 0, habiles: true});
});

test('INV-12 (d): los días no laborables y los abiertos extraordinarios del calendario se respetan', () => {
  const cal = {...lunesAViernes, dias_no_laborables: [{fecha: '2026-12-08', descripcion: 'Cerrado (prueba)'}], dias_abiertos_extraordinarios: [{fecha: '2026-12-12', descripcion: 'Abierto (prueba)'}]};
  // Del lunes 7 al sábado 12: martes 8 cerrado, sábado 12 abierto → 8 no cuenta, 9, 10, 11 y 12 sí.
  assert.deepEqual(diasSinAvance({ultimoDia: '2026-12-07', hoy: '2026-12-12', naturales: 5, calendario: cal}), {dias: 4, habiles: true});
});

test('INV-12 (d): sin calendario, o con uno inválido, se conservan los días naturales', () => {
  assert.deepEqual(diasSinAvance({ultimoDia: '2026-12-04', hoy: '2026-12-07', naturales: 3}), {dias: 3, habiles: false});
  assert.deepEqual(diasSinAvance({ultimoDia: '2026-12-04', hoy: '2026-12-07', naturales: 3, calendario: {dias_laborables: []}}), {dias: 3, habiles: false});
});
