import test,{before,after}from'node:test';import assert from'node:assert/strict';import{randomUUID}from'node:crypto';
import{owner,config,USERS,nuevaApp,cliente,sesion,capturarOrden}from'./helpers.js';
import{capturarConfiguracion,restaurarConfiguracion,instalarCalendarioSintetico}from'./captura-configuracion-fixture.js';
// S33-T4: cotejo por API de CA-002, CA-008 y CA-014. Datos SINTÉTICOS.
// Grupo AISLADO (no corre en paralelo con otras suites del arnés): escribe ajustes globales (comercial.precios, comercial.descuento_dentista,
// ordenes.duplicados, finanzas.credito, clientes.estados; se restauran en after), una concesión catalogo.gestionar y un motivo de corrección en
// el catálogo técnico, y crea elementos/motivos propios con códigos únicos. CA-009 (glosario) es prueba pura: tests/captura-s33-glosario.test.mjs.
// Cobertura previa que no se duplica: borrador fuera del tablero, de Caja y de Salud, y cancelada fuera de cobertura (captura-consumidores-ca002.test.js);
// elemento histórico inactivo conservado y rechazado en una orden nueva (captura-elementos-inactivos.test.js); estado/capacidades (captura-estado-ui.test.js).
let app,http,admin,coordinador,context,customer,dentist,list,previa,grantId,revisor,revisorContext;
const lab=config.labId,sql=(q,a=[])=>owner.query(q,a),U=id=>`/api/v1/captura/ordenes/${id}`;
const post=(path,body,options={})=>http.post(admin,path,body,{...options,extraHeaders:{...options.extraHeaders,'x-order-context':context}});
const OK=(r,s=200)=>{assert.equal(r.status,s,JSON.stringify(r.body));return r.body;};
async function dto(id){const r=await http.raw(admin,{url:U(id),headers:{'x-order-context':context}});return OK(r);}
before(async()=>{
 previa=await capturarConfiguracion(owner,lab,['comercial.precios','comercial.descuento_dentista','ordenes.duplicados','finanzas.credito','clientes.estados','laboratorio.calendario']);await instalarCalendarioSintetico(owner,lab,USERS.admin);
 app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');coordinador=await sesion('coordinador');
 const c=await owner.connect();try{await c.query('BEGIN');
  const source=(await c.query('SELECT customer_id,dentist_id FROM customer_dentists WHERE laboratory_id=$1 AND active ORDER BY customer_id,dentist_id LIMIT 1',[lab])).rows[0];assert.ok(source);
  customer=source.customer_id;dentist=source.dentist_id;context=randomUUID();
  await c.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,capture_duty)VALUES($1,$2,$3,'lab_staff',$4,'reception')",[lab,context,USERS.admin,customer]);
  for(const p of['orders.read','orders.create','orders.economy.read'])await c.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[lab,context,p]);
  list=(await c.query('SELECT coalesce(cp.price_list_id,(SELECT id FROM price_lists WHERE laboratory_id=$1 AND is_default AND active LIMIT 1))AS id FROM customer_profiles cp WHERE laboratory_id=$1 AND customer_id=$2',[lab,customer])).rows[0].id;assert.ok(list);
  const operation=randomUUID();await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash)VALUES($1,$2,$3,'guardarConfiguracion','s33-cotejo-SINTETICO')",[lab,USERS.admin,operation]);
  const status=(await c.query('SELECT status FROM customer_profiles WHERE laboratory_id=$1 AND customer_id=$2',[lab,customer])).rows[0].status;
  for(const[scope,patch]of[['comercial.precios',{redondeo:'ninguno',mostrar_iva_incluido:false}],['comercial.descuento_dentista',{activo:false,aplica_sobre_precio_especial:false,tope_pct:'100'}],['ordenes.duplicados',{valor:24,unidad:'horas'}],['finanzas.credito',{bloquear_con_vencido:false,dias_credito_default:30}],['clientes.estados',{[status]:{bloquea_aprobacion:false,descripcion:'Estado SINTÉTICO'}}]]){
   const current=(await c.query('SELECT v.payload FROM settings_current s JOIN settings_versions v ON(v.laboratory_id,v.scope,v.revision)=(s.laboratory_id,s.scope,s.revision)WHERE s.laboratory_id=$1 AND s.scope=$2',[lab,scope])).rows[0]?.payload??{};
   const revision=(await c.query('SELECT(coalesce(max(revision),0)+1)::text AS revision FROM settings_versions WHERE laboratory_id=$1 AND scope=$2',[lab,scope])).rows[0].revision;
   await c.query('INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason)VALUES($1,$2,$3,$4,$5,$6,$7)',[lab,scope,revision,JSON.stringify({...current,...patch}),USERS.admin,operation,'Configuración de prueba SINTÉTICA']);
   await c.query('INSERT INTO settings_current(laboratory_id,scope,revision)VALUES($1,$2,$3)ON CONFLICT(laboratory_id,scope)DO UPDATE SET revision=excluded.revision',[lab,scope,revision]);
  }
  await c.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes)VALUES($1,$2,'motivos_cancelacion','cancel-sintetico','Cancelación SINTÉTICA','{\"exige_orden_relacionada\":false}')ON CONFLICT(laboratory_id,catalog_key,code)DO NOTHING",[lab,randomUUID()]);
  await c.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes)VALUES($1,$2,'motivos_correccion_estado','ensayo-s33','Corrección S33 SINTÉTICA','{}')ON CONFLICT(laboratory_id,catalog_key,code)DO NOTHING",[lab,randomUUID()]);
  await c.query("UPDATE operations SET status='confirmed',http_status=200,result='{}' WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3",[lab,USERS.admin,operation]);
  await c.query('COMMIT');
 }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
 grantId=randomUUID();await sql("INSERT INTO user_grants(id,laboratory_id,user_id,permission,scope)VALUES($1,$2,$3,'catalogo.gestionar','laboratorio')",[grantId,lab,USERS.admin]);
 // Revisor: ordenes.leer + ordenes.revisar, sin ordenes.administrar, con contexto de laboratorio de lectura.
 revisor=randomUUID();const rol=randomUUID();revisorContext=randomUUID();
 await sql('INSERT INTO users(laboratory_id,id,display_name)VALUES($1,$2,$3)',[lab,revisor,'Revisor S33 · SINTÉTICO']);
 await sql('INSERT INTO roles(laboratory_id,id,label)VALUES($1,$2,$3)',[lab,rol,'Revisor S33 '+rol.slice(0,6)]);
 for(const p of['ordenes.leer','ordenes.revisar'])await sql("INSERT INTO role_permissions(id,laboratory_id,role_id,permission,scope,dentist_id)VALUES($1,$2,$3,$4,'laboratorio',NULL)",[randomUUID(),lab,rol,p]);
 await sql('INSERT INTO user_roles(laboratory_id,user_id,role_id)VALUES($1,$2,$3)',[lab,revisor,rol]);
 await sql("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,capture_duty)VALUES($1,$2,$3,'lab_staff',$4,'reception')",[lab,revisorContext,revisor,customer]);
 await sql("INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,'orders.read')",[lab,revisorContext]);
});
after(async()=>{
 try{if(grantId)await sql('DELETE FROM user_grants WHERE laboratory_id=$1 AND id=$2',[lab,grantId]);}catch{}
 try{await restaurarConfiguracion(owner,lab,USERS.admin,previa??[]);}finally{await app?.close();await owner.end();}
});
// Concepto «fija» con un precio único, como en S29/S31: reproduce el importe de un caso con un solo renglón por trabajo.
async function crear({prices=['100.00'],sentItems=[],patient='S33 SINTÉTICO'}={}){
 const c=await owner.connect();const items=[];try{await c.query('BEGIN');
  for(const price of prices){const item=randomUUID();
   await c.query("INSERT INTO catalog_items(laboratory_id,id,category)VALUES($1,$2,'fija')",[lab,item]);
   await c.query(`INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic,enabled,concept_class,search_key,charge_unit,material_mode,restoration_kind,business_days)VALUES($1,$2,1,'Concepto S33 SINTÉTICO','pieza','sin-detalles-v1',true,true,'principal','s33-sintetico','pieza','no_aplica','definitiva',0)`,[lab,item]);
   await c.query("INSERT INTO catalog_item_version_roles(laboratory_id,item_id,version,role,admits_normal,admits_ausente,admits_implante)VALUES($1,$2,1,'unidad',true,false,false)",[lab,item]);
   await c.query("INSERT INTO price_list_items(laboratory_id,price_list_id,catalog_item_id,price_key,price,zero_declared,zero_reason)VALUES($1,$2,$3,'unico',$4,false,NULL)",[lab,list,item,price]);items.push(item);}
  await c.query('COMMIT');}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
 const body={contract_version:'2',context_id:context,customer_id:customer,header:{patient_reference:`${patient} ${randomUUID()}`,requesting_dentist_id:dentist,dentition:'adulta',received_at:null,requested_due_date:null,instructions:null},sent_items:sentItems,tooth_states:[],
  works:items.map((item,i)=>({client_work_key:randomUUID(),catalog_item_id:item,catalog_item_version:'1',quantity:'1',description:'Trabajo S33 '+i,instructions:null,urgent:false,requested_due_date:null,
   lines:[{line_no:1,line_key:randomUUID(),catalog_item_id:item,catalog_item_version:'1',restoration_kind:'definitiva',arch:'superior',teeth:[{tooth:11+i,role:'unidad'}],connectors:[]}]}))};
 const made=OK(await post('/api/v1/captura/ordenes',body),201);return{id:made.order_id,items,patient:body.header.patient_reference,quoteRevision:null};
}
async function cotizar(f){const s=await dto(f.id),r=OK(await post(`${U(f.id)}/cotizacion`,{context_id:context,expected_revision:s.admin_revision,kind:'guardada',reason:null}),201);f.quoteRevision=r.quote_revision;return r;}
async function enviar(f){const scan=OK(await post(`${U(f.id)}/escaneos`,{context_id:context,url:'https://example.com/escaneo-s33-sintetico',replaces_link_id:null}),201);const s=await dto(f.id);
 OK(await post(`${U(f.id)}/enviar`,{context_id:context,expected_revision:s.revision,attachment_ids:[],scan_link_ids:[scan.link_id]}));}
async function aceptar(f){const state=await dto(f.id),date=(await sql("SELECT((clock_timestamp()AT TIME ZONE $1)::date+7)::text AS date",[config.laboratoryTimezone])).rows[0].date;
 return OK(await post(`${U(f.id)}/aceptacion`,{context_id:context,expected_revision:state.admin_revision,expected_order_revision:state.revision,quote_revision:f.quoteRevision,priority:'normal',site_id:null,observations:null,
  commitments:state.works.map(w=>({work_id:w.work_id,committed_due_date:date,requested_due_date_response:null,reason_code:'otro',reason:'Fecha manual SINTÉTICA sin recepción'}))}));}
async function ordenAceptada(opts){const f=await crear(opts);await cotizar(f);await enviar(f);await aceptar(f);return f;}
async function borrador(){
 const id=randomUUID(),work=randomUUID(),marca='Borrador S33 '+randomUUID();
 const item=(await sql(`SELECT ci.id,ci.current_version,cv.unit,cv.details_schema_version FROM catalog_items ci JOIN catalog_item_versions cv ON(cv.laboratory_id,cv.item_id,cv.version)=(ci.laboratory_id,ci.id,ci.current_version)WHERE ci.laboratory_id=$1 AND ci.category='fija' AND cv.enabled LIMIT 1`,[lab])).rows[0];
 const ctx=(await sql("SELECT id FROM order_contexts WHERE laboratory_id=$1 AND user_id=$2 AND customer_id IS NULL AND capture_duty='reception' AND kind='lab_staff' LIMIT 1",[lab,USERS.recepcion])).rows[0].id;
 const c=await owner.connect();try{await c.query('BEGIN');
  await c.query("INSERT INTO orders(laboratory_id,id,captured_by,submitted_by,submitted_at,contract_version,customer_id,capture_context_id,capture_schema)VALUES($1,$2,$3,NULL,NULL,2,$4,$5,'captura-v1')",[lab,id,USERS.recepcion,customer,ctx]);
  await c.query("INSERT INTO order_header_versions(laboratory_id,order_id,header_revision,patient_reference,requesting_dentist_id)VALUES($1,$2,1,$3,$4)",[lab,id,marca,dentist]);
  await c.query('INSERT INTO works(laboratory_id,id,order_id,position)VALUES($1,$2,$3,1)',[lab,work,id]);
  await c.query("INSERT INTO work_versions(laboratory_id,work_id,work_revision,catalog_item_id,catalog_item_version,description,quantity,unit,details_schema_version,details)VALUES($1,$2,1,$3,$4,'Trabajo S33 borrador',1,$5,$6,'{}')",[lab,work,item.id,item.current_version,item.unit,item.details_schema_version]);
  await c.query('SET CONSTRAINTS ALL IMMEDIATE');await c.query('COMMIT');}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
 return{id,marca};
}
const OTROS=['charges','payments','production_units','stock_reservations','stock_movements'];
const conteoOtros=async()=>Object.fromEntries(await Promise.all(OTROS.map(async t=>[t,(await sql(`SELECT count(*)::int n FROM ${t} WHERE laboratory_id=$1`,[lab])).rows[0].n])));
const porRevisar=obj=>{let n;JSON.stringify(obj,(k,v)=>{if(v&&typeof v==='object'&&v.id==='por_revisar'&&n===undefined)n=v.conteo;return v;});assert.notEqual(n,undefined,'«por revisar» no aparece en Inteligencia hoy');return n;};

// ------------------------------------------------------------------ CA-002 (R-02 · CASO-037 · CASO-057)
test('CA-002 CASO-057: dos trabajos (2,100 y 1,700) muestran 3,800 leyendo el total de cada trabajo, un renglón por trabajo, sin escribir en tablas de otros módulos',async()=>{
 const antes=await conteoOtros();
 const f=await crear({prices:['2100.00','1700.00'],patient:'CASO-057 S33'});const cot=await cotizar(f);
 assert.equal(cot.total,'3800.00');
 const trabajos=(await sql('SELECT work_id,total::text total FROM order_quote_works WHERE laboratory_id=$1 AND order_id=$2 AND quote_revision=$3 ORDER BY total',[lab,f.id,f.quoteRevision])).rows;
 assert.deepEqual(trabajos.map(w=>w.total),['1700.00','2100.00'],'un total por trabajo');
 const suma=(await sql('SELECT sum(total)::text s FROM order_quote_works WHERE laboratory_id=$1 AND order_id=$2 AND quote_revision=$3',[lab,f.id,f.quoteRevision])).rows[0].s;assert.equal(suma,'3800.00');
 await enviar(f);await aceptar(f);
 const adm=(await sql('SELECT amount::text amount FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[lab,f.id])).rows[0];assert.equal(adm.amount,'3800.00');
 // El tablero (consumidor) muestra el mismo 3,800 en la lista de la orden.
 const lista=OK(await http.get(admin,'/api/v1/tablero/ordenes'));const fila=lista.items.find(x=>x.order_id===f.id);assert.ok(fila,'la orden aceptada aparece en el tablero');
 assert.equal(fila.economy?.amount,'3800.00',JSON.stringify(fila.economy));
 // Ningún comando de captura (alta, cotización, envío, aceptación sin incorporar) escribió cargos, pagos, UP ni movimientos de Inventarios.
 assert.deepEqual(await conteoOtros(),antes);
});
test('CA-002: borrador y cancelada (CASO-037) no aparecen en Producción, Logística, Dentistas, Finanzas ni Inteligencia, y «por revisar» no cambia',async()=>{
 const antes=OK(await http.get(admin,'/api/v1/inteligencia/hoy'));const porRevisarAntes=porRevisar(antes);
 const b=await borrador();
 const f=await crear({prices:['1300.00'],patient:'CASO-037 S33'});await cotizar(f);await enviar(f);await aceptar(f);
 const rev=(await sql('SELECT revision::text r,folio FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[lab,f.id])).rows[0];
 const sc=await dto(f.id);
 OK(await post(`${U(f.id)}/cancelacion`,{context_id:context,expected_revision:sc.admin_revision,reason_code:'cancel-sintetico',reason_text:'Cancelada S33 SINTÉTICA'}));
 assert.ok((await sql('SELECT cancelled_at FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[lab,f.id])).rows[0].cancelled_at);
 const rutas=['/api/v1/produccion/resumen','/api/v1/produccion/lineas','/api/v1/logistica/resumen','/api/v1/logistica/centro','/api/v1/logistica/flujo','/api/v1/dentistas/resumen','/api/v1/finanzas/resumen','/api/v1/finanzas/cargos','/api/v1/inteligencia/hoy','/api/v1/inteligencia/produccion','/api/v1/inteligencia/clientes'];
 const ids=[b.id,f.id,b.marca,f.patient,rev.folio].filter(Boolean);let leidas=0;
 for(const ruta of rutas){const r=await http.get(admin,ruta);assert.equal(r.status,200,ruta+' '+JSON.stringify(r.body));leidas++;const texto=JSON.stringify(r.body);for(const x of ids)assert.ok(!texto.includes(x),`${ruta} muestra ${x}`);}
 assert.equal(leidas,rutas.length);
 const despues=OK(await http.get(admin,'/api/v1/inteligencia/hoy'));
 assert.equal(porRevisar(despues),porRevisarAntes,'«por revisar» no cuenta borrador ni cancelada');
 // La UP/cargos no existen para ninguna de las dos.
 for(const id of[b.id,f.id]){assert.equal((await sql('SELECT count(*)::int n FROM production_units WHERE laboratory_id=$1 AND order_id=$2',[lab,id])).rows[0].n,0);assert.equal((await sql('SELECT count(*)::int n FROM charges WHERE laboratory_id=$1 AND order_id=$2',[lab,id])).rows[0].n,0);}
});

// ------------------------------------------------------------------ CA-008 (R-08 · CASO-049)
const base='/api/v1/configuracion/catalogos';
test('CA-008 CASO-049: al desactivar «Antagonista» la orden histórica lo conserva (código con llave foránea y etiqueta copiada) y una orden nueva ya no lo ofrece',async()=>{
 const sufijo=randomUUID().slice(0,6),attrs={tipos_trabajo:['fija'],avisar_si_falta_en:[]};
 const ant=OK(await http.post(admin,`${base}/elementos_enviados`,{code:'ant-'+sufijo,label:'Antagonista S33 '+sufijo,description:null,attributes:attrs}),201);
 const mor=OK(await http.post(admin,`${base}/elementos_enviados`,{code:'mor-'+sufijo,label:'Registro de mordida S33 '+sufijo,description:null,attributes:attrs}),201);
 const codeAnt='ant-'+sufijo,codeMor='mor-'+sufijo;
 const f=await crear({prices:['1100.00'],patient:'CASO-049 S33',sentItems:[{kind:'catalogo',item_code:codeAnt},{kind:'catalogo',item_code:codeMor}]});
 const etiquetas=d=>d.sent_items.map(x=>[x.item_code,x.label]).sort();
 const antesDto=await dto(f.id);assert.deepEqual(etiquetas(antesDto),[[codeAnt,'Antagonista S33 '+sufijo],[codeMor,'Registro de mordida S33 '+sufijo]].sort());
 // «código con llave foránea»: order_sent_items referencia al catálogo técnico por código.
 const fks=(await sql(`SELECT conname,pg_get_constraintdef(oid)AS def FROM pg_constraint WHERE conrelid='order_sent_items'::regclass AND contype='f'`)).rows;
 assert.ok(fks.some(x=>/tech_catalog_items/.test(x.def)&&/item_code/.test(x.def)),'order_sent_items.item_code tiene llave foránea a tech_catalog_items: '+JSON.stringify(fks));
 const copiada=(await sql('SELECT item_code,label FROM order_sent_items WHERE laboratory_id=$1 AND order_id=$2 AND item_code=$3',[lab,f.id,codeAnt])).rows[0];assert.equal(copiada.label,'Antagonista S33 '+sufijo);
 // Se desactiva «Antagonista» por la API de configuración.
 OK(await http.post(admin,`${base}/elementos_enviados/${ant.item_id}`,{expected_revision:ant.revision??'1',label:'Antagonista S33 '+sufijo,description:null,active:false,attributes:attrs}));
 const despues=await dto(f.id);assert.deepEqual(etiquetas(despues),etiquetas(antesDto),'la orden histórica conserva código y etiqueta');
 const refs=OK(await http.raw(admin,{url:`/api/v1/captura/referencias?context_id=${context}&customer_id=${customer}`,headers:{'x-order-context':context}}));
 const ofrecidos=refs.technical_catalog.filter(x=>x.catalog_key==='elementos_enviados').map(x=>x.code);
 assert.ok(!ofrecidos.includes(codeAnt),'la orden nueva ya no ofrece «Antagonista»');assert.ok(ofrecidos.includes(codeMor),'«Registro de mordida» sigue ofrecido');
 // Y una orden nueva que lo pida por código es rechazada.
 const c=await owner.connect();let item;try{item=(await c.query(`SELECT i.id FROM catalog_items i WHERE i.laboratory_id=$1 AND i.category='fija' ORDER BY i.id LIMIT 1`,[lab])).rows[0];}finally{c.release();}
 await assert.rejects(crear({prices:['100.00'],sentItems:[{kind:'catalogo',item_code:codeAnt}]}),/422|409/);
 assert.ok(item);
});
test('CA-008: «motivos_repeticion» no tiene columna ni atributo de cobro; el trato vive en el ajuste ordenes.repeticion',async()=>{
 const cols=(await sql(`SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name IN('tech_catalog_items','tech_catalog_versions')`)).rows.map(r=>r.column_name);
 const cobro=cols.filter(n=>/cobr|charge|price|precio|amount|importe|billing/i.test(n));assert.deepEqual(cobro,[],'ninguna columna de dinero en el catálogo técnico: '+cols.join(','));
 const code='mr-s33-'+randomUUID().slice(0,6);
 const ok=await http.post(admin,`${base}/motivos_repeticion`,{code,label:'Motivo S33 SINTÉTICO',description:null,attributes:{causa:'laboratorio'}});
 assert.equal(ok.status,201,JSON.stringify(ok.body));
 for(const extra of[{cobro:'cobrar'},{charge:true},{price:'10.00'},{cobrar:'si'}]){
  const r=await http.post(admin,`${base}/motivos_repeticion`,{code:'mr-s33-'+randomUUID().slice(0,6),label:'Motivo con cobro S33',description:null,attributes:{causa:'clinica',...extra}});
  assert.ok([400,422].includes(r.status),`${JSON.stringify(extra)} debe rechazarse: ${r.status} ${JSON.stringify(r.body)}`);
 }
 const ajuste=await http.get(admin,'/api/v1/configuracion/ajustes/ordenes.repeticion');assert.equal(ajuste.status,200,JSON.stringify(ajuste.body));
});

// ------------------------------------------------------------------ CA-014 (R-14 · CASO-005)
test('CA-014 CASO-005: un revisor sin ordenes.administrar no puede reabrir ni descancelar (403 directo), no ve esas acciones y ninguna ruta elimina la orden',async()=>{
 const f=await ordenAceptada({prices:['1700.00'],patient:'CASO-005 S33'});const d=await dto(f.id);
 const rev=await sesion(revisor);
 const estado=sess=>http.raw(sess,{url:`${U(f.id)}/estado`,headers:{'x-order-context':sess===rev?revisorContext:context}});
 const e=OK(await estado(rev));
 for(const accion of['descancelar','reabrir','anular_devolucion']){assert.equal(e.capabilities[accion].allowed,false,accion);assert.equal(e.capabilities[accion].reason,'NO_AUTORIZADO',accion);}
 assert.deepEqual(Object.keys(e.capabilities).sort(),['anular_devolucion','cancelar','descancelar','incorporar','reabrir'],'la lista de acciones no trae «eliminar» ni otras');
 // Control positivo: con ordenes.administrar (admin) la capacidad no se niega por permiso.
 const ea=OK(await estado(admin));for(const accion of['descancelar','reabrir'])assert.notEqual(ea.capabilities[accion].reason,'NO_AUTORIZADO',accion);
 const antes=(await sql('SELECT review_status,revision::text r,cancelled_at FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[lab,f.id])).rows[0];
 const cuerpo={context_id:revisorContext,expected_revision:d.admin_revision,reason_code:'ensayo-s33',reason_text:'Intento directo S33 SINTÉTICO'};
 for(const sufijo of['reabrir-revision','descancelacion','anular-devolucion']){const r=await http.post(rev,`${U(f.id)}/${sufijo}`,cuerpo,{extraHeaders:{'x-order-context':revisorContext}});assert.equal(r.status,403,`${sufijo}: ${JSON.stringify(r.body)}`);assert.equal(r.body.code,'NO_AUTORIZADO',sufijo);}
 const regreso=await http.post(rev,`/api/v1/tablero/ordenes/${f.id}/regreso-revision`,{expected_revision:antes.r,reason:'Intento directo S33 SINTÉTICO'});assert.equal(regreso.status,403,JSON.stringify(regreso.body));
 assert.deepEqual((await sql('SELECT review_status,revision::text r,cancelled_at FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[lab,f.id])).rows[0],antes,'el intento no cambió la orden');
 // Ninguna ruta de eliminación (ni para el administrador).
 for(const sess of[rev,admin])for(const url of[U(f.id),`/api/v1/tablero/ordenes/${f.id}`,`/api/v1/ordenes/${f.id}`]){
  const r=await http.raw(sess,{method:'DELETE',url,headers:{'x-order-context':sess===rev?revisorContext:context}});assert.ok([404,405].includes(r.status),`DELETE ${url} -> ${r.status}`);
 }
 assert.equal((await sql('SELECT count(*)::int n FROM orders WHERE laboratory_id=$1 AND id=$2',[lab,f.id])).rows[0].n,1);
});
