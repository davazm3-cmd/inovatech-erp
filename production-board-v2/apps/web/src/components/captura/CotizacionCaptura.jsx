import {useState} from 'react';
import {trabajoDeLineaCaptura,dineroCaptura,accesoComercialCaptura,cuerpoCargoManualCaptura,cuerpoQuitarCargoManualCaptura,nombreLineaCaptura,dientesLineaCaptura,unidadCobroCaptura,cantidadPrecioCaptura,origenLineaCaptura,importeLineaCaptura,netoLineaCaptura,incluidosCaptura,textoFaltanPreciosCaptura,pedidoSinCotizarCaptura,avisosDescuentoRetiradoCaptura,comparacionCotizacionCaptura,textoVersionConceptoCaptura,etiquetaRepeticionCaptura,montoRepeticionLineaCaptura,textoEstadoComparacionCaptura} from './cotizacion-ui.mjs';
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
 if(!record)return <section data-capture-id="captura.cotizacion-captura.pantalla-01" data-capture-instance={title} data-help-id="captura.cotizacion"><h3>{title}</h3><p>La cotización se guarda sola cuando se envía, se edita o se acepta la orden.</p></section>;
 const faltan=textoFaltanPreciosCaptura(record),sinCotizar=pedidoSinCotizarCaptura(record),lines=record.lines??[],etiqueta=etiquetaRepeticionCaptura(record.repetition);
 if(!verImportes)return <section data-capture-id="captura.cotizacion-captura.pantalla-05" data-capture-instance={title} data-help-id="captura.cotizacion"><h3>{title}</h3>
  {faltan&&<p data-capture-id="captura.cotizacion-captura.mensaje-08" data-capture-kind="mensaje">{faltan}</p>}</section>;
 return <section data-capture-id="captura.cotizacion-captura.pantalla-02" data-capture-instance={title} data-help-id="captura.cotizacion"><h3>{title}</h3>
  <table><caption>Desglose de {title.toLowerCase()}</caption><thead><tr><th>Trabajo</th><th>Concepto</th><th>Dientes</th><th>Unidad</th><th>Cantidad y precio</th><th>Origen</th><th>Importe</th>{etiqueta&&<th>Repetición</th>}<th>Descuento</th><th>Ajuste</th><th>Neto</th></tr></thead><tbody>
   {lines.map((l,i)=><tr key={`${l.quote_revision??''}:${l.line_no??i}`}><td>{trabajoDeLineaCaptura(l,works)}</td><td>{nombreLineaCaptura(l)}{l.line_kind==='material'?' · Material':''}{textoVersionConceptoCaptura(l)?` · ${textoVersionConceptoCaptura(l)}`:''}{l.concept_inactive?' · concepto desactivado':''}{l.carried_from_quote_revision?' · Precio conservado':''}</td><td>{dientesLineaCaptura(l)}</td><td>{unidadCobroCaptura(l.charge_unit)}</td><td>{cantidadPrecioCaptura(l)}</td><td>{origenLineaCaptura(l)}</td><td>{importeLineaCaptura(l)}</td>{etiqueta&&<td>{etiqueta} · {montoRepeticionLineaCaptura(l)}</td>}<td>{l.line_discount_amount==null?'—':dineroCaptura(l.line_discount_amount)}{l.line_discount_reason&&<small data-capture-id="captura.cotizacion-captura.mensaje-01" data-capture-kind="mensaje"> · {l.line_discount_reason}</small>}</td><td>{l.adjustment_amount==null?'—':dineroCaptura(l.adjustment_amount)}</td><td>{netoLineaCaptura(l)}</td></tr>)}
  </tbody></table>
  {(record.works??[]).map(w=><div key={w.work_id}>
   {incluidosCaptura(w,lines).map((a,i)=><p key={i}>{a.nombre}: {a.incluidoEn?`incluido en ${a.incluidoEn}`:'incluido'}</p>)}
   <p>Subtotal: {w.subtotal==null?'Sin cotizar':dineroCaptura(w.subtotal)}</p>
   </div>)}
  {record.manual_charges_total&&Number(record.manual_charges_total)>0&&<p data-capture-id="captura.cotizacion-captura.mensaje-09" data-capture-kind="mensaje">Cargos manuales de la orden: {dineroCaptura(record.manual_charges_total)}</p>}
  <p><strong>Total: {sinCotizar?'Sin cotizar':dineroCaptura(record.quote?.total)}</strong></p>
 </section>;
}
export default function CotizacionCaptura({verImportes=true,commercialAccess,current,initial,preview=null,manualCharges=[],adminRevision,contextId,works=[],busy=false,error='',
 onCommercial,onPublish,onConvert}){
 const access=accesoComercialCaptura(commercialAccess);
 const [value,setValue]=useState(''),[reason,setReason]=useState('');
 if(!access.read)return null;
 const commercialRevision=commercialAccess.commercialRevision;
 const editable=access.edit&&typeof commercialRevision==='string';
 const montoValido=/^(?:0|[1-9][0-9]{0,11})(?:\.[0-9]{1,2})?$/.test(value.trim())&&/[1-9]/.test(value),motivoValido=reason.trim().length>0&&!motivoExcedido(reason);
 const submitCharge=e=>{e.preventDefault();if(!editable||busy||!montoValido||!motivoValido)return;
  onCommercial?.(cuerpoCargoManualCaptura({contextId,revision:commercialRevision,value,reason}));setValue('');setReason('');};
 return <section data-capture-id="captura.cotizacion-captura.pantalla-03" data-help-id="captura.cotizacion" aria-label="Cotización de la orden"><h2>Cotización</h2>
  {error&&<p data-capture-id="captura.cotizacion-captura.error-01" role="alert">{error}</p>}
  {commercialAccess.frozen&&<p data-capture-id="captura.cotizacion-captura.mensaje-02" data-capture-kind="mensaje">El precio está congelado. Puedes consultar el desglose.</p>}
  {commercialAccess.closed&&<p data-capture-id="captura.cotizacion-captura.mensaje-03" data-capture-kind="mensaje">La orden está cerrada.</p>}
  <Desglose title="Cotización inicial" record={initial} verImportes={verImportes} works={works}/><Desglose title="Cotización actual" record={current} verImportes={verImportes} works={works}/>{verImportes&&<Comparacion initial={initial} current={current}/>}
  {preview&&<section data-capture-id="captura.cotizacion-captura.pantalla-04" data-help-id="captura.cotizacion" aria-label="Vista previa"><h3>Vista previa</h3><p data-capture-id="captura.cotizacion-captura.mensaje-04" data-capture-kind="mensaje">Total: {preview.total==null?'Sin cotizar':dineroCaptura(preview.total)}</p>
   <AvisosDescuentoRetirado preview={preview}/>
   {(preview.avisos??[]).filter(a=>a?.codigo!=='DESCUENTO_RETIRADO').map((a,i)=><p data-capture-id="captura.cotizacion-captura.estado-01" data-capture-instance={a.codigo??a.mensaje??String(a)} key={i} role="status">{a.mensaje??a}</p>)}
   {(preview.pendientes??[]).map((p,i)=><p data-capture-id="captura.cotizacion-captura.mensaje-05" data-capture-kind="mensaje" data-capture-instance={p.codigo??p.mensaje??String(p)} key={i}>Precio pendiente: {p.mensaje??p.codigo??'concepto sin precio'}</p>)}
  </section>}
  {verImportes&&manualCharges.length>0&&<section data-capture-id="captura.cotizacion-captura.cargos-manuales" data-help-id="captura.cotizacion" aria-label="Cargos manuales"><h3>Cargos manuales</h3><p>Se suman al total de la orden.</p>
   <ul>{manualCharges.map(g=><li key={g.entry_id} data-capture-instance={g.entry_id}>{dineroCaptura(g.amount)} · {g.reason}{editable&&onCommercial&&<> <button type="button" disabled={busy} onClick={()=>onCommercial(cuerpoQuitarCargoManualCaptura({contextId,revision:commercialRevision,entryId:g.entry_id}))}>Quitar cargo manual</button></>}</li>)}</ul></section>}
  {editable&&onCommercial&&<form aria-label="Cargo manual" onSubmit={submitCharge}>
   <label>Monto del cargo manual<input data-capture-id="captura.cotizacion-captura.campo-07" required inputMode="decimal" value={value} onChange={e=>setValue(e.target.value)}/></label>
   <label>Motivo del cargo<textarea data-capture-id="captura.cotizacion-captura.campo-08" required value={reason} aria-invalid={motivoExcedido(reason)} onChange={e=>setReason(e.target.value)}/></label><ContadorMotivo value={reason} field="cargo"/>
   <button disabled={busy||!montoValido||!motivoValido}>Agregar cargo manual</button>
  </form>}
  {commercialAccess.canPublish===true&&onPublish&&<button disabled={busy} onClick={onPublish}>Publicar presupuesto</button>}
  {commercialAccess.canConvert===true&&onConvert&&<button disabled={busy} onClick={onConvert}>Convertir en pedido</button>}
 </section>;
}
