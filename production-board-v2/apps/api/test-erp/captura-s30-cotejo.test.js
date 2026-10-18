import test,{before,after}from'node:test';import assert from'node:assert/strict';import{randomUUID}from'node:crypto';
import{montar,OK,CALENDARIO_BASE}from'./captura-s30-cotejo-comun.js';
// S30-T4: cotejo por API de CA-124, CA-125, CA-126, CA-127 (CASO-064) y CA-129. Datos SINTÉTICOS.
// Solo agrega órdenes y conceptos propios; no modifica el calendario ya vigente ni el catálogo existente.
// Lo que cambia calendario, catálogo o produccion.plazos vive en captura-s30-cotejo-ajustes.test.js (grupo aislado).
// Orden: la primera prueba exige que NO exista calendario (base nueva); luego se instala el calendario lunes a viernes.
let e;before(async()=>{e=await montar();});after(async()=>{await e?.cerrar();});
const base=async()=>{if(!await e.calendarioActual())await e.guardarCalendario(CALENDARIO_BASE());};
const propuestas=async f=>{const r=OK(await e.revision(f.id));return r;};
const REC_VIE='2026-08-07T15:00:00Z',REC_SAB='2026-09-19T15:00:00Z';

// ---------------------------------------------------------------- CA-124 (R-124 · V-060)
test('CA-124 sin calendario: la aceptación da 409 CONFIGURACION_PENDIENTE y la revisión lo informa; no se supone una semana',async t=>{
 if(await e.calendarioActual())return t.skip('Ya hay calendario en la base: la prueba exige base nueva (arnés aislado).');
 const f=await e.crear({days:[5],receivedAt:REC_VIE});
 const r=await e.aceptar(f,await e.hoy(7));assert.equal(r.status,409,JSON.stringify(r.body));assert.equal(r.body.code,'CONFIGURACION_PENDIENTE');
 const rev=await propuestas(f);assert.ok(rev.constraints.some(c=>c.code==='CONFIGURACION_PENDIENTE'),JSON.stringify(rev.constraints));
 assert.equal((await e.dto(f.id)).works.length,1);
 const pend=(await e.owner.query("SELECT count(*)::int n FROM order_reviews WHERE laboratory_id=$1 AND order_id=$2",[e.config.labId,f.id])).rows[0].n;assert.equal(pend,0,'no se aceptó nada');
});
test('CA-124 V-060: el mensaje sin calendario es el texto literal de la SPEC',async t=>{
 if(await e.calendarioActual())return t.skip('Ya hay calendario en la base: la prueba exige base nueva (arnés aislado).');
 const f=await e.crear({days:[5],receivedAt:REC_VIE});const r=await e.aceptar(f,await e.hoy(7));
 assert.equal(r.body.message,'El laboratorio no tiene calendario laboral configurado; no se puede proponer la fecha compromiso.');
});
test('CA-124 hay un solo calendario vigente por laboratorio (una fila por alcance, con historial de revisiones)',async()=>{
 await base();
 const n=(await e.owner.query("SELECT count(*)::int n FROM settings_current WHERE laboratory_id=$1 AND scope='laboratorio.calendario'",[e.config.labId])).rows[0].n;assert.equal(n,1);
 await assert.rejects(e.owner.query("INSERT INTO settings_current(laboratory_id,scope,revision)VALUES($1,'laboratorio.calendario','999')",[e.config.labId]),/duplicate|violates|unique|foreign/i);
});

// ---------------------------------------------------------------- CA-126 (R-126 · CASO-020 · CASO-049 · CASO-050)
test('CA-126 CASO-020: recibida viernes 2026-08-07 con 5 días hábiles propone 2026-08-14 e identifica base, concepto, días y versiones',async()=>{
 await base();const f=await e.crear({days:[5],receivedAt:REC_VIE}),rev=await propuestas(f),[p]=rev.date_proposals;
 assert.equal(p.proposed_due_date,'2026-08-14');assert.equal(p.proposal_base_date,'2026-08-07');assert.equal(String(p.proposal_business_days),'5');
 assert.equal(p.proposal_item_id,f.items[0]);assert.equal(String(p.proposal_item_version),'1');assert.equal(p.proposal_item_name,'Concepto S30 SINTÉTICO');
 const cal=await e.calendarioActual();assert.equal(String(p.proposal_calendar_revision),cal.revision);
});
test('CA-126 CASO-049 y CASO-050: recibidas sábado 2026-09-19 con 7 y 10 días hábiles proponen 2026-09-29 y 2026-10-02',async()=>{
 await base();const f=await e.crear({days:[7,10],receivedAt:REC_SAB}),rev=await propuestas(f),s=await e.dto(f.id);
 const por=Object.fromEntries(rev.date_proposals.map(p=>[p.work_id,p.proposed_due_date]));assert.equal(por[s.works[0].work_id],'2026-09-29');assert.equal(por[s.works[1].work_id],'2026-10-02');
});
test('CA-126 recibida en sábado con 0 días propone el lunes 2026-09-21 y el 0 es un plazo válido',async()=>{
 await base();const f=await e.crear({days:[0],receivedAt:REC_SAB}),[p]=(await propuestas(f)).date_proposals;
 assert.equal(p.proposed_due_date,'2026-09-21');assert.equal(String(p.proposal_business_days),'0');
});
test('CA-126 un trabajo con dos conceptos toma el más lento y lo identifica',async()=>{
 await base();const f=await e.crear({days:[5],receivedAt:REC_VIE});
 const lento=await e.concepto({days:7,name:'Concepto lento S30 SINTÉTICO'});
 const s=await e.dto(f.id);assert.equal(s.works.length,1);
 // Dos conceptos en un mismo trabajo: se comprueba la regla del dominio contra los datos reales de la base (la orden de un solo concepto ya dio 5 días).
 const {proponerFechasCaptura}=await import('../src/dominio/captura-fechas.js');
 const r=await proponerFechasCaptura(e.owner,e.config,{received_at:REC_VIE,trabajos:[{id:s.works[0].work_id,conceptos:[{item_id:f.items[0],item_version:'1',business_days:5,item_name:'Rápido'},{item_id:lento,item_version:'1',business_days:7,item_name:'Concepto lento S30 SINTÉTICO'}]}]});
 assert.equal(r[0].proposed_due_date,'2026-08-18');assert.equal(r[0].proposal_item_id,lento);assert.equal(r[0].proposal_item_name,'Concepto lento S30 SINTÉTICO');
});
test('CA-126 la urgencia y una prueba no mueven la fecha propuesta',async()=>{
 await base();const a=await e.crear({days:[5],receivedAt:REC_VIE}),b=await e.crear({days:[5],receivedAt:REC_VIE,urgent:[true],quote:false});
 const sb=await e.dto(b.id);
 OK(await e.post(`/api/v1/captura/ordenes/${b.id}/urgencia`,{context_id:e.context,expected_revision:sb.works[0].admin_revision,work_id:sb.works[0].work_id,pct:'30',reason:'Urgencia fijada S30 SINTÉTICA'}));
 const code='p-'+randomUUID().slice(0,8);await e.owner.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes)VALUES($1,$2,'pruebas',$3,'Prueba S30 SINTÉTICA',$4)",[e.config.labId,randomUUID(),code,JSON.stringify({tipos_trabajo:['fija']})]);
 OK(await e.post(`/api/v1/captura/ordenes/${b.id}/pruebas`,{context_id:e.context,kind:'catalogo',proof_code:code,work_id:sb.works[0].work_id}),201);
 const pa=(await propuestas(a)).date_proposals[0],pb=(await propuestas(b)).date_proposals[0];
 assert.equal(pa.proposed_due_date,'2026-08-14');assert.equal(pb.proposed_due_date,'2026-08-14');
});
test('CA-126 sin recepción no hay fecha propuesta por trabajo (el aviso por API va aparte; ver el todo siguiente). Ya cubierto en captura-revision.test.js:91',async()=>{
 await base();const f=await e.crear({days:[5],receivedAt:null,send:false}),rev=await propuestas(f);
 assert.equal(rev.date_proposals.length,1);assert.equal(rev.date_proposals[0].proposed_due_date,null);
});
test('CA-126 sin recepción la revisión por API informa «Falta registrar la recepción» en cada trabajo sin fecha propuesta',async()=>{
 await base();const f=await e.crear({days:[5],receivedAt:null,send:false}),rev=await propuestas(f);
 assert.equal(rev.date_proposals.length,1);assert.equal(rev.date_proposals[0].proposed_due_date,null);assert.equal(rev.date_proposals[0].aviso,'Falta registrar la recepción');
});

// ---------------------------------------------------------------- CA-127 (solo CASO-064 · A-14)
test('CA-127 CASO-064: recepción 2026-09-29 y compromiso 2026-09-14 se rechaza con COMPROMISO_ANTES_DE_RECEPCION (V-055)',async()=>{
 await base();const f=await e.crear({days:[7],receivedAt:'2026-09-29T15:00:00Z'});
 const r=await e.aceptar(f,'2026-09-14');
 assert.ok([409,422].includes(r.status),JSON.stringify(r.body));
 const errores=r.body.acceptance_errors??[r.body];const err=errores.find(x=>x.code==='COMPROMISO_ANTES_DE_RECEPCION');assert.ok(err,JSON.stringify(r.body));
 assert.equal(err.message,'La fecha compromiso (2026-09-14) es anterior a la recepción (2026-09-29). Revise las dos fechas.');
 assert.equal((await e.owner.query("SELECT count(*)::int n FROM order_reviews WHERE laboratory_id=$1 AND order_id=$2",[e.config.labId,f.id])).rows[0].n,0,'no se aceptó');
});
// El 422 de V-055 es del cambio de compromiso ya aceptado (captura-s30-compromiso.test.js:65); en la aceptación la SPEC (§6478, V-252) agrupa los errores en 409 ACEPTACION_INCOMPLETA y el código viaja en acceptance_errors, que es lo que verifica la prueba anterior.
test('CA-127 la fecha compromiso de la orden es la más tardía de sus trabajos (CASO-049/050: 2026-10-02 en el dominio, tests/captura-fechas.test.mjs:46)',async()=>{
 await base();const f=await e.crear({days:[7,10],receivedAt:REC_SAB}),a=await e.hoy(7),b=await e.hoy(10);
 OK(await e.aceptar(f,[a,b]));
 const fila=(await e.owner.query('SELECT committed_due_date::text d FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[e.config.labId,f.id])).rows[0];assert.equal(fila.d,b);
 const dto=await e.dto(f.id);const fechas=dto.works.map(w=>w.committed_due_date).sort();assert.deepEqual(fechas,[a,b]);
 if(dto.committed_due_date!==undefined)assert.equal(dto.committed_due_date,b);
});

// ---------------------------------------------------------------- CA-129 (R-129 · V-086)
const portalOrden=async({kind,user,extra={}})=>{
 const s=await e.sesion(user),ctx=randomUUID(),item=await e.concepto({days:1});
 await e.owner.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,dentist_id,capture_duty)VALUES($1,$2,$3,$4,$5,$6,$7)",[e.config.labId,ctx,e.USERS[user],kind,e.customer,kind==='clinic_dentist'?e.dentist:null,kind==='lab_staff'?'reception':null]);
 for(const p of['orders.read','orders.create',...(['clinic_staff','clinic_dentist'].includes(kind)?[]:['orders.economy.read'])])await e.owner.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[e.config.labId,ctx,p]);
 const body={contract_version:'2',context_id:ctx,customer_id:e.customer,header:{patient_reference:'S30 portal SINTÉTICO '+randomUUID(),requesting_dentist_id:e.dentist,dentition:'adulta',received_at:null,requested_due_date:null,instructions:null},sent_items:[],tooth_states:[],works:[{client_work_key:randomUUID(),catalog_item_id:item,catalog_item_version:'1',quantity:'1',description:null,instructions:null,urgent:true,requested_due_date:null,lines:[{line_no:1,line_key:randomUUID(),catalog_item_id:item,catalog_item_version:'1',restoration_kind:'definitiva',clinical_data:{},teeth:[{tooth:11,role:'unidad'}],connectors:[]}]}]};
 const h={extraHeaders:{'x-order-context':ctx}};
 const prev=kind==='lab_staff'?{status:200,body:{}}:await e.http.post(s,'/api/v1/captura/ordenes/cotizacion-previa',body,{...h,key:randomUUID()});
 return{s,ctx,body,h,prev,crear:b=>e.http.post(s,'/api/v1/captura/ordenes',{...b,...(prev.status===200&&prev.body?.quote_reference?{quote_reference:prev.body.quote_reference}:{})},{...h,key:randomUUID()})};
};
const politicaAmbos=async()=>{const rev=(await e.owner.query('SELECT revision::text FROM customer_portal_settings WHERE laboratory_id=$1 AND customer_id=$2',[e.config.labId,e.customer])).rows[0]?.revision??'0';
 OK(await e.http.post(e.admin,`/api/v1/captura/clientes/${e.customer}/politicas`,{who_creates_orders:'ambos',clinic_approves_orders:false,visibility:['ordenes'],budget_visibility:'todos',budget_user_id:null,branch_required:false,expected_revision:rev,reason:'Política SINTÉTICA S30'}));};
const autores=async work=>(await e.owner.query('SELECT v.urgent_marked_by,wa.urgency_set_by,wa.urgency_pct::text pct FROM works w JOIN work_versions v ON(v.laboratory_id,v.work_id,v.work_revision)=(w.laboratory_id,w.id,w.work_revision)LEFT JOIN work_admin wa ON(wa.laboratory_id,wa.work_id)=(w.laboratory_id,w.id)WHERE w.laboratory_id=$1 AND w.id=$2',[e.config.labId,work])).rows[0];
for(const [titulo,kind,user] of [['dentista (clinic_dentist)','clinic_dentist','finanzas'],['personal de la clínica (clinic_staff)','clinic_staff','logistica'],['recepción telefónica del laboratorio (lab_staff)','lab_staff','recepcion']]){
 test(`CA-129 urgente marcada por ${titulo}: urgent_marked_by es el usuario real y no se fija ningún porcentaje`,async()=>{
  await base();await politicaAmbos();const o=await portalOrden({kind,user});
  let creada;
  creada=await o.crear(o.body);
  OK(creada,201);const work=creada.body.works[0].work_id;const a=await autores(work);
  assert.equal(a.urgent_marked_by,e.USERS[user]);assert.equal(a.urgency_set_by??null,null);assert.equal(a.pct??null,null);
 });
}
test('CA-129 el laboratorio fija el % y quedan dos autores distintos: quien marcó y quien fijó el porcentaje (ya cubierto con administración en captura-autor-urgencia.test.js:10 y con portal en captura-urgencia-portal.test.js, R233)',async()=>{
 await base();const f=await e.crear({days:[5],receivedAt:REC_VIE,urgent:[true],quote:false}),s=await e.dto(f.id);
 OK(await e.post(`/api/v1/captura/ordenes/${f.id}/urgencia`,{context_id:e.context,expected_revision:s.works[0].admin_revision,work_id:s.works[0].work_id,pct:'20',reason:'Urgencia fijada S30 SINTÉTICA'}));
 const a=await autores(s.works[0].work_id);assert.equal(a.urgent_marked_by,e.USERS.admin);assert.equal(a.urgency_set_by,e.USERS.admin);assert.equal(a.pct,'20.00');
});
test('CA-129 V-086: un portal que envía un % en el pedido recibe 400 CAMPO_NO_PERMITIDO y no se guarda la orden',async()=>{
 await base();await politicaAmbos();const o=await portalOrden({kind:'clinic_staff',user:'logistica'});
 const antes=(await e.owner.query('SELECT count(*)::int n FROM orders WHERE laboratory_id=$1',[e.config.labId])).rows[0].n;
 for(const campo of['urgency_pct','pct']){
  const b={...o.body,works:[{...o.body.works[0],[campo]:'20'}]};
  const r=await o.crear(b);assert.equal(r.status,400,JSON.stringify(r.body));
  assert.ok([...(r.body.field_errors??[]),...(r.body.work_errors??[])].some(x=>x.codigo==='CAMPO_NO_PERMITIDO'),JSON.stringify(r.body));
 }
 assert.equal((await e.owner.query('SELECT count(*)::int n FROM orders WHERE laboratory_id=$1',[e.config.labId])).rows[0].n,antes);
});
