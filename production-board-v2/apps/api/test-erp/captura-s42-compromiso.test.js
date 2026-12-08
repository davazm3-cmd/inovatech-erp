import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {owner,config,USERS,nuevaApp,cliente,sesion} from './helpers.js';
import {instalarCalendarioSintetico} from './captura-configuracion-fixture.js';
import {fechaDiaTexto} from '../../../shared/fechas-texto.js';

let app,http,orderId,workId,customerId,dentistId,itemId,contexts={},sessions={};
before(async()=>{
 await instalarCalendarioSintetico(owner,config.labId,USERS.admin);
 const prior=spawnSync(process.execPath,['apps/api/test-erp/captura-incorporacion-circuito.test.js'],{cwd:process.cwd(),env:process.env,encoding:'utf8',timeout:180000});
 assert.equal(prior.status,0,`Fixture de aceptación aislado: ${prior.stderr}\n${prior.stdout.slice(-3000)}`);
 const order=(await owner.query(`SELECT o.id,o.customer_id,h.requesting_dentist_id,w.id AS work_id,v.catalog_item_id FROM orders o JOIN order_admin a ON(a.laboratory_id,a.order_id)=(o.laboratory_id,o.id)
  JOIN order_header_versions h ON(h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision)
  JOIN works w ON(w.laboratory_id,w.order_id)=(o.laboratory_id,o.id)
  JOIN work_versions v ON(v.laboratory_id,v.work_id,v.work_revision)=(w.laboratory_id,w.id,w.work_revision)
  WHERE o.laboratory_id=$1 AND h.patient_reference LIKE 'Circuito SINTÉTICO %' AND a.approved_at IS NOT NULL
  AND a.frozen_at IS NULL AND a.cancelled_at IS NULL AND a.delivered_at IS NULL AND w.retired_at IS NULL ORDER BY o.created_at DESC LIMIT 1`,[config.labId])).rows[0];
 assert.ok(order,'Se requiere una orden real aceptada antes de producción');orderId=order.id;workId=order.work_id;customerId=order.customer_id;dentistId=order.requesting_dentist_id;itemId=order.catalog_item_id;
 const c=await owner.connect();try{await c.query('BEGIN');
  for(const [role,user] of [['administracion',USERS.admin],['recepcion',USERS.recepcion],['coordinacion',USERS.coordinador],['tecnico',USERS.tecnico]]){
   contexts[role]=randomUUID();
   await c.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,capture_duty)VALUES($1,$2,$3,'lab_staff',$4,'reception')",[config.labId,contexts[role],user,order.customer_id]);
   await c.query("INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,'orders.read')",[config.labId,contexts[role]]);
   if(role==='recepcion')await c.query("INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,'orders.create')",[config.labId,contexts[role]]);
  }
  await c.query('COMMIT');
 }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
 // Lista de elementos enviados SINTÉTICA para el tipo de trabajo de la orden (sin depender de otras pruebas).
 const tipo=(await owner.query('SELECT category FROM catalog_items WHERE laboratory_id=$1 AND id=$2',[config.labId,itemId])).rows[0].category;
 await owner.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes)VALUES($1,$2,'elementos_enviados',$3,'Elemento S42 SINTÉTICO',$4)",
  [config.labId,randomUUID(),`s42-${randomUUID().slice(0,8)}`,JSON.stringify({tipos_trabajo:[tipo],avisar_si_falta_en:[]})]);
 app=await nuevaApp({dispatcher:false});http=cliente(app);
 [sessions.administracion,sessions.recepcion,sessions.coordinacion,sessions.tecnico]=await Promise.all([sesion('admin'),sesion('recepcion'),sesion('coordinador'),sesion('tecnico')]);
});
after(async()=>{await app?.close();await owner.end();});

const path=()=>`/api/v1/captura/ordenes/${orderId}/ajustes-administrativos`;
const post=(role,body)=>http.post(sessions[role],path(),{context_id:contexts[role],...body},{extraHeaders:{'x-order-context':contexts[role]}});
const vista=async()=>{const v=await http.raw(sessions.administracion,{url:path(),headers:{'x-order-context':contexts.administracion}});assert.equal(v.status,200,JSON.stringify(v.body));return v.body;};
const avisos=async()=>(await owner.query(`SELECT n.title,n.body FROM capture_change_notice_contexts x JOIN notifications n ON(n.laboratory_id,n.id)=(x.laboratory_id,x.notification_id) WHERE x.laboratory_id=$1 AND x.order_id=$2 AND n.kind='captura.cambio_clinica' ORDER BY n.created_at,n.id`,[config.labId,orderId])).rows;

test('CA-127/CA-234: cambiar el compromiso con motivo avisa a la clínica con fecha anterior, nueva y motivo',async()=>{
 // Destinatario SINTÉTICO: administración de la clínica de la orden, con portal visible (el aviso exige lectura vigente de la orden).
 const clinica=randomUUID(),ctxClinica=randomUUID();
 await owner.query("UPDATE customer_portal_settings SET capture_confirmed_at=coalesce(capture_confirmed_at,clock_timestamp()),visibility=ARRAY(SELECT DISTINCT unnest(visibility||ARRAY['ordenes'])),budget_visibility='todos',budget_user_id=NULL,revision=revision+1 WHERE laboratory_id=$1 AND customer_id=$2",[config.labId,customerId]);
 await owner.query("INSERT INTO users(laboratory_id,id,display_name)VALUES($1,$2,'Clínica compromiso SINTÉTICA')",[config.labId,clinica]);
 await owner.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id)VALUES($1,$2,$3,'clinic_admin',$4)",[config.labId,ctxClinica,clinica,customerId]);
 await owner.query("INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,'orders.read')",[config.labId,ctxClinica]);
 const codigo=(await owner.query("SELECT code FROM capture_system_reasons WHERE kind='fecha_compromiso' AND code<>'otro' ORDER BY (code='peticion_clinica') DESC,code LIMIT 1")).rows[0].code;
 const v=await vista(),w=(await owner.query('SELECT committed_due_date::text AS d,($1::date+1)::text AS nueva FROM work_admin WHERE laboratory_id=$2 AND work_id=$3',[null,config.labId,workId])).rows[0];
 const nueva=(await owner.query('SELECT ($1::date+1)::text AS d',[w.d])).rows[0].d,antes=(await avisos()).length;
 const r=await post('administracion',{kind:'compromiso',expected_revision:v.revision,expected_admin_revision:v.admin_revision,work_id:workId,committed_due_date:nueva,reason_code:codigo,reason:'Motivo SINTÉTICO de cambio'});
 assert.equal(r.status,200,JSON.stringify(r.body));
 const despues=await avisos();assert.ok(despues.length>antes,'la clínica recibe el aviso del cambio de compromiso');
 const ultimo=despues.at(-1);assert.equal(ultimo.title,'Fecha compromiso actualizada por el laboratorio');
 assert.ok(ultimo.body.includes(fechaDiaTexto(w.d))&&ultimo.body.includes(fechaDiaTexto(nueva))&&ultimo.body.includes('Motivo SINTÉTICO de cambio'),ultimo.body);
 assert.equal((await owner.query('SELECT committed_due_date::text AS d FROM work_admin WHERE laboratory_id=$1 AND work_id=$2',[config.labId,workId])).rows[0].d,nueva,'el compromiso cambió');
 const dest=(await owner.query(`SELECT x.user_id,ctx.kind,ctx.customer_id,x.requires_economy,x.actor_id FROM capture_change_notice_contexts x JOIN order_contexts ctx ON(ctx.laboratory_id,ctx.id)=(x.laboratory_id,x.context_id)
  JOIN notifications n ON(n.laboratory_id,n.id)=(x.laboratory_id,x.notification_id) WHERE x.laboratory_id=$1 AND x.order_id=$2 AND n.body LIKE $3`,[config.labId,orderId,'%Motivo SINTÉTICO de cambio%'])).rows;
 assert.ok(dest.some(d=>d.user_id===clinica),'la clínica de la orden recibe el aviso');assert.ok(!dest.some(d=>d.kind==='lab_staff'),'el personal del laboratorio no recibe el aviso de clínica');
 for(const d of dest){assert.equal(d.customer_id,customerId);assert.ok(['independent_dentist','clinic_dentist','clinic_admin','clinic_staff'].includes(d.kind),d.kind);assert.equal(d.requires_economy,false);assert.notEqual(d.user_id,d.actor_id);}
});
test('CA-127 V-330: registrar la recepción de un pedido aceptado sin ella muestra la propuesta junto a la fecha vigente y no mueve el compromiso',async()=>{
 let v=await vista();
 const quita=await post('administracion',{kind:'fechas',expected_revision:v.revision,expected_admin_revision:v.admin_revision,received_at:null,reason:'Quitar recepción SINTÉTICA'});
 assert.equal(quita.status,200,JSON.stringify(quita.body));assert.equal(quita.body.avisos,undefined);
 const antes=(await owner.query('SELECT committed_due_date::text AS d FROM work_admin WHERE laboratory_id=$1 AND work_id=$2',[config.labId,workId])).rows[0].d;
 v=await vista();
 const pone=await post('administracion',{kind:'fechas',expected_revision:v.revision,expected_admin_revision:v.admin_revision,received_at:new Date().toISOString(),reason:'Llegó el trabajo SINTÉTICO'});
 assert.equal(pone.status,200,JSON.stringify(pone.body));assert.ok(pone.body.avisos?.length>=1,JSON.stringify(pone.body));
 const a=pone.body.avisos[0];assert.equal(a.work_id,workId);assert.equal(a.committed_due_date,antes);
 assert.equal(a.message,`Llegó el trabajo. La propuesta del trabajo ${a.n} es el ${fechaDiaTexto(a.proposed_due_date)}; su fecha compromiso es el ${fechaDiaTexto(antes)}. Déjala o cámbiala con su motivo.`);
 assert.equal((await owner.query('SELECT committed_due_date::text AS d FROM work_admin WHERE laboratory_id=$1 AND work_id=$2',[config.labId,workId])).rows[0].d,antes);
 const repetida=await post('administracion',{kind:'fechas',expected_revision:(await vista()).revision,expected_admin_revision:(await vista()).admin_revision,requested_due_date:null,reason:'Sin cambio de recepción'});
 assert.notEqual(repetida.body.avisos?.length>0,true,'una edición que no registra la llegada no repite V-330');
});

const cuerpoS42=({fisico})=>{
 return {contract_version:'2',context_id:contexts.recepcion,customer_id:customerId,header:{patient_reference:'S42 SINTÉTICO '+randomUUID(),requesting_dentist_id:dentistId,dentition:'adulta',received_at:null,requested_due_date:null,instructions:null},
  sent_items:fisico?[{kind:'otro',other_text:'Modelo físico SINTÉTICO'}]:[],tooth_states:[],works:[{client_work_key:randomUUID(),catalog_item_id:itemId,catalog_item_version:'1',quantity:'1',description:'Trabajo S42',instructions:null,requested_due_date:null,
   lines:[{line_no:1,line_key:randomUUID(),catalog_item_id:itemId,catalog_item_version:'1',restoration_kind:'definitiva',arch:'superior',teeth:[{tooth:11,role:'unidad'}],connectors:[]}]}]};
};
const crearYEnviar=async({fisico})=>{
 const body=cuerpoS42({fisico});
 const x={extraHeaders:{'x-order-context':contexts.recepcion}};
 const alta=await http.post(sessions.recepcion,'/api/v1/captura/ordenes',body,x);assert.equal(alta.status,201,JSON.stringify(alta.body));const id=alta.body.order_id;
 const esc=await http.post(sessions.recepcion,`/api/v1/captura/ordenes/${id}/escaneos`,{context_id:contexts.recepcion,url:'https://escaneos.ejemplo.test/s42',replaces_link_id:null},x);assert.equal(esc.status,201,JSON.stringify(esc.body));
 const rev=(await owner.query('SELECT revision::text r FROM orders WHERE laboratory_id=$1 AND id=$2',[config.labId,id])).rows[0].r;
 const env=await http.post(sessions.recepcion,`/api/v1/captura/ordenes/${id}/enviar`,{context_id:contexts.recepcion,expected_revision:rev,attachment_ids:[],scan_link_ids:[esc.body.link_id]},x);assert.equal(env.status,200,JSON.stringify(env.body));
 return {id,env};
};
const estado=async id=>(await owner.query(`SELECT o.revision::text,o.header_revision::text,(SELECT count(*)::int FROM order_header_versions WHERE laboratory_id=o.laboratory_id AND order_id=o.id AND received_at IS NOT NULL) AS con_recepcion,
 (SELECT received_at IS NOT NULL FROM order_header_versions h WHERE h.laboratory_id=o.laboratory_id AND h.order_id=o.id AND h.header_revision=o.header_revision) AS vigente,
 (SELECT (received_at AT TIME ZONE $3)::date::text=(clock_timestamp() AT TIME ZONE $3)::date::text FROM order_header_versions h WHERE h.laboratory_id=o.laboratory_id AND h.order_id=o.id AND h.header_revision=o.header_revision) AS hoy,
 (SELECT count(*)::int FROM audit_entries WHERE laboratory_id=o.laboratory_id AND entity_id=o.id AND action='recepcion_registrada_servidor') AS auditorias FROM orders o WHERE o.laboratory_id=$1 AND o.id=$2`,[config.labId,id,config.laboratoryTimezone])).rows[0];
// Decisión de David (2026-10-19, reemplaza DP10): el laboratorio que registra la orden pone la recepción con la hora del
// servidor; DEC-CAP-53 (recepción sola del pedido solo digital) sigue para el portal en captura-s42-portal-recepcion.test.js.
test('CA-123 (2026-10-19): el laboratorio registra un pedido solo digital y nace con la recepción del día del envío',async()=>{
 const {id,env}=await crearYEnviar({fisico:false}),e=await estado(id);
 assert.equal(e.vigente,true);assert.equal(e.hoy,true);assert.equal(e.con_recepcion,1);assert.equal(e.auditorias,1);assert.equal(String(env.body.revision),e.revision);
});
test('CA-123 (2026-10-19): con elementos físicos, el laboratorio que registra la orden también pone la recepción',async()=>{
 const {id}=await crearYEnviar({fisico:true}),e=await estado(id);
 assert.equal(e.vigente,true);assert.equal(e.hoy,true);assert.equal(e.con_recepcion,1);assert.equal(e.auditorias,1);
});

const versiones=async id=>(await owner.query('SELECT header_revision::text AS h,received_at IS NOT NULL AS recibida FROM order_header_versions WHERE laboratory_id=$1 AND order_id=$2 ORDER BY header_revision',[config.labId,id])).rows;
test('2026-10-19: borrador del laboratorio enviado después registra la recepción en una versión nueva',async()=>{
 const {id}=await crearYEnviar({fisico:false}),v=await versiones(id),e=await estado(id);
 assert.equal(v.length,2);assert.deepEqual(v.map(x=>x.recibida),[false,true]);assert.equal(e.header_revision,v[1].h);assert.equal(e.auditorias,1);
});
test('2026-10-19: creado y enviado en la misma operación guarda la recepción en la primera versión, sin versión ni revisión extra',async()=>{
 const x={extraHeaders:{'x-order-context':contexts.recepcion}},ctx=contexts.recepcion;
 const prep=await http.post(sessions.recepcion,'/api/v1/captura/preparaciones',{context_id:ctx,customer_id:customerId,requesting_dentist_id:dentistId},x);assert.equal(prep.status,201,JSON.stringify(prep.body));
 const esc=await http.post(sessions.recepcion,`/api/v1/captura/preparaciones/${prep.body.preparation_id}/escaneos`,{context_id:ctx,url:'https://escaneos.ejemplo.test/s42-misma',additional:false,replaces_link_id:null},x);assert.equal(esc.status,201,JSON.stringify(esc.body));
 const r=await http.post(sessions.recepcion,'/api/v1/captura/ordenes/alta-directa',{...cuerpoS42({fisico:false}),preparation_id:prep.body.preparation_id,attachment_ids:[],scan_link_ids:[esc.body.link_id],action:'registrar'},x);
 assert.equal(r.status,201,JSON.stringify(r.body));
 const id=r.body.order_id,v=await versiones(id),e=await estado(id);
 assert.equal(v.length,1,JSON.stringify(v));assert.equal(v[0].recibida,true);assert.equal(e.header_revision,'1');assert.equal(e.hoy,true);assert.equal(e.auditorias,1);
 assert.equal(String(r.body.revision),e.revision);
 const antes=(await owner.query("SELECT count(*)::int n FROM order_events WHERE laboratory_id=$1 AND order_id=$2 AND title='Recepción registrada'",[config.labId,id])).rows[0].n;assert.equal(antes,1);
});
test('DEC-CAP-53: la versión de cabecera sigue inmutable salvo received_at NULL a valor en su propia transacción',async()=>{
 const {id}=await crearYEnviar({fisico:true});
 const fallo=async(sql,params,fn)=>{const c=await owner.connect();try{await c.query('BEGIN');if(fn)await fn(c);await assert.rejects(c.query(sql,params),/immutable historical record/);}finally{await c.query('ROLLBACK').catch(()=>{});c.release();}};
 const confirmada=(await versiones(id)).at(-1).h;
 await fallo('UPDATE order_header_versions SET received_at=clock_timestamp() WHERE laboratory_id=$1 AND order_id=$2 AND header_revision=$3',[config.labId,id,confirmada]);
 await fallo('DELETE FROM order_header_versions WHERE laboratory_id=$1 AND order_id=$2 AND header_revision=$3',[config.labId,id,confirmada]);
 const clonar=c=>c.query(`INSERT INTO order_header_versions(laboratory_id,order_id,header_revision,patient_reference,requesting_dentist_id,dentition,origin_channel,origin_reference,received_at,requested_due_date,instructions,customer_branch_id)
  SELECT laboratory_id,order_id,header_revision+1,patient_reference,requesting_dentist_id,dentition,origin_channel,origin_reference,NULL,requested_due_date,instructions,customer_branch_id FROM order_header_versions WHERE laboratory_id=$1 AND order_id=$2 AND header_revision=$3`,[config.labId,id,confirmada]);
 await fallo("UPDATE order_header_versions SET instructions='cambio' WHERE laboratory_id=$1 AND order_id=$2 AND header_revision=$3::int+1",[config.labId,id,confirmada],clonar);
 await fallo("UPDATE order_header_versions SET instructions='cambio',received_at=clock_timestamp() WHERE laboratory_id=$1 AND order_id=$2 AND header_revision=$3::int+1",[config.labId,id,confirmada],clonar);
 await fallo('DELETE FROM order_header_versions WHERE laboratory_id=$1 AND order_id=$2 AND header_revision=$3::int+1',[config.labId,id,confirmada],clonar);
 const c=await owner.connect();try{await c.query('BEGIN');await clonar(c);
  await c.query('UPDATE order_header_versions SET received_at=clock_timestamp() WHERE laboratory_id=$1 AND order_id=$2 AND header_revision=$3::int+1',[config.labId,id,confirmada]);
  await assert.rejects(c.query('UPDATE order_header_versions SET received_at=clock_timestamp() WHERE laboratory_id=$1 AND order_id=$2 AND header_revision=$3::int+1',[config.labId,id,confirmada]),/immutable historical record/);
 }finally{await c.query('ROLLBACK').catch(()=>{});c.release();}
});
