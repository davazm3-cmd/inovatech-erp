import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {uuid,parse,textoCaptura,motivoCaptura} from '../contracts.js';
import {readRoute,commandRoute,receiptFrom,audit,fail,labToday,currentSettings} from '../comun.js';
import {customerContext} from '../customer-access.js';
import {verImportes} from '../order-access.js';
import {CARGOS_SQL,dinero,estadoCobro} from '../dominio/crm.js';
import {ApiError} from '../security.js';
const ids=z.array(uuid).max(200).refine(a=>new Set(a).size===a.length);
const expected=z.string().regex(/^(0|[1-9][0-9]{0,17})$/);
const reason=motivoCaptura().min(1);
// Rechazos esperados de las funciones controladas. Nunca exponer mensaje SQL completo.
// Textos literales de la SPEC (V-305, V-306): el mensaje no lleva prefijo de código.
const textoSoloClinica=cliente=>`${cliente} es un dentista independiente: no lleva políticas del portal ni personal. Si trabaja con personal, dé de alta una clínica.`;
const MOTIVO_ORDENES='cada usuario de la clínica ve las órdenes que alcanza';
const textoOpcionNoDisponible=motivo=>`Esta opción no se ofrece: ${motivo}.`;
async function controlada(c,sql,args,cliente='Este cliente'){
 try{return await c.query(sql,args);}catch(e){
  if(e.code==='23503')fail(422,'DATOS_INVALIDOS','La referencia no pertenece a este cliente.');
  if(e.code==='23514')fail(422,'DATOS_INVALIDOS','La configuración no cumple las reglas de captura.');
  for(const [code,status] of [['REVISION_CAMBIO',409],['NO_ENCONTRADO',404],['SOLO_CLINICA',422],['SUCURSAL_INVALIDA',422],['USUARIO_INVALIDO',422],['CONFIGURACION_PENDIENTE',409]])
   if(e.message===code&&code==='SOLO_CLINICA')throw new ApiError(status,code,textoSoloClinica(cliente));
   if(e.message===code)fail(status,code,code==='REVISION_CAMBIO'?'La configuración cambió; vuelva a consultarla.':'No se puede completar esta operación con las referencias indicadas.');
  throw e;
 }
}
export async function registrar({app,pool,config}){
 const read=readRoute(app,pool,config),command=commandRoute(app,pool,config);
 const params=z.strictObject({id:uuid});
 read('/api/v1/captura/politicas/opciones',['configuracion.gestionar'],async c=>({
  clientes:(await c.query("SELECT id,display_name FROM customers WHERE laboratory_id=$1 AND kind='clinic' AND active ORDER BY display_name,id",[config.labId])).rows,
  destinatarios:(await c.query(`SELECT oc.customer_id,u.id,u.display_name FROM order_contexts oc
   JOIN users u ON(u.laboratory_id,u.id)=(oc.laboratory_id,oc.user_id)
   WHERE oc.laboratory_id=$1 AND oc.active AND u.active AND oc.kind IN ('clinic_admin','clinic_staff','clinic_dentist')
   ORDER BY u.display_name,u.id`,[config.labId])).rows,
 }));
 read('/api/v1/captura/cuenta',null,async(c,req,auth)=>{
  const {context,customer}=await customerContext(c,auth,req.headers['x-order-context']);
  // Decisión de David (2026-10-22, pendiente 1): la casilla «Mis dentistas ven los precios» (27c) abre también el estado de
  // cuenta de la clínica a su personal y dentistas; sin ella solo lo ven la administración y el dentista independiente.
  if(!customer||!verImportes(context)||!context.permissions.includes('orders.read'))throw new ApiError(403,'NO_AUTORIZADO');
  if(context.kind!=='independent_dentist'){
   const policy=(await c.query('SELECT capture_confirmed_at,visibility FROM customer_portal_settings WHERE laboratory_id=$1 AND customer_id=$2',
    [config.labId,customer.id])).rows[0];
   if(!policy?.capture_confirmed_at||!policy.visibility?.includes('estado_cuenta'))throw new ApiError(403,'NO_AUTORIZADO');
  }
  const summary=(await c.query(`WITH x AS (${CARGOS_SQL} AND ch.customer_id=$2)
   SELECT count(*)::int AS cargos,${dinero('sum(balance)')} AS saldo,
    ${dinero('sum(balance) FILTER (WHERE due_date<$3::date AND balance>0 AND NOT por_decidir)')} AS vencido,
    ${dinero('sum(balance) FILTER (WHERE por_decidir)')} AS saldo_en_revision FROM x`,
   [config.labId,customer.id,await labToday(c,config)])).rows[0];
  const orders=(await c.query(`WITH x AS (${CARGOS_SQL} AND ch.customer_id=$2 AND ch.kind='orden')
   SELECT x.order_id,oa.folio AS orden_folio,d.display_name AS dentista,
    ${dinero('sum(x.amount)')} AS importe,${dinero('sum(x.amount-x.credited-x.balance)')} AS pagos,
    ${dinero('sum(x.credited)')} AS notas_credito,
    ${dinero('sum(x.balance)')} AS saldo,${dinero('sum(x.balance) FILTER (WHERE x.por_decidir)')} AS saldo_en_revision
   FROM x JOIN orders o ON(o.laboratory_id,o.id)=($1,x.order_id)
    JOIN order_header_versions h ON(h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision)
    JOIN dentists d ON(d.laboratory_id,d.id)=(h.laboratory_id,h.requesting_dentist_id)
    LEFT JOIN order_admin oa ON(oa.laboratory_id,oa.order_id)=(o.laboratory_id,o.id)
   GROUP BY x.order_id,oa.folio,d.display_name ORDER BY oa.folio DESC NULLS LAST,x.order_id`,
   [config.labId,customer.id])).rows;
  const payments=(await c.query(`SELECT folio,received_on::text AS fecha,amount::text AS monto,method AS metodo
   FROM payments WHERE laboratory_id=$1 AND customer_id=$2 AND reversed_at IS NULL
   ORDER BY received_on DESC,payment_number DESC LIMIT 50`,[config.labId,customer.id])).rows;
  return {customer:{id:customer.id,display_name:customer.display_name},summary:{...summary,estado_cobro:estadoCobro(summary)},orders,payments};
 });
 read('/api/v1/captura/clientes/:id/sucursales',['dentistas.leer','dentistas.gestionar'],async(c,req)=>{
  const {id}=parse(params,req.params);
  if(!(await c.query('SELECT 1 FROM customers WHERE laboratory_id=$1 AND id=$2',[config.labId,id])).rowCount)fail(404,'NO_ENCONTRADO','Cliente no encontrado.');
  return {items:(await c.query('SELECT id,name,address,phone,email,active,revision::text AS revision FROM customer_branches WHERE laboratory_id=$1 AND customer_id=$2 ORDER BY name,id',[config.labId,id])).rows};
 });
 read('/api/v1/captura/clientes/:id/politicas',['dentistas.leer','dentistas.gestionar','configuracion.gestionar'],async(c,req)=>{
  const {id}=parse(params,req.params);
  if(!(await c.query('SELECT 1 FROM customers WHERE laboratory_id=$1 AND id=$2',[config.labId,id])).rowCount)fail(404,'NO_ENCONTRADO','Cliente no encontrado.');
  const row=(await c.query(`SELECT p.who_creates_orders,p.clinic_approves_orders,p.visibility,p.budget_visibility,p.budget_user_id,p.revision::text AS revision,p.capture_confirmed_at,
   EXISTS(SELECT 1 FROM customer_branches b WHERE b.laboratory_id=p.laboratory_id AND b.customer_id=p.customer_id AND b.active) AS branch_required FROM customer_portal_settings p JOIN customer_profiles cp USING(laboratory_id,customer_id) WHERE p.laboratory_id=$1 AND p.customer_id=$2`,[config.labId,id])).rows[0];
  return {policy:row??null};
 });
 const acuse=receiptFrom({operation_id:z.string(),customer_id:z.string(),revision:z.string()});
 command('/api/v1/captura/clientes/:id/sucursales',{
  name:'guardarSucursalCaptura',params,permissions:['dentistas.gestionar'],
  schema:z.strictObject({branch_id:uuid.optional(),name:z.string().trim().min(1).max(120),address:z.string().max(500).nullable(),phone:z.string().max(40).nullable(),email:z.email().max(40).nullable(),active:z.boolean(),expected_revision:expected,reason}),
  receipt:receiptFrom({operation_id:z.string(),customer_id:z.string(),branch_id:z.string(),revision:z.string()}),
  execute:async({client:c,auth,key,params,body})=>{
   const id=body.branch_id??randomUUID();
   const row=(await controlada(c,'SELECT capture_save_branch($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)::text AS revision',[auth.user_id,key,id,params.id,body.name,body.address,body.phone,body.email,body.active,body.expected_revision])).rows[0];
   await audit(c,config,{actor:auth.user_id,operation:key,module:'dentistas',entity:'sucursal',entityId:id,action:'sucursal_guardada',data:{customer_id:params.id,active:body.active,reason:body.reason}});
   return {status:200,result:{operation_id:key,customer_id:params.id,branch_id:id,revision:row.revision}};
  }
 });
 command('/api/v1/captura/clientes/:id/politicas',{
  name:'guardarPoliticasCaptura',params,permissions:['configuracion.gestionar'],
  schema:z.strictObject({who_creates_orders:z.enum(['dentistas','solo_clinica','ambos']),clinic_approves_orders:z.boolean(),visibility:z.array(z.enum(['ordenes','estado_cuenta','historial','tipos_trabajo','alertas'])).max(5).refine(xs=>new Set(xs).size===xs.length),budget_visibility:z.enum(['todos','designada']),budget_user_id:uuid.nullable(),branch_required:z.boolean().optional(),expected_revision:expected,reason}).refine(b=>(b.budget_visibility==='designada')===(b.budget_user_id!==null)),
  receipt:acuse,execute:async({client:c,auth,key,params,body})=>{
   const cli=(await c.query('SELECT kind,display_name FROM customers WHERE laboratory_id=$1 AND id=$2',[config.labId,params.id])).rows[0];
   if(cli&&cli.kind!=='clinic')throw new ApiError(422,'SOLO_CLINICA',textoSoloClinica(cli.display_name));
   // V-306: quitar «Órdenes» contradice DEC-CAP-39; 422 con el texto literal de la SPEC.
   if(!body.visibility.includes('ordenes'))throw new ApiError(422,'OPCION_NO_DISPONIBLE',textoOpcionNoDisponible(MOTIVO_ORDENES));
   // Respuesta 26 (David 2026-10-22): obligatoria = la clínica tiene sucursales activas; el valor del cuerpo se ignora.
   const sucursalObligatoria=(await c.query('SELECT 1 FROM customer_branches WHERE laboratory_id=$1 AND customer_id=$2 AND active LIMIT 1',[config.labId,params.id])).rowCount>0;
   const row=(await controlada(c,'SELECT capture_save_policy($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)::text AS revision',[auth.user_id,key,params.id,body.who_creates_orders,body.clinic_approves_orders,body.visibility,body.budget_visibility,body.budget_user_id,sucursalObligatoria,body.expected_revision,body.reason],cli?.display_name)).rows[0];
   await audit(c,config,{actor:auth.user_id,operation:key,module:'dentistas',entity:'cliente',entityId:params.id,action:'politicas_captura_guardadas',data:{revision:row.revision,reason:body.reason}});
   return {status:200,result:{operation_id:key,customer_id:params.id,revision:row.revision}};
  }
 });
 // Decisión de David (2026-10-19): «Urgente» se habilita por cliente; la clínica cubre a sus dentistas y el dentista
 // independiente lleva la suya. Sin versión está apagada. Cada cambio exige motivo y crea una versión.
 read('/api/v1/captura/urgencia-clientes',['configuracion.gestionar'],async c=>{
  const segmentos=(await currentSettings(c,config,'captura.urgencia'))?.payload?.segmentos_permiten??[];
  return {items:(await c.query(`SELECT c.id,c.display_name,c.kind,coalesce(u.urgent_allowed,false) AS urgent_allowed,coalesce(u.revision,0)::text AS revision,
   (cp.segment_id IS NOT NULL AND cp.segment_id=ANY($2::uuid[]) AND coalesce(sg.active,false)) AS por_segmento
   FROM customers c LEFT JOIN LATERAL(SELECT urgent_allowed,revision FROM customer_urgency_versions v WHERE (v.laboratory_id,v.customer_id)=(c.laboratory_id,c.id) ORDER BY revision DESC LIMIT 1)u ON true
   LEFT JOIN customer_profiles cp ON(cp.laboratory_id,cp.customer_id)=(c.laboratory_id,c.id) LEFT JOIN customer_segments sg ON(sg.laboratory_id,sg.id)=(cp.laboratory_id,cp.segment_id)
   WHERE c.laboratory_id=$1 AND c.active ORDER BY c.kind,c.display_name,c.id`,[config.labId,segmentos])).rows};
 });
 command('/api/v1/captura/clientes/:id/urgencia',{
  name:'guardarUrgenciaClienteCaptura',params,permissions:['configuracion.gestionar'],
  schema:z.strictObject({urgent_allowed:z.boolean(),expected_revision:expected,reason}),receipt:acuse,
  execute:async({client:c,auth,key,params,body})=>{
   if(!(await c.query('SELECT 1 FROM customers WHERE laboratory_id=$1 AND id=$2',[config.labId,params.id])).rowCount)fail(404,'NO_ENCONTRADO','Cliente no encontrado.');
   const actual=(await c.query('SELECT coalesce(max(revision),0)::text AS revision FROM customer_urgency_versions WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,params.id])).rows[0].revision;
   if(actual!==body.expected_revision)fail(409,'REVISION_CAMBIO','La configuración cambió; vuelva a consultarla.');
   const revision=String(BigInt(actual)+1n);
   // Dos guardados simultáneos chocan en la llave (cliente, revisión): el segundo vuelve a consultar.
   await c.query('INSERT INTO customer_urgency_versions(laboratory_id,customer_id,revision,urgent_allowed,actor_id,reason)VALUES($1,$2,$3,$4,$5,$6)',[config.labId,params.id,revision,body.urgent_allowed,auth.user_id,body.reason])
    .catch(e=>{if(e.code==='23505')fail(409,'REVISION_CAMBIO','La configuración cambió; vuelva a consultarla.');throw e;});
   await audit(c,config,{actor:auth.user_id,operation:key,module:'dentistas',entity:'cliente',entityId:params.id,action:'urgencia_cliente_guardada',data:{revision,urgent_allowed:body.urgent_allowed,reason:body.reason}});
   return {status:200,result:{operation_id:key,customer_id:params.id,revision}};
  }
 });
 command('/api/v1/captura/clientes/:id/dentistas/sucursal',{
  name:'fijarSucursalDentistaCaptura',params,permissions:['dentistas.gestionar'],
  schema:z.strictObject({dentist_id:uuid,branch_id:uuid.nullable(),reason}),receipt:receiptFrom({operation_id:z.string(),customer_id:z.string(),dentist_id:z.string()}),
  execute:async({client:c,auth,key,params,body})=>{
   await controlada(c,'SELECT capture_set_dentist_branch($1,$2,$3,$4,$5)',[auth.user_id,key,params.id,body.dentist_id,body.branch_id]);
   await audit(c,config,{actor:auth.user_id,operation:key,module:'dentistas',entity:'dentista',entityId:body.dentist_id,action:'sucursal_dentista_fijada',data:{customer_id:params.id,branch_id:body.branch_id,reason:body.reason}});
   return {status:200,result:{operation_id:key,customer_id:params.id,dentist_id:body.dentist_id}};
  }
 });
 command('/api/v1/captura/personal/:id/alcance',{
  name:'guardarAlcancePersonalCaptura',params,permissions:['dentistas.gestionar'],
  schema:z.strictObject({restrict_dentists:z.boolean(),restrict_branches:z.boolean(),dentist_ids:ids,branch_ids:ids,reason}),receipt:receiptFrom({operation_id:z.string(),context_id:z.string()}),
  execute:async({client:c,auth,key,params,body})=>{
   await controlada(c,'SELECT capture_save_staff_scope($1,$2,$3,$4,$5,$6,$7)',[auth.user_id,key,params.id,body.restrict_dentists,body.restrict_branches,body.dentist_ids,body.branch_ids]);
   await audit(c,config,{actor:auth.user_id,operation:key,module:'dentistas',entity:'contexto',entityId:params.id,action:'alcance_personal_guardado',data:{restrict_dentists:body.restrict_dentists,restrict_branches:body.restrict_branches,reason:body.reason}});
   return {status:200,result:{operation_id:key,context_id:params.id}};
  }
 });
}
