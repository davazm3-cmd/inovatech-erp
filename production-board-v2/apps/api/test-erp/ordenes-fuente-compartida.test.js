import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import {owner,nuevaAppListasSinAtraso,cliente,sesion,capturarOrden} from './helpers.js';
let app,http,admin,recepcion,queries=0;
const original=pg.Client.prototype.query;
before(async()=>{
 pg.Client.prototype.query=function(...args){if(args[0]?.name?.startsWith('ordenes-corte'))queries++;return original.apply(this,args);};
 app=await nuevaAppListasSinAtraso();http=cliente(app);admin=await sesion('admin');recepcion=await sesion('recepcion');
});
after(async()=>{await app?.close();pg.Client.prototype.query=original;await owner.end();});
const ok=(r,status=200)=>{assert.equal(r.status,status,JSON.stringify(r.body));return r.body;};
async function all(who,filters={}){
 const cut=ok(await http.post(who,'/api/v1/tablero/ordenes/consultas',filters),201),items=[];let cursor;
 do{const p=ok(await http.get(who,`/api/v1/tablero/ordenes?consulta_id=${cut.consulta_id}&limit=50${cursor?'&cursor='+cursor:''}`));items.push(...p.items);cursor=p.next_cursor;}while(cursor);
 return {cut,items};
}
const operational=items=>items.map(({economy,...row})=>row);

test('fuente SQL única para ambas visibilidades conserva oráculo y no divulga economía',async()=>{
 const before=queries,full=await all(admin),limited=await all(recepcion);
 assert.equal(queries-before,1,'Ambas proyecciones comparten una ejecución SQL');
 assert.deepEqual(operational(full.items),operational(limited.items));
 assert.ok(full.items.every(x=>x.economy.visible));
 assert.ok(limited.items.every(x=>Object.keys(x.economy).length===1&&x.economy.visible===false));
 for(const who of [admin,recepcion]){
  const actual=who===admin?full.items:limited.items;
  const canonical=ok(await http.get(who,'/api/v1/tablero/ordenes?dias_historial=60')).items;
  assert.deepEqual(actual.map(({submitted_day,...row})=>row),canonical);
 }
 const again=await all(admin);assert.deepEqual(again.items,full.items);assert.equal(queries-before,1);
 assert.equal((await http.get(recepcion,`/api/v1/tablero/ordenes?consulta_id=${full.cut.consulta_id}&limit=50`)).status,404);
 const countBefore=queries,denied=await http.post(recepcion,'/api/v1/tablero/ordenes/consultas',{cobranza:'por-decidir'});
 assert.equal(denied.status,403);assert.equal(queries,countBefore,'El filtro económico se rechaza antes de leer fuente');
});

test('captura confirmada invalida la fuente común y cada variante conserva aislamiento de resultados',async()=>{
 const initial=await all(recepcion),order=await capturarOrden(http,recepcion,{patient:'Fuente común nueva · SINTÉTICO'}),before=queries;
 const [full,limited]=await Promise.all([all(admin),all(recepcion)]);
 assert.equal(queries-before,1,'Un cambio genera una sola nueva fuente para ambas variantes');
 assert.deepEqual(operational(full.items),operational(limited.items));
 assert.ok(limited.items.some(x=>x.order_id===order.orderId));assert.ok(!initial.items.some(x=>x.order_id===order.orderId));
 assert.ok(limited.items.every(x=>Object.keys(x.economy).length===1&&x.economy.visible===false));
 limited.items[0].works[0].name='MUTACIÓN - SINTÉTICO';
 assert.deepEqual((await all(admin)).items,full.items);
});
