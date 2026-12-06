import {dineroCaptura}from './cotizacion-ui.mjs';
import {fechaHora} from '@/lib/fechas';
export default function VistaCostoPortal({view,money=true,disabled=false,onConsult,onConfirm,onRetry,busy=false,uncertain=false,error='',vigencia=null}){
 const result=view?.result,quote=result?.quote;
 return <section data-capture-id="captura.vista-costo-portal.pantalla-01" data-help-id="captura.cotizacion" aria-label={money?'Costo antes de guardar o enviar':'Validar propuesta clínica'}>
  {error&&<p data-capture-id="captura.vista-costo-portal.error-01" data-help-id="captura.cotizacion" role="alert">{error}</p>}
  {uncertain?<><p data-capture-id="captura.vista-costo-portal.mensaje-01" data-capture-kind="mensaje">La consulta pudo quedar registrada. Comprueba exactamente la misma consulta.</p><button type="button" disabled={busy} onClick={onRetry}>Comprobar la misma consulta</button></>:<button type="button" disabled={disabled||busy} onClick={onConsult}>{money?'Consultar el costo actual':'Validar propuesta clínica'}</button>}
  {money&&quote&&<><p data-capture-id="captura.vista-costo-portal.mensaje-02" data-capture-kind="mensaje">Total visto: <strong>{dineroCaptura(quote.total)}</strong></p>
   <table><caption>Costo calculado por el laboratorio</caption><thead><tr><th>Renglón</th><th>Cantidad</th><th>Precio unitario</th><th>Importe</th></tr></thead><tbody>{(quote.trabajos??[]).flatMap((w,wi)=>(w.lineas??[]).map((l,li)=><tr key={`${w.id}:${l.id}`}><td>Trabajo {wi+1} · renglón {li+1}</td><td>{l.cantidad??'Pendiente'}</td><td>{l.sin_cargo?'Sin cargo':dineroCaptura(l.precio_unitario)}</td><td>{dineroCaptura(l.neto)}</td></tr>))}</tbody></table>
   {(quote.pendientes??[]).length>0&&<p data-capture-id="captura.vista-costo-portal.mensaje-03" data-capture-kind="mensaje">Hay renglones sin precio. El laboratorio los completará antes de aceptar la orden.</p>}
   {(quote.trabajos??[]).some(w=>w.urgente)&&<p data-capture-id="captura.vista-costo-portal.mensaje-04" data-capture-kind="mensaje">No incluye el recargo de urgencia.</p>}
   <p data-capture-id="captura.vista-costo-portal.mensaje-05" data-capture-kind="mensaje">{vigencia?`Presupuesto vigente hasta ${fechaHora(vigencia)}.`:'La referencia corresponde a esta consulta y a tu sesión actual.'} Si cambia el pedido o el costo, debes volver a consultar y aceptar.</p>
  </>}
  {result&&!uncertain&&<label><input data-capture-id="captura.vista-costo-portal.campo-01" data-help-id="captura.cotizacion" type="checkbox" checked={view?.confirmed===true} disabled={disabled||busy||money&&!quote} onChange={e=>onConfirm(e.target.checked)}/>{money?'He revisado y acepto el costo mostrado al guardar o enviar.':'Confirmo esta propuesta clínica para convertirla en pedido.'}</label>}
 </section>;
}
