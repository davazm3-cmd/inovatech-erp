import {z} from 'zod';
import {uuid,parse} from '../contracts.js';
import {ApiError} from '../security.js';
import {commandRoute,readRoute,receiptFrom,shortText} from '../comun.js';
import {customerContext} from '../customer-access.js';

// Respuesta 27c del cuestionario de Captura (David, 2026-10-22): solo la administración de la clínica ve y cambia la casilla
// «Mis dentistas ven los precios». El contexto sale de la base por petición; el navegador solo nombra cuál usa.
const errorCodes={NO_AUTORIZADO:403,REVISION_CAMBIO:409,DATOS_INVALIDOS:422};
async function controlled(fn){
 try{return await fn();}catch(e){
  const m=e?.code==='P0001'?/^([A-Z_]+):/.exec(String(e.message)):null;
  if(m&&errorCodes[m[1]])throw new ApiError(errorCodes[m[1]],m[1]);
  throw e;
 }
}
async function soloAdministrador(c,auth,contextId,opts){
 const {context}=await customerContext(c,auth,contextId,opts);
 if(context.kind!=='clinic_admin')throw new ApiError(403,'NO_AUTORIZADO');
 return context;
}
export async function registrar({app,pool,config}){
 const command=commandRoute(app,pool,config),read=readRoute(app,pool,config),lab=config.labId;
 read('/api/v1/captura/precios-dentistas',null,async(c,req,auth)=>{
  const q=parse(z.strictObject({context_id:uuid}),req.query??{});
  const context=await soloAdministrador(c,auth,q.context_id);
  const row=(await c.query(`SELECT dentists_see_prices,revision::text AS revision,created_at FROM customer_price_visibility_versions
   WHERE laboratory_id=$1 AND customer_id=$2 ORDER BY revision DESC LIMIT 1`,[lab,context.customer_id])).rows[0];
  return{dentists_see_prices:row?.dentists_see_prices===true,revision:row?.revision??'0',updated_at:row?.created_at??null};
 });
 command('/api/v1/captura/precios-dentistas',{
  name:'fijarPreciosDentistasCaptura',permissions:null,
  schema:z.strictObject({context_id:uuid,visible:z.boolean(),expected_revision:z.string().regex(/^\d{1,12}$/),motivo:shortText(500).nullable().optional().default(null)}),
  authorize:async({client:c,auth,body,lock})=>{await soloAdministrador(c,auth,body.context_id,{lock});},
  receipt:receiptFrom({operation_id:z.string(),dentists_see_prices:z.boolean(),revision:z.string()}),
  execute:async({client:c,auth,key,body})=>{
   const row=(await controlled(()=>c.query('SELECT capture_set_dentists_see_prices($1,$2,$3,$4,$5,$6)::text AS revision',
    [auth.user_id,key,body.context_id,body.visible,body.expected_revision,body.motivo]))).rows[0];
   return{status:200,result:{operation_id:key,dentists_see_prices:body.visible,revision:row.revision}};
  },
 });
}
