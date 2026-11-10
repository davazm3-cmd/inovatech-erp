import {capturarConfiguracion,restaurarConfiguracion,instalarCalendarioSintetico,habilitarUrgenciaClientesSintetica} from './captura-configuracion-fixture.js';
import test,{before,after}from'node:test';import assert from'node:assert/strict';import{randomUUID}from'node:crypto';import{owner,config,USERS,nuevaApp,cliente,sesion}from'./helpers.js';
let app,http,admin,context,customer,dentist,route,list;
let configuracionPrevia;
before(async()=>{
 configuracionPrevia=await capturarConfiguracion(owner,config.labId,['comercial.precios','comercial.descuento_dentista','clientes.estados','finanzas.credito','laboratorio.calendario']);await instalarCalendarioSintetico(owner,config.labId,USERS.admin);await habilitarUrgenciaClientesSintetica(owner,config.labId,USERS.admin);
 app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');const c=await owner.connect();try{await c.query('BEGIN');
 const source=(await c.query("SELECT customer_id,dentist_id FROM customer_dentists WHERE laboratory_id=$1 AND active ORDER BY customer_id,dentist_id LIMIT 1",[config.labId])).rows[0];assert.ok(source);customer=source.customer_id;dentist=source.dentist_id;context=randomUUID();await c.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,capture_duty)VALUES($1,$2,$3,'lab_staff',$4,'reception')",[config.labId,context,USERS.admin,customer]);for(const permission of['orders.read','orders.create','orders.economy.read'])await c.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[config.labId,context,permission]);
 route=(await c.query("SELECT r.id,r.line_id FROM production_routes r JOIN route_versions v ON(v.laboratory_id,v.route_id)=(r.laboratory_id,r.id)JOIN route_nodes n ON(n.laboratory_id,n.route_id,n.version)=(v.laboratory_id,v.route_id,v.version)JOIN stations s ON(s.laboratory_id,s.id)=(n.laboratory_id,n.station_id)WHERE r.laboratory_id=$1 AND r.active AND v.status='publicada'AND s.active ORDER BY r.id,n.ordinal LIMIT 1",[config.labId])).rows[0];assert.ok(route,'Ruta publicada SINTÉTICA requerida');
 list=(await c.query('SELECT coalesce(cp.price_list_id,(SELECT id FROM price_lists WHERE laboratory_id=$1 AND is_default AND active LIMIT 1))AS id FROM customer_profiles cp WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,customer])).rows[0].id;assert.ok(list);
 const operation=randomUUID();await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash)VALUES($1,$2,$3,'guardarConfiguracion','incorporacion-circuito-SINTETICO')",[config.labId,USERS.admin,operation]);
 const status=(await c.query('SELECT status FROM customer_profiles WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,customer])).rows[0].status;
 for(const[scope,patch]of[['comercial.precios',{redondeo:'ninguno',mostrar_iva_incluido:false}],['comercial.descuento_dentista',{activo:false,aplica_sobre_precio_especial:false,tope_pct:'100'}],['ordenes.duplicados',{valor:24,unidad:'horas'}],['finanzas.credito',{bloquear_con_vencido:false,dias_credito_default:30}],['clientes.estados',{[status]:{bloquea_aprobacion:false,descripcion:'Estado SINTÉTICO'}}]]){const current=(await c.query('SELECT v.payload FROM settings_current s JOIN settings_versions v ON(v.laboratory_id,v.scope,v.revision)=(s.laboratory_id,s.scope,s.revision)WHERE s.laboratory_id=$1 AND s.scope=$2',[config.labId,scope])).rows[0]?.payload??{},revision=(await c.query('SELECT(coalesce(max(revision),0)+1)::text AS revision FROM settings_versions WHERE laboratory_id=$1 AND scope=$2',[config.labId,scope])).rows[0].revision;await c.query('INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason)VALUES($1,$2,$3,$4,$5,$6,$7)',[config.labId,scope,revision,JSON.stringify({...current,...patch}),USERS.admin,operation,'Configuración de prueba SINTÉTICA']);await c.query('INSERT INTO settings_current(laboratory_id,scope,revision)VALUES($1,$2,$3)ON CONFLICT(laboratory_id,scope)DO UPDATE SET revision=excluded.revision',[config.labId,scope,revision]);}
 const rev=(await c.query('SELECT coalesce(max(config_revision),0)+1 AS rev FROM incorporation_config_versions WHERE laboratory_id=$1',[config.labId])).rows[0].rev;await c.query("INSERT INTO incorporation_config_versions(laboratory_id,config_revision,mode,reason)VALUES($1,$2,'por_trabajos','Modo SINTÉTICO para incorporación parcial')",[config.labId,rev]);await c.query('INSERT INTO incorporation_config(laboratory_id,config_revision)VALUES($1,$2)ON CONFLICT(laboratory_id)DO UPDATE SET config_revision=excluded.config_revision',[config.labId,rev]);
 await c.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes)VALUES($1,$2,'motivos_correccion_estado','ensayo-circuito','Corrección SINTÉTICA','{}')ON CONFLICT(laboratory_id,catalog_key,code)DO NOTHING",[config.labId,randomUUID()]);await c.query("UPDATE operations SET status='confirmed',http_status=200,result='{}' WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3",[config.labId,USERS.admin,operation]);await c.query('COMMIT');
 }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
});after(async()=>{
 await restaurarConfiguracion(owner,config.labId,USERS.admin,configuracionPrevia??[]);await app?.close();await owner.end();});
const post=(path,body,options={})=>http.post(admin,path,body,{...options,extraHeaders:{...options.extraHeaders,'x-order-context':context}});
async function dto(id){const r=await http.raw(admin,{url:`/api/v1/captura/ordenes/${id}`,headers:{'x-order-context':context}});assert.equal(r.status,200,JSON.stringify(r.body));return r.body;}
async function create({count=2,price='100.00',routing=true,urgents=[],deferQuote=false}={}){
 const c=await owner.connect();const items=[];try{await c.query('BEGIN');for(let i=0;i<count;i++){const item=randomUUID();await c.query("INSERT INTO catalog_items(laboratory_id,id,category)VALUES($1,$2,'fija')",[config.labId,item]);await c.query(`INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic,enabled,concept_class,search_key,charge_unit,material_mode,restoration_kind,business_days)VALUES($1,$2,1,'Concepto circuito SINTÉTICO','pieza','sin-detalles-v1',true,true,'principal','circuito-sintetico','pieza','no_aplica','definitiva',0)`,[config.labId,item]);await c.query("INSERT INTO catalog_item_version_roles(laboratory_id,item_id,version,role,admits_normal,admits_ausente,admits_implante)VALUES($1,$2,1,'unidad',true,false,false)",[config.labId,item]);await c.query("INSERT INTO price_list_items(laboratory_id,price_list_id,catalog_item_id,price_key,price,zero_declared,zero_reason)VALUES($1,$2,$3,'unico',$4,$5,$6)",[config.labId,list,item,price,price==='0.00',price==='0.00'?'Sin cargo SINTÉTICO declarado':null]);if(routing)await c.query('INSERT INTO catalog_item_routing(laboratory_id,catalog_item_id,line_id,route_id)VALUES($1,$2,$3,$4)',[config.labId,item,route.line_id,route.id]);items.push(item);}await c.query('COMMIT');}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
 const body={contract_version:'2',context_id:context,customer_id:customer,header:{patient_reference:'Circuito SINTÉTICO '+randomUUID(),requesting_dentist_id:dentist,dentition:'adulta',received_at:null,requested_due_date:null,instructions:null},sent_items:[],tooth_states:[],works:items.map((item,i)=>({client_work_key:randomUUID(),catalog_item_id:item,catalog_item_version:'1',quantity:'1',description:'Trabajo SINTÉTICO '+i,instructions:null,urgent:urgents[i]??false,requested_due_date:null,lines:[{line_no:1,line_key:randomUUID(),catalog_item_id:item,catalog_item_version:'1',restoration_kind:'definitiva',arch:'superior',teeth:[{tooth:11+i,role:'unidad'}],connectors:[]}]}))};
 const made=await post('/api/v1/captura/ordenes',body);assert.equal(made.status,201,JSON.stringify(made.body));const id=made.body.order_id;const scan=await post(`/api/v1/captura/ordenes/${id}/escaneos`,{context_id:context,url:'https://example.com/escaneo-circuito-sintetico',replaces_link_id:null});assert.equal(scan.status,201,JSON.stringify(scan.body));
 if(deferQuote)return{id,items,capture:body,works:made.body.works,scan_link_id:scan.body.link_id};
 let state=await dto(id);const quote=await post(`/api/v1/captura/ordenes/${id}/cotizacion`,{context_id:context,expected_revision:state.admin_revision,kind:'guardada',reason:null});assert.equal(quote.status,201,JSON.stringify(quote.body));const cents=BigInt(price.replace('.',''))*BigInt(count);assert.equal(quote.body.total,`${cents/100n}.${String(cents%100n).padStart(2,'0')}`);
 state=await dto(id);const sent=await post(`/api/v1/captura/ordenes/${id}/enviar`,{context_id:context,expected_revision:state.revision,attachment_ids:[],scan_link_ids:[scan.body.link_id]});assert.equal(sent.status,200,JSON.stringify(sent.body));return{id,items,capture:body,quoteRevision:quote.body.quote_revision};
}
async function accept(f,dates=null){const state=await dto(f.id),date=(await owner.query("SELECT((clock_timestamp()AT TIME ZONE $1)::date+7)::text AS date",[config.laboratoryTimezone])).rows[0].date;const r=await post(`/api/v1/captura/ordenes/${f.id}/aceptacion`,{context_id:context,expected_revision:state.admin_revision,expected_order_revision:state.revision,quote_revision:f.quoteRevision,priority:'normal',site_id:null,observations:null,commitments:state.works.map((w,i)=>({work_id:w.work_id,committed_due_date:dates?.[i]??date,requested_due_date_response:null,reason_code:'otro',reason:'Fecha manual SINTÉTICA sin recepción'}))});assert.equal(r.status,200,JSON.stringify(r.body));return dto(f.id);}
async function incorporation(f,workIds=null){const state=await dto(f.id);return{path:`/api/v1/captura/ordenes/${f.id}/incorporacion`,body:{context_id:context,expected_revision:state.admin_revision,expected_order_revision:state.revision,quote_revision:f.quoteRevision,work_ids:workIds}};}

test('R-128/R-234: Producción prioriza la UP urgente y muestra el compromiso propio de cada trabajo',async()=>{
 const f=await create({count:2,urgents:[true,false],deferQuote:true});
 const urgentWork=f.works[0].work_id,normalWork=f.works[1].work_id;
 const commercialRevision=(await owner.query('SELECT coalesce((SELECT revision FROM capture_commercial_state WHERE laboratory_id=$1 AND order_id=$2),0)::text AS revision',[config.labId,f.id])).rows[0].revision;
 const urgency=await post(`/api/v1/captura/ordenes/${f.id}/urgencia`,{context_id:context,expected_revision:commercialRevision,work_id:urgentWork,pct:'20',reason:'Urgencia SINTÉTICA por trabajo'});
 assert.equal(urgency.status,200,JSON.stringify(urgency.body));
 let state=await dto(f.id);
 const quote=await post(`/api/v1/captura/ordenes/${f.id}/cotizacion`,{context_id:context,expected_revision:state.admin_revision,kind:'guardada',reason:'Cotización SINTÉTICA de dos trabajos'});
 assert.equal(quote.status,201,JSON.stringify(quote.body));assert.notEqual(quote.body.total,null);
 state=await dto(f.id);
 const sent=await post(`/api/v1/captura/ordenes/${f.id}/enviar`,{context_id:context,expected_revision:state.revision,attachment_ids:[],scan_link_ids:[f.scan_link_id]});assert.equal(sent.status,200,JSON.stringify(sent.body));
 f.quoteRevision=quote.body.quote_revision;
 const dates=(await owner.query("SELECT((clock_timestamp()AT TIME ZONE $1)::date+10)::text AS urgent,((clock_timestamp()AT TIME ZONE $1)::date+20)::text AS normal",[config.laboratoryTimezone])).rows[0];
 await accept(f,[dates.urgent,dates.normal]);
 const request=await incorporation(f),inc=await post(request.path,request.body);assert.equal(inc.status,200,JSON.stringify(inc.body));
 const units=await http.get(admin,'/api/v1/produccion/unidades');assert.equal(units.status,200,JSON.stringify(units.body));
 const mine=units.body.items.filter(u=>u.order_id===f.id);assert.equal(mine.length,2);
 const urgent=mine.find(u=>u.work_id===urgentWork),normal=mine.find(u=>u.work_id===normalWork);
 assert.equal(urgent.priority,'urgente');assert.equal(normal.priority,'normal');
 assert.equal(urgent.committed_due_date,dates.urgent);assert.equal(normal.committed_due_date,dates.normal);
 const cut=await http.post(admin,'/api/v1/produccion/tablero/consultas',{});assert.equal(cut.status,201,JSON.stringify(cut.body));
 let cursor=null,all=[];do{const page=await http.get(admin,`/api/v1/produccion/tablero?consulta_id=${cut.body.consulta_id}&limit=50${cursor?'&cursor='+cursor:''}`);assert.equal(page.status,200,JSON.stringify(page.body));all.push(...page.body.items);cursor=page.body.next_cursor;}while(cursor);
 const shown=all.filter(u=>u.orderId===f.id);assert.equal(shown.length,2);assert.equal(shown[0].priority,'urgente');assert.equal(shown[1].priority,'normal');
 // Simula que transcurrió el compromiso urgente; el de la orden aún es el normal, más tardío.
 const baseline=await http.get(admin,'/api/v1/produccion/historial?dias=1');assert.equal(baseline.status,200);
 await owner.query("UPDATE work_admin SET committed_due_date=(clock_timestamp() AT TIME ZONE $3)::date-1,revision=revision+1 WHERE laboratory_id=$1 AND work_id=$2",[config.labId,urgentWork,config.laboratoryTimezone]);
 const tech=await sesion('tecnico'),quality=await sesion('calidad'),checklists=await http.get(quality,'/api/v1/calidad/checklists');assert.equal(checklists.status,200);
 const checklist=checklists.body.items[0],results=checklist.items.map(i=>({item_id:i.id,...(i.type==='check'?{checked:true}:{value:'ok'})}));
 for(const productionUnit of [urgent,normal]){
  let current;
  for(let i=0;i<25;i++){
   current=(await owner.query(`SELECT pu.revision::text,s.kind AS station_kind FROM production_units pu JOIN stations s ON(s.laboratory_id,s.id)=(pu.laboratory_id,pu.station_id)WHERE pu.laboratory_id=$1 AND pu.id=$2`,[config.labId,productionUnit.unit_id])).rows[0];
   if(current.station_kind==='calidad')break;
   const next=await http.post(tech,`/api/v1/produccion/unidades/${productionUnit.unit_id}/avance`,{expected_revision:current.revision});assert.equal(next.status,200,JSON.stringify(next.body));
  }
  assert.equal(current.station_kind,'calidad');
  const inspected=await http.post(quality,`/api/v1/calidad/unidades/${productionUnit.unit_id}/inspeccion`,{expected_revision:current.revision,checklist_id:checklist.id,checklist_version:checklist.current_version,results,outcome:'aprobada',materials_justification:'Sin materiales pendientes en concepto SINTÉTICO sin material'});assert.equal(inspected.status,200,JSON.stringify(inspected.body));
 }
 const delivered=await http.post(admin,`/api/v1/tablero/ordenes/${f.id}/entrega`,{received_by:'Recepción SINTÉTICA R234'});assert.equal(delivered.status,200,JSON.stringify(delivered.body));
 const history=await http.get(admin,'/api/v1/produccion/historial?dias=1');assert.equal(history.status,200,JSON.stringify(history.body));
 assert.equal(history.body.days[0].delivered_on_time-baseline.body.days[0].delivered_on_time,1,'solo la UP normal cumple su fecha propia');
});

test('R-142/R-143: terminar y entregar con prueba abierta exige motivo, conserva la inspección y registra ambas confirmaciones',async()=>{
 const f=await create({count:1}),work=(await dto(f.id)).works[0].work_id,proofCode='proof-'+randomUUID().slice(0,8);
 await owner.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes)VALUES($1,$2,'pruebas',$3,'Prueba SINTÉTICA en producción',$4)",[config.labId,randomUUID(),proofCode,JSON.stringify({tipos_trabajo:['fija']})]);
 const proof=await post(`/api/v1/captura/ordenes/${f.id}/pruebas`,{context_id:context,kind:'catalogo',proof_code:proofCode,work_id:work});assert.equal(proof.status,201,JSON.stringify(proof.body));
 await accept(f);const request=await incorporation(f),inc=await post(request.path,request.body);assert.equal(inc.status,200,JSON.stringify(inc.body));
 const unitId=inc.body.units[0].unit_id,tech=await sesion('tecnico'),quality=await sesion('calidad');let unit;
 for(let i=0;i<25;i++){
  unit=(await owner.query(`SELECT pu.id,pu.revision::text,s.kind AS station_kind FROM production_units pu JOIN stations s ON(s.laboratory_id,s.id)=(pu.laboratory_id,pu.station_id)WHERE pu.laboratory_id=$1 AND pu.id=$2`,[config.labId,unitId])).rows[0];
  if(unit.station_kind==='calidad')break;
  const next=await http.post(tech,`/api/v1/produccion/unidades/${unitId}/avance`,{expected_revision:unit.revision});assert.equal(next.status,200,JSON.stringify(next.body));
 }
 assert.equal(unit.station_kind,'calidad');
 const checklists=await http.get(quality,'/api/v1/calidad/checklists');assert.equal(checklists.status,200);const checklist=checklists.body.items[0];
 const results=checklist.items.map(i=>({item_id:i.id,...(i.type==='check'?{checked:true}:{value:'ok'})}));
 const inspected=await http.post(quality,`/api/v1/calidad/unidades/${unitId}/inspeccion`,{expected_revision:unit.revision,checklist_id:checklist.id,checklist_version:checklist.current_version,results,outcome:'aprobada',materials_justification:'Sin materiales pendientes en concepto SINTÉTICO sin material'});
 assert.equal(inspected.status,200,JSON.stringify(inspected.body));assert.equal(inspected.body.status,'en_flujo','la inspección no se pierde por el pase automático pendiente');
 const current=(await owner.query('SELECT revision::text FROM production_units WHERE laboratory_id=$1 AND id=$2',[config.labId,unitId])).rows[0].revision;
 const rejected=await http.post(tech,`/api/v1/produccion/unidades/${unitId}/avance`,{expected_revision:current});assert.equal(rejected.status,422,JSON.stringify(rejected.body));assert.equal(rejected.body.code,'AVISO_SIN_MOTIVO');assert.equal(rejected.body.acceptance_errors?.[0]?.code,'PRUEBA_ABIERTA');
 const finished=await http.post(tech,`/api/v1/produccion/unidades/${unitId}/avance`,{expected_revision:current,motivo_pruebas:'Terminar con prueba SINTÉTICA abierta'});assert.equal(finished.status,200,JSON.stringify(finished.body));assert.equal(finished.body.status,'lista');
 const delivery=await http.post(admin,`/api/v1/tablero/ordenes/${f.id}/entrega`,{received_by:'Recepción SINTÉTICA con prueba'});assert.equal(delivery.status,422,JSON.stringify(delivery.body));assert.equal(delivery.body.code,'AVISO_SIN_MOTIVO');
 const confirmed=await http.post(admin,`/api/v1/tablero/ordenes/${f.id}/entrega`,{received_by:'Recepción SINTÉTICA con prueba',motivo_pruebas:'Entregar con prueba SINTÉTICA abierta'});assert.equal(confirmed.status,200,JSON.stringify(confirmed.body));
 const events=(await owner.query("SELECT detail,data->>'proof_id' AS proof_id FROM order_events WHERE laboratory_id=$1 AND order_id=$2 AND type='prueba_abierta_confirmada'ORDER BY at,id",[config.labId,f.id])).rows;
 assert.equal(events.length,2);assert.ok(events.every(e=>e.proof_id===proof.body.proof_id));assert.deepEqual(new Set(events.map(e=>e.detail)),new Set(['Terminar con prueba SINTÉTICA abierta','Entregar con prueba SINTÉTICA abierta']));
});

// Sondas desde resultados-spec; fuentes/precios fixture explícitos, nunca estados/cotizaciones fabricados.
test('S-30/R117: UP parcial congela orden completa y el trabajo todavía sinUP',async()=>{
 const f=await create({count:2}),accepted=await accept(f),first=accepted.works[0].work_id,second=accepted.works[1].work_id;
 const request=await incorporation(f,[first]),inc=await post(request.path,request.body);assert.equal(inc.status,200,JSON.stringify(inc.body));
 const units=(await owner.query('SELECT work_id FROM production_units WHERE laboratory_id=$1 AND order_id=$2',[config.labId,f.id])).rows;assert.deepEqual(units.map(u=>u.work_id),[first]);assert.ok(!units.some(u=>u.work_id===second));
 const before=(await owner.query('SELECT quote_revision::text,total::text FROM order_quotes WHERE laboratory_id=$1 AND order_id=$2 ORDER BY quote_revision',[config.labId,f.id])).rows;
 for(const intent of ['orden en producción','trabajo aún sinUP']){
  const state=await dto(f.id),r=await post(`/api/v1/captura/ordenes/${f.id}/cotizacion`,{context_id:context,expected_revision:state.admin_revision,kind:'recotizacion',reason:`Ensayo SINTÉTICO: ${intent}`});
  assert.equal(r.status,409,JSON.stringify(r.body));assert.equal(r.body.code,'PRECIO_CONGELADO');
 }
 assert.deepEqual((await owner.query('SELECT quote_revision::text,total::text FROM order_quotes WHERE laboratory_id=$1 AND order_id=$2 ORDER BY quote_revision',[config.labId,f.id])).rows,before);
 const frozen=(await owner.query('SELECT work_id,frozen_at,frozen_quote_revision::text FROM work_admin WHERE laboratory_id=$1 AND work_id=ANY($2::uuid[])',[config.labId,[first,second]])).rows;assert.equal(frozen.length,2);assert.ok(frozen.every(w=>w.frozen_at&&w.frozen_quote_revision===f.quoteRevision));
 // No endpoint de recotización por trabajo: segundo intento sigue cotización de orden que incluye el trabajo sinUP.
});
test('S-23/R194: cancelación antesUP conserva historia1300 y economía sin importe/saldo',async()=>{
 const f=await create({count:1,price:'1300.00'});await accept(f);
 await owner.query(`INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes)VALUES($1,$2,'motivos_cancelacion','sonda-s23','Cancelación SINTÉTICA S23','{"exige_orden_relacionada":false}')ON CONFLICT(laboratory_id,catalog_key,code)DO NOTHING`,[config.labId,randomUUID()]);
 const state=await dto(f.id),r=await post(`/api/v1/captura/ordenes/${f.id}/cancelacion`,{context_id:context,expected_revision:state.admin_revision,reason_code:'sonda-s23',reason_text:'Cancelación SINTÉTICA antes de producción'});assert.equal(r.status,200,JSON.stringify(r.body));
 const quotes=(await owner.query('SELECT total::text FROM order_quotes WHERE laboratory_id=$1 AND order_id=$2 ORDER BY quote_revision',[config.labId,f.id])).rows;assert.deepEqual(quotes,[{total:'1300.00'}]);
 const detail=await http.raw(admin,{url:`/api/v1/tablero/ordenes/${f.id}`,headers:{'x-order-context':context}});assert.equal(detail.status,200,JSON.stringify(detail.body));assert.equal(detail.body.economy.visible,true);assert.equal(detail.body.economy.amount,null);assert.equal(detail.body.economy.balance,null);
 assert.equal((await owner.query('SELECT count(*)::int n FROM charges WHERE laboratory_id=$1 AND order_id=$2',[config.labId,f.id])).rows[0].n,0);
});
async function deliverActual(f){
 const technician=await sesion('tecnico'),quality=await sesion('calidad');let unit;
 for(let i=0;i<25;i++){
  unit=(await owner.query(`SELECT pu.id,pu.revision::text,s.kind AS station_kind FROM production_units pu LEFT JOIN stations s ON(s.laboratory_id,s.id)=(pu.laboratory_id,pu.station_id)WHERE pu.laboratory_id=$1 AND pu.order_id=$2`,[config.labId,f.id])).rows[0];assert.ok(unit);
  if(unit.station_kind==='calidad')break;
  const r=await http.post(technician,`/api/v1/produccion/unidades/${unit.id}/avance`,{expected_revision:unit.revision});assert.equal(r.status,200,JSON.stringify(r.body));
 }
 assert.equal(unit.station_kind,'calidad','Ruta publicada debe alcanzar calidad, sin cambiar status porSQL');
 const checklists=await http.get(quality,'/api/v1/calidad/checklists');assert.equal(checklists.status,200);const checklist=checklists.body.items[0];assert.ok(checklist);
 const results=checklist.items.map(i=>({item_id:i.id,...(i.type==='check'?{checked:true}:{value:'ok'})}));
 const inspected=await http.post(quality,`/api/v1/calidad/unidades/${unit.id}/inspeccion`,{expected_revision:unit.revision,checklist_id:checklist.id,checklist_version:checklist.current_version,results,outcome:'aprobada',materials_justification:'Sin materiales pendientes en concepto SINTÉTICO sin material'});assert.equal(inspected.status,200,JSON.stringify(inspected.body));assert.equal(inspected.body.status,'lista');
 const delivered=await http.post(admin,`/api/v1/tablero/ordenes/${f.id}/entrega`,{received_by:'Recepción SINTÉTICA S22'});assert.equal(delivered.status,200,JSON.stringify(delivered.body));
 assert.equal((await owner.query('SELECT status FROM production_units WHERE laboratory_id=$1 AND id=$2',[config.labId,unit.id])).rows[0].status,'entregada');
}
test('S-22/R203: repetición de trabajo realmente entregado sin catálogo de motivos bloquea409',async()=>{
 const f=await create({count:1});await accept(f);const request=await incorporation(f),inc=await post(request.path,request.body);assert.equal(inc.status,200,JSON.stringify(inc.body));await deliverActual(f);
 const source=await dto(f.id),original=source.works[0],clientWork=randomUUID();const capture={...f.capture,works:f.capture.works.map(w=>({...w,client_work_key:clientWork,lines:w.lines.map(l=>({...l,line_key:randomUUID()}))}))};
 const active=(await owner.query("SELECT id FROM tech_catalog_items WHERE laboratory_id=$1 AND catalog_key='motivos_repeticion'AND active",[config.labId])).rows.map(r=>r.id);
 try{
  await owner.query('UPDATE tech_catalog_items SET active=false WHERE laboratory_id=$1 AND id=ANY($2::uuid[])',[config.labId,active]);
  const before=(await owner.query('SELECT count(*)::int n FROM orders WHERE laboratory_id=$1',[config.labId])).rows[0].n;
  const r=await post(`/api/v1/captura/ordenes/${f.id}/repeticiones`,{capture,original_order_revision:source.revision,reason_code:'sin-motivo-sintetico',work_mappings:[{original_work_id:original.work_id,client_work_key:clientWork}]});assert.equal(r.status,409,JSON.stringify(r.body));assert.equal(r.body.code,'CONFIGURACION_PENDIENTE');
  assert.equal((await owner.query('SELECT count(*)::int n FROM orders WHERE laboratory_id=$1',[config.labId])).rows[0].n,before);
  assert.equal((await owner.query('SELECT count(*)::int n FROM order_repetitions WHERE laboratory_id=$1 AND original_order_id=$2',[config.labId,f.id])).rows[0].n,0);
 }finally{await owner.query('UPDATE tech_catalog_items SET active=true WHERE laboratory_id=$1 AND id=ANY($2::uuid[])',[config.labId,active]);}
});
