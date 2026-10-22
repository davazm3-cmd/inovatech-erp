import{ApiError}from'../security.js';import{leerOrdenCaptura}from'./captura-ordenes.js';
// V-287 (SPEC §8, decisiones 44 de cierre): cuántas otras órdenes tiene el caso de esta orden. En el portal cuenta solo las que esa clínica puede ver.
export async function contarOtrasOrdenesCasoVisibles(c,config,auth,{orderId,contextId,portal}){
 const caseRow=(await c.query("WITH last AS(SELECT DISTINCT ON(order_id)order_id,group_id,action FROM order_group_members WHERE laboratory_id=$1 AND order_id IN(SELECT order_id FROM order_group_members WHERE laboratory_id=$1 AND group_id=(SELECT group_id FROM order_group_members WHERE laboratory_id=$1 AND order_id=$2 ORDER BY seq DESC LIMIT 1))ORDER BY order_id,seq DESC)SELECT count(*)FILTER(WHERE action='agregar'AND order_id<>$2)::int AS others,coalesce(array_agg(order_id)FILTER(WHERE action='agregar'AND order_id<>$2),'{}')AS other_ids,bool_or(order_id=$2 AND action='agregar')AS member FROM last WHERE group_id=(SELECT group_id FROM order_group_members WHERE laboratory_id=$1 AND order_id=$2 ORDER BY seq DESC LIMIT 1)",[config.labId,orderId])).rows[0];
 let others=caseRow?.member?caseRow.others:0;
 if(portal&&others>0){let visibles=0;for(const otherId of caseRow.other_ids){try{await leerOrdenCaptura(c,config,auth,otherId,contextId);visibles++;}catch(e){if(!(e instanceof ApiError)||![403,404].includes(e.status))throw e;}}others=visibles;}
 return others;
}
