import test from 'node:test';
import assert from 'node:assert/strict';
import {matriz70} from '../apps/api/test-erp/captura-paridad-clinica-api-70-casos.mjs';

test('CA000/R72: stock de fuente se conserva por diente en siete parciales y se incluye sin cantidad en tres totales',()=>{
 const cases=matriz70.filter(c=>c.plan.works.some(w=>w.stock));
 assert.deepEqual(cases.map(c=>c.id),['CASO-006','CASO-012','CASO-019','CASO-022','CASO-025','CASO-038','CASO-045','CASO-050','CASO-056','CASO-063']);
 const partial=cases.flatMap(c=>c.plan.works.filter(w=>w.stock&&!w.total));
 const total=cases.flatMap(c=>c.plan.works.filter(w=>w.stock&&w.total));
 assert.equal(partial.length,7);
 assert.equal(partial.reduce((n,w)=>n+w.teeth.length,0),29);
 assert.ok(partial.every(w=>w.teeth.every(t=>t.role==='diente_repuesto'&&t.replacement_material_code==='dientes_stock')));
 assert.equal(total.length,4);
 assert.ok(total.every(w=>w.teeth.length===0));
});
