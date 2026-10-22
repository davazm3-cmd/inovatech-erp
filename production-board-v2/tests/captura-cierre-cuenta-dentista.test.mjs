import test from 'node:test';
import assert from 'node:assert/strict';
import {agruparCuentaPorDentista} from '../apps/web/src/components/captura/cuentaPortal.mjs';

test('R-20: la cuenta del administrador agrupa por dentista con subtotal',()=>{
 const g=agruparCuentaPorDentista([
  {order_id:'a',dentista:'Dra. Ruiz',importe:'1100.00',pagos:'100.5',notas_credito:'0.00',saldo:'999.50'},
  {order_id:'b',dentista:'Dr. Alba',importe:'800.00',pagos:'0.00',notas_credito:'50.00',saldo:'750.00'},
  {order_id:'c',dentista:'Dra. Ruiz',importe:'900.00',pagos:'0.00',notas_credito:'0.00',saldo:'900.00'},
 ]);
 assert.deepEqual(g.map(x=>x.dentista),['Dr. Alba','Dra. Ruiz']);
 assert.deepEqual(g[1].orders.map(o=>o.order_id),['a','c'],'conserva el orden de las órdenes');
 assert.deepEqual(g[1].subtotal,{importe:'2000.00',pagos:'100.50',notas_credito:'0.00',saldo:'1899.50'});
 assert.deepEqual(g[0].subtotal.saldo,'750.00');
 assert.deepEqual(agruparCuentaPorDentista([]),[]);
});
