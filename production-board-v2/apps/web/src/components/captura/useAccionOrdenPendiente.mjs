import {useEffect,useRef,useState} from 'react';
import {useCommand} from '@/lib/useApi';
// Single explicit intention. Once confirmed, a failed refresh can only retry GET, never POST.
export function useAccionOrdenPendiente({contextId,reload,onCompleted,onPendingChange,disabled=false}){
 const {enviarComando}=useCommand(),attempt=useRef(null),sending=useRef(false);
 const [busy,setBusy]=useState(false),[uncertain,setUncertain]=useState(false),[confirmed,setConfirmed]=useState(null),[error,setError]=useState('');
 useEffect(()=>{onPendingChange?.({busy,uncertain,confirmedUnread:Boolean(confirmed)});},[busy,uncertain,confirmed,onPendingChange]);
 useEffect(()=>{if(!busy&&!uncertain&&!confirmed)return;const warn=e=>{e.preventDefault();e.returnValue='';};window.addEventListener('beforeunload',warn);return()=>window.removeEventListener('beforeunload',warn);},[busy,uncertain,confirmed]);
 const recover=async receipt=>{setBusy(true);try{await reload();await onCompleted?.(receipt);setConfirmed(null);setError('');}catch(e){setError(`La acción quedó registrada; falta recuperar la orden. ${e.message??''}`);}finally{setBusy(false);}};
 const send=async()=>{if(sending.current||!attempt.current||confirmed)return;sending.current=true;setBusy(true);setError('');try{const a=attempt.current,r=await enviarComando(a.path,a.body,{headers:{'X-Order-Context':a.body.context_id??contextId}});attempt.current=null;setUncertain(false);setConfirmed(r);await recover(r);}catch(e){setUncertain(Boolean(e.incierto));setError(e.message??'No se pudo completar la acción.');if(!e.incierto)attempt.current=null;}finally{sending.current=false;setBusy(false);}};
 const start=prepared=>{if(disabled||busy||uncertain||confirmed)return;if(prepared.error){setError(prepared.error);return;}attempt.current=prepared;send();};
 return {busy,uncertain,confirmed,error,blocked:disabled||busy||uncertain||Boolean(confirmed),start,retry:send,recover:()=>recover(confirmed)};
}
