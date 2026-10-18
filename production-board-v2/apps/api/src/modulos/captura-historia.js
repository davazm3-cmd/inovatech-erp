import {z} from 'zod';
import {uuid,parse} from '../contracts.js';
import {readRoute,limitParam} from '../comun.js';
import {leerHistoriaCaptura} from '../dominio/captura-historia.js';

export async function registrar({app,pool,config}){
 const read=readRoute(app,pool,config);
 read('/api/v1/captura/ordenes/:id/historia',null,async(c,req,auth)=>{
  const {id}=parse(z.strictObject({id:uuid}),req.params);
  const contextId=parse(uuid,req.headers['x-order-context']);
  const query=parse(z.strictObject({before_at:z.iso.datetime({offset:true}).optional(),before_id:uuid.optional(),limit:limitParam(200,50),only_outputs:z.enum(['1']).optional(),output_before_at:z.iso.datetime({offset:true}).optional(),output_before_id:uuid.optional()}),req.query??{});
  return leerHistoriaCaptura(c,config,auth,{orderId:id,contextId,beforeAt:query.before_at,beforeId:query.before_id,limit:query.limit,onlyOutputs:query.only_outputs==='1',outputBeforeAt:query.output_before_at,outputBeforeId:query.output_before_id});
 });
}
