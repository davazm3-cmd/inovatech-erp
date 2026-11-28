// Restos de textos ya falsos: el segmento retirado (migración 231) y quién trae «Pagos y costos» de fábrica (roles-propuestos.js).
// Sin base de datos.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {ROLES} from '../apps/api/src/roles-propuestos.js';

const leer = ruta => readFile(new URL(`../${ruta}`, import.meta.url), 'utf8');

test('AccionesOrden ya no nombra un segmento en el importe de la cotización', async () => {
  const fuente = await leer('apps/web/src/components/ordenes/AccionesOrden.jsx');
  assert.equal(/segment_name|segmento \$\{/.test(fuente), false);
});

test('NominaProductiva y el e2e de finanzas dicen que de fábrica «Pagos y costos» es de Dirección, no de Recepción', async () => {
  assert.equal(ROLES.direccion.conPagosYCostos, true);
  assert.ok(!ROLES.recepcion.conPagosYCostos && !ROLES.recepcion.permisos.includes('nomina.pagar'));
  for (const ruta of ['apps/web/src/components/finanzas/NominaProductiva.jsx', 'tests/erp-finanzas.e2e.mjs']) {
    const fuente = await leer(ruta);
    assert.equal(/de fábrica,? (solo )?Recepción/.test(fuente), false, ruta);
  }
});
