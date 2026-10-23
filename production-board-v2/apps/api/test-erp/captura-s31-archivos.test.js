import test,{before,after} from 'node:test';import assert from 'node:assert/strict';import {randomUUID} from 'node:crypto';
import {owner,config,USERS,sesion,nuevaApp,cliente,capturarOrden} from './helpers.js';
// S31-T3 (CA-144, CA-147, CA-148): motivo obligatorio con 422, texto de V-315 y textos V-035, V-208 y V-210.
let app,http,admin,recepcion,orden,portal,context;
const lab=config.labId,pdf=Buffer.from('%PDF-1.4\nS31 SINTÉTICO\n%%EOF');
const url=(order,id,action)=>`/api/v1/captura/ordenes/${order}/archivos/${id}/${action}`;
const upload=(s,order,body,{name='S31 SINTÉTICO.pdf',visibility='interna'}={})=>http.raw(s,{method:'POST',url:`/api/v1/archivos?${new URLSearchParams({entidad:'orden',id:order,nombre:name,visibilidad:visibility})}`,payload:body,headers:{'content-type':'application/octet-stream','idempotency-key':randomUUID(),...(s===portal?{'x-order-context':context}:{})}});
const eventos=async id=>(await owner.query('SELECT count(*)::int n FROM attachment_withdrawals WHERE laboratory_id=$1 AND attachment_id=$2',[lab,id])).rows[0].n;
const clases=async id=>(await owner.query('SELECT count(*)::int n FROM attachment_visibility_changes WHERE laboratory_id=$1 AND attachment_id=$2',[lab,id])).rows[0].n;
before(async()=>{
 app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');recepcion=await sesion('recepcion');orden=await capturarOrden(http,recepcion,{patient:'S31 archivos SINTÉTICO'});
 const user=randomUUID();context=randomUUID();const dentist=(await owner.query('SELECT requesting_dentist_id FROM order_header_versions WHERE laboratory_id=$1 AND order_id=$2 AND header_revision=1',[lab,orden.orderId])).rows[0].requesting_dentist_id;
 await owner.query('INSERT INTO users(laboratory_id,id,display_name)VALUES($1,$2,$3)',[lab,user,'Adjuntos S31 SINTÉTICO']);
 await owner.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,dentist_id)VALUES($1,$2,$3,'clinic_dentist',$4,$5)",[lab,context,user,orden.customerId,dentist]);
 await owner.query("INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,'orders.read'),($1,$2,'orders.create')",[lab,context]);portal=await sesion(user);
 const rev=(await owner.query('SELECT revision::text revision FROM customer_portal_settings WHERE laboratory_id=$1 AND customer_id=$2',[lab,orden.customerId])).rows[0].revision;
 const saved=await http.post(admin,`/api/v1/captura/clientes/${orden.customerId}/politicas`,{who_creates_orders:'ambos',clinic_approves_orders:false,visibility:['ordenes'],budget_visibility:'todos',budget_user_id:null,branch_required:false,expected_revision:rev,reason:'Política S31 SINTÉTICA'});assert.equal(saved.status,200,JSON.stringify(saved.body));
});
after(async()=>{await app?.close();await owner.end();});
test('CA-147/148: reclasificar, retirar y restaurar sin motivo dan 422 MOTIVO_REQUERIDO y no escriben',async()=>{
 const up=await upload(admin,orden.orderId,pdf,{name:'Motivo S31 SINTÉTICO.pdf'});assert.equal(up.status,201,JSON.stringify(up.body));const id=up.body.attachment_id;
 for(const reason of ['','   ',undefined]){
  const body=reason===undefined?{visibility:'compartida'}:{visibility:'compartida',reason};
  const c=await http.post(admin,url(orden.orderId,id,'clase'),body);assert.equal(c.status,422,JSON.stringify(c.body));assert.equal(c.body.code,'MOTIVO_REQUERIDO');
  assert.equal(c.body.message,'Escriba el motivo para cambiar la visibilidad de Motivo S31 SINTÉTICO.pdf (hasta 500 caracteres).');
  const r=await http.post(admin,url(orden.orderId,id,'retiro'),reason===undefined?{}:{reason});assert.equal(r.status,422,JSON.stringify(r.body));assert.equal(r.body.code,'MOTIVO_REQUERIDO');assert.equal(r.body.message,'Escriba el motivo para retirar el archivo.');
 }
 assert.equal(await clases(id),0);assert.equal(await eventos(id),0);
 assert.equal((await http.post(admin,url(orden.orderId,id,'retiro'),{reason:'Retiro S31 SINTÉTICO'})).status,200);
 const rest=await http.post(admin,url(orden.orderId,id,'restauracion'),{reason:' '});assert.equal(rest.status,422,JSON.stringify(rest.body));assert.equal(rest.body.code,'MOTIVO_REQUERIDO');assert.equal(await eventos(id),1);
 const legacy=await http.post(admin,`/api/v1/archivos/${id}/restauracion`,{reason:''});assert.ok([404,422].includes(legacy.status));
 const over=await http.post(admin,url(orden.orderId,id,'restauracion'),{reason:'X'.repeat(501)});assert.equal(over.status,400,JSON.stringify(over.body));assert.equal(over.body.subcode,'TEXTO_DEMASIADO_LARGO');
 const overClass=await http.post(admin,url(orden.orderId,id,'clase'),{visibility:'compartida',reason:'X'.repeat(501)});assert.equal(overClass.status,400);assert.equal(overClass.body.subcode,'TEXTO_DEMASIADO_LARGO');
 const legacyBlank=await http.post(admin,`/api/v1/archivos/${id}/retiro`,{reason:''});assert.equal(legacyBlank.status,422,JSON.stringify(legacyBlank.body));assert.equal(legacyBlank.body.code,'MOTIVO_REQUERIDO');
});
test('CA-148: orden aceptada, la clínica recibe V-315 y el laboratorio retira y restaura a su petición',async()=>{
 const own=await upload(portal,orden.orderId,pdf,{name:'Clínica S31 SINTÉTICO.pdf',visibility:'compartida'});assert.equal(own.status,201,JSON.stringify(own.body));const id=own.body.attachment_id;
 await owner.query("UPDATE order_admin SET review_status='revisada_conforme',approved_at=clock_timestamp(),approved_by=$3,revision=revision+1 WHERE laboratory_id=$1 AND order_id=$2",[lab,orden.orderId,USERS.admin]);
 const literal='El laboratorio ya aceptó este pedido: ya no puede retirar ni restaurar Clínica S31 SINTÉTICO.pdf. Pídalo al laboratorio.';
 for(const action of ['retiro','restauracion']){
  const r=await http.post(portal,url(orden.orderId,id,action),{context_id:context,reason:'Petición S31 SINTÉTICA'});assert.equal(r.status,409,JSON.stringify(r.body));assert.equal(r.body.code,'PEDIDO_ACEPTADO');assert.equal(r.body.message,literal);
 }
 assert.equal(await eventos(id),0);
 const out=await http.post(admin,url(orden.orderId,id,'retiro'),{reason:'A petición de la clínica S31'});assert.equal(out.status,200,JSON.stringify(out.body));
 const back=await http.post(admin,url(orden.orderId,id,'restauracion'),{reason:'A petición de la clínica S31 (restaurar)'});assert.equal(back.status,200,JSON.stringify(back.body));
 assert.equal(await eventos(id),2);
});
test('CA-148/147: orden entregada rechaza subir, retirar, restaurar y reclasificar con 409 ORDEN_CERRADA',async()=>{
 const o=await capturarOrden(http,recepcion,{patient:'S31 entregada SINTÉTICO'});
 const up=await upload(admin,o.orderId,pdf,{name:'Entrega S31 SINTÉTICO.pdf'});assert.equal(up.status,201,JSON.stringify(up.body));const id=up.body.attachment_id;
 await owner.query('UPDATE order_admin SET delivered_at=clock_timestamp(),revision=revision+1 WHERE laboratory_id=$1 AND order_id=$2',[lab,o.orderId]);
 const n=async()=>(await owner.query("SELECT count(*)::int n FROM attachments WHERE laboratory_id=$1 AND entity_id=$2",[lab,o.orderId])).rows[0].n;
 const before=await n(),sub=await upload(admin,o.orderId,pdf,{name:'Otro S31 SINTÉTICO.pdf'});assert.equal(sub.status,409,JSON.stringify(sub.body));assert.equal(sub.body.code,'ORDEN_CERRADA');assert.equal(await n(),before);
 for(const [action,extra] of [['retiro',{}],['restauracion',{}],['clase',{visibility:'compartida'}]]){
  const r=await http.post(admin,url(o.orderId,id,action),{reason:'Cerrada S31 SINTÉTICA',...extra});assert.equal(r.status,409,JSON.stringify(r.body));assert.equal(r.body.code,'ORDEN_CERRADA');
 }
 assert.equal(await eventos(id),0);assert.equal(await clases(id),0);
});
test('CA-144: nombre largo V-035, contenido que no coincide V-208 y tope V-210 por la subida normal',async()=>{
 const o=await capturarOrden(http,recepcion,{patient:'S31 subida SINTÉTICO'});
 const long='A'.repeat(197)+'.pdf';const l=await upload(admin,o.orderId,pdf,{name:long});assert.equal(l.status,400,JSON.stringify(l.body));assert.equal(l.body.subcode,'TEXTO_DEMASIADO_LARGO');assert.equal(l.body.message,'El nombre del archivo admite hasta 200 caracteres; lleva 201. Cámbielo antes de subirlo.');
 const fake=await upload(admin,o.orderId,Buffer.from('solid STL no es JPG'),{name:'Falso.jpg'});assert.equal(fake.status,422,JSON.stringify(fake.body));assert.equal(fake.body.code,'CONTENIDO_NO_COINCIDE');assert.equal(fake.body.message,'El contenido de Falso.jpg no corresponde a un archivo JPG. Revise que sea el archivo correcto.');
 const max=(await owner.query("SELECT v.payload FROM settings_current s JOIN settings_versions v ON(v.laboratory_id,v.scope,v.revision)=(s.laboratory_id,s.scope,s.revision) WHERE s.laboratory_id=$1 AND s.scope='archivos.politica'",[lab])).rows[0].payload.maximo_por_entidad;
 for(let i=0;i<max;i++){const r=await upload(admin,o.orderId,Buffer.from(`%PDF-1.4\nS31 ${i}\n%%EOF`),{name:`Tope ${i}.pdf`});assert.equal(r.status,201,`${i}: ${JSON.stringify(r.body)}`);}
 const count=async()=>(await owner.query("SELECT count(*)::int n FROM attachments WHERE laboratory_id=$1 AND entity_id=$2",[lab,o.orderId])).rows[0].n;
 const full=await upload(admin,o.orderId,Buffer.from('%PDF-1.4\nS31 tope\n%%EOF'),{name:'Sobra.pdf'});assert.equal(full.status,409,JSON.stringify(full.body));assert.equal(full.body.code,'LIMITE_ARCHIVOS');assert.equal(full.body.message,`La orden ya tiene ${max} archivos. Retire uno para subir otro.`);assert.equal(await count(),max);
});
