import {longitudTexto} from '../../../../../shared/captura-textos.mjs';
import HistoriaAprobacionClinica from './HistoriaAprobacionClinica.jsx';
import {useCallback,useEffect,useRef,useState} from 'react';
import {api,describeError} from '@/lib/api';
import {useCommand} from '@/lib/useApi';
import {intentoResolucionClinica,erroresResolucionClinica,faseResolucionClinica} from './captura-aprobacion-ui.mjs';
const portal=new Set(['clinic_admin','clinic_staff','clinic_dentist']);
export function AprobacionClinicaFormulario({metadata,reason,onReason,onResolve,phase='lista',error='',notice='',disabled=false,onRetry,onRecover}){
 if(!metadata?.awaiting_clinic_approval&&!notice&&!error&&phase==='lista')return null;
 const locked=disabled||phase!=='lista',canResolve=metadata?.canResolve===true;
 return <section data-capture-id="captura.aprobacion-clinica-orden-panel.pantalla-01" aria-label="Aprobación de la clínica" data-help-id="captura.aprobacion-clinica">
 {metadata?.awaiting_clinic_approval&&<><p data-capture-id="captura.aprobacion-clinica-orden-panel.mensaje-01" data-capture-kind="mensaje">Esperando la aprobación de la clínica</p><p data-capture-id="captura.aprobacion-clinica-orden-panel.mensaje-02" data-capture-kind="mensaje">El pedido aún no está enviado al laboratorio.</p>{metadata.requested_at&&<p data-capture-id="captura.aprobacion-clinica-orden-panel.mensaje-03" data-capture-kind="mensaje">Solicitud registrada: <time>{metadata.requested_at}</time></p>}</>}
 {notice&&<p data-capture-id="captura.aprobacion-clinica-orden-panel.estado-01" role="status">{notice}</p>}{error&&<p data-capture-id="captura.aprobacion-clinica-orden-panel.error-01" role="alert">{error}</p>}
 {canResolve&&<fieldset disabled={locked}><legend>Decidir sobre el pedido</legend><p data-capture-id="captura.aprobacion-clinica-orden-panel.mensaje-04" data-capture-kind="mensaje">Aprobar envía el pedido a revisión del laboratorio. No es la aceptación del laboratorio.</p><button type="button" onClick={()=>onResolve('aprobada')}>Aprobar pedido</button><label>Motivo del rechazo<textarea data-capture-id="captura.aprobacion-clinica-orden-panel.campo-01" value={reason} aria-invalid={longitudTexto(reason)>500} onChange={e=>onReason(e.target.value)}/><small data-capture-id="captura.aprobacion-clinica-orden-panel.mensaje-05" data-capture-kind="mensaje">{longitudTexto(reason)} / 500 caracteres{longitudTexto(reason)>500?' · Acorte el motivo para guardar.':''}</small></label><button type="button" disabled={erroresResolucionClinica('rechazada',reason).length>0} onClick={()=>onResolve('rechazada')}>Rechazar pedido</button></fieldset>}
 {phase==='incierta'&&<div data-capture-id="captura.aprobacion-clinica-orden-panel.error-02" role="alert"><p data-capture-id="captura.aprobacion-clinica-orden-panel.mensaje-06" data-capture-kind="mensaje">El resultado está pendiente. Compruebe la misma decisión; no inicie otra.</p><button type="button" disabled={disabled} onClick={onRetry}>Comprobar la misma decisión</button></div>}
 {['confirmada_por_recuperar','lectura_pendiente'].includes(phase)&&<button type="button" disabled={disabled} onClick={onRecover}>Recuperar estado actual</button>}
 </section>;
}
export default function AprobacionClinicaOrdenPanel({order,context,onCompleted,onPendingChange,disabled=false,initialMetadata=null}){
 const orderId=order?.order_id,contextId=context?.context_id??context?.id,eligible=portal.has(context?.kind)&&context?.permissions?.includes('orders.read')===true&&Boolean(order?.awaiting_clinic_approval);
 const [metadata,setMetadata]=useState(initialMetadata),[phase,setPhase]=useState(initialMetadata?'lista':'lectura_pendiente'),[reason,setReason]=useState(''),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const attempt=useRef(null),receipt=useRef(null),inFlight=useRef(false),seq=useRef(0);const {enviarComando}=useCommand();
 const headers={'X-Order-Context':contextId};
 const loadMetadata=useCallback(async()=>{const token=++seq.current;const data=await api(`/captura/ordenes/${orderId}/aprobacion-clinica?${new URLSearchParams({context_id:contextId})}`,{headers:{'X-Order-Context':contextId}});if(token===seq.current)setMetadata(data);return data;},[orderId,contextId]);
 useEffect(()=>{if(!eligible||initialMetadata)return;const counter=seq;let active=true;setPhase('lectura_pendiente');loadMetadata().then(()=>{if(active)setPhase('lista');}).catch(e=>{if(active)setError(describeError(e));});return()=>{active=false;counter.current++;};},[eligible,initialMetadata,loadMetadata]);
 const pending=eligible&&phase!=='lista';useEffect(()=>{onPendingChange?.(pending);},[pending,onPendingChange]);
 useEffect(()=>{if(!pending)return;const prevent=e=>{e.preventDefault();e.returnValue='';};window.addEventListener('beforeunload',prevent);return()=>window.removeEventListener('beforeunload',prevent);},[pending]);
 async function recover(){
  if(inFlight.current)return;inFlight.current=true;setError('');
  try{if(receipt.current){if(receipt.current.result==='rechazada'){onPendingChange?.(false);await onCompleted?.(receipt.current,null);}else{const fresh=await api(`/captura/ordenes/${orderId}`,{headers});await onCompleted?.(receipt.current,fresh);}setMetadata(null);}else{await loadMetadata();}
   setPhase('lista');attempt.current=null;
  }catch(e){setError(receipt.current?'La decisión quedó registrada; falta recuperar la lectura actual. '+describeError(e):describeError(e));}
  finally{inFlight.current=false;}
 }
 async function send(){
  if(inFlight.current||!attempt.current)return;inFlight.current=true;setPhase(p=>faseResolucionClinica(p,p==='incierta'?'reintentar':'iniciar'));setError('');
  let confirmed=false;
  try{const intent=attempt.current,result=await enviarComando(intent.path,intent.body,{headers:intent.headers});confirmed=true;receipt.current=result;attempt.current=null;setMetadata(previous=>previous?{...previous,awaiting_clinic_approval:false,canResolve:false}:null);setPhase(p=>faseResolucionClinica(p,'confirmado'));setNotice(result.result==='aprobada'?'Pedido aprobado por la clínica y enviado para revisión del laboratorio.':'Pedido rechazado con motivo; vuelve al borrador de quien lo solicitó.');
   if(result.result==='rechazada'){onPendingChange?.(false);await onCompleted?.(result,null);}else{const fresh=await api(`/captura/ordenes/${orderId}`,{headers:intent.headers});await onCompleted?.(result,fresh);}setMetadata(null);setPhase('lista');
  }catch(e){if(confirmed){setPhase(p=>faseResolucionClinica(p,'confirmado'));setError('La decisión quedó registrada; falta recuperar la lectura actual. '+describeError(e));}else if(e.incierto){setPhase(p=>faseResolucionClinica(p,'incierto'));setError(describeError(e));}else{attempt.current=null;setPhase(p=>faseResolucionClinica(p,'rechazo'));setError(describeError(e));}}
  finally{inFlight.current=false;}
 }
 function resolve(result){if(disabled||phase!=='lista')return;try{attempt.current=intentoResolucionClinica(metadata,contextId,result,reason);send();}catch(e){setError(e.message);}}
 const historyEligible=portal.has(context?.kind)&&context?.permissions?.includes('orders.read')&&orderId;
 if(!eligible&&!receipt.current&&!historyEligible)return null;
 return <><HistoriaAprobacionClinica orderId={orderId}context={context}refreshToken={receipt.current?.decision_id??order?.revision}/><AprobacionClinicaFormulario metadata={metadata} reason={reason} onReason={setReason} onResolve={resolve} phase={phase} error={error} notice={notice} disabled={disabled||phase==='enviando'} onRetry={send} onRecover={recover}/></>;
}
