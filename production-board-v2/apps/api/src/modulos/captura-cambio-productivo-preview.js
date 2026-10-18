import {z} from 'zod';
import {parse, uuid} from '../contracts.js';
import {readRoute,labScope} from '../comun.js';
import {ApiError} from '../security.js';
import {siguientePasoNoIniciado} from '../dominio/captura-cambio-productivo-paso.mjs';
import {customerContext} from '../customer-access.js';
import {leerOrdenCaptura} from '../dominio/captura-ordenes.js';

// Vista previa para el laboratorio: la decisión de ORD-02 se toma sobre los
// eventos de producción, no sobre la revisión actual de la orden.
export async function registrar({app,pool,config}) {
  readRoute(app,pool,config)('/api/v1/captura/ordenes/:id/cambio-productivo/impacto',
    ['ordenes.gestionar'],async (c,req,auth) => {
      const {id}=parse(z.strictObject({id:uuid}),req.params);
      if(!labScope(auth,'ordenes.revisar'))throw new ApiError(403,'NO_AUTORIZADO');
      const contextId=parse(uuid,req.headers['x-order-context']);
      const {context}=await customerContext(c,auth,contextId);
      if(context.kind!=='lab_staff')throw new ApiError(403,'NO_AUTORIZADO');
      await leerOrdenCaptura(c,config,auth,id,contextId);
      const order=(await c.query(`SELECT o.revision::text,oa.revision::text AS admin_revision,oa.folio,
        oa.cancelled_at,oa.delivered_at FROM orders o JOIN order_admin oa
        ON (oa.laboratory_id,oa.order_id)=(o.laboratory_id,o.id)
        WHERE o.laboratory_id=$1 AND o.id=$2`,[config.labId,id])).rows[0];
      if(!order)throw new ApiError(404,'NO_ENCONTRADO');
      const rows=(await c.query(`SELECT pu.id AS unit_id,pu.code AS unit_code,pu.work_id,
        pu.revision::text AS unit_revision,pu.status,pu.node_ordinal,pu.started_at,
        w.work_revision::text AS work_revision,
        (SELECT coalesce(jsonb_agg(jsonb_build_object('ordinal',rn.ordinal,'station_id',rn.station_id)
          ORDER BY rn.ordinal),'[]'::jsonb) FROM route_nodes rn
          WHERE rn.laboratory_id=pu.laboratory_id AND rn.route_id=pu.route_id AND rn.version=pu.route_version) AS nodes,
        (SELECT coalesce(max(e.from_node),0) FROM production_unit_events e
          WHERE e.laboratory_id=pu.laboratory_id AND e.unit_id=pu.id AND e.type IN ('inicio','salida')
            AND e.from_node IS NOT NULL) AS last_visited_node
        FROM production_units pu JOIN works w ON (w.laboratory_id,w.id)=(pu.laboratory_id,pu.work_id)
        WHERE pu.laboratory_id=$1 AND pu.order_id=$2 ORDER BY pu.unit_number`,[config.labId,id])).rows;
      return {order_id:id,revision:order.revision,admin_revision:order.admin_revision,
        works:rows.map(row=>{
          const next=siguientePasoNoIniciado({nodes:row.nodes,currentNode:row.node_ordinal,
            startedAt:row.started_at,visitedNodes:[row.last_visited_node],status:row.status});
          return {work_id:row.work_id,work_revision:row.work_revision,unit_id:row.unit_id,
            unit_code:row.unit_code,unit_revision:row.unit_revision,status:row.status,
            current_node:row.node_ordinal,effective_node:next?.ordinal??null,
            station_id:next?.station_id??null,can_change:Boolean(next)};
        })};
    });
}
