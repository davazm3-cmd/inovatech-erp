// S42-T4 (CA-132, CA-144), SINTÉTICO: el alta rechaza «Otro» vacío con V-202 (422, no 400) y V-203 sale con la versión [L] o [C] según
// quien captura; el alta directa da los textos de V-208 y V-210. La prueba de V-203 desactiva y restaura filas del catálogo global
// elementos_enviados: va en grupo aislado.
import {capturarConfiguracion,restaurarConfiguracion} from './captura-configuracion-fixture.js';
import {before,after,test} from 'node:test';import assert from 'node:assert/strict';import {randomUUID} from 'node:crypto';
import {config,owner,USERS,nuevaApp,cliente,sesion} from './helpers.js';
import {prepararContextoSondas,conceptoSonda,definicionSonda,lineaSonda,trabajoSonda,cuerpoSonda,crearSonda} from './captura-paridad-clinica-builder.mjs';
import {TEXTO_OTRO_VACIO,textoListaElementosPendiente,textoLimiteOtro} from '../../../shared/captura-textos-elementos.mjs';
import {textoContenidoNoCoincide,textoLimiteArchivos} from '../../../shared/captura-textos-archivos.mjs';
let app,http,admin,portal,env,item,customer,staffContext,dentistaClinica,previa,tipoFija;
const trabajos=()=>[trabajoSonda(item,lineaSonda(item,{arch:'superior',teeth:[{tooth:11,role:'unidad'}]}))];
before(async()=>{
 previa=await capturarConfiguracion(owner,config.labId,['comercial.precios','comercial.descuento_dentista','clientes.estados','finanzas.credito','ordenes.duplicados']);
 app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');portal=await sesion('logistica');env=await prepararContextoSondas(http,admin);
 const rev=(await owner.query("SELECT (coalesce(max(revision),0)+1)::text AS revision FROM settings_versions WHERE laboratory_id=$1 AND scope='ordenes.duplicados'",[config.labId])).rows[0].revision,op=randomUUID();
 await owner.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash,status,http_status,result)VALUES($1,$2,$3,'guardarConfiguracion','S42T4-SINTETICO','confirmed',200,'{}')",[config.labId,USERS.admin,op]);
 await owner.query("INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason)VALUES($1,'ordenes.duplicados',$2,$3,$4,$5,'Ventana S42 SINTÉTICA')",[config.labId,rev,{valor:72,unidad:'horas'},USERS.admin,op]);
 await owner.query("INSERT INTO settings_current(laboratory_id,scope,revision)VALUES($1,'ordenes.duplicados',$2)ON CONFLICT(laboratory_id,scope)DO UPDATE SET revision=excluded.revision",[config.labId,rev]);
 item=await conceptoSonda(env,definicionSonda({display_name:'Elementos S42 SINTÉTICO'}));
 // Lista de elementos enviados SINTÉTICA para el tipo del concepto (sin depender de otras pruebas); la prueba de V-203 la desactiva con las demás.
 const tipo=(await owner.query('SELECT category FROM catalog_items WHERE laboratory_id=$1 AND id=$2',[config.labId,item.id])).rows[0]?.category??'fija';
 await owner.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes)VALUES($1,$2,'elementos_enviados',$3,'Elemento S42 SINTÉTICO',$4)",
  [config.labId,randomUUID(),`s42e-${randomUUID().slice(0,8)}`,JSON.stringify({tipos_trabajo:[tipo],avisar_si_falta_en:[]})]);
 tipoFija=(await owner.query("SELECT label FROM tech_catalog_items WHERE laboratory_id=$1 AND catalog_key='tipos_trabajo' AND code='fija'",[config.labId])).rows[0]?.label??'fija';
 customer=(await owner.query("SELECT customer_id FROM customer_profiles WHERE laboratory_id=$1 AND code='CLN-001'",[config.labId])).rows[0].customer_id;
 dentistaClinica=(await owner.query('SELECT dentist_id FROM customer_dentists WHERE laboratory_id=$1 AND customer_id=$2 AND active ORDER BY dentist_id LIMIT 1',[config.labId,customer])).rows[0].dentist_id;
 staffContext=randomUUID();
 await owner.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id)VALUES($1,$2,$3,'clinic_staff',$4)",[config.labId,staffContext,USERS.logistica,customer]);
 for(const p of['orders.read','orders.create'])await owner.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[config.labId,staffContext,p]);
 const revision=(await owner.query('SELECT revision::text FROM customer_portal_settings WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,customer])).rows[0]?.revision??'0';
 const policy=await http.post(admin,`/api/v1/captura/clientes/${customer}/politicas`,{who_creates_orders:'ambos',clinic_approves_orders:false,visibility:['ordenes'],budget_visibility:'todos',budget_user_id:null,branch_required:false,expected_revision:revision,reason:'Política SINTÉTICA S42'});assert.equal(policy.status,200,JSON.stringify(policy.body));
});
after(async()=>{await restaurarConfiguracion(owner,config.labId,USERS.admin,previa??[]);await app?.close();await owner.end();});

test('CA-132: el alta rechaza «Otro» vacío con V-202 (422 CAMPO_OBLIGATORIO) y el de 101 caracteres con V-037',async()=>{
 for(const other_text of['','   ']){
  const r=await env.post('/api/v1/captura/ordenes',cuerpoSonda(env,trabajos(),{items:[{kind:'otro',other_text}]}));
  assert.equal(r.status,422,JSON.stringify(r.body));assert.equal(r.body.code,'CAMPO_OBLIGATORIO');assert.equal(r.body.message,TEXTO_OTRO_VACIO);
 }
 const largo=await env.post('/api/v1/captura/ordenes',cuerpoSonda(env,trabajos(),{items:[{kind:'otro',other_text:'x'.repeat(101)}]}));
 assert.equal(largo.status,400,JSON.stringify(largo.body));assert.ok(JSON.stringify(largo.body).includes(textoLimiteOtro(101)),JSON.stringify(largo.body));
 const ok=await env.post('/api/v1/captura/ordenes',cuerpoSonda(env,trabajos(),{items:[{kind:'otro',other_text:'Registro SINTÉTICO'}]}));assert.equal(ok.status,201,JSON.stringify(ok.body));
});
test('CA-132: V-203 en el alta sale [L] si captura el laboratorio y [C] si captura la clínica',async()=>{
 const filas=(await owner.query("SELECT id FROM tech_catalog_items WHERE laboratory_id=$1 AND catalog_key='elementos_enviados' AND active AND attributes->'tipos_trabajo' ? 'fija'",[config.labId])).rows.map(x=>x.id);
 try{
  await owner.query('UPDATE tech_catalog_items SET active=false,revision=revision+1 WHERE laboratory_id=$1 AND id=ANY($2::uuid[])',[config.labId,filas]);
  const items=[{kind:'otro',other_text:'Registro SINTÉTICO'}];
  const l=await env.post('/api/v1/captura/ordenes',cuerpoSonda(env,trabajos(),{items}));
  assert.equal(l.status,409,JSON.stringify(l.body));assert.equal(l.body.code,'CONFIGURACION_PENDIENTE');assert.equal(l.body.message,textoListaElementosPendiente({tipo:tipoFija,laboratorio:true}));
  const e={...env,context:staffContext,customer_id:customer,dentist_id:dentistaClinica};
  const c=await http.post(portal,'/api/v1/captura/ordenes',cuerpoSonda(e,trabajos(),{items}),{extraHeaders:{'x-order-context':staffContext}});
  assert.equal(c.status,409,JSON.stringify(c.body));assert.equal(c.body.code,'CONFIGURACION_PENDIENTE');assert.equal(c.body.message,textoListaElementosPendiente({tipo:tipoFija,laboratorio:false}));
 }finally{await owner.query('UPDATE tech_catalog_items SET active=true,revision=revision+1 WHERE laboratory_id=$1 AND id=ANY($2::uuid[])',[config.labId,filas]);}
});

const prepararLote=async()=>{const r=await env.post('/api/v1/captura/preparaciones',{context_id:env.context,customer_id:env.customer_id,requesting_dentist_id:env.dentist_id});assert.equal(r.status,201,JSON.stringify(r.body));return r.body.preparation_id;};
const subir=(preparationId,nombre,contenido)=>http.raw(admin,{method:'POST',url:`/api/v1/captura/preparaciones/${preparationId}/archivos?${new URLSearchParams({nombre,visibilidad:'interna'})}`,payload:contenido,headers:{'content-type':'application/octet-stream','idempotency-key':randomUUID(),'x-order-context':env.context}});
const pdf=n=>Buffer.from(`%PDF-1.4\nS42 ${n}\n%%EOF`);
test('CA-144: la subida del alta directa da V-208 y V-210 con su texto literal',async()=>{
 const id=await prepararLote();
 const falso=await subir(id,'Falso.jpg',Buffer.from('solid STL no es JPG'));
 assert.equal(falso.status,422,JSON.stringify(falso.body));assert.equal(falso.body.code,'CONTENIDO_NO_COINCIDE');assert.equal(falso.body.message,textoContenidoNoCoincide({archivo:'Falso.jpg',tipo:'jpg'}));
 assert.equal(falso.body.message,'El contenido de Falso.jpg no corresponde a un archivo JPG. Revise que sea el archivo correcto.');
 const max=(await owner.query("SELECT v.payload FROM settings_current s JOIN settings_versions v ON(v.laboratory_id,v.scope,v.revision)=(s.laboratory_id,s.scope,s.revision) WHERE s.laboratory_id=$1 AND s.scope='archivos.politica'",[config.labId])).rows[0].payload.maximo_por_entidad;
 const primero=await subir(id,'Base.pdf',pdf(0));assert.equal(primero.status,201,JSON.stringify(primero.body));
 // Se llena el lote por SQL (sin cientos de subidas HTTP) hasta el tope exacto.
 const extra=Array.from({length:max-1},()=>randomUUID());
 await owner.query(`INSERT INTO capture_prepared_files(laboratory_id,preparation_id,id,file_name,media_type,byte_size,sha256,visibility,category,upload_operation_id)
  SELECT f.laboratory_id,f.preparation_id,x.id,f.file_name,f.media_type,f.byte_size,f.sha256,f.visibility,f.category,f.upload_operation_id FROM capture_prepared_files f CROSS JOIN unnest($3::uuid[]) AS x(id) WHERE f.laboratory_id=$1 AND f.preparation_id=$2 AND f.id=$4`,[config.labId,id,extra,primero.body.attachment_id]);
 await owner.query(`INSERT INTO capture_prepared_file_contents(laboratory_id,preparation_id,attachment_id,content)
  SELECT c.laboratory_id,c.preparation_id,x.id,c.content FROM capture_prepared_file_contents c CROSS JOIN unnest($3::uuid[]) AS x(id) WHERE c.laboratory_id=$1 AND c.preparation_id=$2 AND c.attachment_id=$4`,[config.labId,id,extra,primero.body.attachment_id]);
 const lleno=await subir(id,'Sobra.pdf',pdf(1));
 assert.equal(lleno.status,409,JSON.stringify(lleno.body));assert.equal(lleno.body.code,'LIMITE_ARCHIVOS');assert.equal(lleno.body.message,textoLimiteArchivos({maximo:max}));
 assert.equal(lleno.body.message,`La orden ya tiene ${max} archivos. Retire uno para subir otro.`);
 // Un archivo más por SQL: el envío del alta directa con max+1 archivos también da V-210.
 const uno=randomUUID();
 await owner.query(`INSERT INTO capture_prepared_files(laboratory_id,preparation_id,id,file_name,media_type,byte_size,sha256,visibility,category,upload_operation_id)
  SELECT laboratory_id,preparation_id,$3,file_name,media_type,byte_size,sha256,visibility,category,upload_operation_id FROM capture_prepared_files WHERE laboratory_id=$1 AND preparation_id=$2 AND id=$4`,[config.labId,id,uno,primero.body.attachment_id]);
 await owner.query(`INSERT INTO capture_prepared_file_contents(laboratory_id,preparation_id,attachment_id,content)
  SELECT laboratory_id,preparation_id,$3,content FROM capture_prepared_file_contents WHERE laboratory_id=$1 AND preparation_id=$2 AND attachment_id=$4`,[config.labId,id,uno,primero.body.attachment_id]);
 const lista=await http.raw(admin,{url:`/api/v1/captura/preparaciones/${id}`,headers:{'x-order-context':env.context}});assert.equal(lista.status,200,JSON.stringify(lista.body));
 const ids=lista.body.files.map(f=>f.id);assert.equal(ids.length,max+1);
 const b=cuerpoSonda(env,trabajos(),{items:[{kind:'otro',other_text:'Registro SINTÉTICO'}]});b.header.patient_reference=`S42 alta directa SINTÉTICA ${randomUUID()}`;
 const r=await env.post('/api/v1/captura/ordenes/alta-directa',{...b,preparation_id:id,attachment_ids:ids,scan_link_ids:[],action:'registrar'});
 assert.equal(r.status,409,JSON.stringify(r.body));assert.equal(r.body.code,'LIMITE_ARCHIVOS');assert.equal(r.body.message,textoLimiteArchivos({maximo:max}));
});
