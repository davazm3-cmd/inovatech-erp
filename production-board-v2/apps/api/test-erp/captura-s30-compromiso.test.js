import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {owner,config,USERS,nuevaApp,cliente,sesion} from './helpers.js';
import {fechaDiaTexto} from '../../../shared/fechas-texto.js';

let app,http,orderId,workId,contexts={},sessions={};
before(async()=>{
 const prior=spawnSync(process.execPath,['apps/api/test-erp/captura-incorporacion-circuito.test.js'],{cwd:process.cwd(),env:process.env,encoding:'utf8',timeout:180000});
 assert.equal(prior.status,0,`Fixture de aceptación aislado: ${prior.stderr}\n${prior.stdout.slice(-3000)}`);
 const order=(await owner.query(`SELECT o.id,o.customer_id,h.requesting_dentist_id,w.id AS work_id,v.catalog_item_id FROM orders o JOIN order_admin a ON(a.laboratory_id,a.order_id)=(o.laboratory_id,o.id)
  JOIN order_header_versions h ON(h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision)
  JOIN works w ON(w.laboratory_id,w.order_id)=(o.laboratory_id,o.id)
  JOIN work_versions v ON(v.laboratory_id,v.work_id,v.work_revision)=(w.laboratory_id,w.id,w.work_revision)
  WHERE o.laboratory_id=$1 AND h.patient_reference LIKE 'Circuito SINTÉTICO %' AND a.approved_at IS NOT NULL
  AND a.frozen_at IS NULL AND a.cancelled_at IS NULL AND a.delivered_at IS NULL AND w.retired_at IS NULL ORDER BY o.created_at DESC LIMIT 1`,[config.labId])).rows[0];
 assert.ok(order,'Se requiere una orden real aceptada antes de producción');orderId=order.id;workId=order.work_id;
 const c=await owner.connect();try{await c.query('BEGIN');
  for(const [role,user] of [['administracion',USERS.admin],['recepcion',USERS.recepcion],['coordinacion',USERS.coordinador],['tecnico',USERS.tecnico]]){
   contexts[role]=randomUUID();
   await c.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,capture_duty)VALUES($1,$2,$3,'lab_staff',$4,'reception')",[config.labId,contexts[role],user,order.customer_id]);
   await c.query("INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,'orders.read')",[config.labId,contexts[role]]);
   if(role==='recepcion')await c.query("INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,'orders.create')",[config.labId,contexts[role]]);
  }
  await c.query('COMMIT');
 }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
 app=await nuevaApp({dispatcher:false});http=cliente(app);
 [sessions.administracion,sessions.recepcion,sessions.coordinacion,sessions.tecnico]=await Promise.all([sesion('admin'),sesion('recepcion'),sesion('coordinador'),sesion('tecnico')]);
});
after(async()=>{await app?.close();await owner.end();});

const path=()=>`/api/v1/captura/ordenes/${orderId}/ajustes-administrativos`;
const metadata=role=>http.raw(sessions[role],{url:path(),headers:{'x-order-context':contexts[role]}});
const post=(role,body)=>http.post(sessions[role],path(),{context_id:contexts[role],...body},{extraHeaders:{'x-order-context':contexts[role]}});
const snapshot=async()=>{
 const a=(await owner.query('SELECT revision::text,priority,site_id,committed_due_date::text FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[config.labId,orderId])).rows[0];
 const o=(await owner.query('SELECT revision::text,header_revision::text FROM orders WHERE laboratory_id=$1 AND id=$2',[config.labId,orderId])).rows[0];
 const w=(await owner.query('SELECT revision::text,committed_due_date::text FROM work_admin WHERE laboratory_id=$1 AND work_id=$2',[config.labId,workId])).rows[0];
 return {a,o,w};
};
const vista=async()=>{const v=await metadata('administracion');assert.equal(v.status,200,JSON.stringify(v.body));return v.body;};
const cuerpo=async(extra)=>{const v=await vista(),s=await snapshot();
 return {kind:'compromiso',expected_revision:v.revision,expected_admin_revision:v.admin_revision,work_id:workId,
  committed_due_date:(await owner.query('SELECT ($1::date+1)::text AS d',[s.w.committed_due_date])).rows[0].d,...extra};};
const rechazado=async(extra,status,code,message)=>{const antes=await snapshot(),r=await post('administracion',await cuerpo(extra));
 assert.equal(r.status,status,JSON.stringify(r.body));assert.equal(r.body.code,code,JSON.stringify(r.body));
 if(message!==undefined)assert.equal(r.body.message,message);assert.deepEqual(await snapshot(),antes);return r;};

test('CA-236 V-061: cambiar el compromiso sin código de motivo es 422 MOTIVO_REQUERIDO con su texto',async()=>{
 await rechazado({},422,'MOTIVO_REQUERIDO','Elige el motivo del cambio de fecha compromiso.');
 await rechazado({reason_code:null,reason:'Solo texto'},422,'MOTIVO_REQUERIDO','Elige el motivo del cambio de fecha compromiso.');
});
test('CA-236 V-325: código fuera de la lista es 422 MOTIVO_FUERA_DE_LISTA',async()=>{
 await rechazado({reason_code:'no-existe',reason:'x'},422,'MOTIVO_FUERA_DE_LISTA','Ese motivo no está en la lista. Elige uno de la lista o «Otro».');
});
test('258 (David, 2026-12-07): el motivo «Urgencia» ya no está en la lista y se rechaza como fuera de la lista',async()=>{
 const v=await vista();assert.ok(!JSON.stringify(v).includes('"urgencia"'),'la lista de motivos ya no ofrece «Urgencia»');
 await rechazado({reason_code:'urgencia',reason:'x'},422,'MOTIVO_FUERA_DE_LISTA','Ese motivo no está en la lista. Elige uno de la lista o «Otro».');
});
test('CA-236 V-326: «Otro» sin texto es 422 MOTIVO_REQUERIDO; el texto ya no se exige en el contrato',async()=>{
 const texto='Eligió «Otro»: escribe el motivo (hasta 500 caracteres).';
 await rechazado({reason_code:'otro'},422,'MOTIVO_REQUERIDO',texto);
 await rechazado({reason_code:'otro',reason:''},422,'MOTIVO_REQUERIDO',texto);
});
test('CA-236 V-034: 501 caracteres se rechaza con TEXTO_DEMASIADO_LARGO sin guardar nada',async()=>{
 const antes=await snapshot(),r=await post('administracion',await cuerpo({reason_code:'otro',reason:'x'.repeat(501)}));
 assert.equal(r.status,400,JSON.stringify(r.body));assert.ok([r.body.code,r.body.subcode].includes('TEXTO_DEMASIADO_LARGO'),JSON.stringify(r.body));assert.deepEqual(await snapshot(),antes);
});
test('CA-127 V-054/V-055: fecha pasada o anterior a la recepción se bloquea con su texto',async()=>{
 const v=await vista(),antes=await snapshot();
 const rec=(await owner.query('SELECT (h.received_at AT TIME ZONE $3)::date::text AS d FROM orders o JOIN order_header_versions h ON(h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision) WHERE o.laboratory_id=$1 AND o.id=$2',[config.labId,orderId,config.laboratoryTimezone])).rows[0].d;
 const ayer=(await owner.query('SELECT ($1::date-1)::text AS d',[v.laboratory_today])).rows[0].d;
 const r=await post('administracion',await cuerpo({committed_due_date:ayer,reason_code:'peticion_clinica',reason:'x'}));
 assert.equal(r.status,422,JSON.stringify(r.body));
 if(rec&&ayer<rec){assert.equal(r.body.code,'COMPROMISO_ANTES_DE_RECEPCION');assert.equal(r.body.message,`La fecha compromiso (${fechaDiaTexto(ayer)}) es anterior a la recepción (${fechaDiaTexto(rec)}). Revisa las dos fechas.`);}
 else{assert.equal(r.body.code,'FECHA_COMPROMISO_PASADA');assert.equal(r.body.message,`La fecha compromiso no puede ser anterior a hoy (${fechaDiaTexto(v.laboratory_today)}).`);}
 if(rec){const antesRec=(await owner.query('SELECT ($1::date-1)::text AS d',[rec])).rows[0].d;
  const r2=await post('administracion',await cuerpo({committed_due_date:antesRec,reason_code:'peticion_clinica',reason:'x'}));
  assert.equal(r2.status,422,JSON.stringify(r2.body));assert.equal(r2.body.code,'COMPROMISO_ANTES_DE_RECEPCION');
  assert.equal(r2.body.message,`La fecha compromiso (${fechaDiaTexto(antesRec)}) es anterior a la recepción (${fechaDiaTexto(rec)}). Revisa las dos fechas.`);}
 assert.deepEqual(await snapshot(),antes);
});
test('CA-127: cambio con motivo de la lista y texto opcional guarda anterior, nueva, propuesta y autor',async()=>{
 const antes=await snapshot(),body=await cuerpo({reason_code:'peticion_clinica',reason:'Petición SINTÉTICA'}),r=await post('administracion',body);
 assert.equal(r.status,200,JSON.stringify(r.body));
 const ev=(await owner.query('SELECT previous_date::text,new_date::text,reason_code,reason_label,reason,actor_id FROM work_commitment_changes WHERE laboratory_id=$1 AND order_id=$2 AND work_id=$3 ORDER BY at DESC LIMIT 1',[config.labId,orderId,workId])).rows[0];
 assert.equal(ev.previous_date,antes.w.committed_due_date);assert.equal(ev.new_date,body.committed_due_date);assert.equal(ev.reason_code,'peticion_clinica');assert.equal(ev.reason,'Petición SINTÉTICA');assert.equal(ev.actor_id,USERS.admin);assert.ok(ev.reason_label);
});
test('CA-123 V-062: corregir la recepción después de aceptar exige motivo, deja historia y no mueve el compromiso',async()=>{
 const v=await vista(),antes=await snapshot(),recibida=new Date().toISOString();
 const sin=await post('administracion',{kind:'fechas',expected_revision:v.revision,expected_admin_revision:v.admin_revision,received_at:recibida});
 assert.equal(sin.status,422,JSON.stringify(sin.body));assert.equal(sin.body.code,'MOTIVO_REQUERIDO');
 assert.equal(sin.body.message,'Escribe el motivo del cambio de la fecha de recepción. La fecha compromiso no cambia sola: revísala.');
 assert.deepEqual(await snapshot(),antes);
 const eventos=async()=>Number((await owner.query("SELECT count(*)::int n FROM order_events WHERE laboratory_id=$1 AND order_id=$2 AND type='cabecera_actualizada'",[config.labId,orderId])).rows[0].n);
 const nEventos=await eventos(),ok=await post('administracion',{kind:'fechas',expected_revision:v.revision,expected_admin_revision:v.admin_revision,received_at:recibida,reason:'Corrección SINTÉTICA de recepción'});
 assert.equal(ok.status,200,JSON.stringify(ok.body));
 const despues=await snapshot();
 assert.equal(BigInt(despues.o.header_revision),BigInt(antes.o.header_revision)+1n);
 assert.equal(despues.w.committed_due_date,antes.w.committed_due_date);assert.equal(despues.a.committed_due_date,antes.a.committed_due_date);
 assert.equal(await eventos(),nEventos+1);
});
