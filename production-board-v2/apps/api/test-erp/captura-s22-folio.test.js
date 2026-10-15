import {before,after,test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {config,owner,USERS,nuevaApp,cliente,sesion} from './helpers.js';
// CA-035 (SPEC §11.2, R-35, DEC-CAP-79 y DEC-CAP-81). Todos los datos son SINTÉTICOS.
let app,http,session,ctx,dentist,item;
const path='/api/v1/captura/ordenes';
const send=(url,body,key=randomUUID())=>http.post(session,url,body,{key,extraHeaders:{'x-order-context':ctx.id}});
const get=url=>http.raw(session,{url,headers:{'x-order-context':ctx.id}});
function body(patient){return {contract_version:'2',context_id:ctx.id,customer_id:ctx.customer_id,header:{patient_reference:patient,requesting_dentist_id:dentist,dentition:'adulta',received_at:null,requested_due_date:null,instructions:''},tooth_states:[],works:[{client_work_key:randomUUID(),catalog_item_id:item.item_id,catalog_item_version:item.revision,quantity:'1',description:'Descripción SINTÉTICA',instructions:'',urgent:false,requested_due_date:null,lines:[{line_no:1,line_key:randomUUID(),catalog_item_id:item.item_id,catalog_item_version:item.revision,restoration_kind:'definitiva',clinical_data:{},teeth:[{tooth:11,role:'unidad',mouth_order:null}],connectors:[]}]}]};}
const lastFolio=async()=>BigInt((await owner.query('SELECT coalesce(max(folio_number),0)::text AS n FROM order_admin WHERE laboratory_id=$1',[config.labId])).rows[0].n);
const admin=async id=>(await owner.query('SELECT review_status,folio,folio_number::text AS folio_number FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[config.labId,id])).rows[0];
const total=async()=>(await owner.query('SELECT (SELECT count(*) FROM orders WHERE laboratory_id=$1)::int AS orders,(SELECT count(*) FROM order_header_versions WHERE laboratory_id=$1)::int AS headers',[config.labId])).rows[0];
async function enviar(patient){
 const a=await send(path,body(patient));assert.equal(a.status,201,JSON.stringify(a.body));
 const scan=await send(`${path}/${a.body.order_id}/escaneos`,{context_id:ctx.id,url:`https://example.com/s22/${randomUUID()}`,replaces_link_id:null});assert.equal(scan.status,201,JSON.stringify(scan.body));
 const sent=await send(`${path}/${a.body.order_id}/enviar`,{context_id:ctx.id,expected_revision:a.body.revision,attachment_ids:[],scan_link_ids:[scan.body.link_id]});
 assert.equal(sent.status,200,JSON.stringify(sent.body));return {id:a.body.order_id,sent:sent.body};
}
// Claves de un objeto, a cualquier profundidad.
const claves=(v,out=new Set())=>{if(Array.isArray(v))v.forEach(x=>claves(x,out));else if(v&&typeof v==='object')for(const [k,x] of Object.entries(v)){out.add(k);claves(x,out);}return out;};
before(async()=>{
 await owner.query("INSERT INTO user_grants(id,laboratory_id,user_id,permission,scope)VALUES($1,$2,$3,'catalogo.gestionar','laboratorio')",[randomUUID(),config.labId,USERS.admin]);
 ctx=(await owner.query("SELECT oc.id,cp.customer_id FROM order_contexts oc JOIN customer_profiles cp ON cp.laboratory_id=oc.laboratory_id WHERE oc.laboratory_id=$1 AND oc.user_id=$2 AND oc.kind='lab_staff' AND oc.capture_duty='reception' AND oc.customer_id IS NULL AND cp.code='CLN-001'",[config.labId,USERS.recepcion])).rows[0];assert.ok(ctx);
 dentist=(await owner.query('SELECT dentist_id FROM customer_dentists WHERE laboratory_id=$1 AND customer_id=$2 AND active ORDER BY dentist_id LIMIT 1',[config.labId,ctx.customer_id])).rows[0].dentist_id;
 app=await nuevaApp({dispatcher:false});http=cliente(app);session=await sesion('recepcion');
 const r=await http.post(await sesion('admin'),'/api/v1/captura/catalogo',{item_id:null,expected_revision:null,reason:'Prueba S22 SINTÉTICA',concept:{category:'fija',display_name:'Corona S22 SINTÉTICA',unit:'conjunto',details_schema_version:'sin-detalles-v1',synthetic:true,enabled:true,concept_class:'principal',charge_unit:'pieza',material_mode:'incluye_material',restoration_kind:'definitiva',business_days:1,implant_data_policy:null,retention:null,odontogram_symbol:null,odontogram_color:null,allowed_arches:[],double_arch:null,coverages:[],clinical_fields:[],size_axis:null,cut_points:[],separates_extension:null,clasp_includable:null,suggested_proof_codes:[],roles:[{role:'unidad',admits_normal:true,admits_ausente:false,admits_implante:false}],cells:[]}});assert.equal(r.status,201,JSON.stringify(r.body));item=r.body;
 const c=await owner.connect();try{await c.query('BEGIN');const operation=randomUUID();await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash)VALUES($1,$2,$3,'guardarConfiguracion','S22-SINTETICO')",[config.labId,USERS.admin,operation]);const rev=(await c.query("SELECT(coalesce(max(revision),0)+1)::text rev FROM settings_versions WHERE laboratory_id=$1 AND scope='ordenes.duplicados'",[config.labId])).rows[0].rev;await c.query("INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason)VALUES($1,'ordenes.duplicados',$2,'{\"valor\":24,\"unidad\":\"horas\"}',$3,$4,'Ventana S22 SINTÉTICA')",[config.labId,rev,USERS.admin,operation]);await c.query("INSERT INTO settings_current VALUES($1,'ordenes.duplicados',$2)ON CONFLICT(laboratory_id,scope)DO UPDATE SET revision=excluded.revision",[config.labId,rev]);await c.query("UPDATE operations SET status='confirmed',http_status=200,result='{}'WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3",[config.labId,USERS.admin,operation]);await c.query('COMMIT');}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
});
after(async()=>{if(app)await app.close();await owner.end();});
test('CA-035 S22',async t=>{
 const tag=randomUUID();
 await t.test('el borrador no tiene folio y descartarlo no consume folio: el siguiente registro recibe el inmediato siguiente al último emitido',async()=>{
  const ultimo=await lastFolio();
  const a=await send(path,body(`S22 borrador A SINTÉTICO ${tag}`)),b=await send(path,body(`S22 borrador B SINTÉTICO ${tag}`));
  assert.equal(a.status,201,JSON.stringify(a.body));assert.equal(b.status,201,JSON.stringify(b.body));
  for(const x of [a,b])assert.deepEqual(await admin(x.body.order_id),{review_status:'borrador',folio:null,folio_number:null});
  assert.equal((await get(`${path}/${a.body.order_id}`)).body.cycle.folio??null,null);
  const gone=await send(`${path}/${a.body.order_id}/descartar`,{context_id:ctx.id,expected_revision:a.body.revision});assert.equal(gone.status,200,JSON.stringify(gone.body));
  assert.deepEqual(await admin(a.body.order_id),{review_status:'borrador',folio:null,folio_number:null});
  assert.equal(await lastFolio(),ultimo,'descartar un borrador no debe emitir folio');
  const scan=await send(`${path}/${b.body.order_id}/escaneos`,{context_id:ctx.id,url:`https://example.com/s22/${randomUUID()}`,replaces_link_id:null});assert.equal(scan.status,201,JSON.stringify(scan.body));
  const sent=await send(`${path}/${b.body.order_id}/enviar`,{context_id:ctx.id,expected_revision:b.body.revision,attachment_ids:[],scan_link_ids:[scan.body.link_id]});assert.equal(sent.status,200,JSON.stringify(sent.body));
  const fila=await admin(b.body.order_id);assert.ok(fila.folio);assert.equal(fila.folio,sent.body.folio);
  assert.equal(BigInt(fila.folio_number),ultimo+1n,`el folio debe ser el siguiente al último emitido (${ultimo}); respuesta: ${JSON.stringify(sent.body)}`);
  const otra=await enviar(`S22 siguiente SINTÉTICO ${tag}`);assert.equal(BigInt((await admin(otra.id)).folio_number),ultimo+2n,'sin hueco entre folios consecutivos');
 });
 await t.test('folio externo (origin_reference, origin_channel) se rechaza con 400 DATOS_INVALIDOS y CAMPO_NO_PERMITIDO, sin escritura',async()=>{
  const antes=await total(),ultimo=await lastFolio();
  for(const campo of ['origin_reference','origin_channel']){
   for(const lugar of ['header','raiz']){
    const b=body(`S22 externo SINTÉTICO ${tag}`);if(lugar==='header')b.header[campo]='Folio de papel 123';else b[campo]='Folio de papel 123';
    const r=await send(path,b);
    assert.equal(r.status,400,`${lugar}.${campo}: ${JSON.stringify(r.body)}`);assert.equal(r.body.code,'DATOS_INVALIDOS',JSON.stringify(r.body));
    const e=(r.body.field_errors??[]).find(x=>x.codigo==='CAMPO_NO_PERMITIDO'&&new RegExp(`(^|\\.)${campo}$`).test(x.campo));
    assert.ok(e,`${lugar}.${campo}: falta CAMPO_NO_PERMITIDO con el nombre del campo: ${JSON.stringify(r.body)}`);
   }
  }
  assert.deepEqual(await total(),antes,'el rechazo no debe escribir');assert.equal(await lastFolio(),ultimo);
 });
 await t.test('la hoja de producción, el documento para la clínica y la orden no traen folio externo, solo el folio del laboratorio',async()=>{
  const o=await enviar(`S22 hoja SINTÉTICO ${tag}`);const fila=await admin(o.id);assert.ok(fila.folio);
  const h=(await owner.query('SELECT origin_reference,origin_channel FROM order_header_versions h JOIN orders o ON(o.laboratory_id,o.id,o.header_revision)=(h.laboratory_id,h.order_id,h.header_revision) WHERE o.laboratory_id=$1 AND o.id=$2',[config.labId,o.id])).rows[0];assert.equal(h.origin_reference??null,null);
  const dto=await get(`${path}/${o.id}`);assert.equal(dto.status,200,JSON.stringify(dto.body));
  for(const [nombre,r] of [['orden',dto],['hoja-produccion',await get(`${path}/${o.id}/hoja-produccion`)],['documento-clinica',await get(`${path}/${o.id}/documento-clinica`)]]){
   assert.equal(r.status,200,`${nombre}: ${JSON.stringify(r.body)}`);
   const k=[...claves(r.body)];
   assert.deepEqual(k.filter(x=>/^origin_reference$|external|externo|paper|papel|referencia_origen/i.test(x)),[],`${nombre} trae campo de folio externo`);
   if(nombre!=='orden'){assert.equal(r.body.folio,fila.folio,`${nombre}: el único folio es el del laboratorio`);assert.deepEqual(k.filter(x=>/folio/i.test(x)),['folio'],`${nombre}: solo un campo de folio`);}
  }
 });
});
