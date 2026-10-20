import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import {owner,config,nuevaApp,cliente,sesion} from './helpers.js';
import {prepararContextoSondas,conceptoSonda,definicionSonda,lineaSonda,trabajoSonda,cuerpoSonda} from './captura-paridad-clinica-builder.mjs';
import {TEXTO_URGENCIA_NO_HABILITADA} from '../src/dominio/captura-urgencia-cliente.js';

// Decisión de David (2026-10-19): «Urgente» se habilita por cliente desde Configuración y está apagada hasta encenderla.
let app,http,admin,env;
before(async()=>{app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');env=await prepararContextoSondas(http,admin);});
after(async()=>{await app?.close();await owner.end();});

const estado=async()=>{const r=await http.get(admin,'/api/v1/captura/urgencia-clientes');assert.equal(r.status,200,JSON.stringify(r.body));return r.body.items.find(x=>x.id===env.customer_id);};
const guardar=(urgent_allowed,expected_revision,reason='Cambio SINTÉTICO de urgencia')=>http.post(admin,`/api/v1/captura/clientes/${env.customer_id}/urgencia`,{urgent_allowed,expected_revision,reason});
const referencias=async()=>{const r=await http.raw(admin,{url:`/api/v1/captura/referencias?context_id=${env.context}&customer_id=${env.customer_id}`,headers:{'x-order-context':env.context}});assert.equal(r.status,200,JSON.stringify(r.body));return r.body;};

test('Urgencia por cliente: apagada sin versión, se enciende con motivo y apagarla no quita la urgencia existente',async()=>{
 assert.deepEqual(await estado().then(x=>[x.urgent_allowed,x.revision]),[false,'0']);
 assert.equal((await referencias()).urgent_allowed,false);
 const item=await conceptoSonda(env,definicionSonda());
 const line=lineaSonda(item,{arch:'superior',teeth:[{tooth:11,role:'unidad'}]});
 const body=cuerpoSonda(env,[{...trabajoSonda(item,line),urgent:true}]);
 const rechazada=await env.post('/api/v1/captura/ordenes',body);
 assert.equal(rechazada.status,422,JSON.stringify(rechazada.body));
 assert.equal(rechazada.body.code,'URGENCIA_NO_HABILITADA');
 assert.equal(rechazada.body.message,TEXTO_URGENCIA_NO_HABILITADA);

 assert.equal((await guardar(true,'0','')).status,400,'sin motivo no se guarda');
 const encendida=await guardar(true,'0');assert.equal(encendida.status,200,JSON.stringify(encendida.body));assert.equal(encendida.body.revision,'1');
 assert.equal((await guardar(false,'0')).status,409,'una revisión vieja no pisa el cambio');
 assert.equal((await referencias()).urgent_allowed,true);
 const saved=await env.post('/api/v1/captura/ordenes',body);
 assert.equal(saved.status,201,JSON.stringify(saved.body));
 const id=saved.body.order_id,workId=saved.body.works[0].work_id;

 assert.equal((await guardar(false,'1')).status,200);
 let dto=await env.dto(id);
 const next=structuredClone(body);next.expected_revision=dto.revision;next.reason='Edición SINTÉTICA';next.works[0].work_id=workId;next.works[0].description='Sigue urgente SINTÉTICO';
 const conserva=await env.post(`/api/v1/captura/ordenes/${id}`,next);
 assert.equal(conserva.status,200,'el trabajo que ya era urgente la conserva');
 dto=await env.dto(id);assert.equal(dto.works[0].urgent,true);
 const otro={...trabajoSonda(item,lineaSonda(item,{arch:'superior',teeth:[{tooth:21,role:'unidad'}]})),urgent:true};
 const nueva=structuredClone(next);nueva.expected_revision=dto.revision;nueva.works.push(otro);
 const negada=await env.post(`/api/v1/captura/ordenes/${id}`,nueva);
 assert.equal(negada.status,422,JSON.stringify(negada.body));assert.equal(negada.body.code,'URGENCIA_NO_HABILITADA');
 const versiones=(await owner.query('SELECT revision::text,urgent_allowed FROM customer_urgency_versions WHERE laboratory_id=$1 AND customer_id=$2 ORDER BY revision',[config.labId,env.customer_id])).rows;
 assert.deepEqual(versiones.map(v=>[v.revision,v.urgent_allowed]),[['1',true],['2',false]]);
});
