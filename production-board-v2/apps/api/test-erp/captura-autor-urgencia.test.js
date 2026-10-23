import {habilitarUrgenciaClientesSintetica} from './captura-configuracion-fixture.js';
import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import {owner,config,nuevaApp,cliente,sesion,USERS} from './helpers.js';
import {prepararContextoSondas,conceptoSonda,definicionSonda,lineaSonda,trabajoSonda,cuerpoSonda} from './captura-paridad-clinica-builder.mjs';

let app,http,admin,env;
before(async()=>{await habilitarUrgenciaClientesSintetica(owner,config.labId,USERS.admin);app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');env=await prepararContextoSondas(http,admin);});
after(async()=>{await app?.close();await owner.end();});

test('CA-129: marca urgente conserva su autor, se limpia al retirar y se distingue del porcentaje',async()=>{
 const item=await conceptoSonda(env,definicionSonda());
 const line=lineaSonda(item,{arch:'superior',teeth:[{tooth:11,role:'unidad'}]});
 const work={...trabajoSonda(item,line),urgent:true};
 let body=cuerpoSonda(env,[work]),saved=await env.post('/api/v1/captura/ordenes',body);
 assert.equal(saved.status,201,JSON.stringify(saved.body));
 const id=saved.body.order_id,workId=saved.body.works[0].work_id;
 let dto=await env.dto(id);
 assert.equal(dto.works[0].urgent,true);
 assert.equal(dto.works[0].urgent_marked_by,USERS.admin);
 const finance=(await owner.query('SELECT urgency_set_by FROM work_admin WHERE laboratory_id=$1 AND work_id=$2',[config.labId,workId])).rows[0];
 assert.equal(finance?.urgency_set_by??null,null);
 const update=async(urgent,description)=>{
  const next=structuredClone(body);next.expected_revision=dto.revision;next.reason='Edición SINTÉTICA de urgencia';next.works[0].work_id=workId;next.works[0].urgent=urgent;next.works[0].description=description;
  const response=await env.post(`/api/v1/captura/ordenes/${id}`,next);assert.equal(response.status,200,JSON.stringify(response.body));
  dto=await env.dto(id);return dto.works[0];
 };
 assert.equal((await update(true,'Texto nuevo SINTÉTICO')).urgent_marked_by,USERS.admin);
 assert.equal((await update(false,'Sin urgencia SINTÉTICA')).urgent_marked_by,null);
 assert.equal((await update(true,'Urgencia nueva SINTÉTICA')).urgent_marked_by,USERS.admin);
 const versions=(await owner.query('SELECT urgent,urgent_marked_by FROM work_versions WHERE laboratory_id=$1 AND work_id=$2 ORDER BY work_revision',[config.labId,workId])).rows;
 assert.deepEqual(versions.map(v=>[v.urgent,v.urgent_marked_by]),[[true,USERS.admin],[true,USERS.admin],[false,null],[true,USERS.admin]]);
});
