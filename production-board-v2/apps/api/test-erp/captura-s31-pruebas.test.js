// S31-T2 (CA-136, CA-139, CA-140): textos literales de la SPEC y reglas del plan de pruebas.
// Inserta la política ordenes.pruebas (configuración versionada, no se puede devolver a «ausente»): va en grupo aislado.
import {before,after,test} from 'node:test';import assert from 'node:assert/strict';import {randomUUID} from 'node:crypto';
import * as T from '../../../shared/captura-textos-pruebas.mjs';
import {config,owner,nuevaApp,cliente,sesion,capturarOrden,aprobarOrden} from './helpers.js';
let app,http,recep,admin,code,channel,remCode;
const lab=config.labId;
const base=o=>`/api/v1/captura/ordenes/${o.orderId}/pruebas`;
async function politica(payload){
 const operation=randomUUID(),actor=admin.user;
 await owner.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash,status,http_status,result) VALUES($1,$2,$3,'guardarConfiguracion','S31-SINTETICO','confirmed',200,'{}')",[lab,actor,operation]);
 const rev=(await owner.query("SELECT (coalesce(max(revision),0)+1)::text r FROM settings_versions WHERE laboratory_id=$1 AND scope='ordenes.pruebas'",[lab])).rows[0].r;
 await owner.query("INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason)VALUES($1,'ordenes.pruebas',$2,$3,$4,$5,'S31 SINTÉTICO')",[lab,rev,JSON.stringify(payload),actor,operation]);
 await owner.query("INSERT INTO settings_current(laboratory_id,scope,revision)VALUES($1,'ordenes.pruebas',$2)ON CONFLICT(laboratory_id,scope)DO UPDATE SET revision=excluded.revision",[lab,rev]);
}
const crear=(o,body,quien=recep)=>http.post(quien,base(o),{...(quien===recep?{context_id:o.contextId}:{}),work_id:o.workIds[0],...body});
before(async()=>{app=await nuevaApp({dispatcher:false});http=cliente(app);recep=await sesion('recepcion');admin=await sesion('admin');
 code='s31-'+randomUUID().slice(0,8);remCode='s31r-'+randomUUID().slice(0,8);channel='c31-'+randomUUID().slice(0,8);
 await owner.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes)VALUES($1,$2,'pruebas',$3,'Prueba S31 fija SINTÉTICA',$4)",[lab,randomUUID(),code,JSON.stringify({tipos_trabajo:['fija']})]);
 await owner.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes)VALUES($1,$2,'pruebas',$3,'Prueba S31 removible SINTÉTICA',$4)",[lab,randomUUID(),remCode,JSON.stringify({tipos_trabajo:['removible']})]);
 await owner.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label)VALUES($1,$2,'canales_contacto',$3,'Canal S31 SINTÉTICO')",[lab,randomUUID(),channel]);});
after(async()=>{if(app)await app.close();await owner.end();});

test('CA-140: «Otro» sin texto, sin política y con política que no lo admite',async()=>{
 const o=await capturarOrden(http,recep,{patient:'S31 otro SINTÉTICO'});
 let r=await crear(o,{kind:'otro',other_text:'  '});assert.equal(r.status,422);assert.equal(r.body.code,'CAMPO_OBLIGATORIO');assert.equal(r.body.message,T.textoOtroSinTexto());
 await politica({admite_otro:false,maximo_por_trabajo:null});
 r=await crear(o,{kind:'otro',other_text:'Paso SINTÉTICO'});assert.equal(r.status,422);assert.equal(r.body.code,'OTRO_NO_ADMITIDO');assert.equal(r.body.message,T.textoOtroNoAdmitido());
 await politica({admite_otro:true,maximo_por_trabajo:null});
 r=await crear(o,{kind:'otro',other_text:'Paso SINTÉTICO'});assert.equal(r.status,201,JSON.stringify(r.body));
});

test('CA-136: LIMITE_PRUEBAS no cuenta canceladas y quitar el máximo lo desactiva',async()=>{
 const o=await capturarOrden(http,recep,{patient:'S31 límite SINTÉTICO'});await politica({admite_otro:true,maximo_por_trabajo:2});
 const a=await crear(o,{kind:'catalogo',proof_code:code}),b=await crear(o,{kind:'catalogo',proof_code:code});assert.deepEqual([a.status,b.status],[201,201]);
 const pos=(await owner.query('SELECT position FROM works WHERE laboratory_id=$1 AND id=$2',[lab,o.workIds[0]])).rows[0].position;
 let r=await crear(o,{kind:'catalogo',proof_code:code});assert.equal(r.status,422);assert.equal(r.body.code,'LIMITE_PRUEBAS');assert.equal(r.body.message,T.textoLimitePruebas({n:pos,maximo:2}));
 const gone=await http.post(recep,`${base(o)}/${a.body.proof_id}/eventos`,{context_id:o.contextId,expected_revision:'0',kind:'cancelada',channel_code:channel,note:'Retirada SINTÉTICA'});assert.equal(gone.status,200,JSON.stringify(gone.body));
 r=await crear(o,{kind:'catalogo',proof_code:code});assert.equal(r.status,201,JSON.stringify(r.body));
 assert.equal((await crear(o,{kind:'catalogo',proof_code:code})).status,422);
 await politica({admite_otro:true,maximo_por_trabajo:null});
 assert.equal((await crear(o,{kind:'catalogo',proof_code:code})).status,201);
});

test('CA-136: prueba de Removible fuera del catálogo del tipo usa el texto de la SPEC',async()=>{
 const v=(await owner.query(`SELECT cv.display_name FROM catalog_items i JOIN catalog_item_versions cv ON(cv.laboratory_id,cv.item_id,cv.version)=(i.laboratory_id,i.id,i.current_version) WHERE i.laboratory_id=$1 AND i.category='removible' ORDER BY cv.display_name LIMIT 1`,[lab])).rows[0];
 assert.ok(v,'La semilla debe tener una variante removible.');
 const o=await capturarOrden(http,recep,{patient:'S31 removible SINTÉTICO',variant:v.display_name});
 let r=await crear(o,{kind:'catalogo',proof_code:code});assert.equal(r.status,422,JSON.stringify(r.body));assert.equal(r.body.code,'PRUEBA_NO_VALIDA');
 assert.equal(r.body.message,T.textoPruebaNoValida({prueba:'Prueba S31 fija SINTÉTICA',tipoYSubtipo:`Removible · ${v.display_name}`}));
 r=await crear(o,{kind:'catalogo',proof_code:remCode});assert.equal(r.status,201,JSON.stringify(r.body));
});

test('CA-136/139: dos ajustes conservan ambos eventos y la lectura trae tiempos por intento',async()=>{
 const o=await capturarOrden(http,recep,{patient:'S31 ajustes SINTÉTICO'});await aprobarOrden(http,admin,o.orderId);
 const a=await crear(o,{kind:'catalogo',proof_code:code},admin);assert.equal(a.status,201,JSON.stringify(a.body));const url=`${base(o)}/${a.body.proof_id}/eventos`;
 const dentist=(await owner.query('SELECT requesting_dentist_id id FROM order_header_versions WHERE laboratory_id=$1 AND order_id=$2 AND header_revision=1',[lab,o.orderId])).rows[0].id;
 const ev=async(rev,kind,extra={})=>http.post(recep,url,{expected_revision:rev,kind,channel_code:channel,...(['aprobada','requiere_ajuste'].includes(kind)?{on_behalf_dentist_id:dentist}:{}),...extra});
 let r=await ev('0','enviada');assert.equal(r.status,200,JSON.stringify(r.body));
 r=await ev(r.body.revision,'requiere_ajuste');assert.equal(r.status,422);assert.equal(r.body.code,'MOTIVO_REQUERIDO');assert.equal(r.body.message,T.textoAjusteSinNota());
 r=await ev('1','requiere_ajuste',{note:'Primer ajuste SINTÉTICO'});assert.equal(r.status,200,JSON.stringify(r.body));
 r=await ev(r.body.revision,'enviada');assert.equal(r.status,200,JSON.stringify(r.body));assert.equal(r.body.attempt,2);
 r=await ev(r.body.revision,'requiere_ajuste',{note:'Segundo ajuste SINTÉTICO'});assert.equal(r.status,200,JSON.stringify(r.body));
 const notas=(await owner.query("SELECT note FROM order_proof_events WHERE laboratory_id=$1 AND proof_id=$2 AND kind='requiere_ajuste' ORDER BY seq",[lab,a.body.proof_id])).rows.map(x=>x.note);
 assert.deepEqual(notas,['Primer ajuste SINTÉTICO','Segundo ajuste SINTÉTICO']);
 const list=await http.raw(recep,{url:base(o),headers:{'x-order-context':o.contextId}});assert.equal(list.status,200,JSON.stringify(list.body));
 const p=list.body.items.find(x=>x.id===a.body.proof_id);assert.deepEqual(p.tiempos.intentos.map(i=>i.attempt),[1,2]);
 assert.ok(Number.isInteger(p.tiempos.con_dentista_segundos)&&Number.isInteger(p.tiempos.en_laboratorio_segundos));
 const invalida=await ev(r.body.revision,'aprobada');assert.equal(invalida.status,409);assert.equal(invalida.body.code,'TRANSICION_INVALIDA');assert.equal(invalida.body.message,T.textoTransicionPrueba({estado:'requiere ajuste',accion:'aprobar prueba'}));
 r=await ev(r.body.revision,'enviada');assert.equal(r.status,200,JSON.stringify(r.body));
 const fin=await ev(r.body.revision,'aprobada');assert.equal(fin.status,200,JSON.stringify(fin.body));
 const tarde=await ev(fin.body.revision,'enviada');assert.equal(tarde.status,409);assert.equal(tarde.body.code,'TRANSICION_INVALIDA');assert.match(tarde.body.message,/^La prueba ya está aprobada: no se puede .+ Actualice la pantalla\.$/);
});

test('CA-140: DENTISTA_CON_PORTAL con texto literal y aprobar no abre dinero ni otros trabajos',async()=>{
 const o=await capturarOrden(http,recep,{patient:'S31 portal SINTÉTICO'}),otra=await capturarOrden(http,recep,{patient:'S31 ajena SINTÉTICO'});await aprobarOrden(http,admin,o.orderId);
 const dentist=(await owner.query('SELECT h.requesting_dentist_id id,d.display_name FROM order_header_versions h JOIN dentists d ON(d.laboratory_id,d.id)=(h.laboratory_id,h.requesting_dentist_id) WHERE h.laboratory_id=$1 AND h.order_id=$2 AND h.header_revision=1',[lab,o.orderId])).rows[0];
 const portalUser=randomUUID(),portalContext=randomUUID();
 await owner.query("INSERT INTO users(laboratory_id,id,display_name)VALUES($1,$2,'Dentista portal S31 SINTÉTICO')",[lab,portalUser]);
 await owner.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,dentist_id)VALUES($1,$2,$3,'clinic_dentist',$4,$5)",[lab,portalContext,portalUser,o.customerId,dentist.id]);
 await owner.query("INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,'orders.read'),($1,$2,'proofs.approve')",[lab,portalContext]);
 const a=await crear(o,{kind:'catalogo',proof_code:code},admin);assert.equal(a.status,201,JSON.stringify(a.body));const url=`${base(o)}/${a.body.proof_id}/eventos`;
 let r=await http.post(recep,url,{expected_revision:'0',kind:'enviada',channel_code:channel});assert.equal(r.status,200,JSON.stringify(r.body));
 r=await http.post(recep,url,{expected_revision:'1',kind:'aprobada',channel_code:channel,on_behalf_dentist_id:dentist.id,note:'Presencial SINTÉTICA'});
 assert.deepEqual([r.status,r.body.code],[422,'DENTISTA_CON_PORTAL']);assert.equal(r.body.message,T.textoDentistaConPortal({dentista:dentist.display_name}));
 r=await http.post(recep,url,{expected_revision:'1',kind:'aprobada',note:'Sin canal SINTÉTICA'});
 assert.equal(r.status,422);assert.equal(r.body.code,'CAMPO_OBLIGATORIO');assert.equal(r.body.message,T.textoCanalRespuesta({dentista:dentist.display_name}));
 // El dentista con portal aprueba por sí mismo: el permiso de lectura de su contexto no se amplía.
 const rev=(await owner.query('SELECT revision::text FROM customer_portal_settings WHERE laboratory_id=$1 AND customer_id=$2',[lab,o.customerId])).rows[0].revision;
 const pol=await http.post(admin,`/api/v1/captura/clientes/${o.customerId}/politicas`,{who_creates_orders:'ambos',clinic_approves_orders:false,visibility:['ordenes'],budget_visibility:'todos',budget_user_id:null,branch_required:false,expected_revision:rev,reason:'Política CA-140 SINTÉTICA'});assert.equal(pol.status,200,JSON.stringify(pol.body));
 const portal=await sesion(portalUser);
 const before=(await owner.query('SELECT count(*)::int n FROM order_context_grants WHERE laboratory_id=$1 AND context_id=$2',[lab,portalContext])).rows[0].n;
 const ajenaAntes=(await http.raw(portal,{url:base(otra),headers:{'x-order-context':portalContext}})).status;
 const own=await http.post(portal,url,{context_id:portalContext,expected_revision:'1',kind:'aprobada'},{extraHeaders:{'x-order-context':portalContext}});
 assert.equal(own.status,200,JSON.stringify(own.body));assert.equal(own.body.state,'aprobada');
 assert.equal((await owner.query('SELECT count(*)::int n FROM order_context_grants WHERE laboratory_id=$1 AND context_id=$2',[lab,portalContext])).rows[0].n,before);
 const dinero=await http.get(portal,`/api/v1/tablero/ordenes/${o.orderId}/cotizacion`);assert.ok([403,404].includes(dinero.status),`dinero ${dinero.status}`);
 const ajena=await http.raw(portal,{url:base(otra),headers:{'x-order-context':portalContext}});assert.equal(ajena.status,ajenaAntes,'aprobar no cambia el acceso a otros trabajos');
});

test('CAP-02: el máximo de pruebas por trabajo no baja de 2 (la prueba de resina se repite)',async()=>{
 const URL='/api/v1/configuracion/ajustes/ordenes.pruebas';
 const actual=(await http.get(admin,URL)).body;
 const uno=await http.post(admin,URL,{expected_revision:actual.revision??'0',payload:{admite_otro:true,maximo_por_trabajo:1},reason:'CAP-02 máximo 1 SINTÉTICO'});
 assert.equal(uno.status,422,JSON.stringify(uno.body));
 assert.equal(uno.body.code,'DATOS_INVALIDOS');
 const dos=await http.post(admin,URL,{expected_revision:actual.revision??'0',payload:{admite_otro:true,maximo_por_trabajo:2},reason:'CAP-02 máximo 2 SINTÉTICO'});
 assert.equal(dos.status,200,JSON.stringify(dos.body));
 const o=await capturarOrden(http,recep,{patient:'CAP-02 resina SINTÉTICO'});
 assert.deepEqual([(await crear(o,{kind:'catalogo',proof_code:code})).status,(await crear(o,{kind:'catalogo',proof_code:code})).status],[201,201]);
 await politica({admite_otro:true,maximo_por_trabajo:null});
});
