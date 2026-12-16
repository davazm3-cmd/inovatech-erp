import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {owner,sesion,nuevaApp,cliente,config} from './helpers.js';
import {createApp} from '../src/app.js';
import {capturarConfiguracion,restaurarConfiguracion} from './captura-configuracion-fixture.js';

const lab=config.labId,hash=x=>createHash('sha256').update(x).digest('hex');
let app,http,admin,recepcion;
before(async()=>{app=await nuevaApp();http=cliente(app);admin=await sesion('admin');recepcion=await sesion('recepcion');});
after(async()=>{await app.close();await owner.end();});
const one=async(sql,args)=>(await owner.query(sql,args)).rows[0];
const ok=(r,status=200)=>{assert.equal(r.status,status,JSON.stringify(r.body));return r.body;};
const invitation=async(portal)=>ok(await http.post(admin,'/api/v1/configuracion/invitaciones',{
 email:`portal-${randomUUID().slice(0,8)}@example.invalid`,display_name:`Portal de prueba ${randomUUID().slice(0,8)} · SINTÉTICO`,
 role_ids:[],portal}),201);
const accept=async inv=>{
 const subject=`ca028-${randomUUID()}`;
 const r=await owner.query('SELECT usuario,invitacion FROM accept_user_invitation($1,$2,$3)',[hash(inv.codigo),config.issuer,subject]);
 assert.equal(r.rows[0].invitacion,inv.invitation_id);
 return r.rows[0].usuario;
};

test('CA-028: laboratorio invita, OIDC crea contexto aislado; clínica solo solicita; suspensión y baja conservan historia',async()=>{
 const clinic=await one(`SELECT cu.id,cd.dentist_id FROM customers cu JOIN customer_dentists cd
  ON(cd.laboratory_id,cd.customer_id)=(cu.laboratory_id,cu.id)
  WHERE cu.laboratory_id=$1 AND cu.kind='clinic' AND cu.active AND cd.active ORDER BY cu.id LIMIT 1`,[lab]);
 assert.ok(clinic,'hay clínica y dentista sintéticos');
 const base={customer_id:clinic.id,dentist_id:null,dentist_ids:[],branch_ids:[],dentist_restricted:false,branch_restricted:false,reason:'Alta de portal CA-028 · SINTÉTICO'};
 const forbidden=await http.post(recepcion,'/api/v1/configuracion/invitaciones',{
  email:`sin-facultad-${randomUUID().slice(0,8)}@example.invalid`,display_name:'Sin facultad',role_ids:[],portal:{...base,kind:'clinic_admin'}});
 assert.equal(forbidden.status,403,'el contexto global de Recepción no administra cuentas');
 const illegal=await http.post(admin,'/api/v1/configuracion/invitaciones',{
  email:`roles-${randomUUID().slice(0,8)}@example.invalid`,display_name:'Sin facultad interna',role_ids:[randomUUID()],portal:{...base,kind:'clinic_admin'}});
 assert.ok([403,422].includes(illegal.status),'el portal no recibe roles internos');
 const inv=await invitation({...base,kind:'clinic_admin'});
 assert.match(inv.codigo,/^[A-Za-z0-9_-]{43}$/);
 const user=await accept(inv);
 const correo=(await one('SELECT email FROM user_invitations WHERE laboratory_id=$1 AND id=$2',[lab,inv.invitation_id])).email;
 const hallado=await http.get(admin,`/api/v1/captura/usuarios-portal?q=${encodeURIComponent(correo)}`);assert.equal(hallado.status,200,JSON.stringify(hallado.body));
 assert.deepEqual(hallado.body.items.map(x=>x.email),[correo]);assert.equal(hallado.body.truncated,false);
 assert.deepEqual((await http.get(admin,'/api/v1/captura/usuarios-portal?q=nadie-con-este-nombre')).body.items,[]);
 const ctx=await one(`SELECT c.id,c.kind,c.customer_id,c.active,l.status,l.revision::text AS revision
  FROM order_contexts c JOIN capture_portal_lifecycle l ON(l.laboratory_id,l.context_id)=(c.laboratory_id,c.id)
  WHERE c.laboratory_id=$1 AND c.user_id=$2`,[lab,user]);
 assert.deepEqual([ctx.kind,ctx.customer_id,ctx.active,ctx.status],['clinic_admin',clinic.id,true,'activo']);
 const grants=(await owner.query('SELECT permission FROM order_context_grants WHERE laboratory_id=$1 AND context_id=$2 ORDER BY permission',[lab,ctx.id])).rows.map(x=>x.permission);
 assert.deepEqual(grants,['orders.create','orders.economy.read','orders.read']);
 assert.equal((await one('SELECT count(*)::int n FROM user_roles WHERE laboratory_id=$1 AND user_id=$2',[lab,user])).n,0);
 await assert.rejects(owner.query('INSERT INTO user_roles(laboratory_id,user_id,role_id) SELECT $1,$2,id FROM roles WHERE laboratory_id=$1 LIMIT 1',[lab,user]),/PERMISO_PROTEGIDO/);
 const portalSession=await sesion(user);
 const requestBody={context_id:ctx.id,display_name:'Personal solicitado · SINTÉTICO',email:`solicitud-${randomUUID().slice(0,8)}@example.invalid`,motivo:'Necesita capturar pedidos'};
 const requested=ok(await http.post(portalSession,'/api/v1/captura/usuarios-portal/solicitudes',requestBody),201);
 assert.equal(requested.status,'pendiente');
 assert.equal((await one('SELECT customer_id FROM capture_portal_user_requests WHERE laboratory_id=$1 AND id=$2',[lab,requested.request_id])).customer_id,clinic.id);
 assert.equal((await http.post(portalSession,'/api/v1/captura/usuarios-portal/solicitudes',{...requestBody,context_id:randomUUID()})).status,403);
 assert.equal((await http.post(portalSession,`/api/v1/captura/usuarios-portal/${ctx.id}/estado`,{estado:'suspendido',motivo:'Prueba'})).status,403);
 const suspended=ok(await http.post(admin,`/api/v1/captura/usuarios-portal/${ctx.id}/estado`,{estado:'suspendido',motivo:'Suspensión de prueba'}));
 assert.equal(suspended.revision,'2');
 assert.equal((await http.get(portalSession,`/api/v1/captura/usuarios-portal/solicitudes?context_id=${ctx.id}`)).status,401,'sesión revocada');
 assert.equal((await one('SELECT active FROM order_contexts WHERE laboratory_id=$1 AND id=$2',[lab,ctx.id])).active,false);
 ok(await http.post(admin,`/api/v1/captura/usuarios-portal/${ctx.id}/estado`,{estado:'activo',motivo:'Reactivación de prueba'}));
 ok(await http.post(admin,`/api/v1/captura/usuarios-portal/${ctx.id}/estado`,{estado:'baja',motivo:'Baja de prueba'}));
 assert.equal((await http.post(admin,`/api/v1/captura/usuarios-portal/${ctx.id}/estado`,{estado:'activo',motivo:'No revive'})).body.code,'TRANSICION_INVALIDA');
 const actions=(await owner.query("SELECT action FROM audit_entries WHERE laboratory_id=$1 AND entity_id=$2 AND action LIKE 'usuario_portal_%' ORDER BY occurred_at",[lab,ctx.id])).rows.map(x=>x.action);
 assert.deepEqual(actions,['usuario_portal_alta','usuario_portal_suspendido','usuario_portal_activo','usuario_portal_baja']);
});

test('CA-028: personal restringido no recibe economía; referencias ajenas se rechazan',async()=>{
 const clinic=await one(`SELECT cu.id,cd.dentist_id FROM customers cu JOIN customer_dentists cd
  ON(cd.laboratory_id,cd.customer_id)=(cu.laboratory_id,cu.id)
  WHERE cu.laboratory_id=$1 AND cu.kind='clinic' AND cu.active AND cd.active ORDER BY cu.id LIMIT 1`,[lab]);
 const base={customer_id:clinic.id,kind:'clinic_staff',dentist_id:null,dentist_ids:[clinic.dentist_id],branch_ids:[],
  dentist_restricted:true,branch_restricted:false,reason:'Alcance CA-028 · SINTÉTICO'};
 const inv=await invitation(base),user=await accept(inv);
 const ctx=await one('SELECT id,dentist_scope_restricted FROM order_contexts WHERE laboratory_id=$1 AND user_id=$2',[lab,user]);
 assert.equal(ctx.dentist_scope_restricted,true);
 assert.deepEqual((await owner.query('SELECT dentist_id FROM order_context_dentist_scope WHERE laboratory_id=$1 AND context_id=$2',[lab,ctx.id])).rows.map(x=>x.dentist_id),[clinic.dentist_id]);
 assert.deepEqual((await owner.query('SELECT permission FROM order_context_grants WHERE laboratory_id=$1 AND context_id=$2 ORDER BY permission',[lab,ctx.id])).rows.map(x=>x.permission),['orders.create','orders.read']);
 const alien=await http.post(admin,'/api/v1/configuracion/invitaciones',{
  email:`ajeno-${randomUUID().slice(0,8)}@example.invalid`,display_name:'Ámbito ajeno',role_ids:[],portal:{...base,dentist_ids:[randomUUID()]}});
 assert.equal(alien.body.code,'ALCANCE_INVALIDO');
});

test('CA-028: administrador de clínica consume la invitación OIDC sin segundo factor; suspender corta la sesión',async()=>{
 const clinic=await one(`SELECT id FROM customers WHERE laboratory_id=$1 AND kind='clinic' AND active ORDER BY id LIMIT 1`,[lab]);
 const attempts=new Map();let nextClaims={};
 const provider={actual:()=>({}),obtener:async()=>({}),calentar(){},cerrar(){},
  urlAutorizacion:(_config,p)=>{attempts.set(p.state,{nonce:p.nonce,claims:nextClaims});return new URL(`http://proveedor.invalid/auth?state=${p.state}`);},
  canjear:async(_config,url,{expectedState,expectedNonce})=>{
   const state=url.searchParams.get('state'),a=attempts.get(state);
   assert.equal(state,expectedState);assert.equal(a.nonce,expectedNonce);attempts.delete(state);return a.claims;
  },urlCierre:()=>new URL('http://proveedor.invalid/logout')};
 const strict=await createApp(config,{oidc:provider});
 const cookie=(r,name)=>[].concat(r.headers['set-cookie']??[]).find(x=>x.startsWith(`${name}=`))?.split(';')[0];
 const post=(url,payload,headers={})=>strict.inject({method:'POST',url,payload,headers});
 try{
  const portal={customer_id:clinic.id,kind:'clinic_admin',dentist_id:null,dentist_ids:[],branch_ids:[],
   dentist_restricted:false,branch_restricted:false,reason:'Seguridad CA-028 · SINTÉTICO'};
  const invitation=await post('/api/v1/configuracion/invitaciones',{
   email:`mfa-${randomUUID().slice(0,8)}@example.invalid`,display_name:'Portal MFA · SINTÉTICO',role_ids:[],portal},
   {cookie:`innovatech_session=${admin.token}`,origin:config.origin,'x-csrf-token':admin.csrf,'idempotency-key':randomUUID()});
  assert.equal(invitation.statusCode,201,invitation.body);
  const inv=invitation.json();
  const attempt=async(claims)=>{
   nextClaims={sub:`ca028-mfa-${randomUUID()}`,...claims};
   const form=await post('/auth/invitacion',`codigo=${encodeURIComponent(inv.codigo)}`,
    {'content-type':'application/x-www-form-urlencoded',origin:config.origin});
   assert.equal(form.statusCode,303,form.body);
   const state=new URL(form.headers.location).searchParams.get('state');
   return strict.inject({url:`/auth/callback?code=falso&state=${encodeURIComponent(state)}`,
    headers:{cookie:cookie(form,'innovatech_oidc'),'sec-fetch-mode':'navigate',accept:'text/html'}});
  };
  // Punto 1 de CAPTURA-DECISIONES-CIERRE: nadie entra con segundo factor; basta la contraseña del proveedor.
  const accepted=await attempt({amr:['pwd']});
  assert.equal(accepted.statusCode,302,accepted.body);
  assert.equal((await one('SELECT status FROM user_invitations WHERE laboratory_id=$1 AND id=$2',[lab,inv.invitation_id])).status,'vinculada');
  const acceptedCookie=cookie(accepted,'innovatech_session');assert.ok(acceptedCookie);
  const subject=nextClaims.sub,user=await one('SELECT user_id FROM user_identities WHERE issuer=$1 AND subject=$2',[config.issuer,subject]);
  const context=await one('SELECT id FROM order_contexts WHERE laboratory_id=$1 AND user_id=$2',[lab,user.user_id]);
  const stateHeaders={cookie:`innovatech_session=${admin.token}`,origin:config.origin,'x-csrf-token':admin.csrf,'idempotency-key':randomUUID()};
  const suspended=await post(`/api/v1/captura/usuarios-portal/${context.id}/estado`,{estado:'suspendido',motivo:'Suspensión OIDC CA-028 · SINTÉTICO'},stateHeaders);
  assert.equal(suspended.statusCode,200,suspended.body);
  assert.equal((await strict.inject({url:'/api/v1/session',headers:{cookie:acceptedCookie}})).statusCode,401,'la sesión anterior se revoca');
  const login=async()=>{
   nextClaims={sub:subject,amr:['pwd']};
   const start=await strict.inject({url:'/auth/login',headers:{'sec-fetch-mode':'navigate',accept:'text/html'}});
   assert.equal(start.statusCode,302,start.body);
   const state=new URL(start.headers.location).searchParams.get('state');
   return strict.inject({url:`/auth/callback?code=falso&state=${encodeURIComponent(state)}`,
    headers:{cookie:cookie(start,'innovatech_oidc'),'sec-fetch-mode':'navigate',accept:'text/html'}});
  };
  const blocked=await login();assert.equal(blocked.statusCode,403,blocked.body);
  assert.equal(cookie(blocked,'innovatech_session'),undefined,'la cuenta suspendida no abre otra sesión');
  const reactivated=await post(`/api/v1/captura/usuarios-portal/${context.id}/estado`,{estado:'activo',motivo:'Reactivación OIDC CA-028 · SINTÉTICO'}, {...stateHeaders,'idempotency-key':randomUUID()});
  assert.equal(reactivated.statusCode,200,reactivated.body);
  const entered=await login();assert.equal(entered.statusCode,302,entered.body);
  assert.equal((await strict.inject({url:'/api/v1/session',headers:{cookie:cookie(entered,'innovatech_session')}})).statusCode,200);
 }finally{await strict.close();}
});

// ── S20 tarea 3 · CA-028: motivos auditados, alcance por sucursal, economía, independientes y administrador de clínica ──
const clinicWithDentist=()=>one(`SELECT cu.id,cd.dentist_id FROM customers cu JOIN customer_dentists cd
 ON(cd.laboratory_id,cd.customer_id)=(cu.laboratory_id,cu.id)
 WHERE cu.laboratory_id=$1 AND cu.kind='clinic' AND cu.active AND cd.active ORDER BY cu.id LIMIT 1`,[lab]);
const portalBase=(customer,over={})=>({customer_id:customer,dentist_id:null,dentist_ids:[],branch_ids:[],dentist_restricted:false,branch_restricted:false,
 reason:`Motivo CA-028 ${randomUUID().slice(0,8)} · SINTÉTICO`,...over});
const intentCount=async()=>(await one('SELECT count(*)::int n FROM capture_portal_invitation_intents WHERE laboratory_id=$1',[lab])).n;
const invitationCount=async()=>(await one('SELECT count(*)::int n FROM user_invitations WHERE laboratory_id=$1',[lab])).n;
const contextOf=user=>one('SELECT id,kind,customer_id,branch_scope_restricted,dentist_scope_restricted FROM order_contexts WHERE laboratory_id=$1 AND user_id=$2',[lab,user]);
// Ejecuta una sentencia en una transacción que siempre se revierte; devuelve 'ACEPTADO' o el mensaje de la base.
const tryRolledBack=async(sql,args,role=null)=>{
 const c=await owner.connect();
 try{await c.query('BEGIN');if(role==='innovatech_api')await c.query("SELECT set_config('innovatech.laboratory_id',$1,true)",[lab]);if(role)await c.query(`SET LOCAL ROLE ${role}`);await c.query(sql,args);return 'ACEPTADO';}
 catch(e){return String(e.message);}
 finally{await c.query('ROLLBACK').catch(()=>{});c.release();}
};

test('CA-028: el motivo de cada paso queda en audit_entries (alta preparada, alta, suspendido, activo, baja, solicitud)',async()=>{
 const clinic=await clinicWithDentist();
 const tag=randomUUID().slice(0,8);
 const base=portalBase(clinic.id,{kind:'clinic_admin',reason:`Alta motivo ${tag} · SINTÉTICO`});
 const inv=await invitation(base),user=await accept(inv),ctx=await contextOf(user);
 const portalSession=await sesion(user);
 const requestReason=`Solicitud motivo ${tag} · SINTÉTICO`;
 const requested=ok(await http.post(portalSession,'/api/v1/captura/usuarios-portal/solicitudes',{
  context_id:ctx.id,display_name:'Personal solicitado · SINTÉTICO',email:`sol-${tag}@example.invalid`,motivo:requestReason}),201);
 const steps=[['suspendido',`Suspensión motivo ${tag} · SINTÉTICO`],['activo',`Reactivación motivo ${tag} · SINTÉTICO`],['baja',`Baja motivo ${tag} · SINTÉTICO`]];
 for(const[estado,motivo]of steps)ok(await http.post(admin,`/api/v1/captura/usuarios-portal/${ctx.id}/estado`,{estado,motivo}));
 const audit=async(entity,action)=>(await owner.query('SELECT data FROM audit_entries WHERE laboratory_id=$1 AND entity_id=$2 AND action=$3 ORDER BY occurred_at',[lab,entity,action])).rows.map(r=>r.data.reason);
 assert.deepEqual(await audit(inv.invitation_id,'alta_portal_preparada'),[base.reason],'alta preparada');
 assert.deepEqual(await audit(ctx.id,'usuario_portal_alta'),[base.reason],'alta al activar');
 for(const[estado,motivo]of steps)assert.deepEqual(await audit(ctx.id,`usuario_portal_${estado}`),[motivo],estado);
 assert.deepEqual(await audit(requested.request_id,'alta_portal_solicitada'),[requestReason],'solicitud del administrador de clínica');
 assert.equal((await one('SELECT reason FROM capture_portal_invitation_intents WHERE laboratory_id=$1 AND invitation_id=$2',[lab,inv.invitation_id])).reason,base.reason);
});

test('CA-028: personal restringido a sucursales conserva la restricción en contexto y alcance',async()=>{
 const base=await clinicWithDentist(),branchId=randomUUID();
 await owner.query("INSERT INTO customer_branches(laboratory_id,id,customer_id,name,active,revision) VALUES($1,$2,$3,'Sucursal CA-028 · SINTÉTICO',true,1)",[lab,branchId,base.id]);
 const clinic={id:base.id,branch_id:branchId};
 const user=await accept(await invitation(portalBase(clinic.id,{kind:'clinic_staff',branch_ids:[clinic.branch_id],branch_restricted:true})));
 const ctx=await contextOf(user);
 assert.equal(ctx.branch_scope_restricted,true);
 assert.equal(ctx.dentist_scope_restricted,false);
 assert.deepEqual((await owner.query('SELECT branch_id FROM order_context_branch_scope WHERE laboratory_id=$1 AND context_id=$2',[lab,ctx.id])).rows.map(r=>r.branch_id),[clinic.branch_id]);
 assert.equal((await one('SELECT count(*)::int n FROM order_context_dentist_scope WHERE laboratory_id=$1 AND context_id=$2',[lab,ctx.id])).n,0);
 assert.deepEqual((await owner.query('SELECT permission FROM order_context_grants WHERE laboratory_id=$1 AND context_id=$2 ORDER BY permission',[lab,ctx.id])).rows.map(r=>r.permission),['orders.create','orders.read']);
});

test('CA-028: no se concede economía ni permisos internos al personal de clínica',async()=>{
 const clinic=await clinicWithDentist();
 // (a) HTTP: roles internos (inexistentes y reales) y campos de concesión ajenos al esquema se rechazan sin crear nada.
 const realRole=await one('SELECT id FROM roles WHERE laboratory_id=$1 ORDER BY id LIMIT 1',[lab]);
 const intents0=await intentCount(),invitations0=await invitationCount();
 const attempts=[
  {role_ids:[realRole.id],portal:portalBase(clinic.id,{kind:'clinic_staff'})},
  {role_ids:[],portal:{...portalBase(clinic.id,{kind:'clinic_staff'}),grants:['orders.economy.read']}},
  {role_ids:[],portal:{...portalBase(clinic.id,{kind:'clinic_staff'}),permissions:['orders.economy.read']}},
  {role_ids:[],portal:portalBase(clinic.id,{kind:'clinic_staff'}),grants:['orders.economy.read']},
 ];
 for(const extra of attempts){
  const r=await http.post(admin,'/api/v1/configuracion/invitaciones',{email:`econ-${randomUUID().slice(0,8)}@example.invalid`,display_name:'Economía rechazada · SINTÉTICO',...extra});
  assert.ok([400,403,422].includes(r.status),`rechazo ${JSON.stringify(Object.keys(extra))}: ${r.status} ${JSON.stringify(r.body)}`);
 }
 assert.equal(await intentCount(),intents0,'ninguna intención creada');
 assert.equal(await invitationCount(),invitations0,'ninguna invitación creada');
 // (b) Tras activar: el trabajo de la API (rol innovatech_api) y los permisos internos de usuario quedan bloqueados por la base.
 const user=await accept(await invitation(portalBase(clinic.id,{kind:'clinic_staff'})));
 const ctx=await contextOf(user);
 assert.deepEqual((await owner.query('SELECT permission FROM order_context_grants WHERE laboratory_id=$1 AND context_id=$2 ORDER BY permission',[lab,ctx.id])).rows.map(r=>r.permission),['orders.create','orders.read']);
 const insertGrant="INSERT INTO order_context_grants(laboratory_id,context_id,permission) VALUES($1,$2,'orders.economy.read')";
 assert.match(await tryRolledBack(insertGrant,[lab,ctx.id],'innovatech_api'),/NO_AUTORIZADO/,'S34-T1: la base rechaza economía en un contexto de personal de clínica, también para el rol de la API');
 const labCtx=await one("SELECT id FROM order_contexts WHERE laboratory_id=$1 AND kind='lab_staff' ORDER BY id LIMIT 1",[lab]);
 assert.match(await tryRolledBack(insertGrant,[lab,labCtx.id],'innovatech_api'),/manual grant scope denied/,'rol de la API no puede conceder economía a un contexto');
 const permission=(await one("SELECT code FROM permissions WHERE code LIKE 'configuracion.%' ORDER BY code LIMIT 1")).code;
 assert.match(await tryRolledBack("INSERT INTO user_grants(id,laboratory_id,user_id,permission,scope) VALUES(gen_random_uuid(),$1,$2,$3,'laboratorio')",[lab,user,permission]),/PERMISO_PROTEGIDO/);
});

test('CA-028: independiente con portal de independientes apagado se rechaza sin intención',async()=>{
 const indep=await one(`SELECT cu.id,cd.dentist_id FROM customers cu JOIN customer_dentists cd ON(cd.laboratory_id,cd.customer_id)=(cu.laboratory_id,cu.id)
  JOIN dentists d ON(d.laboratory_id,d.id)=(cd.laboratory_id,cd.dentist_id)
  WHERE cu.laboratory_id=$1 AND cu.kind='independent_dentist' AND cu.active AND cd.active AND d.active ORDER BY cu.id LIMIT 1`,[lab]);
 assert.ok(indep,'hay dentista independiente sintético');
 const snapshot=await capturarConfiguracion(owner,lab,['clientes.independientes']);
 assert.equal(snapshot.length,1);
 try{
  const current=(await http.get(admin,'/api/v1/configuracion/ajustes/clientes.independientes')).body;
  if(current.payload.portal_independientes!==false)
   ok(await http.post(admin,'/api/v1/configuracion/ajustes/clientes.independientes',{expected_revision:current.revision,payload:{...current.payload,portal_independientes:false},reason:'CA-028 apagado SINTÉTICO'}));
  const intents0=await intentCount(),invitations0=await invitationCount();
  const r=await http.post(admin,'/api/v1/configuracion/invitaciones',{email:`indep-${randomUUID().slice(0,8)}@example.invalid`,display_name:'Independiente apagado · SINTÉTICO',role_ids:[],
   portal:portalBase(indep.id,{kind:'independent_dentist',dentist_id:indep.dentist_id})});
  assert.equal(r.status,422,JSON.stringify(r.body));
  assert.equal(r.body.code,'OPCION_NO_DISPONIBLE');
  assert.equal(r.body.message,'Este laboratorio no ofrece el portal a sus dentistas independientes: el laboratorio captura sus pedidos.','V-317 literal');
  assert.equal(await intentCount(),intents0);
  assert.equal(await invitationCount(),invitations0,'la invitación se revierte con la intención');
 }finally{await restaurarConfiguracion(owner,lab,admin.user,snapshot);}
});

test('CA-028: personal de clínica sobre un dentista independiente es ROL_INVALIDO sin intención',async()=>{
 const indep=await one("SELECT id FROM customers WHERE laboratory_id=$1 AND kind='independent_dentist' AND active ORDER BY id LIMIT 1",[lab]);
 assert.ok(indep,'hay dentista independiente sintético');
 const intents0=await intentCount(),invitations0=await invitationCount();
 const r=await http.post(admin,'/api/v1/configuracion/invitaciones',{email:`rol-${randomUUID().slice(0,8)}@example.invalid`,display_name:'Rol inválido · SINTÉTICO',role_ids:[],
  portal:portalBase(indep.id,{kind:'clinic_staff'})});
 assert.equal(r.status,422,JSON.stringify(r.body));
 assert.equal(r.body.code,'ROL_INVALIDO');
 assert.equal(await intentCount(),intents0);
 assert.equal(await invitationCount(),invitations0);
});

test('CA-028: el administrador de clínica no invita (403 sin rastro) y su solicitud sí queda',async()=>{
 const clinic=await clinicWithDentist();
 const user=await accept(await invitation(portalBase(clinic.id,{kind:'clinic_admin'})));
 const ctx=await contextOf(user),clinicSession=await sesion(user);
 const intents0=await intentCount(),invitations0=await invitationCount();
 const email=`sin-invitar-${randomUUID().slice(0,8)}@example.invalid`;
 const r=await http.post(clinicSession,'/api/v1/configuracion/invitaciones',{email,display_name:'No debe existir · SINTÉTICO',role_ids:[],portal:portalBase(clinic.id,{kind:'clinic_staff'})});
 assert.equal(r.status,403,JSON.stringify(r.body));
 assert.equal(await intentCount(),intents0);
 assert.equal(await invitationCount(),invitations0);
 assert.equal((await one('SELECT count(*)::int n FROM user_invitations WHERE laboratory_id=$1 AND email=$2',[lab,email])).n,0);
 const sol=ok(await http.post(clinicSession,'/api/v1/captura/usuarios-portal/solicitudes',{context_id:ctx.id,display_name:'Personal solicitado · SINTÉTICO',
  email:`solicitado-${randomUUID().slice(0,8)}@example.invalid`,motivo:'Necesita capturar pedidos · SINTÉTICO'}),201);
 assert.equal(sol.status,'pendiente');
 assert.equal(await intentCount(),intents0,'la solicitud no crea intención');
 assert.equal(await invitationCount(),invitations0,'la solicitud no crea invitación');
});
