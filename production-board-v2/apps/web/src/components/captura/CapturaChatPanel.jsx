import {useCallback,useEffect,useRef,useState} from 'react';
import {api,describeError} from '@/lib/api';
import {useCommand} from '@/lib/useApi';
import {longitudTexto} from '../../../../../shared/captura-textos.mjs';
export function errorTextoChatCaptura(text){const n=longitudTexto(text);if(!n)return 'Escribe el mensaje.';return n>2000?`El mensaje admite hasta 2,000 caracteres; lleva ${n}. Acórtalo para enviarlo.`:null;}
export function combinarMensajesCaptura(previous,next){const seen=new Map(previous.map(m=>[m.id,m]));for(const m of next)seen.set(m.id,m);return [...seen.values()].sort((a,b)=>a.seq-b.seq);}
const fecha=at=>{const d=new Date(at);return Number.isNaN(d.getTime())?'':d.toLocaleString('es-MX');};
// GET nunca registra lectura: abrir el hilo dispara el comando para esta persona.
export default function CapturaChatPanel({orderId,contextId=null,cycle={},permissions={lab:[],context:[]},initialThread=null}){
 const [thread,setThread]=useState(initialThread),[text,setText]=useState(''),[loading,setLoading]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[uncertain,setUncertain]=useState(false);
 const seq=useRef(0),attempt=useRef(null),sending=useRef(false),detailsRef=useRef(null);const {enviarComando}=useCommand();
 const invalidate=useCallback(()=>{seq.current++;},[]);
 const allowed=permissions.lab?.includes('ordenes.leer')||permissions.context?.includes('orders.read');
 const closed=Boolean(cycle.cancelled_at||cycle.delivered_at||['entregada','cancelada'].includes(cycle.status));
 const privateDraft=cycle.review_status==='borrador'&&!cycle.published_at;
 const path=orderId?`/captura/ordenes/${encodeURIComponent(orderId)}/mensajes`:null;
 const headers=contextId?{'X-Order-Context':contextId}:{};
 const load=useCallback(async(after=0,markOnOpen=false)=>{
  if(!orderId||!allowed||privateDraft)return;const request=++seq.current;setLoading(true);setError('');
  try{const value=await api(`/captura/ordenes/${encodeURIComponent(orderId)}/mensajes?after_seq=${after}&limit=50`,{headers:contextId?{'X-Order-Context':contextId}:{}});
   if(request!==seq.current)return;
   setThread(previous=>({...value,items:after?combinarMensajesCaptura(previous?.items??[],value.items):value.items}));
   if(markOnOpen&&Number(value.last_seq)>Number(value.last_read_seq)){
    try{await enviarComando(`${path}/lectura`,{context_id:contextId,last_read_seq:Number(value.last_seq)},{headers:contextId?{'X-Order-Context':contextId}:{}});
     if(request===seq.current)setThread(previous=>({...previous,last_read_seq:value.last_seq,unread_count:0}));
    }catch(e){if(request===seq.current)setError(describeError(e));}
   }
  }
  catch(e){if(request===seq.current){setThread(null);setError(describeError(e));}}
  finally{if(request===seq.current)setLoading(false);}
 },[orderId,contextId,allowed,privateDraft,enviarComando,path]);
 // Contador antes de abrir: lectura pura que no marca leído. Si la orden no admite chat (por ejemplo, una orden
 // anterior a la Captura de orden), el servidor la omite y el panel lo dice en lugar de ofrecer un hilo vacío.
 const [pending,setPending]=useState(null);
 useEffect(()=>{
  if(!orderId||!allowed||privateDraft||initialThread)return;let alive=true;
  api(`/captura/mensajes/no-leidos?order_ids=${encodeURIComponent(orderId)}`,{headers:contextId?{'X-Order-Context':contextId}:{}})
   .then(v=>{if(alive)setPending(v.items?.[0]?{count:v.items[0].unread_count,available:true}:{count:0,available:false});})
   .catch(()=>{if(alive)setPending(null);});
  return()=>{alive=false;};
 },[orderId,contextId,allowed,privateDraft,initialThread]);
 useEffect(()=>{setThread(initialThread);setText('');setError('');if(detailsRef.current?.open)load(0,true);return invalidate;},[load,initialThread,invalidate]);
 useEffect(()=>{if(!uncertain&&!busy)return;const warn=e=>{e.preventDefault();e.returnValue='';};window.addEventListener('beforeunload',warn);return()=>window.removeEventListener('beforeunload',warn);},[uncertain,busy]);
 const send=async()=>{
  if(sending.current||!attempt.current)return;sending.current=true;setBusy(true);setError('');
  try{const a=attempt.current;await enviarComando(a.path,a.body,{headers:a.headers});attempt.current=null;setUncertain(false);if(a.action==='message')setText('');await load();}
  catch(e){setUncertain(Boolean(e.incierto));setError(describeError(e));if(!e.incierto)attempt.current=null;}
  finally{sending.current=false;setBusy(false);}
 };
 const enviar=e=>{e.preventDefault();const invalid=errorTextoChatCaptura(text);if(invalid){setError(invalid);return;}attempt.current={action:'message',path,body:{context_id:contextId,text:text.trim()},headers};send();};
 const canWrite=allowed&&thread?.can_write&&!closed&&!privateDraft;
 if(!orderId)return <section data-capture-id="captura.captura-chat-panel.pantalla-01" data-help-id="captura.chat" aria-label="Chat de la orden"><h2>Chat de la orden</h2><p>Guarda la orden para consultar su hilo.</p></section>;
 if(privateDraft)return <section data-capture-id="captura.captura-chat-panel.pantalla-02" data-help-id="captura.chat" aria-label="Chat de la orden"><h2>Chat de la orden</h2><p>El borrador privado todavía no admite mensajes.</p></section>;
 if(!allowed)return null;
 if(pending&&!pending.available)return <section data-capture-id="captura.captura-chat-panel.pantalla-04" data-help-id="captura.chat" aria-label="Chat de la orden"><h2>Chat de la orden</h2><p data-capture-id="captura.captura-chat-panel.mensaje-08" data-capture-kind="mensaje">Esta orden no tiene chat: se registró antes de la Captura de orden o ya no está disponible.</p></section>;
 const unread=thread?Number(thread.unread_count):pending?.count??0;
 return <section data-capture-id="captura.captura-chat-panel.pantalla-03" data-help-id="captura.chat" aria-label="Chat de la orden" className="captura-chat">{unread>0&&<p data-capture-id="captura.captura-chat-panel.mensaje-09" data-capture-kind="mensaje" style={{display:'inline-block',margin:'0 0 .5rem',padding:'.2rem .6rem',borderRadius:'999px',background:'#0f766e',color:'#fff',fontWeight:600,fontSize:'.8rem'}}>{unread===1?'Tienes 1 mensaje sin leer.':`Tienes ${unread} mensajes sin leer.`}</p>}<details ref={detailsRef} onToggle={event=>{if(event.currentTarget.open)load(0,true);}}><summary>Abrir chat de la orden</summary><h2>Chat de la orden</h2><p>Mensajes entre la clínica o el dentista y el laboratorio. No se editan ni se borran.</p>
  {loading&&<p data-capture-id="captura.captura-chat-panel.estado-01" role="status">Cargando mensajes…</p>}{error&&<p data-capture-id="captura.captura-chat-panel.error-01" role="alert">{error}</p>}
  {uncertain&&<div data-capture-id="captura.captura-chat-panel.estado-02" role="status"><p data-capture-id="captura.captura-chat-panel.mensaje-01" data-capture-kind="mensaje">Conserva este mensaje y reintenta la misma acción; pudo quedar registrada.</p><button type="button" disabled={busy} onClick={send}>Comprobar la misma acción</button></div>}
  {thread&&<><p data-capture-id="captura.captura-chat-panel.mensaje-02" data-capture-kind="mensaje">{thread.unread_count} mensaje(s) sin leer por esta persona.</p><ol>{thread.items.map(m=><li data-capture-instance={m.id} key={m.id}><p data-capture-id="captura.captura-chat-panel.mensaje-03" data-capture-kind="mensaje"><strong>{m.author_name}</strong> · {m.author_role} · {m.side==='clinica'?'Clínica':'Laboratorio'} · <time dateTime={m.at}>{fecha(m.at)}</time></p>{m.work_id&&<small data-capture-id="captura.captura-chat-panel.mensaje-04" data-capture-kind="mensaje">Mensaje asociado a un trabajo de esta orden.</small>}<p data-capture-id="captura.captura-chat-panel.mensaje-05" data-capture-kind="mensaje" style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{m.body}</p></li>)}</ol>
   {thread.next_seq!==null&&thread.next_seq!==undefined&&<button type="button" disabled={loading||busy||uncertain} onClick={()=>load(thread.next_seq)}>Cargar más mensajes</button>}
   </>}
  <button type="button" disabled={loading||busy||uncertain} onClick={()=>load()}>Actualizar mensajes</button>
  {closed&&<p data-capture-id="captura.captura-chat-panel.mensaje-06" data-capture-kind="mensaje">La orden está cerrada. El chat se conserva en solo lectura.</p>}
  {canWrite&&<form onSubmit={enviar} noValidate><label>Mensaje<textarea data-capture-id="captura.captura-chat-panel.campo-01" value={text} onChange={e=>{setText(e.target.value);setError('');}} rows={4} disabled={busy||uncertain} aria-invalid={longitudTexto(text)>2000}/><small data-capture-id="captura.captura-chat-panel.mensaje-07" data-capture-kind="mensaje">{longitudTexto(text).toLocaleString('es-MX')} / 2,000 caracteres</small></label>{longitudTexto(text)>2000&&<p data-capture-id="captura.captura-chat-panel.error-02" role="alert">{errorTextoChatCaptura(text)}</p>}<button type="submit" disabled={busy||uncertain||Boolean(errorTextoChatCaptura(text))}>Enviar mensaje</button></form>}
 </details></section>;
}
