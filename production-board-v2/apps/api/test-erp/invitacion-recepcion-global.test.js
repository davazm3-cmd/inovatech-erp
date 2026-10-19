import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {owner,sesion,nuevaApp,cliente,config} from './helpers.js';

// CA-027 (188): la invitación propone la recepción global como propone los roles; al aceptarla, la persona queda con su
// contexto de recepción (grants de captura y bitácora). Sin la propuesta no hay contexto; el portal nunca la recibe.
const lab=config.labId,hash=x=>createHash('sha256').update(x).digest('hex');
let app,http,admin;
before(async()=>{app=await nuevaApp();http=cliente(app);admin=await sesion('admin');});
after(async()=>{await app.close();await owner.end();});
const one=async(sql,args)=>(await owner.query(sql,args)).rows[0];
const invitar=async extra=>http.post(admin,'/api/v1/configuracion/invitaciones',{
 email:`recepcion-${randomUUID().slice(0,8)}@example.invalid`,display_name:`Recepción de prueba ${randomUUID().slice(0,8)} · SINTÉTICO`,role_ids:[],...extra});
const aceptar=async inv=>(await owner.query('SELECT usuario FROM accept_user_invitation($1,$2,$3)',[hash(inv.codigo),config.issuer,`ca027-inv-${randomUUID()}`])).rows[0].usuario;
const contexto=user=>one(`SELECT c.id,c.active FROM order_contexts c WHERE c.laboratory_id=$1 AND c.user_id=$2
 AND c.kind='lab_staff' AND c.customer_id IS NULL AND c.capture_duty='reception'`,[lab,user]);

test('CA-027: la invitación con recepción global deja a la persona con su contexto de recepción al aceptar',async()=>{
 const r=await invitar({recepcion_global:true});
 assert.equal(r.status,201,JSON.stringify(r.body));
 const listada=(await http.get(admin,'/api/v1/configuracion/invitaciones')).body.items.find(i=>i.id===r.body.invitation_id);
 assert.equal(listada.recepcion_global,true,'la lista de invitaciones la muestra');
 const user=await aceptar(r.body);
 const ctx=await contexto(user);
 assert.ok(ctx?.active,'contexto de recepción activo');
 const grants=(await owner.query('SELECT permission FROM order_context_grants WHERE laboratory_id=$1 AND context_id=$2 ORDER BY permission',[lab,ctx.id])).rows.map(x=>x.permission);
 assert.deepEqual(grants,['orders.create','orders.read']);
 const bitacora=await one(`SELECT actor_id,data FROM audit_entries WHERE laboratory_id=$1 AND entity='contexto_recepcion' AND entity_id=$2 AND action='recepcion_global_asignada'`,[lab,ctx.id]);
 assert.equal(bitacora.data.invitation_id,r.body.invitation_id);
 const contextos=(await http.get(await sesion(user),'/api/v1/captura/contextos')).body.items;
 assert.ok(contextos.some(c=>c.context_id===ctx.id),'la Captura le ofrece el contexto');
});

test('CA-027: sin la propuesta no hay contexto, y una cuenta del portal no la recibe',async()=>{
 const r=await invitar({});
 assert.equal(r.status,201,JSON.stringify(r.body));
 assert.equal(await contexto(await aceptar(r.body)),undefined);
 const clinic=await one(`SELECT id FROM customers WHERE laboratory_id=$1 AND kind='clinic' AND active ORDER BY id LIMIT 1`,[lab]);
 const portal=await invitar({recepcion_global:true,portal:{customer_id:clinic.id,kind:'clinic_admin',dentist_id:null,dentist_ids:[],branch_ids:[],
  dentist_restricted:false,branch_restricted:false,reason:'Portal con recepción · SINTÉTICO'}});
 assert.equal(portal.status,403,JSON.stringify(portal.body));
});
