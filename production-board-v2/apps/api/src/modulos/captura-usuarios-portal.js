import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {uuid,parse} from '../contracts.js';
import {ApiError} from '../security.js';
import {commandRoute,readRoute,receiptFrom,shortText,fail,labScope,limitParam} from '../comun.js';
import {fold,foldText} from '../dominio/crm.js';
import {customerContext} from '../customer-access.js';

const email=z.string().trim().max(255).regex(/^[^@\s]{1,64}@[^@\s]{1,190}$/);
const params=z.strictObject({id:uuid});
const errorCodes={NO_AUTORIZADO:403,AUTOMODIFICACION_NO_PERMITIDA:403,NO_ENCONTRADO:404,
 TRANSICION_INVALIDA:409,DATOS_INVALIDOS:422};
async function controlled(fn){
 try{return await fn();}catch(e){
  const m=e?.code==='P0001'?/^([A-Z_]+):/.exec(String(e.message)):null;
  if(m&&errorCodes[m[1]])throw new ApiError(errorCodes[m[1]],m[1]);
  throw e;
 }
}
export async function registrar({app,pool,config}){
 const command=commandRoute(app,pool,config),read=readRoute(app,pool,config),lab=config.labId;
 read('/api/v1/captura/usuarios-portal/opciones',['configuracion.usuarios'],async c=>{
  const clientes=(await c.query(`SELECT id,kind,display_name FROM customers WHERE laboratory_id=$1 AND active ORDER BY display_name,id`,[lab])).rows;
  const sucursales=(await c.query(`SELECT customer_id,id,name FROM customer_branches WHERE laboratory_id=$1 AND active ORDER BY name,id`,[lab])).rows;
  return{clientes,sucursales};
 });
 // ARR-06: los dentistas de un cliente se buscan con límite en vez de viajar todos en las opciones.
 read('/api/v1/captura/usuarios-portal/dentistas',['configuracion.usuarios'],async(c,req)=>{
  const q=parse(z.strictObject({customer_id:uuid,q:z.string().trim().max(100).optional(),ids:z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(,[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}){0,49}$/).optional(),limit:limitParam(50,20)}),req.query??{});
  const term=q.q?foldText(q.q)||null:null,ids=q.ids?q.ids.split(','):null;
  const items=(await c.query(`SELECT cd.customer_id,d.id,d.display_name FROM customer_dentists cd
   JOIN dentists d ON(d.laboratory_id,d.id)=(cd.laboratory_id,cd.dentist_id)
   WHERE cd.laboratory_id=$1 AND cd.customer_id=$2 AND cd.active AND d.active AND($3::uuid[] IS NULL OR d.id=ANY($3))
    AND($4::text IS NULL OR strpos(${fold("d.display_name")},$4)>0) ORDER BY d.display_name,d.id LIMIT $5`,[lab,q.customer_id,ids,term,q.limit])).rows;
  return{items};
 });
 // Solo administración del laboratorio: la recepción global no administra cuentas.
 read('/api/v1/captura/usuarios-portal',['configuracion.usuarios'],async(c,req)=>{
  const q=parse(z.strictObject({q:z.string().trim().max(120).optional()}),req.query??{}),term=q.q?foldText(q.q)||null:null;
  const items=(await c.query(`SELECT l.context_id,l.status,l.revision::text AS revision,i.customer_id,i.kind,i.dentist_id,
    u.id AS user_id,u.display_name,inv.email,i.dentist_restricted,i.branch_restricted,
    i.dentist_ids,i.branch_ids
   FROM capture_portal_lifecycle l JOIN capture_portal_invitation_intents i
     ON(i.laboratory_id,i.invitation_id)=(l.laboratory_id,l.invitation_id)
   JOIN user_invitations inv ON(inv.laboratory_id,inv.id)=(i.laboratory_id,i.invitation_id)
   JOIN order_contexts ctx ON(ctx.laboratory_id,ctx.id)=(l.laboratory_id,l.context_id)
   JOIN users u ON(u.laboratory_id,u.id)=(ctx.laboratory_id,ctx.user_id)
   WHERE l.laboratory_id=$1 AND($2::text IS NULL OR strpos(${fold('u.display_name')},$2)>0 OR strpos(${fold('inv.email')},$2)>0)
   ORDER BY lower(u.display_name),l.context_id LIMIT 201`,[lab,term])).rows;
  return{items:items.slice(0,200),truncated:items.length>200};
 });
 command('/api/v1/captura/usuarios-portal/:id/estado',{
  name:'cambiarEstadoUsuarioPortal',params,permissions:['configuracion.usuarios'],
  schema:z.strictObject({estado:z.enum(['activo','suspendido','baja']),motivo:shortText(500)}),
  receipt:receiptFrom({operation_id:z.string(),context_id:z.string(),estado:z.string(),revision:z.string()}),
  execute:async({client:c,auth,key,params:p,body})=>{
   const row=(await controlled(()=>c.query('SELECT capture_change_portal_user($1,$2,$3,$4,$5)::text AS revision',
    [auth.user_id,key,p.id,body.estado,body.motivo]))).rows[0];
   return{status:200,result:{operation_id:key,context_id:p.id,estado:body.estado,revision:row.revision}};
  },
 });
 // El administrador de clínica pide el alta; esta ruta no crea invitación ni usuario.
 command('/api/v1/captura/usuarios-portal/solicitudes',{
  name:'solicitarAltaUsuarioPortal',permissions:null,
  schema:z.strictObject({context_id:uuid,display_name:shortText(160),email,motivo:shortText(500)}),
  authorize:async({client:c,auth,body,lock})=>{
   const{context}=await customerContext(c,auth,body.context_id,{lock});
   if(context.kind!=='clinic_admin')throw new ApiError(403,'NO_AUTORIZADO');
  },
  receipt:receiptFrom({operation_id:z.string(),request_id:z.string(),status:z.string()}),
  execute:async({client:c,auth,key,body})=>{
   const id=randomUUID();
   await controlled(()=>c.query('SELECT capture_request_portal_user($1,$2,$3,$4,$5,$6,$7)',
    [auth.user_id,key,id,body.context_id,body.display_name,body.email,body.motivo]));
   return{status:201,result:{operation_id:key,request_id:id,status:'pendiente'}};
  },
 });
 read('/api/v1/captura/usuarios-portal/solicitudes',null,async(c,req,auth)=>{
  const administrator=labScope(auth,'configuracion.usuarios');
  let clinicContext=null;
  if(!administrator){
   const rawContext=req.query?.context_id;
   if(!uuid.safeParse(rawContext).success||req.query?.customer_id)fail(403,'NO_AUTORIZADO');
   const resolved=await customerContext(c,auth,rawContext);
   if(resolved.context.kind!=='clinic_admin')fail(403,'NO_AUTORIZADO');
   clinicContext=resolved.context;
  }
  const q=parse(z.strictObject({context_id:uuid.nullable().optional().default(null),customer_id:uuid.nullable().optional().default(null)}),req.query??{});
  if(!administrator){
   const context=clinicContext;
   if(context.kind!=='clinic_admin')fail(403,'NO_AUTORIZADO');
   const items=(await c.query(`SELECT id,display_name,email,reason,requested_at FROM capture_portal_user_requests
     WHERE laboratory_id=$1 AND customer_id=$2 ORDER BY requested_at DESC,id LIMIT 100`,[lab,context.customer_id])).rows;
   return{items};
  }
  const items=(await c.query(`SELECT id,customer_id,display_name,email,reason,requested_at FROM capture_portal_user_requests
   WHERE laboratory_id=$1 AND ($2::uuid IS NULL OR customer_id=$2) ORDER BY requested_at DESC,id LIMIT 200`,[lab,q.customer_id])).rows;
  return{items};
 });
}
