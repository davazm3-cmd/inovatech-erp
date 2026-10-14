import {useEffect,useState} from 'react';
import {api} from '@/lib/api';
const roles=new Set(['clinic_admin','clinic_staff','clinic_dentist']);
export function HistoriaAprobacionClinicaLista({requests=[]}){return <details data-help-id="captura.aprobacion-clinica"><summary>Historia de aprobación de la clínica</summary>{requests.length?<ol>{requests.map(r=><li key={r.request_id}><p>Pedido por aprobar · <time>{r.requested_at}</time> · {r.requested_by_name??r.requested_by}</p>{r.decision?<><p>{r.decision.result==='aprobada'?'Pedido aprobado por la clínica':'Pedido rechazado por la clínica'} · <time>{r.decision.decided_at}</time> · {r.decision.decided_by_name??r.decision.decided_by}</p>{r.decision.reason&&<p style={{whiteSpace:'pre-wrap'}}>Motivo: {r.decision.reason}</p>}</>:<p>Esta solicitud no tiene una decisión registrada.</p>}</li>)}</ol>:<p>No hay solicitudes registradas.</p>}</details>;}
export default function HistoriaAprobacionClinica({orderId,context,refreshToken=null}){
 const contextId=context?.context_id??context?.id,key=`${contextId}/${orderId}`,[result,setResult]=useState(null),[retry,setRetry]=useState(0);
 const eligible=Boolean(orderId&&contextId&&roles.has(context?.kind)&&context?.permissions?.includes('orders.read'));
 useEffect(()=>{if(!eligible)return;let active=true;api(`/captura/ordenes/${orderId}/aprobacion-clinica/historia?${new URLSearchParams({context_id:contextId})}`,{headers:{'X-Order-Context':contextId}}).then(data=>{if(active)setResult({key,data});}).catch(()=>{if(active)setResult({key,error:true});});return()=>{active=false;};},[eligible,orderId,contextId,key,retry,refreshToken]);
 if(!eligible)return null;const current=result?.key===key?result:null;
 return <section aria-label="Historia de aprobación clínica">{current?.data?<HistoriaAprobacionClinicaLista requests={current.data.requests}/>:<p role="status">{current?.error?'El historial no está disponible en este contexto.':'Consultando historial autorizado…'}</p>}<button type="button"onClick={()=>{setResult(null);setRetry(x=>x+1);}}>Actualizar historial</button></section>;
}
