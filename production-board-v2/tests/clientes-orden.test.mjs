import assert from 'node:assert/strict';
import { test } from 'node:test';
import { enrichOrden } from '../apps/web/src/lib/clientesOrden.js';

test('enrichOrden: el cliente «laboratorio» no se presenta como independiente (CX-09)', () => {
  const l = enrichOrden({ customerKind: 'laboratorio', customerName: 'Fresadora Ejemplo' });
  assert.equal(l.origen, 'laboratorio');
  assert.equal(l.origenLabel, 'Laboratorio · Fresadora Ejemplo');
  assert.equal(l.cuentaMatriz, false);
  assert.equal(l.clinicaId, null);
  assert.equal(enrichOrden({ customerKind: 'independent_dentist', customerName: 'Dr. X' }).origenLabel, 'Independiente · Dr. X');
  assert.equal(enrichOrden({ customerKind: 'clinic', customerId: 'c', customerName: 'Clínica X' }).origen, 'cuenta-matriz');
});
