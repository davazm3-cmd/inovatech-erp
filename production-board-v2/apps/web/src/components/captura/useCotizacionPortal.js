import {useEffect,useRef,useState}from 'react';
import {describeError}from '@/lib/api';
import {firmaVistaPortal,aceptacionVistaVigente}from './portal-cotizacion-ui.mjs';
export default function useCotizacionPortal({request,enviarComando,enabled=true,validate=()=>[],money=true}){
 const [view,setView]=useState(null),[phase,setPhase]=useState('lista'),[error,setError]=useState('');
 const attempt=useRef(null),running=useRef(false),generation=useRef(0),alive=useRef(true),signature=firmaVistaPortal(request);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
 useEffect(()=>{if(!['consultando','incierto'].includes(phase))return;const warn=e=>{e.preventDefault();e.returnValue='';};window.addEventListener('beforeunload',warn);return()=>window.removeEventListener('beforeunload',warn);},[phase]);
 useEffect(()=>{generation.current++;setView(null);setError('');},[signature,enabled]);
 const send=async()=>{
  if(running.current||!attempt.current)return;running.current=true;setPhase('consultando');setError('');const a=attempt.current,n=generation.current;
  try{const result=await enviarComando(a.request.path,a.request.body,{headers:{'X-Order-Context':a.request.body.context_id??a.request.body.edit?.context_id}});attempt.current=null;
   if(alive.current&&n===generation.current&&a.signature===signature){setView({result,request:a.request,signature:a.signature,confirmed:false});setPhase('lista');}
  }catch(e){if(alive.current){setPhase(e.incierto?'incierto':'lista');setError(describeError(e));if(!e.incierto){attempt.current=null;setView(null);}}}
  finally{running.current=false;if(alive.current&&n!==generation.current)setPhase(attempt.current?'incierto':'lista');}
 };
 const consult=async()=>{if(!enabled||running.current||phase==='incierto')return;const errors=validate();if(errors.length){setError(errors.join(' '));return;}attempt.current={request:structuredClone(request),signature};setView(null);await send();};
 const confirm=value=>setView(v=>v?{...v,confirmed:value===true}:null);
 const clear=()=>{if(!attempt.current&&!running.current)setView(null);};
 return{view,phase,error,consult,retry:send,confirm,clear,valid:enabled&&aceptacionVistaVigente(view,request,{money}),busy:phase==='consultando',uncertain:phase==='incierto'};
}
