// S32-T2 (CA-039, CA-040): cambio de dentición con dientes que quedan fuera (V-101) y cambio de cabecera con odontograma (V-103).
// Datos SINTÉTICOS. Va en grupo aislado: crea catálogo técnico de implantes propio y no depende de otras pruebas.
import {before,after,test} from 'node:test';import assert from 'node:assert/strict';import {randomUUID} from 'node:crypto';
import {config,owner,USERS,nuevaApp,cliente,sesion} from './helpers.js';
import {capturarConfiguracion,restaurarConfiguracion,instalarCalendarioSintetico} from './captura-configuracion-fixture.js';
import {prepararContextoSondas,conceptoSonda,definicionSonda,lineaSonda,trabajoSonda,cuerpoSonda,cotizarSonda} from './captura-paridad-clinica-builder.mjs';
let ultimaCotizacion,elemento,configuracionDuplicados,app,http,admin,env,corona,coronaImplante,sufijo,sistema,conexion;
const rol=(role,admits_implante=false)=>({role,admits_normal:!admits_implante,admits_ausente:false,admits_implante});
const OK=(r,s=200)=>{assert.equal(r.status,s,JSON.stringify(r.body));return r.body;};
const path='/api/v1/captura/ordenes';
const estadoImplante=tooth=>({tooth,state:'implante',implant_system_catalog:'implante_sistemas',implant_system_code:sistema,implant_connection_catalog:'implante_conexiones',implant_connection_code:conexion});
before(async()=>{
 // Registrar como laboratorio pone la recepción (Decisión de David, 2026-10-19): aceptar propone fechas y necesita calendario.
 await instalarCalendarioSintetico(owner,config.labId,USERS.admin);
 configuracionDuplicados=await capturarConfiguracion(owner,config.labId,['ordenes.duplicados']);
 {const c=await owner.connect();try{await c.query('BEGIN');const operation=randomUUID();await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash)VALUES($1,$2,$3,'guardarConfiguracion','S32-duplicados-SINTETICO')",[config.labId,USERS.admin,operation]);
  const revision=(await c.query("SELECT(coalesce(max(revision),0)+1)::text AS revision FROM settings_versions WHERE laboratory_id=$1 AND scope='ordenes.duplicados'",[config.labId])).rows[0].revision;
  await c.query("INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason)VALUES($1,'ordenes.duplicados',$2,$3,$4,$5,$6)",[config.labId,revision,JSON.stringify({valor:24,unidad:'horas'}),USERS.admin,operation,'Ventana SINTÉTICA para probar la edición S32']);
  await c.query("INSERT INTO settings_current(laboratory_id,scope,revision)VALUES($1,'ordenes.duplicados',$2)ON CONFLICT(laboratory_id,scope)DO UPDATE SET revision=excluded.revision",[config.labId,revision]);
  await c.query("UPDATE operations SET status='confirmed',http_status=200,result='{}'WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3",[config.labId,USERS.admin,operation]);await c.query('COMMIT');}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}}
 app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');env=await prepararContextoSondas(http,admin);sufijo=randomUUID().slice(0,8);
 sistema='s32t2_sis_'+sufijo;conexion='s32t2_con_'+sufijo;
 await owner.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes)VALUES($1,$2,'implante_sistemas',$3,'Sistema S32 SINTÉTICO','{}'::jsonb)",[config.labId,randomUUID(),sistema]);
 await owner.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes)VALUES($1,$2,'implante_conexiones',$3,'Conexión S32 SINTÉTICA',$4::jsonb)",[config.labId,randomUUID(),conexion,JSON.stringify({sistema})]);
 elemento='modelo-s32-'+sufijo;
 await owner.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes)VALUES($1,$2,'elementos_enviados',$3,'Modelo S32 SINTÉTICO',$4::jsonb)",[config.labId,randomUUID(),elemento,JSON.stringify({tipos_trabajo:['implante'],avisar_si_falta_en:[]})]);
 corona=await conceptoSonda(env,definicionSonda({display_name:'Corona S32 SINTÉTICA',roles:[rol('unidad')]}),{prices:{unico:'1100.00'}});
 coronaImplante=await conceptoSonda(env,definicionSonda({category:'implante',display_name:'Corona sobre implante S32 SINTÉTICA',implant_data_policy:'obligatorio',roles:[rol('unidad',true)]}),{prices:{unico:'1200.00'}});
});
after(async()=>{try{if(configuracionDuplicados)await restaurarConfiguracion(owner,config.labId,USERS.admin,configuracionDuplicados);}finally{await app?.close();await owner.end();}});

const trabajos=(item,nums,extra={})=>nums.map(tooth=>trabajoSonda(item,lineaSonda(item,{line_no:1,arch:[1,2,5,6].includes(Math.floor(tooth/10))?'superior':'inferior',teeth:[{tooth,role:'unidad'}],...extra})));
// Orden enviada (editable por el laboratorio): cotizada, con un escaneo, lista para «edición».
async function ordenEnviada(body){
 const id=OK(await env.post(path,body),201).order_id;
 const scan=OK(await env.post(`${path}/${id}/escaneos`,{context_id:env.context,url:'https://example.com/escaneo-s32-sintetico',replaces_link_id:null}),201);
 ultimaCotizacion=(await cotizarSonda(env,id)).quote_revision;const d=await env.dto(id);
 OK(await env.post(`${path}/${id}/enviar`,{context_id:env.context,expected_revision:d.revision,attachment_ids:[],scan_link_ids:[scan.link_id]}));
 return id;
}
const cab=d=>({patient_reference:d.header.patient_reference,requesting_dentist_id:d.header.requesting_dentist_id,dentition:d.header.dentition,received_at:d.header.received_at,requested_due_date:d.header.requested_due_date,instructions:d.header.instructions});
const edicion=(id,d,cambios)=>env.post(`${path}/${id}/edicion`,{edit:{contract_version:'2',context_id:env.context,customer_id:d.customer_id,expected_revision:d.revision,reason:'Edición S32 SINTÉTICA',
 header:{patient_reference:d.header.patient_reference,requesting_dentist_id:d.header.requesting_dentist_id,dentition:d.header.dentition,received_at:d.header.received_at,requested_due_date:d.header.requested_due_date,instructions:d.header.instructions},
 tooth_states:d.tooth_states,works:d.works.map(w=>({client_work_key:w.work_id,work_id:w.work_id,catalog_item_id:w.catalog_item_id,catalog_item_version:w.catalog_item_version,quantity:w.quantity,description:w.description,instructions:w.instructions,urgent:w.urgent,requested_due_date:w.requested_due_date,
  lines:w.lines.map(l=>({line_no:l.line_no,line_key:l.line_key,catalog_item_id:l.catalog_item_id,catalog_item_version:l.catalog_item_version,restoration_kind:l.restoration_kind,arch:l.arch,teeth:l.teeth.map(t=>({tooth:t.tooth,role:t.role})),connectors:l.connectors}))})),
 sent_items:d.sent_items,...cambios},expected_admin_revision:d.admin_revision,reenviar:false,quote_reference:null});
const cabeceras=async id=>(await owner.query('SELECT count(*)::int n FROM order_header_versions WHERE laboratory_id=$1 AND order_id=$2',[config.labId,id])).rows[0].n;

test('CA-039 / V-101: cambiar a infantil con 16 y 17 devuelve 422 con el texto literal y la lista, y no guarda',async()=>{
 const id=await ordenEnviada(cuerpoSonda(env,trabajos(corona,[16,17])));
 const d=await env.dto(id),antes=await cabeceras(id),e=await edicion(id,d,{});
 // La solicitud base no cambia la dentición: es el control de que la edición completa sí llega a la API.
 assert.equal(e.status,422,JSON.stringify(e.body));assert.equal(e.body.code,'SIN_CAMBIOS');
 const r=await edicion(id,d,{header:{...cab(d),dentition:'infantil'}});
 assert.equal(r.status,422,JSON.stringify(r.body));
 assert.equal(r.body.code,'DIENTES_FUERA_AL_CAMBIAR_DENTICION');
 assert.equal(r.body.message,'Con la dentición infantil quedan fuera los dientes 17 y 16. Quítelos de sus líneas antes de cambiarla.');
 assert.deepEqual(r.body.field_errors?.[0]?.dientes,[17,16]);
 const despues=await env.dto(id);
 assert.equal(despues.header.dentition,'adulta');assert.equal(despues.revision,d.revision);assert.equal(await cabeceras(id),antes);
});
test('CA-039 / V-101: guardar un borrador cambiando a infantil con 16 y 17 devuelve 422 con el mismo texto y no guarda',async()=>{
 const id=OK(await env.post(path,cuerpoSonda(env,trabajos(corona,[16,17]))),201).order_id;
 const d=await env.dto(id),antes=await cabeceras(id);
 const r=await env.post(`${path}/${id}`,{...cuerpoSonda(env,trabajos(corona,[16,17])),header:{...cab(d),dentition:'infantil'},expected_revision:d.revision,reason:'Borrador S32 SINTÉTICO'});
 assert.equal(r.status,422,JSON.stringify(r.body));assert.equal(r.body.code,'DIENTES_FUERA_AL_CAMBIAR_DENTICION');
 assert.equal(r.body.message,'Con la dentición infantil quedan fuera los dientes 17 y 16. Quítelos de sus líneas antes de cambiarla.');
 assert.deepEqual(r.body.field_errors?.[0]?.dientes,[17,16]);
 const despues=await env.dto(id);assert.equal(despues.header.dentition,'adulta');assert.equal(despues.revision,d.revision);assert.equal(await cabeceras(id),antes);
});
test('CA-039 / V-101: la misma edición que también quita esos dientes sí guarda',async()=>{
 const id=await ordenEnviada(cuerpoSonda(env,trabajos(corona,[16,17])));
 const d=await env.dto(id),destino=[54,55];
 const works=d.works.map((w,i)=>({client_work_key:w.work_id,work_id:w.work_id,catalog_item_id:w.catalog_item_id,catalog_item_version:w.catalog_item_version,quantity:w.quantity,description:w.description,instructions:w.instructions,urgent:w.urgent,requested_due_date:w.requested_due_date,
  lines:w.lines.map(l=>({line_no:l.line_no,line_key:l.line_key,catalog_item_id:l.catalog_item_id,catalog_item_version:l.catalog_item_version,restoration_kind:l.restoration_kind,arch:'superior',teeth:[{tooth:destino[i],role:'unidad'}],connectors:[]}))}));
 const r=await edicion(id,d,{header:{...cab(d),dentition:'infantil'},works});
 assert.equal(r.status,200,JSON.stringify(r.body));
 const despues=await env.dto(id);assert.equal(despues.header.dentition,'infantil');
 assert.deepEqual(despues.works.flatMap(w=>w.lines.flatMap(l=>l.teeth.map(t=>t.tooth))).sort(),destino);
});
test('CA-039 / V-100 y V-102: infantil acepta 55 y rechaza 15 nombrando el diente; mixta no admite 13 y 53 juntos y acepta el 16',async()=>{
 const infantil=(n)=>({...cuerpoSonda(env,trabajos(corona,[n])),header:{...cuerpoSonda(env,[]).header,dentition:'infantil'}});
 OK(await env.post(path,infantil(55)),201);
 const mal=await env.post(path,infantil(15));assert.equal(mal.status,422,JSON.stringify(mal.body));assert.equal(mal.body.code,'DIENTE_FUERA_DE_DENTICION');assert.equal(mal.body.message,'El diente 15 no existe en la dentición infantil de la orden.');
 const mixta=works=>({...cuerpoSonda(env,works),header:{...cuerpoSonda(env,[]).header,dentition:'mixta'}});
 const dos=await env.post(path,mixta(trabajos(corona,[13,53])));assert.equal(dos.status,422,JSON.stringify(dos.body));assert.equal(dos.body.code,'POSICION_DUPLICADA');
 OK(await env.post(path,mixta(trabajos(corona,[13,16]))),201);OK(await env.post(path,mixta(trabajos(corona,[53,16]))),201);
});
test('CA-040 / V-103: 14 y 15 Ausentes no cobran; un diente con dos estados se rechaza con el texto literal',async()=>{
 const body=cuerpoSonda(env,trabajos(corona,[13,16]),{states:[{tooth:14,state:'ausente'},{tooth:15,state:'ausente'}]});
 const id=OK(await env.post(path,body),201).order_id;
 const q=await cotizarSonda(env,id);assert.equal(q.total,'2200.00','el estado no cobra: solo las dos coronas');
 assert.deepEqual((await env.dto(id)).tooth_states.map(s=>[s.tooth,s.state]),[[14,'ausente'],[15,'ausente']]);
 const doble=cuerpoSonda(env,trabajos(corona,[13,16]),{states:[{tooth:14,state:'ausente'},{tooth:14,state:'implante',implant_system_catalog:null,implant_system_code:null,implant_connection_catalog:null,implant_connection_code:null}]});
 const r=await env.post(path,doble);assert.equal(r.status,422,JSON.stringify(r.body));assert.equal(r.body.code,'ESTADO_DUPLICADO');
 assert.equal(r.body.message,'El diente 14 tiene dos estados. Deje uno: Normal, Ausente o Implante.');
 assert.equal((await owner.query("SELECT count(*)::int n FROM order_tooth_states s JOIN orders o ON(o.laboratory_id,o.id)=(s.laboratory_id,s.order_id) WHERE s.laboratory_id=$1 AND s.tooth=14 AND o.capture_context_id=$2 AND s.state='implante'",[config.labId,env.context])).rows[0].n,0);
});
async function aceptar(id){
 const d=await env.dto(id),fecha=(await owner.query("SELECT((clock_timestamp()AT TIME ZONE $1)::date+7)::text AS date",[config.laboratoryTimezone])).rows[0].date;
 OK(await env.post(`${path}/${id}/aceptacion`,{context_id:env.context,expected_revision:d.admin_revision,expected_order_revision:d.revision,quote_revision:ultimaCotizacion,priority:'normal',site_id:null,observations:null,
  commitments:d.works.map(w=>({work_id:w.work_id,committed_due_date:fecha,requested_due_date_response:null,reason_code:'otro',reason:'Fecha manual SINTÉTICA sin recepción'}))}));
}
const ordenCaso017=()=>ordenEnviada(cuerpoSonda(env,trabajos(coronaImplante,[41,46,47],{retention:'atornillada_directa'}),{states:[41,46,47].map(estadoImplante),items:[{kind:'catalogo',item_code:elemento}]}));

async function comparar(id,antes){
 const despues=await env.dto(id);
 assert.notEqual(despues.header_revision,antes.header_revision,'hay versión nueva de cabecera');
 assert.equal(despues.header.dentition,antes.header.dentition,'la dentición no se pierde');
 assert.deepEqual(despues.tooth_states,antes.tooth_states,'los implantes conservan sistema y conexión');
 assert.deepEqual(despues.tooth_states.map(s=>s.implant_system_code),[sistema,sistema,sistema]);
 assert.deepEqual(despues.sent_items,antes.sent_items,'los elementos enviados se copian');
}
test('CA-040 / CASO-017: ajuste administrativo de fechas (recepción) conserva dentición, implantes con sistema y conexión y elementos enviados',async()=>{
 const id=await ordenCaso017();await aceptar(id);const antes=await env.dto(id);
 assert.equal(antes.tooth_states.length,3);assert.equal(antes.sent_items.length,1);
 const r=await env.post(`${path}/${id}/ajustes-administrativos`,{context_id:env.context,expected_revision:antes.revision,expected_admin_revision:antes.admin_revision,kind:'fechas',received_at:new Date().toISOString(),reason:'Recepción S32 SINTÉTICA'});
 assert.equal(r.status,200,JSON.stringify(r.body));await comparar(id,antes);
});
test('CA-040 / CASO-017: POST /tablero/ordenes/:id/cabecera conserva dentición, implantes y elementos enviados',async()=>{
 const id=await ordenCaso017(),antes=await env.dto(id);
 const cobertura=antes.works.map(w=>({work_id:w.work_id,affected:false,justification:'Solo cambia la fecha de recepción (prueba S32)'}));
 const r=await http.post(admin,`/api/v1/tablero/ordenes/${id}/cabecera`,{expected_revision:antes.admin_revision,received_at:new Date().toISOString(),reason:'Recepción S32 SINTÉTICA',coverage:cobertura});
 assert.equal(r.status,200,JSON.stringify(r.body));await comparar(id,antes);
});
