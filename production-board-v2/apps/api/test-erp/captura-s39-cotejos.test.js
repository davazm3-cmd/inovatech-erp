import{before,after,test}from'node:test';import assert from'node:assert/strict';import{randomUUID}from'node:crypto';
import{nuevaApp,cliente,sesion,owner,config,USERS}from'./helpers.js';import{instalarCalendarioSintetico}from'./captura-configuracion-fixture.js';
import{prepararContextoSondas,conceptoSonda,definicionSonda,lineaSonda,trabajoSonda,cuerpoSonda,crearSonda,cotizarSonda}from'./captura-paridad-clinica-builder.mjs';
import{ordenBoca}from'../../../shared/captura-odontograma.mjs';
import{htmlHojaProduccion}from'../../web/src/components/captura/hojaProduccion.mjs';
// S39-T4: cotejo por API de CA-041, CA-043 y CA-094 (variante de conectores). Datos SINTÉTICOS; no cambia configuración global.
let app,http,admin,env;
before(async()=>{await instalarCalendarioSintetico(owner,config.labId,USERS.admin);app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');env=await prepararContextoSondas(http,admin);});
after(async()=>{await app?.close();await owner.end();});
const role=(name,normal=false,absent=false,implant=false)=>({role:name,admits_normal:normal,admits_ausente:absent,admits_implante:implant});
const nOrdenes=async()=>(await owner.query('SELECT count(*)::int n FROM orders WHERE laboratory_id=$1',[config.labId])).rows[0].n;
const rechazar=async(body,status,code,subcode=null)=>{const antes=await nOrdenes(),r=await env.post('/api/v1/captura/ordenes',body);assert.equal(r.status,status,JSON.stringify(r.body));assert.equal(r.body.code,code,JSON.stringify(r.body));if(subcode)assert.equal(r.body.subcode,subcode,JSON.stringify(r.body));assert.equal(await nOrdenes(),antes,'una orden rechazada no se guarda');return r;};
const configurarDuplicados=async()=>{ // Ventana de duplicados SINTÉTICA (24 h) en la base desechable del arnés; /enviar la exige. Solo ordenes.duplicados.
 const c=await owner.connect();try{await c.query('BEGIN');const op=randomUUID(),actor=USERS.admin;
 await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash)VALUES($1,$2,$3,'guardarConfiguracion','s39-SINTETICO')",[config.labId,actor,op]);
 const rev=(await c.query("SELECT(coalesce(max(revision),0)+1)::text AS revision FROM settings_versions WHERE laboratory_id=$1 AND scope='ordenes.duplicados'",[config.labId])).rows[0].revision;
 await c.query("INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason)VALUES($1,'ordenes.duplicados',$2,$3,$4,$5,'Ensayo SINTÉTICO S39')",[config.labId,rev,JSON.stringify({valor:24,unidad:'horas'}),actor,op]);
 await c.query("INSERT INTO settings_current(laboratory_id,scope,revision)VALUES($1,'ordenes.duplicados',$2)ON CONFLICT(laboratory_id,scope)DO UPDATE SET revision=excluded.revision",[config.labId,rev]);
 await c.query("UPDATE operations SET status='confirmed',http_status=200,result='{}'WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3",[config.labId,actor,op]);await c.query('COMMIT');
 }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
};
const base='/api/v1/captura/ordenes';

// ------------------------------------------------------------------ CA-041 (R-41 · V-112 · V-113)
test('CA-041 CASO-017: 41, 46 y 47 en Implante sin sistema ni conexión avisan al capturar y bloquean al aceptar (409 ACEPTACION_INCOMPLETA › DATO_REQUERIDO); un sistema ajeno al catálogo se rechaza',async()=>{
 const corona=await conceptoSonda(env,definicionSonda({category:'implante',display_name:'Corona sobre implante S39 SINTÉTICA',implant_data_policy:'obligatorio',roles:[role('unidad',false,false,true)]}),{prices:{unico:'1200.00'}});
 const estados=extra=>[41,46,47].map(tooth=>({tooth,state:'implante',implant_system_catalog:null,implant_system_code:null,implant_connection_catalog:null,implant_connection_code:null,...extra}));
 const cuerpo=states=>cuerpoSonda(env,[trabajoSonda(corona,lineaSonda(corona,{arch:null,retention:'cementada',teeth:[41,46,47].map(tooth=>({tooth,role:'unidad'}))}))],{states});
 // Al capturar: se guarda y avisa (V-112), sin bloquear el guardado.
 await configurarDuplicados();
 const hecha=await crearSonda(env,cuerpo(estados()));
 const avisos=(hecha.warnings??[]).filter(w=>w.code==='DATO_REQUERIDO');
 assert.deepEqual(avisos.map(w=>w.diente).sort(),[41,46,47],JSON.stringify(hecha.warnings));
 assert.ok(avisos.every(w=>w.blocks_acceptance===true&&/^Falta el sistema y la conexión del implante en el diente \d+; «Corona sobre implante S39 SINTÉTICA» lo pide\.$/.test(w.mensaje)),JSON.stringify(avisos));
 // Al aceptar: 409 ACEPTACION_INCOMPLETA con un renglón DATO_REQUERIDO por diente; la orden no se acepta.
 await cotizarSonda(env,hecha.order_id);
 const scan=await env.post(`${base}/${hecha.order_id}/escaneos`,{context_id:env.context,url:'https://example.com/s39-sintetica',replaces_link_id:null});assert.equal(scan.status,201,JSON.stringify(scan.body));
 let d=await env.dto(hecha.order_id);
 const ids=(await owner.query('SELECT id FROM order_scan_links WHERE laboratory_id=$1 AND order_id=$2 AND withdrawn_at IS NULL',[config.labId,hecha.order_id])).rows.map(r=>r.id);
 const sent=await env.post(`${base}/${hecha.order_id}/enviar`,{context_id:env.context,expected_revision:d.revision,attachment_ids:[],scan_link_ids:ids});assert.equal(sent.status,200,JSON.stringify(sent.body));
 d=await env.dto(hecha.order_id);
 const quote=(await owner.query('SELECT current_quote_revision::text q FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[config.labId,hecha.order_id])).rows[0].q;
 const day=(await owner.query("SELECT((clock_timestamp()AT TIME ZONE $1)::date+7)::text d",[config.laboratoryTimezone])).rows[0].d;
 const r=await env.post(`${base}/${hecha.order_id}/aceptacion`,{context_id:env.context,expected_revision:d.admin_revision,expected_order_revision:d.revision,quote_revision:quote,priority:'normal',site_id:null,observations:null,commitments:d.works.map(w=>({work_id:w.work_id,committed_due_date:day,requested_due_date_response:null,reason_code:'otro',reason:'Compromiso SINTÉTICO'}))});
 assert.equal(r.status,409,JSON.stringify(r.body));assert.equal(r.body.code,'ACEPTACION_INCOMPLETA');
 const faltan=r.body.acceptance_errors.filter(x=>x.code==='DATO_REQUERIDO');
 assert.equal(faltan.length,3,JSON.stringify(r.body.acceptance_errors));
 assert.ok(faltan.every(x=>/^Falta el sistema y la conexión del implante en el diente (41|46|47); «Corona sobre implante S39 SINTÉTICA» lo pide\.$/.test(x.message)),JSON.stringify(faltan));
 assert.equal((await owner.query('SELECT approved_at FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[config.labId,hecha.order_id])).rows[0].approved_at,null,'la orden no se acepta');
 // Un sistema que no está en el catálogo de implantes se rechaza (V-113) y no se guarda.
 const ajeno=await rechazar(cuerpo(estados({implant_system_catalog:'implante_sistemas',implant_system_code:'AJENO-S39'})),422,'IMPLANTE_INVALIDO');
 assert.match(ajeno.body.message,/AJENO-S39 no está en el catálogo de implantes del laboratorio\. Elija uno de la lista\./);
});

// ------------------------------------------------------------------ CA-043 (R-43 · V-104 · V-107 · V-109)
test('CA-043 CASO-010: corona en el 14 Ausente se rechaza; un Normal como póntico exige motivo y con motivo se guarda y sale en la hoja de producción; un Implante como póntico avisa con motivo',async()=>{
 const unidad=await conceptoSonda(env,definicionSonda({display_name:'Corona S39 SINTÉTICA'}),{prices:{unico:'400.00'}});
 await rechazar(cuerpoSonda(env,[trabajoSonda(unidad,lineaSonda(unidad,{arch:'superior',teeth:[{tooth:14,role:'unidad'}]}))],{states:[{tooth:14,state:'ausente'}]}),422,'ESTADO_PAPEL_IMPOSIBLE');
 const puente=await conceptoSonda(env,definicionSonda({display_name:'Puente S39 SINTÉTICO',charge_unit:'papel_puente',implant_data_policy:'aviso',roles:[role('pilar_puente',true,false,true),role('pontico',true,true,true)]}),{prices:{pilar_puente:'450.00',pontico:'450.00'}});
 const boca=ordenBoca([13,14,15]);
 const armar=({states=[],motivos=null}={})=>{
  const linea=lineaSonda(puente,{arch:'superior',retention:'cementada',teeth:[{tooth:13,role:'pilar_puente',mouth_order:boca.indexOf(13)+1},{tooth:14,role:'pontico',mouth_order:boca.indexOf(14)+1,pontic_type:'anatomico'},{tooth:15,role:'pilar_puente',mouth_order:boca.indexOf(15)+1}],connectors:[{tooth_a:boca[0],tooth_b:boca[1]},{tooth_a:boca[1],tooth_b:boca[2]}]}),trabajo=trabajoSonda(puente,linea),body=cuerpoSonda(env,[trabajo],{states});
  return motivos?{...body,motivos:motivos.map(([aviso,motivo])=>({aviso,objetivo:{work_key:trabajo.client_work_key,line_key:linea.line_key,tooth:14},motivo}))}:body;};
 // Normal como póntico: sin motivo, 422 AVISO_SIN_MOTIVO (V-107); con motivo se guarda.
 await rechazar(armar(),422,'DATOS_INVALIDOS','AVISO_SIN_MOTIVO');
 const motivo='Se extraerá el 14 el día de la toma S39 SINTÉTICA';
 const hecha=await crearSonda(env,armar({motivos:[['V-107',motivo]]}));
 const guardado=(await env.dto(hecha.order_id)).works[0].lines[0].teeth.find(t=>t.tooth===14);
 assert.equal(guardado.role,'pontico');assert.equal(guardado.mark_text,motivo);
 // El motivo sale en la hoja de producción (API) y en el documento impreso.
 const hoja=await http.raw(admin,{url:`${base}/${hecha.order_id}/hoja-produccion`,headers:{'x-order-context':env.context}});
 assert.equal(hoja.status,200,JSON.stringify(hoja.body));
 const dientesHoja=hoja.body.works.flatMap(w=>w.lines.flatMap(l=>l.teeth));
 assert.equal(dientesHoja.find(t=>t.tooth===14).warning,motivo);
 assert.equal(dientesHoja.filter(t=>t.warning).length,1,'solo el diente con aviso lleva motivo');
 const html=htmlHojaProduccion(hoja.body,{printedAt:'2026-10-16'});
 assert.match(html,/<th>Motivo de aviso<\/th>/);assert.ok(html.includes(`<td>${motivo}</td>`),'el motivo se imprime en la fila del diente 14');
 // Implante como póntico (V-109): avisa y exige motivo; con motivo se guarda.
 const implante=[{tooth:14,state:'implante'}];
 await rechazar(armar({states:implante}),422,'DATOS_INVALIDOS','AVISO_SIN_MOTIVO');
 const dormido=await crearSonda(env,armar({states:implante,motivos:[['V-109','Implante en cicatrización S39 SINTÉTICO']]}));
 assert.equal((await env.dto(dormido.order_id)).works[0].lines[0].teeth.find(t=>t.tooth===14).mark_text,'Implante en cicatrización S39 SINTÉTICO');
});

// ------------------------------------------------------------------ CA-094 (R-94 · S-04): variante de conectores
test('CA-094 el orden en que se listan los conectores del puente no cambia ningún importe ni las líneas de precio',async()=>{
 const puente=await conceptoSonda(env,definicionSonda({display_name:'Puente conectores S39 SINTÉTICO',charge_unit:'papel_puente',material_mode:'pide_material',roles:[role('pilar_puente',true),role('pontico',false,true)]}),{prices:{pilar_puente:'450.00',pontico:'450.00'}});
 const zirconia=await conceptoSonda(env,definicionSonda({display_name:'Zirconia conectores S39 SINTÉTICA',concept_class:'material',roles:[]}),{prices:{unico:'900.00'}});
 const boca=ordenBoca([46,47,48]),pares=[{tooth_a:boca[0],tooth_b:boca[1]},{tooth_a:boca[1],tooth_b:boca[2]}];
 const hacer=async conectores=>{
  const dientes=[{tooth:46,role:'pilar_puente',mouth_order:boca.indexOf(46)+1},{tooth:47,role:'pontico',mouth_order:boca.indexOf(47)+1,pontic_type:'anatomico'},{tooth:48,role:'pilar_puente',mouth_order:boca.indexOf(48)+1}];
  const hecha=await crearSonda(env,cuerpoSonda(env,[trabajoSonda(puente,lineaSonda(puente,{arch:'inferior',teeth:dientes,connectors:conectores,material_item_id:zirconia.id,material_item_version:zirconia.revision}))],{states:[{tooth:47,state:'ausente'}]}));
  const cot=await cotizarSonda(env,hecha.order_id),filas=(await owner.query(`SELECT line_kind,price_key,quantity::text q,unit_price::text unit_price,line_amount::text amount FROM order_price_lines WHERE laboratory_id=$1 AND order_id=$2 AND quote_revision=(SELECT max(quote_revision) FROM order_price_lines WHERE laboratory_id=$1 AND order_id=$2) ORDER BY line_no`,[config.labId,hecha.order_id])).rows;
  return{total:Number(cot.total),filas:filas.map(x=>Object.values(x)),conectores:(await env.dto(hecha.order_id)).works[0].lines[0].connectors.length};
 };
 const normal=await hacer(pares),invertido=await hacer([...pares].reverse());
 assert.equal(normal.total,4050);assert.equal(normal.conectores,2);
 assert.deepEqual(invertido,normal);
 // Un conector de más o de menos no es una variante válida: se rechaza y no se cobra distinto.
 const dientes=[46,47,48].map((tooth,i)=>({tooth,role:i===1?'pontico':'pilar_puente',mouth_order:boca.indexOf(tooth)+1,...(i===1?{pontic_type:'anatomico'}:{})}));
 const sin=await env.post('/api/v1/captura/ordenes',cuerpoSonda(env,[trabajoSonda(puente,lineaSonda(puente,{arch:'inferior',teeth:dientes,connectors:[pares[0]],material_item_id:zirconia.id,material_item_version:zirconia.revision}))],{states:[{tooth:47,state:'ausente'}]}));
 assert.equal(sin.status,422,JSON.stringify(sin.body));assert.equal(sin.body.code,'ESTRUCTURA_SEPARADA');
});
