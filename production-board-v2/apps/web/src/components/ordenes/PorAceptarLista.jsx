import {useCallback,useEffect,useState} from 'react';
import {Link} from 'react-router-dom';
import {Inbox,RotateCcw} from 'lucide-react';
import {Button} from '@/components/ui/button';
import {api,describeError} from '@/lib/api';
import {fechaHora} from '@/lib/fechas';
import {fechaLargaCaptura} from '../../../../../shared/captura-formato.mjs';
import {CANALES_ORIGEN,EstadoFaltantes,textoTrabajos} from '@/pages/BandejaPorAceptarPage';

// Pestaña «Por aceptar» de Órdenes de trabajo (David, 2026-12-08: «Órdenes por aceptar debe ir después de Todas y antes de Borradores»).
// No duplica el filtro: consume la misma bandeja de Captura (GET /captura/bandeja/por-aceptar, R-164), con el contexto de laboratorio.
export function usePorAceptar(activo){
 const[estado,setEstado]=useState({contextId:'',items:[],next:null,total:0,loading:false,error:''});
 const cargar=useCallback(async(ctx,cursor=null)=>{
  setEstado(s=>({...s,loading:true,error:''}));
  try{
   const q=cursor?`?cursor=${encodeURIComponent(cursor)}`:'';
   const r=await api(`/captura/bandeja/por-aceptar${q}`,{headers:{'X-Order-Context':ctx}});
   setEstado(s=>({...s,contextId:ctx,items:cursor?[...s.items,...r.items]:r.items,next:r.next_cursor,total:cursor?s.total:r.total??r.items.length,loading:false}));
  }catch(e){setEstado(s=>({...s,loading:false,error:describeError(e)}));}
 },[]);
 const recargar=useCallback(async()=>{
  setEstado(s=>({...s,loading:true,error:''}));
  try{
   const c=await api('/captura/contextos');
   const labs=c.items.filter(x=>x.kind==='lab_staff'&&x.permissions?.includes('orders.read')),ctx=labs.find(x=>!x.customer)??labs[0];
   if(!ctx){setEstado(s=>({...s,items:[],next:null,loading:false,error:'Esta lista es solo para el personal del laboratorio con permiso de revisión.'}));return;}
   await cargar(ctx.context_id);
  }catch(e){setEstado(s=>({...s,loading:false,error:describeError(e)}));}
 },[cargar]);
 useEffect(()=>{if(activo)recargar();},[activo,recargar]);
 return{...estado,recargar,verMas:()=>cargar(estado.contextId,estado.next),hayMas:Boolean(estado.next)};
}

export default function PorAceptarLista({consulta}){
 const{items,loading,error,contextId,hayMas}=consulta;
 if(error)return<div className="flex min-h-[260px] flex-col items-center justify-center px-6 py-10 text-center" data-testid="por-aceptar-error">
  <p className="text-sm font-semibold">No se pudieron cargar las órdenes por aceptar</p><p className="mt-1 text-xs text-muted-foreground">{error}</p>
  <Button variant="outline" size="sm" className="mt-4 gap-1.5" onClick={consulta.recargar}><RotateCcw className="h-3.5 w-3.5"/> Reintentar</Button></div>;
 if(loading&&!items.length)return<p className="px-4 py-10 text-center text-xs text-muted-foreground" role="status">Consultando las órdenes por aceptar…</p>;
 if(!items.length)return<div className="flex min-h-[260px] flex-col items-center justify-center px-6 py-10 text-center" data-testid="por-aceptar-vacio">
  <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border bg-background text-muted-foreground"><Inbox className="h-5 w-5"/></div>
  <p className="mt-4 text-sm font-semibold">No hay órdenes por aceptar</p><p className="mt-1 text-xs text-muted-foreground">Los pedidos enviados que esperan la revisión del laboratorio aparecen aquí.</p></div>;
 return<div data-testid="por-aceptar-lista">
  <p className="border-b px-4 py-2 text-xs text-muted-foreground">Pedidos enviados que esperan aceptación. Abre el folio para revisarlos.</p>
  <div className="overflow-x-auto"><table className="w-full text-xs"><thead><tr className="border-b text-left text-muted-foreground">{['Folio','Enviado','Canal','Cliente','Dentista','Paciente','Trabajos','Fecha deseada','Estado'].map(h=><th key={h} className="px-3 py-2 font-semibold">{h}</th>)}</tr></thead>
   <tbody className="divide-y">{items.map(f=><tr key={f.order_id} data-testid="por-aceptar-fila">
    <td className="px-3 py-2"><Link className="font-mono font-semibold text-primary underline" to={`/ordenes/${f.order_id}?context=${encodeURIComponent(contextId)}`}>{f.folio??'Abrir'}</Link></td>
    <td className="px-3 py-2">{f.sent_at?fechaHora(f.sent_at):''}</td><td className="px-3 py-2">{f.origin_channel?CANALES_ORIGEN[f.origin_channel]??f.origin_channel:'Sin canal'}</td>
    <td className="px-3 py-2">{f.customer_name}</td><td className="px-3 py-2">{f.dentist_name??''}</td><td className="px-3 py-2">{f.patient_name??''}</td>
    <td className="px-3 py-2">{textoTrabajos(f.work_types)}</td><td className="px-3 py-2">{f.desired_date?fechaLargaCaptura(f.desired_date):''}</td><td className="px-3 py-2"><EstadoFaltantes fila={f}/></td></tr>)}</tbody></table></div>
  {hayMas&&<div className="border-t px-4 py-2"><Button size="sm" variant="outline" disabled={loading} onClick={consulta.verMas}>Ver más</Button></div>}
 </div>;
}
