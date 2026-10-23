import {z} from 'zod';
import {authFor} from '../security.js';
import {uuid,parse,textoCaptura,motivoCaptura} from '../contracts.js';
import {commandRoute,receiptFrom,readOnly,requireAny,revision,audit,guarded,fail} from '../comun.js';

const economy=['ordenes.economia','finanzas.leer'];
const priceKey=z.string().regex(/^[a-z0-9][a-z0-9_.-]{0,79}$/);
const money=z.string().regex(/^(?:0|[1-9][0-9]{0,11})(?:\.[0-9]{1,2})?$/);
const pct=z.string().regex(/^(?:0|[1-9][0-9]?|100)(?:\.[0-9]{1,4})?$/).refine(v=>BigInt(v.split('.')[0])<100n||BigInt(v.split('.')[0])===100n&&!/[1-9]/.test(v.split('.')[1]??''));
const reason=motivoCaptura().min(1);
const identity={price_list_id:uuid,catalog_item_id:uuid,price_key:priceKey};
const DB={'23514':[422,'DATOS_INVALIDOS'],'23503':[422,'REFERENCIA_INEXISTENTE'],'23505':[409,'REVISION_CAMBIO'],
 CLAVE_PRECIO_INVALIDA:[422,'CLAVE_PRECIO_INVALIDA'],PRECIO_NO_PERMITIDO:[422,'PRECIO_NO_PERMITIDO']};
function permissions(auth){requireAny(auth,'configuracion.gestionar');requireAny(auth,...economy);}
export async function registrar({app,pool,config}){
 // Both permissions precede even body parsing. commandRoute repeats them under
 // the command lock so permission revocation cannot authorize a stale request.
 const protectedApp={post:(path,handler)=>app.post(path,async(req,reply)=>{
  await readOnly(pool,async c=>permissions(await authFor(c,config,req.cookies.innovatech_session)));
  return handler(req,reply);
 })};
 const command=commandRoute(protectedApp,pool,config);
 const common={permissions:['configuracion.gestionar'],authorize:async({auth})=>permissions(auth),
  receipt:receiptFrom({operation_id:uuid,revision})};
 app.get('/api/v1/captura/precios',async req=>readOnly(pool,async c=>{
  permissions(await authFor(c,config,req.cookies.innovatech_session));
  const q=parse(z.strictObject({price_list_id:uuid,catalog_item_id:uuid,price_key:priceKey}),req.query);
  const rows=(await c.query(`SELECT price_key,price::text,revision::text,zero_declared,zero_reason,retired_at,retire_reason
   FROM price_list_items WHERE laboratory_id=$1 AND price_list_id=$2 AND catalog_item_id=$3 AND price_key=$4`,
   [config.labId,q.price_list_id,q.catalog_item_id,q.price_key])).rows;
  return {items:rows};
 }));
 command('/api/v1/captura/precios',{...common,name:'guardarPrecioCaptura',
  schema:z.strictObject({...identity,expected_revision:z.string().regex(/^(0|[1-9][0-9]*)$/),price:money,zero_declared:z.boolean(),zero_reason:reason.nullable(),reason}),
  execute:async({client:c,auth,key,body:b})=>{
   if((/^0(?:\.0{1,2})?$/.test(b.price))!==b.zero_declared || b.zero_declared!==(b.zero_reason!==null))fail(422,'DECLARACION_CERO_INVALIDA');
   const params=[config.labId,b.price_list_id,b.catalog_item_id,b.price_key];
   const list=(await c.query('SELECT active FROM price_lists WHERE laboratory_id=$1 AND id=$2 FOR SHARE',params.slice(0,2))).rows[0];
   if(!list)fail(422,'REFERENCIA_INEXISTENTE');if(!list.active)fail(409,'LISTA_INACTIVA');
   const old=(await c.query(`SELECT price::text,revision::text,zero_declared,zero_reason,retired_at FROM price_list_items
    WHERE laboratory_id=$1 AND price_list_id=$2 AND catalog_item_id=$3 AND price_key=$4 FOR UPDATE`,params)).rows[0];
   if((old?.revision??'0')!==b.expected_revision)fail(409,'REVISION_CAMBIO');
   const result=await guarded(DB,()=>old?c.query(`UPDATE price_list_items SET price=$5::numeric,zero_declared=$6,zero_reason=$7,
    retired_at=NULL,retired_by=NULL,retire_reason=NULL,retire_operation_id=NULL,revision=revision+1
    WHERE laboratory_id=$1 AND price_list_id=$2 AND catalog_item_id=$3 AND price_key=$4 RETURNING revision::text`,[...params,b.price,b.zero_declared,b.zero_reason]):
    c.query(`INSERT INTO price_list_items(laboratory_id,price_list_id,catalog_item_id,price_key,price,zero_declared,zero_reason)
     VALUES($1,$2,$3,$4,$5::numeric,$6,$7) RETURNING revision::text`,[...params,b.price,b.zero_declared,b.zero_reason]));
   await c.query('UPDATE catalog_price_reviews SET resolved_at=clock_timestamp() WHERE laboratory_id=$1 AND item_id=$2 AND resolved_at IS NULL',[config.labId,b.catalog_item_id]);
   await audit(c,config,{actor:auth.user_id,operation:key,module:'captura',entity:'lista_precios',entityId:b.price_list_id,action:'precio_guardado',
    data:{catalog_item_id:b.catalog_item_id,price_key:b.price_key,before:old??null,price:b.price,zero_declared:b.zero_declared,zero_reason:b.zero_reason,reason:b.reason}});
   return {status:200,result:{operation_id:key,revision:result.rows[0].revision}};
  }});
 command('/api/v1/captura/precios/retirar',{...common,name:'retirarPrecioCaptura',schema:z.strictObject({...identity,expected_revision:revision,reason:motivoCaptura()}),
  execute:async({client:c,auth,key,body:b})=>{
   // R-97: quitar una excepción de segmento exige motivo (MOTIVO_REQUERIDO); en otras listas el motivo vacío sigue siendo dato inválido.
   if(!b.reason){
    const segmento=(await c.query('SELECT 1 FROM customer_segments WHERE laboratory_id=$1 AND price_list_id=$2 LIMIT 1',[config.labId,b.price_list_id])).rows.length>0;
    fail(422,segmento?'MOTIVO_REQUERIDO':'DATOS_INVALIDOS');
   }
   const p=[config.labId,b.price_list_id,b.catalog_item_id,b.price_key];
   const old=(await c.query(`SELECT price::text,revision::text,retired_at FROM price_list_items WHERE
    laboratory_id=$1 AND price_list_id=$2 AND catalog_item_id=$3 AND price_key=$4 FOR UPDATE`,p)).rows[0];
   if(!old)fail(404,'NO_ENCONTRADO');if(old.revision!==b.expected_revision)fail(409,'REVISION_CAMBIO');
   if(old.retired_at)return {status:200,result:{operation_id:key,revision:old.revision}};
   const changed=await c.query(`UPDATE price_list_items SET retired_at=clock_timestamp(),retired_by=$5,retire_reason=$6,
    retire_operation_id=$7,revision=revision+1 WHERE laboratory_id=$1 AND price_list_id=$2 AND catalog_item_id=$3 AND price_key=$4 RETURNING revision::text`,[...p,auth.user_id,b.reason,key]);
   await audit(c,config,{actor:auth.user_id,operation:key,module:'captura',entity:'lista_precios',entityId:b.price_list_id,action:'precio_retirado',
    data:{catalog_item_id:b.catalog_item_id,price_key:b.price_key,price:old.price,reason:b.reason}});
   return {status:200,result:{operation_id:key,revision:changed.rows[0].revision}};
  }});
 command('/api/v1/captura/dentistas/:id/descuento',{...common,name:'guardarDescuentoDentistaCaptura',params:z.strictObject({id:uuid}),
  schema:z.strictObject({expected_revision:revision,discount_pct:pct.nullable(),reason}),
  execute:async({client:c,auth,key,params,body:b})=>{
   const old=(await c.query('SELECT revision::text,discount_pct::text FROM dentist_profiles WHERE laboratory_id=$1 AND dentist_id=$2 FOR UPDATE',[config.labId,params.id])).rows[0];
   if(!old)fail(404,'NO_ENCONTRADO');if(old.revision!==b.expected_revision)fail(409,'REVISION_CAMBIO');
   const r=await c.query('UPDATE dentist_profiles SET discount_pct=$3::numeric,revision=revision+1 WHERE laboratory_id=$1 AND dentist_id=$2 RETURNING revision::text',[config.labId,params.id,b.discount_pct]);
   await audit(c,config,{actor:auth.user_id,operation:key,module:'captura',entity:'dentista',entityId:params.id,action:'descuento_dentista_guardado',data:{before:old,discount_pct:b.discount_pct,reason:b.reason}});
   return {status:200,result:{operation_id:key,revision:r.rows[0].revision}};
  }});
 command('/api/v1/captura/segmentos/:id/politica',{...common,name:'guardarSegmentoCaptura',params:z.strictObject({id:uuid}),
  schema:z.strictObject({expected_revision:revision,discount_pct:pct,rounding_step:z.enum(['centavo','peso','decena']),reason,
   scopes:z.array(z.strictObject({work_type:z.enum(['fija','removible','implante','ortodoncia','guardas','servicios']),concept_class:z.enum(['principal','material','extra'])})).min(1)
    .refine(a=>new Set(a.map(s=>s.work_type+':'+s.concept_class)).size===a.length)}),
  execute:async({client:c,auth,key,params,body:b})=>{
   const old=(await c.query('SELECT revision::text,discount_pct::text,rounding_step FROM customer_segments WHERE laboratory_id=$1 AND id=$2 FOR UPDATE',[config.labId,params.id])).rows[0];
   if(!old)fail(404,'NO_ENCONTRADO');if(old.revision!==b.expected_revision)fail(409,'REVISION_CAMBIO');
   const r=await c.query('UPDATE customer_segments SET discount_pct=$3::numeric,rounding_step=$4,revision=revision+1 WHERE laboratory_id=$1 AND id=$2 RETURNING revision::text',[config.labId,params.id,b.discount_pct,b.rounding_step]);
   await c.query('DELETE FROM customer_segment_scopes WHERE laboratory_id=$1 AND segment_id=$2',[config.labId,params.id]);
   for(const s of b.scopes)await c.query('INSERT INTO customer_segment_scopes(laboratory_id,segment_id,work_type,concept_class) VALUES($1,$2,$3,$4)',[config.labId,params.id,s.work_type,s.concept_class]);
   await audit(c,config,{actor:auth.user_id,operation:key,module:'captura',entity:'segmento',entityId:params.id,action:'politica_segmento_guardada',data:{before:old,...b}});
   return {status:200,result:{operation_id:key,revision:r.rows[0].revision}};
  }});
}
