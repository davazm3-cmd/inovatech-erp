import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner,config,USERS,nuevaApp,cliente,sesion} from './helpers.js';
import {prepararContextoSondas} from './captura-paridad-clinica-builder.mjs';

// S47-T1 · V-043: dentista activo y vinculado al cliente.
// [L] 422 DENTISTA_NO_VINCULADO con texto literal; [C] 403 NO_AUTORIZADO.
const lab=config.labId;
let app,http,admin,env,ajeno,inactivo,clinic,portal,portalContext;
const preparar=(scope,session,dentistId,headers={})=>http.post(session,'/api/v1/captura/preparaciones',
 {context_id:scope.context,customer_id:scope.customer_id,requesting_dentist_id:dentistId},{extraHeaders:headers});
const nombreCliente=async id=>(await owner.query('SELECT display_name FROM customers WHERE laboratory_id=$1 AND id=$2',[lab,id])).rows[0].display_name;
const texto=(dentista,cliente)=>`${dentista} no está vinculado a ${cliente} o está inactivo. Elige otro dentista o revisa el vínculo en Dentistas.`;

before(async()=>{
 app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');env=await prepararContextoSondas(http,admin);
 ajeno=(await owner.query('SELECT cd.dentist_id AS id,d.display_name FROM customer_dentists cd JOIN dentists d ON(d.laboratory_id,d.id)=(cd.laboratory_id,cd.dentist_id) WHERE cd.laboratory_id=$1 AND cd.active AND d.active AND cd.customer_id<>$2 ORDER BY cd.dentist_id LIMIT 1',[lab,env.customer_id])).rows[0];
 assert.ok(ajeno,'dentista sintético de otro cliente');
 inactivo={id:randomUUID(),display_name:'S47-T1 Dentista inactivo SINTÉTICO'};
 await owner.query('INSERT INTO dentists(laboratory_id,id,display_name,active)VALUES($1,$2,$3,false)',[lab,inactivo.id,inactivo.display_name]);
 await owner.query('INSERT INTO customer_dentists(laboratory_id,customer_id,dentist_id,active)VALUES($1,$2,$3,true)',[lab,env.customer_id,inactivo.id]);
 clinic=(await owner.query("SELECT cd.customer_id,cd.dentist_id FROM customer_dentists cd JOIN customers c ON(c.laboratory_id,c.id)=(cd.laboratory_id,cd.customer_id) WHERE cd.laboratory_id=$1 AND c.kind='clinic' AND c.active AND cd.active ORDER BY cd.customer_id,cd.dentist_id LIMIT 1",[lab])).rows[0];assert.ok(clinic);
 portalContext=randomUUID();
 await owner.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id)VALUES($1,$2,$3,'clinic_admin',$4)",[lab,portalContext,USERS.logistica,clinic.customer_id]);
 for(const permission of ['orders.read','orders.create'])await owner.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[lab,portalContext,permission]);
 portal=await sesion('logistica');
});
after(async()=>{await app?.close();await owner.end();});

test('V-043 [L]: dentista de otro cliente → 422 DENTISTA_NO_VINCULADO con texto literal',async()=>{
 const r=await preparar(env,admin,ajeno.id,{'x-order-context':env.context});
 assert.equal(r.status,422,JSON.stringify(r.body));assert.equal(r.body.code,'DENTISTA_NO_VINCULADO');
 assert.equal(r.body.message,texto(ajeno.display_name,await nombreCliente(env.customer_id)));
});

test('V-043 [L]: dentista inactivo vinculado → 422 DENTISTA_NO_VINCULADO',async()=>{
 const r=await preparar(env,admin,inactivo.id,{'x-order-context':env.context});
 assert.equal(r.status,422,JSON.stringify(r.body));assert.equal(r.body.code,'DENTISTA_NO_VINCULADO');
 assert.equal(r.body.message,texto(inactivo.display_name,await nombreCliente(env.customer_id)));
});

test('V-043 [L]: dentista inexistente → 422 sin inventar nombre',async()=>{
 const r=await preparar(env,admin,randomUUID(),{'x-order-context':env.context});
 assert.equal(r.status,422,JSON.stringify(r.body));assert.equal(r.body.code,'DENTISTA_NO_VINCULADO');
 assert.equal(r.body.message,texto('El dentista',await nombreCliente(env.customer_id)));
});

test('V-043 [C]: la clínica con dentista ajeno sigue en 403 NO_AUTORIZADO',async()=>{
 const r=await preparar({context:portalContext,customer_id:clinic.customer_id},portal,ajeno.id===clinic.dentist_id?inactivo.id:ajeno.id,{'x-order-context':portalContext});
 assert.equal(r.status,403,JSON.stringify(r.body));assert.equal(r.body.code,'NO_AUTORIZADO');
});
