import {test} from 'node:test';
import assert from 'node:assert/strict';
import {separarHechosOrden, proyectarHechosOrden} from '../apps/api/src/dominio/ordenes-hechos.js';

test('los hechos públicos de Órdenes no contienen importes ni la decisión de cobro', () => {
  const raw = {order_id: 'orden', folio: 'ORD-1', works: [{name: 'Corona'}],
    order_amount: '120.00', charge_id: 'cargo', charge_folio: 'C-1', charge_amount: '120.00',
    balance: '80.00', due_date: '2026-10-01', por_decidir: true};
  const {publico, economico} = separarHechosOrden(raw);
  assert.deepEqual(publico, {order_id: 'orden', folio: 'ORD-1', works: [{name: 'Corona'}]});
  assert.deepEqual(proyectarHechosOrden(publico, economico, false, '2026-10-13'),
    {...publico, dias_atraso: null, dias_por_aceptar: null, economy: {visible: false}});
  assert.deepEqual(proyectarHechosOrden(publico, economico, true, '2026-10-13'),
    {...publico, dias_atraso: null, dias_por_aceptar: null, economy: {visible: true, amount: '120.00', charge_id: 'cargo', charge_folio: 'C-1',
      charge_amount: '120.00', balance: '80.00', due_date: '2026-10-01', payment_status: 'por-decidir'}});
  assert.throws(() => separarHechosOrden({...raw, nueva_columna: 'no clasificada'}),
    /Campo de orden sin clasificación/);
});
