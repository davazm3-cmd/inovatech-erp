import {useCallback,useEffect,useRef,useState} from 'react';
import {api} from '@/lib/api';
import {useCommand} from '@/lib/useApi';
import {longitudTexto} from '../../../../../shared/captura-textos.mjs';

// <input type="datetime-local"> trabaja en hora local del navegador: toISOString daría la hora UTC y, al reenviarla, la recepción
// se correría el desfase horario (en México, 6 h: de noche cae en el futuro y el servidor la rechaza).
export const aHoraLocal=iso=>{if(!iso)return'';const d=new Date(iso),p=n=>String(n).padStart(2,'0');
 return`${d.getFullYear()}-${p(d.getMonth()+1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;};
// Sin tocar el campo se reenvía el instante guardado (con sus segundos); si se cambió, la hora local elegida.
export const recepcionAEnviar=(valor,original)=>!valor?null:original&&valor===aHoraLocal(original)?original:new Date(valor).toISOString();

export default function AjustesAdministrativosPanel({order,contextId,permissions=[],onCompleted,disabled=false}){
 const [data,setData]=useState(null),[kind,setKind]=useState(''),[workId,setWorkId]=useState(''),[date,setDate]=useState(''),
  [priority,setPriority]=useState(''),[siteId,setSiteId]=useState(''),[received,setReceived]=useState(''),[requested,setRequested]=useState(''),[requestedTime,setRequestedTime]=useState(''),
  [reasonCode,setReasonCode]=useState(''),[reason,setReason]=useState(''),[busy,setBusy]=useState(false),[uncertain,setUncertain]=useState(false),
  [recovery,setRecovery]=useState(false),[error,setError]=useState('');
 const attempt=useRef(null),sending=useRef(false),{enviarComando}=useCommand();
 const canManage=permissions.includes('ordenes.gestionar')||permissions.includes('ordenes.revisar');
 const load=useCallback(async()=>{
  if(!order?.order_id||!contextId||!canManage)return;
  const next=await api(`/captura/ordenes/${order.order_id}/ajustes-administrativos`,{headers:{'X-Order-Context':contextId}});
  setData(next);setPriority(next.priority??'normal');setSiteId(next.site_id??'');
  setReceived(aHoraLocal(next.header.received_at));
  setRequested(next.header.requested_due_date??'');setRequestedTime(next.header.requested_due_time??'');return next;
 },[order?.order_id,contextId,canManage]);
 useEffect(()=>{if(!attempt.current)load().catch(e=>setError(e.message||e.code));},[load,order?.revision,order?.admin_revision]);
 const send=async()=>{if(sending.current||!attempt.current)return;sending.current=true;setBusy(true);setError('');let confirmed=false;
  try{const a=attempt.current,productive=a.kind==='fechas'&&Boolean(order.cycle?.frozen_at);
   const result=await enviarComando(`/captura/ordenes/${order.order_id}/${productive?'cabecera-productiva':'ajustes-administrativos'}`,
    productive?{context_id:a.context_id,expected_order_revision:a.expected_revision,expected_admin_revision:a.expected_admin_revision,
     received_at:a.received_at,requested_due_date:a.requested_due_date,reason:a.reason}:a,{headers:{'X-Order-Context':contextId}});
   confirmed=true;attempt.current=null;setUncertain(false);await load();await onCompleted?.(result);setKind('');setReason('');setReasonCode('');}
  catch(e){if(confirmed){setRecovery(true);setError('El cambio quedó registrado. Recupere la orden antes de continuar.');}
   else{setUncertain(Boolean(e.incierto));setError(e.message||e.code||'No se pudo registrar el cambio.');if(!e.incierto)attempt.current=null;}}
  finally{sending.current=false;setBusy(false);}};
 const confirm=()=>{if(disabled||busy||uncertain||recovery||!data)return;
  if(longitudTexto(reason)>500||(!reason.trim()&&(kind!=='compromiso'||reasonCode==='otro'))){setError(kind==='compromiso'&&reasonCode!=='otro'?'El texto admite hasta 500 caracteres.':'Explique el motivo en 1 a 500 caracteres.');return;}
  const common={context_id:contextId,expected_revision:data.revision,expected_admin_revision:data.admin_revision,kind,reason:reason.trim()};let extra;
  if(kind==='compromiso'){
   if(!workId||!date||!reasonCode){setError('Seleccione trabajo, fecha y motivo del sistema.');return;}
   extra={work_id:workId,committed_due_date:date,reason_code:reasonCode};
  }else if(kind==='prioridad')extra={priority};
  else if(kind==='sede')extra={site_id:siteId||null};
  else if(kind==='fechas')extra={received_at:recepcionAEnviar(received,data.header.received_at),requested_due_date:requested||null,...(order.cycle.frozen_at?{}:{requested_due_time:requested&&requestedTime||null})};
  else return;
  attempt.current={...common,...extra};send();};
 if(!order?.order_id||!contextId||!canManage||!order.cycle?.approved_at||order.cycle.cancelled_at||order.cycle.delivered_at)return null;
 return <section data-capture-id="captura.ajustes-administrativos-panel.pantalla-01" aria-label="Ajustes administrativos de la orden" data-help-id="captura.ajustes-administrativos">
  <h2>Ajustes administrativos</h2><p>Después de aceptar, Administración, Coordinación y Recepción pueden corregir compromiso, prioridad, sede y fechas con motivo. Cada cambio queda en la historia.</p>
  {error&&<p data-capture-id="captura.ajustes-administrativos-panel.error-01" role="alert">{error}</p>}{uncertain&&<button type="button" disabled={busy} onClick={send}>Comprobar la misma acción</button>}
  {recovery&&<button type="button" disabled={busy} onClick={async()=>{try{await load();await onCompleted?.();setRecovery(false);setError('');}catch(e){setError(e.message||e.code);}}}>Recuperar la orden</button>}
  {data&&!data.can_change&&data.can_change_commitment&&<p data-capture-id="captura.ajustes-administrativos-panel.mensaje-03" data-capture-kind="mensaje">La orden está terminada: solo puede cambiar la fecha compromiso, con motivo.</p>}
  <fieldset disabled={disabled||busy||uncertain||recovery||!(data?.can_change||data?.can_change_commitment)}><legend>Elegir cambio</legend>
   <label>Dato<select data-capture-id="captura.ajustes-administrativos-panel.campo-01" value={kind} onChange={e=>{setKind(e.target.value);setError('');}}><option value="">Seleccione</option><option value="compromiso">Fecha compromiso</option><option value="prioridad" disabled={!data?.can_change}>Prioridad</option><option value="sede" disabled={!data?.can_change}>Sede</option><option value="fechas" disabled={!data?.can_change}>Recepción o fecha deseada</option></select></label>
   {kind==='compromiso'&&<><label>Trabajo<select data-capture-id="captura.ajustes-administrativos-panel.campo-02" value={workId} onChange={e=>{setWorkId(e.target.value);setDate(data.works.find(w=>w.work_id===e.target.value)?.committed_due_date??'');}}><option value="">Seleccione</option>{data.works.map((w,i)=><option key={w.work_id} value={w.work_id}>Trabajo {i+1}</option>)}</select></label><label>Nueva fecha compromiso<input data-capture-id="captura.ajustes-administrativos-panel.campo-03" type="date" min={data.laboratory_today} value={date} onChange={e=>setDate(e.target.value)}/></label><label>Motivo del sistema<select data-capture-id="captura.ajustes-administrativos-panel.campo-04" value={reasonCode} onChange={e=>setReasonCode(e.target.value)}><option value="">Seleccione</option>{data.date_reasons.map(r=><option key={r.code} value={r.code}>{r.label}</option>)}</select></label></>}
   {kind==='prioridad'&&<label>Prioridad<select data-capture-id="captura.ajustes-administrativos-panel.campo-05" value={priority} onChange={e=>setPriority(e.target.value)}><option value="normal">Normal</option><option value="alta">Alta</option><option value="urgente">Urgente</option></select></label>}
   {kind==='sede'&&<label>Sede<select data-capture-id="captura.ajustes-administrativos-panel.campo-06" value={siteId} onChange={e=>setSiteId(e.target.value)}><option value="">Sin sede</option>{data.sites.map(s=><option key={s.id} value={s.id}>{s.display_name}</option>)}</select></label>}
   {kind==='fechas'&&<><label>Fecha de recepción<input data-capture-id="captura.ajustes-administrativos-panel.campo-07" type="datetime-local" value={received} onChange={e=>setReceived(e.target.value)}/></label><label>Fecha deseada<input data-capture-id="captura.ajustes-administrativos-panel.campo-08" type="date" min={data.laboratory_today} value={requested} onChange={e=>{setRequested(e.target.value);if(!e.target.value)setRequestedTime('');}}/></label>{!order.cycle.frozen_at&&<label>Hora deseada (opcional)<input data-capture-id="captura.ajustes-administrativos-panel.campo-hora-deseada" type="time" step="60" disabled={!requested} value={requestedTime} onChange={e=>setRequestedTime(e.target.value)}/></label>}{order.cycle.frozen_at&&<p data-capture-id="captura.ajustes-administrativos-panel.mensaje-01" data-capture-kind="mensaje">El cambio se comunica a las unidades en producción desde su siguiente paso.</p>}</>}
   {kind&&<><label>Explicación<textarea data-capture-id="captura.ajustes-administrativos-panel.campo-09" value={reason} onChange={e=>setReason(e.target.value)}/></label><small data-capture-id="captura.ajustes-administrativos-panel.mensaje-02" data-capture-kind="mensaje">{longitudTexto(reason)}/500 caracteres</small><button type="button" onClick={confirm}>Guardar ajuste administrativo</button></>}
  </fieldset></section>;
}
