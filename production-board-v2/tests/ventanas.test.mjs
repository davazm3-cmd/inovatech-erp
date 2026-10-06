// Ventana preferida como sugerencia al crear un envío (apps/web/src/lib/ventanas.js, bloque G · IMP-07): prueba de unidad.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { franjaSugerida } from '../apps/web/src/lib/ventanas.js';

const franjas = [{ id: 'tarde', etiqueta: 'Tarde', inicio: '16:00', fin: '18:00' }, { id: 'manana', etiqueta: 'Mañana', inicio: '09:00', fin: '11:00' },
  { id: 'mediodia', etiqueta: 'Mediodía', inicio: '13:00', fin: '15:00' }];

test('Matutina sugiere la primera franja que empieza antes de las 12:00; Vespertina, la primera desde las 12:00', () => {
  assert.equal(franjaSugerida('am', franjas).id, 'manana');
  assert.equal(franjaSugerida('pm', franjas).id, 'mediodia');
});

test('Flexible, sin preferencia o sin franja que corresponda: ninguna sugerencia', () => {
  assert.equal(franjaSugerida('flex', franjas), null);
  assert.equal(franjaSugerida(null, franjas), null);
  assert.equal(franjaSugerida('am', [{ id: 't', etiqueta: 'Tarde', inicio: '16:00', fin: '18:00' }]), null);
  assert.equal(franjaSugerida('pm', []), null);
});
