// 220 · Ruta elegida por el metal y la prueba que indica el dentista (PRO-57; David, 2026-11-01: «Automática»). El laboratorio
// declara alternas con condición; al incorporar, el trabajo pasa por la que cumple más condiciones o por la ruta propuesta.
// Datos SINTÉTICOS: conceptos, prueba y alternas propias de esta prueba.
import{before,after,test}from'node:test';import assert from'node:assert/strict';import{randomUUID}from'node:crypto';
import{instalarCalendarioSintetico}from'./captura-configuracion-fixture.js';
import{config,owner,USERS,nuevaApp,cliente,sesion}from'./helpers.js';
import{prepararContextoSondas,conceptoSonda,definicionSonda,lineaSonda,trabajoSonda,cuerpoSonda}from'./captura-paridad-clinica-builder.mjs';
let app,http,admin,env,item,ambiguo,simple;
const lab=config.labId,sfx=randomUUID().slice(0,8),PRUEBA='metal220-'+sfx,R={};
const one=async(sql,p=[])=>(await owner.query(sql,p)).rows[0];
const ok=(r,status=200)=>{assert.equal(r.status,status,JSON.stringify(r.body));return r.body;};
const declarar=(itemId,code,cond,reason='Alterna 220 SINTÉTICA')=>http.post(admin,`/api/v1/produccion/ruteo/${itemId}/alternas`,{route_id:R[code].id,reason,...cond});
before(async()=>{
 await instalarCalendarioSintetico(owner,lab,USERS.admin);
 app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');env=await prepararContextoSondas(http,admin);
 {const rev=(await owner.query("SELECT (coalesce(max(revision),0)+1)::text r FROM settings_versions WHERE laboratory_id=$1 AND scope='ordenes.duplicados'",[lab])).rows[0].r,op=randomUUID();
  await owner.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash,status,http_status,result)VALUES($1,$2,$3,'guardarConfiguracion','220-SINTETICO','confirmed',200,'{}')",[lab,USERS.admin,op]);
  await owner.query("INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason)VALUES($1,'ordenes.duplicados',$2,$3,$4,$5,'Ventana 220 SINTÉTICA')",[lab,rev,{valor:72,unidad:'horas'},USERS.admin,op]);
  await owner.query("INSERT INTO settings_current(laboratory_id,scope,revision)VALUES($1,'ordenes.duplicados',$2)ON CONFLICT(laboratory_id,scope)DO UPDATE SET revision=excluded.revision",[lab,rev]);}
 await owner.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes)VALUES($1,$2,'pruebas',$3,'Prueba de metal 220 SINTÉTICA',$4)",[lab,randomUUID(),PRUEBA,JSON.stringify({tipos_trabajo:['fija']})]);
 await owner.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes)VALUES($1,$2,'elementos_enviados',$3,'Modelo 220 SINTÉTICO',$4)",[lab,randomUUID(),'mod220-'+sfx,JSON.stringify({tipos_trabajo:['fija'],avisar_si_falta_en:[]})]);
 // Cuatro rutas publicadas distintas de la semilla: la propuesta y tres alternas.
 const rutas=(await owner.query("SELECT r.id,r.code,r.line_id FROM production_routes r WHERE r.laboratory_id=$1 AND r.active AND EXISTS(SELECT 1 FROM route_versions v WHERE (v.laboratory_id,v.route_id)=(r.laboratory_id,r.id) AND v.status='publicada') ORDER BY r.code LIMIT 5",[lab])).rows;
 assert.ok(rutas.length>=5,'se requieren 5 rutas publicadas en la semilla');
 ['base','a1','a2','a3','a4'].forEach((k,i)=>{R[k]=rutas[i];});
 const concepto=async nombre=>{const it=await conceptoSonda(env,definicionSonda({category:'fija',material_mode:'no_aplica',display_name:nombre}),{prices:{unico:'100.00'}});
  await owner.query('INSERT INTO catalog_item_routing(laboratory_id,catalog_item_id,line_id,route_id)VALUES($1,$2,$3,$4)',[lab,it.id,R.base.line_id,R.base.id]);return it;};
 item=await concepto('Metal porcelana 220 SINTÉTICA '+sfx);ambiguo=await concepto('Ambigua 220 SINTÉTICA '+sfx);simple=await concepto('Sin metal 220 SINTÉTICA '+sfx);
});
after(async()=>{await app?.close();await owner.end();});

const trabajo=(it,diente,extra={})=>({...trabajoSonda(it,lineaSonda(it,{teeth:[{tooth:diente,role:'unidad'}]})),...extra});
const conPrueba={planned_proofs:[{kind:'catalogo',proof_code:PRUEBA}]};
// Cada trabajo marca lo que envía el dentista/clínica: sin eso la orden no se envía (217).
const guardar=async(it,extra)=>{const b=cuerpoSonda(env,[trabajo(it,11,{sent_items:[{kind:'otro',other_text:'Modelo 220 SINTÉTICO'}],...extra})]);delete b.sent_items;b.header.patient_reference='Paciente 220 '+randomUUID().slice(0,8);return ok(await env.post('/api/v1/captura/ordenes',b),201);};
// Enviar, cotizar, aceptar e incorporar como en 217; devuelve la respuesta de la incorporación.
async function incorporar(orderId){
 const made=await env.dto(orderId);ok(await env.post(`/api/v1/captura/ordenes/${orderId}/enviar`,{context_id:env.context,expected_revision:made.revision}));
 const dto=await env.dto(orderId);
 const date=(await one("SELECT((clock_timestamp() AT TIME ZONE $1)::date+7)::text date",[config.laboratoryTimezone])).date;
 const q=ok(await env.post(`/api/v1/captura/ordenes/${orderId}/cotizacion`,{context_id:env.context,expected_revision:dto.admin_revision,kind:'guardada',reason:null}),201);
 const dto2=await env.dto(orderId);
 ok(await env.post(`/api/v1/captura/ordenes/${orderId}/aceptacion`,{context_id:env.context,expected_revision:dto2.admin_revision,expected_order_revision:dto2.revision,quote_revision:q.quote_revision,priority:'normal',site_id:null,observations:null,
  commitments:dto2.works.map(w=>({work_id:w.work_id,committed_due_date:date,requested_due_date_response:null,reason_code:'otro',reason:'Compromiso manual 220'}))}));
 const dto3=await env.dto(orderId);
 return env.post(`/api/v1/captura/ordenes/${orderId}/incorporacion`,{context_id:env.context,expected_revision:dto3.admin_revision,expected_order_revision:dto3.revision,quote_revision:q.quote_revision,work_ids:null});
}
const ruta=async orderId=>(await one(`SELECT pr.code FROM production_units pu JOIN production_routes pr ON(pr.laboratory_id,pr.id)=(pu.laboratory_id,pu.route_id) WHERE pu.laboratory_id=$1 AND pu.order_id=$2`,[lab,orderId]))?.code;
const ajuste=orderId=>one('SELECT * FROM work_route_adjustments WHERE laboratory_id=$1 AND order_id=$2',[lab,orderId]);

test('a) declarar alternas con condición: validaciones y lectura del ruteo; el catálogo de captura pide el metal',async()=>{
 let r=await declarar(item.id,'a1',{when_metal:'colado',when_proof_code:PRUEBA});
 assert.deepEqual([r.status,r.body.code],[422,'CONDICION_INCOMPLETA']);
 r=await declarar(item.id,'a1',{when_proof_code:'no-existe-220',when_with_proof:true});
 assert.deepEqual([r.status,r.body.code],[422,'PRUEBA_NO_VALIDA']);
 ok(await declarar(item.id,'a1',{when_metal:'colado',when_proof_code:PRUEBA,when_with_proof:true}),201);
 ok(await declarar(item.id,'a2',{when_metal:'colado'}),201);
 ok(await declarar(item.id,'a3',{when_metal:'impreso',when_proof_code:PRUEBA,when_with_proof:false}),201);
 r=await declarar(item.id,'a4',{when_metal:'colado'});
 assert.deepEqual([r.status,r.body.code],[409,'CONDICION_EXISTENTE'],'dos alternas vigentes con la misma condición');
 const vista=(await http.get(admin,'/api/v1/produccion/ruteo')).body.items.find(i=>i.catalog_item_id===item.id);
 assert.deepEqual(vista.alternates.map(a=>[a.code,a.when_metal,a.when_proof_code,a.when_with_proof]).sort(),
  [[R.a1.code,'colado',PRUEBA,true],[R.a2.code,'colado',null,null],[R.a3.code,'impreso',PRUEBA,false]].sort());
 assert.ok(vista.alternates.every(a=>a.when_proof_code===null||a.when_proof_label==='Prueba de metal 220 SINTÉTICA'));
 const cat=ok(await http.get(admin,'/api/v1/captura/catalogo')).items;
 assert.deepEqual([cat.find(i=>i.id===item.id).asks_metal,cat.find(i=>i.id===simple.id).asks_metal],[true,false]);
 // La condición no cambia: como el resto de la alterna, solo se retira.
 const fila=await one('SELECT id FROM catalog_item_route_alternates WHERE laboratory_id=$1 AND catalog_item_id=$2 AND route_id=$3 AND retired_at IS NULL',[lab,item.id,R.a2.id]);
 await assert.rejects(owner.query("UPDATE catalog_item_route_alternates SET when_metal='impreso' WHERE laboratory_id=$1 AND id=$2",[lab,fila.id]),/only changes once/);
});

test('b) el metal se guarda solo en el concepto que lo pide y viaja en la lectura',async()=>{
 const a=await guardar(item,{metal_process:'colado_npg'}),b=await guardar(simple,{metal_process:'impreso'});
 const [da,db]=[await env.dto(a.order_id),await env.dto(b.order_id)];
 assert.deepEqual([da.works[0].metal_process,da.works[0].metal_label],['colado_npg','NPG · corona o incrustación (metal colado)']);
 assert.equal(db.works[0].metal_process,null,'un concepto sin alternas de metal no guarda el metal');
 const r=await env.post('/api/v1/captura/ordenes',{...cuerpoSonda(env,[trabajo(item,11,{metal_process:'oro'})])});
 assert.deepEqual([r.status,r.body.code],[400,'DATOS_INVALIDOS'],JSON.stringify(r.body));
});

test('c) al incorporar, la ruta sale del metal y de la prueba; la más específica gana y queda el ajuste automático',async()=>{
 const casos=[[{metal_process:'colado_npg',...conPrueba},R.a1.code],[{metal_process:'colado_ceramico'},R.a2.code],
  [{metal_process:'impreso'},R.a3.code],[{metal_process:'impreso',...conPrueba},R.base.code]];
 for(const [extra,esperada] of casos){
  const made=await guardar(item,extra);ok(await incorporar(made.order_id));
  assert.equal(await ruta(made.order_id),esperada,JSON.stringify(extra));
  const aj=await ajuste(made.order_id);
  if(esperada===R.base.code){assert.equal(aj,undefined,'con la ruta propuesta no hay ajuste');continue;}
  assert.deepEqual([aj.catalog_route_id,aj.actor_id],[R.base.id,USERS.admin]);
  assert.match(aj.reason,/^Ruta automática: (Metal cerámico|NPG) /);
  const ev=await one("SELECT title,detail,data FROM order_events WHERE laboratory_id=$1 AND order_id=$2 AND type='ruta_ajustada'",[lab,made.order_id]);
  assert.match(ev.title,/^Ruta elegida · trabajo 1/);assert.equal(ev.data.automatica,true);
  assert.doesNotMatch(ev.detail,/Motivo:/);
 }
});

test('d) sin metal en un concepto que lo pide, o con dos alternas igual de específicas, no se incorpora',async()=>{
 let made=await guardar(item,{});
 let r=await incorporar(made.order_id);
 assert.deepEqual([r.status,r.body.code],[409,'METAL_SIN_INDICAR']);
 assert.equal(await ruta(made.order_id),undefined);
 ok(await declarar(ambiguo.id,'a1',{when_metal:'colado'}),201);
 ok(await declarar(ambiguo.id,'a2',{when_proof_code:PRUEBA,when_with_proof:true}),201);
 made=await guardar(ambiguo,{metal_process:'colado_ceramico',...conPrueba});
 r=await incorporar(made.order_id);
 assert.deepEqual([r.status,r.body.code],[409,'RUTA_AMBIGUA']);
 // Un concepto sin alternas con condición sigue por su ruta propuesta.
 made=await guardar(simple,{});ok(await incorporar(made.order_id));
 assert.equal(await ruta(made.order_id),R.base.code);
});
