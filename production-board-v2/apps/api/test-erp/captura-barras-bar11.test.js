// 256 · Datos de la orden de una barra (BAR-11, laboratorio 2026-11-27; propuesta aprobada por David el 2026-12-06).
// Pilar por implante (altura, diámetro y referencia opcional), color y dudas del dentista. El borrador se guarda incompleto;
// enviar o registrar exige sistema, conexión, altura y diámetro de cada implante y el color. Datos SINTÉTICOS.
import{before,after,test}from'node:test';import assert from'node:assert/strict';import{randomUUID}from'node:crypto';
import{instalarCalendarioSintetico}from'./captura-configuracion-fixture.js';
import{config,owner,USERS,nuevaApp,cliente,sesion}from'./helpers.js';
import{prepararContextoSondas,conceptoSonda,definicionSonda,lineaSonda,trabajoSonda,cuerpoSonda,cotizarSonda}from'./captura-paridad-clinica-builder.mjs';
let app,http,admin,env,barra,guia;
const lab=config.labId,sfx=randomUUID().slice(0,8),SISTEMA='bar11_sis_'+sfx,CONEXION='bar11_con_'+sfx;
before(async()=>{
 await instalarCalendarioSintetico(owner,lab,USERS.admin);
 app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');env=await prepararContextoSondas(http,admin);
 await owner.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes)VALUES($1,$2,'implante_sistemas',$3,'Sistema BAR-11 SINTÉTICO','{}'::jsonb)",[lab,randomUUID(),SISTEMA]);
 await owner.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes)VALUES($1,$2,'implante_conexiones',$3,'Conexión BAR-11 SINTÉTICA',$4::jsonb)",[lab,randomUUID(),CONEXION,JSON.stringify({sistema:SISTEMA})]);
 // Ventana de duplicados (enviar la exige), como en captura-219-pasos-trabajo.
 // y vigencia de presupuestos (convertir la exige).
 for(const [scope,payload] of [['ordenes.duplicados',{valor:72,unidad:'horas'}],['ordenes.presupuestos',{vigencia_dias:3}]]){
  const rev=(await owner.query("SELECT (coalesce(max(revision),0)+1)::text r FROM settings_versions WHERE laboratory_id=$1 AND scope=$2",[lab,scope])).rows[0].r,op=randomUUID();
  await owner.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash,status,http_status,result)VALUES($1,$2,$3,'guardarConfiguracion','BAR11-SINTETICO','confirmed',200,'{}')",[lab,USERS.admin,op]);
  await owner.query("INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason)VALUES($1,$2,$3,$4,$5,$6,'Ajuste BAR-11 SINTÉTICO')",[lab,scope,rev,payload,USERS.admin,op]);
  await owner.query("INSERT INTO settings_current(laboratory_id,scope,revision)VALUES($1,$2,$3)ON CONFLICT(laboratory_id,scope)DO UPDATE SET revision=excluded.revision",[lab,scope,rev]);}
 // Lista «Lo que envía el dentista» para Barras: sin ella guardar da CONFIGURACION_PENDIENTE.
 await owner.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes)VALUES($1,$2,'elementos_enviados',$3,'Modelo BAR-11 SINTÉTICO',$4::jsonb)",[lab,randomUUID(),'bar11_modelo_'+sfx,JSON.stringify({tipos_trabajo:['barras'],avisar_si_falta_en:[]})]);
 barra=await conceptoSonda(env,definicionSonda({category:'barras',display_name:'Barra BAR-11 SINTÉTICA '+sfx,unit:'arcada',charge_unit:'arcada',material_mode:'incluye_material',implant_data_policy:'obligatorio',
  roles:[{role:'anclaje_componente',admits_normal:false,admits_ausente:false,admits_implante:true}]}),{prices:{unico:'100.00'}});
 const r=await http.post(admin,'/api/v1/captura/configuracion/colores',{guide_id:null,expected_revision:null,label:'Guía BAR-11 SINTÉTICA '+sfx,active:true,reason:'Guía de prueba BAR-11',tones:[{code:'a2',label:'A2'}]});
 assert.equal(r.status,201,JSON.stringify(r.body));guia=r.body.guide_id;
});
after(async()=>{await app?.close();await owner.end();});

const implante=(tooth,extra={})=>({tooth,state:'implante',implant_system_catalog:'implante_sistemas',implant_system_code:SISTEMA,implant_connection_catalog:'implante_conexiones',implant_connection_code:CONEXION,...extra});
const pilar={abutment_height:'2.5',abutment_diameter:'4.8'};
function cuerpo({states,work={}}){
 const line=lineaSonda(barra,{arch:'superior',teeth:[{tooth:16,role:'anclaje_componente'},{tooth:13,role:'anclaje_componente'}]});
 const b=cuerpoSonda(env,[{...trabajoSonda(barra,line),...work}],{states,items:[{kind:'otro',other_text:'Modelo BAR-11 SINTÉTICO'}]});
 b.header.patient_reference='Paciente BAR-11 '+randomUUID().slice(0,8);return b;
}
const guardar=async b=>{const r=await env.post('/api/v1/captura/ordenes',b);assert.equal(r.status,201,JSON.stringify(r.body));return r.body;};
const revision=async id=>{const r=await http.raw(admin,{url:`/api/v1/captura/ordenes/${id}/revision`,headers:{'x-order-context':env.context}});assert.equal(r.status,200,JSON.stringify(r.body));return r.body;};
// Edición de la orden ya enviada (laboratorio): mismo cuerpo con los work_id guardados; `cambio` ajusta estados y trabajo.
async function editarEnviada(b0,id,{states,work={},reenviar=false}){
 const d=await env.dto(id),edit={...b0,tooth_states:states??b0.tooth_states,works:b0.works.map((w,i)=>({...w,work_id:d.works[i].work_id,...work})),expected_revision:d.revision,reason:'Edición BAR-11 SINTÉTICA'};
 return env.post(`/api/v1/captura/ordenes/${id}/edicion`,{edit,expected_admin_revision:d.admin_revision,reenviar,quote_reference:null,acceptance_commitments:[]});
}
const enviar=async id=>{const d=await env.dto(id);return env.post(`/api/v1/captura/ordenes/${id}/enviar`,{context_id:env.context,expected_revision:d.revision,attachment_ids:[],scan_link_ids:[]});};

test('a) el borrador se guarda incompleto; registrarlo pide sistema, conexión, pilar del implante y color de la barra',async()=>{
 const made=await guardar(cuerpo({states:[implante(13,pilar),implante(16,{implant_connection_catalog:null,implant_connection_code:null})]}));
 const r=await enviar(made.order_id);
 assert.equal(r.status,422,JSON.stringify(r.body));assert.equal(r.body.code,'DATOS_BARRA_INCOMPLETOS');
 assert.match(r.body.message,/Trabajo 1 · implante 16: falta la conexión, la altura del pilar del implante y el diámetro del pilar del implante\./);
 assert.match(r.body.message,/Trabajo 1: elige el color en el colorímetro\./);
 assert.doesNotMatch(r.body.message,/implante 13/);
 assert.equal((await env.dto(made.order_id)).cycle.review_status,'borrador','no se registró');
});

test('b) completo: guarda el pilar por implante y las dudas, los devuelve y deja registrar',async()=>{
 const made=await guardar(cuerpo({states:[implante(13,{...pilar,abutment_reference:'  REF-13  '}),implante(16,pilar)],work:{shade:{guide:guia,tone:'a2'},dentist_questions:'  ¿El 16 lleva multiunit?  '}}));
 const dto=await env.dto(made.order_id);
 const s13=dto.tooth_states.find(s=>s.tooth===13),s16=dto.tooth_states.find(s=>s.tooth===16);
 assert.deepEqual([s13.abutment_height,s13.abutment_diameter,s13.abutment_reference],['2.5','4.8','REF-13']);
 assert.equal(s16.abutment_reference,null);
 assert.equal(dto.works[0].dentist_questions,'¿El 16 lleva multiunit?');
 const r=await enviar(made.order_id);
 assert.notEqual(r.body?.code,'DATOS_BARRA_INCOMPLETOS',JSON.stringify(r.body));
 assert.equal(r.status,200,JSON.stringify(r.body));
});

test('c) medidas inválidas, pilar fuera de un implante y dudas largas se rechazan sin guardar',async()=>{
 for(const states of [[implante(13,{abutment_height:'0'}),implante(16)],[implante(13,{abutment_diameter:'4.555'}),implante(16)]]){
  const r=await env.post('/api/v1/captura/ordenes',cuerpo({states}));
  assert.equal(r.status,422,JSON.stringify(r.body));assert.equal(r.body.code,'PILAR_INVALIDO');
 }
 const r=await env.post('/api/v1/captura/ordenes',cuerpo({states:[implante(13),implante(16)],work:{dentist_questions:'x'.repeat(501)}}));
 assert.equal(r.status,400,JSON.stringify(r.body));
 await guardar(cuerpo({states:[implante(13),implante(16)]}));// deja una orden con el 13 sin pilar para la prueba de la base
 await assert.rejects(owner.query("INSERT INTO order_tooth_states(laboratory_id,order_id,header_revision,tooth,state,abutment_height)SELECT laboratory_id,order_id,header_revision,21,'ausente','3' FROM order_tooth_states WHERE tooth=13 AND abutment_height IS NULL LIMIT 1"),/order_tooth_states_abutment_only_implant/);
});

test('d) enviada: cambiar solo las dudas se guarda; las dudas no son faltante para aceptar; quitar el pilar del implante sí lo es',async()=>{
 const states=[implante(13,pilar),implante(16,pilar)],work={shade:{guide:guia,tone:'a2'},dentist_questions:'¿Primera duda?'};
 const b0=cuerpo({states,work}),made=await guardar(b0);
 {const e=await enviar(made.order_id);assert.equal(e.status,200,JSON.stringify(e.body));}
 let r=await editarEnviada(b0,made.order_id,{work:{dentist_questions:'¿Segunda duda?'}});
 assert.equal(r.status,200,JSON.stringify(r.body));
 assert.equal((await env.dto(made.order_id)).works[0].dentist_questions,'¿Segunda duda?');
 let rev=await revision(made.order_id);
 assert.ok(!(rev.missing??[]).some(m=>m.code==='DATOS_BARRA_INCOMPLETOS'),JSON.stringify(rev.missing));
 r=await editarEnviada(b0,made.order_id,{states:[implante(13,pilar),implante(16)],work:{dentist_questions:'¿Segunda duda?'}});
 assert.equal(r.status,200,JSON.stringify(r.body));
 rev=await revision(made.order_id);
 assert.ok((rev.missing??[]).some(m=>m.code==='DATOS_BARRA_INCOMPLETOS'&&/implante 16/.test(m.message)),JSON.stringify(rev.missing));
});

test('e) convertir el presupuesto de una barra incompleta da 422 y la orden no se envía',async()=>{
 const made=await guardar(cuerpo({states:[implante(13,pilar),implante(16)],work:{shade:{guide:guia,tone:'a2'}}}));
 const q=await cotizarSonda(env,made.order_id);let d=await env.dto(made.order_id);
 const pub=await env.post(`/api/v1/captura/ordenes/${made.order_id}/presupuesto/publicar`,{context_id:env.context,expected_revision:d.revision,quote_revision:q.quote_revision});
 assert.equal(pub.status,200,JSON.stringify(pub.body));
 const r=await env.post(`/api/v1/captura/ordenes/${made.order_id}/presupuesto/convertir`,{context_id:env.context,expected_revision:pub.body.revision,quote_revision:q.quote_revision,confirmed:true,confirmation_channel:'telefono',confirmed_by:'Confirmante BAR-11 SINTÉTICO',edit:null,quote_reference:null});
 assert.equal(r.status,422,JSON.stringify(r.body));assert.equal(r.body.code,'DATOS_BARRA_INCOMPLETOS');assert.match(r.body.message,/implante 16/);
 d=await env.dto(made.order_id);assert.notEqual(d.cycle.review_status,'en_revision','no se envió');
});

test('f) reenviar tras la devolución con la barra incompleta da 422 y no cambia lo guardado',async()=>{
 const b0=cuerpo({states:[implante(13,pilar),implante(16,pilar)],work:{shade:{guide:guia,tone:'a2'}}}),made=await guardar(b0);
 {const e=await enviar(made.order_id);assert.equal(e.status,200,JSON.stringify(e.body));}
 let d=await env.dto(made.order_id);
 const dev=await env.post(`/api/v1/captura/ordenes/${made.order_id}/devolucion`,{context_id:env.context,expected_revision:d.admin_revision,expected_order_revision:d.revision,observations:'Corregir BAR-11 SINTÉTICO'});
 assert.equal(dev.status,200,JSON.stringify(dev.body));
 const r=await editarEnviada(b0,made.order_id,{states:[implante(13,pilar),implante(16)],reenviar:true});
 assert.equal(r.status,422,JSON.stringify(r.body));assert.equal(r.body.code,'DATOS_BARRA_INCOMPLETOS');
 d=await env.dto(made.order_id);
 assert.equal(d.cycle.review_status,'requiere_correccion');
 assert.equal(d.tooth_states.find(x=>x.tooth===16).abutment_height,'2.5','la edición rechazada no se guardó');
});
