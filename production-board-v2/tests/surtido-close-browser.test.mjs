import test from 'node:test';
import assert from 'node:assert/strict';
import {startStack} from './surtido-browser-stack.mjs';

const enabled=process.env.INNOVATECH_SURTIDO_BROWSER==='1';
test('Cerrar unknown sin payload en servidor impide el envío tardío y permite una nueva intención',{skip:!enabled,timeout:120000},async t=>{
 const s=await startStack(t,'CLOSE');
 const who=await s.actor('ALMACENISTA CIERRE SINTÉTICO',[['ordenes.crear','solicitante_vinculado'],['ordenes.leer','solicitante_vinculado'],['inventario.surtir','laboratorio']]);
 const page=who.page,sku=await s.ownSku('10'),lot=await s.lot(sku.skuId,'20',who),o=await s.reserve(who,[sku.work()]);
 await s.open(page,o.order_id);await s.choose(page,1,sku.code);await s.amount(page,lot.code,1).fill('3');await s.review(page);
 let held;
 const hold=async route=>{held={key:route.request().headers()['idempotency-key'],body:route.request().postData()};await route.abort('failed');};
 await page.route('**/api/v1/inventario/surtidos',hold);
 try {
  await page.getByRole('button',{name:'Confirmar surtido',exact:true}).click();
  await page.getByRole('region',{name:'Surtido pendiente de confirmar',exact:true}).waitFor();
 } finally {await page.unroute('**/api/v1/inventario/surtidos',hold);}
 await page.reload();await page.getByRole('region',{name:'Surtido pendiente de confirmar',exact:true}).waitFor();
 assert.equal(await page.getByRole('button',{name:'Reintentar el mismo envío',exact:true}).count(),0);
 await page.getByRole('button',{name:'Resolver cerrando la clave',exact:true}).click();
 // Simular pérdida de respuesta de cierre DESPUÉS del COMMIT: no se borra la referencia.
 let closed;
 const lose=async route=>{closed=await route.fetch();await route.abort('failed');};
 await page.route('**/api/v1/inventario/surtidos/*/cerrar',lose);
 try {
  await page.getByRole('button',{name:'Confirmar cierre en servidor',exact:true}).click();
  await page.getByText(/No se confirmó el cierre/).waitFor();
  assert.equal(closed.status(),200);assert.equal((await closed.json()).status,'closed');
  assert.ok(JSON.stringify(await s.stored(page)).includes(held.key));
 } finally {await page.unroute('**/api/v1/inventario/surtidos/*/cerrar',lose);}
 await page.getByRole('button',{name:'Consultar resultado',exact:true}).click();
 await page.getByText(/La clave quedó cerrada sin surtir/).waitFor();
 assert.deepEqual(await s.stored(page),{});
 const late=await who.context.request.post(s.api('/inventario/surtidos'),{headers:{...s.writeHeaders(who,held.key),'Content-Type':'application/json'},data:held.body});
 assert.equal(late.status(),409);assert.equal((await late.json()).code,'OPERACION_CERRADA');
 assert.equal((await s.movements(o.order_id)).length,0);
 await s.choose(page,1,sku.code);await s.amount(page,lot.code,1).fill('3');await s.review(page);
 await page.getByRole('button',{name:'Confirmar surtido',exact:true}).click();
 await page.getByRole('region',{name:'Comprobante de surtido',exact:true}).waitFor();
 const movements=await s.movements(o.order_id);assert.equal(movements.length,1);assert.equal(movements[0].q,'3.0000');assert.notEqual(movements[0].operation_id,held.key);
});
