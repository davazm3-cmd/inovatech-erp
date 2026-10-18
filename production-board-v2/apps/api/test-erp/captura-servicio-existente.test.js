import {before,after,test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner,nuevaApp,cliente,sesion,config} from './helpers.js';
import {prepararContextoSondas,definicionSonda,conceptoSonda,lineaSonda,trabajoSonda,cuerpoSonda,crearSonda} from './captura-paridad-clinica-builder.mjs';

let app,env,guard,adjust,digital,original;
before(async()=>{
 app=await nuevaApp({dispatcher:false});env=await prepararContextoSondas(cliente(app),await sesion('admin'));
 guard=await conceptoSonda(env,definicionSonda({category:'guardas',display_name:'Guarda SINTÉTICA original',charge_unit:'arcada',material_mode:'incluye_material',restoration_kind:'no_aplica',allowed_arches:['superior'],double_arch:false,coverages:['completa'],roles:[]}));
 adjust=await conceptoSonda(env,definicionSonda({category:'servicios',display_name:'Ajuste de guarda SINTÉTICO',service_group:'trabajo_existente',charge_unit:'cantidad',material_mode:'no_aplica',restoration_kind:'no_aplica',roles:[]}));
 digital=await conceptoSonda(env,definicionSonda({category:'servicios',display_name:'Modelo digital SINTÉTICO',service_group:'digital',charge_unit:'cantidad',material_mode:'no_aplica',restoration_kind:'no_aplica',roles:[]}));
 const created=await crearSonda(env,cuerpoSonda(env,[trabajoSonda(guard,lineaSonda(guard,{arch:'superior',coverage:'completa'}))]));original=await env.dto(created.order_id);
});
after(async()=>{await app?.close();await owner.end();});

const serviceBody=(item,patch={})=>cuerpoSonda(env,[trabajoSonda(item,lineaSonda(item,{quantity:'1',...patch}))]);
const count=async table=>(await owner.query(`SELECT count(*)::int n FROM ${table} WHERE laboratory_id=$1`,[config.labId])).rows[0].n;

test('CA-089: ajuste conserva orden y trabajo originales, sin repetición ni retrabajo',async()=>{
 const made=await crearSonda(env,serviceBody(adjust,{target_order_id:original.order_id,target_work_id:original.works[0].work_id}));
 const saved=await env.dto(made.order_id),line=saved.works[0].lines[0];
 assert.equal(line.target_order_id,original.order_id);assert.equal(line.target_work_id,original.works[0].work_id);assert.equal(line.target_description,null);
 for(const table of ['order_repetitions','reworks'])assert.equal((await owner.query(`SELECT count(*)::int n FROM ${table} WHERE laboratory_id=$1 AND order_id=$2`,[config.labId,made.order_id])).rows[0].n,0);
});

test('CA-089: aparato externo conserva descripción y falta de objetivo devuelve V-184',async()=>{
 const saved=await crearSonda(env,serviceBody(adjust,{target_description:'Guarda externa SINTÉTICA'})),dto=await env.dto(saved.order_id);
 assert.equal(dto.works[0].lines[0].target_description,'Guarda externa SINTÉTICA');assert.equal(dto.works[0].lines[0].target_order_id,null);
 const before=await count('orders'),missing=await env.post('/api/v1/captura/ordenes',serviceBody(adjust));
 assert.equal(missing.status,422,JSON.stringify(missing.body));assert.equal(missing.body.code,'CAMPO_OBLIGATORIO');assert.equal(await count('orders'),before);
});

test('CA-089: un servicio digital rechaza referencia a trabajo ajeno',async()=>{
 const response=await env.post('/api/v1/captura/ordenes',serviceBody(digital,{target_description:'Guarda externa SINTÉTICA'}));
 assert.equal(response.status,422,JSON.stringify(response.body));assert.equal(response.body.code,'TRABAJO_OBJETIVO_INVALIDO');
});

test('CA-089: referencia a trabajo inexistente se bloquea antes de persistir',async()=>{
 const response=await env.post('/api/v1/captura/ordenes',serviceBody(adjust,{target_order_id:original.order_id,target_work_id:randomUUID()}));
 assert.equal(response.status,422,JSON.stringify(response.body));assert.equal(response.body.code,'TRABAJO_OBJETIVO_INVALIDO');
});
