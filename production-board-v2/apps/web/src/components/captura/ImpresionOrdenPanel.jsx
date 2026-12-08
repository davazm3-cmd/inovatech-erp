import{descripcionDocumentoCaptura}from'./descripcionDocumento.mjs';
import {useEffect,useRef,useState} from 'react';
import {api} from '@/lib/api';
import {useCommand} from '@/lib/useApi';
import {abrirVentanaImpresion,llenarVentanaImpresion} from './hojaProduccion.mjs';
import { fechaHora } from '@/lib/fechas';
// David, 2026-12-08: un solo botón, «Imprimir orden». Por dentro se consulta el documento, se registra la impresión (rastro, R-190) y se abre
// para imprimir; el registro ya no es un paso aparte. Si la respuesta del registro queda incierta, el mismo botón repite el mismo intento.
export default function ImpresionOrdenPanel({orderId,contextId,onPendingChange,disabled=false}){
 const [error,setError]=useState(''),[busy,setBusy]=useState(false),[uncertain,setUncertain]=useState(false),[subject,setSubject]=useState('hoja');
 const suffix=subject==='caso'?'caso/hojas-produccion':subject==='clinica'?'documento-clinica':'hoja-produccion';
 const attempt=useRef(null),{enviarComando}=useCommand();
 useEffect(()=>{onPendingChange?.({busy,uncertain});},[busy,uncertain,onPendingChange]);
 const imprimir=async()=>{
  if(disabled||busy)return;setError('');
  // La ventana se abre en este mismo clic. Si el navegador la bloquea no se consulta ni se registra nada: así un reintento no duplica registros.
  const ventana=abrirVentanaImpresion();
  if(!ventana){setError('Permite abrir ventanas emergentes para imprimir el documento.');return;}
  setBusy(true);
  try{
   if(!attempt.current){
    const preview=await api(`/captura/ordenes/${orderId}/${suffix}`,{headers:{'X-Order-Context':contextId}});
    attempt.current={suffix,subject,preview,body:subject==='caso'?{context_id:contextId,expected_revisions:preview.orders.map(o=>({order_id:o.order_id,revision:o.revision}))}:{context_id:contextId,expected_revision:preview.revision}};
   }
   const a=attempt.current,r=await enviarComando(`/captura/ordenes/${orderId}/${a.suffix}/impresion`,a.body,{headers:{'X-Order-Context':contextId}});
   attempt.current=null;setUncertain(false);
   llenarVentanaImpresion(ventana,r.document,fechaHora(new Date()));
  }catch(e){ventana.close();setUncertain(Boolean(e.incierto));setError(e.message);if(!e.incierto)attempt.current=null;}
  finally{setBusy(false);}
 };
 return <section data-capture-id="captura.impresion-orden-panel.pantalla-01" data-help-id="captura.impresion" aria-label="Impresión clínica"><h2>Impresión de la orden</h2>
  <label>Documento<select data-capture-id="captura.impresion-orden-panel.campo-01" disabled={disabled||busy||uncertain} value={subject} onChange={e=>{setSubject(e.target.value);attempt.current=null;}}><option value="hoja">Hoja de producción</option><option value="caso">Caso completo</option><option value="clinica">Documento para la clínica</option></select></label>
  <p>{descripcionDocumentoCaptura(subject)}</p>
  {error&&<p data-capture-id="captura.impresion-orden-panel.estado-01" role="status">{error}</p>}
  <button type="button" disabled={disabled||busy} onClick={imprimir}>Imprimir orden</button>
 </section>;
}
