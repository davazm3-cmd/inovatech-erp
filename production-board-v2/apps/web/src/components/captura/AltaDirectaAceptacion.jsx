import {useEffect,useState} from 'react';
import {validarAltaDirectaAceptacion} from './altaDirectaAceptacion.mjs';
import {longitudTexto} from '../../../../../shared/captura-textos.mjs';

export default function AltaDirectaAceptacion({form,preview,onSubmit,disabled=false}){
 const [priority,setPriority]=useState(''),[siteId,setSiteId]=useState(''),[observations,setObservations]=useState(''),[commitments,setCommitments]=useState({}),[errors,setErrors]=useState([]);
 const keys=(form?.works??[]).map(work=>work.id).join(':');
 useEffect(()=>{setCommitments({});setErrors([]);},[keys]);
 const update=(key,field,value)=>setCommitments(current=>({...current,[key]:{committed_due_date:'',requested_due_date_response:'',reason_code:'',reason:'',...current[key],[field]:value}}));
 const submit=()=>{
  const found=validarAltaDirectaAceptacion({form,preview,priority,siteId,observations,commitments});setErrors(found);if(found.length)return;
  onSubmit({priority,site_id:siteId||null,observations:observations.trim()||null,commitments:form.works.map(work=>{const item=commitments[work.id];return {client_work_key:work.id,committed_due_date:item.committed_due_date,requested_due_date_response:item.requested_due_date_response||null,reason_code:item.reason_code||null,reason:item.reason_code?item.reason.trim():null};})});
 };
 return <section data-capture-id="captura.alta-directa-aceptacion.pantalla-01" aria-label="Registrar y aceptar ahora" data-help-id="captura.revision">
  <h2>Registrar y aceptar</h2><p>La aceptación exige compromisos por trabajo. Revise las propuestas y fechas actuales del laboratorio.</p>
  {errors.length>0&&<div data-capture-id="captura.alta-directa-aceptacion.error-01" role="alert" className="captura-error"><ul>{errors.map((error,index)=><li data-capture-id="captura.alta-directa-aceptacion.error-detalle" data-capture-kind="error" data-capture-instance={error} key={index}>{error}</li>)}</ul></div>}
  {form.works.map((work,index)=>{const value=commitments[work.id]??{},proposal=preview?.date_proposals?.find(item=>item.client_work_key===work.id),requested=work.requested_due_date||form.header.requested_due_date;
   return <fieldset data-capture-instance={work.id} key={work.id} disabled={disabled||!preview}><legend>Trabajo {index+1}</legend>{requested&&<p data-capture-id="captura.alta-directa-aceptacion.mensaje-01" data-capture-kind="mensaje">Fecha deseada: {requested}</p>}{proposal?.proposed_due_date&&<p data-capture-id="captura.alta-directa-aceptacion.mensaje-02" data-capture-kind="mensaje">Propuesta del laboratorio: {proposal.proposed_due_date}</p>}
    <label>Fecha compromiso<input data-capture-id="captura.alta-directa-aceptacion.campo-01" type="date" min={preview?.laboratory_today??undefined} value={value.committed_due_date??''} onChange={e=>update(work.id,'committed_due_date',e.target.value)}/></label>
    {requested&&<label>Respuesta a la fecha deseada<select data-capture-id="captura.alta-directa-aceptacion.campo-02" value={value.requested_due_date_response??''} onChange={e=>update(work.id,'requested_due_date_response',e.target.value)}><option value="">Seleccione</option><option value="aceptada">Aceptar fecha deseada</option><option value="contrapropuesta">Contraproponer fecha</option></select></label>}
    <label>Motivo de fecha<select data-capture-id="captura.alta-directa-aceptacion.campo-03" value={value.reason_code??''} onChange={e=>update(work.id,'reason_code',e.target.value)}><option value="">Sin cambio de propuesta</option>{(preview?.date_reasons??[]).map(reason=><option key={reason.code} value={reason.code}>{reason.label}</option>)}</select></label>
    <label>Explicación del motivo<textarea data-capture-id="captura.alta-directa-aceptacion.campo-04" value={value.reason??''} onChange={e=>update(work.id,'reason',e.target.value)}/></label>
   </fieldset>;
  })}
  <fieldset disabled={disabled||!preview}><legend>Decisión de revisión del laboratorio</legend>
   <label>Prioridad<select data-capture-id="captura.alta-directa-aceptacion.campo-05" value={priority} onChange={e=>setPriority(e.target.value)}><option value="">Seleccione</option><option value="normal">Normal</option><option value="alta">Alta</option><option value="urgente">Urgente</option></select></label>
   <label>Sede<select data-capture-id="captura.alta-directa-aceptacion.campo-06" value={siteId} onChange={e=>setSiteId(e.target.value)}><option value="">Sin sede seleccionada</option>{(preview?.sites??[]).filter(site=>site.active!==false).map(site=><option key={site.id} value={site.id}>{site.name||site.display_name}</option>)}</select></label>
   <label>Observaciones<textarea data-capture-id="captura.alta-directa-aceptacion.campo-07" value={observations} onChange={e=>setObservations(e.target.value)}/><small>{longitudTexto(observations)}/4000</small></label>
   <button type="button" data-testid="captura-alta-directa-registrar-aceptar" onClick={submit}>Registrar y aceptar</button>
  </fieldset>
 </section>;
}
