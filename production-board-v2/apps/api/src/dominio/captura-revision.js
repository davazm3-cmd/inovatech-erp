import {exigirSolicitudesCompatiblesActualizacion} from './captura-aceptacion-gate.js';
import {exigirElementoCaptura} from './captura-elementos.js';
import {problemasBarraCaptura} from './captura-barras.js';
import {TEXTO_ELEMENTO_REQUERIDO_ACEPTACION} from '../../../../shared/captura-textos-elementos.mjs';
import {randomUUID} from 'node:crypto';
import {ApiError} from '../security.js';
import {requireAny,labToday,audit,labScope,marcarLeidoParaTodos} from '../comun.js';
import {requireSettingsCaptura} from './captura-configuracion.js';
import {textoPreciosFaltantes,textoPrecioCeroSinDeclarar} from '../../../../shared/captura-textos-cotizacion.mjs';
import {mensajePrecioPapelPendiente} from '../../../../shared/captura-cobro.mjs';
import {customerContext} from '../customer-access.js';
import {leerOrdenCaptura} from './captura-ordenes.js';
import {cotizarAutomaticaCaptura,construirEntradaCotizacionCaptura} from './captura-cotizacion-registro.js';
import {comprobarVigenciaCotizacionCaptura} from './captura-cotizacion-registro.js';
import {cargarCatalogoOdontograma,validarCapturaOdontograma} from './captura-odontograma.js';
import {proponerFechasCaptura} from './captura-fechas.js';
import {validarCompromisoCaptura,fechaCompromisoOrdenCaptura} from '../../../../shared/captura-fechas.mjs';
import {comprobarDuplicadosCaptura} from './captura-duplicados.js';
import {demandSnapshot} from '../inventory.js';
import {almacenPredeterminado} from '../almacen.js';
import {porDecidir} from './ingreso-neto.js';
import {eventoOrden} from './ordenes.js';
import {avisarCambioCaptura} from './captura-avisos-cambio.js';
import {fechaDiaTexto} from '../../../../shared/fechas-texto.js';
const fail=(code,status=409,message=code)=>{throw new ApiError(status,code,message);};
const PREFIJO_CELDA={unilateral:'U',bilateral:'B',sin_separar:'S'};
// R-75 / V-155: la celda se nombra como el laboratorio la configura, por extensión y rango de piezas («U 4–7», «B 1–3», «B 8 o más»).
export const etiquetaCeldaRemovible=(extension,desde,hasta)=>`${PREFIJO_CELDA[extension]??extension} ${hasta==null?`${desde} o más`:desde===hasta?desde:`${desde}–${hasta}`}`;
export const mensajeCeldaInactiva=(n,celda)=>`La prótesis ${n} no tiene precio: la celda ${celda} está inactiva.`;
export async function contextoRevisionCaptura(c,config,auth,{orderId,contextId,expectedRevision,expectedOrderRevision}){
 requireAny(auth,'ordenes.revisar');const resolved=await customerContext(c,auth,contextId,{lock:true});
 if(resolved.context.kind!=='lab_staff')fail('NO_AUTORIZADO',403);
 const dto=await leerOrdenCaptura(c,config,auth,orderId,contextId,{lock:true});
 if(dto.cycle.cancelled_at||dto.cycle.delivered_at)fail('ORDEN_CERRADA');
 if(dto.admin_revision!==expectedRevision)fail('REVISION_CAMBIO');
 if(dto.revision!==expectedOrderRevision)fail('REVISION_CAMBIO');
 if(dto.cycle.approved_at)fail('YA_APROBADA');
 if(dto.cycle.review_status!=='en_revision')fail('TRANSICION_INVALIDA');
 return {dto,resolved};
}
// V-252 · COTIZACION_DESACTUALIZADA (R-113, DEC-CAP-76): nombra lo que cambió con las palabras de R-113 (la versión de un
// trabajo, el cliente, el dentista solicitante). Una causa que R-113 no nombra queda como «lo que cotiza».
async function queCambioDeLaCotizacion(c,config,{orderId,quoteRevision}){
 const row=(await c.query(`SELECT q.priced_customer_id IS DISTINCT FROM o.customer_id AS cliente,q.priced_dentist_id IS DISTINCT FROM h.requesting_dentist_id AS dentista,
  EXISTS(SELECT 1 FROM works w LEFT JOIN order_quote_works qw ON(qw.laboratory_id,qw.order_id,qw.work_id,qw.quote_revision)=(w.laboratory_id,w.order_id,w.id,q.quote_revision)
   WHERE w.laboratory_id=q.laboratory_id AND w.order_id=q.order_id AND w.retired_at IS NULL AND(qw.work_id IS NULL OR qw.work_revision IS DISTINCT FROM w.work_revision))
  OR EXISTS(SELECT 1 FROM order_quote_works qw LEFT JOIN works w ON(w.laboratory_id,w.order_id,w.id)=(qw.laboratory_id,qw.order_id,qw.work_id)
   WHERE qw.laboratory_id=q.laboratory_id AND qw.order_id=q.order_id AND qw.quote_revision=q.quote_revision AND(w.id IS NULL OR w.retired_at IS NOT NULL)) AS trabajo
  FROM order_quotes q JOIN orders o ON(o.laboratory_id,o.id)=(q.laboratory_id,q.order_id)
  JOIN order_header_versions h ON(h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision)
  WHERE q.laboratory_id=$1 AND q.order_id=$2 AND q.quote_revision=$3`,[config.labId,orderId,quoteRevision])).rows[0];
 const que=[];
 if(row?.trabajo)que.push('la versión de un trabajo');
 if(row?.cliente)que.push('el cliente');
 if(row?.dentista)que.push('el dentista solicitante');
 return que.length?que.join(', '):'lo que cotiza';
}
export const textoCotizacionDesactualizada=({que,economia})=>`La cotización guardada ya no corresponde a la orden: cambió ${que}. ${economia?'Guarda la cotización otra vez.':'Pide a quien ve importes que la guarde otra vez.'}`;
// V-080, V-081 y V-092: nombra los conceptos sin precio de la cotización (R-102, R-103, R-67, R-20). Devuelve los renglones
// {code,message}: un V-092 por cada papel de puente sin precio, un V-081 por cada concepto con precio $0 sin declarar «sin
// cargo» y un solo V-080 con los demás; con la economía a quien la ve, sin ella a quien no.
async function preciosPendientesV080(c,config,auth,{orderId,quoteRevision}){
 const rows=(await c.query("SELECT display_name,price_key,coalesce((source_metadata->>'precio_cero_sin_declarar')::boolean,false) AS cero FROM order_price_lines WHERE laboratory_id=$1 AND order_id=$2 AND quote_revision=$3 AND price_status='sin_precio' ORDER BY line_no",[config.labId,orderId,quoteRevision])).rows.filter(r=>r.display_name);
 const out=[],visto=new Set(),resto=[];
 for(const r of rows){
  const papel=r.price_key==='pilar_puente'||r.price_key==='pontico',k=`${papel?'p':r.cero?'c':'r'}|${r.display_name}|${papel?r.price_key:''}`;
  if(visto.has(k))continue;visto.add(k);
  if(papel)out.push({code:'PRECIOS_PENDIENTES',message:mensajePrecioPapelPendiente(r.display_name,r.price_key)});
  else if(r.cero)out.push({code:'PRECIOS_PENDIENTES',message:textoPrecioCeroSinDeclarar({concepto:r.display_name})});
  else resto.push(r.display_name);
 }
 const unique=[...new Set(resto)];
 if(unique.length)out.push({code:'ACEPTACION_INCOMPLETA',message:textoPreciosFaltantes({conceptos:unique,n:unique.length,economia:labScope(auth,'ordenes.economia')||labScope(auth,'finanzas.leer')})});
 return out;
}
// R-171 / V-252: la solicitud de cambio abierta figura entre los faltantes («SOLICITUD_ABIERTA»), con quién y cuándo.
async function solicitudAbiertaFaltante(c,config,orderId){
 const row=(await c.query(`SELECT u.display_name,((r.requested_at AT TIME ZONE $3)::date)::text AS fecha FROM order_change_requests r LEFT JOIN users u ON(u.laboratory_id,u.id)=(r.laboratory_id,r.requested_by)
  WHERE r.laboratory_id=$1 AND r.order_id=$2 AND r.status='abierta' ORDER BY r.requested_at,r.id LIMIT 1`,[config.labId,orderId,config.laboratoryTimezone])).rows[0];
 return row?`Hay una solicitud de cambio abierta de ${row.display_name??'la clínica'}, del ${fechaDiaTexto(row.fecha)}. Respóndela antes de aceptar.`:null;
}
// soloFaltantes: no lanza ACEPTACION_INCOMPLETA ni DUPLICADO; devuelve la lista completa (la misma que usa aceptar) para la vista de revisión (R-168, §10.21).
export async function comprobarAceptacionCaptura(c,config,auth,{dto,contextId,quoteRevision,commitments,reconciliationKey=null,soloFaltantes=false}){
 if(reconciliationKey!==null)await exigirSolicitudesCompatiblesActualizacion(c,config,auth,{orderId:dto.order_id,contextId,revision:dto.revision,key:reconciliationKey});
 const missing=[],add=(code,message)=>missing.push({code,message}),today=await labToday(c,config);
 if(reconciliationKey===null){const abierta=await solicitudAbiertaFaltante(c,config,dto.order_id);if(abierta)add('SOLICITUD_ABIERTA',abierta);}
 const quote=await comprobarVigenciaCotizacionCaptura(c,config,{orderId:dto.order_id,quoteRevision,complete:true}).catch(e=>{
  if(e.code==='ACEPTACION_INCOMPLETA'){return preciosPendientesV080(c,config,auth,{orderId:dto.order_id,quoteRevision}).then(filas=>{
   for(const f of filas)add(f.code,f.message);
   if(!filas.length)add(e.code,e.message);return null;});}
  if(soloFaltantes&&e.code==='COTIZACION_REQUERIDA'){// R-113: aceptar la cotiza sola; sin cotización guardada no es un faltante, salvo que falten las reglas de precio.
   return construirEntradaCotizacionCaptura(c,config,dto.order_id).then(()=>null,err=>{
    if(err.code==='CONFIGURACION_PENDIENTE'){add(err.code,err.message===err.code?'Faltan las reglas de precio del laboratorio: no se puede cotizar la orden.':err.message);return null;}
    throw err;});}
  if(e.code==='COTIZACION_DESACTUALIZADA'){return queCambioDeLaCotizacion(c,config,{orderId:dto.order_id,quoteRevision}).then(que=>{add(e.code,textoCotizacionDesactualizada({que,economia:Boolean(labScope(auth,'ordenes.economia')||labScope(auth,'finanzas.leer'))}));return null;});}
  if(e.code==='NO_ENCONTRADO'){add('PRECIOS_PENDIENTES',e.message);return null;}throw e;});
 const pointer=(await c.query('SELECT current_quote_revision::text FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[config.labId,dto.order_id])).rows[0];
 if(pointer.current_quote_revision!==quoteRevision)add('COTIZACION_DESACTUALIZADA','La cotización revisada no es la cotización actual.');
 if(!(await c.query('SELECT 1 FROM customer_dentists cd JOIN dentists d ON(d.laboratory_id,d.id)=(cd.laboratory_id,cd.dentist_id) WHERE cd.laboratory_id=$1 AND cd.customer_id=$2 AND cd.dentist_id=$3 AND cd.active AND d.active',[config.labId,dto.customer_id,dto.header.requesting_dentist_id])).rowCount)add('DENTISTA_NO_ACTIVO','El dentista debe seguir vinculado y activo.');
 const sent=(await c.query(`SELECT EXISTS(SELECT 1 FROM order_sent_items s LEFT JOIN tech_catalog_items t
  ON(t.laboratory_id,t.catalog_key,t.code)=(s.laboratory_id,s.item_catalog,s.item_code)
  WHERE s.laboratory_id=$1 AND s.order_id=$2 AND s.header_revision=$3 AND(s.kind='otro' OR EXISTS(SELECT 1 FROM unnest($4::text[]) AS p(category) WHERE t.attributes->'tipos_trabajo' ? p.category)))
  OR EXISTS(SELECT 1 FROM order_scan_links l WHERE l.laboratory_id=$1 AND l.order_id=$2 AND l.withdrawn_at IS NULL
   AND NOT EXISTS(SELECT 1 FROM order_scan_links n WHERE n.laboratory_id=l.laboratory_id AND n.replaces_link_id=l.id))
  OR EXISTS(SELECT 1 FROM attachments a LEFT JOIN LATERAL(SELECT kind FROM attachment_withdrawals w WHERE w.laboratory_id=a.laboratory_id AND w.attachment_id=a.id ORDER BY seq DESC LIMIT 1)last ON true
   WHERE a.laboratory_id=$1 AND a.entity='orden' AND a.entity_id=$2 AND a.category='escaneo' AND NOT coalesce(last.kind='retiro',a.withdrawn_at IS NOT NULL)) AS valid`,
  [config.labId,dto.order_id,dto.header_revision,dto.works.map(w=>w.category)])).rows[0].valid;
 if(!sent)try{await exigirElementoCaptura(c,config,{orderId:dto.order_id,auth,contextId});}catch(e){if(e.code==='ELEMENTO_REQUERIDO')add(e.code,TEXTO_ELEMENTO_REQUERIDO_ACEPTACION);else throw e;}
 for(const f of problemasBarraCaptura(dto))add(f.codigo,f.mensaje); // BAR-11
 const supplied=new Map(commitments.map(x=>[x.work_id,x]));
 if(supplied.size!==commitments.length||supplied.size!==dto.works.length||dto.works.some(w=>!supplied.has(w.work_id)))add('COMPROMISOS_INCOMPLETOS','Fija la fecha compromiso de cada trabajo vigente.');
 const clinical={dentition:dto.header.dentition,tooth_states:dto.tooth_states,works:dto.works.map(w=>({id:w.work_id,revision:w.work_revision,catalog_item_id:w.catalog_item_id,catalog_item_version:w.catalog_item_version,lines:w.lines}))};
 const catalog=await cargarCatalogoOdontograma(c,config,clinical),validation=validarCapturaOdontograma(clinical,catalog);
 for(const error of validation.errors)add(error.codigo,error.mensaje);
 for(const warning of validation.warnings.filter(w=>w.blocks_acceptance))add(warning.codigo,warning.mensaje);
 const concepts=[];
 for(const [workIndex,work] of dto.works.entries()){const items=[];for(const line of work.lines){
  for(const [id,ver]of[[line.catalog_item_id,line.catalog_item_version],...(line.material_item_id?[[line.material_item_id,line.material_item_version]]:[])]){
   const meta=catalog.get(`${id}/${ver}`);
   if(meta?.charge_unit==='celda'){
    const cell=(await c.query('SELECT active,business_days,to_pieces FROM removable_size_cells WHERE laboratory_id=$1 AND item_id=$2 AND version=$3 AND extension=$4 AND from_pieces=$5',[config.labId,id,ver,line.cell_extension,line.cell_from_pieces])).rows[0];
    if(!cell?.active)add('PRECIOS_PENDIENTES',mensajeCeldaInactiva(workIndex+1,etiquetaCeldaRemovible(line.cell_extension??line.deduced_extension,line.cell_from_pieces??line.deduced_pieces,cell?.to_pieces??null)));
    items.push({item_id:id,item_version:ver,business_days:cell?.business_days??null,item_name:meta?.display_name??null});
   }else items.push({item_id:id,item_version:ver,business_days:meta?.business_days??null,item_name:meta?.display_name??null});
  }
 }concepts.push({id:work.work_id,tipo:work.category,conceptos:items});}
 const proposals=dto.header.received_at?await proponerFechasCaptura(c,config,{received_at:dto.header.received_at,trabajos:concepts}):
  dto.works.map(w=>({work_id:w.work_id,proposed_due_date:null,proposal_base_date:null,proposal_business_days:null,proposal_item_id:null,proposal_item_version:null,proposal_calendar_revision:null}));
 const motives=(await c.query("SELECT code,label FROM capture_system_reasons WHERE kind='fecha_compromiso'")).rows;
 const receivedDate=proposals[0]?.proposal_base_date??null,dates=[];
 for(const [workIndex2,work] of dto.works.entries()){const entry=supplied.get(work.work_id),proposal=proposals.find(p=>p.work_id===work.work_id);if(!entry)continue;
  try{const valid=validarCompromisoCaptura({hoy:today,received_date:receivedDate,propuesta:proposal.proposed_due_date,nueva:entry.committed_due_date,motivo:entry.reason_code?{code:entry.reason_code,text:entry.reason}:null,motivos:motives.map(m=>m.code),contexto:{n:workIndex2+1,dias:proposal.proposal_business_days,concepto:proposal.proposal_item_name}});
   const requested=work.requested_due_date??dto.header.requested_due_date??null;
   if(requested&&entry.requested_due_date_response!==(requested===valid.fecha?'aceptada':'contrapropuesta')||!requested&&entry.requested_due_date_response!==null)add('FECHA_DESEADA_RESPUESTA_INVALIDA','Confirma la respuesta a la fecha deseada del trabajo.');
   dates.push({...proposal,...valid,work_id:work.work_id,work_revision:work.work_revision,requested_due_date:requested,requested_due_date_response:entry.requested_due_date_response,reason_label:motives.find(m=>m.code===valid.motivo?.code)?.label??null});
  }catch(e){add(e.code,e.message);}
 }
 const setting=scope=>requireSettingsCaptura(c,config,scope).catch(e=>{if(e.code==='CONFIGURACION_PENDIENTE'){add(e.code,e.message);return null;}throw e;});
 const states=await setting('clientes.estados'),credit=await setting('finanzas.credito');
 const customer=(await c.query('SELECT status FROM customer_profiles WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,dto.customer_id])).rows[0];
 if(states&&(!customer||!states.payload[customer.status]))add('CONFIGURACION_PENDIENTE','Falta el estado comercial del cliente.');
 else if(states&&states.payload[customer.status].bloquea_aprobacion)add('CLIENTE_BLOQUEADO','El estado comercial del cliente bloquea aceptar.');
 if(credit&&typeof credit.payload.bloquear_con_vencido!=='boolean')add('CONFIGURACION_PENDIENTE','Falta declarar la política de crédito.');
 if(credit?.payload.bloquear_con_vencido&&(await c.query(`SELECT 1 FROM charges ch WHERE ch.laboratory_id=$1 AND ch.customer_id=$2 AND ch.due_date<$3::date
  AND ch.amount>coalesce((SELECT sum(amount) FROM payment_applications WHERE laboratory_id=ch.laboratory_id AND charge_id=ch.id),0)+coalesce((SELECT sum(amount) FROM charge_credits WHERE laboratory_id=ch.laboratory_id AND charge_id=ch.id),0)
  AND NOT ${porDecidir('$1','ch.order_id','ch.id')} LIMIT 1`,[config.labId,dto.customer_id,today])).rowCount)add('CLIENTE_CON_VENCIDO','La política de crédito bloquea aceptar.');
 if(soloFaltantes)return {missing};// los duplicados bloquean con su propia decisión (§10.9), no son un faltante; su comprobación toma cerrojos y la vista es de solo lectura.
 const duplicate=await comprobarDuplicadosCaptura(c,config,auth,{orderId:dto.order_id,contextId});
 if(duplicate){const error=new ApiError(duplicate.status,duplicate.code);error.duplicate=duplicate.details;error.duplicateRejection=duplicate.rejection;throw error;}
 if(missing.length){const error=new ApiError(409,'ACEPTACION_INCOMPLETA','Falta completar los requisitos de aceptación.');error.acceptance_errors=missing;throw error;}
 return {quote,dates};
}
// Lista de faltantes de la orden vigente para la revisión. Las fechas compromiso son entrada del revisor: aquí no se evalúan.
export async function faltantesAceptacionCaptura(c,config,auth,{dto,contextId,quoteRevision}){
 // CA-124: la configuración pendiente (p. ej. sin calendario) bloquea la aceptación; la vista la informa sin fallar.
 const {missing}=await comprobarAceptacionCaptura(c,config,auth,{dto,contextId,quoteRevision,commitments:[],soloFaltantes:true})
  .catch(e=>{if(e.code==='CONFIGURACION_PENDIENTE')return {missing:[{code:e.code,message:e.message}]};throw e;});
 return missing.filter(m=>m.code!=='COMPROMISOS_INCOMPLETOS');
}
// Devuelve además la revisión de cotización ya validada y aceptada, para que aceptar-y-producir congele esa y no una releída (R-117).
export async function aceptarPedidoCapturaConRevision(c,config,{auth,key,orderId,body}){
 const {dto}=await contextoRevisionCaptura(c,config,auth,{orderId,contextId:body.context_id,expectedRevision:body.expected_revision,expectedOrderRevision:body.expected_order_revision});
 // R-113/CA-113: aceptar ya no falla por falta de cotización: el sistema cotiza antes de comprobar (con la orden que el revisor vio, ya
 // verificada por expected_order_revision). Por defecto, sujeto a confirmación de David (2026-12-07): quien ve importes no congela a ciegas un
 // precio que no vio; quien no los ve acepta la vigente.
 const verImportes=Boolean(labScope(auth,'ordenes.economia')||labScope(auth,'finanzas.leer'));
 const auto=await cotizarAutomaticaCaptura(c,config,{orderId,auth,key,contextId:body.context_id,exigirConfiguracion:true});
 const quoteRevisionVista=body.quote_revision??null,totalVisto=body.quote_total_visto??null;
 // Quien ve importes no congela a ciegas un precio nuevo (R-113): o manda la revisión que vio, o el total que vio en el 409 anterior.
 let totalVigente=auto.total??null;
 if(verImportes&&totalVigente===null)totalVigente=(await c.query('SELECT total::text AS total FROM order_quotes WHERE laboratory_id=$1 AND order_id=$2 AND quote_revision=$3',[config.labId,orderId,auto.quote_revision])).rows[0]?.total??null;
 const cambio=()=>{
  const error=new ApiError(409,'COTIZACION_CAMBIO',`El precio de la orden cambió desde que la viste: el total vigente es ${totalVigente==null?'sin cotizar':'$'+Number(totalVigente).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2})}. Revísalo y vuelve a aceptar.`);
  error.quote_changes={previous_quote_revision:quoteRevisionVista??auto.quote_revision,current_quote_revision:auto.quote_revision,current_total:totalVigente};throw error;
 };
 if(verImportes&&totalVisto!==null){if(Number(totalVigente)!==Number(totalVisto))cambio();}
 else if(verImportes&&quoteRevisionVista&&auto.creada&&auto.quote_revision!==quoteRevisionVista)cambio();
 const quoteRevision=verImportes&&quoteRevisionVista&&totalVisto===null?quoteRevisionVista:auto.quote_revision;
 const {dates}=await comprobarAceptacionCaptura(c,config,auth,{dto,contextId:body.context_id,quoteRevision,commitments:body.commitments});
 if(body.site_id&&!(await c.query('SELECT 1 FROM sites WHERE laboratory_id=$1 AND id=$2 AND active',[config.labId,body.site_id])).rowCount)fail('SEDE_INVALIDA',422);
 const review=randomUUID(),orderDue=fechaCompromisoOrdenCaptura(dates.map(d=>({committed_due_date:d.fecha})));
 await c.query(`INSERT INTO order_reviews(laboratory_id,id,order_id,outcome,observations,priority,committed_due_date,actor_id,operation_id,reviewed_order_revision,reviewed_header_revision,quote_revision)
  VALUES($1,$2,$3,'conforme',$4,$5,$6,$7,$8,$9,$10,$11)`,[config.labId,review,orderId,body.observations,body.priority,orderDue,auth.user_id,key,dto.revision,dto.header_revision,quoteRevision]);
 for(const date of dates){
  await c.query(`INSERT INTO order_review_works(laboratory_id,review_id,order_id,work_id,work_revision,committed_due_date,requested_due_date,requested_due_date_response)
   VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,[config.labId,review,orderId,date.work_id,date.work_revision,date.fecha,date.requested_due_date,date.requested_due_date_response]);
  await c.query('SELECT captura_compromiso_aceptado($1,$2,$3,$4,$5,$6,$7,$8)',[config.labId,review,date.work_id,auth.user_id,key,JSON.stringify(date),date.motivo?.code??null,date.motivo?.text??null]);
 }
 const updated=(await c.query(`UPDATE order_admin SET review_status='revisada_conforme',approved_at=clock_timestamp(),approved_by=$3,priority=$4,site_id=$5,
  committed_due_date=$6,revision=revision+1 WHERE laboratory_id=$1 AND order_id=$2 RETURNING revision::text`,[config.labId,orderId,auth.user_id,body.priority,body.site_id,orderDue])).rows[0];
 const works=dto.works.map(w=>({work_id:w.work_id,client_work_key:w.work_id,category:w.category,catalog_item_id:w.catalog_item_id,catalog_item_version:w.catalog_item_version,quantity:w.quantity}));
 const demand=await demandSnapshot(c,config,works),eventRev=(await c.query('SELECT(coalesce(max(revision),0)+1)::text AS revision FROM business_events WHERE laboratory_id=$1 AND order_id=$2',[config.labId,orderId])).rows[0].revision;
 await c.query(`INSERT INTO business_events(laboratory_id,id,order_id,actor_id,operation_id,type,revision,schema_version,content) VALUES($1,$2,$3,$4,$5,'orden_enviada',$6,'2',$7)`,
  [config.labId,randomUUID(),orderId,auth.user_id,key,eventRev,{work_ids:works.map(w=>w.work_id),demand,warehouse_id:await almacenPredeterminado(c,config,{requerido:true}),contract_version:'2',customer_id:dto.customer_id,context_id:body.context_id,accepted_review_id:review}]);
 await audit(c,config,{actor:auth.user_id,operation:key,module:'ordenes',entity:'orden',entityId:orderId,action:'pedido_aceptado',data:{review_id:review,quote_revision:quoteRevision,quote_revision_vista:quoteRevisionVista,reviewed_order_revision:dto.revision,work_revisions:dates.map(d=>({work_id:d.work_id,revision:d.work_revision}))}});
 await eventoOrden(c,config,{orderId,actor:auth.user_id,type:'pedido_aceptado',title:'Pedido aceptado',data:{review_id:review,quote_revision:quoteRevision,quote_revision_vista:quoteRevisionVista}});
 await avisarCambioCaptura(c,config,{auth,key,orderId});
 // David (2026-12-18): aceptada la orden, el aviso fijo «Se solicita aprobación por parte de Coordinación» ya no pide nada.
 await marcarLeidoParaTodos(c,config,{kind:'captura.aprobacion_solicitada',entity:'orden',entityId:orderId});
 return {result:{operation_id:key,order_id:orderId,revision:updated.revision,review_id:review},quote_revision:quoteRevision};
}
export async function aceptarPedidoCaptura(c,config,args){return (await aceptarPedidoCapturaConRevision(c,config,args)).result;}
export async function devolverPedidoCaptura(c,config,{auth,key,orderId,body}){
 const {dto}=await contextoRevisionCaptura(c,config,auth,{orderId,contextId:body.context_id,expectedRevision:body.expected_revision,expectedOrderRevision:body.expected_order_revision});
 if(!body.observations.trim())fail('CAMPO_OBLIGATORIO',422,'Escribe qué debe corregir la clínica.');
 const flagged=body.flagged_works??[],current=new Map(dto.works.map(w=>[w.work_id,w])),seen=new Set();
 for(const row of flagged){
  if(!current.has(row.work_id))fail('TRABAJO_AJENO',422,`El trabajo elegido no es de la orden ${dto.cycle.folio}.`);
  if(seen.has(row.work_id))fail('TRABAJO_DUPLICADO',422,'Cada trabajo se señala una sola vez.');
  seen.add(row.work_id);
 }
 const review=randomUUID();await c.query(`INSERT INTO order_reviews(laboratory_id,id,order_id,outcome,observations,actor_id,operation_id,reviewed_order_revision,reviewed_header_revision)
  VALUES($1,$2,$3,'requiere_correccion',$4,$5,$6,$7,$8)`,[config.labId,review,orderId,body.observations,auth.user_id,key,dto.revision,dto.header_revision]);
 for(const row of flagged){
  const work=current.get(row.work_id);
  await c.query(`INSERT INTO order_review_works(laboratory_id,review_id,order_id,work_id,work_revision,committed_due_date,flagged_in_return,return_note)
   VALUES($1,$2,$3,$4,$5,NULL,true,$6)`,[config.labId,review,orderId,row.work_id,work.work_revision,row.return_note]);
 }
 const updated=(await c.query("UPDATE order_admin SET review_status='requiere_correccion',revision=revision+1 WHERE laboratory_id=$1 AND order_id=$2 RETURNING revision::text",[config.labId,orderId])).rows[0];
 await audit(c,config,{actor:auth.user_id,operation:key,module:'ordenes',entity:'orden',entityId:orderId,action:'pedido_devuelto',data:{review_id:review,observations:body.observations,flagged_work_ids:flagged.map(w=>w.work_id)}});
 await eventoOrden(c,config,{orderId,actor:auth.user_id,type:'pedido_devuelto',title:'Pedido devuelto para corrección',detail:body.observations.slice(0,2000),data:{review_id:review,flagged_work_ids:flagged.map(w=>w.work_id)}});
 return {operation_id:key,order_id:orderId,revision:updated.revision,review_id:review};
}

// Fechas propuestas de cada trabajo de la orden vigente (días hábiles de sus conceptos desde la recepción). Sin recepción, o si la
// configuración no permite proponer, cada trabajo queda sin propuesta (null): la aceptación pide entonces la fecha con su motivo.
// La usa el alta del laboratorio que nace aceptada (David, 2026-12-18) cuando Recepción no fija otra fecha.
export async function propuestasFechasOrdenCaptura(c,config,order){
 const vacias=()=>order.works.map(w=>({work_id:w.work_id,proposed_due_date:null}));
 if(!order.header.received_at)return vacias();
 try{
  const clinical={dentition:order.header.dentition,tooth_states:order.tooth_states,works:order.works.map(w=>({id:w.work_id,revision:w.work_revision,catalog_item_id:w.catalog_item_id,catalog_item_version:w.catalog_item_version,lines:w.lines}))};
  const catalog=await cargarCatalogoOdontograma(c,config,clinical),trabajos=[];
  for(const work of order.works){const conceptos=[];for(const line of work.lines)for(const[id,version]of[[line.catalog_item_id,line.catalog_item_version],...(line.material_item_id?[[line.material_item_id,line.material_item_version]]:[])]){
   const meta=catalog.get(`${id}/${version}`);let businessDays=meta?.business_days??null;
   if(meta?.charge_unit==='celda'){const cell=(await c.query('SELECT active,business_days FROM removable_size_cells WHERE laboratory_id=$1 AND item_id=$2 AND version=$3 AND extension=$4 AND from_pieces=$5',[config.labId,id,version,line.cell_extension,line.cell_from_pieces])).rows[0];if(!cell?.active)return vacias();businessDays=cell.business_days;}
   conceptos.push({item_id:id,item_version:version,business_days:businessDays,item_name:meta?.display_name??null});
  }trabajos.push({id:work.work_id,tipo:work.category,conceptos});}
  return await proponerFechasCaptura(c,config,{received_at:order.header.received_at,trabajos});
 }catch(e){if(e instanceof ApiError&&[409,422].includes(e.status))return vacias();throw e;}
}
