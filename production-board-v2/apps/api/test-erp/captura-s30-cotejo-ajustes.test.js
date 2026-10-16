import test,{before,after}from'node:test';import assert from'node:assert/strict';import{randomUUID}from'node:crypto';
import{montar,OK,CALENDARIO_BASE}from'./captura-s30-cotejo-comun.js';
import{capturarConfiguracion,restaurarConfiguracion}from'./captura-configuracion-fixture.js';
// S30-T4 (grupo AISLADO): cambia calendario, catálogo y produccion.plazos; restaura lo que cambia. Datos SINTÉTICOS.
// El calendario y los conceptos son de solo agregar: se restauran con una revisión nueva con el contenido previo.
let e,calPrevio,grant=false;const grantId=randomUUID();
before(async()=>{e=await montar();calPrevio=await e.calendarioActual();if(!calPrevio)await e.guardarCalendario(CALENDARIO_BASE());});
after(async()=>{try{if(calPrevio)await e.guardarCalendario(calPrevio.payload);}finally{if(grant)await e.owner.query("DELETE FROM user_grants WHERE laboratory_id=$1 AND id=$2",[e.config.labId,grantId]).catch(()=>{});await e?.cerrar();}});
const REC_VIE='2026-08-07T15:00:00Z';
const prop=async f=>OK(await e.revision(f.id)).date_proposals;
const conCalendario=async(mod,fn)=>{const previo=(await e.calendarioActual()).payload;const c=structuredClone(previo);mod(c);await e.guardarCalendario(c);try{return await fn();}finally{await e.guardarCalendario(previo);}};

// CA-124: cierre el día 12 -> propuesta 2026-08-17 y se guarda la revisión del calendario usada.
test('CA-124 con un cierre el 2026-08-12, recibida el 2026-08-07 con 5 días la propuesta es 2026-08-17 y guarda la revisión del calendario',async()=>{
 const f=await e.crear({days:[5],receivedAt:REC_VIE});
 await conCalendario(c=>c.dias_no_laborables.push({fecha:'2026-08-12',descripcion:'Cierre SINTÉTICO S30'}),async()=>{
  const rev=(await e.calendarioActual()).revision,[p]=await prop(f);
  assert.equal(p.proposed_due_date,'2026-08-17');assert.equal(String(p.proposal_calendar_revision),rev);});
 // Persistida en work_admin al aceptar (cierre aún vigente al aceptar).
 await conCalendario(c=>c.dias_no_laborables.push({fecha:'2026-08-12',descripcion:'Cierre SINTÉTICO S30'}),async()=>{
  const rev=(await e.calendarioActual()).revision;OK(await e.aceptar(f,await e.hoy(7)));
  const fila=(await e.owner.query('SELECT proposal_calendar_revision::text r FROM work_admin WHERE laboratory_id=$1 AND order_id=$2',[e.config.labId,f.id])).rows[0];
  assert.equal(fila.r,rev);});
});
// CA-124: feriado nuevo.
test('CA-124 un feriado nuevo no mueve el compromiso aceptado y sí recalcula la propuesta de la orden en espera',async()=>{
 const espera=await e.crear({days:[5],receivedAt:REC_VIE}),aceptada=await e.crear({days:[5],receivedAt:REC_VIE});
 const dia=await e.hoy(7);OK(await e.aceptar(aceptada,dia));
 assert.equal((await prop(espera))[0].proposed_due_date,'2026-08-14');
 await conCalendario(c=>c.dias_no_laborables.push({fecha:'2026-08-10',descripcion:'Feriado SINTÉTICO S30'}),async()=>{
  assert.equal((await prop(espera))[0].proposed_due_date,'2026-08-17','la propuesta en espera se recalcula');
  assert.equal((await e.dto(aceptada.id)).works[0].committed_due_date,dia,'el compromiso aceptado no se mueve');});
 assert.equal((await prop(espera))[0].proposed_due_date,'2026-08-14');
});
// CA-125: cambiar plazos no cambia propuestas.
test('CA-125 cambiar produccion.plazos no cambia ninguna propuesta',async()=>{
 const f=await e.crear({days:[5],receivedAt:REC_VIE}),antes=await prop(f);
 const previo=await capturarConfiguracion(e.owner,e.config.labId,['produccion.plazos']);assert.equal(previo.length,1,'la semilla trae produccion.plazos');
 const p=structuredClone(previo[0].payload);p.dias_por_linea=Object.fromEntries(Object.keys(p.dias_por_linea).map(k=>[k,p.dias_por_linea[k]+9]));
 const c=await e.owner.connect(),op=randomUUID();try{await c.query('BEGIN');
  await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash,status,http_status,result)VALUES($1,$2,$3,'guardarConfiguracion','cotejo-s30-plazos','confirmed',200,'{}')",[e.config.labId,e.USERS.admin,op]);
  const r=(await c.query("SELECT(max(revision)+1)::text r FROM settings_versions WHERE laboratory_id=$1 AND scope='produccion.plazos'",[e.config.labId])).rows[0].r;
  await c.query("INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason)VALUES($1,'produccion.plazos',$2,$3,$4,$5,'Plazos de prueba SINTÉTICOS S30')",[e.config.labId,r,JSON.stringify(p),e.USERS.admin,op]);
  await c.query("UPDATE settings_current SET revision=$2 WHERE laboratory_id=$1 AND scope='produccion.plazos'",[e.config.labId,r]);await c.query('COMMIT');}catch(err){await c.query('ROLLBACK');throw err;}finally{c.release();}
 try{assert.deepEqual(await prop(f),antes);}finally{await restaurarConfiguracion(e.owner,e.config.labId,e.USERS.admin,previo);}
});
// CA-125: un concepto sin días no se ofrece (activar sin días: captura-catalogo.test.js:65-70).
test('CA-125 un concepto sin días no se activa (409) ni se ofrece a un contexto de portal',async()=>{
 await e.owner.query("INSERT INTO user_grants(id,laboratory_id,user_id,permission,scope)VALUES($1,$2,$3,'catalogo.gestionar','laboratorio')",[grantId,e.config.labId,e.USERS.admin]);grant=true;
 const concept=(ch={})=>({category:'fija',display_name:'Sin días S30 SINTÉTICO',unit:'conjunto',details_schema_version:'sin-detalles-v1',synthetic:true,enabled:false,concept_class:'principal',charge_unit:null,material_mode:'pide_material',restoration_kind:'definitiva',business_days:null,implant_data_policy:null,retention:null,odontogram_symbol:null,odontogram_color:null,allowed_arches:[],double_arch:null,coverages:[],clinical_fields:[],size_axis:null,cut_points:[],separates_extension:null,clasp_includable:null,suggested_proof_codes:[],roles:[{role:'unidad',admits_normal:true,admits_ausente:false,admits_implante:false}],cells:[],...ch});
 const a=OK(await e.http.post(e.admin,'/api/v1/captura/catalogo',{item_id:null,expected_revision:null,reason:'Ensayo S30',concept:concept()}),201);
 const act=await e.http.post(e.admin,'/api/v1/captura/catalogo',{item_id:a.item_id,expected_revision:'1',reason:'Activar S30',concept:concept({enabled:true})});
 assert.equal(act.status,409,JSON.stringify(act.body));assert.equal(act.body.code,'CONFIGURACION_PENDIENTE');
 const ctx=randomUUID();await e.owner.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,dentist_id)VALUES($1,$2,$3,'clinic_dentist',$4,$5)",[e.config.labId,ctx,e.USERS.finanzas,e.customer,e.dentist]);
 for(const p of['orders.read','orders.create'])await e.owner.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[e.config.labId,ctx,p]);
 const lista=await e.http.raw(await e.sesion('finanzas'),{url:'/api/v1/captura/catalogo',headers:{'x-order-context':ctx}});
 assert.equal(lista.status,200,JSON.stringify(lista.body));assert.ok(!lista.body.items.some(i=>i.item_id===a.item_id||i.id===a.item_id),'el concepto sin días no se ofrece');
 // Control: un concepto completo con 0 días sí se ofrece (0 es válido).
 const cero=await e.concepto({days:0,name:'Cero días S30 SINTÉTICO'});
 const l2=await e.http.raw(await e.sesion('finanzas'),{url:'/api/v1/captura/catalogo',headers:{'x-order-context':ctx}});
 assert.ok(l2.body.items.some(i=>i.item_id===cero||i.id===cero),'0 días se ofrece');
});
