import {randomUUID} from 'node:crypto';
import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import {owner,config,nuevaApp,cliente,sesion} from './helpers.js';
import {prepararParidad70} from './captura-paridad-clinica-api-70-fixture.mjs';
import {casosReferencia} from './captura-paridad-clinica-api-70-casos.mjs';
import {fechaDiaTexto} from '../../../shared/fechas-texto.js';
// S29-T3: CA-121, CA-122 y CA-237 (V-050, V-328, V-329) sobre la API de captura.
let app,http,admin,fixture;
before(async()=>{app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');fixture=await prepararParidad70(http,admin,await sesion('logistica'));
 const{env}=await uno(),r=await env.post('/api/v1/configuracion/catalogos/elementos_enviados',{code:'s29-modelo',label:'Modelo SINTÉTICO S29',description:null,attributes:{tipos_trabajo:['removible'],avisar_si_falta_en:[]}});assert.equal(r.status,201,JSON.stringify(r.body));});
after(async()=>{await app?.close();await owner.end();});
const dia=async n=>(await owner.query("SELECT((clock_timestamp() AT TIME ZONE $1)::date+$2::int)::text AS d",[config.laboratoryTimezone,n])).rows[0].d;
const unico=r=>{r.body.header.patient_reference='Fechas S29 SINTÉTICO '+randomUUID();return r;};
const uno=async()=>unico(await fixture.bodyFor(casosReferencia.find(c=>c.id==='CASO-056')));
const dos=async()=>{const o=casosReferencia.find(c=>c.id==='CASO-056');return unico(await fixture.bodyFor({...o,trabajo:{...o.trabajo,arcada:'ambas',material_base_inferior:structuredClone(o.trabajo.material_base)}}));};

test('CA-122: fecha deseada de ayer se rechaza con FECHA_DESEADA_PASADA y el texto V-050',async()=>{
 const{env,body}=await uno(),ayer=await dia(-1);body.header.requested_due_date=ayer;
 const r=await env.post('/api/v1/captura/ordenes',body);
 assert.equal(r.status,422,JSON.stringify(r.body));assert.equal(r.body.code,'FECHA_DESEADA_PASADA');
 assert.equal(r.body.message,`La fecha deseada (${fechaDiaTexto(ayer)}) ya pasó. Elige hoy o una fecha posterior.`);
});
test('CA-122: fecha con hora es FORMATO_INVALIDO con el texto V-328 y +10 días se guarda',async()=>{
 const{env,body}=await uno();body.header.requested_due_date=`${await dia(5)}T10:00:00Z`;
 const r=await env.post('/api/v1/captura/ordenes',body);
 assert.equal(r.status,400,JSON.stringify(r.body));
 const f=r.body.field_errors.find(x=>x.campo==='header.requested_due_date');
 assert.equal(f.codigo,'FORMATO_INVALIDO');assert.equal(f.mensaje,'La fecha deseada lleva solo el día, sin hora.');
 const d=await dia(10),b=await uno();b.body.header.requested_due_date=d;
 const ok=await b.env.post('/api/v1/captura/ordenes',b.body);
 assert.equal(ok.status,201,JSON.stringify(ok.body));
 assert.equal((await b.env.dto(ok.body.order_id)).header.requested_due_date,d);
});
test('CA-237: un solo trabajo no admite fecha propia (V-329); dos trabajos guardan la propia',async()=>{
 const a=await uno();a.body.header.requested_due_date=await dia(8);a.body.works[0].requested_due_date=await dia(12);
 const r=await a.env.post('/api/v1/captura/ordenes',a.body);
 assert.equal(r.status,400,JSON.stringify(r.body));assert.equal(r.body.code,'CAMPO_NO_PERMITIDO');
 assert.equal(r.body.message,'La orden tiene un solo trabajo: su fecha deseada es la de la orden.');
 assert.equal(r.body.work_errors[0].codigo,'CAMPO_NO_PERMITIDO');
 const b=await dos(),f1=await dia(8),f2=await dia(12);
 b.body.header.requested_due_date=f1;b.body.works[0].requested_due_date=f2;b.body.works[1].requested_due_date=null;
 const ok=await b.env.post('/api/v1/captura/ordenes',b.body);assert.equal(ok.status,201,JSON.stringify(ok.body));
 const s=await b.env.dto(ok.body.order_id);
 assert.equal(s.header.requested_due_date,f1);assert.equal(s.works[0].requested_due_date,f2);
 const c=await dos();c.body.header.requested_due_date=f1;c.body.works[0].requested_due_date=await dia(-2);
 const p=await c.env.post('/api/v1/captura/ordenes',c.body);assert.equal(p.body.code,'FECHA_DESEADA_PASADA');
});
