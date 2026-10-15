import {useCallback,useEffect,useRef,useState} from 'react';
import {api,describeError} from '@/lib/api';
import {useCommand} from '@/lib/useApi';
import ConversionPortalPanel from './ConversionPortalPanel';
import PresupuestoAcciones from './PresupuestoAcciones';

export default function PresupuestoOrdenPanel({order,contextId,disabled=false,onCompleted,onPendingChange,context,conversionEdit,conversionEditing=false,onConversionEditing,onConversionCompleted,onReceipt,validateConversion}){
 const [data,setData]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[uncertain,setUncertain]=useState(false),[recovery,setRecovery]=useState(false);
 const [conversionPending,setConversionPending]=useState({busy:false,uncertain:false,recovery:false});
 const onConversionPending=useCallback(next=>setConversionPending(next),[]);
 const portal=['clinic_admin','clinic_staff','clinic_dentist','independent_dentist'].includes(context?.kind);
 const attempt=useRef(null),inFlight=useRef(false),sequence=useRef(0);const {enviarComando}=useCommand();
 const id=order?.order_id;
 const load=useCallback(async()=>{
  if(!id||!contextId)return;const seq=++sequence.current;
  const query=new URLSearchParams({context_id:contextId});
  const next=await api(`/captura/ordenes/${id}/presupuesto/acciones?${query}`,{headers:{'X-Order-Context':contextId}});
  if(seq===sequence.current)setData(next);
 },[id,contextId]);
 useEffect(()=>{if(conversionEditing||conversionPending.busy||conversionPending.uncertain||conversionPending.recovery)return;const counter=sequence;setData(null);load().catch(e=>setError(describeError(e)));return()=>{counter.current++;};},[load,order?.revision,order?.admin_revision,conversionEditing,conversionPending.busy,conversionPending.uncertain,conversionPending.recovery]);
 useEffect(()=>{onPendingChange?.({busy:busy||conversionPending.busy,uncertain:uncertain||conversionPending.uncertain,recovery:recovery||conversionPending.recovery});},[busy,uncertain,recovery,conversionPending,onPendingChange]);
 useEffect(()=>{if(!busy&&!uncertain&&!recovery)return;const warn=e=>{e.preventDefault();e.returnValue='';};window.addEventListener('beforeunload',warn);return()=>window.removeEventListener('beforeunload',warn);},[busy,uncertain,recovery]);
 const recover=async()=>{setBusy(true);try{await load();await onCompleted?.();setRecovery(false);setError('');}catch(e){setRecovery(true);setError(describeError(e));}finally{setBusy(false);}};
 const send=async()=>{
  if(inFlight.current||!attempt.current)return;inFlight.current=true;setBusy(true);setError('');let confirmed=false;
  try{const a=attempt.current,result=await enviarComando(a.path,a.body,{headers:{'X-Order-Context':contextId}});confirmed=true;attempt.current=null;setUncertain(false);await load();await onCompleted?.(result);return result;}
  catch(e){if(confirmed){setRecovery(true);setError('La acción quedó registrada. Recupera el estado actualizado antes de continuar.');}else{setUncertain(e.incierto===true);if(!e.incierto)attempt.current=null;setError(describeError(e));}throw e;}
  finally{inFlight.current=false;setBusy(false);}
 };
 const run=(action,body)=>{if(disabled||busy||uncertain||recovery)return Promise.reject(new Error('Resuelve la acción pendiente antes de continuar.'));attempt.current={path:`/captura/ordenes/${id}/presupuesto/${action}`,body};return send();};
 return <section data-capture-id="captura.presupuesto-orden-panel.pantalla-01" data-help-id="captura.presupuesto" aria-label="Presupuesto de la orden">
  {error&&<p data-capture-id="captura.presupuesto-orden-panel.error-01" role="alert">{error}</p>}
  {uncertain&&<><p data-capture-id="captura.presupuesto-orden-panel.mensaje-01" data-capture-kind="mensaje">El resultado está pendiente. Comprueba la misma acción.</p><button type="button" disabled={busy} onClick={()=>send().catch(()=>{})}>Comprobar la misma acción de presupuesto</button></>}
  {recovery&&<button type="button" disabled={busy} onClick={recover}>Recuperar el estado del presupuesto</button>}
  {data&&<PresupuestoAcciones order={data.order} capabilities={{...data.capabilities,canConvert:portal?false:data.capabilities.canConvert}} disabled={disabled||busy||uncertain||recovery||conversionEditing} onPublish={body=>run('publicar',body)} onConvert={body=>run('convertir',body)}/>}
  {data&&portal&&<ConversionPortalPanel order={{...data.order,order_id:id}} capabilities={data.capabilities} context={context} editBody={conversionEdit} editing={conversionEditing} onEditingChange={onConversionEditing} enviarComando={enviarComando} onReceipt={onReceipt} onCompleted={async(receipt,fresh)=>{await onConversionCompleted(receipt,fresh);await load();}} onPendingChange={onConversionPending} validate={validateConversion} disabled={disabled||busy||uncertain||recovery}/>}
 </section>;
}
