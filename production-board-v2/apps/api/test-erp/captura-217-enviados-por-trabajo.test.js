// 217 · Lo que envía el dentista/clínica y los archivos, por trabajo: un objeto marcado en varios trabajos es UNA pieza en order_sent_items
// (Logística la registra una vez) con un vínculo por trabajo en order_sent_item_works. Datos SINTÉTICOS.
import{before,after,test}from'node:test';import assert from'node:assert/strict';import{randomUUID}from'node:crypto';
import{instalarCalendarioSintetico}from'./captura-configuracion-fixture.js';
import{config,owner,USERS,nuevaApp,cliente,sesion}from'./helpers.js';
import{prepararContextoSondas,cotizarSonda,conceptoSonda,definicionSonda,lineaSonda,trabajoSonda,cuerpoSonda,crearSonda}from'./captura-paridad-clinica-builder.mjs';
let app,http,admin,env,item;
const lab=config.labId,sfx=randomUUID().slice(0,8);
const L='/api/v1/logistica';
const otro=t=>({kind:'otro',other_text:t});
const MODELO='Modelo 217 '+sfx,MORDIDA='Mordida 217 '+sfx;
before(async()=>{
 await instalarCalendarioSintetico(owner,lab,USERS.admin);
 app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');env=await prepararContextoSondas(http,admin);
 {const rev=(await owner.query("SELECT (coalesce(max(revision),0)+1)::text r FROM settings_versions WHERE laboratory_id=$1 AND scope='ordenes.duplicados'",[lab])).rows[0].r,op=randomUUID();
  await owner.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash,status,http_status,result)VALUES($1,$2,$3,'guardarConfiguracion','217-SINTETICO','confirmed',200,'{}')",[lab,USERS.admin,op]);
  await owner.query("INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason)VALUES($1,'ordenes.duplicados',$2,$3,$4,$5,'Ventana 217 SINTÉTICA')",[lab,rev,{valor:72,unidad:'horas'},USERS.admin,op]);
  await owner.query("INSERT INTO settings_current(laboratory_id,scope,revision)VALUES($1,'ordenes.duplicados',$2)ON CONFLICT(laboratory_id,scope)DO UPDATE SET revision=excluded.revision",[lab,rev]);}
 await owner.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes)VALUES($1,$2,'elementos_enviados',$3,'Modelo 217 SINTÉTICO',$4)",[lab,randomUUID(),'mod217-'+sfx,JSON.stringify({tipos_trabajo:['fija'],avisar_si_falta_en:[]})]);
 item=await conceptoSonda(env,definicionSonda({category:'fija',material_mode:'no_aplica',display_name:'Corona 217 SINTÉTICA '+sfx}),{prices:{unico:'100.00'}});
 {const route=(await owner.query("SELECT r.id,r.line_id FROM production_routes r JOIN route_versions v ON(v.laboratory_id,v.route_id)=(r.laboratory_id,r.id)JOIN route_nodes n ON(n.laboratory_id,n.route_id,n.version)=(v.laboratory_id,v.route_id,v.version)JOIN stations s ON(s.laboratory_id,s.id)=(n.laboratory_id,n.station_id)WHERE r.laboratory_id=$1 AND r.active AND v.status='publicada'AND s.active ORDER BY r.id,n.ordinal LIMIT 1",[lab])).rows[0];
  assert.ok(route,'Ruta publicada SINTÉTICA requerida');
  await owner.query('INSERT INTO catalog_item_routing(laboratory_id,catalog_item_id,line_id,route_id)VALUES($1,$2,$3,$4)',[lab,item.id,route.line_id,route.id]);}
});
after(async()=>{await app?.close();await owner.end();});

const trabajo=(diente,extra={})=>({...trabajoSonda(item,lineaSonda(item,{teeth:[{tooth:diente,role:'unidad'}]})),...extra});
// Cuerpo con 2 trabajos; `porTrabajo` = [sent_items del 1, sent_items del 2] y `deOrden` = sent_items de la orden (forma vieja).
const cuerpo=({porTrabajo=null,deOrden}={})=>{
 const b=cuerpoSonda(env,[trabajo(11),trabajo(21)]);delete b.sent_items;
 if(porTrabajo)porTrabajo.forEach((s,i)=>{if(s)b.works[i].sent_items=s;});
 if(deOrden)b.sent_items=deOrden;
 return b;
};
const guardar=async b=>{const r=await env.post('/api/v1/captura/ordenes',b);assert.equal(r.status,201,JSON.stringify(r.body));return r.body;};
const piezas=async(orderId,header)=>(await owner.query('SELECT item_no,kind,other_text FROM order_sent_items WHERE laboratory_id=$1 AND order_id=$2 AND header_revision=$3 ORDER BY item_no',[lab,orderId,header])).rows;
const vinculos=async(orderId,header)=>(await owner.query('SELECT l.item_no,w.position FROM order_sent_item_works l JOIN works w ON(w.laboratory_id,w.id)=(l.laboratory_id,l.work_id) WHERE l.laboratory_id=$1 AND l.order_id=$2 AND l.header_revision=$3 ORDER BY l.item_no,w.position',[lab,orderId,header])).rows.map(x=>[x.item_no,x.position]);

test('a) objeto marcado en los 2 trabajos y otro solo en el 2: 2 renglones, 3 vínculos y la lectura trae work_ids en orden',async()=>{
 const made=await guardar(cuerpo({porTrabajo:[[otro(MODELO)],[otro(MORDIDA),otro(MODELO)]]}));
 const piezasGuardadas=await piezas(made.order_id,made.header_revision);
 assert.equal(piezasGuardadas.length,2,JSON.stringify(piezasGuardadas));
 assert.equal(new Set(piezasGuardadas.map(p=>p.other_text)).size,2);
 const n=(await owner.query('SELECT count(*)::int n FROM order_sent_item_works WHERE laboratory_id=$1 AND order_id=$2 AND header_revision=$3',[lab,made.order_id,made.header_revision])).rows[0].n;
 assert.equal(n,3);
 const dto=await env.dto(made.order_id);
 const [w1,w2]=made.works.map(w=>w.work_id);
 const compartido=dto.sent_items.find(x=>x.other_text===MODELO),soloDos=dto.sent_items.find(x=>x.other_text===MORDIDA);
 assert.deepEqual(compartido.work_ids,[w1,w2],JSON.stringify(dto.sent_items));
 assert.deepEqual(soloDos.work_ids,[w2]);
 assert.equal(dto.sent_items.length,2);
 // Inmutables: no se actualizan ni borran los vínculos.
 await assert.rejects(owner.query('DELETE FROM order_sent_item_works WHERE laboratory_id=$1 AND order_id=$2',[lab,made.order_id]),/immutable/);
});

test('b) sent_items de la orden y works[].sent_items a la vez dan 400 DATOS_INVALIDOS y no guardan nada',async()=>{
 const b=cuerpo({porTrabajo:[[otro(MODELO)],null],deOrden:[otro(MORDIDA)]});
 b.header.patient_reference='Doble forma 217 '+randomUUID();
 const r=await env.post('/api/v1/captura/ordenes',b);
 assert.equal(r.status,400,JSON.stringify(r.body));assert.equal(r.body.code,'DATOS_INVALIDOS',JSON.stringify(r.body));
 const n=(await owner.query('SELECT count(*)::int n FROM order_header_versions WHERE laboratory_id=$1 AND patient_reference=$2',[lab,b.header.patient_reference])).rows[0].n;
 assert.equal(n,0);
});

test('c) editar el borrador sin mandar elementos copia las piezas y los vínculos a la nueva cabecera',async()=>{
 const b=cuerpo({porTrabajo:[[otro(MODELO)],[otro(MORDIDA),otro(MODELO)]]});
 const made=await guardar(b);
 const antes=await vinculos(made.order_id,made.header_revision);
 const edit=cuerpo();edit.header={...b.header,instructions:'Cambio 217'};
 edit.works=made.works.map((w,i)=>({...edit.works[i],client_work_key:b.works[i].client_work_key,work_id:w.work_id}));
 const r=await env.post(`/api/v1/captura/ordenes/${made.order_id}`,{...edit,expected_revision:made.revision,reason:'Editar sin elementos 217'});
 assert.equal(r.status,200,JSON.stringify(r.body));
 assert.notEqual(String(r.body.header_revision),String(made.header_revision));
 assert.equal((await piezas(made.order_id,r.body.header_revision)).length,2);
 assert.deepEqual(await vinculos(made.order_id,r.body.header_revision),antes);
 assert.equal(antes.length,3);
 const dto=await env.dto(made.order_id);
 assert.deepEqual(dto.sent_items.find(x=>x.other_text===MODELO).work_ids,r.body.works.map(w=>w.work_id));
});

test('f) orden con sent_items de la orden (forma vieja) funciona y no deja vínculos',async()=>{
 const made=await guardar(cuerpo({deOrden:[otro(MODELO)]}));
 assert.equal((await piezas(made.order_id,made.header_revision)).length,1);
 assert.deepEqual(await vinculos(made.order_id,made.header_revision),[]);
 const dto=await env.dto(made.order_id);
 assert.equal(dto.sent_items.length,1);
 assert.deepEqual(dto.sent_items[0].work_ids??[],[]);
 const sent=await env.post(`/api/v1/captura/ordenes/${made.order_id}/enviar`,{context_id:env.context,expected_revision:made.revision});
 assert.equal(sent.status,200,JSON.stringify(sent.body));
});

const subir=(orderId,params,nombre='plano-217.pdf')=>http.raw(admin,{method:'POST',url:`/api/v1/archivos?${new URLSearchParams({entidad:'orden',id:orderId,nombre,visibilidad:'interna',...params})}`,
 payload:Buffer.from('%PDF-1.4\nArchivo 217 SINTÉTICO\n%%EOF'),headers:{'content-type':'application/octet-stream','idempotency-key':randomUUID(),'x-order-context':env.context}});
test('e) archivo subido con trabajo queda vinculado y la lista trae work_position; trabajo de otra orden da 422',async()=>{
 const a=await guardar(cuerpo({porTrabajo:[[otro(MODELO)],null]})),b=await guardar(cuerpo());
 const [w1,w2]=a.works.map(w=>w.work_id);
 const sinTrabajo=await subir(a.order_id,{});assert.equal(sinTrabajo.status,201,JSON.stringify(sinTrabajo.body));
 const r=await subir(a.order_id,{trabajo:w2});assert.equal(r.status,201,JSON.stringify(r.body));
 const fila=(await owner.query('SELECT order_id::text,work_id::text FROM order_attachment_works WHERE laboratory_id=$1 AND attachment_id=$2',[lab,r.body.attachment_id])).rows;
 assert.deepEqual(fila,[{order_id:a.order_id,work_id:w2}]);
 assert.equal((await owner.query('SELECT count(*)::int n FROM order_attachment_works WHERE laboratory_id=$1 AND attachment_id=$2',[lab,sinTrabajo.body.attachment_id])).rows[0].n,0);
 const lista=await http.raw(admin,{url:`/api/v1/archivos?entidad=orden&id=${a.order_id}`,headers:{'x-order-context':env.context}});
 assert.equal(lista.status,200,JSON.stringify(lista.body));
 const vinc=lista.body.items.find(x=>x.id===r.body.attachment_id),libre=lista.body.items.find(x=>x.id===sinTrabajo.body.attachment_id);
 assert.equal(vinc.work_id,w2);assert.equal(vinc.work_position,2);
 assert.ok(libre.work_id==null&&libre.work_position==null,JSON.stringify(libre));
 // Trabajo de otra orden.
 const ajeno=await subir(a.order_id,{trabajo:b.works[0].work_id},'ajeno-217.pdf');
 assert.equal(ajeno.status,422,JSON.stringify(ajeno.body));assert.equal(ajeno.body.code,'TRABAJO_AJENO');
 assert.equal((await owner.query("SELECT count(*)::int n FROM attachments WHERE laboratory_id=$1 AND entity='orden' AND entity_id=$2 AND file_name='ajeno-217.pdf'",[lab,a.order_id])).rows[0].n,0,'el 422 no deja el archivo guardado');
 // Con otra entidad el metadato no se admite.
 const otraEntidad=await http.raw(admin,{method:'POST',url:`/api/v1/archivos?${new URLSearchParams({entidad:'envio',id:randomUUID(),nombre:'x.pdf',visibilidad:'operacional',trabajo:w1})}`,payload:Buffer.from('x'),headers:{'content-type':'application/octet-stream','idempotency-key':randomUUID()}});
 assert.equal(otraEntidad.status,400,JSON.stringify(otraEntidad.body));
});

// d) Detalle del tablero y Logística: la pieza compartida trae trabajos [1,2] y se registra una sola vez.
const S={};
const ok=(r,status=200)=>{assert.equal(r.status,status,JSON.stringify(r.body));return r.body;};
async function ordenEnviada(){
 const made=await guardar(cuerpo({porTrabajo:[[otro(MODELO)],[otro(MORDIDA),otro(MODELO)]]}));
 await cotizarSonda(env,made.order_id);
 const d=await env.dto(made.order_id);
 ok(await env.post(`/api/v1/captura/ordenes/${made.order_id}/enviar`,{context_id:env.context,expected_revision:d.revision}));
 return made;
}
test('d1) detalle del tablero: material_dejado trae trabajos [1,2] en la pieza compartida y [2] en la otra',async()=>{
 S.coordinador=await sesion('coordinador');
 const made=await ordenEnviada();
 const det=ok(await http.get(S.coordinador,`/api/v1/tablero/ordenes/${made.order_id}`));
 const por=Object.fromEntries(det.material_dejado.map(p=>[p.other_text,p.trabajos]));
 assert.deepEqual(por,{[MODELO]:[1,2],[MORDIDA]:[2]},JSON.stringify(det.material_dejado));
 assert.equal(det.material_dejado.length,2);
});

const hoy=async()=>(await owner.query('SELECT (now() AT TIME ZONE $1)::date::text AS d',[config.laboratoryTimezone])).rows[0].d;
const envio=async id=>ok(await http.get(S.logistica,`${L}/envios/${id}`));
test('d2) Logística: la pieza compartida se registra una sola vez y trae trabajos [1,2]; sin registrar no se carga',async()=>{
 for(const u of['coordinador','tecnico','calidad','logistica'])S[u]=await sesion(u);
 const made=await ordenEnviada(),orderId=made.order_id;
 // Captura: la orden enviada se acepta (con compromiso de fecha) y se incorpora; la incorporación crea las unidades.
 let unidades;
 {const dto=await env.dto(orderId);
  const date=(await owner.query("SELECT((clock_timestamp() AT TIME ZONE $1)::date+7)::text date",[config.laboratoryTimezone])).rows[0].date;
  const q=ok(await env.post(`/api/v1/captura/ordenes/${orderId}/cotizacion`,{context_id:env.context,expected_revision:dto.admin_revision,kind:'guardada',reason:null}),201);
  const dto2=await env.dto(orderId);
  ok(await env.post(`/api/v1/captura/ordenes/${orderId}/aceptacion`,{context_id:env.context,expected_revision:dto2.admin_revision,expected_order_revision:dto2.revision,quote_revision:q.quote_revision,priority:'normal',site_id:null,observations:null,
   commitments:dto2.works.map(w=>({work_id:w.work_id,committed_due_date:date,requested_due_date_response:null,reason_code:'otro',reason:'Compromiso manual 217'}))}));
  const dto3=await env.dto(orderId);
  const inc=ok(await env.post(`/api/v1/captura/ordenes/${orderId}/incorporacion`,{context_id:env.context,expected_revision:dto3.admin_revision,expected_order_revision:dto3.revision,quote_revision:q.quote_revision,work_ids:null}));
  unidades=inc.units.map(u=>u.unit_id);}
 assert.equal(unidades.length,2);
 const ids=[];
 for(const unitId of unidades){
  let revision=(await owner.query('SELECT revision::text FROM production_units WHERE laboratory_id=$1 AND id=$2',[lab,unitId])).rows[0].revision,r;
  for(let i=0;i<30;i++){
   r=await http.post(S.tecnico,`/api/v1/produccion/unidades/${unitId}/avance`,{expected_revision:revision});
   if(r.status===409&&r.body.code==='CALIDAD_PENDIENTE')break;
   ok(r);revision=r.body.revision;if(r.body.station==='calidad')break;
  }
  const checklist=ok(await http.get(S.calidad,'/api/v1/calidad/checklists')).items[0];
  r=ok(await http.post(S.calidad,`/api/v1/calidad/unidades/${unitId}/inspeccion`,{expected_revision:revision,checklist_id:checklist.id,checklist_version:checklist.current_version,
   results:checklist.items.map(i=>({item_id:i.id,...(i.type==='check'?{checked:true}:{value:'ok'})})),outcome:'aprobada',materials_justification:'Prueba 217 (sin materiales)'}));
  assert.equal(r.status,'lista');ids.push(unitId);
 }
 const today=await hoy();
 const cr=ok(await http.post(S.logistica,`${L}/envios`,{unit_ids:ids,window_date:today,window_start:'16:00',window_end:'18:00'}),201);
 const s=await envio(cr.shipment_id);
 assert.equal(s.material_pendiente,true);
 const mat=s.material[0];
 const piezasEnvio=mat.material_regreso;
 assert.equal(piezasEnvio.length,2,JSON.stringify(piezasEnvio));
 assert.deepEqual(piezasEnvio.find(p=>p.other_text===MODELO).trabajos,[1,2],JSON.stringify(piezasEnvio));
 assert.deepEqual(piezasEnvio.find(p=>p.other_text===MORDIDA).trabajos,[2]);
 // Se registra cada pieza una sola vez (aunque esté en 2 trabajos).
 const nModelo=piezasEnvio.find(p=>p.other_text===MODELO).item_no,nMordida=piezasEnvio.find(p=>p.other_text===MORDIDA).item_no;
 const reg=async items=>http.post(S.logistica,`${L}/envios/${cr.shipment_id}/material-regreso`,{expected_revision:(await envio(cr.shipment_id)).revision,items:items.map(([item_no,outcome])=>({order_id:orderId,item_no,outcome}))});
 ok(await reg([[nModelo,'regresa']]));
 assert.equal((await envio(cr.shipment_id)).material_pendiente,true);
 ok(await reg([[nMordida,'va_en_trabajo']]));
 const fin=await envio(cr.shipment_id);assert.equal(fin.material_pendiente,false);
 assert.equal((await owner.query('SELECT count(*)::int n FROM logistics_sent_item_outcomes WHERE laboratory_id=$1 AND shipment_id=$2 AND order_id=$3',[lab,cr.shipment_id,orderId])).rows[0].n,2);
});
