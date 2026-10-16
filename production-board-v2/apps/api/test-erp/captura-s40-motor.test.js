import{before,after,test}from'node:test';import assert from'node:assert/strict';import{randomUUID}from'node:crypto';
import{nuevaApp,cliente,sesion,owner,config,USERS}from'./helpers.js';
import{prepararContextoSondas,lineaSonda,trabajoSonda,cuerpoSonda,crearSonda,cotizarSonda,definicionSonda,conceptoSonda}from'./captura-paridad-clinica-builder.mjs';
import{capturarConfiguracion,restaurarConfiguracion,instalarCalendarioSintetico}from'./captura-configuracion-fixture.js';
import{cotizarCaptura}from'../src/dominio/captura-cotizacion.js';
import{textoPrecioCeroSinDeclarar}from'../../../shared/captura-textos-cotizacion.mjs';
import{mensajePrecioPapelPendiente}from'../../../shared/captura-cobro.mjs';
// S40-T3 · CA-103 (V-081: precio $0 sin «sin cargo») y CA-067/CA-100 (V-092: papel de puente sin precio). Datos SINTÉTICOS.
let app,http,admin,env,previa;
const ALCANCES=['clientes.estados','finanzas.credito','ordenes.duplicados'];
async function configurarAceptacion(){
 const c=await owner.connect();try{await c.query('BEGIN');
 const status=(await c.query('SELECT status FROM customer_profiles WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,env.customer_id])).rows[0].status,op=randomUUID();
 await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash)VALUES($1,$2,$3,'guardarConfiguracion','s40t3-SINTETICO')",[config.labId,USERS.admin,op]);
 for(const[scope,patch]of[['ordenes.duplicados',{valor:24,unidad:'horas'}],['finanzas.credito',{bloquear_con_vencido:false,dias_credito_default:30}],['clientes.estados',{[status]:{bloquea_aprobacion:false,descripcion:'Estado SINTÉTICO'}}]]){
  const cur=(await c.query('SELECT v.payload FROM settings_current s JOIN settings_versions v ON(v.laboratory_id,v.scope,v.revision)=(s.laboratory_id,s.scope,s.revision)WHERE s.laboratory_id=$1 AND s.scope=$2',[config.labId,scope])).rows[0]?.payload??{};
  const rev=(await c.query('SELECT(coalesce(max(revision),0)+1)::text AS revision FROM settings_versions WHERE laboratory_id=$1 AND scope=$2',[config.labId,scope])).rows[0].revision;
  await c.query('INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason)VALUES($1,$2,$3,$4,$5,$6,$7)',[config.labId,scope,rev,JSON.stringify({...cur,...patch}),USERS.admin,op,'Ensayo SINTÉTICO S28']);
  await c.query('INSERT INTO settings_current(laboratory_id,scope,revision)VALUES($1,$2,$3)ON CONFLICT(laboratory_id,scope)DO UPDATE SET revision=excluded.revision',[config.labId,scope,rev]);
 }
 await c.query("UPDATE operations SET status='confirmed',http_status=200,result='{}'WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3",[config.labId,USERS.admin,op]);await c.query('COMMIT');
 }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
}
const base='/api/v1/captura/ordenes';
const role=(name,normal=false,absent=false)=>({role:name,admits_normal:normal,admits_ausente:absent,admits_implante:false});
before(async()=>{previa=await capturarConfiguracion(owner,config.labId,[...ALCANCES,'laboratorio.calendario']);await instalarCalendarioSintetico(owner,config.labId,USERS.admin);app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');env=await prepararContextoSondas(http,admin);await configurarAceptacion();});
after(async()=>{try{await restaurarConfiguracion(owner,config.labId,USERS.admin,previa??[]);}finally{await app?.close();await owner.end();}});
async function enviar(id){
 const scan=await env.post(`${base}/${id}/escaneos`,{context_id:env.context,url:'https://example.com/s40t3-sintetica',replaces_link_id:null});assert.equal(scan.status,201,JSON.stringify(scan.body));
 const state=await env.dto(id),ids=(await owner.query('SELECT id FROM order_scan_links WHERE laboratory_id=$1 AND order_id=$2 AND withdrawn_at IS NULL',[config.labId,id])).rows.map(r=>r.id);
 const sent=await env.post(`${base}/${id}/enviar`,{context_id:env.context,expected_revision:state.revision,attachment_ids:[],scan_link_ids:ids});assert.equal(sent.status,200,JSON.stringify(sent.body));
}
async function aceptar(who,id,quoteRevision,context=env.context){
 const d=await env.dto(id),day=(await owner.query("SELECT ((clock_timestamp() AT TIME ZONE $1)::date+7)::text d",[config.laboratoryTimezone])).rows[0].d;
 return http.post(who,`${base}/${id}/aceptacion`,{context_id:context,expected_revision:d.admin_revision,expected_order_revision:d.revision,quote_revision:quoteRevision,priority:'normal',site_id:null,observations:null,
  commitments:d.works.map(w=>({work_id:w.work_id,committed_due_date:day,requested_due_date_response:null,reason_code:'otro',reason:'Compromiso SINTÉTICO'}))},{headers:{'x-order-context':context}});
}
const faltantes=body=>body.acceptance_errors.filter(x=>x.code==='PRECIOS_PENDIENTES').map(x=>x.message);
test('CA-103 / V-081 (motor): precio $0 sin declarar «sin cargo» es sin precio, nombra el concepto con el texto literal y no suma $0',async()=>{
  const l={id:'l1',concepto_id:'c1',nombre:'Corona SINTÉTICA',concepto_revision:'1',clase:'principal',unidad:'pieza',cantidad:'1',precio_lista:'0.00',precio_especial:null,sin_cargo:false,referencias:{lista_id:'lista',lista_revision:'1'}};
  const entrada=()=>({politicas:{precios:{precio_por_segmento:true,revision:'1'},descuento_dentista:{activo:false,aplica_sobre_precio_especial:false,tope_pct:'100',revision:'1'}},
    dentista:{id:'d1',descuento_pct:null},segmento:null,trabajos:[{id:'w1',revision:'1',tipo:'fija',urgente:false,urgencia_pct:null,lineas:[{...l}]}]});
  const r=await cotizarCaptura(owner,entrada());
  assert.equal(r.estado,'sin_cotizar');assert.equal(r.total,null);assert.equal(r.trabajos[0].lineas[0].estado,'sin_precio');
  assert.equal(r.pendientes[0].codigo,'PRECIOS_PENDIENTES');assert.equal(r.pendientes[0].mensaje,textoPrecioCeroSinDeclarar({concepto:'Corona SINTÉTICA'}));
  assert.equal(r.trabajos[0].lineas[0].precio_cero_sin_declarar,true);
  // Sin precio (no $0) no es V-081; con «sin cargo» declarado suma 0 a propósito.
  const sin=entrada();sin.trabajos[0].lineas[0].precio_lista=null;const rs=await cotizarCaptura(owner,sin);
  assert.equal(rs.pendientes[0].mensaje,undefined);assert.equal(rs.trabajos[0].lineas[0].precio_cero_sin_declarar,undefined);
  const dec=entrada();Object.assign(dec.trabajos[0].lineas[0],{sin_cargo:true,motivo_sin_cargo:'Cortesía SINTÉTICA'});
  assert.equal((await cotizarCaptura(owner,dec)).total,'0.00');
});
test('CA-067 / CA-100 / V-092 (aceptación): puente por papel sin precio de póntico da el texto literal',async()=>{
  const roles=[role('pilar_puente',true),role('pontico',true,true)];
  const nombre='Puente por papel S40T3 SINTÉTICO';
  const puente=await conceptoSonda(env,definicionSonda({display_name:nombre,charge_unit:'papel_puente',roles}),{prices:{pilar_puente:'450.00'}});
  const teeth=[{tooth:35,role:'pilar_puente',mouth_order:1},{tooth:36,role:'pontico',mouth_order:2},{tooth:37,role:'pilar_puente',mouth_order:3}];
  const made=await crearSonda(env,cuerpoSonda(env,[trabajoSonda(puente,lineaSonda(puente,{arch:'inferior',teeth,connectors:[{tooth_a:35,tooth_b:36},{tooth_a:36,tooth_b:37}]}))],{states:[{tooth:36,state:'ausente'}]}));
  const quote=await cotizarSonda(env,made.order_id);assert.equal(quote.total,null);
  await enviar(made.order_id);
  const r=await aceptar(admin,made.order_id,quote.quote_revision);assert.equal(r.status,409,JSON.stringify(r.body));
  assert.deepEqual(faltantes(r.body),[mensajePrecioPapelPendiente(nombre,'pontico')]);
  assert.equal(faltantes(r.body)[0],`${nombre} cobra un precio por papel y no tiene precio de póntico.`);
  assert.ok(!r.body.acceptance_errors.some(x=>/no tienen precio|falta el precio/.test(x.message)));
});
