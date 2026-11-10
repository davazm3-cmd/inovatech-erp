import {randomUUID} from 'node:crypto';
import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import {owner,config,nuevaApp,cliente,sesion} from './helpers.js';
import {prepararParidad70} from './captura-paridad-clinica-api-70-fixture.mjs';
import {casosReferencia} from './captura-paridad-clinica-api-70-casos.mjs';
// S41-T4: CA-237 (R-237, DEC-CAP-95): al aceptar, el laboratorio responde a la fecha deseada de cada trabajo.
let app,http,admin,fixture;
before(async()=>{app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');fixture=await prepararParidad70(http,admin,await sesion('logistica'));});
after(async()=>{await app?.close();await owner.end();});
const dia=async n=>(await owner.query("SELECT((clock_timestamp() AT TIME ZONE $1)::date+$2::int)::text AS d",[config.laboratoryTimezone,n])).rows[0].d;
const origen=casosReferencia.find(c=>c.id==='CASO-056');
const armar=async(trabajos)=>{
 const src=trabajos===2?{...origen,trabajo:{...origen.trabajo,arcada:'ambas',material_base_inferior:structuredClone(origen.trabajo.material_base)}}:origen;
 const r=await fixture.bodyFor(src);r.body.header.patient_reference='Fecha trabajo S41 SINTÉTICO '+randomUUID();
 const item=await r.env.post('/api/v1/configuracion/catalogos/elementos_enviados',{code:'s41-'+randomUUID().slice(0,8),label:'Modelo SINTÉTICO S41',description:null,attributes:{tipos_trabajo:['removible'],avisar_si_falta_en:[]}});
 assert.equal(item.status,201,JSON.stringify(item.body));
 r.body.works.forEach(w=>{w.urgent=false;});assert.equal(r.body.works.length,trabajos);return r;
};
const hastaEnviada=async(env,body)=>{
 const c=await env.post('/api/v1/captura/ordenes',body);assert.equal(c.status,201,JSON.stringify(c.body));
 const id=c.body.order_id;let s=await env.dto(id);
 const q=await env.post(`/api/v1/captura/ordenes/${id}/cotizacion`,{context_id:env.context,expected_revision:s.admin_revision,kind:'guardada',reason:null});assert.equal(q.status,201,JSON.stringify(q.body));
 s=await env.dto(id);const e=await env.post(`/api/v1/captura/ordenes/${id}/enviar`,{context_id:env.context,expected_revision:s.revision});assert.equal(e.status,200,JSON.stringify(e.body));
 return{id,quote:q.body.quote_revision,works:c.body.works.map(w=>w.work_id)};
};
const aceptar=async(env,f,commitments)=>{const s=await env.dto(f.id);
 return env.post(`/api/v1/captura/ordenes/${f.id}/aceptacion`,{context_id:env.context,expected_revision:s.admin_revision,expected_order_revision:s.revision,quote_revision:f.quote,priority:'normal',site_id:null,observations:null,commitments});};
const filas=async id=>(await owner.query(`SELECT rw.work_id,rw.requested_due_date::text AS pedida,rw.committed_due_date::text AS compromiso,rw.requested_due_date_response AS respuesta,r.requested_due_date_response AS respuesta_orden
 FROM order_review_works rw JOIN order_reviews r ON(r.laboratory_id,r.id)=(rw.laboratory_id,rw.review_id) JOIN works w ON(w.laboratory_id,w.id)=(rw.laboratory_id,rw.work_id)
 WHERE rw.laboratory_id=$1 AND rw.order_id=$2 AND r.outcome='conforme' ORDER BY w.position`,[config.labId,id])).rows;

test('CA-237: dos trabajos, una fila de respuesta por trabajo con su propia fecha deseada (aceptada y contrapropuesta)',async()=>{
 const{env,body}=await armar(2),orden=await dia(10),propia=await dia(14),compromiso2=await dia(21);
 body.header.requested_due_date=orden;body.works[0].requested_due_date=propia;body.works[1].requested_due_date=null;
 const f=await hastaEnviada(env,body);
 const mal=await aceptar(env,f,[{work_id:f.works[0],committed_due_date:propia,requested_due_date_response:'contrapropuesta',reason_code:'otro',reason:'Respuesta SINTÉTICA equivocada'},{work_id:f.works[1],committed_due_date:compromiso2,requested_due_date_response:'contrapropuesta',reason_code:'otro',reason:'Compromiso SINTÉTICO posterior'}]);
 assert.equal(mal.status,409,JSON.stringify(mal.body));
 assert.ok((mal.body.acceptance_errors??[]).some(e=>e.code==='FECHA_DESEADA_RESPUESTA_INVALIDA'),JSON.stringify(mal.body));
 assert.deepEqual(await filas(f.id),[]);
 const ok=await aceptar(env,f,[{work_id:f.works[0],committed_due_date:propia,requested_due_date_response:'aceptada',reason_code:'otro',reason:'Compromiso SINTÉTICO igual a la fecha pedida'},{work_id:f.works[1],committed_due_date:compromiso2,requested_due_date_response:'contrapropuesta',reason_code:'otro',reason:'Compromiso SINTÉTICO posterior a la fecha pedida'}]);
 assert.equal(ok.status,200,JSON.stringify(ok.body));
 const r=await filas(f.id);assert.equal(r.length,2);
 assert.deepEqual(r.map(x=>[x.pedida,x.compromiso,x.respuesta]),[[propia,propia,'aceptada'],[orden,compromiso2,'contrapropuesta']]);
 assert.ok(r.every(x=>x.respuesta_orden===null),'con varios trabajos la respuesta no vive en order_reviews');
});
test('CA-237: un solo trabajo guarda una sola respuesta, con la fecha deseada de la orden',async()=>{
 const{env,body}=await armar(1),orden=await dia(10);body.header.requested_due_date=orden;
 const f=await hastaEnviada(env,body);
 const ok=await aceptar(env,f,[{work_id:f.works[0],committed_due_date:orden,requested_due_date_response:'aceptada',reason_code:'otro',reason:'Compromiso SINTÉTICO igual a la fecha pedida'}]);
 assert.equal(ok.status,200,JSON.stringify(ok.body));
 const r=await filas(f.id);assert.equal(r.length,1);assert.deepEqual([r[0].pedida,r[0].respuesta],[orden,'aceptada']);
});
