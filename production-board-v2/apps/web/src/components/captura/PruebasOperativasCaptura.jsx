import {longitudTexto} from '../../../../../shared/captura-textos.mjs';
import {useRef,useState,useEffect} from 'react';
import {ESTADOS_PRUEBA_OPERATIVA,ACCIONES_PRUEBA,accionesPruebaCaptura,cuerpoEventoPrueba,mensajeErrorEventoPrueba} from './captura-pruebas-operativas.mjs';
export default function PruebasOperativasCaptura({orderId,contextId=null,items=[],workNames={},actor,accepted=false,closed=false,channels=[],onCommand,onReload,onPendingChange=null,disabled=false}){
 const [selected,setSelected]=useState(null),[note,setNote]=useState(''),[channel,setChannel]=useState(''),[error,setError]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false),[uncertain,setUncertain]=useState(false),[needsReload,setNeedsReload]=useState(false);
 const intent=useRef(null),inFlight=useRef(false),locked=disabled||busy||uncertain||needsReload;
 useEffect(()=>{onPendingChange?.(busy||uncertain);return()=>onPendingChange?.(false);},[busy,uncertain,onPendingChange]);
 useEffect(()=>{if(!busy&&!uncertain)return;const stop=e=>{e.preventDefault();e.returnValue='';};window.addEventListener('beforeunload',stop);return()=>window.removeEventListener('beforeunload',stop);},[busy,uncertain]);
 const perform=async()=>{
  if(inFlight.current||!intent.current)return;inFlight.current=true;setBusy(true);setError('');let confirmed=false;
  try{const a=intent.current;await onCommand(a.path,a.body,{headers:a.headers});confirmed=true;intent.current=null;setUncertain(false);setSelected(null);setNotice('Acción registrada.');await onReload();setNeedsReload(false);}
  catch(e){if(confirmed){setNotice('Acción confirmada. Vuelva a cargar las pruebas para ver el estado actual.');setNeedsReload(true);}else{setError(mensajeErrorEventoPrueba(e));setUncertain(e.incierto===true);if(!e.incierto)intent.current=null;if(e.code==='REVISION_CAMBIO'||e.body?.code==='REVISION_CAMBIO')setNeedsReload(true);}}
  finally{inFlight.current=false;setBusy(false);}
 };
 const submit=async()=>{if(locked||!selected)return;const proof=items.find(p=>p.id===selected.proofId);if(!proof||!accionesPruebaCaptura(proof,{actor,accepted,closed}).includes(selected.action)){setError('Esta acción ya no está disponible. Vuelva a cargar la prueba.');return;}
  const result=cuerpoEventoPrueba(proof,{action:selected.action,contextId,note,channelCode:channel,actor});if(result.error){setError(result.error);return;}
  intent.current={path:`/captura/ordenes/${encodeURIComponent(orderId)}/pruebas/${encodeURIComponent(proof.id)}/eventos`,body:result.body,headers:contextId?{'X-Order-Context':contextId}:{}};await perform();
 };
 const reload=async()=>{if(busy||uncertain)return;setBusy(true);setError('');try{await onReload();setNeedsReload(false);setSelected(null);}catch(e){setError(mensajeErrorEventoPrueba(e));}finally{setBusy(false);}};
 return <section data-help-id="captura.pruebas-operativas" className="captura-pruebas-operativas"><h2>Pruebas de los trabajos</h2>{closed&&<p>La orden está cerrada. El historial se conserva; no admite acciones.</p>}{!items.length&&<p>No hay pruebas en el plan.</p>}
 {notice&&<p role="status">{notice}</p>}{error&&<p role="alert">{error}</p>}
 {uncertain&&<button type="button" disabled={busy} onClick={perform}>Reintentar la misma acción</button>}{!uncertain&&<button type="button" disabled={busy||disabled} onClick={reload}>Volver a cargar las pruebas</button>}
 {items.map(proof=><article key={proof.id}><h3>{proof.name??'Prueba'} · {workNames[proof.work_id]??'Trabajo'}</h3><p>{ESTADOS_PRUEBA_OPERATIVA[proof.state]??'Creada'} · intento {proof.attempt??1}</p>
 <ol aria-label={`Historia de ${proof.name??'la prueba'}`}><li>Creada{proof.at?` · ${proof.at}`:''}{proof.created_by_name?` · ${proof.created_by_name}`:''}</li>{(proof.events??[]).map(event=><li key={event.id??event.seq}><strong>{ESTADOS_PRUEBA_OPERATIVA[event.kind]??event.kind}</strong> · intento {event.attempt}{event.at?` · ${event.at}`:''}{event.actor_name?` · ${event.actor_name}`:''}{event.channel_kind==='portal'?' · Desde el portal':' · Registrada en el laboratorio'}{event.channel_label?` · ${event.channel_label}`:''}{event.on_behalf_dentist_name?` · En nombre de ${event.on_behalf_dentist_name}`:''}{event.note&&<p>{event.note}</p>}</li>)}</ol>
 <div>{accionesPruebaCaptura(proof,{actor,accepted,closed}).map(action=><button type="button" key={action} disabled={locked} onClick={()=>{setSelected({proofId:proof.id,action});setNote('');setChannel('');setError('');setNotice('');}}>{ACCIONES_PRUEBA[action]}</button>)}</div>
 {selected?.proofId===proof.id&&<fieldset disabled={locked}><legend>{ACCIONES_PRUEBA[selected.action]}</legend>{actor.side==='laboratorio'&&<label>Canal de contacto<select value={channel} onChange={e=>setChannel(e.target.value)}><option value="">Seleccione canal</option>{channels.map(c=><option key={c.code} value={c.code}>{c.label}</option>)}</select></label>}{actor.side==='laboratorio'&&['aprobada','requiere_ajuste'].includes(selected.action)&&<p>Se registra la respuesta del dentista solicitante sin cuenta activa en el portal; el autor es quien la captura.</p>}
 <label>{['requiere_ajuste','cancelada'].includes(selected.action)?'Motivo obligatorio':'Nota opcional'}<textarea value={note} onChange={e=>setNote(e.target.value)} aria-invalid={longitudTexto(note)>500}/><small>{longitudTexto(note)} / 500 caracteres</small></label><button type="button" onClick={submit}>Confirmar acción</button><button type="button" onClick={()=>setSelected(null)}>Volver sin registrar</button></fieldset>}
 </article>)}
 </section>;
}
