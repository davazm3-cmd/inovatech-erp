import {longitudTexto} from '../../../../../shared/captura-textos.mjs';
import {useState} from 'react';
import {textoFechaCaptura} from '../../../../../shared/captura-fechas.mjs';
// Capabilities and quote metadata come from the server's scoped order DTO.
// This component calculates neither money nor access from roles.
export default function PresupuestoAcciones({order,capabilities,onPublish,onConvert,onChanged,disabled=false}){
 const[busy,setBusy]=useState(false),[error,setError]=useState(null),[confirmation,setConfirmation]=useState(false),[channel,setChannel]=useState(''),[confirmedBy,setConfirmedBy]=useState('');
 if(!order||!capabilities)return null;
 const publication=capabilities.canPublish===true,conversion=capabilities.canConvert===true;
 async function run(action){
  if(busy||disabled||action==='convert'&&capabilities.requiresExternalConfirmation===true&&longitudTexto(confirmedBy)>500)return;setBusy(true);setError(null);
  try{
   const common={context_id:order.context_id,expected_revision:order.revision,quote_revision:order.quote_revision};
   const result=action==='publish'?await onPublish(common):await onConvert({...common,confirmed:true,
    confirmation_channel:capabilities.requiresExternalConfirmation===true?channel:null,
    confirmed_by:capabilities.requiresExternalConfirmation===true?confirmedBy.trim():null,edit:null,quote_reference:null});
   setConfirmation(false);await onChanged?.(result);
  }catch(e){setError(e.message??'No se pudo completar la operación. Vuelve a consultar la orden.');}finally{setBusy(false);}
 }
 return <section data-capture-id="captura.presupuesto-acciones.pantalla-01" data-help-id="captura.presupuesto" aria-label="Acciones del presupuesto">
  {order.published_at&&<p data-capture-id="captura.presupuesto-acciones.mensaje-01" data-capture-kind="mensaje">Presupuesto {order.folio} · {capabilities.expired?'Vencido':`Vigente hasta ${textoFechaCaptura(order.quote_valid_until)}`}</p>}
  {order.quote_revision&&<p data-capture-id="captura.presupuesto-acciones.mensaje-02" data-capture-kind="mensaje">Cotización guardada {order.quote_revision}{order.quote_missing_count>0?' · Hay importes pendientes.':''}</p>}
  {publication&&<button type="button" disabled={disabled||busy||!order.quote_revision} onClick={()=>run('publish')}>Publicar presupuesto</button>}
  {conversion&&!capabilities.expired&&<button type="button" disabled={disabled||busy} onClick={()=>setConfirmation(true)}>Convertir en pedido</button>}
  {confirmation&&<div role="group" aria-label="Confirmar conversión">
   <p data-capture-id="captura.presupuesto-acciones.mensaje-03" data-capture-kind="mensaje">Convertir el presupuesto {order.folio} en pedido. El laboratorio lo revisará y lo aceptará.</p>
   {capabilities.requiresExternalConfirmation===true&&<>
    <label>Canal de confirmación <select data-capture-id="captura.presupuesto-acciones.campo-01" data-help-id="captura.presupuesto" value={channel} onChange={e=>setChannel(e.target.value)}><option value="">Selecciona</option><option value="telefono">Teléfono</option><option value="presencial">En persona</option></select></label>
    <label>Quién confirmó <input data-capture-id="captura.presupuesto-acciones.campo-02" data-help-id="captura.presupuesto" value={confirmedBy} aria-invalid={longitudTexto(confirmedBy)>500} onChange={e=>setConfirmedBy(e.target.value)}/><small data-capture-id="captura.presupuesto-acciones.mensaje-04" data-capture-kind="mensaje">{longitudTexto(confirmedBy)} / 500 caracteres{longitudTexto(confirmedBy)>500?' · Acorte el texto para confirmar.':''}</small></label>
   </>}
   <button type="button" disabled={disabled||busy||capabilities.requiresExternalConfirmation===true&&(!channel||!confirmedBy.trim()||longitudTexto(confirmedBy)>500)} onClick={()=>run('convert')}>Confirmar pedido</button>
   <button type="button" disabled={disabled||busy} onClick={()=>setConfirmation(false)}>Volver</button>
  </div>}
  {error&&<p data-capture-id="captura.presupuesto-acciones.error-01" data-help-id="captura.presupuesto" role="alert">{error}</p>}
 </section>;
}
