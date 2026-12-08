import {useState} from 'react';
import {trabajoDeLineaCaptura,dineroCaptura,accesoComercialCaptura,cuerpoCargoManualCaptura,cuerpoQuitarCargoManualCaptura,nombreLineaCaptura,dientesLineaCaptura,etiquetaOrigenCaptura,cantidadConUnidadCaptura,lineaTieneDescuentoCaptura,lineaTieneAjusteCaptura,importeFilaCaptura,incluidosCaptura,textoFaltanPreciosCaptura,pedidoSinCotizarCaptura,avisosDescuentoRetiradoCaptura,comparacionCotizacionCaptura,etiquetaRepeticionCaptura,montoRepeticionLineaCaptura,textoEstadoComparacionCaptura} from './cotizacion-ui.mjs';
import {Badge} from '@/components/ui/badge';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {Table,TableBody,TableCell,TableHead,TableHeader,TableRow} from '@/components/ui/table';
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
// David, 2026-12-08: una sola cotización visible, con la tabla legible: concepto con sus dientes, cantidad × precio, importe a la derecha;
// Descuento y Ajuste solo si alguna línea los tiene; el origen como etiqueta solo si no es «lista».
function Desglose({title,record,verImportes=true,works=[]}){
 if(!record)return <section data-capture-id="captura.cotizacion-captura.pantalla-01" data-capture-instance={title} data-help-id="captura.cotizacion"><h3>{title}</h3><p>La cotización se guarda sola cuando se envía, se edita o se acepta la orden.</p></section>;
 const faltan=textoFaltanPreciosCaptura(record),sinCotizar=pedidoSinCotizarCaptura(record),lines=record.lines??[],etiqueta=etiquetaRepeticionCaptura(record.repetition);
 if(!verImportes)return <section data-capture-id="captura.cotizacion-captura.pantalla-05" data-capture-instance={title} data-help-id="captura.cotizacion"><h3>{title}</h3>
  {faltan&&<p data-capture-id="captura.cotizacion-captura.mensaje-08" data-capture-kind="mensaje">{faltan}</p>}</section>;
 const conDescuento=lines.some(lineaTieneDescuentoCaptura),conAjuste=lines.some(lineaTieneAjusteCaptura);
 // Todo trabajo de la cotización sale, también el que no tiene líneas (p. ej. «Sin cotizar»); las líneas sin trabajo conocido van en su propio grupo.
 const ids=[...new Set([...(record.works??[]).map(w=>w.work_id),...lines.map(l=>l.work_id)])],grupos=ids.map(id=>({id,lines:lines.filter(l=>l.work_id===id),work:(record.works??[]).find(w=>w.work_id===id)}));
 const cargos=Number(record.manual_charges_total)>0?record.manual_charges_total:null;
 const num='whitespace-nowrap text-right tabular-nums align-top';
 return <section data-capture-id="captura.cotizacion-captura.pantalla-02" data-capture-instance={title} data-help-id="captura.cotizacion" className="space-y-3 rounded-xl border bg-card p-4">
  <div className="flex flex-wrap items-center gap-2"><h3 className="text-base font-semibold">{title}</h3>{etiqueta&&<Badge variant="outline">{etiqueta}</Badge>}</div>
  {grupos.map(g=><div key={g.id??'sin-trabajo'} className="overflow-hidden rounded-lg border">
   <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 bg-muted/40 px-3 py-2"><p className="text-sm font-medium">{(()=>{const t=trabajoDeLineaCaptura({work_id:g.id},works);return t==='—'?'Trabajo':t;})()}</p>
    <p className="text-sm tabular-nums text-muted-foreground">Subtotal: {g.work?.subtotal==null?'Sin cotizar':dineroCaptura(g.work.subtotal)}</p></div>
   <Table><caption className="sr-only">Desglose de {title.toLowerCase()}</caption>
    <TableHeader><TableRow className="text-xs"><TableHead>Concepto</TableHead><TableHead className="text-right">Cantidad</TableHead>{etiqueta&&<TableHead className="text-right">Repetición</TableHead>}{conDescuento&&<TableHead className="text-right">Descuento</TableHead>}{conAjuste&&<TableHead className="text-right">Ajuste</TableHead>}<TableHead className="text-right">Importe</TableHead></TableRow></TableHeader>
    <TableBody>{g.lines.map((l,i)=>{
     const padre=l.price_status==='incluido'?(g.lines.find(x=>x.work_line_key&&x.work_line_key===l.work_line_key&&x.line_kind==='concepto')):null,origen=etiquetaOrigenCaptura(l),dientes=dientesLineaCaptura(l);
     const etiquetas=[l.line_kind==='material'&&'Material',l.concept_inactive&&'Concepto desactivado',l.carried_from_quote_revision&&'Precio conservado',origen].filter(Boolean);
     return <TableRow key={`${l.quote_revision??''}:${l.line_no??i}`} className="align-top">
      <TableCell className="min-w-[10rem] whitespace-normal"><span className="font-medium">{nombreLineaCaptura(l)}</span>{etiquetas.map(t=><Badge key={t} variant="secondary" className="ml-2 align-middle font-normal">{t}</Badge>)}
       {dientes&&<span className="block text-xs text-muted-foreground">Dientes {dientes}</span>}</TableCell>
      <TableCell className={num}>{cantidadConUnidadCaptura(l)}</TableCell>
      {etiqueta&&<TableCell className={num}>{montoRepeticionLineaCaptura(l)}</TableCell>}
      {conDescuento&&<TableCell className={num}>{lineaTieneDescuentoCaptura(l)?`\u2212${dineroCaptura(String(l.line_discount_amount).replace(/^-/,''))}`:'—'}{l.line_discount_reason&&<small data-capture-id="captura.cotizacion-captura.mensaje-01" data-capture-kind="mensaje" className="block whitespace-normal text-muted-foreground">{l.line_discount_reason}</small>}</TableCell>}
      {conAjuste&&<TableCell className={num}>{lineaTieneAjusteCaptura(l)?dineroCaptura(l.adjustment_amount):'—'}</TableCell>}
      <TableCell className={`${num} font-medium`}>{importeFilaCaptura(l,padre?nombreLineaCaptura(padre):null)}</TableCell></TableRow>;})}
    </TableBody></Table>
   {g.work&&incluidosCaptura(g.work,lines).length>0&&<div className="border-t px-3 py-2 text-xs text-muted-foreground">{incluidosCaptura(g.work,lines).map((a,i)=><p key={i}>{a.nombre}: {a.incluidoEn?`incluido en ${a.incluidoEn}`:'incluido'}</p>)}</div>}
  </div>)}
  <div className="ml-auto w-full max-w-sm space-y-1 text-sm">
   {cargos&&<p data-capture-id="captura.cotizacion-captura.mensaje-09" data-capture-kind="mensaje" className="flex justify-between gap-4 text-muted-foreground"><span>Cargos manuales de la orden:</span>{' '}<span className="tabular-nums">{dineroCaptura(cargos)}</span></p>}
   <p className="flex items-baseline justify-between gap-4 border-t pt-2 text-lg font-semibold"><span>Total:</span>{' '}<span className="tabular-nums">{sinCotizar?'Sin cotizar':dineroCaptura(record.quote?.total)}</span></p>
  </div>
 </section>;
}
export default function CotizacionCaptura({verImportes=true,commercialAccess,current,initial,preview=null,manualCharges=[],adminRevision,contextId,works=[],busy=false,error='',
 onCommercial,onPublish,onConvert}){
 const access=accesoComercialCaptura(commercialAccess);
 // La inicial solo se muestra si es otra cotización que la vigente, y plegada.
 const inicialDistinta=Boolean(initial)&&(!current||initial.quote?.quote_revision!==current.quote?.quote_revision);
 const [value,setValue]=useState(''),[reason,setReason]=useState('');
 if(!access.read)return null;
 // La vista previa solo aparece si dice algo que la cotización vigente no dice: otro total, avisos o precios pendientes.
 const vistaPreviaUtil=Boolean(preview)&&(!current||String(preview.total??'')!==String(current.quote?.total??'')||(preview.avisos??[]).length>0||(preview.pendientes??[]).length>0);
 const commercialRevision=commercialAccess.commercialRevision;
 const editable=access.edit&&typeof commercialRevision==='string';
 const montoValido=/^(?:0|[1-9][0-9]{0,11})(?:\.[0-9]{1,2})?$/.test(value.trim())&&/[1-9]/.test(value),motivoValido=reason.trim().length>0&&!motivoExcedido(reason);
 const submitCharge=e=>{e.preventDefault();if(!editable||busy||!montoValido||!motivoValido)return;
  onCommercial?.(cuerpoCargoManualCaptura({contextId,revision:commercialRevision,value,reason}));setValue('');setReason('');};
 return <section data-capture-id="captura.cotizacion-captura.pantalla-03" data-help-id="captura.cotizacion" aria-label="Cotización de la orden"><h2>Cotización</h2>
  {error&&<p data-capture-id="captura.cotizacion-captura.error-01" role="alert">{error}</p>}
  {commercialAccess.frozen&&<p data-capture-id="captura.cotizacion-captura.mensaje-02" data-capture-kind="mensaje">El precio está congelado. Puedes consultar el desglose.</p>}
  {commercialAccess.closed&&<p data-capture-id="captura.cotizacion-captura.mensaje-03" data-capture-kind="mensaje">La orden está cerrada.</p>}
  <Desglose title="Cotización actual" record={current} verImportes={verImportes} works={works}/>
  {inicialDistinta&&<details data-capture-id="captura.cotizacion-captura.pantalla-07" data-help-id="captura.cotizacion" className="rounded-xl border bg-card px-4 py-3"><summary className="cursor-pointer text-sm font-medium">Ver cotización inicial</summary>
   <div className="mt-3 space-y-3"><Desglose title="Cotización inicial" record={initial} verImportes={verImportes} works={works}/>{verImportes&&<Comparacion initial={initial} current={current}/>}</div></details>}
  {vistaPreviaUtil&&<section data-capture-id="captura.cotizacion-captura.pantalla-04" data-help-id="captura.cotizacion" aria-label="Vista previa"><h3>Vista previa</h3><p data-capture-id="captura.cotizacion-captura.mensaje-04" data-capture-kind="mensaje">Total: {preview.total==null?'Sin cotizar':dineroCaptura(preview.total)}</p>
   <AvisosDescuentoRetirado preview={preview}/>
   {(preview.avisos??[]).filter(a=>a?.codigo!=='DESCUENTO_RETIRADO').map((a,i)=><p data-capture-id="captura.cotizacion-captura.estado-01" data-capture-instance={a.codigo??a.mensaje??String(a)} key={i} role="status">{a.mensaje??a}</p>)}
   {(preview.pendientes??[]).map((p,i)=><p data-capture-id="captura.cotizacion-captura.mensaje-05" data-capture-kind="mensaje" data-capture-instance={p.codigo??p.mensaje??String(p)} key={i}>Precio pendiente: {p.mensaje??p.codigo??'concepto sin precio'}</p>)}
  </section>}
  {((verImportes&&manualCharges.length>0)||(editable&&onCommercial))&&<section data-capture-id="captura.cotizacion-captura.cargos-manuales" data-help-id="captura.cotizacion" aria-label="Cargos manuales" className="space-y-3 rounded-xl border bg-card p-4">
   <div><h3 className="text-base font-semibold">Cargos manuales</h3><p className="text-xs text-muted-foreground">Se suman al total de la orden.</p></div>
   {verImportes&&manualCharges.length>0&&<ul className="divide-y rounded-lg border">{manualCharges.map(g=><li key={g.entry_id} data-capture-instance={g.entry_id} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
    <span className="min-w-0 flex-1 break-words">{g.reason}</span><span className="whitespace-nowrap font-medium tabular-nums">{dineroCaptura(g.amount)}</span>
    {editable&&onCommercial&&<Button type="button" variant="ghost" size="sm" disabled={busy} aria-label="Quitar cargo manual" className="h-7 px-2 text-xs text-muted-foreground" onClick={()=>onCommercial(cuerpoQuitarCargoManualCaptura({contextId,revision:commercialRevision,entryId:g.entry_id}))}>Quitar</Button>}</li>)}</ul>}
   {editable&&onCommercial&&<form aria-label="Cargo manual" onSubmit={submitCharge} className="grid gap-3 sm:grid-cols-[9rem_minmax(0,1fr)_auto] sm:items-start">
    <label className="space-y-1 text-xs font-medium text-muted-foreground">Monto<span className="relative block"><span aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">$</span>
     <Input data-capture-id="captura.cotizacion-captura.campo-07" aria-label="Monto del cargo manual" required inputMode="decimal" placeholder="0.00" value={value} onChange={e=>setValue(e.target.value)} className="h-9 pl-6 text-right tabular-nums text-foreground"/></span></label>
    <label className="space-y-1 text-xs font-medium text-muted-foreground">Motivo<Input data-capture-id="captura.cotizacion-captura.campo-08" aria-label="Motivo del cargo" required value={reason} aria-invalid={motivoExcedido(reason)} onChange={e=>setReason(e.target.value)} className="h-9 text-foreground"/>
     <ContadorMotivo value={reason} field="cargo"/></label>
    <Button type="submit" size="sm" aria-label="Agregar cargo manual" disabled={busy||!montoValido||!motivoValido} className="h-9 sm:mt-5">Agregar cargo</Button>
   </form>}
  </section>}
  {commercialAccess.canPublish===true&&onPublish&&<button disabled={busy} onClick={onPublish}>Publicar presupuesto</button>}
  {commercialAccess.canConvert===true&&onConvert&&<button disabled={busy} onClick={onConvert}>Convertir en pedido</button>}
 </section>;
}
