import assert from 'node:assert/strict';
import { test, before, after } from 'node:test';
import { createServer } from 'vite';

// D20 en el panel de consumo: lo que supera el estimado pide motivo y lo que cubre una diferencia aceptada pide constancia.
// La interfaz solo lo presenta (el servidor decide), pero sin coma flotante: enteros escalados a 4 decimales.
let vite;
before(async () => {
  vite = await createServer({ root: 'apps/web', server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' });
});
after(async () => { await vite?.close(); });

test('exceso y cobertura de D20 con decimales exactos', async () => {
  const { excesoDe, cubiertoDe, totalEscalado } = await vite.ssrLoadModule('/src/components/inventarios/ConsumoSheet.jsx');
  const { toText } = await vite.ssrLoadModule('/src/lib/decimal4.js');
  const m = { estimated: '0.3000', real: '0.1000', accepted: '0' };
  assert.equal(toText(excesoDe(m, totalEscalado(['0.2']))), '0.0000', '0.1 + 0.2 llega justo al estimado 0.3: sin exceso');
  assert.equal(toText(excesoDe(m, totalEscalado(['0.2001']))), '0.0001', 'la mínima cantidad por encima ya es exceso');
  assert.equal(toText(excesoDe({ estimated: '1', real: '1.5', accepted: '0' }, totalEscalado(['0.25', '0.25']))), '0.5000', 'solo cuenta lo nuevo');
  assert.equal(toText(excesoDe({ estimated: '9999999999.9999', real: '0', accepted: '0' }, totalEscalado(['9999999999.9999']))), '0.0000');
  // Una diferencia aceptada declaró 0.5 no consumido de un estimado de 2 con real 1: consumir 0.8 cubre 0.3 de esa diferencia.
  assert.equal(toText(cubiertoDe({ estimated: '2', real: '1', accepted: '0.5' }, totalEscalado(['0.8']))), '0.3000');
  assert.equal(toText(cubiertoDe({ estimated: '2', real: '1', accepted: '0.5' }, totalEscalado(['0.5']))), '0.0000');
});
