import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import {owner,config,nuevaApp,cliente,sesion} from './helpers.js';
import {prepararContextoSondas,conceptoSonda,definicionSonda,lineaSonda,trabajoSonda,cuerpoSonda} from './captura-paridad-clinica-builder.mjs';

let app,http,admin,env,item;
before(async()=>{
 app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');env=await prepararContextoSondas(http,admin);
 item=await conceptoSonda(env,definicionSonda({category:'fija',display_name:'Concepto por cantidad CA-248 SINTÉTICO',charge_unit:'cantidad',restoration_kind:'no_aplica'}));
});
after(async()=>{await app?.close();await owner.end();});
const scope='/api/v1/configuracion/ajustes/captura.cantidades';
const count=async()=>Number((await owner.query('SELECT count(*) AS n FROM orders WHERE laboratory_id=$1',[config.labId])).rows[0].n);
const body=quantity=>cuerpoSonda(env,[trabajoSonda(item,lineaSonda(item,{quantity,teeth:[{tooth:11,role:'unidad'}]}))]);
const configure=async tope_por_linea=>{
 const current=await http.get(admin,scope);assert.equal(current.status,200,JSON.stringify(current.body));
 const saved=await http.post(admin,scope,{expected_revision:current.body.revision,payload:{tope_por_linea},reason:'Tope CA-248 SINTÉTICO'});
 assert.equal(saved.status,200,JSON.stringify(saved.body));return saved.body;
};

test('CA-248: configuración versionada, 50 entra y 51 rechaza sin orden parcial',async()=>{
 const initial=await http.get(admin,scope);assert.equal(initial.status,200);assert.equal(initial.body.configurado,false);
 await configure(50);
 const refs=await http.raw(admin,{url:`/api/v1/captura/referencias?context_id=${env.context}&customer_id=${env.customer_id}`,headers:{'x-order-context':env.context}});
 assert.equal(refs.status,200,JSON.stringify(refs.body));assert.equal(refs.body.tope_por_linea,50);
 const original=body('50'),accepted=await env.post('/api/v1/captura/ordenes',original);assert.equal(accepted.status,201,JSON.stringify(accepted.body));
 const stored=await env.dto(accepted.body.order_id);assert.equal(stored.works[0].lines[0].quantity,'50');
 const before=await count(),rejected=await env.post('/api/v1/captura/ordenes',body('51'));
 assert.equal(rejected.status,422,JSON.stringify(rejected.body));assert.equal(rejected.body.code,'CANTIDAD_INVALIDA');
 assert.equal(rejected.body.message,'La cantidad máxima es 50.');assert.equal(await count(),before);
 const prepare=await env.post('/api/v1/captura/preparaciones',{context_id:env.context,customer_id:env.customer_id,requesting_dentist_id:env.dentist_id});
 assert.equal(prepare.status,201,JSON.stringify(prepare.body));
 const direct=await env.post('/api/v1/captura/ordenes/alta-directa',{...body('51'),preparation_id:prepare.body.preparation_id,attachment_ids:[],scan_link_ids:[],action:'registrar'});
 assert.equal(direct.status,422,JSON.stringify(direct.body));assert.equal(direct.body.code,'CANTIDAD_INVALIDA');
 assert.equal(direct.body.message,'La cantidad máxima es 50.');assert.equal(await count(),before);
 const edited={...original,expected_revision:accepted.body.revision,reason:'Intento CA-248 SINTÉTICO',works:[{...original.works[0],work_id:accepted.body.works[0].work_id,lines:[{...original.works[0].lines[0],quantity:'51'}]}]};
 const edit=await env.post(`/api/v1/captura/ordenes/${accepted.body.order_id}`,edited);
 assert.equal(edit.status,422,JSON.stringify(edit.body));assert.equal(edit.body.code,'CANTIDAD_INVALIDA');
 assert.equal(edit.body.message,'La cantidad máxima es 50.');
 assert.equal((await env.dto(accepted.body.order_id)).works[0].lines[0].quantity,'50');
});

test('CA-248: sin tope se guarda 120 y un decimal sigue inválido',async()=>{
 await configure(null);
 const refs=await http.raw(admin,{url:`/api/v1/captura/referencias?context_id=${env.context}&customer_id=${env.customer_id}`,headers:{'x-order-context':env.context}});
 assert.equal(refs.status,200,JSON.stringify(refs.body));assert.equal(refs.body.tope_por_linea,null);
 const original=body('120'),accepted=await env.post('/api/v1/captura/ordenes',original);assert.equal(accepted.status,201,JSON.stringify(accepted.body));
 assert.equal((await env.dto(accepted.body.order_id)).works[0].lines[0].quantity,'120');
 await configure(50);
 const edit={...original,expected_revision:accepted.body.revision,reason:'Otra edición CA-248 SINTÉTICA',
  header:{...original.header,instructions:'Campo ajeno a la cantidad SINTÉTICO'},
  works:[{...original.works[0],work_id:accepted.body.works[0].work_id}]};
 const preserved=await env.post(`/api/v1/captura/ordenes/${accepted.body.order_id}`,edit);
 assert.equal(preserved.status,200,JSON.stringify(preserved.body));
 assert.equal((await env.dto(accepted.body.order_id)).works[0].lines[0].quantity,'120');
 const changed={...edit,expected_revision:preserved.body.revision,works:[{...edit.works[0],lines:[{...edit.works[0].lines[0],quantity:'121'}]}]};
 const rejectedChange=await env.post(`/api/v1/captura/ordenes/${accepted.body.order_id}`,changed);
 assert.equal(rejectedChange.status,422,JSON.stringify(rejectedChange.body));assert.equal(rejectedChange.body.code,'CANTIDAD_INVALIDA');
 assert.equal(rejectedChange.body.message,'La cantidad máxima es 50.');
 await configure(null);
 const rejected=await env.post('/api/v1/captura/ordenes',body('1.5'));assert.equal(rejected.status,422,JSON.stringify(rejected.body));
 assert.equal(rejected.body.code,'CANTIDAD_INVALIDA');
});
