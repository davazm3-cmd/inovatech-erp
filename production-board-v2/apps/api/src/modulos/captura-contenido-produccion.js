import {z} from 'zod';
import {parse,uuid} from '../contracts.js';
import {readRoute,isoText} from '../comun.js';
import {ApiError} from '../security.js';
import {etiquetasColoresVersionados} from '../dominio/captura-colores.js';

// Contenido que debe fabricar la estación actual. Una versión programada para
// un paso futuro no se anticipa a una estación que ya empezó el suyo.
export async function registrar({app,pool,config}) {
 readRoute(app,pool,config)('/api/v1/produccion/unidades/:id/contenido',['produccion.leer'],async(c,req)=>{
  const {id}=parse(z.strictObject({id:uuid}),req.params);
  const row=(await c.query(`SELECT pu.id AS unit_id,pu.code AS unit_code,pu.order_id,pu.work_id,pu.node_ordinal,
    pu.revision::text AS unit_revision,
    pu.status,pu.station_id,s.code AS station_code,s.label AS station_label,
    w.work_revision::text AS latest_work_revision,
    public.capture_work_revision_at_node(pu.laboratory_id,pu.work_id,pu.node_ordinal)::text AS effective_work_revision,
    o.header_revision::text AS latest_header_revision,
    h.header_revision::text AS effective_header_revision,h.patient_reference,h.instructions AS order_instructions,
    ${isoText('h.received_at')} AS received_at,h.requested_due_date::text AS order_requested_due_date,
    oa.folio,${isoText('pu.started_at')} AS started_at
    FROM production_units pu JOIN works w ON(w.laboratory_id,w.id)=(pu.laboratory_id,pu.work_id)
    JOIN orders o ON(o.laboratory_id,o.id)=(pu.laboratory_id,pu.order_id)
    JOIN order_admin oa ON(oa.laboratory_id,oa.order_id)=(o.laboratory_id,o.id)
    JOIN order_header_versions h ON(h.laboratory_id,h.order_id,h.header_revision)=
      (o.laboratory_id,o.id,public.capture_header_revision_at_node(pu.laboratory_id,pu.id,pu.node_ordinal))
    JOIN stations s ON(s.laboratory_id,s.id)=(pu.laboratory_id,pu.station_id)
    WHERE pu.laboratory_id=$1 AND pu.id=$2`,[config.labId,id])).rows[0];
  if(!row)throw new ApiError(404,'NO_ENCONTRADO');
  const version=(await c.query(`SELECT work_revision::text,catalog_item_id,catalog_item_version::text,
    description,quantity::text,unit,instructions,details_schema_version,details,urgent,requested_due_date::text
    FROM work_versions WHERE laboratory_id=$1 AND work_id=$2 AND work_revision=$3`,
    [config.labId,row.work_id,row.effective_work_revision])).rows[0];
  const lines=(await c.query(`SELECT line_no,line_key,catalog_item_id,catalog_item_version::text,
    material_item_id,material_item_version::text,restoration_kind,arch,quantity::text,coverage,clinical_data,retention,
    cell_extension,cell_from_pieces,deduced_arch,deduced_extension,deduced_pieces,bilateral_design,declared_extension,major_connector_id,target_order_id,target_work_id,target_description
    FROM work_lines WHERE laboratory_id=$1 AND work_id=$2 AND work_revision=$3 ORDER BY line_no`,
    [config.labId,row.work_id,row.effective_work_revision])).rows;
  for(const line of lines){
   line.teeth=(await c.query(`SELECT replacement_material_item_id,replacement_material_item_version::text,tooth,role,mouth_order,
      pontic_type,abutment_type,shade_catalog,shade_code,shade_other,tooth_mark,mark_text
      FROM work_line_teeth WHERE laboratory_id=$1 AND work_id=$2 AND work_revision=$3 AND line_no=$4 ORDER BY mouth_order NULLS LAST,tooth`,
     [config.labId,row.work_id,row.effective_work_revision,line.line_no])).rows;
   line.connectors=(await c.query(`SELECT tooth_a,tooth_b FROM work_line_connectors
      WHERE laboratory_id=$1 AND work_id=$2 AND work_revision=$3 AND line_no=$4 ORDER BY tooth_a,tooth_b`,
     [config.labId,row.work_id,row.effective_work_revision,line.line_no])).rows;
  }
  const changes=(await c.query(`SELECT ch.id,ch.base_work_revision::text,ch.work_revision::text,ch.effective_node,
      st.code AS station_code,u.display_name AS actor,${isoText('ch.created_at')} AS at,ch.reason
      FROM production_work_changes ch JOIN stations st ON(st.laboratory_id,st.id)=(ch.laboratory_id,ch.station_id)
      JOIN users u ON(u.laboratory_id,u.id)=(ch.laboratory_id,ch.actor_id)
      WHERE ch.laboratory_id=$1 AND ch.unit_id=$2 ORDER BY ch.work_revision DESC LIMIT 50`,[config.labId,id])).rows;
  const headerChanges=(await c.query(`SELECT h.id,h.base_header_revision::text,h.header_revision::text,x.effective_node,
      st.code AS station_code,u.display_name AS actor,${isoText('h.created_at')} AS at,h.reason
      FROM production_header_change_units x JOIN production_header_changes h
        ON(h.laboratory_id,h.id)=(x.laboratory_id,x.change_id)
      JOIN stations st ON(st.laboratory_id,st.id)=(x.laboratory_id,x.station_id)
      JOIN users u ON(u.laboratory_id,u.id)=(h.laboratory_id,h.actor_id)
      WHERE x.laboratory_id=$1 AND x.unit_id=$2 ORDER BY h.header_revision DESC LIMIT 50`,[config.labId,id])).rows;
  return {...row,work:version?{...version,lines,color_labels:await etiquetasColoresVersionados(c,config,version.details)}:null,
   pending_work_change:row.effective_work_revision!==row.latest_work_revision,
   pending_header_change:row.effective_header_revision!==row.latest_header_revision,
   pending_change:row.effective_work_revision!==row.latest_work_revision||row.effective_header_revision!==row.latest_header_revision,
   changes,header_changes:headerChanges};
 });
}
