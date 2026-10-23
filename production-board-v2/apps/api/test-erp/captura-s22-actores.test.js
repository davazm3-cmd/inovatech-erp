import {before,after,test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {config,owner,USERS,nuevaApp,cliente,sesion} from './helpers.js';
import {capturarConfiguracion,restaurarConfiguracion} from './captura-configuracion-fixture.js';

// S22 · Actores de la orden: CA-030 (quién pidió y para quién), CA-031 (ninguna orden sin dentista),
// CA-032 (alta rápida de dentista) y CA-033/CA-030 (ninguna cédula). Datos sintéticos.
const lab=config.labId,create='/api/v1/captura/ordenes';
let previa,app,http,admin,rec,customer,dentist,labCtx,clinCtx,branchA,branchB,item;
const post=(s,ctx,url,b)=>http.post(s,url,b,{extraHeaders:{'x-order-context':ctx}});
const get=(s,url,ctx)=>http.raw(s,{url,headers:ctx?{'x-order-context':ctx}:{}});
const body=(ctx,den)=>({contract_version:'2',context_id:ctx,customer_id:customer,
 header:{patient_reference:'Paciente SINTÉTICO S22 '+randomUUID(),requesting_dentist_id:den,dentition:'adulta',received_at:null,requested_due_date:null,instructions:null},
 sent_items:[],tooth_states:[],works:[{client_work_key:randomUUID(),catalog_item_id:item,catalog_item_version:'1',quantity:'1',urgent:false,
  lines:[{line_no:1,line_key:randomUUID(),catalog_item_id:item,catalog_item_version:'1',arch:'superior',coverage:'completa',teeth:[],connectors:[]}]}]});
const counts=async()=>(await owner.query(`SELECT (SELECT count(*) FROM orders WHERE laboratory_id=$1)::int o,
 (SELECT count(*) FROM order_header_versions WHERE laboratory_id=$1)::int h,(SELECT count(*) FROM work_versions WHERE laboratory_id=$1)::int w`,[lab])).rows[0];
const dbNow=async()=>(await owner.query('SELECT clock_timestamp() AS t')).rows[0].t;
const branchRequest=async name=>{
 const r=await http.post(admin,`/api/v1/captura/clientes/${customer}/sucursales`,{name,address:null,phone:null,email:null,active:true,
  expected_revision:'0',reason:'Sucursal S22 SINTÉTICA'});
 assert.equal(r.status,200,JSON.stringify(r.body));return r.body.branch_id;
};
const fijarSucursal=async(branch_id)=>{
 const r=await http.post(admin,`/api/v1/captura/clientes/${customer}/dentistas/sucursal`,{dentist_id:dentist,branch_id,reason:'Vínculo S22 SINTÉTICO'});
 assert.equal(r.status,200,JSON.stringify(r.body));
};
// Crea el borrador del portal y lo envía (el servidor fija autoría, contexto, canal y hora).
const enviarPortal=async()=>{
 const made=await post(rec,clinCtx,create,body(clinCtx,dentist));assert.equal(made.status,201,JSON.stringify(made.body));
 const oid=made.body.order_id;
 const scan=await post(rec,clinCtx,`${create}/${oid}/escaneos`,{context_id:clinCtx,url:`https://example.org/s22/${randomUUID()}`,replaces_link_id:null});
 assert.equal(scan.status,201,JSON.stringify(scan.body));
 const d=(await get(rec,`${create}/${oid}`,clinCtx)).body;
 const sent=await post(rec,clinCtx,`${create}/${oid}/enviar`,{context_id:clinCtx,expected_revision:d.revision,attachment_ids:[],scan_link_ids:[scan.body.link_id]});
 assert.equal(sent.status,200,JSON.stringify(sent.body));
 return oid;
};

before(async()=>{
 previa=await capturarConfiguracion(owner,lab,['ordenes.duplicados']);
 {const c=await owner.connect(),key=randomUUID();
  try{await c.query('BEGIN');
   await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash)VALUES($1,$2,$3,'guardarConfiguracion','SINTETICO-S22')",[lab,USERS.admin,key]);
   const rev=(await c.query("SELECT(coalesce(max(revision),0)+1)::text rev FROM settings_versions WHERE laboratory_id=$1 AND scope='ordenes.duplicados'",[lab])).rows[0].rev;
   await c.query("INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason)VALUES($1,'ordenes.duplicados',$2,$3,$4,$5,'Política de prueba SINTÉTICA S22')",[lab,rev,JSON.stringify({valor:24,unidad:'horas'}),USERS.admin,key]);
   await c.query("INSERT INTO settings_current VALUES($1,'ordenes.duplicados',$2)ON CONFLICT(laboratory_id,scope)DO UPDATE SET revision=excluded.revision",[lab,rev]);
   await c.query("UPDATE operations SET status='confirmed',http_status=200,result='{}'WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3",[lab,USERS.admin,key]);
   await c.query('COMMIT');}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}}
 app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');rec=await sesion('recepcion');
 const src=(await owner.query(`SELECT cd.customer_id,cd.dentist_id FROM customer_dentists cd JOIN customer_profiles cp USING(laboratory_id,customer_id)
  WHERE cd.laboratory_id=$1 AND cp.code='CLN-001' AND cd.active ORDER BY cd.dentist_id LIMIT 1`,[lab])).rows[0];
 assert.ok(src,'Semilla CLN-001 requerida');customer=src.customer_id;dentist=src.dentist_id;
 labCtx=(await owner.query("SELECT id FROM order_contexts WHERE laboratory_id=$1 AND user_id=$2 AND kind='lab_staff' AND customer_id IS NULL AND capture_duty='reception' AND active ORDER BY id LIMIT 1",[lab,USERS.recepcion])).rows[0]?.id;
 assert.ok(labCtx,'contexto de recepción sintético');
 clinCtx=randomUUID();
 await owner.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id)VALUES($1,$2,$3,'clinic_staff',$4)",[lab,clinCtx,USERS.recepcion,customer]);
 for(const p of['orders.read','orders.create'])await owner.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[lab,clinCtx,p]);
 branchA=await branchRequest('Sucursal S22 A SINTÉTICA');branchB=await branchRequest('Sucursal S22 B SINTÉTICA');
 const rev=(await owner.query('SELECT revision::text FROM customer_portal_settings WHERE laboratory_id=$1 AND customer_id=$2',[lab,customer])).rows[0]?.revision??'0';
 const pol=await http.post(admin,`/api/v1/captura/clientes/${customer}/politicas`,{who_creates_orders:'ambos',clinic_approves_orders:false,visibility:['ordenes'],
  budget_visibility:'todos',budget_user_id:null,branch_required:true,expected_revision:rev,reason:'Política S22 SINTÉTICA'});
 assert.equal(pol.status,200,JSON.stringify(pol.body));
 await fijarSucursal(branchA);
 const r=await http.post(admin,'/api/v1/captura/catalogo',{item_id:null,expected_revision:null,reason:'Prueba SINTÉTICA S22',concept:{category:'guardas',display_name:'Guarda S22 SINTÉTICA',
  unit:'conjunto',details_schema_version:'sin-detalles-v1',synthetic:true,enabled:true,concept_class:'principal',charge_unit:'arcada',material_mode:'incluye_material',
  restoration_kind:'no_aplica',business_days:1,implant_data_policy:null,retention:null,odontogram_symbol:null,odontogram_color:null,allowed_arches:['superior'],
  double_arch:false,coverages:['completa'],clinical_fields:[],size_axis:null,cut_points:[],separates_extension:null,clasp_includable:null,suggested_proof_codes:[],roles:[],cells:[]}});
 assert.equal(r.status,201,JSON.stringify(r.body));item=r.body.item_id;
});
after(async()=>{await restaurarConfiguracion(owner,lab,USERS.admin,previa??[]);await app?.close();await owner.end();});

test('CA-030 S22: el pedido enviado guarda autoría, contexto, canal y hora del servidor; cambiar la sucursal del vínculo no toca la versión enviada',async()=>{
 const antes=await dbNow(),oid=await enviarPortal(),despues=await dbNow();
 const o=(await owner.query(`SELECT o.captured_by,o.capture_context_id,o.submitted_by,o.submitted_context_id,o.customer_id,o.submitted_at,o.header_revision::text hr,
  h.customer_branch_id,h.requesting_dentist_id,h.origin_channel FROM orders o JOIN order_header_versions h ON(h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision)
  WHERE o.laboratory_id=$1 AND o.id=$2`,[lab,oid])).rows[0];
 assert.equal(o.captured_by,USERS.recepcion);assert.equal(o.capture_context_id,clinCtx);
 assert.equal(o.submitted_by,USERS.recepcion);assert.equal(o.submitted_context_id,clinCtx);
 assert.equal(o.customer_id,customer);assert.equal(o.customer_branch_id,branchA);assert.equal(o.requesting_dentist_id,dentist);
 assert.equal(o.origin_channel,'pedido_portal');
 assert.ok(o.submitted_at,'submitted_at lo pone el servidor');
 const t=new Date(o.submitted_at).getTime();
 assert.ok(t>=new Date(antes).getTime()-1000&&t<=new Date(despues).getTime()+1000,`submitted_at ${o.submitted_at} fuera de [${antes.toISOString()}, ${despues.toISOString()}]`);
 // El laboratorio cambia la sucursal del vínculo.
 await fijarSucursal(branchB);
 const link=(await owner.query('SELECT customer_branch_id FROM customer_dentists WHERE laboratory_id=$1 AND customer_id=$2 AND dentist_id=$3',[lab,customer,dentist])).rows[0];
 assert.equal(link.customer_branch_id,branchB,'el vínculo ya apunta a la sucursal nueva');
 const vers=(await owner.query('SELECT header_revision::text hr,customer_branch_id FROM order_header_versions WHERE laboratory_id=$1 AND order_id=$2 ORDER BY header_revision',[lab,oid])).rows;
 assert.equal(vers[0].customer_branch_id,branchA,'la versión enviada conserva la sucursal anterior');
 assert.ok(vers.every(v=>v.customer_branch_id===branchA),JSON.stringify(vers));
 const detalle=await get(rec,`${create}/${oid}`,clinCtx);assert.equal(detalle.status,200,JSON.stringify(detalle.body));
 assert.equal(detalle.body.header.customer_branch_id,branchA);
 assert.equal(detalle.body.header.origin_channel,'pedido_portal');
});

test('CA-031 S22: sin dentista solicitante (ausente o null) se rechaza con CAMPO_OBLIGATORIO y no se guarda nada',async()=>{
 const casos=[['laboratorio',rec,labCtx],['portal',rec,clinCtx]];
 for(const [actor,sess,ctx] of casos){
  for(const [variante,aplicar] of [['ausente',b=>{delete b.header.requesting_dentist_id}],['null',b=>{b.header.requesting_dentist_id=null}]]){
   const b=body(ctx,dentist);aplicar(b);const antes=await counts();
   const r=await post(sess,ctx,create,b);
   const msg=`${actor}/${variante}: ${r.status} ${JSON.stringify(r.body)}`;
   assert.equal(r.status,400,msg);assert.equal(r.body.code,'DATOS_INVALIDOS',msg);
   assert.ok((r.body.field_errors??[]).some(e=>e.campo==='header.requesting_dentist_id'&&e.codigo==='CAMPO_OBLIGATORIO'),msg);
   assert.deepEqual(await counts(),antes,msg);
  }
 }
 // Sin dentista, la validación solo llega a quien puede capturar para ese contexto y cliente: lo demás sigue 403.
 for(const otro of[(await owner.query('SELECT id FROM customers WHERE laboratory_id=$1 AND id<>$2 AND active LIMIT 1',[lab,customer])).rows[0].id,randomUUID()]){
  const b=body(clinCtx,dentist);delete b.header.requesting_dentist_id;b.customer_id=otro;const antes=await counts();
  const r=await post(rec,clinCtx,create,b);
  assert.equal(r.status,403,JSON.stringify(r.body));assert.equal(r.body.code,'NO_AUTORIZADO');assert.equal(r.body.field_errors,undefined);
  assert.deepEqual(await counts(),antes);
 }
});

test('CA-032 S22: alta rápida solo con nombre queda vinculada al cliente, sin correo ni usuario',async()=>{
 const sufijo=randomUUID().slice(0,8);
 const base=await http.post(rec,'/api/v1/dentistas/doctores',{nombre:`Ana López ${sufijo} SINTÉTICA`,clinicas:[customer]});
 assert.equal(base.status,201,JSON.stringify(base.body));
 const r=await http.post(rec,'/api/v1/dentistas/doctores',{nombre:`Dra. Ana López ${sufijo} SINTÉTICA`,clinicas:[customer]});
 assert.equal(r.status,201,JSON.stringify(r.body));
 const id=r.body.dentist_id;assert.ok(id);
 const link=(await owner.query('SELECT active,customer_branch_id FROM customer_dentists WHERE laboratory_id=$1 AND customer_id=$2 AND dentist_id=$3',[lab,customer,id])).rows;
 assert.equal(link.length,1);assert.equal(link[0].active,true);
 const prof=(await owner.query('SELECT email FROM dentist_profiles WHERE laboratory_id=$1 AND dentist_id=$2',[lab,id])).rows;
 assert.ok(prof.length===0||prof.every(p=>p.email===null),JSON.stringify(prof));
 assert.equal((await owner.query('SELECT count(*)::int n FROM user_dentist_links WHERE laboratory_id=$1 AND dentist_id=$2',[lab,id])).rows[0].n,0,'sin usuario');
 // El aviso de parecido hoy es solo de pantalla (AltaRapidaDentista.jsx, window.confirm); el recibo de la API no trae aviso.
 assert.deepEqual(Object.keys(r.body).sort(),['customer_id','dentist_id','operation_id','revision']);
 assert.equal(r.body.customer_id,null,'sin cuenta independiente');
});

test('CA-033/CA-030 S22: ninguna columna ni respuesta del detalle de la orden lleva cédula',async()=>{
 const cols=(await owner.query(`SELECT table_name,column_name FROM information_schema.columns WHERE table_schema='public'
  AND table_name IN('dentists','dentist_profiles','customer_dentists','orders','order_header_versions')`)).rows;
 assert.ok(cols.some(c=>c.table_name==='dentists')&&cols.some(c=>c.table_name==='orders')&&cols.some(c=>c.table_name==='order_header_versions'));
 const rx=/c[eé]dula|license|licencia/i;
 assert.deepEqual(cols.filter(c=>rx.test(c.column_name)),[]);
 const oid=await enviarPortal();
 const llaves=[];const walk=v=>{if(Array.isArray(v))v.forEach(walk);else if(v&&typeof v==='object')for(const [k,x] of Object.entries(v)){llaves.push(k);walk(x);}};
 const d=await get(rec,`${create}/${oid}`,clinCtx);
 assert.equal(d.status,200,JSON.stringify(d.body));
 walk(d.body);
 assert.ok(llaves.length>10,'el detalle trae campos');
 assert.deepEqual(llaves.filter(k=>rx.test(k)),[]);
});
