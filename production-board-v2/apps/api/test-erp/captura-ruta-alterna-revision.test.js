// Ruta alterna elegida en la revisión de Captura (decisión de David, 2026-11-12, hallazgo 10): quien revisa elige, por trabajo,
// una alterna declarada al aceptar y pasar a producción o al incorporar; con motivo obligatorio. Sin elección, todo sigue igual.
// Datos SINTÉTICOS: concepto y alternas propios de esta prueba.
import{before,after,test}from'node:test';import assert from'node:assert/strict';import{randomUUID}from'node:crypto';
import{instalarCalendarioSintetico}from'./captura-configuracion-fixture.js';
import{config,owner,USERS,nuevaApp,cliente,sesion}from'./helpers.js';
import{prepararContextoSondas,conceptoSonda,definicionSonda,lineaSonda,trabajoSonda,cuerpoSonda}from'./captura-paridad-clinica-builder.mjs';
let app,http,admin,env,item;
const lab=config.labId,sfx=randomUUID().slice(0,8),R={};
const one=async(sql,p=[])=>(await owner.query(sql,p)).rows[0];
const ok=(r,status=200)=>{assert.equal(r.status,status,JSON.stringify(r.body));return r.body;};
before(async()=>{
 await instalarCalendarioSintetico(owner,lab,USERS.admin);
 app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');env=await prepararContextoSondas(http,admin);
 {const rev=(await owner.query("SELECT (coalesce(max(revision),0)+1)::text r FROM settings_versions WHERE laboratory_id=$1 AND scope='ordenes.duplicados'",[lab])).rows[0].r,op=randomUUID();
  await owner.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash,status,http_status,result)VALUES($1,$2,$3,'guardarConfiguracion','RA-SINTETICO','confirmed',200,'{}')",[lab,USERS.admin,op]);
  await owner.query("INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason)VALUES($1,'ordenes.duplicados',$2,$3,$4,$5,'Ventana SINTÉTICA')",[lab,rev,{valor:72,unidad:'horas'},USERS.admin,op]);
  await owner.query("INSERT INTO settings_current(laboratory_id,scope,revision)VALUES($1,'ordenes.duplicados',$2)ON CONFLICT(laboratory_id,scope)DO UPDATE SET revision=excluded.revision",[lab,rev]);}
 await owner.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes)VALUES($1,$2,'elementos_enviados',$3,'Modelo RA SINTÉTICO',$4)",[lab,randomUUID(),'modra-'+sfx,JSON.stringify({tipos_trabajo:['fija'],avisar_si_falta_en:[]})]);
 const rutas=(await owner.query("SELECT r.id,r.code,r.line_id FROM production_routes r WHERE r.laboratory_id=$1 AND r.active AND EXISTS(SELECT 1 FROM route_versions v WHERE (v.laboratory_id,v.route_id)=(r.laboratory_id,r.id) AND v.status='publicada') ORDER BY r.code LIMIT 3",[lab])).rows;
 assert.ok(rutas.length>=3,'se requieren 3 rutas publicadas en la semilla');
 ['base','alt','otra'].forEach((k,i)=>{R[k]=rutas[i];});
 item=await conceptoSonda(env,definicionSonda({category:'fija',material_mode:'no_aplica',display_name:'Alterna revisión SINTÉTICA '+sfx}),{prices:{unico:'100.00'}});
 await owner.query('INSERT INTO catalog_item_routing(laboratory_id,catalog_item_id,line_id,route_id)VALUES($1,$2,$3,$4)',[lab,item.id,R.base.line_id,R.base.id]);
 ok(await http.post(admin,`/api/v1/produccion/ruteo/${item.id}/alternas`,{route_id:R.alt.id,reason:'Alterna RA SINTÉTICA'}),201);
});
after(async()=>{await app?.close();await owner.end();});

const guardar=async()=>{const b=cuerpoSonda(env,[{...trabajoSonda(item,lineaSonda(item,{teeth:[{tooth:11,role:'unidad'}]})),sent_items:[{kind:'otro',other_text:'Modelo RA SINTÉTICO'}]}]);delete b.sent_items;b.header.patient_reference='Paciente RA '+randomUUID().slice(0,8);return ok(await env.post('/api/v1/captura/ordenes',b),201);};
// Envía y cotiza; devuelve lo necesario para aceptar.
async function preparar(){
 const{order_id:id}=await guardar();const made=await env.dto(id);ok(await env.post(`/api/v1/captura/ordenes/${id}/enviar`,{context_id:env.context,expected_revision:made.revision}));
 const dto=await env.dto(id);const q=ok(await env.post(`/api/v1/captura/ordenes/${id}/cotizacion`,{context_id:env.context,expected_revision:dto.admin_revision,kind:'guardada',reason:null}),201);
 return{id,q};
}
const date=async()=>(await one("SELECT((clock_timestamp() AT TIME ZONE $1)::date+7)::text date",[config.laboratoryTimezone])).date;
async function aceptar(id,q,extra={}){
 const dto=await env.dto(id),fecha=await date();
 return env.post(`/api/v1/captura/ordenes/${id}/aceptacion`,{context_id:env.context,expected_revision:dto.admin_revision,expected_order_revision:dto.revision,quote_revision:q.quote_revision,priority:'normal',site_id:null,observations:null,
  commitments:dto.works.map(w=>({work_id:w.work_id,committed_due_date:fecha,requested_due_date_response:null,reason_code:'otro',reason:'Compromiso manual RA'})),...extra});
}
const ruta=async id=>(await one('SELECT pr.code FROM production_units pu JOIN production_routes pr ON(pr.laboratory_id,pr.id)=(pu.laboratory_id,pu.route_id) WHERE pu.laboratory_id=$1 AND pu.order_id=$2',[lab,id]))?.code;
const ajuste=id=>one('SELECT * FROM work_route_adjustments WHERE laboratory_id=$1 AND order_id=$2',[lab,id]);
const estado=async id=>(await one('SELECT review_status FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[lab,id])).review_status;
const workId=async id=>(await env.dto(id)).works[0].work_id;

test('a) aceptar y pasar a producción con una alterna y motivo: la unidad entra por la alterna y queda el ajuste',async()=>{
 const{id,q}=await preparar(),w=await workId(id);
 ok(await aceptar(id,q,{pasar_a_produccion:true,work_ids:[w],rutas:[{work_id:w,route_id:R.alt.id,reason:'Pedido del dentista RA'}]}));
 assert.equal(await ruta(id),R.alt.code);
 const aj=await ajuste(id);
 assert.deepEqual([aj.catalog_route_id,aj.effective_route_id,aj.actor_id,aj.reason],[R.base.id,R.alt.id,USERS.admin,'Pedido del dentista RA']);
 const ev=await one("SELECT data FROM order_events WHERE laboratory_id=$1 AND order_id=$2 AND type='ruta_ajustada'",[lab,id]);
 assert.equal(ev.data.automatica,undefined);
});

test('b) sin motivo o con una ruta no declarada se rechaza y la aceptación no queda a medias',async()=>{
 const{id,q}=await preparar(),w=await workId(id);
 let r=await aceptar(id,q,{pasar_a_produccion:true,work_ids:[w],rutas:[{work_id:w,route_id:R.alt.id}]});
 assert.deepEqual([r.status,r.body.code],[422,'MOTIVO_REQUERIDO'],JSON.stringify(r.body));
 r=await aceptar(id,q,{pasar_a_produccion:true,work_ids:[w],rutas:[{work_id:w,route_id:R.otra.id,reason:'No declarada'}]});
 assert.deepEqual([r.status,r.body.code],[422,'RUTA_NO_COMPATIBLE'],JSON.stringify(r.body));
 r=await aceptar(id,q,{pasar_a_produccion:true,work_ids:[w],rutas:[{work_id:randomUUID(),route_id:R.alt.id,reason:'Ajeno'}]});
 assert.deepEqual([r.status,r.body.code],[422,'TRABAJO_NO_DISPONIBLE'],JSON.stringify(r.body));
 r=await aceptar(id,q,{rutas:[{work_id:w,route_id:R.alt.id,reason:'Sin pasar a producción'}]});
 assert.equal(r.status,400,JSON.stringify(r.body));
 assert.equal(await estado(id),'en_revision');assert.equal(await ruta(id),undefined);
});

test('c) sin rutas todo sigue igual: ruta del catálogo y sin ajuste',async()=>{
 const{id,q}=await preparar(),w=await workId(id);
 ok(await aceptar(id,q,{pasar_a_produccion:true,work_ids:[w]}));
 assert.equal(await ruta(id),R.base.code);assert.equal(await ajuste(id),undefined);
});

test('d) la incorporación posterior a la aceptación también admite la ruta alterna, con las mismas reglas',async()=>{
 const{id,q}=await preparar(),w=await workId(id);ok(await aceptar(id,q));
 const dto=await env.dto(id),cuerpo={context_id:env.context,expected_revision:dto.admin_revision,expected_order_revision:dto.revision,quote_revision:q.quote_revision,work_ids:null};
 let r=await env.post(`/api/v1/captura/ordenes/${id}/incorporacion`,{...cuerpo,rutas:[{work_id:w,route_id:R.alt.id}]});
 assert.deepEqual([r.status,r.body.code],[422,'MOTIVO_REQUERIDO'],JSON.stringify(r.body));
 ok(await env.post(`/api/v1/captura/ordenes/${id}/incorporacion`,{...cuerpo,rutas:[{work_id:w,route_id:R.alt.id,reason:'Cambio en la revisión RA'}]}));
 assert.equal(await ruta(id),R.alt.code);assert.equal((await ajuste(id)).reason,'Cambio en la revisión RA');
});
