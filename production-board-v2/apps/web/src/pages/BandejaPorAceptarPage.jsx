import {useCallback,useEffect,useState} from 'react';
import {Link} from 'react-router-dom';
import {api,describeError} from '@/lib/api';

const etiquetaCanal=c=>c||'Sin canal';
const fecha=v=>v?new Date(v).toLocaleString('es-MX'):'';

export function EstadoFaltantes({fila}){
 return fila.has_missing
  ?<span data-estado="pendiente">{fila.missing_count} pendiente{fila.missing_count===1?'':'s'}</span>
  :<span data-estado="lista">Lista para aceptar</span>;
}

export default function BandejaPorAceptarPage(){
 const[contextId,setContextId]=useState(''),[items,setItems]=useState([]),[next,setNext]=useState(null),[loading,setLoading]=useState(true),[error,setError]=useState('');
 const cargar=useCallback(async(ctx,cursor=null)=>{
  setLoading(true);setError('');
  try{
   const q=cursor?`?cursor=${encodeURIComponent(cursor)}`:'';
   const r=await api(`/captura/bandeja/por-aceptar${q}`,{headers:{'X-Order-Context':ctx}});
   setItems(old=>cursor?[...old,...r.items]:r.items);setNext(r.next_cursor);
  }catch(e){setError(describeError(e));}finally{setLoading(false);}
 },[]);
 useEffect(()=>{let activo=true;
  api('/captura/contextos').then(c=>{
   const labs=c.items.filter(x=>x.kind==='lab_staff'&&x.permissions?.includes('orders.read')),ctx=labs.find(x=>!x.customer)??labs[0];
   if(!activo)return;
   if(!ctx){setLoading(false);setError('Esta bandeja es solo para el personal del laboratorio con permiso de revisión.');return;}
   setContextId(ctx.context_id);return cargar(ctx.context_id);
  }).catch(e=>{if(activo){setLoading(false);setError(describeError(e));}});
  return()=>{activo=false;};
 },[cargar]);
 return<main aria-label="Pedidos por aceptar">
  <nav aria-label="Navegación de Captura"><Link to="/captura/ordenes">Captura de orden</Link></nav>
  <h1>Pedidos por aceptar</h1>
  {error&&<p role="alert">{error}</p>}
  {loading&&<p role="status">Consultando los pedidos por aceptar…</p>}
  {!loading&&!error&&items.length===0&&<p role="status">No hay pedidos por aceptar.</p>}
  {items.length>0&&<table><thead><tr><th>Folio</th><th>Enviado</th><th>Canal</th><th>Enviado por</th><th>Cliente</th><th>Dentista</th><th>Estado</th></tr></thead>
   <tbody>{items.map(f=><tr key={f.order_id}>
    <td><Link to={`/captura/ordenes/${f.order_id}`}>{f.folio??'Abrir'}</Link></td>
    <td>{fecha(f.sent_at)}</td><td>{etiquetaCanal(f.origin_channel)}</td><td>{f.submitted_by_name??''}</td>
    <td>{f.customer_name}</td><td>{f.dentist_name??''}</td><td><EstadoFaltantes fila={f}/></td></tr>)}</tbody></table>}
  {next&&<button type="button" disabled={loading} onClick={()=>cargar(contextId,next)}>Ver más</button>}
 </main>;
}
