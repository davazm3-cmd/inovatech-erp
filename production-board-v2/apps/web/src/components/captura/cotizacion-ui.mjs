import {ordenBoca} from '../../../../../shared/captura-odontograma.mjs';
import {textoPreciosFaltantes} from '../../../../../shared/captura-textos-cotizacion.mjs';
export function dineroCaptura(value){
 if(value==null)return 'Sin precio';
 if(typeof value!=='string'||! /^-?(?:0|[1-9][0-9]*)(?:\.[0-9]{1,2})?$/.test(value))return 'Importe no disponible';
 const sign=value.startsWith('-')?'-':'',absolute=sign?value.slice(1):value;
 const [whole,decimal='']=absolute.split('.');return `${sign}$${whole.replace(/\B(?=(\d{3})+(?!\d))/g,',')}.${decimal.padEnd(2,'0')}`;
}
export function accesoComercialCaptura(access){
 const read=access?.canRead===true,open=access?.frozen===false&&access?.closed===false;
 return {read,edit:read&&open&&access.canEdit===true,quote:read&&open&&access.canQuote===true,requote:read&&open&&access.canRequote===true};
}
export function puedeGuardarCotizacionCaptura(access,current){return current?access.requote:access.quote;}
export function cuerpoDescuentoCaptura({contextId,revision,target,mode,value,reasonCode,reason}){
 return {context_id:contextId,expected_revision:revision,work_line_key:target.work_line_key,line_kind:target.line_kind,price_key:target.price_key,
  action:'descuento',pct:mode==='pct'?value:null,amount:mode==='amount'?value:null,reason_code:reasonCode,reason:reason.trim()||null};
}
export function cuerpoAjusteCaptura({contextId,revision,target,value,sign,reason}){
 return {context_id:contextId,expected_revision:revision,work_line_key:target.work_line_key,line_kind:target.line_kind,price_key:target.price_key,
  action:'ajuste',amount:value,sign,reason:reason.trim()};
}
export const objetivosCotizacion=record=>record?.lines?.filter(l=>l.work_line_key&&l.line_kind&&l.price_key).map(l=>({
 work_line_key:l.work_line_key,line_kind:l.line_kind,price_key:l.price_key,label:`${l.display_name??'Concepto'} · ${l.line_kind==='material'?'Material':'Concepto'}${l.price_label?` · ${l.price_label}`:l.price_key==='pontico'?' · Póntico':l.price_key==='pilar_puente'?' · Pilar de puente':''}`}))??[];

// ---- Desglose (R-90, R-99, R-102, R-103, SPEC §10.15). La pantalla no calcula dinero: da formato a lo que devolvió el servidor.
const UNIDADES={pieza:'por pieza',unidad_puente:'por unidad de puente',papel_puente:'por papel',aparato:'por aparato',arcada:'por arcada',protesis:'por prótesis',gancho:'por gancho',cantidad:'por cantidad',incluido:'incluido'};
const PASOS={decena:'a la decena',peso:'al peso',centavo:'al centavo'};
export const unidadCobroCaptura=unidad=>UNIDADES[unidad]??'';
// «150.0000» → «150»; «10.5000» → «10.5». Solo quita ceros decimales sobrantes del texto del servidor.
export const numeroCaptura=v=>v==null?'':String(v).replace(/(\.\d*?)0+$/,'$1').replace(/\.$/,'');
// Concepto con «(incluye material)» cuando el concepto lo declara y su nombre aún no lo dice.
export function nombreLineaCaptura(l){
 const nombre=l?.display_name??'Concepto';
 return l?.material_mode==='incluye_material'&&!/\(incluye material\)\s*$/i.test(nombre)?`${nombre} (incluye material)`:nombre;
}
export const dientesLineaCaptura=l=>Array.isArray(l?.teeth)&&l.teeth.length?ordenBoca([...new Set(l.teeth)]).join(', '):'';
export function origenLineaCaptura(l){
 if(l?.price_status==='sin_precio')return 'sin precio';
 switch(l?.price_origin){
  case 'lista':return 'lista';
  case 'especial':return 'especial';
  case 'segmento_excepcion':return `segmento (excepción): ${l.origin_segment_name??'sin nombre'}`;
  case 'segmento':{
   const paso=PASOS[l.origin_segment_step]??'';
   return `segmento (regla): ${l.origin_segment_name??'sin nombre'}, \u2212${numeroCaptura(l.origin_segment_pct)} %${paso?` ${paso}`:''}${l.origin_list_price!=null?` sobre lista ${dineroCaptura(l.origin_list_price)}`:''}`;}
  default:return 'sin precio';
 }
}
// Cantidad × precio; vacío con «incluido». Sin precio no hay «× $0.00»: solo la cantidad.
export function cantidadPrecioCaptura(l){
 if(l?.charge_unit==='incluido'||l?.price_status==='incluido')return '';
 const q=numeroCaptura(l?.quantity);
 if(l?.price_status==='sin_precio'||l?.price_status==='sin_cargo'||l?.unit_price==null)return q;
 // R-80, decisión de David (2026-10-21, D-CAP-32): la fórmula de la línea es «cantidad × precio unitario = importe».
 const importe=l.gross_amount??l.line_amount;
 return importe==null?`${q} \u00d7 ${dineroCaptura(l.unit_price)}`:`${q} \u00d7 ${dineroCaptura(l.unit_price)} = ${dineroCaptura(importe)}`;
}
// Importe de la línea: «Sin precio», «Sin cargo», «Incluido en {concepto}» o el importe bruto del servidor.
export function importeLineaCaptura(l,incluidoEn=null){
 if(l?.price_status==='sin_precio')return 'Sin precio';
 // Punto 20 (decisión de David, 2026-10-21): «Sin cargo» va sin importe.
 if(l?.price_status==='sin_cargo')return 'Sin cargo';
 if(l?.price_status==='incluido')return incluidoEn?`Incluido en ${incluidoEn}`:'Incluido';
 return dineroCaptura(l?.gross_amount??l?.line_amount);
}
export const netoLineaCaptura=l=>l?.price_status==='sin_precio'?'Sin precio':l?.price_status==='sin_cargo'?'Sin cargo':l?.price_status==='incluido'?'':dineroCaptura(l?.line_amount);
// Anotaciones de lo incluido: «{nombre}: incluido en {concepto}», con el concepto de la misma línea de trabajo.
export function incluidosCaptura(work,lines){
 return (work?.included_annotations??[]).map(a=>{
  const padre=(lines??[]).find(l=>l.work_line_key&&l.work_line_key===a.work_line_key&&l.line_kind==='concepto');
  return {nombre:a.nombre??'Concepto',incluidoEn:padre?nombreLineaCaptura(padre):null};
 });
}
export const lineasDeTrabajoCaptura=(record,work)=>(record?.lines??[]).filter(l=>l.work_id===work?.work_id);
// R-109 (DEC-CAP-50): «Urgencia {p} % sobre ${base}» y, en la línea del desglose, «… = ${recargo}». Importes del servidor, con formato es-MX.
export const textoUrgenciaCaptura=w=>w?.urgency_pct==null?null:`Urgencia ${numeroCaptura(w.urgency_pct)} % sobre ${dineroCaptura(w.urgency_base)}`;
export const lineaUrgenciaCaptura=w=>{const t=textoUrgenciaCaptura(w);return t==null||w.urgency_amount==null?null:`${t} = ${dineroCaptura(w.urgency_amount)}`;};
// R-107: «Descuento del dentista {x} % sobre ${s}»; el monto lo da el servidor y va aparte. Sin descuento (o en cero) no hay línea.
export const textoDescuentoDentistaCaptura=w=>w?.dentist_discount_amount==null||/^-?0(\.0+)?$/.test(String(w.dentist_discount_amount))?null:`Descuento del dentista ${numeroCaptura(w.dentist_discount_pct)} % sobre ${dineroCaptura(w.dentist_discount_base)}`;
// Conceptos sin precio, sin repetir y en el orden de la cotización.
export const conceptosSinPrecioCaptura=record=>[...new Set((record?.lines??[]).filter(l=>l.price_status==='sin_precio').map(nombreLineaCaptura))];
// Quien no ve importes: «faltan precios: A, B»; nunca $0.00. Sin faltantes no hay texto.
export function textoFaltanPreciosCaptura(record){const c=conceptosSinPrecioCaptura(record);return c.length?`faltan precios: ${c.join(', ')}`:null;}
export const pedidoSinCotizarCaptura=record=>record?.quote?.total==null;
// Texto V-080 para quien ve la economía (lo da el servidor al aceptar; aquí para la vista previa).
export const textoPrecioFaltanteAceptarCaptura=(conceptos,economia=true)=>textoPreciosFaltantes({conceptos,n:conceptos.length,economia});
// V-319 (R-235, CA-235): avisos «El descuento de {línea} se quitará porque cambió {qué}» de la vista previa, antes de guardar.
export const avisosDescuentoRetiradoCaptura=preview=>(preview?.avisos??[]).filter(a=>a?.codigo==='DESCUENTO_RETIRADO'&&typeof a.mensaje==='string').map(a=>({linea_id:a.linea_id??null,mensaje:a.mensaje}));
// CA-113/CA-115: inicial y actual lado a lado. Une las líneas por clave estable (trabajo, tipo y precio); no calcula dinero:
// muestra el neto que devolvió el servidor de cada cotización. Sin dos cotizaciones distintas no hay comparación.
const claveLinea=l=>`${l.work_line_key??l.line_no}|${l.line_kind}|${l.price_key??''}`;
export function comparacionCotizacionCaptura(initial,current){
 if(!initial||!current||initial.quote?.quote_revision===current.quote?.quote_revision)return null;
 const antes=new Map((initial.lines??[]).map(l=>[claveLinea(l),l])),vistas=new Set();
 const filas=(current.lines??[]).map(l=>{const k=claveLinea(l),a=antes.get(k)??null;vistas.add(k);
  return {clave:k,nombre:nombreLineaCaptura(l),version:l.catalog_item_version??null,inicial:a?netoLineaCaptura(a):null,actual:netoLineaCaptura(l),estado:a?(netoLineaCaptura(a)===netoLineaCaptura(l)?'igual':'cambio'):'nueva'};});
 for(const[k,a]of antes)if(!vistas.has(k))filas.push({clave:k,nombre:nombreLineaCaptura(a),version:a.catalog_item_version??null,inicial:netoLineaCaptura(a),actual:null,estado:'quitada'});
 return {filas,totalInicial:pedidoSinCotizarCaptura(initial)?'Sin cotizar':dineroCaptura(initial.quote?.total),totalActual:pedidoSinCotizarCaptura(current)?'Sin cotizar':dineroCaptura(current.quote?.total)};
}
// Punto 21 (decisión de David, 2026-10-21): columna «Trabajo» del desglose; el número sale del orden de los trabajos de la orden.
export function trabajoDeLineaCaptura(l,works=[]){
 const i=(works??[]).findIndex(w=>(w.id??w.work_id)===l?.work_id);
 if(i<0)return '—';
 const nombre=works[i].display_name??works[i].description;
 return nombre?`Trabajo ${i+1}: ${nombre}`:`Trabajo ${i+1}`;
}
export const textoVersionConceptoCaptura=l=>l?.catalog_item_version==null||l.catalog_item_version===''?'':`versión ${l.catalog_item_version}`;
const ESTADOS_COMPARACION={nueva:'línea nueva',quitada:'línea quitada',cambio:'cambió',igual:''};
export const textoEstadoComparacionCaptura=estado=>ESTADOS_COMPARACION[estado]??'';

// R-203 / SPEC §10.15: «Repetición de #{folio} · {motivo} · {trato}». Todo viene del servidor (lo congelado al crear la repetición);
// el trato «descuento» muestra su porcentaje solo si el servidor lo entregó. Sin repetición no hay etiqueta.
const TRATOS_REPETICION={cobro_completo:'cobro completo',sin_cargo:'sin cargo'};
export function tratoRepeticionCaptura(r){
 if(!r)return null;
 if(r.charge_treatment==='descuento')return r.discount_pct==null?'descuento':`descuento de ${numeroCaptura(r.discount_pct)} %`;
 return TRATOS_REPETICION[r.charge_treatment]??null;
}
export function etiquetaRepeticionCaptura(r){
 if(!r||!r.reason_label)return null;const trato=tratoRepeticionCaptura(r);if(!trato)return null;
 return `Repetición de ${r.original_folio?`#${r.original_folio}`:'la orden original'} \u00b7 ${r.reason_label} \u00b7 ${trato}`;
}
// Monto del trato en la línea (importe − neto): «−$1,100.00»; en cero, «$0.00». Importe del servidor.
export const montoRepeticionLineaCaptura=l=>l?.repetition_adjustment_amount==null?'—':/^-?0(\.0+)?$/.test(String(l.repetition_adjustment_amount))?dineroCaptura('0.00'):`\u2212${dineroCaptura(String(l.repetition_adjustment_amount).replace(/^-/,''))}`;

// Punto 37 (decisión de David, 2026-10-21): la pantalla ofrece solo las acciones de order.allowed_actions (lista cerrada del servidor).
// La lista no autoriza: cada comando se vuelve a autorizar en el servidor. Sin lista (respuesta anterior a la lectura completa) no se oculta nada.
export const accionPermitidaCaptura=(order,...nombres)=>!Array.isArray(order?.allowed_actions)||nombres.some(n=>order.allowed_actions.includes(n));
// Punto 42 (decisión de David, 2026-10-21): referencia a la original junto al folio. Con enlace solo si el servidor dice que se puede abrir.
export function referenciaRepeticionEncabezadoCaptura(origin){
 if(!origin)return null;
 if(origin.can_open===true&&origin.original_order_id)return{texto:`Repetición de ${origin.original_folio?`#${origin.original_folio}`:'la orden original'}`,orderId:origin.original_order_id};
 return{texto:'Repetición de la orden original',orderId:null};
}
