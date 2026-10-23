import {useState} from 'react';
import {trabajoDeLineaCaptura,dineroCaptura,accesoComercialCaptura,puedeGuardarCotizacionCaptura,objetivosCotizacion,cuerpoDescuentoCaptura,cuerpoAjusteCaptura,nombreLineaCaptura,dientesLineaCaptura,unidadCobroCaptura,cantidadPrecioCaptura,origenLineaCaptura,importeLineaCaptura,netoLineaCaptura,incluidosCaptura,lineaUrgenciaCaptura,textoDescuentoDentistaCaptura,textoFaltanPreciosCaptura,pedidoSinCotizarCaptura,avisosDescuentoRetiradoCaptura,comparacionCotizacionCaptura,textoVersionConceptoCaptura,etiquetaRepeticionCaptura,montoRepeticionLineaCaptura,textoEstadoComparacionCaptura} from './cotizacion-ui.mjs';
import PanelComoSeCalcula from './PanelComoSeCalcula.jsx';
import {longitudTexto} from '../../../../../shared/captura-textos.mjs';

const motivoExcedido=texto=>longitudTexto(texto)>500;
function ContadorMotivo({value,field}){const actual=longitudTexto(value);return <small data-capture-id="captura.cotizacion-captura.error-contador-motivo" data-capture-kind="error" data-capture-instance={field} data-help-id="captura.cotizacion" className={actual>500?'captura-error':''}>{actual} / 500 caracteres{actual>500?' · Acorte el motivo para guardar.':''}</small>;}

// V-319 (R-235, CA-235): antes de guardar, avisa qué descuentos se quitarán por cambio de concepto, material o celda.
export function AvisosDescuentoRetirado({preview}){
 return <>{avisosDescuentoRetiradoCaptura(preview).map((a,i)=><p key={i} data-capture-id="captura.cotizacion-captura.estado-02" data-capture-kind="estado" data-capture-instance={a.linea_id??String(i)} data-help-id="captura.cotizacion" role="status">{a.mensaje}</p>)}</>;
}
function Comparacion({initial,current}){
 const c=comparacionCotizacionCaptura(initial,current);if(!c)return null;
 return <section data-capture-id="captura.cotizacion-captura.pantalla-06" data-capture-instance="Comparación" data-help-id="captura.cotizacion"><h3>Cotización inicial y actual</h3>
  <table><caption>Comparación de la cotización inicial con la actual</caption><thead><tr><th>Concepto</th><th>Inicial</th><th>Actual</th><th>Cambio</th></tr></thead><tbody>
   {c.filas.map(f=><tr key={f.clave}><td>{f.nombre}{f.version?` · versión ${f.version}`:''}</td><td>{f.inicial??'—'}</td><td>{f.actual??'—'}</td><td>{textoEstadoComparacionCaptura(f.estado)}</td></tr>)}
  </tbody></table>
  <p><strong>Total inicial: {c.totalInicial}</strong></p><p><strong>Total actual: {c.totalActual}</strong></p></section>;
}
function Desglose({title,record,verImportes=true,works=[]}){
 if(!record)return <section data-capture-id="captura.cotizacion-captura.pantalla-01" data-capture-instance={title} data-help-id="captura.cotizacion"><h3>{title}</h3><p>Aún no hay una cotización guardada.</p></section>;
 const faltan=textoFaltanPreciosCaptura(record),sinCotizar=pedidoSinCotizarCaptura(record),lines=record.lines??[],etiqueta=etiquetaRepeticionCaptura(record.repetition);
 if(!verImportes)return <section data-capture-id="captura.cotizacion-captura.pantalla-05" data-capture-instance={title} data-help-id="captura.cotizacion"><h3>{title}</h3>
  {faltan&&<p data-capture-id="captura.cotizacion-captura.mensaje-08" data-capture-kind="mensaje">{faltan}</p>}</section>;
 return <section data-capture-id="captura.cotizacion-captura.pantalla-02" data-capture-instance={title} data-help-id="captura.cotizacion"><h3>{title}</h3>
  <table><caption>Desglose de {title.toLowerCase()}</caption><thead><tr><th>Trabajo</th><th>Concepto</th><th>Dientes</th><th>Unidad</th><th>Cantidad × precio = importe</th><th>Origen</th><th>Importe</th>{etiqueta&&<th>Repetición</th>}<th>Descuento</th><th>Ajuste</th><th>Neto</th></tr></thead><tbody>
   {lines.map((l,i)=><tr key={`${l.quote_revision??''}:${l.line_no??i}`}><td>{trabajoDeLineaCaptura(l,works)}</td><td>{nombreLineaCaptura(l)}{l.line_kind==='material'?' · Material':''}{textoVersionConceptoCaptura(l)?` · ${textoVersionConceptoCaptura(l)}`:''}{l.concept_inactive?' · concepto desactivado':''}{l.carried_from_quote_revision?' · Precio conservado':''}</td><td>{dientesLineaCaptura(l)}</td><td>{unidadCobroCaptura(l.charge_unit)}</td><td>{cantidadPrecioCaptura(l)}</td><td>{origenLineaCaptura(l)}</td><td>{importeLineaCaptura(l)}</td>{etiqueta&&<td>{etiqueta} · {montoRepeticionLineaCaptura(l)}</td>}<td>{l.line_discount_amount==null?'—':dineroCaptura(l.line_discount_amount)}{l.line_discount_reason&&<small data-capture-id="captura.cotizacion-captura.mensaje-01" data-capture-kind="mensaje"> · {l.line_discount_reason}</small>}</td><td>{l.adjustment_amount==null?'—':dineroCaptura(l.adjustment_amount)}</td><td>{netoLineaCaptura(l)}</td></tr>)}
  </tbody></table>
  {(record.works??[]).map(w=><div key={w.work_id}>
   {incluidosCaptura(w,lines).map((a,i)=><p key={i}>{a.nombre}: {a.incluidoEn?`incluido en ${a.incluidoEn}`:'incluido'}</p>)}
   <p>Subtotal: {w.subtotal==null?'Sin cotizar':dineroCaptura(w.subtotal)}</p>
   {textoDescuentoDentistaCaptura(w)&&<p>{textoDescuentoDentistaCaptura(w)}: {dineroCaptura(w.dentist_discount_amount)}</p>}
   {lineaUrgenciaCaptura(w)&&<p>{lineaUrgenciaCaptura(w)}</p>}</div>)}
  <p><strong>Total: {sinCotizar?'Sin cotizar':dineroCaptura(record.quote?.total)}</strong></p>
  <PanelComoSeCalcula works={record.works} instance={title}/>
 </section>;
}
export default function CotizacionCaptura({verImportes=true,commercialAccess,current,initial,preview=null,adminRevision,contextId,works=[],reasonCodes=[],busy=false,error='',
 onSaveQuote,onCommercial,onUrgency,onPublish,onConvert}){
 const access=accesoComercialCaptura(commercialAccess),targets=objetivosCotizacion(current);
 const [targetIndex,setTargetIndex]=useState(''),[operation,setOperation]=useState('descuento'),[mode,setMode]=useState('pct'),[value,setValue]=useState(''),[sign,setSign]=useState('+'),[reasonCode,setReasonCode]=useState(''),[reason,setReason]=useState('');
 const [quoteReason,setQuoteReason]=useState(''),[workId,setWorkId]=useState(''),[urgencyPct,setUrgencyPct]=useState(''),[urgencyReason,setUrgencyReason]=useState('');
 if(!access.read)return null;
 const target=targets.find((_,i)=>String(i)===targetIndex),commercialRevision=commercialAccess.commercialRevision;
 const editable=access.edit&&typeof commercialRevision==='string';
 const submitCommercial=e=>{e.preventDefault();if(!editable||!target||busy||['descuento','ajuste'].includes(operation)&&motivoExcedido(reason))return;
  const args={contextId,revision:commercialRevision,target,value,reason,reasonCode,mode,sign};
  onCommercial?.(operation==='descuento'?cuerpoDescuentoCaptura(args):operation==='ajuste'?cuerpoAjusteCaptura(args):{
   context_id:contextId,expected_revision:commercialRevision,work_line_key:target.work_line_key,line_kind:target.line_kind,price_key:target.price_key,action:operation});
 };
 const chosenWork=works.find(w=>w.id===workId||w.work_id===workId);
 return <section data-capture-id="captura.cotizacion-captura.pantalla-03" data-help-id="captura.cotizacion" aria-label="Cotización de la orden"><h2>Cotización</h2>
  {error&&<p data-capture-id="captura.cotizacion-captura.error-01" role="alert">{error}</p>}
  {commercialAccess.frozen&&<p data-capture-id="captura.cotizacion-captura.mensaje-02" data-capture-kind="mensaje">El precio está congelado. Puede consultar el desglose.</p>}
  {commercialAccess.closed&&<p data-capture-id="captura.cotizacion-captura.mensaje-03" data-capture-kind="mensaje">La orden está cerrada.</p>}
  <Desglose title="Cotización inicial" record={initial} verImportes={verImportes} works={works}/><Desglose title="Cotización actual" record={current} verImportes={verImportes} works={works}/>{verImportes&&<Comparacion initial={initial} current={current}/>}
  {preview&&<section data-capture-id="captura.cotizacion-captura.pantalla-04" data-help-id="captura.cotizacion" aria-label="Vista previa"><h3>Vista previa</h3><p data-capture-id="captura.cotizacion-captura.mensaje-04" data-capture-kind="mensaje">Total: {preview.total==null?'Sin cotizar':dineroCaptura(preview.total)}</p>
   <AvisosDescuentoRetirado preview={preview}/>
   {(preview.avisos??[]).filter(a=>a?.codigo!=='DESCUENTO_RETIRADO').map((a,i)=><p data-capture-id="captura.cotizacion-captura.estado-01" data-capture-instance={a.codigo??a.mensaje??String(a)} key={i} role="status">{a.mensaje??a}</p>)}
   {(preview.pendientes??[]).map((p,i)=><p data-capture-id="captura.cotizacion-captura.mensaje-05" data-capture-kind="mensaje" data-capture-instance={p.codigo??p.mensaje??String(p)} key={i}>Precio pendiente: {p.mensaje??p.codigo??'concepto sin precio'}</p>)}
  </section>}
  {puedeGuardarCotizacionCaptura(access,current)&&typeof adminRevision==='string'&&onSaveQuote&&<form onSubmit={e=>{e.preventDefault();if(motivoExcedido(quoteReason))return;onSaveQuote({context_id:contextId,expected_revision:adminRevision,kind:current?'recotizacion':'guardada',reason:quoteReason.trim()||null});}}>
   <label>Motivo de la cotización<textarea data-capture-id="captura.cotizacion-captura.campo-01" required={!!current} value={quoteReason} aria-invalid={motivoExcedido(quoteReason)} onChange={e=>setQuoteReason(e.target.value)}/></label><ContadorMotivo value={quoteReason} field="cotizacion"/>
   <button disabled={busy||motivoExcedido(quoteReason)}>{current?'Recotizar orden':'Guardar cotización'}</button>
  </form>}
  {editable&&onCommercial&&<form aria-label="Editar descuentos y ajustes" onSubmit={submitCommercial}>
   <label>Línea de precio<select data-capture-id="captura.cotizacion-captura.campo-02" required value={targetIndex} onChange={e=>setTargetIndex(e.target.value)}><option value="">Seleccione una línea</option>{targets.map((t,i)=><option key={`${t.work_line_key}:${t.line_kind}:${t.price_key}`} value={String(i)}>{t.label}</option>)}</select></label>
   <label>Operación<select data-capture-id="captura.cotizacion-captura.campo-03" value={operation} onChange={e=>setOperation(e.target.value)}><option value="descuento">Descuento</option><option value="ajuste">Ajuste</option><option value="retirar_descuento">Quitar descuento</option><option value="retirar_ajuste">Quitar ajuste</option></select></label>
   {operation==='descuento'&&<><label>Tipo<select data-capture-id="captura.cotizacion-captura.campo-04" value={mode} onChange={e=>setMode(e.target.value)}><option value="pct">Porcentaje</option><option value="amount">Monto</option></select></label>
    <label>Motivo<select data-capture-id="captura.cotizacion-captura.campo-05" required value={reasonCode} onChange={e=>setReasonCode(e.target.value)}><option value="">Seleccione un motivo</option>{reasonCodes.map(r=><option key={r.code} value={r.code}>{r.label}</option>)}</select></label></>}
   {operation==='ajuste'&&<label>Sentido<select data-capture-id="captura.cotizacion-captura.campo-06" value={sign} onChange={e=>setSign(e.target.value)}><option value="+">Aumentar</option><option value="-">Disminuir</option></select></label>}
   {['descuento','ajuste'].includes(operation)&&<><label>{operation==='descuento'&&mode==='pct'?'Porcentaje':'Monto'}<input data-capture-id="captura.cotizacion-captura.campo-07" required inputMode="decimal" value={value} onChange={e=>setValue(e.target.value)}/></label>
    <label>Detalle del motivo<textarea data-capture-id="captura.cotizacion-captura.campo-08" required={operation==='ajuste'||reasonCode==='otro'} value={reason} aria-invalid={motivoExcedido(reason)} onChange={e=>setReason(e.target.value)}/></label><ContadorMotivo value={reason} field="ajuste"/></>}
   <button disabled={busy||!target||['descuento','ajuste'].includes(operation)&&motivoExcedido(reason)}>Guardar cambio comercial</button>
  </form>}
  {access.edit&&onUrgency&&<form aria-label="Porcentaje de urgencia" onSubmit={e=>{e.preventDefault();if(!chosenWork||typeof chosenWork.admin_revision!=='string'||motivoExcedido(urgencyReason))return;onUrgency({context_id:contextId,expected_revision:chosenWork.admin_revision,work_id:workId,pct:urgencyPct,reason:urgencyReason.trim()});}}>
   <label>Trabajo urgente<select data-capture-id="captura.cotizacion-captura.campo-09" required value={workId} onChange={e=>setWorkId(e.target.value)}><option value="">Seleccione un trabajo</option>{works.filter(w=>w.urgent===true).map(w=><option key={w.id??w.work_id} value={w.id??w.work_id}>{w.display_name??w.description??'Trabajo'}</option>)}</select></label>
   <label>Porcentaje<input data-capture-id="captura.cotizacion-captura.campo-10" required inputMode="decimal" value={urgencyPct} onChange={e=>setUrgencyPct(e.target.value)}/></label>
   <label>Motivo<textarea data-capture-id="captura.cotizacion-captura.campo-11" required value={urgencyReason} aria-invalid={motivoExcedido(urgencyReason)} onChange={e=>setUrgencyReason(e.target.value)}/></label><ContadorMotivo value={urgencyReason} field="urgencia"/>
   <button disabled={busy||!chosenWork||typeof chosenWork.admin_revision!=='string'||motivoExcedido(urgencyReason)}>Guardar porcentaje de urgencia</button>
  </form>}
  {commercialAccess.canPublish===true&&onPublish&&<button disabled={busy} onClick={onPublish}>Publicar presupuesto</button>}
  {commercialAccess.canConvert===true&&onConvert&&<button disabled={busy} onClick={onConvert}>Convertir en pedido</button>}
 </section>;
}
