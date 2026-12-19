import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner,config,USERS,sesion,nuevaApp,cliente} from './helpers.js';
import {autorizarActorCaptura,customerContext} from '../src/customer-access.js';
import {authorizeOrder} from '../src/order-access.js';
import {authFor} from '../src/security.js';
import {poolRuntime} from '../src/conexiones.js';
let app,http,admin,recepcion,receptionAuth,customer,dentist,staffContext,adminContext,globalContext,labWithoutDuty,branch;
const staffAuth={laboratory_id:config.labId,user_id:USERS.tecnico};
const args=()=>({context_id:staffContext,customer_id:customer,requesting_dentist_id:dentist});
const policy=()=>({who_creates_orders:'ambos',visibility:['ordenes'],branch_required:false,expected_revision:'0',reason:'Configuración SINTÉTICA para pruebas de captura'});
before(async()=>{
 app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');recepcion=await sesion('recepcion');
 const row=(await owner.query(`SELECT cd.customer_id,cd.dentist_id FROM customer_dentists cd JOIN customer_profiles cp USING(laboratory_id,customer_id)
  WHERE cd.laboratory_id=$1 AND cp.code='CLN-001' AND cd.active ORDER BY dentist_id LIMIT 1`,[config.labId])).rows[0];customer=row.customer_id;dentist=row.dentist_id;
 staffContext=randomUUID();adminContext=randomUUID();labWithoutDuty=randomUUID();
 const existingGlobal=(await owner.query(`SELECT id FROM order_contexts WHERE laboratory_id=$1 AND user_id=$2
  AND kind='lab_staff' AND customer_id IS NULL AND capture_duty='reception' AND active LIMIT 1`,
 [config.labId,USERS.recepcion])).rows[0];
 globalContext=existingGlobal?.id??randomUUID();
 await owner.query(`INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,capture_duty)
  VALUES($1,$2,$3,'clinic_staff',$4,NULL),($1,$5,$3,'clinic_admin',$4,NULL),($1,$7,$6,'lab_staff',$4,NULL)`,[config.labId,staffContext,USERS.tecnico,customer,adminContext,USERS.recepcion,labWithoutDuty]);
 if(!existingGlobal)await owner.query(`INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,capture_duty)
  VALUES($1,$2,$3,'lab_staff',NULL,'reception')`,[config.labId,globalContext,USERS.recepcion]);
 // R-25: el personal de la clínica no recibe economía (la base lo rechaza desde la migración 182).
 for(const context of [staffContext,adminContext,globalContext,labWithoutDuty])await owner.query(`INSERT INTO order_context_grants(laboratory_id,context_id,permission) VALUES($1,$2,'orders.create'),($1,$2,'orders.read')
  ON CONFLICT DO NOTHING`,[config.labId,context]);
 for(const context of [adminContext,globalContext,labWithoutDuty])await owner.query(`INSERT INTO order_context_grants(laboratory_id,context_id,permission) VALUES($1,$2,'orders.economy.read') ON CONFLICT DO NOTHING`,[config.labId,context]);
 receptionAuth=await authFor(owner,config,recepcion.token);
 // El setup de esta suite acredita ausencia explícita, no usa valores de negocio de fábrica.
 await owner.query('UPDATE customer_portal_settings SET capture_confirmed_at=NULL,revision=revision+1 WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,customer]);
});
after(async()=>{await app?.close();await owner.end();});
async function guardarPolitica(cambios={}){
 const current=(await owner.query('SELECT revision::text AS revision FROM customer_portal_settings WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,customer])).rows[0];
 return http.post(admin,`/api/v1/captura/clientes/${customer}/politicas`,{...policy(),expected_revision:current?.revision??'0',...cambios});
}
test('R229: falta de elección bloquea portal; confirmación versionada permite actor y recepción global sigue disponible',async()=>{
 await assert.rejects(autorizarActorCaptura(owner,config,staffAuth,args()),e=>e.status===409&&e.code==='CONFIGURACION_PENDIENTE');
 const reception=await autorizarActorCaptura(owner,config,receptionAuth,{...args(),context_id:globalContext});assert.equal(reception.customer.id,customer);
 const previousVersions=(await owner.query('SELECT count(*)::int AS n FROM customer_portal_policy_versions WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,customer])).rows[0].n;
 const saved=await guardarPolitica();assert.equal(saved.status,200,JSON.stringify(saved.body));
 assert.equal((await autorizarActorCaptura(owner,config,staffAuth,args())).customer.id,customer);
 assert.equal((await autorizarActorCaptura(owner,config,staffAuth,{...args(),context_id:adminContext})).customer.id,customer);
 const versions=(await owner.query('SELECT count(*)::int AS n FROM customer_portal_policy_versions WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,customer])).rows[0];assert.equal(versions.n,previousVersions+1);
});
test('CA027: permiso de creación sin recepción explícita no captura; recepción global valida clientes nuevos e inactivos',async()=>{
 const auth=receptionAuth;
 await assert.rejects(autorizarActorCaptura(owner,config,auth,{...args(),context_id:labWithoutDuty}),e=>e.status===403&&e.code==='NO_AUTORIZADO');
 const newCustomer=randomUUID(),newDentist=randomUUID();
 await owner.query("INSERT INTO customers(laboratory_id,id,kind,display_name)VALUES($1,$2,'clinic','Cliente nuevo CA027 SINTÉTICO')",[config.labId,newCustomer]);
 await owner.query("INSERT INTO dentists(laboratory_id,id,display_name)VALUES($1,$2,'Dentista nuevo CA027 SINTÉTICO')",[config.labId,newDentist]);
 await owner.query('INSERT INTO customer_dentists(laboratory_id,customer_id,dentist_id)VALUES($1,$2,$3)',[config.labId,newCustomer,newDentist]);
 const selected={context_id:globalContext,customer_id:newCustomer,requesting_dentist_id:newDentist};
 const granted=await autorizarActorCaptura(owner,config,auth,selected);
 assert.equal(granted.customer.id,newCustomer);
 assert.equal(granted.context.capture_duty,'reception');
 await assert.rejects(autorizarActorCaptura(owner,config,auth,{...selected,requesting_dentist_id:dentist}),e=>e.status===422&&e.code==='DENTISTA_NO_VINCULADO'&&/ no está vinculado a Cliente nuevo CA027 SINTÉTICO o está inactivo\. Elige otro dentista o revisa el vínculo en Dentistas\.$/.test(e.message));
 await owner.query('UPDATE customers SET active=false WHERE laboratory_id=$1 AND id=$2',[config.labId,newCustomer]);
 await assert.rejects(autorizarActorCaptura(owner,config,auth,selected),e=>e.status===403&&e.code==='NO_AUTORIZADO');
 // La base se comparte: otras pruebas de Captura toman el primer vínculo activo y necesitan una clínica activa con ficha.
 await owner.query('UPDATE customer_dentists SET active=false WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,newCustomer]);
});
test('R12: comandos se autorizan antes de parámetros y SQL definer no admite operación ajena',async()=>{
 const sinPermiso=await sesion('tecnico');
 const r=await http.post(sinPermiso,`/api/v1/captura/clientes/${randomUUID()}/politicas`,{});assert.equal(r.status,403);
 const runtime=poolRuntime(config);
 try{await assert.rejects(runtime.query('SELECT capture_set_dentist_branch($1,$2,$3,$4,NULL)',[USERS.admin,randomUUID(),customer,dentist]),e=>/NO_AUTORIZADO/.test(e.message));}
 finally{await runtime.end();}
});
test('R33: sucursal fija servidor, política requerida y alcance del personal',async()=>{
 const made=await http.post(admin,`/api/v1/captura/clientes/${customer}/sucursales`,{name:'Sucursal SINTÉTICA',address:null,phone:null,email:null,active:true,expected_revision:'0',reason:'Prueba SINTÉTICA'});
 assert.equal(made.status,200,JSON.stringify(made.body));branch=made.body.branch_id;
 const required=await guardarPolitica({branch_required:true});assert.equal(required.status,200,JSON.stringify(required.body));
 await assert.rejects(autorizarActorCaptura(owner,config,staffAuth,args()),e=>e.status===409&&e.subcode==='SUCURSAL_PENDIENTE');
 const linked=await http.post(admin,`/api/v1/captura/clientes/${customer}/dentistas/sucursal`,{dentist_id:dentist,branch_id:branch,reason:'Prueba SINTÉTICA'});assert.equal(linked.status,200,JSON.stringify(linked.body));
 const a=await autorizarActorCaptura(owner,config,staffAuth,args());assert.equal(a.customer_branch_id,branch);
 const scope=await http.post(admin,`/api/v1/captura/personal/${staffContext}/alcance`,{restrict_dentists:true,restrict_branches:true,dentist_ids:[dentist],branch_ids:[branch],reason:'Alcance SINTÉTICO'});assert.equal(scope.status,200,JSON.stringify(scope.body));
 const c=(await customerContext(owner,staffAuth,staffContext)).context;
 const order={order_id:randomUUID(),laboratory_id:config.labId,customer:{id:customer,kind:'clinic'},header:{requesting_dentist_id:dentist,customer_branch_id:branch}};
 assert.ok(authorizeOrder(c,'orders.read',order).allowed);assert.equal(authorizeOrder(c,'orders.economy.read',order).allowed,false);
 const empty=await http.post(admin,`/api/v1/captura/personal/${staffContext}/alcance`,{restrict_dentists:true,restrict_branches:true,dentist_ids:[],branch_ids:[],reason:'Alcance cerrado SINTÉTICO'});assert.equal(empty.status,200);
 await assert.rejects(autorizarActorCaptura(owner,config,staffAuth,args()),e=>e.status===403);
});
test('R33: el alcance del personal rechaza listas que no limitan, referencias dadas de baja y las de otra clínica, sin tocar lo guardado',async()=>{
 const enviar=b=>http.post(admin,`/api/v1/captura/personal/${staffContext}/alcance`,{restrict_dentists:true,restrict_branches:false,dentist_ids:[dentist],branch_ids:[],reason:'Alcance SINTÉTICO',...b});
 const guardado=async()=>(await owner.query(`SELECT dentist_scope_restricted d,branch_scope_restricted b,
  (SELECT array_agg(dentist_id::text ORDER BY dentist_id) FROM order_context_dentist_scope s WHERE (s.laboratory_id,s.context_id)=(c.laboratory_id,c.id)) ds,
  (SELECT count(*)::int FROM order_context_branch_scope s WHERE (s.laboratory_id,s.context_id)=(c.laboratory_id,c.id)) bs FROM order_contexts c WHERE c.id=$1`,[staffContext])).rows[0];
 const ok=await enviar({});assert.equal(ok.status,200,JSON.stringify(ok.body));
 const antes=await guardado();assert.deepEqual(antes,{d:true,b:false,ds:[dentist],bs:0});
 const ajeno=(await owner.query('SELECT d.id FROM dentists d WHERE d.laboratory_id=$1 AND NOT EXISTS(SELECT 1 FROM customer_dentists cd WHERE cd.laboratory_id=d.laboratory_id AND cd.dentist_id=d.id AND cd.customer_id=$2) LIMIT 1',[config.labId,customer])).rows[0].id;
 const baja=await http.post(admin,`/api/v1/captura/clientes/${customer}/sucursales`,{name:'Sucursal de baja SINTÉTICA',address:null,phone:null,email:null,active:false,expected_revision:'0',reason:'Prueba SINTÉTICA'});
 assert.equal(baja.status,200,JSON.stringify(baja.body));
 for(const [b,texto] of [[{restrict_dentists:false},/sin limitar el alcance/],[{dentist_ids:[ajeno]},/no es de esta clínica o está dado de baja/],
  [{restrict_branches:true,branch_ids:[baja.body.branch_id]},/no es de esta clínica o está dado de baja/]]){
  const r=await enviar(b);assert.deepEqual([r.status,r.body.code],[422,'ALCANCE_INVALIDO'],JSON.stringify(r.body));assert.match(r.body.message,texto);assert.deepEqual(await guardado(),antes);
 }
});
test('R229: no puede aplicar políticas clínicas a un independiente ni elegir quitar Órdenes',async()=>{
 const independent=(await owner.query("SELECT id FROM customers WHERE laboratory_id=$1 AND kind='independent_dentist' LIMIT 1",[config.labId])).rows[0].id;
 const r=await http.post(admin,`/api/v1/captura/clientes/${independent}/politicas`,policy());assert.equal(r.status,422,JSON.stringify(r.body));
 assert.equal(r.body.code,'SOLO_CLINICA');assert.match(r.body.message,/^.+ es un dentista independiente: no lleva políticas del portal ni personal\. Si trabaja con personal, dé de alta una clínica\.$/);
 const invisible=await guardarPolitica({visibility:['estado_cuenta']});assert.equal(invisible.status,422,JSON.stringify(invisible.body));assert.equal(invisible.body.code,'OPCION_NO_DISPONIBLE');assert.equal(invisible.body.message,'Esta opción no se ofrece: cada usuario de la clínica ve las órdenes que alcanza.');
 assert.equal((await guardarPolitica({visibility:[]})).status,422);
});
