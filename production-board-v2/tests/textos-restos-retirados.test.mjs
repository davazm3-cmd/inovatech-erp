// Restos de textos ya falsos: el segmento retirado (migración 231) y quién trae los permisos de Pagos y costos en la instalación.
// Alcance: lee el texto fuente de AccionesOrden, NominaProductiva, ProduccionDestajo y estructura.js; no cubre otros textos ni el comportamiento.
// Sin base de datos.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {ROLES} from '../apps/api/src/roles-propuestos.js';

const leer = ruta => readFile(new URL(`../${ruta}`, import.meta.url), 'utf8');
const normal = t => t.replace(/\s+/g, ' ');

test('AccionesOrden ya no nombra un segmento en el importe de la cotización', async () => {
  const fuente = await leer('apps/web/src/components/ordenes/AccionesOrden.jsx');
  assert.equal(/segment_name|segmento \$\{/.test(fuente), false);
});

test('los textos de nómina y destajo dicen que Dirección trae los permisos de fábrica, no Recepción', async () => {
  assert.equal(ROLES.direccion.conPagosYCostos, true);
  assert.ok(!ROLES.recepcion.conPagosYCostos && !ROLES.recepcion.permisos.includes('nomina.pagar'));
  const textos = {
    'apps/web/src/components/finanzas/NominaProductiva.jsx': 'de fábrica, el permiso de pagar nómina lo trae Dirección; el administrador del laboratorio decide quién más lo tiene',
    'apps/web/src/components/configuracion/estructura.js': 'de fábrica Dirección trae esos permisos; el administrador decide quién más tiene el rol «Pagos y costos»',
    'apps/web/src/components/produccion/ProduccionDestajo.jsx': 'De fábrica, el permiso de ver esos montos lo trae Dirección; el administrador del laboratorio decide quién más lo tiene',
  };
  for (const [ruta, frase] of Object.entries(textos)) {
    const fuente = normal(await leer(ruta));
    assert.ok(fuente.includes(frase), ruta);
    assert.equal(/de fábrica,? (solo )?Recepción/i.test(fuente), false, ruta);
  }
});
