import {before,after,test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {config,owner,USERS,nuevaApp,cliente,sesion} from './helpers.js';
import {leerCalendarioCaptura} from '../src/dominio/captura-fechas.js';
import {requireSettingsCaptura} from '../src/dominio/captura-configuracion.js';
import {textoConfiguracionPendienteL,TEXTO_CONFIGURACION_PENDIENTE_C} from '../../../shared/captura-textos-configuracion.mjs';
import {MENSAJE_SIN_CALENDARIO} from '../../../shared/captura-fechas.mjs';
let app,http,session,ctx,dentist,item,otherSession,otherCtx,ownDentist;
const path='/api/v1/captura/ordenes';
const send=(url,body,key=randomUUID())=>http.post(session,url,body,{key,extraHeaders:{'x-order-context':ctx.id}});
function body(){return {contract_version:'2',context_id:ctx.id,customer_id:ctx.customer_id,header:{patient_reference:'Paciente API SINTÉTICO',requesting_dentist_id:dentist,dentition:'adulta',received_at:null,requested_due_date:null,instructions:''},tooth_states:[],works:[{client_work_key:randomUUID(),catalog_item_id:item.item_id,catalog_item_version:item.revision,quantity:'1',description:'Descripción SINTÉTICA',instructions:'',urgent:false,requested_due_date:null,lines:[{line_no:1,line_key:randomUUID(),catalog_item_id:item.item_id,catalog_item_version:item.revision,restoration_kind:'definitiva',clinical_data:{},teeth:[{tooth:11,role:'unidad',mouth_order:null}],connectors:[]}]}]};}
before(async()=>{
 await owner.query("INSERT INTO user_grants(id,laboratory_id,user_id,permission,scope)VALUES($1,$2,$3,'catalogo.gestionar','laboratorio')",[randomUUID(),config.labId,USERS.admin]);
 ctx=(await owner.query("SELECT oc.id,cp.customer_id FROM order_contexts oc JOIN customer_profiles cp ON cp.laboratory_id=oc.laboratory_id WHERE oc.laboratory_id=$1 AND oc.user_id=$2 AND oc.kind='lab_staff' AND oc.capture_duty='reception' AND oc.customer_id IS NULL AND cp.code='CLN-001'",[config.labId,USERS.recepcion])).rows[0];assert.ok(ctx);
 dentist=(await owner.query('SELECT dentist_id FROM customer_dentists WHERE laboratory_id=$1 AND customer_id=$2 AND active ORDER BY dentist_id LIMIT 1',[config.labId,ctx.customer_id])).rows[0].dentist_id;
 otherCtx={id:randomUUID(),customer_id:ctx.customer_id};
 await owner.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,capture_duty)VALUES($1,$2,$3,'lab_staff',$4,'reception')",[config.labId,otherCtx.id,USERS.admin,ctx.customer_id]);
 for(const permission of ['orders.read','orders.create'])await owner.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[config.labId,otherCtx.id,permission]);
 otherSession=await sesion('admin');
 app=await nuevaApp({dispatcher:false});http=cliente(app);session=await sesion('recepcion');
 const r=await http.post(await sesion('admin'),'/api/v1/captura/catalogo',{item_id:null,expected_revision:null,reason:'Prueba API SINTÉTICA',concept:{category:'fija',display_name:'Corona MIXTO SINTÉTICA126',unit:'conjunto',details_schema_version:'sin-detalles-v1',synthetic:true,enabled:true,concept_class:'principal',charge_unit:'pieza',material_mode:'incluye_material',restoration_kind:'definitiva',business_days:1,implant_data_policy:null,retention:null,odontogram_symbol:null,odontogram_color:null,allowed_arches:[],double_arch:null,coverages:[],clinical_fields:[],size_axis:null,cut_points:[],separates_extension:null,clasp_includable:null,suggested_proof_codes:[],roles:[{role:'unidad',admits_normal:true,admits_ausente:false,admits_implante:false}],cells:[]}});assert.equal(r.status,201,JSON.stringify(r.body));item=r.body;
 ownDentist=randomUUID();await owner.query("INSERT INTO dentists(laboratory_id,id,display_name)VALUES($1,$2,'Dentista duplicados MIXTO SINTÉTICO126')",[config.labId,ownDentist]);await owner.query('INSERT INTO customer_dentists(laboratory_id,customer_id,dentist_id)VALUES($1,$2,$3)',[config.labId,ctx.customer_id,ownDentist]);
});
after(async()=>{if(app)await app.close();await owner.end();});

const request=(s,c,url,b,key=randomUUID())=>http.post(s,url,b,{key,extraHeaders:{'x-order-context':c.id}});
const submit=(s,c,d,key=randomUUID())=>request(s,c,`${path}/${d.order_id}/enviar`,{context_id:c.id,expected_revision:d.revision,attachment_ids:[],scan_link_ids:d.scan_link_ids},key);
async function ownDraft(s,c,patient){const b=body();b.context_id=c.id;b.customer_id=c.customer_id;b.header.requesting_dentist_id=ownDentist;b.header.patient_reference=patient;const r=await request(s,c,path,b);assert.equal(r.status,201,JSON.stringify(r.body));const scan=await request(s,c,`${path}/${r.body.order_id}/escaneos`,{context_id:c.id,url:'https://example.com/rr-sintetico',replaces_link_id:null});assert.equal(scan.status,201,JSON.stringify(scan.body));return {...r.body,scan_link_ids:[scan.body.link_id]};}
async function portalContextFor(customerId){const c={id:randomUUID(),customer_id:customerId};await owner.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id)VALUES($1,$2,$3,'clinic_staff',$4)",[config.labId,c.id,USERS.admin,customerId]);for(const p of['orders.read','orders.create'])await owner.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[config.labId,c.id,p]);const rev=(await owner.query('SELECT revision::text FROM customer_portal_settings WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,customerId])).rows[0]?.revision??'0';const configured=await http.post(otherSession,`/api/v1/captura/clientes/${customerId}/politicas`,{who_creates_orders:'ambos',clinic_approves_orders:false,visibility:['ordenes'],budget_visibility:'todos',budget_user_id:null,branch_required:false,expected_revision:rev,reason:'Portal MIXTO SINTÉTICO126'});assert.equal(configured.status,200,JSON.stringify(configured.body));return c;}

// S33-T2 · CA-005 · V-007: sin versión vigente de los tres ámbitos, cada comando dice qué falta. Esta prueba no escribe
// configuración (un ámbito ausente no se puede borrar): exige base nueva (arnés aislado) y se omite si ya hay alguno.
const AMBITOS=['laboratorio.calendario','ordenes.duplicados','ordenes.repeticion'];
async function baseSinConfigurar(){const n=(await owner.query('SELECT count(*)::int n FROM settings_current WHERE laboratory_id=$1 AND scope=ANY($2::text[])',[config.labId,AMBITOS])).rows[0].n;return n===0;}

test('CA-005 V-007: ordenes.duplicados ausente responde el texto [L] al laboratorio y el [C] a la clínica',async t=>{
 if(!await baseSinConfigurar())return t.skip('Ya hay configuración de los ámbitos en la base: exige base nueva (arnés aislado).');
 const lab=await submit(session,ctx,await ownDraft(session,ctx,'CA005 lab SINTÉTICO '+randomUUID()));
 assert.equal(lab.status,409,JSON.stringify(lab.body));assert.equal(lab.body.code,'CONFIGURACION_PENDIENTE');
 assert.equal(lab.body.message,textoConfiguracionPendienteL('la ventana de duplicados'));
 assert.equal(lab.body.message,'Falta configurar la ventana de duplicados en el laboratorio. Pida a quien administra la configuración que lo complete.');
 const pc=await portalContextFor(ctx.customer_id),clinica=await submit(otherSession,pc,await ownDraft(otherSession,pc,'CA005 clínica SINTÉTICO '+randomUUID()));
 assert.equal(clinica.status,409,JSON.stringify(clinica.body));assert.equal(clinica.body.code,'CONFIGURACION_PENDIENTE');
 assert.equal(clinica.body.message,TEXTO_CONFIGURACION_PENDIENTE_C);
});
test('CA-005 V-060 y V-007: laboratorio.calendario ausente responde el [L] de V-060 al laboratorio y el [C] a la clínica',async t=>{
 if(!await baseSinConfigurar())return t.skip('Ya hay configuración de los ámbitos en la base: exige base nueva (arnés aislado).');
 const c=await owner.connect();
 try{
  await assert.rejects(leerCalendarioCaptura(c,config),e=>e.status===409&&e.code==='CONFIGURACION_PENDIENTE'&&e.message===MENSAJE_SIN_CALENDARIO);
  await assert.rejects(leerCalendarioCaptura(c,config,{laboratorio:false}),e=>e.status===409&&e.code==='CONFIGURACION_PENDIENTE'&&e.message===TEXTO_CONFIGURACION_PENDIENTE_C);
 }finally{c.release();}
});
test('CA-005 V-007: ordenes.repeticion ausente responde el texto [L] (la repetición la inicia el laboratorio)',async t=>{
 if(!await baseSinConfigurar())return t.skip('Ya hay configuración de los ámbitos en la base: exige base nueva (arnés aislado).');
 const c=await owner.connect();
 try{
  await assert.rejects(requireSettingsCaptura(c,config,'ordenes.repeticion'),e=>e.status===409&&e.code==='CONFIGURACION_PENDIENTE'&&e.message===textoConfiguracionPendienteL('los tratos de repetición'));
  await assert.rejects(requireSettingsCaptura(c,config,'ordenes.repeticion',{laboratorio:false}),e=>e.message===TEXTO_CONFIGURACION_PENDIENTE_C);
 }finally{c.release();}
});
