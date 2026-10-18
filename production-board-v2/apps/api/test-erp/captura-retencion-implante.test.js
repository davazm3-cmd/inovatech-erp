import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import {owner,config,nuevaApp,cliente,sesion} from './helpers.js';
import {prepararContextoSondas,conceptoSonda,definicionSonda,lineaSonda,trabajoSonda,cuerpoSonda} from './captura-paridad-clinica-builder.mjs';

let app,http,admin,env;
before(async()=>{app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');env=await prepararContextoSondas(http,admin);});
after(async()=>{await app?.close();await owner.end();});

test('CA-070/V-145: API rechaza retención faltante antes de crear la orden y admite la indicada',async()=>{
 const item=await conceptoSonda(env,definicionSonda({category:'implante',display_name:'Corona sobre implante SINTÉTICA',implant_data_policy:'aviso',roles:[{role:'unidad',admits_normal:false,admits_ausente:false,admits_implante:true}]}));
 const body=()=>cuerpoSonda(env,[trabajoSonda(item,lineaSonda(item,{arch:'inferior',teeth:[{tooth:35,role:'unidad'}]}))],{states:[{tooth:35,state:'implante'}]});
 const count=async()=>(await owner.query('SELECT count(*)::int AS n FROM orders WHERE laboratory_id=$1',[config.labId])).rows[0].n;
 const beforeCount=await count(),missing=await env.post('/api/v1/captura/ordenes',body());
 assert.equal(missing.status,422,JSON.stringify(missing.body));
 assert.equal(missing.body.code,'CAMPO_OBLIGATORIO');
 assert.match(missing.body.message,/retención.*35/i);
 assert.equal(await count(),beforeCount);
 const withRetention=body();withRetention.works[0].lines[0].retention='atornillada_directa';
 const accepted=await env.post('/api/v1/captura/ordenes',withRetention);
 assert.equal(accepted.status,201,JSON.stringify(accepted.body));
 assert.equal((await env.dto(accepted.body.order_id)).works[0].lines[0].retention,'atornillada_directa');
});
