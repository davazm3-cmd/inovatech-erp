import {useCallback,useEffect,useState} from 'react';
import {api} from '@/lib/api';
import {longitudTexto} from '../../../../../shared/captura-textos.mjs';
import {prepararCancelacionTrabajo} from './cancelacionTrabajoFormulario.mjs';
import {useAccionOrdenPendiente} from './useAccionOrdenPendiente.mjs';

export default function CancelacionTrabajoOrdenPanel({order,contextId,onCompleted,onPendingChange,disabled=false}) {
 const [metadata,setMetadata]=useState(null),[workId,setWorkId]=useState(''),[reasonCode,setReasonCode]=useState(''),[reasonText,setReasonText]=useState(''),[relatedOrderId,setRelatedOrderId]=useState(''),[readError,setReadError]=useState('');
 const reload=useCallback(async()=>{const next=await api(`/captura/ordenes/${order.order_id}/estado`,{headers:{'X-Order-Context':contextId}});setMetadata(next);setWorkId('');setReasonCode('');setReasonText('');setRelatedOrderId('');setReadError('');},[order.order_id,contextId]);
 const action=useAccionOrdenPendiente({contextId,reload,onCompleted,onPendingChange,disabled});
 useEffect(()=>{if(!action.busy&&!action.uncertain&&!action.confirmed)reload().catch(e=>setReadError(e.message??'No se pudieron consultar los motivos.'));},[reload,order.revision,order.admin_revision,action.busy,action.uncertain,action.confirmed]);
 const reason=metadata?.cancellation_reasons?.find(r=>r.code===reasonCode);
 const available=Boolean(order.cycle?.frozen_at&&!order.cycle?.cancelled_at&&!order.cycle?.delivered_at&&!order.awaiting_clinic_approval&&order.works?.length>1&&metadata?.capabilities?.cancelar?.allowed);
 const confirm=()=>{const prepared=prepararCancelacionTrabajo({order,metadata,workId,reasonCode,reasonText,relatedOrderId});if(prepared.error){setReadError(prepared.error);return;}setReadError('');action.start(prepared);};
 if(!order?.order_id||!contextId)return null;
 return <section data-capture-id="captura.cancelacion-trabajo-orden-panel.pantalla-01" aria-label="Cancelar un trabajo en producción" data-help-id="captura.estado"><h2>Cancelar un trabajo en producción</h2>
  {(readError||action.error)&&<p data-capture-id="captura.cancelacion-trabajo-orden-panel.error-01" role="alert">{readError||action.error}</p>}
  {action.uncertain&&<div data-capture-id="captura.cancelacion-trabajo-orden-panel.estado-01" role="status"><p data-capture-id="captura.cancelacion-trabajo-orden-panel.mensaje-01" data-capture-kind="mensaje">El resultado es incierto. Compruebe la misma acción antes de cambiar de orden o contexto.</p><button type="button" disabled={action.busy} onClick={action.retry}>Comprobar la misma cancelación</button></div>}
  {action.confirmed&&<button type="button" disabled={action.busy} onClick={action.recover}>Recuperar la orden después de la cancelación registrada</button>}
  {available&&<fieldset disabled={action.blocked}><legend>Trabajo y motivo</legend><label>Trabajo vigente<select data-capture-id="captura.cancelacion-trabajo-orden-panel.campo-01" value={workId} onChange={e=>setWorkId(e.target.value)}><option value="">Seleccione un trabajo</option>{order.works.map((work,i)=><option key={work.work_id} value={work.work_id}>Trabajo {i+1} · {work.display_name||work.description||'Sin descripción'}</option>)}</select></label>
   <label>Motivo<select data-capture-id="captura.cancelacion-trabajo-orden-panel.campo-02" value={reasonCode} onChange={e=>{setReasonCode(e.target.value);setRelatedOrderId('');}}><option value="">Seleccione un motivo vigente</option>{metadata.cancellation_reasons.map(item=><option key={item.code} value={item.code}>{item.label}</option>)}</select></label>
   <label>Explicación<textarea data-capture-id="captura.cancelacion-trabajo-orden-panel.campo-03" value={reasonText} aria-invalid={longitudTexto(reasonText)>500} onChange={e=>setReasonText(e.target.value)}/></label><small data-capture-id="captura.cancelacion-trabajo-orden-panel.mensaje-02" data-capture-kind="mensaje">{longitudTexto(reasonText)} / 500 caracteres</small>
   {reason?.requires_related_order&&<label>Orden relacionada<select data-capture-id="captura.cancelacion-trabajo-orden-panel.campo-04" value={relatedOrderId} onChange={e=>setRelatedOrderId(e.target.value)}><option value="">Seleccione la orden</option>{metadata.related_orders.map(item=><option key={item.order_id} value={item.order_id}>{item.folio||'Borrador propio'}</option>)}</select></label>}
   <p data-capture-id="captura.cancelacion-trabajo-orden-panel.mensaje-03" data-capture-kind="mensaje">Se cerrarán las unidades de producción de este trabajo sin marcarlas entregadas y se liberarán sus reservas pendientes. Los demás trabajos de la orden seguirán vigentes. Inventarios debe resolver el material ya entregado; Cobranza debe revisar el cargo y los pagos de la orden.</p>
   <button type="button" onClick={confirm}>Confirmar cancelación del trabajo</button></fieldset>}
  {!available&&!action.uncertain&&!action.confirmed&&<p data-capture-id="captura.cancelacion-trabajo-orden-panel.mensaje-04" data-capture-kind="mensaje">Esta acción requiere una orden en producción con al menos dos trabajos vigentes, permiso de cancelación y motivos configurados.</p>}
  <button type="button" disabled={action.blocked} onClick={()=>reload().catch(e=>setReadError(e.message??'No se pudieron consultar los motivos.'))}>Actualizar acciones disponibles</button>
 </section>;
}
