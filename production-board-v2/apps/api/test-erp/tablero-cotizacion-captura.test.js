import{before,after,test}from'node:test';import assert from'node:assert/strict';import{randomUUID}from'node:crypto';
import{nuevaApp,cliente,sesion,owner,config,USERS}from'./helpers.js';
import{instalarCalendarioSintetico}from'./captura-configuracion-fixture.js';
import{prepararContextoSondas,conceptoSonda,definicionSonda,lineaSonda,trabajoSonda,cuerpoSonda,cotizarSonda}from'./captura-paridad-clinica-builder.mjs';
// Revisión en el tablero de una orden de Captura (captura-v1) con extras. Todo SINTÉTICO. El tablero cotizaba un concepto por
// trabajo y dejaba fuera los extras (corona 2,400 + impresión 350 + escaneo 250 se veía como 2,400); ahora la cotiza el motor
// de Captura. Aprobarla o devolverla desde el tablero lo prohíbe la base (capture_guard_review): antes terminaba en 503.
let app,http,admin,env,corona,impresion,escaneo;
before(async()=>{
 app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');env=await prepararContextoSondas(http,admin);
 await instalarCalendarioSintetico(owner,config.labId,USERS.admin);
 const revision=(await owner.query("SELECT (coalesce(max(revision),0)+1)::text AS revision FROM settings_versions WHERE laboratory_id=$1 AND scope='ordenes.duplicados'",[config.labId])).rows[0].revision;
 const operation=randomUUID();
 await owner.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash,status,http_status,result)VALUES($1,$2,$3,'guardarConfiguracion','TABLERO-CAPTURA-SINTETICO','confirmed',200,'{}')",[config.labId,USERS.admin,operation]);
 await owner.query("INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason)VALUES($1,'ordenes.duplicados',$2,$3,$4,$5,'Ventana SINTÉTICA')",[config.labId,revision,{valor:72,unidad:'horas'},USERS.admin,operation]);
 await owner.query("INSERT INTO settings_current(laboratory_id,scope,revision)VALUES($1,$2,$3)ON CONFLICT(laboratory_id,scope)DO UPDATE SET revision=excluded.revision",[config.labId,'ordenes.duplicados',revision]);
 corona=await conceptoSonda(env,definicionSonda({display_name:'Corona tablero SINTÉTICA',charge_unit:'pieza',roles:[{role:'unidad',admits_normal:true,admits_ausente:false,admits_implante:false}]}),{prices:{unico:'2400.00'}});
 const extra=(display_name,prices)=>conceptoSonda(env,definicionSonda({display_name,concept_class:'extra',charge_unit:'cantidad',restoration_kind:'no_aplica',material_mode:'no_aplica',roles:[]}),{prices});
 impresion=await extra('Impresión de modelo SINTÉTICA',{unico:'350.00'});escaneo=await extra('Escaneo SINTÉTICO',{unico:'250.00'});
});
after(async()=>{await app?.close();await owner.end();});
// Alta directa como laboratorio («Registrar orden»): la orden queda en revisión, como OT-0037 en el portal.
async function ordenConExtras(extras){
 const work={...trabajoSonda(corona,lineaSonda(corona,{arch:'superior',teeth:[{tooth:11,role:'unidad'}]})),selected_type:'fija'};
 extras.forEach((item,i)=>work.lines.push(lineaSonda(item,{line_no:i+2,quantity:'1'})));
 const prep=await env.post('/api/v1/captura/preparaciones',{context_id:env.context,customer_id:env.customer_id,requesting_dentist_id:env.dentist_id});
 assert.equal(prep.status,201,JSON.stringify(prep.body));
 const link=await env.post(`/api/v1/captura/preparaciones/${prep.body.preparation_id}/escaneos`,{context_id:env.context,url:`https://example.org/tablero/${randomUUID()}`,additional:false,replaces_link_id:null});
 assert.equal(link.status,201,JSON.stringify(link.body));
 const r=await env.post('/api/v1/captura/ordenes/alta-directa',{...cuerpoSonda(env,[work]),preparation_id:prep.body.preparation_id,attachment_ids:[],scan_link_ids:[link.body.link_id],action:'registrar'});
 assert.equal(r.status,201,JSON.stringify(r.body));return r.body.order_id;
}
const cotizacionTablero=async id=>{const r=await http.get(admin,`/api/v1/tablero/ordenes/${id}/cotizacion`);assert.equal(r.status,200,JSON.stringify(r.body));return r.body;};
const admin_=async id=>(await owner.query('SELECT review_status,amount::text,approved_at,revision::text FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[config.labId,id])).rows[0];

test('Tablero: la cotización de una orden de Captura suma sus extras (2,400 + 350 + 250 = 3,000), igual que la de Captura',async()=>{
 const id=await ordenConExtras([impresion,escaneo]);
 const t=await cotizacionTablero(id);
 assert.equal(t.capture_schema,'captura-v1');assert.equal(t.review_status,'en_revision');
 assert.deepEqual(t.pricing.lines.map(l=>[l.display_name,l.line_kind,l.quantity,l.unit_price,l.line_amount]),[
  ['Corona tablero SINTÉTICA','concepto','1','2400.00','2400.00'],['Impresión de modelo SINTÉTICA','concepto','1','350.00','350.00'],['Escaneo SINTÉTICO','concepto','1','250.00','250.00']]);
 assert.equal(t.pricing.total,'3000.00');assert.deepEqual(t.pricing.missing_prices,[]);assert.equal(t.manual_amount_allowed,false);
 // La misma orden cotizada y guardada por Captura da el mismo total.
 assert.equal((await cotizarSonda(env,id)).total,'3000.00');
});

test('Tablero: un extra sin precio deja la cotización sin total y lo nombra; no ofrece importe manual',async()=>{
 const sinPrecio=await conceptoSonda(env,definicionSonda({display_name:'Extra sin precio SINTÉTICO',concept_class:'extra',charge_unit:'cantidad',restoration_kind:'no_aplica',material_mode:'no_aplica',roles:[]}));
 const t=await cotizacionTablero(await ordenConExtras([impresion,sinPrecio]));
 assert.equal(t.pricing.total,null);
 assert.deepEqual(t.pricing.missing_prices.map(m=>[m.display_name,m.position]),[['Extra sin precio SINTÉTICO',1]]);
 assert.equal(t.manual_amount_allowed,false);
});

test('Tablero: aprobar o devolver una orden de Captura responde 409 REVISION_EN_CAPTURA sin cambiar la orden',async()=>{
 const id=await ordenConExtras([impresion]);
 const t=await cotizacionTablero(id),antes=await admin_(id);
 const a=await http.post(admin,`/api/v1/tablero/ordenes/${id}/aprobacion`,{expected_revision:t.revision,priority:'normal',committed_due_date:t.suggested_committed_due_date??'2030-01-10',incorporar:false});
 assert.equal(a.status,409,JSON.stringify(a.body));assert.equal(a.body.code,'REVISION_EN_CAPTURA');
 const d=await http.post(admin,`/api/v1/tablero/ordenes/${id}/revision`,{expected_revision:t.revision,observations:'Corregir SINTÉTICO'});
 assert.equal(d.status,409,JSON.stringify(d.body));assert.equal(d.body.code,'REVISION_EN_CAPTURA');
 assert.deepEqual(await admin_(id),antes);
});

// Hallazgos 7 y 8 de la revisión de coordinador (2026-11-12): la ficha de Órdenes cancelaba e incorporaba órdenes de Captura por
// el tablero y la base respondía 503 («cancellation history required», «operación no reservada»). Ahora dice dónde se hace.
test('Tablero: incorporar o cancelar una orden de Captura responde 409 ACCION_EN_CAPTURA sin cambiar la orden',async()=>{
 const id=await ordenConExtras([impresion]);
 const t=await cotizacionTablero(id),antes=await admin_(id);
 const i=await http.post(admin,`/api/v1/tablero/ordenes/${id}/incorporacion`,{expected_revision:t.revision});
 assert.equal(i.status,409,JSON.stringify(i.body));assert.equal(i.body.code,'ACCION_EN_CAPTURA');
 const c=await http.post(admin,`/api/v1/tablero/ordenes/${id}/cancelacion`,{expected_revision:t.revision,reason:'Cancelar SINTÉTICO'});
 assert.equal(c.status,409,JSON.stringify(c.body));assert.equal(c.body.code,'ACCION_EN_CAPTURA');
 assert.deepEqual(await admin_(id),antes);
});
