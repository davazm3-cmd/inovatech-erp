// 274 · Sprint 1 de la orden (David, 2026-12-18). Datos SINTÉTICOS.
// PRO-19 c (laboratorio 2026-12-17): la orden dice si llega analógica o digital; se propone con lo que trae y se puede cambiar;
// la versión nueva de la cabecera la conserva; sin entrada no se registra.
// BAR-18 a BAR-20 (laboratorio 2026-12-17): un trabajo de Implante con 4 implantes o más es barra; la orden no se acepta mientras
// no se cambie por un trabajo de Barras (se agrega la barra y se retira el Implante), y al cambiarlo el laboratorio se le avisa al dentista.
import{before,after,test}from'node:test';import assert from'node:assert/strict';import{randomUUID}from'node:crypto';
import{instalarCalendarioSintetico}from'./captura-configuracion-fixture.js';
import{config,owner,USERS,nuevaApp,cliente,sesion}from'./helpers.js';
import{prepararContextoSondas,conceptoSonda,definicionSonda,lineaSonda,trabajoSonda,cuerpoSonda}from'./captura-paridad-clinica-builder.mjs';
let app,http,admin,env,corona,barra,guia,portalUser,portalPrevio;
const lab=config.labId,sfx=randomUUID().slice(0,8),SISTEMA='s1_sis_'+sfx,CONEXION='s1_con_'+sfx;
const rol=role=>({role,admits_normal:false,admits_ausente:false,admits_implante:true});
before(async()=>{
 await instalarCalendarioSintetico(owner,lab,USERS.admin);
 app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');env=await prepararContextoSondas(http,admin);
 await owner.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes)VALUES($1,$2,'implante_sistemas',$3,'Sistema S1 SINTÉTICO','{}'::jsonb)",[lab,randomUUID(),SISTEMA]);
 await owner.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes)VALUES($1,$2,'implante_conexiones',$3,'Conexión S1 SINTÉTICA',$4::jsonb)",[lab,randomUUID(),CONEXION,JSON.stringify({sistema:SISTEMA})]);
 for(const [scope,payload] of [['ordenes.duplicados',{valor:72,unidad:'horas'}]]){
  const rev=(await owner.query("SELECT (coalesce(max(revision),0)+1)::text r FROM settings_versions WHERE laboratory_id=$1 AND scope=$2",[lab,scope])).rows[0].r,op=randomUUID();
  await owner.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash,status,http_status,result)VALUES($1,$2,$3,'guardarConfiguracion','S1-SINTETICO','confirmed',200,'{}')",[lab,USERS.admin,op]);
  await owner.query("INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason)VALUES($1,$2,$3,$4,$5,$6,'Ajuste S1 SINTÉTICO')",[lab,scope,rev,payload,USERS.admin,op]);
  await owner.query("INSERT INTO settings_current(laboratory_id,scope,revision)VALUES($1,$2,$3)ON CONFLICT(laboratory_id,scope)DO UPDATE SET revision=excluded.revision",[lab,scope,rev]);}
 await owner.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes)VALUES($1,$2,'elementos_enviados',$3,'Modelo S1 SINTÉTICO',$4::jsonb)",[lab,randomUUID(),'s1_modelo_'+sfx,JSON.stringify({tipos_trabajo:['implante','barras'],avisar_si_falta_en:[]})]);
 corona=await conceptoSonda(env,definicionSonda({category:'implante',display_name:'Corona sobre implante S1 SINTÉTICA '+sfx,implant_data_policy:'obligatorio',roles:[rol('unidad')]}),{prices:{unico:'1200.00'}});
 barra=await conceptoSonda(env,definicionSonda({category:'barras',display_name:'Barra S1 SINTÉTICA '+sfx,unit:'arcada',charge_unit:'arcada',material_mode:'incluye_material',implant_data_policy:'obligatorio',roles:[rol('anclaje_componente')]}),{prices:{unico:'100.00'}});
 const r=await http.post(admin,'/api/v1/captura/configuracion/colores',{guide_id:null,expected_revision:null,label:'Guía S1 SINTÉTICA '+sfx,active:true,reason:'Guía de prueba S1',tones:[{code:'a2',label:'A2'}]});
 assert.equal(r.status,201,JSON.stringify(r.body));guia=r.body.guide_id;
 // Quien recibe el aviso del cambio a barra: una cuenta del portal del mismo cliente.
 const kind=(await owner.query('SELECT kind FROM customers WHERE laboratory_id=$1 AND id=$2',[lab,env.customer_id])).rows[0].kind;
 portalUser=randomUUID();const ctx=randomUUID();
 await owner.query('INSERT INTO users(laboratory_id,id,display_name) VALUES($1,$2,$3)',[lab,portalUser,'Portal S1 SINTÉTICO']);
 await owner.query('INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,dentist_id) VALUES($1,$2,$3,$4,$5,$6)',[lab,ctx,portalUser,kind==='clinic'?'clinic_admin':'independent_dentist',env.customer_id,kind==='clinic'?null:env.dentist_id]);
 await owner.query("INSERT INTO order_context_grants(laboratory_id,context_id,permission) VALUES($1,$2,'orders.read')",[lab,ctx]);
 // El aviso exige el portal del cliente confirmado y con órdenes visibles; se deja como estaba al terminar.
 portalPrevio=(await owner.query('SELECT capture_confirmed_at,visibility FROM customer_portal_settings WHERE laboratory_id=$1 AND customer_id=$2',[lab,env.customer_id])).rows[0]??null;
 if(portalPrevio)await owner.query("UPDATE customer_portal_settings SET capture_confirmed_at=coalesce(capture_confirmed_at,clock_timestamp()),visibility=CASE WHEN 'ordenes'=ANY(visibility) THEN visibility ELSE array_append(visibility,'ordenes') END,revision=revision+1 WHERE laboratory_id=$1 AND customer_id=$2",[lab,env.customer_id]);
 else await owner.query("INSERT INTO customer_portal_settings(laboratory_id,customer_id,visibility,capture_confirmed_at) VALUES($1,$2,ARRAY['ordenes'],clock_timestamp())",[lab,env.customer_id]);
});
after(async()=>{
 if(env){if(portalPrevio)await owner.query('UPDATE customer_portal_settings SET capture_confirmed_at=$3,visibility=$4,revision=revision+1 WHERE laboratory_id=$1 AND customer_id=$2',[lab,env.customer_id,portalPrevio.capture_confirmed_at,portalPrevio.visibility]);
  else await owner.query('DELETE FROM customer_portal_settings WHERE laboratory_id=$1 AND customer_id=$2',[lab,env.customer_id]);}
 await app?.close();await owner.end();
});

const implante=tooth=>({tooth,state:'implante',implant_system_catalog:'implante_sistemas',implant_system_code:SISTEMA,implant_connection_catalog:'implante_conexiones',implant_connection_code:CONEXION,abutment_height:'2.5',abutment_diameter:'4.8'});
const DIENTES=[13,15,23,25];
function cuerpoImplante(dientes,{items=[{kind:'otro',other_text:'Modelo S1 SINTÉTICO'}],entry_mode}={}){
 const lines=[lineaSonda(corona,{arch:'superior',retention:'atornillada_directa',teeth:dientes.map(tooth=>({tooth,role:'unidad'}))})];
 const b=cuerpoSonda(env,[{...trabajoSonda(corona,lines[0]),lines,shade:{guide:guia,tone:'a2'}}],{states:dientes.map(implante),items});
 b.header.patient_reference='Paciente S1 '+randomUUID().slice(0,8);if(entry_mode!==undefined)b.header.entry_mode=entry_mode;return b;
}
const guardar=async b=>{const r=await env.post('/api/v1/captura/ordenes',b);assert.equal(r.status,201,JSON.stringify(r.body));return r.body;};
const enviar=async id=>{const d=await env.dto(id);return env.post(`/api/v1/captura/ordenes/${id}/enviar`,{context_id:env.context,expected_revision:d.revision,attachment_ids:[],scan_link_ids:[]});};
const revision=async id=>{const r=await http.raw(admin,{url:`/api/v1/captura/ordenes/${id}/revision`,headers:{'x-order-context':env.context}});assert.equal(r.status,200,JSON.stringify(r.body));return r.body;};
async function editar(b0,id,{header={},works=null}={}){
 const d=await env.dto(id),edit={...b0,header:{...b0.header,...header},works:(works??b0.works).map((w,i)=>({...w,...(d.works[i]?{work_id:d.works[i].work_id}:{})})),expected_revision:d.revision,reason:'Edición S1 SINTÉTICA'};
 return env.post(`/api/v1/captura/ordenes/${id}/edicion`,{edit,expected_admin_revision:d.admin_revision,reenviar:false,quote_reference:null,acceptance_commitments:[]});
}

test('a) PRO-19 c: sin elegir se propone por lo que envía el dentista; lo elegido se guarda y sobrevive a otra versión de la cabecera',async()=>{
 const made=await guardar(cuerpoImplante([13]));
 let d=await env.dto(made.order_id);
 assert.equal(d.header.entry_mode,null);assert.equal(d.entry_mode_effective,'analogica','algo físico enviado propone analógica');
 const b=cuerpoImplante([13],{entry_mode:'digital'}),otra=await guardar(b);
 d=await env.dto(otra.order_id);assert.equal(d.header.entry_mode,'digital');assert.equal(d.entry_mode_effective,'digital','lo elegido manda sobre la propuesta');
 const e=await enviar(otra.order_id);assert.equal(e.status,200,JSON.stringify(e.body));
 const h=(await owner.query('SELECT header_revision,entry_mode FROM order_header_versions WHERE laboratory_id=$1 AND order_id=$2 ORDER BY header_revision',[lab,otra.order_id])).rows;
 assert.ok(h.length>=2,'el registro sella la recepción en una versión nueva de la cabecera o en la misma');
 assert.ok(h.every(x=>x.entry_mode==='digital'),JSON.stringify(h));
 // Una edición que no manda la entrada la conserva; mandarla la cambia y queda en la historia.
 let r=await editar({...b,header:{...b.header,entry_mode:null}},otra.order_id,{header:{instructions:'Instrucción S1 SINTÉTICA'}});
 assert.equal(r.status,200,JSON.stringify(r.body));assert.equal((await env.dto(otra.order_id)).header.entry_mode,'digital');
 r=await editar(b,otra.order_id,{header:{instructions:'Instrucción S1 SINTÉTICA',entry_mode:'analogica'}});
 assert.equal(r.status,200,JSON.stringify(r.body));assert.equal((await env.dto(otra.order_id)).header.entry_mode,'analogica');
 await assert.rejects(owner.query("UPDATE order_header_versions SET entry_mode='otra' WHERE laboratory_id=$1 AND order_id=$2",[lab,otra.order_id]),/order_header_versions_entrada_valida|immutable|inmutable/i);
});

test('b) PRO-19 c: al registrar sin elegir, la propuesta queda grabada y ya no cambia sola; sin nada enviado no se registra',async()=>{
 const b=cuerpoImplante([13]),made=await guardar(b);
 assert.equal((await env.dto(made.order_id)).header.entry_mode,null);
 const e=await enviar(made.order_id);assert.equal(e.status,200,JSON.stringify(e.body));
 let d=await env.dto(made.order_id);assert.equal(d.header.entry_mode,'analogica','la propuesta se grabó al registrar');
 // La cabecera grabada no admite cambiar una entrada ya puesta fuera de una versión nueva.
 await assert.rejects(owner.query("UPDATE order_header_versions SET entry_mode='digital' WHERE laboratory_id=$1 AND order_id=$2",[lab,made.order_id]),/immutable/);
 const vacia=await guardar(cuerpoImplante([13],{items:[]}));
 assert.equal((await env.dto(vacia.order_id)).entry_mode_effective,null);
 const r=await enviar(vacia.order_id);
 assert.equal(r.status,422,JSON.stringify(r.body));
 // Sin nada enviado ni escaneo, R-133 responde antes (ELEMENTO_REQUERIDO); la entrada pendiente la cubren las unitarias.
 assert.equal(r.body.code,'ELEMENTO_REQUERIDO',JSON.stringify(r.body));
 d=await env.dto(vacia.order_id);assert.equal(d.cycle.review_status,'borrador');assert.equal(d.header.entry_mode,null);
});

test('c) BAR-18 a BAR-20: Implante con 4 implantes no se acepta; con 3 sí puede; al pasarlo a Barras se avisa al dentista',async()=>{
 const tres=await guardar(cuerpoImplante([13,15,23]));{const e=await enviar(tres.order_id);assert.equal(e.status,200,JSON.stringify(e.body));}
 assert.ok(!((await revision(tres.order_id)).missing??[]).some(m=>m.code==='IMPLANTES_SON_BARRA'));
 const b0=cuerpoImplante(DIENTES),made=await guardar(b0);
 {const e=await enviar(made.order_id);assert.equal(e.status,200,'el aviso no bloquea el envío: '+JSON.stringify(e.body));}
 let rev=await revision(made.order_id);
 const falta=(rev.missing??[]).find(m=>m.code==='IMPLANTES_SON_BARRA');
 assert.ok(falta,JSON.stringify(rev.missing));
 assert.equal(falta.message,'Trabajo 1: lleva 4 implantes. Con 4 implantes o más es barra: agrega el trabajo de Barras y retira este antes de aceptar.');
 // Después de enviar el tipo no cambia: se agrega el trabajo de Barras y se retira el de Implante.
 const line=lineaSonda(barra,{arch:'superior',teeth:DIENTES.map(tooth=>({tooth,role:'anclaje_componente'}))});
 let r=await editar(b0,made.order_id,{works:[b0.works[0],{...trabajoSonda(barra,line),shade:{guide:guia,tone:'a2'}}]});
 assert.equal(r.status,200,JSON.stringify(r.body));
 assert.ok(((await revision(made.order_id)).missing??[]).some(m=>m.code==='IMPLANTES_SON_BARRA'),'sigue el Implante vigente');
 const d=await env.dto(made.order_id),implanteId=d.works.find(w=>w.category==='implante').work_id;
 const motivo='s1-barra';
 await owner.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes)VALUES($1,$2,'motivos_cancelacion',$3,'Cambio a barra SINTÉTICO','{\"exige_orden_relacionada\":false}')ON CONFLICT DO NOTHING",[lab,randomUUID(),motivo]);
 r=await env.post(`/api/v1/captura/ordenes/${made.order_id}/trabajos/${implanteId}/retiro`,{context_id:env.context,expected_revision:d.admin_revision,expected_order_revision:d.revision,expected_work_revision:d.works.find(w=>w.work_id===implanteId).work_revision,reason_code:motivo,reason:'Con 4 implantes es barra (S1 SINTÉTICO)'});
 assert.equal(r.status,200,JSON.stringify(r.body));
 rev=await revision(made.order_id);
 assert.ok(!(rev.missing??[]).some(m=>m.code==='IMPLANTES_SON_BARRA'),JSON.stringify(rev.missing));
 const avisos=(await owner.query(`SELECT n.title,n.body FROM capture_change_notice_contexts x JOIN notifications n ON(n.laboratory_id,n.id)=(x.laboratory_id,x.notification_id)
  WHERE x.laboratory_id=$1 AND x.order_id=$2 AND x.user_id=$3`,[lab,made.order_id,portalUser])).rows;
 const todos=(await owner.query(`SELECT n.title,n.body,x.user_id,(SELECT kind FROM customers WHERE laboratory_id=$1 AND id=$3) ck FROM capture_change_notice_contexts x JOIN notifications n ON(n.laboratory_id,n.id)=(x.laboratory_id,x.notification_id) WHERE x.laboratory_id=$1 AND x.order_id=$2`,[lab,made.order_id,env.customer_id])).rows;
 assert.ok(avisos.some(a=>/Trabajo 1: con 4 implantes o más se trabaja como barra; el laboratorio lo cambió por un trabajo de Barras\./.test(a.body??'')),JSON.stringify({avisos,todos}));
});

test('d) BAR-18 a BAR-20 en una orden ya aceptada: un Implante nuevo de 4 implantes frena la edición; agregar una barra no',async()=>{
 const b0=cuerpoImplante([13]),made=await guardar(b0);
 {const e=await enviar(made.order_id);assert.equal(e.status,200,JSON.stringify(e.body));}
 const fecha=(await owner.query("SELECT((clock_timestamp() AT TIME ZONE $1)::date+7)::text f",[config.laboratoryTimezone])).rows[0].f;
 let d=await env.dto(made.order_id);
 const q=await env.post(`/api/v1/captura/ordenes/${made.order_id}/cotizacion`,{context_id:env.context,expected_revision:d.admin_revision,kind:'guardada',reason:null});
 assert.equal(q.status,201,JSON.stringify(q.body));d=await env.dto(made.order_id);
 const a=await env.post(`/api/v1/captura/ordenes/${made.order_id}/aceptacion`,{context_id:env.context,expected_revision:d.admin_revision,expected_order_revision:d.revision,quote_revision:q.body.quote_revision,priority:'normal',site_id:null,observations:null,
  commitments:d.works.map(w=>({work_id:w.work_id,committed_due_date:fecha,requested_due_date_response:null,reason_code:'otro',reason:'Compromiso SINTÉTICO S1'}))});
 assert.equal(a.status,200,JSON.stringify(a.body));
 const inferiores=[33,35,43,45],estados=[...b0.tooth_states,...inferiores.map(implante)];
 const nuevoImplante={...cuerpoImplante(inferiores).works[0],client_work_key:randomUUID()};
 nuevoImplante.lines=nuevoImplante.lines.map(l=>({...l,arch:'inferior'}));
 const intento=async works=>{const x=await env.dto(made.order_id);const edit={...b0,tooth_states:estados,works:works.map((w,i)=>({...w,...(x.works[i]?{work_id:x.works[i].work_id}:{})})),expected_revision:x.revision,reason:'Edición S1 SINTÉTICA aceptada'};
  return env.post(`/api/v1/captura/ordenes/${made.order_id}/edicion`,{edit,expected_admin_revision:x.admin_revision,reenviar:false,quote_reference:null,acceptance_commitments:[...x.works.map(w=>({work_id:w.work_id,committed_due_date:fecha,requested_due_date_response:null,reason_code:'otro',reason:'Compromiso SINTÉTICO S1'})),{client_work_key:works.at(-1).client_work_key,committed_due_date:fecha,requested_due_date_response:null,reason_code:'otro',reason:'Compromiso SINTÉTICO S1'}]});};
 let r=await intento([b0.works[0],nuevoImplante]);
 assert.notEqual(r.status,200,'un Implante nuevo de 4 implantes no entra a una orden aceptada');
 assert.match(JSON.stringify(r.body),/IMPLANTES_SON_BARRA|Con 4 implantes o más es barra/,JSON.stringify(r.body));
 const line=lineaSonda(barra,{arch:'inferior',teeth:inferiores.map(tooth=>({tooth,role:'anclaje_componente'}))});
 r=await intento([b0.works[0],{...trabajoSonda(barra,line),shade:{guide:guia,tone:'a2'}}]);
 assert.equal(r.status,200,JSON.stringify(r.body));
});
