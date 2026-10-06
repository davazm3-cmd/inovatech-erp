import assert from 'node:assert/strict';
import { test, before, after } from 'node:test';
import { createServer } from 'vite';

// D1: una orden sin aprobar se procesa sin reservar; el panel de resolución no debe afirmar que se crearon reservas.
let vite;
before(async () => {
  vite = await createServer({ root: 'apps/web', server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' });
});
after(async () => { await vite?.close(); });

test('el texto de «procesado» no afirma que hubo reservas y remite a Entregas y Reservas del evento', async () => {
  const { PROCESSING } = await vite.ssrLoadModule('/src/components/cuarentena/PrepararResolucion.jsx');
  assert.doesNotMatch(PROCESSING.procesado, /reservas se crearon/);
  assert.match(PROCESSING.procesado, /Entregas/);
  assert.match(PROCESSING.procesado, /D1/);
});
