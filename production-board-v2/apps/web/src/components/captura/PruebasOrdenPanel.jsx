import {useCallback,useEffect,useState} from 'react';
import {api,describeError} from '@/lib/api';
import {useCommand} from '@/lib/useApi';
import PruebasOperativasCaptura from './PruebasOperativasCaptura';
export default function PruebasOrdenPanel({order,contextId,onPendingChange,disabled=false}){
 const [data,setData]=useState(null),[error,setError]=useState('');const {enviarComando}=useCommand();
 const orderId=order?.order_id;
 const reload=useCallback(async()=>{if(!orderId)return;const next=await api(`/captura/ordenes/${orderId}/pruebas`,{headers:{'X-Order-Context':contextId}});setData(next);},[orderId,contextId]);
 useEffect(()=>{setData(null);setError('');reload().catch(e=>setError(describeError(e)));},[reload]);
 if(!orderId)return null;
 // Solo cuando la orden tiene pruebas planeadas.
 if(!error&&!data?.items?.length)return null;
 return <section>{error&&<p data-capture-id="captura.pruebas-orden-panel.error-01" data-help-id="captura.pruebas-operativas" role="alert">{error}</p>}{data&&<PruebasOperativasCaptura orderId={orderId} contextId={contextId} items={data.items} actor={data.actor} accepted={data.accepted} closed={data.closed} channels={data.channels??[]} workNames={Object.fromEntries((order.works??[]).map((w,i)=>[w.work_id,w.display_name??`Trabajo ${i+1}`]))} onCommand={enviarComando} onReload={reload} onPendingChange={onPendingChange} disabled={disabled}/>}</section>;
}
