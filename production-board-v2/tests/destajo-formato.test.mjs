import assert from 'node:assert/strict';
import { test, before, after } from 'node:test';
import { createServer } from 'vite';

// Los valores que el servidor entrega como texto decimal se muestran con miles, pero al precargar un campo editable no:
// «1,234.5» no pasa la validación del formulario y corregir una participación de 1 000 unidades o más fallaba.
let vite;
before(async () => {
  vite = await createServer({ root: 'apps/web', server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' });
});
after(async () => { await vite?.close(); });

test('editable() precarga sin separador de miles ni ceros sobrantes y vacío si no hay dato', async () => {
  const { editable, cantidad } = await vite.ssrLoadModule('/src/components/destajo/formato.js');
  assert.equal(cantidad('1234.5000'), '1,234.5', 'la presentación sí agrupa miles');
  assert.equal(editable('1234.5000'), '1234.5');
  assert.equal(editable('30.0000'), '30');
  assert.equal(editable('0.1400'), '0.14');
  assert.equal(editable(null), '');
  assert.equal(editable(''), '');
  const UNIDADES = /^(0|[1-9][0-9]{0,7})(\.[0-9]{1,4})?$/; // la del diálogo de participación
  assert.match(editable('1234.5000'), UNIDADES);
});
