import {useCallback,useEffect,useRef,useState} from 'react';
import {api,describeError} from '@/lib/api';
import {useCommand} from '@/lib/useApi';
import CotizacionCaptura from './CotizacionCaptura';
import AnticipoCotizacion from './AnticipoCotizacion';
export default function CotizacionOrdenPanel({order,contextId,onOrderChange,disabled=false}){
 const [records,setRecords]=useState(null),[preview,setPreview]=useState(null),[error,setError]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false),[uncertain,setUncertain]=useState(false),[stale,setStale]=useState(false);
 const {enviarComando}=useCommand(),intent=useRef(null),inFlight=useRef(false),seq=useRef(0),access=order?.commercialAccess;
 const orderId=order?.order_id;
 const load=useCallback(async()=>{
  if(!orderId||access?.canRead!==true)return;
  const n=++seq.current,headers={'X-Order-Context':contextId};
  const [record,p]=await Promise.all([api(`/captura/ordenes/${orderId}/cotizacion`,{headers}),access.canPreview===true?api(`/captura/ordenes/${orderId}/cotizacion/preview`,{headers}):Promise.resolve(null)]);
  if(n===seq.current){setRecords(record);setPreview(p);}
 },[orderId,contextId,access?.canRead,access?.canPreview]);
 useEffect(()=>{const sequence=seq;setRecords(null);setPreview(null);setError('');load().catch(e=>setError(describeError(e)));return()=>{sequence.current++;};},[load]);
 useEffect(()=>{if(!busy&&!uncertain)return;const prevent=e=>{e.preventDefault();e.returnValue='';};window.addEventListener('beforeunload',prevent);return()=>window.removeEventListener('beforeunload',prevent);},[busy,uncertain]);
 const refresh=async()=>{const updated=await api(`/captura/ordenes/${orderId}`,{headers:{'X-Order-Context':contextId}});onOrderChange(updated);await load();setStale(false);};
 const perform=async()=>{
  if(inFlight.current||!intent.current)return;inFlight.current=true;setBusy(true);setError('');let confirmed=false;
  try{const a=intent.current;await enviarComando(a.path,a.body,{headers:a.headers});confirmed=true;intent.current=null;setUncertain(false);setNotice('Acción registrada.');await refresh();}
  catch(e){if(confirmed){setStale(true);setError('La acción quedó registrada. Vuelve a cargar el estado antes de continuar.');}else{setUncertain(e.incierto===true);setError(describeError(e));if(!e.incierto)intent.current=null;if(e.code==='REVISION_CAMBIO')setStale(true);}}
  finally{setBusy(false);inFlight.current=false;}
 };
 const command=(suffix,body)=>{if(disabled||busy||uncertain||stale)return;intent.current={path:`/captura/ordenes/${orderId}/${suffix}`,body:structuredClone(body),headers:{'X-Order-Context':contextId}};perform();};
 if(access?.canRead!==true)return null;
 return <section>{notice&&<p data-capture-id="captura.cotizacion-orden-panel.estado-01" data-help-id="captura.cotizacion" role="status">{notice}</p>}{uncertain&&<button disabled={busy} onClick={perform}>Comprobar la misma acción de cotización</button>}{stale&&<button disabled={busy||uncertain} onClick={()=>refresh().catch(e=>setError(describeError(e)))}>Volver a cargar la cotización</button>}
 <CotizacionCaptura commercialAccess={access} current={records?.current} initial={records?.initial} preview={preview} adminRevision={order.admin_revision} contextId={contextId} works={order.works} busy={disabled||busy||uncertain||stale} error={error} onSaveQuote={records?body=>command('cotizacion',body):undefined} onCommercial={body=>command('comercial',body)} onUrgency={body=>command('urgencia',body)}/>
 <AnticipoCotizacion order={order} disabled={disabled||busy||uncertain||stale} onRegistered={()=>refresh().catch(e=>setError(describeError(e)))}/></section>;
}
