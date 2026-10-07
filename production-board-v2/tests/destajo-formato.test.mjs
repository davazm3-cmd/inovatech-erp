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

// R20 (revisión de la etapa 3): al corregir un parcial a «completa», las unidades parciales no pasan a la completa. El diálogo
// vacía el campo (sin unidades se paga la cantidad vigente del trabajo) y avisa; al pasar a parcial las vacía sin aviso (H-08).
test('cambioDeCompletitud() vacía las unidades al cambiar la completitud y avisa al salir de un parcial con unidades', async () => {
  const { cambioDeCompletitud } = await vite.ssrLoadModule('/src/components/destajo/formato.js');
  assert.deepEqual(cambioDeCompletitud({ completitud: 'parcial', unidades: '1' }, 'completa'), { completitud: 'completa', unidades: '', avisoUnidades: true });
  assert.deepEqual(cambioDeCompletitud({ completitud: 'parcial', unidades: '' }, 'completa'), { completitud: 'completa', unidades: '', avisoUnidades: false });
  assert.deepEqual(cambioDeCompletitud({ completitud: 'completa', unidades: '3' }, 'parcial'), { completitud: 'parcial', unidades: '', avisoUnidades: false });
  assert.deepEqual(cambioDeCompletitud({ completitud: 'parcial', unidades: '1' }, 'parcial'), {}, 'sin cambio no toca las unidades');
});
