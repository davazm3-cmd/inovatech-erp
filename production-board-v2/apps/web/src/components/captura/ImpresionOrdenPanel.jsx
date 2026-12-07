import{descripcionDocumentoCaptura,AVISO_REGISTRO_DOCUMENTO}from'./descripcionDocumento.mjs';
import {useEffect,useRef,useState} from 'react';
import {api} from '@/lib/api';
import {useCommand} from '@/lib/useApi';
import {abrirHojaProduccion,htmlHojaProduccion} from './hojaProduccion.mjs';
import { fechaHora } from '@/lib/fechas';
function guardarDocumento(dto,subject){
 const html=htmlHojaProduccion(dto,{printedAt:fechaHora(new Date())});
 const url=URL.createObjectURL(new Blob([html],{type:'text/html;charset=utf-8'})),link=document.createElement('a');
 link.href=url;link.download=`${subject==='clinica'?'detalle-clinico':'hoja-produccion'}-${dto.folio??dto.orders?.[0]?.folio??'orden'}.html`;
 document.body.appendChild(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
export default function ImpresionOrdenPanel({orderId,contextId,onPendingChange,disabled=false}){
 const [preview,setPreview]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[uncertain,setUncertain]=useState(false),[receipt,setReceipt]=useState(null),[subject,setSubject]=useState('hoja');
 const suffix=subject==='caso'?'caso/hojas-produccion':subject==='clinica'?'documento-clinica':'hoja-produccion';
 const attempt=useRef(null),{enviarComando}=useCommand();
 useEffect(()=>{onPendingChange?.({busy,uncertain});},[busy,uncertain,onPendingChange]);
 const load=async()=>{setBusy(true);setError('');try{setPreview(await api(`/captura/ordenes/${orderId}/${suffix}`,{headers:{'X-Order-Context':contextId}}));}catch(e){setPreview(null);setError(e.message);}finally{setBusy(false);}};
 const send=async()=>{if(busy||!attempt.current)return;setBusy(true);setError('');try{const a=attempt.current,r=await enviarComando(a.path,a.body,{headers:{'X-Order-Context':contextId}});setReceipt({...r,deliveryKind:a.kind,subject});attempt.current=null;setUncertain(false);setPreview(null);setError('Registro confirmado. Abre el documento con el botón siguiente.');}catch(e){setUncertain(Boolean(e.incierto));setError(e.message);if(!e.incierto)attempt.current=null;}finally{setBusy(false);}};
 const confirm=kind=>{if(disabled||busy||!preview||uncertain)return;attempt.current={kind,path:`/captura/ordenes/${orderId}/${suffix}/${kind}`,body:subject==='caso'?{context_id:contextId,expected_revisions:preview.orders.map(o=>({order_id:o.order_id,revision:o.revision}))}:{context_id:contextId,expected_revision:preview.revision}};send();};
 return <section data-capture-id="captura.impresion-orden-panel.pantalla-01" data-help-id="captura.impresion" aria-label="Impresión clínica"><h2>Impresión de la orden</h2><label>Documento<select data-capture-id="captura.impresion-orden-panel.campo-01" disabled={disabled||busy||uncertain}value={subject}onChange={e=>{setSubject(e.target.value);setPreview(null);setReceipt(null);}}><option value="hoja">Hoja de producción</option><option value="caso">Caso completo</option><option value="clinica">Documento para la clínica</option></select></label><p>{descripcionDocumentoCaptura(subject)}</p><p>{AVISO_REGISTRO_DOCUMENTO}</p>{error&&<p data-capture-id="captura.impresion-orden-panel.estado-01" role="status">{error}</p>}{!uncertain&&<button type="button"disabled={disabled||busy}onClick={load}>Consultar hoja</button>}{preview&&<><button type="button"disabled={disabled||busy||uncertain}onClick={()=>confirm('impresion')}>Registrar impresión</button><button type="button"disabled={disabled||busy||uncertain}onClick={()=>confirm('descarga')}>Registrar descarga</button></>}{uncertain&&<button type="button"disabled={busy}onClick={send}>Comprobar la misma entrega</button>}{receipt&&<button type="button"disabled={disabled||busy||uncertain}onClick={()=>{if(receipt.deliveryKind==='descarga')guardarDocumento(receipt.document,receipt.subject);else if(!abrirHojaProduccion(receipt.document,fechaHora(new Date())))setError('Permita abrir esta ventana para imprimir el documento ya registrado.');}}>{receipt.deliveryKind==='descarga'?'Descargar documento registrado':'Abrir documento registrado e imprimir'}</button>}</section>;
}
