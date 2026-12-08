import{agruparMaterialesReposicion,clavePrecioReposicion}from '../../../../shared/captura-material-reposicion.mjs';
import {comprobarReferenciaEdicionPortalCaptura,registrarAceptacionEdicionPortalCaptura} from './captura-edicion-portal.js';
import {comprobarReferenciaNuevoPedidoPortal}from './captura-portal-cotizacion.js';
import {eventoOrden} from './ordenes.js';
import {comprobarReferenciaCotizacionCaptura} from './captura-cotizacion-referencia.js';
import {leerAutoridadPresupuestoCaptura} from './captura-presupuesto-policy.js';
import {leerAsientosComerciales} from './captura-asientos-comerciales.js';
import {ApiError} from '../security.js';
import {labScope,requireAny,audit,currentSettings} from '../comun.js';
import {requireSettingsCaptura} from './captura-configuracion.js';
import {customerContext,requireCustomerRead} from '../customer-access.js';
import {authorizeOrder} from '../order-access.js';
import {cotizarCaptura} from './captura-cotizacion.js';
import {cantidadesCobro} from '../../../../shared/captura-cobro.mjs';
import {longitudTexto} from '../../../../shared/captura-textos.mjs';
const fail=(code,status=409,message=code)=>{throw new ApiError(status,code,message);};
export const MOTIVO_COTIZACION_AUTOMATICA='Cotización automática';
const economy=auth=>labScope(auth,'ordenes.economia')||labScope(auth,'finanzas.leer');

export async function autorizarCotizacionCaptura(c,config,auth,{orderId,contextId,write=false}) {
 const resolved=await customerContext(c,auth,contextId,{lock:write});
 const order=(await c.query(`SELECT o.*,cu.kind AS customer_kind,h.requesting_dentist_id,h.customer_branch_id,a.frozen_at,a.current_quote_revision,a.review_status,a.published_at,a.discarded_at,a.cancelled_at
  FROM orders o JOIN customers cu ON(cu.laboratory_id,cu.id)=(o.laboratory_id,o.customer_id)
  JOIN order_header_versions h ON(h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision)
  JOIN order_admin a ON(a.laboratory_id,a.order_id)=(o.laboratory_id,o.id) WHERE o.laboratory_id=$1 AND o.id=$2 ${write?'FOR UPDATE OF o,a':''}`, [config.labId,orderId])).rows[0];
 if(!order)fail('NO_ENCONTRADO',404);
 // An economy permission never grants visibility into another author private draft.
 if(order.capture_schema==='captura-v1' && (order.discarded_at || (order.review_status==='borrador' && !order.published_at && order.captured_by!==auth.user_id)))fail('NO_ENCONTRADO',404);
 const model=requireCustomerRead(resolved,{...order,header:{requesting_dentist_id:order.requesting_dentist_id,customer_branch_id:order.customer_branch_id}});
 const budget=await leerAutoridadPresupuestoCaptura(c,config,{order,context:resolved.context,userId:auth.user_id,orderReadAllowed:resolved.context.permissions.includes('orders.read'),lock:write});
 if(budget.isBudget&&!['lab_staff','lab_admin','technician'].includes(resolved.context.kind)&&!budget.canViewBudget)fail('NO_AUTORIZADO',403);
 const kind=resolved.context.kind,lab=['lab_staff','lab_admin','technician'].includes(kind);
 if(lab){if(!economy(auth))fail('NO_AUTORIZADO',403);return {order,resolved,budget,portal:false};}
 if(!['independent_dentist','clinic_admin','clinic_staff','clinic_dentist'].includes(kind))fail('NO_AUTORIZADO',403);
 if(['clinic_admin','clinic_staff','clinic_dentist'].includes(kind)){
  const policy=(await c.query(`SELECT capture_confirmed_at,visibility FROM customer_portal_settings WHERE laboratory_id=$1 AND customer_id=$2 ${write?'FOR SHARE':''}`,[config.labId,order.customer_id])).rows[0];
  if(!policy?.capture_confirmed_at||!policy.visibility?.includes('ordenes'))fail('NO_AUTORIZADO',403);
 }
 // Global finance grants belong to the current LAB context only. R231 is a
 // read-only exception for an actual published budget, never permission to quote.
 const budgetRead=!write&&budget.isBudget&&budget.canReadAmounts;
 // Respuesta 27c (David 2026-10-22): con la casilla «Mis dentistas ven los precios» encendida el dentista y el personal de la clínica
 // leen la cotización de sus órdenes; cotizar o aceptar sigue siendo de la administración.
 const financialRole=['clinic_admin','independent_dentist'].includes(kind)||(!write&&['clinic_staff','clinic_dentist'].includes(kind)&&resolved.context.prices_visible===true),portal=financialRole&&authorizeOrder(resolved.context,'orders.economy.read',model).allowed;
 if(!portal&&!budgetRead)fail('NO_AUTORIZADO',403);
 return {order,resolved,budget,portal:true};
}
export async function construirEntradaCotizacionCaptura(c,config,orderId) {
 const order=(await c.query(`SELECT o.customer_id,h.requesting_dentist_id,cp.price_list_id AS customer_list
  FROM orders o JOIN order_header_versions h ON(h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision)
  LEFT JOIN customer_profiles cp ON(cp.laboratory_id,cp.customer_id)=(o.laboratory_id,o.customer_id)
  WHERE o.laboratory_id=$1 AND o.id=$2`,[config.labId,orderId])).rows[0];
 if(!order)fail('NO_ENCONTRADO',404);
 // C5 (David, 2026-11-10): sin descuento del dentista; ya no se exige su política para cotizar.
 const pricing=await requireSettingsCaptura(c,config,'comercial.precios');
 // CA-111: sin las reglas de precio vigentes no se cotiza ni se supone un valor (C1 quitó `precio_por_segmento`, que lo exigía).
 if(pricing.payload?.redondeo!=='ninguno'||typeof pricing.payload?.mostrar_iva_incluido!=='boolean')fail('CONFIGURACION_PENDIENTE',409);
 const defaultList=(await c.query('SELECT id FROM price_lists WHERE laboratory_id=$1 AND active AND is_default',[config.labId])).rows[0]?.id??null;
 // C1 (David, 2026-11-27): una sola lista de precios; los segmentos se borraron.
 const price=async(list,item,key)=>list?(await c.query(`SELECT price::text,revision::text,zero_declared,zero_reason FROM price_list_items
  WHERE laboratory_id=$1 AND price_list_id=$2 AND catalog_item_id=$3 AND price_key=$4 AND retired_at IS NULL`,[config.labId,list,item,key])).rows[0]??null:null;
 const works=(await c.query(`SELECT w.id,w.work_revision::text AS revision,ci.category AS tipo FROM works w JOIN work_versions v ON(v.laboratory_id,v.work_id,v.work_revision)=(w.laboratory_id,w.id,w.work_revision)
  JOIN catalog_items ci ON(ci.laboratory_id,ci.id)=(v.laboratory_id,v.catalog_item_id)
  WHERE w.laboratory_id=$1 AND w.order_id=$2 AND w.retired_at IS NULL ORDER BY w.position`,[config.labId,orderId])).rows;
 const prior=(await c.query(`SELECT p.*,p.quote_revision::text FROM order_price_lines p WHERE p.laboratory_id=$1 AND p.order_id=$2 AND p.quote_revision=(SELECT max(quote_revision) FROM order_quotes WHERE laboratory_id=$1 AND order_id=$2)`,[config.labId,orderId])).rows;
 const commercialRevision=(await c.query('SELECT revision::text FROM capture_commercial_state WHERE laboratory_id=$1 AND order_id=$2',[config.labId,orderId])).rows[0]?.revision??'0';
 const commercialLines=(await c.query('SELECT DISTINCT ON(work_line_key,line_kind,price_key) * FROM capture_commercial_versions WHERE laboratory_id=$1 AND order_id=$2 ORDER BY work_line_key,line_kind,price_key,revision DESC',[config.labId,orderId])).rows;
 const asientos=await leerAsientosComerciales(c,config,orderId);
 const preciosRubro=new Map(asientos.precios.map(p=>[`${p.work_line_key}:${p.line_kind}:${p.price_key}`,p.amount]));
 const repetition=(await c.query('SELECT *,discount_pct::text,settings_revision::text FROM order_repetitions WHERE laboratory_id=$1 AND order_id=$2',[config.labId,orderId])).rows[0]??null;
 const entries=[],metadata=new Map();
 let adicionalCfg;
 for(const work of works){
  const lines=(await c.query(`SELECT l.*,l.quantity::text,coalesce((SELECT jsonb_agg(to_jsonb(t)-'laboratory_id'-'work_id'-'work_revision'-'line_no') FROM work_line_teeth t
   WHERE(t.laboratory_id,t.work_id,t.work_revision,t.line_no)=(l.laboratory_id,l.work_id,l.work_revision,l.line_no)),'[]'::jsonb) AS teeth
   FROM work_lines l WHERE l.laboratory_id=$1 AND l.work_id=$2 AND l.work_revision=$3 ORDER BY l.line_no`,[config.labId,work.id,work.revision])).rows;
  if(!lines.length)fail('CONFIGURACION_PENDIENTE',409,'Faltan las líneas clínicas del trabajo.');
  const financial=[],included=[];
  const faltantes=[];
  // R-76 (decisión de David, 2026-10-21): la pieza por encima de las incluidas de la celda se cobra con el concepto «pieza adicional»
  // que el laboratorio elige en el ajuste captura.pieza_adicional (sin valor de fábrica). Sin él o inservible, queda como faltante explícito.
  const piezaAdicional=async()=>{
   if(adicionalCfg===undefined){
    const id=(await currentSettings(c,config,'captura.pieza_adicional'))?.payload?.concepto_id??null;
    const row=id?(await c.query(`SELECT i.current_version::text AS version FROM catalog_items i JOIN catalog_item_versions v ON(v.laboratory_id,v.item_id,v.version)=(i.laboratory_id,i.id,i.current_version)
     WHERE i.laboratory_id=$1 AND i.id=$2 AND v.enabled AND v.charge_unit='pieza'`,[config.labId,id])).rows[0]:null;
    adicionalCfg=row?{item:id,version:row.version}:null;
   }
   return adicionalCfg;
  };
  // R-76: los ganchos incluidos los declara la celda activa de la prótesis del trabajo; se reparten entre las líneas incluibles en orden.
  let claspsLeft;
  const ganchosIncluidos=async()=>{
   if(claspsLeft!==undefined)return claspsLeft;
   claspsLeft=0;
   for(const l of lines){
    const m=(await c.query('SELECT charge_unit FROM catalog_item_versions WHERE laboratory_id=$1 AND item_id=$2 AND version=$3',[config.labId,l.catalog_item_id,l.catalog_item_version])).rows[0];
    if(m?.charge_unit!=='celda')continue;
    const cl=(await c.query('SELECT active,included_clasps,all_clasps_included FROM removable_size_cells WHERE laboratory_id=$1 AND item_id=$2 AND version=$3 AND extension=$4 AND from_pieces=$5',
     [config.labId,l.catalog_item_id,l.catalog_item_version,l.cell_extension,l.cell_from_pieces])).rows[0];
    if(cl?.active)claspsLeft=cl.all_clasps_included?Infinity:cl.included_clasps??0;
    break;
   }
   return claspsLeft;
  };
  for(const line of lines){
   const defs=[{kind:'concepto',item:line.catalog_item_id,version:line.catalog_item_version},
    ...(line.material_item_id?[{kind:'material',item:line.material_item_id,version:line.material_item_version}]:[]),...agruparMaterialesReposicion(line.teeth)];
   for(const def of defs){
    const meta=(await c.query('SELECT v.*,v.version::text,(SELECT cv.enabled FROM catalog_items ci JOIN catalog_item_versions cv ON(cv.laboratory_id,cv.item_id,cv.version)=(ci.laboratory_id,ci.id,ci.current_version) WHERE ci.laboratory_id=v.laboratory_id AND ci.id=v.item_id) AS current_enabled FROM catalog_item_versions v WHERE v.laboratory_id=$1 AND v.item_id=$2 AND v.version=$3',[config.labId,def.item,def.version])).rows[0];
    if(!meta?.charge_unit)fail('CONFIGURACION_PENDIENTE');
    const cell=meta.charge_unit==='celda'?(await c.query(`SELECT * FROM removable_size_cells WHERE laboratory_id=$1 AND item_id=$2 AND version=$3 AND extension=$4 AND from_pieces=$5`,
     [config.labId,def.item,def.version,line.cell_extension,line.cell_from_pieces])).rows[0]:null;
    let includedClasps=null;
    if(meta.charge_unit==='gancho'){
     const marcados=new Set(line.teeth.filter(t=>t.role==='pilar_removible').map(t=>t.tooth)).size;
     includedClasps=0;
     if(meta.clasp_includable){includedClasps=Math.min(marcados,await ganchosIncluidos());claspsLeft-=includedClasps;}
    }
    if(!def.adicional&&def.kind==='concepto'&&cell?.active&&cell.charge_unit==='protesis'&&!cell.all_pieces_included){
     const sobran=new Set(line.teeth.filter(t=>t.role==='diente_repuesto').map(t=>t.tooth)).size-(cell.included_pieces??0);
     if(sobran>0){const adic=await piezaAdicional();
      if(adic)defs.push({kind:'concepto',item:adic.item,version:adic.version,adicional:true,cantidadFija:sobran});
      else faltantes.push({codigo:'PIEZA_ADICIONAL_SIN_CONCEPTO',work_line_key:line.line_key,cantidad:String(sobran)});}
    }
    let quantities;try{quantities=def.cantidadFija!=null?[{price_key:'unico',quantity:String(def.cantidadFija)}]:cantidadesCobro(def.replacement?{...line,teeth:def.teeth}:line,meta,{cell,includedClasps});}catch(e){throw new ApiError(422,e.code,e.message);}
    if(!quantities.length){included.push({concepto_id:def.item,concepto_revision:meta.version,unidad:meta.charge_unit,
      nombre:meta.display_name,work_line_key:line.line_key});continue;}
    for(const quantity of quantities){
     const priceLookupKey=quantity.price_key,key=def.replacement?clavePrecioReposicion(def.item):quantity.price_key,id=`${line.line_key}:${def.kind}:${key??'pendiente'}`;
     const [base,special]=await Promise.all([price(defaultList,def.item,priceLookupKey),price(order.customer_list,def.item,priceLookupKey)]);
     const selected=special??base;
     const entry={id,nombre:meta.display_name,concepto_id:def.item,concepto_revision:meta.version,material_id:def.replacement?def.item:line.material_item_id,celda_id:cell?.price_key??null,
      clase:meta.concept_class,unidad:cell?.active?cell.charge_unit:meta.charge_unit,
      clave_precio:key,cantidad:quantity.quantity,pending:quantity.pending??null,
      precio_lista:quantity.pending?null:base?.price??null,precio_especial:quantity.pending?null:special?.price??null,
      sin_cargo:selected?.zero_declared===true,motivo_sin_cargo:selected?.zero_reason??null,
      referencias:{lista_id:defaultList,lista_revision:base?.revision??null,precio_especial_revision:special?.revision??null}};
     const previous=prior.find(p=>p.work_line_key===line.line_key&&p.line_kind===def.kind&&p.price_key===key);
     if(meta.current_enabled===false && previous?.unit_price!=null && previous.source_metadata?.concepto_id===entry.concepto_id && (previous.source_metadata.material_id??null)===(entry.material_id??null) && (previous.source_metadata.celda_id??null)===(entry.celda_id??null)){
      // D5 (David, 2026-11-27): un precio histórico de segmento ya no existe; se descarta y la línea queda sin precio (se puede recotizar).
      if(['segmento','segmento_excepcion'].includes(previous.source_metadata.origen)){entry.precio_lista=null;entry.precio_especial=null;entry.sin_cargo=false;entry.motivo_sin_cargo=null;entry.precio_segmento_retirado=true;}
      else entry.precio_conservado={precio:previous.unit_price,origen:previous.source_metadata.origen,referencias:previous.source_metadata.origen_referencias,quote_revision:previous.quote_revision};}
     if(previous?.source_metadata?.descuento_aplicado){const source=previous.source_metadata;entry.descuento_heredado={pct:source.descuento_aplicado.pct,monto:source.descuento_aplicado.monto,motivo:source.descuento_aplicado.motivo,motivo_codigo:source.descuento_aplicado.motivo_codigo,motivo_etiqueta:source.descuento_aplicado.motivo_etiqueta,actor_id:source.descuento_aplicado.actor_id,revision:source.descuento_aplicado.revision,registrado_en:source.descuento_aplicado.registrado_en,objetivo:{id:source.id,concepto_id:source.concepto_id,material_id:source.material_id,celda_id:source.celda_id}};}
     if(previous?.source_metadata?.ajustes_aplicados?.length)entry.ajustes=previous.source_metadata.ajustes_aplicados.filter(a=>!a.cargo_id);
     const commercial=commercialLines.find(v=>v.work_line_key===line.line_key&&v.line_kind===def.kind&&v.price_key===key);
     if(commercial){delete entry.descuento_heredado;if(commercial.discount)entry.descuento_heredado={...commercial.discount,objetivo:commercial.identity};entry.ajustes=(commercial.adjustments??[]).filter(a=>!a.cargo_id);}
     const precioRubro=preciosRubro.get(id);if(precioRubro!=null)entry.precio_orden=precioRubro;
     if(repetition)entry.repeticion={trato:repetition.charge_treatment==='cobro_completo'?'completo':repetition.charge_treatment,pct:repetition.discount_pct,motivo:repetition.reason_text??repetition.reason_label,actor_id:repetition.created_by,revision:repetition.settings_revision,original_id:repetition.original_order_id};
     financial.push(entry);metadata.set(id,{work_id:work.id,work_revision:work.revision,work_line_key:line.line_key,
      catalog_item_id:def.item,catalog_item_version:meta.version,concept_inactive:meta.current_enabled===false,carried_from_quote_revision:entry.precio_conservado?.quote_revision??null,display_name:meta.display_name,line_kind:def.kind,
      material_for_line_key:def.kind==='material'?line.line_key:null,charge_unit:entry.unidad,price_key:key,
      teeth:line.teeth.map(t=>t.tooth),tooth_roles:line.teeth.map(t=>t.role),quantity:quantity.quantity});
    }
   }
  }
  entries.push({id:work.id,revision:work.revision,tipo:work.tipo,lineas:financial,incluidas:included,faltantes});
 }
 // David, 2026-12-07: el cargo manual es un renglón libre de la orden. Se suma al total como un ajuste «+» que el motor lleva en la
 // primera línea cotizable, solo porque la base exige total = suma de trabajos = suma de líneas. No es un cargo de esa línea: el usuario no la
 // elige y todo lo que lo muestra (leerCotizacionCaptura, montos) lo resta del renglón y del subtotal del trabajo y lo presenta aparte.
 // Se reconstruye en cada cotización, así sobrevive a la recotización automática.
 const ancla=entries.flatMap(w=>w.lineas)[0];
 if(asientos.cargos.length&&!ancla)fail('CARGO_SIN_RENGLON',409,'La orden ya no tiene renglones cotizables: quita el cargo manual para poder cotizarla.');
 if(ancla)ancla.ajustes=[...(ancla.ajustes??[]).filter(a=>!a.cargo_id),...asientos.cargos.map(g=>({monto:g.amount,signo:'mas',motivo:g.reason,actor_id:g.actor_id,registrado_en:g.at.toISOString(),cargo_id:g.entry_id}))];
 return {input:{politicas:{precios:{...pricing.payload,revision:pricing.revision},},
  cliente:{id:order.customer_id},dentista:{id:order.requesting_dentist_id},trabajos:entries},
  metadata,pricing,order,defaultList,commercialRevision,cargos:asientos.cargos};
}
export async function vistaPreviaCotizacionCaptura(c,config,orderId,{portal=false}={}){
 const built=await construirEntradaCotizacionCaptura(c,config,orderId);
 return{built,quote:await cotizarCaptura(c,built.input)};
}
export async function comprobarVigenciaCotizacionCaptura(c,config,{orderId,quoteRevision,complete=false}){
 const q=(await c.query(`SELECT *,total::text,quote_revision::text FROM order_quotes WHERE laboratory_id=$1 AND order_id=$2 AND quote_revision=$3`,[config.labId,orderId,quoteRevision])).rows[0];
 if(!q)fail('COTIZACION_REQUERIDA');
 if(!(await c.query('SELECT captura_cotizacion_vigente($1,$2,$3) AS valid',[config.labId,orderId,quoteRevision])).rows[0].valid)fail('COTIZACION_DESACTUALIZADA');
 if(complete&&(q.total==null||q.missing_count!==0))fail('ACEPTACION_INCOMPLETA');return q;
}
import {toCents,fmtCents,centsDeCargos} from './captura-dinero-centavos.js';
export async function leerCotizacionCaptura(c,config,{orderId,quoteRevision=null,portal=false}){
 const q=(await c.query(`SELECT q.*,q.quote_revision::text,q.total::text FROM order_quotes q WHERE q.laboratory_id=$1 AND q.order_id=$2
  AND($3::bigint IS NULL OR q.quote_revision=$3) ORDER BY q.quote_revision DESC LIMIT 1`,[config.labId,orderId,quoteRevision])).rows[0];
 if(!q)return null;
 const works=(await c.query(`SELECT *,work_revision::text,subtotal::text,total::text FROM order_quote_works WHERE laboratory_id=$1 AND order_id=$2 AND quote_revision=$3 ORDER BY work_id`,[config.labId,orderId,q.quote_revision])).rows;
 const lines=(await c.query(`SELECT *,quantity::text,unit_price::text,line_amount::text,gross_amount::text FROM order_price_lines
  WHERE laboratory_id=$1 AND order_id=$2 AND quote_revision=$3 ORDER BY line_no`,[config.labId,orderId,q.quote_revision])).rows;
 // Datos de lectura para el desglose (R-99, §10.15): tipo de cada trabajo y precio de lista congelado de cada línea.
 const tipos=(await c.query(`SELECT w.id,ci.category AS tipo FROM works w JOIN work_versions v ON(v.laboratory_id,v.work_id,v.work_revision)=(w.laboratory_id,w.id,w.work_revision)
  JOIN catalog_items ci ON(ci.laboratory_id,ci.id)=(v.laboratory_id,v.catalog_item_id) WHERE w.laboratory_id=$1 AND w.order_id=$2`,[config.labId,orderId])).rows;
 for(const work of works)work.work_type=tipos.find(t=>t.id===work.work_id)?.tipo??null;
 const modes=lines.length?(await c.query('SELECT item_id,version::text,material_mode FROM catalog_item_versions WHERE laboratory_id=$1 AND item_id=ANY($2::uuid[])',[config.labId,[...new Set(lines.map(l=>l.catalog_item_id).filter(Boolean))]])).rows:[];
 for(const line of lines){line.material_mode=modes.find(m=>m.item_id===line.catalog_item_id&&m.version===String(line.catalog_item_version))?.material_mode??null;}
 for(const line of lines){const ref=line.source_metadata?.origen_referencias;
  line.origin_list_price=ref?.precio_lista??null;}
 // El cargo manual de la orden no pertenece a ningún renglón: se resta de la línea que lo lleva y del subtotal de su trabajo, y se
 // devuelve aparte. `quote.total` conserva el total real de la orden.
 let cargosCents=0n;
 for(const line of lines){
  const c1=centsDeCargos(line.source_metadata?.ajustes_aplicados);line.cargo_manual_amount=fmtCents(c1);
  if(c1){cargosCents+=c1;for(const k of ['line_amount','adjustment_amount'])if(line[k]!=null)line[k]=fmtCents(toCents(line[k])-c1);
   if(portal){ // El motivo, quién y cuándo del cargo son internos: la clínica solo ve el monto.
    line.source_metadata={...line.source_metadata,ajustes_aplicados:(line.source_metadata?.ajustes_aplicados??[]).filter(a=>!a.cargo_id)};
    const resto=line.source_metadata.ajustes_aplicados[0];line.adjustment_reason=resto?.motivo??null;line.adjustment_by=resto?.actor_id??null;line.adjustment_at=resto?.registrado_en??null;}
   const work=works.find(w=>w.work_id===line.work_id);if(work){for(const k of ['subtotal','total'])if(work[k]!=null)work[k]=fmtCents(toCents(work[k])-c1);}}
 }
 // R-203: la etiqueta «Repetición de #folio · motivo · trato» se arma con lo congelado al crear la repetición.
 const link=(await c.query(`SELECT r.original_order_id,r.reason_label,r.charge_treatment,r.discount_pct::text AS discount_pct,a.folio AS original_folio
  FROM order_repetitions r LEFT JOIN order_admin a ON(a.laboratory_id,a.order_id)=(r.laboratory_id,r.original_order_id)
  WHERE r.laboratory_id=$1 AND r.order_id=$2`,[config.labId,orderId])).rows[0];
 const repetition=link?{original_order_id:link.original_order_id,original_folio:link.original_folio??null,reason_label:link.reason_label,charge_treatment:link.charge_treatment,discount_pct:link.discount_pct}:null;
 return{quote:q,works,lines,repetition,manual_charges_total:fmtCents(cargosCents)};
}
async function guardarCotizacionCapturaInterna(c,config,{orderId,auth,key,contextId,kind='guardada',reason=null,expectedRevision=null,compoundRepetition=false,compoundInitialAcceptance=false,compoundAutomatic=false,portalReference=null,referenceContext=null,newPortalQuote=false,editPortalQuote=false,acceptedReferenceHash=null,preparedQuote=null}) {
 let allowed;
 if(compoundRepetition){
  requireAny(auth,'ordenes.crear');
  const relation=(await c.query("SELECT 1 FROM order_repetitions r JOIN operations op ON(op.laboratory_id,op.actor_id,op.operation_id)=(r.laboratory_id,r.created_by,r.operation_id) WHERE r.laboratory_id=$1 AND r.order_id=$2 AND r.created_by=$3 AND r.context_id=$4 AND r.operation_id=$5 AND op.command='crearRepeticionCaptura' AND op.status IS NULL",[config.labId,orderId,auth.user_id,contextId,key])).rowCount;
  if(!relation)fail('NO_AUTORIZADO',403);
  const {leerOrdenCaptura}=await import('./captura-ordenes.js');const order=await leerOrdenCaptura(c,config,auth,orderId,contextId,{lock:true});allowed={order,portal:false};
 }else if(compoundAutomatic){
  // Costura cerrada de la cotización automática (David, 2026-12-07): solo el servidor la activa, nunca el cuerpo HTTP. Basta ver la
  // orden con un contexto propio; el disparador de BD exige además la operación reservada del actor sobre esta orden.
  const {leerOrdenCaptura}=await import('./captura-ordenes.js');
  allowed={order:await leerOrdenCaptura(c,config,auth,orderId,contextId,{lock:true}),portal:false};
  kind='guardada';reason=MOTIVO_COTIZACION_AUTOMATICA;
 }else if(compoundInitialAcceptance){
  requireAny(auth,'ordenes.revisar');
  const relation=(await c.query(`SELECT 1 FROM operations op JOIN order_contexts ctx
   ON(ctx.laboratory_id,ctx.id,ctx.user_id)=(op.laboratory_id,op.context_id,op.actor_id)
   JOIN orders ord ON(ord.laboratory_id,ord.id)=(op.laboratory_id,op.order_id)
   JOIN order_admin adm ON(adm.laboratory_id,adm.order_id)=(ord.laboratory_id,ord.id)
   WHERE op.laboratory_id=$1 AND op.actor_id=$2 AND op.operation_id=$3
    AND op.order_id=$4 AND op.context_id=$5 AND op.command='cotizarAltaAceptacionCaptura'
    AND op.status IS NULL AND ctx.active AND ctx.kind IN('lab_staff','lab_admin','technician')
    AND (ctx.customer_id=ord.customer_id OR (ctx.kind='lab_staff' AND ctx.capture_duty='reception' AND ctx.customer_id IS NULL))
    AND ord.capture_schema='captura-v1'
    AND ord.captured_by=$2 AND ord.submitted_at IS NULL AND adm.review_status='borrador'
    AND adm.published_at IS NULL AND adm.discarded_at IS NULL`,
   [config.labId,auth.user_id,key,orderId,contextId])).rowCount;
  if(!relation)fail('NO_AUTORIZADO',403);
  const {leerOrdenCaptura}=await import('./captura-ordenes.js');
  const order=await leerOrdenCaptura(c,config,auth,orderId,contextId,{lock:true});
  allowed={order,portal:false};
 }else allowed=await autorizarCotizacionCaptura(c,config,auth,{orderId,contextId,write:true});
 if(portalReference||newPortalQuote||editPortalQuote){
  const context=allowed.resolved?.context;
  if(!context||!['clinic_admin','independent_dentist'].includes(context.kind)||!context.permissions.includes('orders.economy.read'))fail('NO_AUTORIZADO',403);
  allowed.portal=true;
 }
 const a=(await c.query('SELECT * FROM order_admin WHERE laboratory_id=$1 AND order_id=$2 FOR UPDATE',[config.labId,orderId])).rows[0];
 if(a.frozen_at)fail('PRECIO_CONGELADO');if(a.cancelled_at||a.delivered_at)fail('ORDEN_CERRADA');
 if(expectedRevision!=null&&String(a.revision)!==String(expectedRevision))fail('REVISION_CAMBIO');
 if(allowed.portal)kind='aceptada_portal';else if(!['guardada','recotizacion'].includes(kind))fail('DATOS_INVALIDOS',422);
 const {built,quote}=preparedQuote??await vistaPreviaCotizacionCaptura(c,config,orderId,{portal:allowed.portal});
 if(allowed.portal){
  if(!referenceContext||!portalReference&&!acceptedReferenceHash)fail('COTIZACION_REQUERIDA');
  if(editPortalQuote)await comprobarReferenciaEdicionPortalCaptura(c,config,{auth,orderId,contextId,reference:portalReference,sourceRevision:referenceContext.sourceRevision,body:referenceContext.body,mapping:referenceContext.mapping,built,quote});
  else if(newPortalQuote)await comprobarReferenciaNuevoPedidoPortal(c,config,{auth,contextId,reference:portalReference,acceptedReferenceHash,body:referenceContext.body,mapping:referenceContext.mapping,built,quote});
  else await comprobarReferenciaCotizacionCaptura(c,config,{auth,orderId,contextId,reference:portalReference,sourceRevision:referenceContext.sourceRevision,body:referenceContext.body,mapping:referenceContext.mapping,built,quote});
 }
 const previous=(await c.query(`SELECT quote_revision::text,total::text FROM order_quotes WHERE laboratory_id=$1 AND order_id=$2 ORDER BY quote_revision DESC LIMIT 1`,[config.labId,orderId])).rows[0];
 if(kind!=='aceptada_portal'&&(kind==='recotizacion'||previous&&previous.total!==quote.total)){
  if(typeof reason!=='string'||!reason.trim())fail('MOTIVO_REQUERIDO',422);
  const actual=longitudTexto(reason);
  if(actual>500)fail('TEXTO_DEMASIADO_LARGO',400,`El motivo admite hasta 500 caracteres; lleva ${actual}.`);
 }
 const rev=(await c.query('SELECT (coalesce(max(quote_revision),0)+1)::text AS rev FROM order_quotes WHERE laboratory_id=$1 AND order_id=$2',[config.labId,orderId])).rows[0].rev;
 await c.query(`INSERT INTO order_quotes(laboratory_id,order_id,quote_revision,kind,base_order_revision,priced_customer_id,priced_dentist_id,
  default_price_list_id,customer_price_list_id,
  pricing_settings_revision,total,missing_count,reason,created_by,context_id,operation_id,
  accepted_by,accepted_context_id,accepted_at,commercial_revision)
  VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,
   CASE WHEN $4='aceptada_portal' THEN clock_timestamp() ELSE NULL END,$19)`,
  [config.labId,orderId,rev,kind,String(allowed.order.revision),built.order.customer_id,built.order.requesting_dentist_id,
   built.defaultList,built.order.customer_list,built.pricing.revision,
   quote.total,quote.pendientes.length,reason?.trim()||null,auth.user_id,contextId,key,
   kind==='aceptada_portal'?auth.user_id:null,kind==='aceptada_portal'?contextId:null,built.commercialRevision]);
 let n=0;const mainNumbers=new Map();
 for(const work of quote.trabajos){
  const original=built.input.trabajos.find(w=>w.id===work.id);
  await c.query(`INSERT INTO order_quote_works(laboratory_id,order_id,quote_revision,work_id,work_revision,subtotal,
   total,included_annotations) VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,
   [config.labId,orderId,rev,work.id,original.revision,work.subtotal,work.total,JSON.stringify(work.incluidas??[])]);
  for(const line of work.lineas){
   const metadata=built.metadata.get(line.id);n++;
   if(metadata.line_kind==='concepto'&&!mainNumbers.has(metadata.work_line_key))mainNumbers.set(metadata.work_line_key,n);
   const status=line.neto==null?'sin_precio':line.sin_cargo?'sin_cargo':'con_precio';
   const origins={'lista':'lista','especial':'especial','orden':'orden'};
   await c.query(`INSERT INTO order_price_lines(laboratory_id,order_id,quote_revision,line_no,work_id,work_revision,
    catalog_item_id,catalog_item_version,quantity,unit_price,line_amount,work_line_key,line_kind,material_for_line_no,price_key,
    display_name,charge_unit,teeth,tooth_roles,price_status,price_origin,price_list_id,list_unit_price,gross_amount,
    repetition_adjustment_amount,line_discount_amount,adjustment_amount,source_metadata,carried_from_quote_revision,concept_inactive,line_discount_pct,line_discount_reason,line_discount_by,line_discount_at,
    line_discount_reason_code,adjustment_reason,adjustment_by,adjustment_at)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,
     -($25::numeric),$26,$27,$28,$29,$30,$31,$32,$33,$34,$35,$36,$37,$38)`,
    [config.labId,orderId,rev,n,work.id,original.revision,metadata.catalog_item_id,metadata.catalog_item_version,
     metadata.quantity,line.precio_unitario,line.neto,metadata.work_line_key,metadata.line_kind,
     metadata.line_kind==='material'?mainNumbers.get(metadata.work_line_key)??null:null,metadata.price_key,metadata.display_name,
     metadata.charge_unit,metadata.teeth,metadata.tooth_roles,status,origins[line.origen]??null,
     line.origen_referencias.lista_id,line.origen_referencias.precio_lista,line.importe,line.trato_repeticion,
     line.descuento,line.ajuste,JSON.stringify(line),metadata.carried_from_quote_revision,metadata.concept_inactive,line.descuento_aplicado?.pct??null,line.descuento_aplicado?.motivo??null,line.descuento_aplicado?.actor_id??null,line.descuento_aplicado?.registrado_en??null,
     line.descuento_aplicado?.motivo_codigo??null,line.ajustes_aplicados?.[0]?.motivo??null,line.ajustes_aplicados?.[0]?.actor_id??null,line.ajustes_aplicados?.[0]?.registrado_en??null]);
  }
 }
 await c.query(`UPDATE order_admin SET current_quote_revision=$3,amount=$4,amount_source=CASE WHEN $4::numeric IS NULL THEN NULL ELSE 'cotizacion' END,revision=revision+1
  WHERE laboratory_id=$1 AND order_id=$2`,[config.labId,orderId,rev,quote.total]);
 await audit(c,config,{actor:auth.user_id,operation:key,module:'ordenes',entity:'orden',entityId:orderId,
  action:'cotizacion_guardada',data:{quote_revision:rev,kind,reason:reason?.trim()??null}});
 if(kind==='aceptada_portal')await eventoOrden(c,config,{orderId,actor:auth.user_id,type:'cotizacion_aceptada_portal',title:'Cotización aceptada al guardar',data:{quote_revision:rev,accepted_context_id:contextId}});
 else if(kind==='recotizacion'||previous&&previous.total!==quote.total)await eventoOrden(c,config,{orderId,actor:auth.user_id,type:'orden_recotizada',title:'Orden recotizada',data:{quote_revision:rev,previous_quote_revision:previous?.quote_revision??null}});
 // Events carry references only. Economic differences must be projected after ordinary current authority.
 await c.query('SET CONSTRAINTS capture_quote_total,capture_quote_work_total,capture_quote_line_total IMMEDIATE');
 return {quote_revision:rev,total:quote.total,estado:quote.estado};
}
export async function guardarCotizacionCaptura(c,config,args) {
 try{return await guardarCotizacionCapturaInterna(c,config,args);}catch(e){
  if(e.code==='22003')fail('DATOS_INVALIDOS',422,'El resultado excede numeric(14,2).');
  if(e.code==='P0001'){
   const code=e.message.split(':')[0];
   if(['PRECIO_CONGELADO','ORDEN_CERRADA','REVISION_CAMBIO','COTIZACION_DESACTUALIZADA','ACEPTACION_INCOMPLETA'].includes(code))fail(code);
   if(code==='NO_AUTORIZADO')fail(code,403);
   if(['COTIZACION_TOTAL_INVALIDO','COTIZACION_TRABAJO_INVALIDO','MATERIAL_SIN_LINEA_PRINCIPAL'].includes(code))fail(code,422);
  }throw e;
 }
}
// R-113 (David, 2026-12-07): el sistema guarda la cotización de la orden solo, sin que el actor vea ni pida importes. No toca una orden
// congelada, cancelada, entregada ni en producción (R-117); si la cotización vigente ya corresponde a la orden (incluida la
// `aceptada_portal` de la clínica, R-233) no escribe nada. Devuelve la revisión vigente y si creó una nueva.
// Quien no ve importes (ni ordenes.economia ni finanzas.leer) no recibe cifras en un error del cálculo: DESCUENTO_MAYOR_QUE_LINEA lleva importe,
// trato y ajuste en su mensaje. Devuelve el error sin cifras, o null si el actor sí ve importes o el error no es del cálculo.
export function errorCotizacionSinCifras(e,auth){
 if(!(e instanceof ApiError)||e.status!==422||economy(auth))return null;
 return new ApiError(422,e.code,'No se pudo cotizar la orden: hay un precio que no se puede aplicar. Avisa al laboratorio.');
}
export async function cotizarAutomaticaCaptura(c,config,{orderId,auth,key,contextId,exigirConfiguracion=false}){
 const a=(await c.query(`SELECT a.current_quote_revision::text AS current,a.frozen_at,a.cancelled_at,a.delivered_at,a.discarded_at,a.revision::text,
  EXISTS(SELECT 1 FROM production_units u WHERE u.laboratory_id=a.laboratory_id AND u.order_id=a.order_id) AS en_produccion
  FROM order_admin a WHERE a.laboratory_id=$1 AND a.order_id=$2 FOR UPDATE`,[config.labId,orderId])).rows[0];
 if(!a)fail('NO_ENCONTRADO',404);
 if(a.frozen_at||a.cancelled_at||a.delivered_at||a.discarded_at||a.en_produccion)return{quote_revision:a.current,creada:false,omitida:'ORDEN_NO_COTIZABLE'};
 if(a.current&&(await c.query('SELECT captura_cotizacion_vigente($1,$2,$3) AS valid',[config.labId,orderId,a.current])).rows[0].valid)return{quote_revision:a.current,creada:false};
 await c.query('SAVEPOINT cotizacion_automatica');
 try{
  const saved=await guardarCotizacionCaptura(c,config,{orderId,auth,key,contextId,expectedRevision:a.revision,compoundAutomatic:true});
  await c.query('RELEASE SAVEPOINT cotizacion_automatica');
  return{quote_revision:saved.quote_revision,creada:true,total:saved.total};
 }catch(e){
  // Sin las reglas de precio no se cotiza ni se supone un valor (CA-111): el envío o la edición siguen; aceptar sí lo exige.
  // Quien no ve importes no recibe cifras en un error del cálculo (p. ej. DESCUENTO_MAYOR_QUE_LINEA lleva importe, trato y ajuste).
  const sinCifras=errorCotizacionSinCifras(e,auth);
  if(sinCifras){await c.query('ROLLBACK TO SAVEPOINT cotizacion_automatica');await c.query('RELEASE SAVEPOINT cotizacion_automatica');throw sinCifras;}
  if(!exigirConfiguracion&&e instanceof ApiError&&e.code==='CONFIGURACION_PENDIENTE'){
   await c.query('ROLLBACK TO SAVEPOINT cotizacion_automatica');await c.query('RELEASE SAVEPOINT cotizacion_automatica');
   return{quote_revision:a.current,creada:false,omitida:'CONFIGURACION_PENDIENTE'};
  }
  throw e;
 }
}
export async function guardarCotizacionRepeticionCaptura(c,config,args){return guardarCotizacionCapturaInterna(c,config,{...args,compoundRepetition:true});}
export async function congelarCotizacionCaptura(c,config,{orderId,auth,quoteRevision,key}) {
 requireAny(auth,'ordenes.revisar');
 const a=(await c.query('SELECT * FROM order_admin WHERE laboratory_id=$1 AND order_id=$2 FOR UPDATE',[config.labId,orderId])).rows[0];
 if(!a)fail('NO_ENCONTRADO',404);
 if(a.frozen_at)return{quote_revision:String(a.frozen_quote_revision),total:a.amount};
 if(a.review_status!=='revisada_conforme')fail('REVISION_PENDIENTE');
 const current=quoteRevision??a.current_quote_revision;
 const quote=await comprobarVigenciaCotizacionCaptura(c,config,{orderId,quoteRevision:current,complete:true});
 await c.query(`UPDATE order_admin SET frozen_at=clock_timestamp(),frozen_by=$3,frozen_quote_revision=$4,
  amount=$5,amount_source='cotizacion',revision=revision+1 WHERE laboratory_id=$1 AND order_id=$2`,[config.labId,orderId,auth.user_id,current,quote.total]);
 await c.query('SELECT captura_congelar_trabajos($1,$2,$3,$4,$5)',[config.labId,orderId,auth.user_id,key,current]);
 // El comando de incorporación autorizado debe crear el cargo y las UP en esta MISMA transacción.
 return{quote_revision:String(current),total:quote.total};
}

export async function guardarCotizacionPortalReferenciadaCaptura(c,config,{auth,key,orderId,contextId,reference,sourceRevision,body,mapping}){
 const operation=(await c.query("SELECT 1 FROM operations WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3 AND command='convertirPresupuestoCaptura' AND status IS NULL",[config.labId,auth.user_id,key])).rowCount;
 if(!operation)fail('NO_AUTORIZADO',403);
 const revision=(await c.query('SELECT revision::text FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[config.labId,orderId])).rows[0]?.revision;
 return guardarCotizacionCaptura(c,config,{auth,key,orderId,contextId,expectedRevision:revision,portalReference:reference,referenceContext:{sourceRevision,body,mapping}});
}

// Closed server seam for R233 native initial draft/send. No caller-provided amounts.
export async function guardarCotizacionNuevoPedidoPortalCaptura(c,config,{auth,key,orderId,contextId,reference,body,mapping,acceptedReferenceHash=null,preparedQuote=null}){
 const op=(await c.query("SELECT 1 FROM operations WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3 AND command IN('guardarBorradorCaptura','enviarBorradorCaptura')AND status IS NULL AND context_id=$4 AND customer_id=$5 AND capture_schema='captura-v1'",[config.labId,auth.user_id,key,contextId,body.customer_id])).rowCount;
 if(!op)fail('NO_AUTORIZADO',403);
 const revision=(await c.query('SELECT revision::text FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[config.labId,orderId])).rows[0]?.revision;
 return guardarCotizacionCaptura(c,config,{auth,key,orderId,contextId,expectedRevision:revision,portalReference:reference,newPortalQuote:true,acceptedReferenceHash,preparedQuote,referenceContext:{body,mapping}});
}

// Server-only R173: only the current native edit operation can accept this preview.
export async function guardarCotizacionEdicionPortalCaptura(c,config,{auth,key,orderId,contextId,reference,sourceRevision,body,mapping}){
 const op=(await c.query("SELECT 1 FROM operations WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3 AND command='editarCapturaOrden' AND status IS NULL AND order_id=$4 AND context_id=$5 AND capture_schema='captura-v1'",[config.labId,auth.user_id,key,orderId,contextId])).rowCount;
 if(!op)fail('NO_AUTORIZADO',403);
 const revision=(await c.query('SELECT revision::text FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[config.labId,orderId])).rows[0]?.revision;
 const result=await guardarCotizacionCaptura(c,config,{auth,key,orderId,contextId,expectedRevision:revision,portalReference:reference,editPortalQuote:true,referenceContext:{sourceRevision,body,mapping}});
 await registrarAceptacionEdicionPortalCaptura(c,config,{auth,key,orderId,contextId,reference,sourceRevision,body,mapping,quoteRevision:result.quote_revision});
 return result;
}
