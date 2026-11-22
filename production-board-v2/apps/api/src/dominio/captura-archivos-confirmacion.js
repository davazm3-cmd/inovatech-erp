import {ApiError} from '../security.js';
import {labScope} from '../comun.js';
import {verImportes} from '../order-access.js';

const message='Los archivos o enlaces de la orden cambiaron. Vuelve a consultarlos antes de continuar.';
const iguales=(declared,current)=>declared.length===current.size&&new Set(declared).size===declared.length&&declared.every(id=>current.has(id));

// El llamador mantiene bloqueadas orders y order_admin durante toda la transacción.
// Todas las mutaciones de adjuntos/enlaces de Captura toman ese mismo bloqueo.
export async function confirmarArchivosCaptura(c,config,{orderId,auth,context,attachment_ids=[],scan_link_ids=[]}){
 const portal=['independent_dentist','clinic_dentist','clinic_admin','clinic_staff'].includes(context.kind);
 const economy=portal?verImportes(context): // respuesta 27c: misma lectura que el listado de archivos
  Boolean(labScope(auth,'ordenes.economia')||labScope(auth,'finanzas.leer'));
 const [attachments,links]=await Promise.all([
  c.query(`SELECT a.id FROM attachments a LEFT JOIN LATERAL
   (SELECT visibility FROM attachment_visibility_changes v WHERE (v.laboratory_id,v.attachment_id)=(a.laboratory_id,a.id) ORDER BY v.seq DESC LIMIT 1) cls ON true
   LEFT JOIN LATERAL (SELECT kind FROM attachment_withdrawals w WHERE (w.laboratory_id,w.attachment_id)=(a.laboratory_id,a.id) ORDER BY w.seq DESC LIMIT 1) last ON true
   WHERE a.laboratory_id=$1 AND a.entity='orden' AND a.entity_id=$2
   AND NOT coalesce(last.kind='retiro',a.withdrawn_at IS NOT NULL)
   AND(CASE WHEN $3::boolean THEN (a.uploader_side IS NOT NULL OR cls.visibility IS NOT NULL)
     AND(coalesce(cls.visibility,a.visibility)='compartida' OR coalesce(cls.visibility,a.visibility)='comercial' AND $4::boolean)
     ELSE coalesce(cls.visibility,a.visibility)<>'comercial' OR $4::boolean END)
   ORDER BY a.uploaded_at DESC,a.id`,[config.labId,orderId,portal,economy]),
  c.query(`SELECT l.id FROM order_scan_links l WHERE l.laboratory_id=$1 AND l.order_id=$2 AND l.withdrawn_at IS NULL
   AND NOT EXISTS(SELECT 1 FROM order_scan_links newer WHERE newer.laboratory_id=l.laboratory_id AND newer.replaces_link_id=l.id)`,[config.labId,orderId])
 ]);
 const invalid=[];
 if(!iguales(attachment_ids,new Set(attachments.rows.map(row=>row.id))))invalid.push('attachment_ids');
 if(!iguales(scan_link_ids,new Set(links.rows.map(row=>row.id))))invalid.push('scan_link_ids');
 if(invalid.length){const error=new ApiError(422,'ARCHIVOS_DESACTUALIZADOS',message);
  error.field_errors=invalid.map(campo=>({campo,codigo:'ARCHIVOS_DESACTUALIZADOS',mensaje:message}));throw error;}
}
