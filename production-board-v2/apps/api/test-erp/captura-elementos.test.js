import {before,after,test} from 'node:test';import assert from 'node:assert/strict';import {randomUUID} from 'node:crypto';
import {config,owner,nuevaApp,cliente,sesion,capturarOrden} from './helpers.js';
let app,http,recep,order;
before(async()=>{app=await nuevaApp({dispatcher:false});http=cliente(app);recep=await sesion('recepcion');order=await capturarOrden(http,recep,{patient:'Elementos SINTÉTICOS propios'});
 await owner.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes)VALUES($1,$2,'elementos_enviados',$3,'Modelo SINTÉTICO',$4)",[config.labId,randomUUID(),'mod-'+randomUUID().slice(0,8),JSON.stringify({tipos_trabajo:['fija'],avisar_si_falta_en:['fija']})]);});
after(async()=>{if(app)await app.close();await owner.end();});
test('CA132/135: aviso no bloquea, unión por tipo y nueva cabecera conserva historia',async()=>{
 const read=await http.raw(recep,{url:`/api/v1/captura/ordenes/${order.orderId}/elementos`,headers:{'x-order-context':order.contextId}});assert.equal(read.status,200,JSON.stringify(read.body));const option=read.body.available.find(x=>x.label==='Modelo SINTÉTICO');assert.ok(option);assert.ok(read.body.warnings.some(x=>x.items.includes(option.code)));
 const b={context_id:order.contextId,expected_revision:'1',reason:'Completar modelo SINTÉTICO',items:[{kind:'catalogo',item_code:option.code},{kind:'otro',other_text:'Registro SINTÉTICO'}]},key=randomUUID();
 const a=await http.post(recep,`/api/v1/captura/ordenes/${order.orderId}/elementos`,b,{key});assert.equal(a.status,200,JSON.stringify(a.body));assert.deepEqual((await http.post(recep,`/api/v1/captura/ordenes/${order.orderId}/elementos`,b,{key})).body,a.body);
 const items=(await owner.query('SELECT kind,label,other_text FROM order_sent_items WHERE laboratory_id=$1 AND order_id=$2 ORDER BY item_no',[config.labId,order.orderId])).rows;assert.deepEqual(items,[{kind:'catalogo',label:'Modelo SINTÉTICO',other_text:null},{kind:'otro',label:'Otro',other_text:'Registro SINTÉTICO'}]);
 await assert.rejects(owner.query('UPDATE order_sent_items SET label=label WHERE laboratory_id=$1 AND order_id=$2',[config.labId,order.orderId]),/immutable/);
});
test('CA132/134: Otro inválido no guarda y esquema no tiene dinero',async()=>{
 const invalid=await http.post(recep,`/api/v1/captura/ordenes/${order.orderId}/elementos`,{context_id:order.contextId,expected_revision:'2',reason:'SINTÉTICO',items:[{kind:'otro',other_text:'x'.repeat(101)}]});assert.equal(invalid.status,400);
 const columns=(await owner.query("SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name='order_sent_items'")).rows.map(x=>x.column_name);assert.ok(!columns.some(x=>/price|amount|cost|quantity/.test(x)));
});
