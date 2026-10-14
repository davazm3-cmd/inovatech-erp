import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner,config,USERS,nuevaApp,cliente,sesion} from './helpers.js';
import {prepararContextoSondas,conceptoSonda,definicionSonda,lineaSonda,trabajoSonda,cuerpoSonda} from './captura-paridad-clinica-builder.mjs';
import {confirmarArchivosCaptura} from '../src/dominio/captura-archivos-confirmacion.js';

let app,http,admin,env,item,proofCode,elementCode;
before(async()=>{
 app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');env=await prepararContextoSondas(http,admin);
 const revision=(await owner.query("SELECT (coalesce(max(revision),0)+1)::text AS revision FROM settings_versions WHERE laboratory_id=$1 AND scope='ordenes.duplicados'",[config.labId])).rows[0].revision;
 const operation=randomUUID();
 await owner.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash,status,http_status,result)VALUES($1,$2,$3,'guardarConfiguracion','CA161-SINTETICO','confirmed',200,'{}')",[config.labId,USERS.admin,operation]);
 await owner.query("INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason)VALUES($1,'ordenes.duplicados',$2,$3,$4,$5,'Ventana CA161 SINTÉTICA')",[config.labId,revision,{valor:72,unidad:'horas'},USERS.admin,operation]);
 await owner.query("INSERT INTO settings_current(laboratory_id,scope,revision)VALUES($1,'ordenes.duplicados',$2)ON CONFLICT(laboratory_id,scope)DO UPDATE SET revision=excluded.revision",[config.labId,revision]);
 item=await conceptoSonda(env,definicionSonda({display_name:'Dos trabajos atómicos SINTÉTICOS'}));
 proofCode='atomic-'+randomUUID().slice(0,8);elementCode='atomic-'+randomUUID().slice(0,8);
 await owner.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes)VALUES($1,$2,'pruebas',$3,'Prueba atómica SINTÉTICA',$4),($1,$5,'elementos_enviados',$6,'Elemento atómico SINTÉTICO',$7)",
  [config.labId,randomUUID(),proofCode,JSON.stringify({tipos_trabajo:['fija']}),randomUUID(),elementCode,JSON.stringify({tipos_trabajo:['fija'],avisar_si_falta_en:[]})]);
});
after(async()=>{await app?.close();await owner.end();});

const body=()=>{
 const works=[11,12].map(tooth=>trabajoSonda(item,lineaSonda(item,{arch:'superior',teeth:[{tooth,role:'unidad'}]})));
 works[0].planned_proofs=[{kind:'catalogo',proof_code:proofCode}];
 works[1].planned_proofs=[{kind:'catalogo',proof_code:'inexistente-'+randomUUID().slice(0,8)}];
 const b=cuerpoSonda(env,works,{items:[{kind:'catalogo',item_code:elementCode}]});
 b.header.patient_reference='CA161 SINTÉTICO '+randomUUID();return b;
};
const counts=async()=>{
 const tables=['orders','order_header_versions','works','work_versions','work_lines','work_line_teeth','order_sent_items','order_proofs','order_tooth_states'];
 return Object.fromEntries(await Promise.all(tables.map(async table=>[table,(await owner.query(`SELECT count(*)::int AS n FROM ${table} WHERE laboratory_id=$1`,[config.labId])).rows[0].n])));
};

test('CA161: fallo en el segundo plan revierte cabecera, dos trabajos, líneas, elemento y primer plan',async()=>{
 const b=body(),beforeCounts=await counts();
 const rejected=await env.post('/api/v1/captura/ordenes',b);
 assert.equal(rejected.status,422,JSON.stringify(rejected.body));assert.equal(rejected.body.code,'PRUEBA_NO_VALIDA');
 assert.deepEqual(await counts(),beforeCounts);
 assert.equal((await owner.query('SELECT count(*)::int AS n FROM order_header_versions WHERE laboratory_id=$1 AND patient_reference=$2',[config.labId,b.header.patient_reference])).rows[0].n,0);

 b.works[1].planned_proofs=[{kind:'catalogo',proof_code:proofCode}];
 const saved=await env.post('/api/v1/captura/ordenes',b);assert.equal(saved.status,201,JSON.stringify(saved.body));
 assert.equal(saved.body.works.length,2);assert.equal(saved.body.folio,null);
 const dto=await env.dto(saved.body.order_id);
 assert.equal(dto.header.patient_reference,b.header.patient_reference);
 assert.equal(dto.works.length,2);assert.deepEqual(dto.works.map(w=>w.lines[0].teeth[0].tooth),[11,12]);
 assert.equal(dto.works.every(w=>w.planned_proofs.length===1),true);
 assert.equal(dto.sent_items.length,1);assert.equal(dto.sent_items[0].item_code,elementCode);
});

test('CA161: el envío exige exactamente los adjuntos y enlaces vigentes; el rechazo conserva el borrador',async()=>{
 const b=body();b.works[1].planned_proofs=[{kind:'catalogo',proof_code:proofCode}];
 const saved=await env.post('/api/v1/captura/ordenes',b);assert.equal(saved.status,201,JSON.stringify(saved.body));
 const id=saved.body.order_id,path=`/api/v1/captura/ordenes/${id}`;
 const uploaded=await http.raw(admin,{method:'POST',url:`/api/v1/archivos?${new URLSearchParams({entidad:'orden',id,nombre:'Confirmación CA161 SINTÉTICA.pdf',visibilidad:'interna'})}`,payload:Buffer.from('%PDF-1.4\nCA161 SINTÉTICO\n%%EOF'),headers:{'content-type':'application/octet-stream','idempotency-key':randomUUID(),'x-order-context':env.context}});
 assert.equal(uploaded.status,201,JSON.stringify(uploaded.body));
 const attachment=uploaded.body.attachment_id;
 const linked=await env.post(`${path}/escaneos`,{context_id:env.context,url:'https://example.org/ca161/sintetico',additional:false,replaces_link_id:null});
 assert.equal(linked.status,201,JSON.stringify(linked.body));const link=linked.body.link_id;
 // El adjunto interno permanece vinculado, pero un actor de clínica sólo confirma los IDs que puede listar.
 await confirmarArchivosCaptura(owner,config,{orderId:id,auth:null,context:{kind:'clinic_dentist',permissions:['orders.create']},attachment_ids:[],scan_link_ids:[link]});
 const before=(await owner.query('SELECT o.revision::text,a.review_status,o.submitted_at,a.published_at FROM orders o JOIN order_admin a ON(a.laboratory_id,a.order_id)=(o.laboratory_id,o.id) WHERE o.laboratory_id=$1 AND o.id=$2',[config.labId,id])).rows[0];
 const changes=async()=>(await owner.query('SELECT count(*)::int n FROM order_state_changes WHERE laboratory_id=$1 AND order_id=$2',[config.labId,id])).rows[0].n;
 const beforeChanges=await changes(),send={context_id:env.context,expected_revision:before.revision};
 for(const patch of [{attachment_ids:[],scan_link_ids:[]},{attachment_ids:[attachment],scan_link_ids:[randomUUID()]},{attachment_ids:[attachment,attachment],scan_link_ids:[link]}]){
  const rejected=await env.post(`${path}/enviar`,{...send,...patch});
  assert.equal(rejected.status,422,JSON.stringify(rejected.body));assert.equal(rejected.body.code,'ARCHIVOS_DESACTUALIZADOS');
  assert.ok(rejected.body.field_errors?.length);assert.deepEqual((await owner.query('SELECT o.revision::text,a.review_status,o.submitted_at,a.published_at FROM orders o JOIN order_admin a ON(a.laboratory_id,a.order_id)=(o.laboratory_id,o.id) WHERE o.laboratory_id=$1 AND o.id=$2',[config.labId,id])).rows[0],before);
  assert.equal(await changes(),beforeChanges);
 }
 // El máximo de adjuntos es configurable; GET debe entregar el conjunto íntegro aun si supera 200.
 const extra=Array.from({length:201},()=>randomUUID());
 const uploadIdentity=(await owner.query('SELECT uploaded_by,operation_id FROM attachments WHERE laboratory_id=$1 AND id=$2',[config.labId,attachment])).rows[0];
 await owner.query(`INSERT INTO attachments(laboratory_id,id,entity,entity_id,file_name,media_type,byte_size,sha256,visibility,uploaded_by,operation_id)
  SELECT $1,x.id,'orden',$2,'CA161 lote SINTÉTICO.pdf','application/pdf',1,repeat('a',64),'interna',$4,$5 FROM unnest($3::uuid[]) AS x(id)`,[config.labId,id,extra,uploadIdentity.uploaded_by,uploadIdentity.operation_id]);
 const listed=await http.raw(admin,{url:`/api/v1/archivos?entidad=orden&id=${id}`,headers:{'x-order-context':env.context}});
 assert.equal(listed.status,200,JSON.stringify(listed.body));assert.equal(listed.body.items.length,202);
 const sent=await env.post(`${path}/enviar`,{...send,attachment_ids:listed.body.items.map(item=>item.id),scan_link_ids:[link]});
 assert.equal(sent.status,200,JSON.stringify(sent.body));assert.equal(sent.body.review_status,'en_revision');
});
