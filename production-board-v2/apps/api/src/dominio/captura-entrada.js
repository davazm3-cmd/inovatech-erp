import {ApiError} from '../security.js';
import {TEXTO_ENTRADA_PENDIENTE} from '../../../../shared/captura-entrada.mjs';
// Entrada de la orden (PRO-19 c, laboratorio 2026-12-17; David, 2026-12-18: campo obligatorio y prellenado). La orden dice si
// llega analógica (impresión o modelos físicos) o digital (STL o escaneo). Lo elegido se guarda en la cabecera (274); si nadie
// lo eligió, se propone con lo que trae la orden, con la misma regla de la recepción solo digital (DEC-CAP-53): algo físico
// enviado es analógica; sin nada físico y con escaneo vigente (enlace o archivo), digital.
// Fragmento SQL para la lectura de la orden: necesita los alias o (orders).
export const SQL_ENTRADA_SUGERIDA=`CASE WHEN EXISTS(SELECT 1 FROM order_sent_items si WHERE (si.laboratory_id,si.order_id,si.header_revision)=(o.laboratory_id,o.id,o.header_revision)) THEN 'analogica'
   WHEN EXISTS(SELECT 1 FROM order_scan_links l WHERE (l.laboratory_id,l.order_id)=(o.laboratory_id,o.id) AND l.withdrawn_at IS NULL AND NOT EXISTS(SELECT 1 FROM order_scan_links n WHERE n.laboratory_id=l.laboratory_id AND n.replaces_link_id=l.id))
    OR EXISTS(SELECT 1 FROM attachments t WHERE t.laboratory_id=o.laboratory_id AND t.entity='orden' AND t.entity_id=o.id AND t.category='escaneo' AND t.withdrawn_at IS NULL
     AND coalesce((SELECT w.kind='restauracion' FROM attachment_withdrawals w WHERE(w.laboratory_id,w.attachment_id)=(t.laboratory_id,t.id) ORDER BY w.seq DESC LIMIT 1),true)) THEN 'digital' END`;
// Al enviar o registrar, la orden debe tener entrada: la elegida o, si no, la propuesta. Recibe la orden leída (leerOrdenCaptura).
export function exigirEntradaCaptura(order){
 if(order?.entry_mode_effective)return;
 const mensaje=TEXTO_ENTRADA_PENDIENTE;
 throw Object.assign(new ApiError(422,'ENTRADA_ORDEN_PENDIENTE',mensaje),{field_errors:[{campo:'header.entry_mode',codigo:'ENTRADA_ORDEN_PENDIENTE',mensaje}]});
}
// Al enviar o registrar (captura-ciclo, con los archivos del envío ya confirmados): sin entrada elegida ni propuesta no se
// envía. Si nadie la eligió, la propuesta se graba en la cabecera vigente y desde ahí ya no cambia sola (274). Se valida
// antes de cambiar el ciclo y se graba al final, después de sellar la recepción: grabar antes haría que el sello tomara
// la versión vieja como de esta misma operación (DEC-CAP-53 crea versión nueva).
async function entradaVigente(c,config,orderId){
 return (await c.query(`SELECT o.header_revision,h.entry_mode,coalesce(h.entry_mode,${SQL_ENTRADA_SUGERIDA}) AS entry_mode_effective FROM orders o
  JOIN order_header_versions h ON(h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision) WHERE o.laboratory_id=$1 AND o.id=$2`,[config.labId,orderId])).rows[0];
}
export async function exigirEntradaAlEnviarCaptura(c,config,orderId){exigirEntradaCaptura(await entradaVigente(c,config,orderId));}
export async function grabarEntradaAlEnviarCaptura(c,config,orderId){
 const r=await entradaVigente(c,config,orderId);exigirEntradaCaptura(r);
 if(!r.entry_mode)await c.query('UPDATE order_header_versions SET entry_mode=$4 WHERE laboratory_id=$1 AND order_id=$2 AND header_revision=$3 AND entry_mode IS NULL',[config.labId,orderId,r.header_revision,r.entry_mode_effective]);
}
