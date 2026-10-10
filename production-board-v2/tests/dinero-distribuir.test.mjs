import assert from 'node:assert/strict';
import { test } from 'node:test';
import { distribuirFifo } from '../apps/web/src/components/finanzas/dinero.js';

// AUD-94 (decisión de David del 2026-10-08): «"Distribuir automáticamente" no propone importes para cargos por decidir. Esos cargos
// siguen en la lista, marcados "por decidir", y Finanzas puede aplicarles a mano. Tras "se cobra" entran a la propuesta normal por
// vencimiento». La marca es la del servidor (`por_decidir` de /finanzas/cuentas/:id); la propuesta no infiere nada más.
// Cargos en el orden del servidor (vencimiento más antiguo primero), con importes sintéticos.
const cargos = [
  { id: 'a', folio: 'CAR-A · SINTÉTICO', balance: '300.00', por_decidir: false },
  { id: 'pd', folio: 'CAR-PD · SINTÉTICO', balance: '500.00', por_decidir: true },
  { id: 'b', folio: 'CAR-B · SINTÉTICO', balance: '250.50', por_decidir: false },
];

test('AUD-94: la propuesta salta el cargo por decidir aunque tenga el vencimiento más antiguo pendiente y reparte el resto por vencimiento', () => {
  assert.deepEqual(distribuirFifo('1000.00', cargos), { a: '300.00', b: '250.50' }, 'sin importe para el por decidir; lo que sobra queda como remanente');
  assert.deepEqual(distribuirFifo('400', cargos), { a: '300.00', b: '100.00' }, 'el siguiente cargo normal recibe lo que queda, no el por decidir');
  // El primero de la lista es por decidir: tampoco se le propone nada.
  assert.deepEqual(distribuirFifo('100.10', [cargos[1], cargos[0]]), { a: '100.10' });
  // Solo cargos por decidir: ninguna propuesta (se les aplica a mano).
  assert.deepEqual(distribuirFifo('50', [cargos[1]]), {});
});

test('AUD-94: tras «se cobra» (el servidor ya no lo marca) entra a la propuesta normal por su vencimiento', () => {
  const decidido = cargos.map((c) => (c.id === 'pd' ? { ...c, por_decidir: false } : c));
  assert.deepEqual(distribuirFifo('1000.00', decidido), { a: '300.00', pd: '500.00', b: '200.00' });
  // Sin la marca (dato ausente), el cargo cuenta como normal: la propuesta no adivina en el navegador.
  assert.deepEqual(distribuirFifo('350', [{ id: 'x', balance: '200.00' }, { id: 'y', balance: '200.00' }]), { x: '200.00', y: '150.00' });
});

test('distribuirFifo: importe inválido o cero no propone nada; centavos exactos', () => {
  assert.deepEqual(distribuirFifo('', cargos), {});
  assert.deepEqual(distribuirFifo('0', cargos), {});
  assert.deepEqual(distribuirFifo('300.01', cargos), { a: '300.00', b: '0.01' });
});
