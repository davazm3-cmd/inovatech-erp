import {useCallback,useEffect,useState} from 'react';
import {api} from '@/lib/api';
import {useAccionOrdenPendiente} from './useAccionOrdenPendiente.mjs';
import {longitudTexto} from '../../../../../shared/captura-textos.mjs';
import ColoresTrabajoCaptura from './ColoresTrabajoCaptura';
import LineasClinicasCambioProductivo from './LineasClinicasCambioProductivo';
import {erroresLineasCambioProductivo} from './cambioProductivoClinico.mjs';
import {catalogoEditor} from './OdontogramaCaptura';

export default function CambioProductivoOrdenPanel({order,contextId,catalog=[],technicalCatalog=[],onCompleted,onPendingChange,disabled=false}) {
 const [impact,setImpact]=useState(null),[error,setError]=useState(''),[workId,setWorkId]=useState('');
 const [reason,setReason]=useState(''),[description,setDescription]=useState(''),[instructions,setInstructions]=useState('');
 const [details,setDetails]=useState({});
 const [lines,setLines]=useState([]);
 const [commonInstructions,setCommonInstructions]=useState(''),[receivedAt,setReceivedAt]=useState(''),[dueDate,setDueDate]=useState('');
 const [workField,setWorkField]=useState('instructions'),[commonField,setCommonField]=useState('instructions');
 const reload=useCallback(async()=>{
  const next=await api(`/captura/ordenes/${order.order_id}/cambio-productivo/impacto`,{headers:{'X-Order-Context':contextId}});
  setImpact(next);setError('');setReason('');setWorkId('');
 },[order.order_id,contextId]);
 const action=useAccionOrdenPendiente({contextId,reload,onCompleted,onPendingChange,disabled});
 useEffect(()=>{let active=true;api(`/captura/ordenes/${order.order_id}/cambio-productivo/impacto`,{headers:{'X-Order-Context':contextId}})
  .then(next=>{if(active)setImpact(next);}).catch(e=>{if(active)setError(e.message||e.code);});return()=>{active=false;};},[order.order_id,order.revision,contextId]);
 const work=order.works?.find(w=>w.work_id===workId),target=impact?.works?.find(w=>w.work_id===workId);
 const selectWork=id=>{setWorkId(id);const selected=order.works?.find(w=>w.work_id===id);setDescription(selected?.description??'');setInstructions(selected?.instructions??'');setDetails(structuredClone(selected?.details??{}));setLines(structuredClone(selected?.lines??[]));setWorkField('instructions');setReason('');};
 const validReason=reason.trim()&&longitudTexto(reason)<=500;
 const sendWork=()=>{
  if(!validReason||!target?.can_change||!work){setError('Seleccione un trabajo disponible y escriba el motivo del cambio.');return;}
  if(workField==='lines'){
   const errors=erroresLineasCambioProductivo(work,lines,catalogoEditor(catalog));
   if(errors.length){setError(errors[0]);return;}
  }
  const patch=workField==='description'?{description}:workField==='details'?{details}:workField==='lines'?{lines}:{instructions:instructions||null};
  if((workField==='description'&&description===work.description)||(workField==='instructions'&&(instructions||null)===(work.instructions??null))||
   (workField==='details'&&JSON.stringify(details)===JSON.stringify(work.details??{}))||
   (workField==='lines'&&JSON.stringify(lines)===JSON.stringify(work.lines??[]))){setError('Cambie el contenido antes de confirmarlo.');return;}
  setError('');action.start({path:`/captura/ordenes/${order.order_id}/trabajos/${workId}/cambio-productivo`,body:{context_id:contextId,
   expected_order_revision:impact.revision,expected_admin_revision:impact.admin_revision,
   expected_work_revision:target.work_revision,expected_unit_revision:target.unit_revision,reason:reason.trim(),...patch}});
 };
 const sendCommon=()=>{
  if(!validReason||!impact?.works?.length||impact.works.some(w=>!w.can_change)){setError('Todas las unidades deben tener un paso disponible y el cambio necesita motivo.');return;}
  const patch=commonField==='instructions'?{instructions:commonInstructions||null}:commonField==='received_at'?{received_at:receivedAt?new Date(receivedAt).toISOString():null}:{requested_due_date:dueDate||null};
  const [field,value]=Object.entries(patch)[0];if(value===(order.header?.[field]??null)){setError('Cambie el contenido antes de confirmarlo.');return;}
  setError('');action.start({path:`/captura/ordenes/${order.order_id}/cabecera-productiva`,body:{context_id:contextId,
   expected_order_revision:impact.revision,expected_admin_revision:impact.admin_revision,reason:reason.trim(),...patch}});
 };
 return <section data-capture-id="captura.cambio-productivo-orden-panel.pantalla-01" data-help-id="captura.trabajos" aria-label="Cambio de fabricación"><h2>Cambio de fabricación</h2>
  <p>El laboratorio revisa el cambio. Se aplicará desde el siguiente paso no iniciado y se avisará a la estación afectada.</p>
  {(error||action.error)&&<p data-capture-id="captura.cambio-productivo-orden-panel.error-01" data-help-id="captura.trabajos" role="alert">{error||action.error}</p>}
  {action.uncertain&&<button type="button" disabled={action.busy} onClick={action.retry}>Comprobar la misma acción</button>}
  {action.confirmed&&<button type="button" disabled={action.busy} onClick={action.recover}>Recuperar la orden actualizada</button>}
  <fieldset disabled={action.blocked||!impact}><legend>Revisión del laboratorio</legend>
   <label>Motivo del cambio<textarea data-capture-id="captura.cambio-productivo-orden-panel.campo-01" data-help-id="captura.trabajos" value={reason} onChange={e=>setReason(e.target.value)} aria-invalid={longitudTexto(reason)>500}/></label>
   <small>{longitudTexto(reason)} / 500 caracteres</small>
   <label>Trabajo<select data-capture-id="captura.cambio-productivo-orden-panel.campo-02" data-help-id="captura.trabajos" value={workId} onChange={e=>selectWork(e.target.value)}><option value="">Seleccione un trabajo</option>
    {(impact?.works??[]).map(w=><option key={w.work_id} value={w.work_id} disabled={!w.can_change}>{w.unit_code} · {w.can_change?`paso ${w.effective_node} disponible`:'sin paso disponible'}</option>)}</select></label>
   {work&&target?.can_change&&<div><label>Dato del trabajo<select data-capture-id="captura.cambio-productivo-orden-panel.campo-03" data-help-id="captura.trabajos" value={workField} onChange={e=>setWorkField(e.target.value)}><option value="instructions">Instrucciones de fabricación</option><option value="description">Descripción clínica</option>{work.details_schema_version==='captura-colores-v1'&&<option value="details">Colores clínicos</option>}{work.lines?.length>0&&<option value="lines">Datos clínicos del odontograma</option>}</select></label>
    {workField==='description'?<label>Descripción<textarea data-capture-id="captura.cambio-productivo-orden-panel.campo-04" data-help-id="captura.trabajos" value={description} onChange={e=>setDescription(e.target.value)}/></label>:
     workField==='details'?<ColoresTrabajoCaptura value={details} onChange={setDetails} contextId={contextId} disabled={action.blocked} schemaVersion={work.details_schema_version}/>:
     workField==='lines'?<LineasClinicasCambioProductivo lines={lines} catalog={catalog} technicalCatalog={technicalCatalog} onChange={setLines} disabled={action.blocked}/>:
     <label>Instrucciones<textarea data-capture-id="captura.cambio-productivo-orden-panel.campo-05" data-help-id="captura.trabajos" value={instructions} onChange={e=>setInstructions(e.target.value)}/></label>}
    <button type="button" onClick={sendWork}>Aprobar cambio de trabajo</button></div>}
   {impact?.works?.length>0&&<div><h3>Datos comunes de la orden</h3><p data-capture-id="captura.cambio-productivo-orden-panel.mensaje-01" data-capture-kind="mensaje">El cambio requiere un paso disponible en cada unidad incorporada.</p>
    <label>Dato común<select data-capture-id="captura.cambio-productivo-orden-panel.campo-06" data-help-id="captura.trabajos" value={commonField} onChange={e=>setCommonField(e.target.value)}><option value="instructions">Instrucciones generales</option><option value="received_at">Fecha de recepción</option><option value="requested_due_date">Fecha solicitada</option></select></label>
    {commonField==='instructions'?<label>Instrucciones generales<textarea data-capture-id="captura.cambio-productivo-orden-panel.campo-07" data-help-id="captura.trabajos" value={commonInstructions} onChange={e=>setCommonInstructions(e.target.value)}/></label>:commonField==='received_at'?<label>Fecha de recepción<input data-capture-id="captura.cambio-productivo-orden-panel.campo-08" data-help-id="captura.trabajos" type="datetime-local" value={receivedAt} onChange={e=>setReceivedAt(e.target.value)}/></label>:<label>Fecha solicitada<input data-capture-id="captura.cambio-productivo-orden-panel.campo-09" data-help-id="captura.trabajos" type="date" value={dueDate} onChange={e=>setDueDate(e.target.value)}/></label>}
    <button type="button" disabled={impact.works.some(w=>!w.can_change)} onClick={sendCommon}>Aprobar cambio común</button></div>}
  </fieldset><button type="button" disabled={action.blocked} onClick={()=>reload().catch(e=>setError(e.message||e.code))}>Actualizar pasos disponibles</button>
 </section>;
}
