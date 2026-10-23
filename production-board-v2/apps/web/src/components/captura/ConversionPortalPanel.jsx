import {useCallback,useEffect,useRef,useState}from 'react';
import {api,describeError}from '@/lib/api';
import VistaCostoPortal from './VistaCostoPortal';
import useCotizacionPortal from './useCotizacionPortal';
import {solicitudVistaPortal,cuerpoConversionVista,contextoMonetarioPortal}from './portal-cotizacion-ui.mjs';
export default function ConversionPortalPanel({order,capabilities,context,editBody,editing=false,onEditingChange,enviarComando,onReceipt,onCompleted,onPendingChange,disabled=false,validate=()=>[]}){
 const [phase,setPhase]=useState('lista'),[error,setError]=useState(''),[receipt,setReceipt]=useState(null),[confirmUnchanged,setConfirmUnchanged]=useState(false);
 const intent=useRef(null),running=useRef(false),alive=useRef(true),id=order?.order_id,contextId=context?.context_id??context?.id,money=contextoMonetarioPortal(context);
 const request=solicitudVistaPortal({mode:'conversion',order,contextId,body:editBody});
 const preview=useCotizacionPortal({request,enviarComando,money,enabled:editing&&!disabled&&phase==='lista',validate});
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
 useEffect(()=>{onPendingChange?.({busy:preview.busy||phase==='comprobando'||phase==='convirtiendo',uncertain:preview.uncertain||phase==='incierto',recovery:phase==='recuperar'});},[preview.busy,preview.uncertain,phase,onPendingChange]);
 const recover=useCallback(async()=>{if(!id||running.current)return;running.current=true;setError('');
  try{const fresh=await api(`/captura/ordenes/${id}`,{headers:{'X-Order-Context':contextId}});await onCompleted?.(receipt,fresh);if(alive.current){setPhase('lista');setReceipt(null);setConfirmUnchanged(false);onEditingChange(false,{discard:false});preview.clear();}}
  catch(e){if(alive.current){setPhase('recuperar');setError(describeError(e));}}finally{running.current=false;}
 },[id,contextId,receipt,onCompleted,onEditingChange,preview]);
 const perform=async()=>{if(running.current||!intent.current)return;running.current=true;setError('');setPhase('convirtiendo');let confirmed=false;
  try{const a=intent.current,result=await enviarComando(a.path,a.body,{headers:a.headers});confirmed=true;intent.current=null;setReceipt(result);setPhase('recuperar');onReceipt?.(result);
   const fresh=await api(`/captura/ordenes/${id}`,{headers:a.headers});await onCompleted?.(result,fresh);if(alive.current){setPhase('lista');setReceipt(null);setConfirmUnchanged(false);onEditingChange(false,{discard:false});preview.clear();}
  }catch(e){if(alive.current){if(confirmed){setPhase('recuperar');setError('La conversión quedó registrada. Recupere la orden; no vuelva a convertir.');}else{setPhase(e.incierto?'incierto':'lista');setError(describeError(e));if(!e.incierto){intent.current=null;preview.clear();}}}}
  finally{running.current=false;}
 };
 const submit=async body=>{if(typeof onCompleted!=='function'||typeof onReceipt!=='function'||disabled||phase!=='lista'||running.current)return;
  running.current=true;setPhase('comprobando');setError('');const headers={'X-Order-Context':contextId};
  try{const [files,links]=await Promise.all([api(`/archivos?entidad=orden&id=${encodeURIComponent(id)}&incluir_retirados=1`,{headers}),api(`/captura/ordenes/${encodeURIComponent(id)}/escaneos`,{headers})]);
   body.attachment_ids=(files.items??[]).filter(file=>!file.withdrawn).map(file=>file.id);body.scan_link_ids=(links.items??[]).filter(link=>link.current).map(link=>link.id);
   intent.current={path:`/captura/ordenes/${id}/presupuesto/convertir`,body:structuredClone(body),headers};
  }catch(e){setError(`No se pudo comprobar la lista de archivos y enlaces: ${describeError(e)}`);setPhase('lista');running.current=false;return;}
  running.current=false;perform();
 };
 const convert=()=>{if(!preview.valid||preview.busy||preview.uncertain)return;submit(cuerpoConversionVista({order,contextId,view:preview.view,request,money}));};
 const convertUnchanged=()=>submit({context_id:contextId,expected_revision:String(order.revision),quote_revision:order.quote_revision,confirmed:true,confirmation_channel:null,confirmed_by:null,edit:null,quote_reference:null});
 if(!order||!capabilities?.canConvert||capabilities.expired||!['clinic_admin','clinic_staff','clinic_dentist','independent_dentist'].includes(context?.kind))return null;
 const configured=typeof enviarComando==='function'&&typeof onCompleted==='function'&&typeof onReceipt==='function'&&typeof onEditingChange==='function';
 const blocked=!configured||disabled||phase!=='lista'||preview.busy||preview.uncertain;
 return <section data-capture-id="captura.conversion-portal-panel.pantalla-01" data-help-id="captura.presupuesto" aria-label="Propuesta clínica para convertir presupuesto">
  {error&&<p data-capture-id="captura.conversion-portal-panel.error-01" data-help-id="captura.presupuesto" role="alert">{error}</p>}
  {phase==='incierto'&&<><p data-capture-id="captura.conversion-portal-panel.mensaje-01" data-capture-kind="mensaje">Compruebe la misma conversión antes de iniciar otra acción.</p><button type="button" onClick={perform}>Comprobar la misma conversión</button></>}
  {phase==='recuperar'&&<><p data-capture-id="captura.conversion-portal-panel.estado-01" data-help-id="captura.presupuesto" role="status">Conversión registrada. Falta recuperar la orden.</p><button type="button" onClick={recover}>Recuperar únicamente la orden convertida</button></>}
  {!editing?<>
   <button type="button" disabled={blocked||!order.quote_revision} onClick={()=>setConfirmUnchanged(true)}>Convertir presupuesto sin cambios</button>
   {confirmUnchanged&&<div role="group" aria-label="Confirmar conversión sin cambios"><p data-capture-id="captura.conversion-portal-panel.mensaje-02" data-capture-kind="mensaje">Se conservará la cotización guardada del presupuesto. El laboratorio revisará el pedido.</p><button type="button" disabled={blocked} onClick={convertUnchanged}>Confirmar pedido sin cambios</button><button type="button" disabled={blocked} onClick={()=>setConfirmUnchanged(false)}>Volver</button></div>}
   <button type="button" disabled={blocked} onClick={()=>{setConfirmUnchanged(false);onEditingChange(true);}}>Editar propuesta y convertir presupuesto</button>
  </>:<>
   <p data-capture-id="captura.conversion-portal-panel.mensaje-03" data-capture-kind="mensaje">Edite los datos clínicos en el formulario de captura y explique el cambio. La propuesta no modifica el presupuesto hasta confirmar la conversión.</p>
   <VistaCostoPortal view={preview.view} money={money} disabled={disabled||phase!=='lista'} busy={preview.busy} uncertain={preview.uncertain} error={preview.error} vigencia={order.quote_valid_until} onConsult={preview.consult} onConfirm={preview.confirm} onRetry={preview.retry}/>
   <button type="button" disabled={blocked||!preview.valid} onClick={convert}>{money?'Convertir aceptando el costo visto':'Confirmar propuesta clínica y convertir'}</button>
   <button type="button" disabled={blocked} onClick={()=>{preview.clear();onEditingChange(false);}}>Descartar la propuesta local</button>
  </>}
 </section>;
}
