import test,{before,after}from'node:test';import assert from'node:assert/strict';import{owner,config,nuevaApp,cliente,sesion}from'./helpers.js';import{ordenConMaterial,entregarPorLogistica}from'./entrega-por-logistica.js';import{prepararParidad70}from'./captura-paridad-clinica-api-70-fixture.mjs';import{casosReferencia,matriz70,esperadoCaso}from'./captura-paridad-clinica-api-70-casos.mjs';import{ESTADOS_ORDEN_CAPTURA}from'../../../shared/captura-estados.mjs';
let app,http,admin,portal,fixture,technician,quality,checklist;before(async()=>{app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');portal=await sesion('logistica');fixture=await prepararParidad70(http,admin,portal);});after(async()=>{await app?.close();await owner.end();});
const sorted=values=>values.map(t=>({tooth:t.tooth,role:t.role,mouth_order:t.mouth_order??null,replacement_material_item_id:t.replacement_material_item_id??null,replacement_material_item_version:t.replacement_material_item_version==null?null:String(t.replacement_material_item_version)})).sort((a,b)=>a.tooth-b.tooth);
const compareGraph=(body,dto,mapping)=>{assert.equal(dto.header.instructions??null,body.header.instructions??null);assert.equal(dto.works.length,body.works.length);assert.deepEqual(dto.tooth_states.map(t=>({tooth:t.tooth,state:t.state})).sort((a,b)=>a.tooth-b.tooth),body.tooth_states.map(t=>({tooth:t.tooth,state:t.state})).sort((a,b)=>a.tooth-b.tooth));assert.deepEqual(dto.sent_items.map(i=>i.kind==='otro'?{kind:i.kind,other_text:i.other_text}:{kind:i.kind,item_code:i.item_code}),body.sent_items);for(const w of body.works){const map=mapping.find(m=>m.client_work_key===w.client_work_key);assert.ok(map);const saved=dto.works.find(s=>s.work_id===map.work_id);assert.ok(saved);assert.equal(saved.catalog_item_id,w.catalog_item_id);assert.equal(saved.catalog_item_version,w.catalog_item_version);assert.deepEqual(saved.details,w.details);assert.equal(saved.urgent,w.urgent);assert.equal(saved.lines.length,w.lines.length);for(const l of w.lines){const actual=saved.lines.find(n=>n.line_key===l.line_key);assert.ok(actual);assert.equal(actual.catalog_item_id,l.catalog_item_id);if(l.arch!==null)assert.equal(actual.arch,l.arch);assert.equal(actual.restoration_kind??null,l.restoration_kind??null);assert.equal(actual.material_item_id??null,l.material_item_id??null);assert.deepEqual(sorted(actual.teeth),sorted(l.teeth));assert.deepEqual([...actual.connectors].sort((a,b)=>a.tooth_a-b.tooth_a||a.tooth_b-b.tooth_b),[...l.connectors].sort((a,b)=>a.tooth_a-b.tooth_a||a.tooth_b-b.tooth_b));}if(w.planned_proofs)assert.deepEqual(saved.planned_proofs.map(p=>p.proof_code),w.planned_proofs.map(p=>p.proof_code));}};
async function avanzarHastaLista(unitId,casoId){
 technician??=await sesion('tecnico');quality??=await sesion('calidad');
 if(!checklist){const response=await http.get(quality,'/api/v1/calidad/checklists');assert.equal(response.status,200,JSON.stringify(response.body));checklist=response.body.items[0];assert.ok(checklist);}
 let inspected=false;
 for(let step=0;step<25;step++){
  const unit=(await owner.query(`SELECT pu.status,pu.revision::text,s.kind AS station_kind FROM production_units pu JOIN stations s ON(s.laboratory_id,s.id)=(pu.laboratory_id,pu.station_id)WHERE pu.laboratory_id=$1 AND pu.id=$2`,[config.labId,unitId])).rows[0];assert.ok(unit,`${casoId}: falta UP`);
  if(unit.status==='lista')return;
  if(unit.station_kind==='calidad'&&!inspected){
   const results=checklist.items.map(i=>({item_id:i.id,...(i.type==='check'?{checked:true}:{value:'ok'})}));
   const response=await http.post(quality,`/api/v1/calidad/unidades/${unitId}/inspeccion`,{expected_revision:unit.revision,checklist_id:checklist.id,checklist_version:checklist.current_version,results,outcome:'aprobada',materials_justification:'Materiales del ejemplo CA180 SINTÉTICO sin receta de Inventarios'});
   assert.equal(response.status,200,`${casoId}: ${JSON.stringify(response.body)}`);inspected=true;continue;
  }
  let response=await http.post(technician,`/api/v1/produccion/unidades/${unitId}/avance`,{expected_revision:unit.revision});
  if(response.status===422&&response.body?.code==='AVISO_SIN_MOTIVO')response=await http.post(technician,`/api/v1/produccion/unidades/${unitId}/avance`,{expected_revision:unit.revision,motivo_pruebas:'Continuar con prueba del ejemplo CA180 SINTÉTICO abierta'});
  assert.equal(response.status,200,`${casoId}: ${JSON.stringify(response.body)}`);
 }
 assert.fail(`${casoId}: la ruta no llegó a Entrega en 25 pasos`);
}
async function assertAudiencias(env,id,estado){const lab=await env.dto(id),portal=await env.portalDto(id);assert.equal(lab.cycle.status,estado);assert.equal(portal.cycle.status,estado);assert.equal(lab.cycle.status_label,ESTADOS_ORDEN_CAPTURA[estado].lab);assert.equal(portal.cycle.status_label,ESTADOS_ORDEN_CAPTURA[estado].portal);for(const label of[lab.cycle.status_label,portal.cycle.status_label])assert.doesNotMatch(label,/^(?:Aprobada|Pendiente)$/i);}
test('CA000 fuente clínica: los 56 casos vigentes (70 menos 14 de guardas, ortodoncia y servicios), 59 trabajos de§7.10, dos fuentes incompletas declaradas sin inventarlas',()=>{assert.equal(matriz70.length,56);assert.equal(new Set(matriz70.map(c=>c.id)).size,56);assert.equal(matriz70.reduce((n,c)=>n+c.plan.works.length,0),59);assert.deepEqual(matriz70.filter(c=>c.plan.missing.length).map(c=>c.id),['CASO-021','CASO-022']);});
for(const caso of casosReferencia)test(`CA000/CA180 ${caso.id}: ${matriz70.find(c=>c.id===caso.id).plan.missing.length?'fuente clínica incompleta; rechazo explícito, final no acreditado':'cálculo y circuito hasta '+caso.estado_final}`,async()=>{
 const{env,body,plan}=await fixture.bodyFor(caso);
 if(plan.missing.some(m=>m.kind==='arcada_servicio')){const antes=(await owner.query('SELECT count(*)::int n FROM orders WHERE laboratory_id=$1',[config.labId])).rows[0].n,rechazada=await env.post('/api/v1/captura/ordenes',body);assert.equal(rechazada.status,422,JSON.stringify(rechazada.body));assert.equal(rechazada.body.code,'ARCADA_REQUERIDA');assert.match(rechazada.body.message,/^Elija las arcadas de «.+»: se cobra por arcada\.$/);assert.equal((await owner.query('SELECT count(*)::int n FROM orders WHERE laboratory_id=$1',[config.labId])).rows[0].n,antes);return;} // V-182: se rechaza al guardar, no al cotizar
 const created=await env.post('/api/v1/captura/ordenes',body);assert.equal(created.status,201,JSON.stringify(created.body));const id=created.body.order_id;let dto=await env.dto(id);compareGraph(body,dto,created.body.works);
 if(caso.urgente){assert.equal(caso.recargo_urgencia_pct,30,'CA000 el laboratorio fija30 según fuente');for(const w of dto.works){const set=await env.post(`/api/v1/captura/ordenes/${id}/urgencia`,{context_id:env.context,expected_revision:w.admin_revision,work_id:w.work_id,pct:String(caso.recargo_urgencia_pct),reason:'Porcentaje de urgencia explícito del ejemplo CA000'});assert.equal(set.status,200,JSON.stringify(set.body));}dto=await env.dto(id);}
 if(plan.missing.some(m=>m.kind==='arcada_servicio')){const rejected=await env.post(`/api/v1/captura/ordenes/${id}/cotizacion`,{context_id:env.context,expected_revision:dto.admin_revision,kind:'guardada',reason:null});assert.equal(rejected.status,422,JSON.stringify(rejected.body));assert.equal(rejected.body.code,'ARCADA_REQUERIDA');assert.equal((await owner.query('SELECT count(*)::int n FROM order_quotes WHERE laboratory_id=$1 AND order_id=$2',[config.labId,id])).rows[0].n,0);return;}
 if(plan.missing.some(m=>m.kind==='motivo_descuento')){const discount=caso.trabajo.descuentos_por_linea[0],i=plan.works.findIndex(w=>w.code===discount.concepto.codigo||w.material===discount.concepto.codigo);assert.ok(i>=0);const material=plan.works[i].material===discount.concepto.codigo,line=body.works[i].lines[0],priceKey=plan.works[i].type==='removible'?dto.works.find(w=>w.work_id===created.body.works[i].work_id).lines[0].cell_extension+'-'+dto.works.find(w=>w.work_id===created.body.works[i].work_id).lines[0].cell_from_pieces:'unico';const rejected=await env.post(`/api/v1/captura/ordenes/${id}/comercial`,{context_id:env.context,expected_revision:'0',work_line_key:line.line_key,line_kind:material?'material':'concepto',price_key:priceKey,action:'descuento',pct:discount.porcentaje!==undefined?String(discount.porcentaje):null,amount:discount.monto!==undefined?`${discount.monto}.00`:null,reason_code:'otro',reason:null});assert.equal(rejected.status,422,JSON.stringify(rejected.body));assert.equal(rejected.body.code,'MOTIVO_REQUERIDO');assert.equal((await owner.query('SELECT count(*)::int n FROM capture_commercial_versions WHERE laboratory_id=$1 AND order_id=$2',[config.labId,id])).rows[0].n,0);return;}
 const quote=await env.post(`/api/v1/captura/ordenes/${id}/cotizacion`,{context_id:env.context,expected_revision:dto.admin_revision,kind:'guardada',reason:null});assert.equal(quote.status,201,JSON.stringify(quote.body));assert.equal(quote.body.estado,'cotizada');const summary=(await owner.query('SELECT coalesce(sum(subtotal),0)::numeric(14,2)::text AS subtotal,coalesce(sum(urgency_amount),0)::numeric(14,2)::text AS recargo FROM order_quote_works WHERE laboratory_id=$1 AND order_id=$2 AND quote_revision=$3',[config.labId,id,quote.body.quote_revision])).rows[0];for(const key of['subtotal','recargo'])assert.equal(summary[key],esperadoCaso(caso)[key],`${caso.id} ${key}`);assert.equal(quote.body.total,esperadoCaso(caso).total,`${caso.id} total`);
 const scanIds=[];if(!body.sent_items.length){const scan=await env.post(`/api/v1/captura/ordenes/${id}/escaneos`,{context_id:env.context,url:'https://example.com/ca000-synthetic-send-evidence',replaces_link_id:null});assert.equal(scan.status,201,JSON.stringify(scan.body));scanIds.push(scan.body.link_id);}
 dto=await env.dto(id);const sent=await env.post(`/api/v1/captura/ordenes/${id}/enviar`,{context_id:env.context,expected_revision:dto.revision,attachment_ids:[],scan_link_ids:scanIds});assert.equal(sent.status,200,JSON.stringify(sent.body));let after=await env.dto(id);assert.equal(after.order_id,id);compareGraph(body,after,created.body.works);assert.equal((await owner.query('SELECT count(*)::int n FROM orders WHERE laboratory_id=$1 AND id=$2',[config.labId,id])).rows[0].n,1);assert.equal((await owner.query('SELECT count(*)::int n FROM production_units WHERE laboratory_id=$1 AND order_id=$2',[config.labId,id])).rows[0].n,0);
 // CA180: los seis en revisión terminan aquí; otros con fuente clínica completa
 // avanzan por los comandos reales de aceptación e incorporación.
 assert.equal(after.cycle.status,'en_revision');assert.equal(after.cycle.status_label,'Por aceptar');
 if(caso.estado_final==='en_revision'){await assertAudiencias(env,id,'en_revision');return;}
 if(['pendiente','en_proceso','terminada','entregada','cancelada'].includes(caso.estado_final)){
  const date=(await owner.query("SELECT ((clock_timestamp() AT TIME ZONE $1)::date+7)::text AS date",[config.laboratoryTimezone])).rows[0].date;
  const accepted=await env.post(`/api/v1/captura/ordenes/${id}/aceptacion`,{context_id:env.context,expected_revision:after.admin_revision,expected_order_revision:after.revision,quote_revision:quote.body.quote_revision,priority:'normal',site_id:null,observations:null,commitments:after.works.map(w=>({work_id:w.work_id,committed_due_date:date,requested_due_date_response:null,reason_code:'otro',reason:'Fecha manual SINTÉTICA sin recepción'}))});
  assert.equal(accepted.status,200,JSON.stringify(accepted.body));after=await env.dto(id);
  assert.equal(after.cycle.status,'aceptada',caso.id);assert.equal(after.cycle.status_label,'Aceptada · por pasar a producción');
  assert.ok(after.works.every(w=>w.status==='aceptado'&&w.committed_due_date===date));
  assert.equal((await owner.query('SELECT count(*)::int n FROM production_units WHERE laboratory_id=$1 AND order_id=$2',[config.labId,id])).rows[0].n,0);
  if(caso.estado_final==='pendiente'){await assertAudiencias(env,id,'aceptada');return;}
  if(caso.estado_final==='cancelada'){
   await owner.query(`INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes)VALUES($1,gen_random_uuid(),'motivos_cancelacion','ca180-fuente','Cancelación SINTÉTICA CA180','{"exige_orden_relacionada":false}')ON CONFLICT(laboratory_id,catalog_key,code)DO NOTHING`,[config.labId]);
   const cancelled=await env.post(`/api/v1/captura/ordenes/${id}/cancelacion`,{context_id:env.context,expected_revision:after.admin_revision,reason_code:'ca180-fuente',reason_text:'Estado final cancelada de la fuente CA180 SINTÉTICA'});
   assert.equal(cancelled.status,200,JSON.stringify(cancelled.body));after=await env.dto(id);
   assert.equal(after.cycle.status,'cancelada');assert.equal(after.cycle.status_label,'Cancelada');
   assert.equal((await owner.query('SELECT count(*)::int n FROM charges WHERE laboratory_id=$1 AND order_id=$2',[config.labId,id])).rows[0].n,0);
   assert.equal((await owner.query('SELECT total::text FROM order_quotes WHERE laboratory_id=$1 AND order_id=$2 ORDER BY quote_revision DESC LIMIT 1',[config.labId,id])).rows[0].total,esperadoCaso(caso).total);
   await assertAudiencias(env,id,'cancelada');
   return;
  }
  const inc=await env.post(`/api/v1/captura/ordenes/${id}/incorporacion`,{context_id:env.context,expected_revision:after.admin_revision,expected_order_revision:after.revision,quote_revision:quote.body.quote_revision,work_ids:null});
  assert.equal(inc.status,200,JSON.stringify(inc.body));assert.equal(inc.body.units.length,after.works.length,caso.id);
  after=await env.dto(id);assert.equal(after.cycle.status,'en_produccion',caso.id);
  assert.ok(after.works.every(w=>w.status==='en_produccion'));
  if(['terminada','entregada'].includes(caso.estado_final)){
   for(const unit of inc.body.units)await avanzarHastaLista(unit.unit_id,caso.id);
   after=await env.dto(id);assert.equal(after.cycle.status,'terminada',caso.id);assert.ok(after.works.every(w=>w.status==='terminado'));
   if(caso.estado_final==='entregada'){
    // Decisión de David (2026-10-22): con material del dentista la orden se entrega por Logística (envío, resultado por pieza, ruta); sin material, por el tablero.
    let delivered;
    if(await ordenConMaterial(id))delivered=await entregarPorLogistica(http,portal,id,{recibe:'Recepción CA180 SINTÉTICA'});
    else{
     delivered=await http.post(admin,`/api/v1/tablero/ordenes/${id}/entrega`,{received_by:'Recepción CA180 SINTÉTICA'});
     if(delivered.status===422&&delivered.body?.code==='AVISO_SIN_MOTIVO')delivered=await http.post(admin,`/api/v1/tablero/ordenes/${id}/entrega`,{received_by:'Recepción CA180 SINTÉTICA',motivo_pruebas:'Entregar con prueba del ejemplo CA180 SINTÉTICO abierta'});
    }
    assert.equal(delivered.status,200,`${caso.id}: ${JSON.stringify(delivered.body)}`);after=await env.dto(id);
    assert.equal(after.cycle.status,'entregada',caso.id);assert.equal(after.cycle.status_label,'Entregada');
    assert.ok(after.works.every(w=>w.status==='entregado'));
   }
  }
  await assertAudiencias(env,id,after.cycle.status);
 }
});
