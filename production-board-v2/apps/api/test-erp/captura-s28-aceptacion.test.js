import{before,after,test}from'node:test';import assert from'node:assert/strict';import{randomUUID}from'node:crypto';
import{nuevaApp,cliente,sesion,owner,config,USERS}from'./helpers.js';
import{prepararContextoSondas,lineaSonda,trabajoSonda,cuerpoSonda,crearSonda,cotizarSonda,parcialAcrilicaSonda}from'./captura-paridad-clinica-builder.mjs';
import{capturarConfiguracion,restaurarConfiguracion,instalarCalendarioSintetico}from'./captura-configuracion-fixture.js';
import{cotizarCaptura}from'../src/dominio/captura-cotizacion.js';
import{textoPreciosFaltantes,textoDescuentoLineaRetirado}from'../../../shared/captura-textos-cotizacion.mjs';
// S28-T3 · V-080 (aceptar con precio faltante, con y sin economía) y C5 (descuento retirado nombra la línea). Datos SINTÉTICOS.
let app,http,admin,sinEconomia,env,previa;
const ALCANCES=['clientes.estados','finanzas.credito','ordenes.duplicados'];
async function configurarAceptacion(){
 const c=await owner.connect();try{await c.query('BEGIN');
 const status=(await c.query('SELECT status FROM customer_profiles WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,env.customer_id])).rows[0].status,op=randomUUID();
 await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash)VALUES($1,$2,$3,'guardarConfiguracion','s28-SINTETICO')",[config.labId,USERS.admin,op]);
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
const rep=teeth=>teeth.map(tooth=>({tooth,role:'diente_repuesto'}));
const ausentes=teeth=>teeth.map(tooth=>({tooth,state:'ausente'}));
// Revisa y acepta, sin ordenes.economia ni finanzas.leer.
async function usuarioSinEconomia(){
 const uid=randomUUID(),rid=randomUUID();
 await owner.query('INSERT INTO users(laboratory_id,id,display_name)VALUES($1,$2,$3)',[config.labId,uid,'Acepta sin economía · SINTÉTICO']);
 await owner.query('INSERT INTO roles(laboratory_id,id,label)VALUES($1,$2,$3)',[config.labId,rid,`Acepta sin economía ${rid.slice(0,6)}`]);
 const perms=['ordenes.leer','ordenes.revisar'].map(permission=>({permission}));
 for(const{permission}of perms)await owner.query("INSERT INTO role_permissions(id,laboratory_id,role_id,permission,scope,dentist_id)VALUES($1,$2,$3,$4,'laboratorio',NULL)",[randomUUID(),config.labId,rid,permission]);
 await owner.query('INSERT INTO user_roles(laboratory_id,user_id,role_id)VALUES($1,$2,$3)',[config.labId,uid,rid]);
 return sesion(uid);
}
before(async()=>{previa=await capturarConfiguracion(owner,config.labId,[...ALCANCES,'laboratorio.calendario']);await instalarCalendarioSintetico(owner,config.labId,USERS.admin);app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');sinEconomia=await usuarioSinEconomia();env=await prepararContextoSondas(http,admin);await configurarAceptacion();});
after(async()=>{try{await restaurarConfiguracion(owner,config.labId,USERS.admin,previa??[]);}finally{await app?.close();await owner.end();}});
async function ordenSinPrecio(item,teeth=[14,15,16,17]){
 const made=await crearSonda(env,cuerpoSonda(env,[trabajoSonda(item,lineaSonda(item,{arch:'superior',teeth:rep(teeth)}))],{states:ausentes(teeth)}));
 return{id:made.order_id,quote:await cotizarSonda(env,made.order_id),nombre:'Parcial acrílica termocurable SINTÉTICA'};
}
async function enviar(id){
 const scan=await env.post(`${base}/${id}/escaneos`,{context_id:env.context,url:'https://example.com/s28-sintetica',replaces_link_id:null});assert.equal(scan.status,201,JSON.stringify(scan.body));
 const state=await env.dto(id),ids=(await owner.query('SELECT id FROM order_scan_links WHERE laboratory_id=$1 AND order_id=$2 AND withdrawn_at IS NULL',[config.labId,id])).rows.map(r=>r.id);
 const sent=await env.post(`${base}/${id}/enviar`,{context_id:env.context,expected_revision:state.revision,attachment_ids:[],scan_link_ids:ids});assert.equal(sent.status,200,JSON.stringify(sent.body));
}
async function contextoDe(who){
 const context=randomUUID(),customer=(await owner.query('SELECT customer_id FROM order_contexts WHERE laboratory_id=$1 AND id=$2',[config.labId,env.context])).rows[0].customer_id;
 await owner.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,capture_duty)VALUES($1,$2,$3,'lab_staff',$4,'reception')",[config.labId,context,who.user,customer]);
 for(const permission of['orders.read'])await owner.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[config.labId,context,permission]);
 return context;
}
async function aceptar(who,id,quoteRevision,context=env.context){
 const d=await env.dto(id),day=(await owner.query("SELECT ((clock_timestamp() AT TIME ZONE $1)::date+7)::text d",[config.laboratoryTimezone])).rows[0].d;
 return http.post(who,`${base}/${id}/aceptacion`,{context_id:context,expected_revision:d.admin_revision,expected_order_revision:d.revision,quote_revision:quoteRevision,priority:'normal',site_id:null,observations:null,
  commitments:d.works.map(w=>({work_id:w.work_id,committed_due_date:day,requested_due_date_response:null,reason_code:'otro',reason:'Compromiso SINTÉTICO'}))},{headers:{'x-order-context':context}});
}
test('V-080: aceptar con un precio faltante da el texto con economía y el de «avisa» sin ella; la orden no se acepta',async()=>{
 const item=await parcialAcrilicaSonda(env),o=await ordenSinPrecio(item);
 assert.equal(o.quote.total,null);await enviar(o.id);
 const con=await aceptar(admin,o.id,o.quote.quote_revision);assert.equal(con.status,409,JSON.stringify(con.body));assert.equal(con.body.code,'ACEPTACION_INCOMPLETA');
 const eCon=con.body.acceptance_errors.find(x=>/no tienen precio|falta el precio/.test(x.message));assert.ok(eCon,JSON.stringify(con.body));
 assert.equal(eCon.message,textoPreciosFaltantes({conceptos:[o.nombre],n:1,economia:true}));
 const sin=await aceptar(sinEconomia,o.id,o.quote.quote_revision,await contextoDe(sinEconomia));assert.equal(sin.status,409,JSON.stringify(sin.body));
 const eSin=sin.body.acceptance_errors.find(x=>/falta el precio/.test(x.message));assert.ok(eSin,JSON.stringify(sin.body));
 assert.equal(eSin.message,textoPreciosFaltantes({conceptos:[o.nombre],n:1,economia:false}));
 assert.doesNotMatch(eSin.message,/catálogo/);
 assert.equal((await owner.query("SELECT count(*)::int n FROM order_reviews WHERE laboratory_id=$1 AND order_id=$2 AND outcome='conforme'",[config.labId,o.id])).rows[0].n,0);
});
test('C5: el descuento heredado ya no se aplica y el aviso nombra la línea',async()=>{
 const l={id:'l1',concepto_id:'c1',nombre:'Corona de zirconio',concepto_revision:'1',clase:'principal',unidad:'pieza',cantidad:'1',precio_lista:'1400.00',precio_especial:null,sin_cargo:false,referencias:{lista_id:'lista',lista_revision:'1'},
  descuento_heredado:{objetivo:{id:'l1',concepto_id:'otro'},monto:'100.00',motivo:'Ensayo'}};
 const r=await cotizarCaptura(owner,{politicas:{precios:{revision:'1'}},
  dentista:{id:'d1'},segmento:null,trabajos:[{id:'w1',revision:'1',tipo:'fija',urgente:false,urgencia_pct:null,lineas:[l]}]});
 const w=(r.avisos??r.warnings??[]).find(x=>x.codigo==='DESCUENTO_RETIRADO');assert.ok(w,JSON.stringify(r));
 assert.equal(w.linea_id,'l1');assert.equal(w.mensaje,textoDescuentoLineaRetirado({linea:'Corona de zirconio'}));
 const li=r.trabajos[0].lineas[0];assert.equal(li.descuento,'0.00');assert.equal(li.descuento_aplicado,null);assert.equal(li.neto,'1400.00');
});
