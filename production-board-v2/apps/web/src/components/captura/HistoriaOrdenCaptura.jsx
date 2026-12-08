import {useCallback,useEffect,useRef,useState} from 'react';
import {api,describeError} from '@/lib/api';
import { fecha as fechaDia, fechaHora, conFechas } from '@/lib/fechas';

// B1: una fecha AAAA-MM-DD sale «12 nov 2026»; un instante ISO con hora, «12 nov 2026, 18:33»; el texto libre pasa por conFechas.
const SOLO_DIA=/^\d{4}-\d{2}-\d{2}$/;
const INSTANTE=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;
const valor=value=>{
  if(value==null)return '—';
  if(typeof value==='object')return conFechas(JSON.stringify(value));
  const t=String(value);
  if(SOLO_DIA.test(t))return fechaDia(t);
  if(INSTANTE.test(t)&&fechaHora(t)!=='—')return fechaHora(t);
  return conFechas(t);
};
const fecha=(at)=>fechaHora(at);
const importe=value=>value==null?'Sin precio':new Intl.NumberFormat('es-MX',{style:'currency',currency:'MXN'}).format(Number(value));

export default function HistoriaOrdenCaptura({orderId,contextId,refreshToken=null}){
 const [open,setOpen]=useState(false),[state,setState]=useState({items:[],outputs:[],cancelledQuotes:[],cursor:null,outputCursor:null,zone:null,loading:false,error:''});
 const request=useRef(0);
 const load=useCallback(async(cursor=null,outputsOnly=false)=>{
  if(!orderId||!contextId)return;
  const current=++request.current;
  setState(s=>({...s,loading:true,error:''}));
  try{
   const params=new URLSearchParams({limit:'50'});
   if(outputsOnly)params.set('only_outputs','1');
   if(cursor){params.set(outputsOnly?'output_before_at':'before_at',cursor.at);params.set(outputsOnly?'output_before_id':'before_id',cursor.id);}
   const data=await api(`/captura/ordenes/${encodeURIComponent(orderId)}/historia?${params}`,{headers:{'X-Order-Context':contextId}});
   if(current===request.current)setState(s=>({
    items:outputsOnly?s.items:cursor?[...s.items,...data.items]:data.items,
    outputs:outputsOnly?[...s.outputs,...(data.outputs??[])]:cursor?s.outputs:data.outputs??[],
    cancelledQuotes:outputsOnly||cursor?s.cancelledQuotes:data.cancelled_quotes??[],
    cursor:outputsOnly?s.cursor:data.next_cursor,outputCursor:outputsOnly?data.outputs_next_cursor:cursor?s.outputCursor:data.outputs_next_cursor??null,
    zone:data.time_zone,loading:false,error:''}));
  }catch(error){if(current===request.current)setState(s=>({...s,loading:false,error:describeError(error)}));}
 },[orderId,contextId]);
 useEffect(()=>{
  request.current+=1;
  setState({items:[],outputs:[],cancelledQuotes:[],cursor:null,outputCursor:null,zone:null,loading:false,error:''});
  if(open)load();
  return()=>{request.current+=1;};
 },[orderId,contextId,refreshToken,open,load]);
 return <section data-capture-id="captura.historia-orden-captura.pantalla-01" data-help-id="captura.historia" aria-label="Historia de la orden"><details open={open} onToggle={event=>setOpen(event.currentTarget.open)}><summary>Historia</summary>
  <p>Versiones y eventos de esta orden.</p>{state.loading&&<p data-capture-id="captura.historia-orden-captura.estado-01" role="status">Consultando historia…</p>}{state.error&&<p data-capture-id="captura.historia-orden-captura.error-01" role="alert">{state.error}</p>}
  <button type="button" disabled={state.loading} onClick={()=>load()}>Actualizar historia</button>
  {!state.loading&&!state.items.length&&!state.outputs.length&&!state.cancelledQuotes.length&&!state.error&&<p data-capture-id="captura.historia-orden-captura.mensaje-01" data-capture-kind="mensaje">Sin eventos visibles en este contexto.</p>}
  <ol>{state.items.map(event=><li data-capture-instance={event.id} key={event.id}><h3>{conFechas(event.title)}</h3><p>{event.actor} · <time dateTime={event.at}>{fecha(event.at,state.zone)}</time></p>
   {event.detail&&<p data-capture-id="captura.historia-orden-captura.mensaje-02" data-capture-kind="mensaje" style={{whiteSpace:'pre-wrap'}}>{conFechas(event.detail)}</p>}
   {event.changes?.length>0&&<details><summary>Diferencias ({event.changes.length})</summary><ul>{event.changes.map((change,i)=><li data-capture-instance={`${event.id}-${i}`} key={`${event.id}-${i}`}><strong>{change.scope} · {change.field}</strong><p data-capture-id="captura.historia-orden-captura.mensaje-03" data-capture-kind="mensaje">Antes: {valor(change.before)}</p><p data-capture-id="captura.historia-orden-captura.mensaje-04" data-capture-kind="mensaje">Después: {valor(change.after)}</p></li>)}</ul></details>}
   {event.commitments?.length>0&&<ul>{event.commitments.map(work=><li key={`${event.id}-${work.position}`}>Trabajo {work.position}: fecha compromiso {work.committed_due_date?conFechas(work.committed_due_date):'Sin fecha'}</li>)}</ul>}
  </li>)}</ol>
  {state.cursor&&<button type="button" disabled={state.loading} onClick={()=>load(state.cursor)}>Ver eventos anteriores</button>}
  {state.cancelledQuotes.length>0&&<section data-capture-id="captura.historia-orden-captura.pantalla-02" aria-label="Cotizaciones históricas de la orden cancelada">
   <h3>Cotizaciones históricas · orden cancelada</h3><p data-capture-id="captura.historia-orden-captura.mensaje-05" data-capture-kind="mensaje">Estos importes son históricos; la orden cancelada no tiene importe ni saldo vigente.</p>
   <ol>{state.cancelledQuotes.map(quote=><li data-capture-instance={quote.revision} key={quote.revision}>
    <h4>Cotización {quote.revision} · {importe(quote.total)}</h4>
    <p data-capture-id="captura.historia-orden-captura.mensaje-06" data-capture-kind="mensaje">{quote.actor}{quote.at&&<> · <time dateTime={quote.at}>{fecha(quote.at,state.zone)}</time></>}</p>
    {quote.reason&&<p data-capture-id="captura.historia-orden-captura.mensaje-07" data-capture-kind="mensaje">Motivo: {quote.reason}</p>}
    <ul>{quote.lines.map(line=><li key={`${quote.revision}-${line.line_no}`}>
     {line.display_name??'Concepto'} · {line.quantity} × {importe(line.unit_price)} · {line.price_status==='sin_precio'?'Sin precio':importe(line.line_amount)}
     {Number(line.line_discount_amount)>0&&<> · descuento {importe(line.line_discount_amount)}</>}
     {Number(line.adjustment_amount)!==0&&<> · ajuste {importe(line.adjustment_amount)}</>}
    </li>)}</ul>
    <ul>{quote.works.map(work=><li key={`${quote.revision}-${work.work_id}`}>
     Trabajo {work.position}: subtotal {importe(work.subtotal)}, total {importe(work.total)}
    </li>)}</ul>
    {Number(quote.manual_charges_total)>0&&<p>Cargos manuales de la orden: {importe(quote.manual_charges_total)}</p>}
   </li>)}</ol>
  </section>}
  {state.outputs.length>0&&<section data-capture-id="captura.historia-orden-captura.pantalla-03" aria-label="Impresiones y descargas"><h3>Impresiones y descargas</h3><ol>{state.outputs.map(output=><li key={output.id}>{output.kind==='impresion'?'Impresión':'Descarga'} de {output.subject==='archivo'?`archivo ${output.file_name??output.attachment_id}`:output.subject==='hoja_produccion'?'hoja de producción':'detalle clínico'}{output.byte_size!=null&&` · ${output.byte_size} bytes`} · número de revisión {output.order_revision} · {output.actor} · <time dateTime={output.at}>{fecha(output.at,state.zone)}</time></li>)}</ol></section>}
  {state.outputCursor&&<button type="button" disabled={state.loading} onClick={()=>load(state.outputCursor,true)}>Ver salidas anteriores</button>}
 </details></section>;
}
