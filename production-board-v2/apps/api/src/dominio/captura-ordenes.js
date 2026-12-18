import{leerEstadosCaptura}from './captura-estados.js';
import {SQL_ENTRADA_SUGERIDA} from './captura-entrada.js';
import {accionesPermitidasCaptura,leerOrigenRepeticionEncabezado} from './captura-acciones-orden.js';
import {llegoATerminada,eventoOrden} from './ordenes.js';
import {pideMetalConcepto,METALES_CAPTURA} from './ruta-automatica.js';
import {rechazarProblemasClinicosCaptura} from './captura-validacion-agregada.js';
import{normalizarColoresVersionados,etiquetasColoresVersionados}from './captura-colores.js';
import{ESQUEMA_COLORES_CAPTURA,validarDetallesPorEsquemaCaptura,proyectarDetallesColoresCaptura}from '../../../../shared/captura-colores-clinicos.mjs';
import{aplicarPlanEdicionCaptura}from'./captura-plan-edicion.js';
import{exigirMotivosCaptura,persistirReporteClinicoCaptura}from'./captura-motivos.js';
import{reporteClinicoCaptura}from'../../../../shared/captura-reporte-clinico.mjs';
import {exigirPrincipalDeclaradoCaptura}from './captura-declaraciones.js';
import {mensajeFechaDeseadaPasada,MENSAJE_FECHA_TRABAJO_UNICO} from '../../../../shared/captura-fechas.mjs';
import {mismoInstanteRecepcion}from '../../../../shared/captura-instantes.mjs';
import {normalizarDeduccionesCaptura,leerAvisoUnilateral} from './captura-deducciones.js';
import {mismoTrabajo} from '../../../../shared/captura-edicion-comparacion.mjs';
import {leerAutoridadPresupuestoCaptura} from './captura-presupuesto-policy.js';
import {persistirElementosCaptura,copiarElementosCaptura,unirEnviadosPorTrabajo} from './captura-elementos.js';
import {agregarPruebaCaptura,listarPruebasCaptura,cancelarPruebaPlanCaptura} from './captura-pruebas.js';
import {randomUUID} from 'node:crypto';
import {ApiError} from '../security.js';
import {validarCantidadTrabajo} from '../contracts.js';
import {autorizarActorCaptura,customerContext,contextOrder} from '../customer-access.js';
import {authorizeOrder} from '../order-access.js';
import {persistirOdontograma,cargarCatalogoOdontograma} from './captura-odontograma.js';
import {errorDientesFueraAlCambiarDenticion} from '../captura-errors.js';
import {dientesDenticion,fdiValido} from '../../../../shared/captura-odontograma.mjs';
import {validarCapturaOdontograma} from '../../../../shared/captura-odontograma.mjs';
import {audit,labToday,isoText,labScope} from '../comun.js';

// V-101 (CA-039) en el guardado de borrador: la misma comprobación y el mismo texto que la edición nativa, antes del disparador de la base.
function exigirDientesDentroBorrador(actual,body){
 const nueva=body.header?.dentition;if(!nueva||nueva===actual||!['adulta','infantil','mixta'].includes(nueva))return;
 const validos=new Set(dientesDenticion(nueva)),usados=[...(body.tooth_states??[]).map(s=>s.tooth),...(body.works??[]).flatMap(w=>(w.lines??[]).flatMap(l=>[...(l.teeth??[]).map(t=>t.tooth),...(l.connectors??[]).flatMap(k=>[k.tooth_a,k.tooth_b])]))];
 const fuera=usados.filter(n=>fdiValido(n)&&!validos.has(n));
 if(fuera.length)throw errorDientesFueraAlCambiarDenticion(nueva,fuera);
}
const kindLab=ctx=>['lab_staff','lab_admin','technician'].includes(ctx.kind);
export async function contextoLecturaCaptura(c,auth,id){
 const resolved=await customerContext(c,auth,id);
 if(!resolved.context?.permissions.includes('orders.read')||resolved.context.kind==='lab_staff'&&!labScope(auth,'ordenes.leer'))throw new ApiError(403,'NO_AUTORIZADO');
 return resolved;
}
// La recepción la registra el laboratorio. Si la clínica la manda distinta porque su pantalla es anterior a la llegada del trabajo,
// es un cambio ajeno (409, vuelve a abrir la orden) y no una falta de permiso; con la orden al día sí es 403.
export const recepcionAjena=(body,actual)=>body.expected_revision===actual.revision?new ApiError(403,'NO_AUTORIZADO')
 :new ApiError(409,'REVISION_CAMBIO','El laboratorio actualizó la orden mientras la editabas. Vuelve a abrirla y repite tu cambio.');
export async function leerOrdenCaptura(c,config,auth,id,contextId,{lock=false}={}){
 const resolved=await contextoLecturaCaptura(c,auth,contextId),context=resolved.context;
 let order=(await c.query(`SELECT o.*,cu.kind AS customer_kind,a.revision::text AS admin_revision,a.priority,a.approved_at,a.cancelled_at,a.delivered_at,a.frozen_at,a.review_status,a.published_at,a.discarded_at,a.folio,a.quote_valid_until::text AS quote_valid_until,
  h.patient_reference,h.requesting_dentist_id,d.display_name AS requesting_dentist_name,h.customer_branch_id,b.name AS customer_branch_name,h.dentition,h.origin_channel,${isoText('h.received_at')} AS received_at,
  h.requested_due_date::text AS requested_due_date,to_char(h.requested_due_time,'HH24:MI') AS requested_due_time,h.instructions,h.entry_mode,
  ${SQL_ENTRADA_SUGERIDA} AS entry_mode_suggested FROM orders o JOIN customers cu ON(cu.laboratory_id,cu.id)=(o.laboratory_id,o.customer_id)
  JOIN order_admin a ON(a.laboratory_id,a.order_id)=(o.laboratory_id,o.id) JOIN order_header_versions h ON(h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision)
  LEFT JOIN dentists d ON(d.laboratory_id,d.id)=(h.laboratory_id,h.requesting_dentist_id) LEFT JOIN customer_branches b ON(b.laboratory_id,b.id)=(h.laboratory_id,h.customer_branch_id)
  WHERE o.laboratory_id=$1 AND o.id=$2 AND o.capture_schema='captura-v1' ${lock?'FOR UPDATE OF a,o':''}`,[config.labId,id])).rows[0];
 if(!order)throw new ApiError(404,'NO_ENCONTRADO');
 const model=contextOrder(resolved,{...order,header:{requesting_dentist_id:order.requesting_dentist_id,customer_branch_id:order.customer_branch_id}});
 if(!authorizeOrder(context,'orders.read',model).allowed)throw new ApiError(404,'NO_ENCONTRADO');
 if((order.review_status==='borrador'&&!order.published_at||order.discarded_at)&&order.captured_by!==auth.user_id)throw new ApiError(404,'NO_ENCONTRADO');
 const budget=await leerAutoridadPresupuestoCaptura(c,config,{order,context,userId:auth.user_id,orderReadAllowed:true,lock});
 if(budget.isBudget&&!kindLab(context)&&!budget.canViewBudget)throw new ApiError(403,'NO_AUTORIZADO'); // V-310 (CA-231): como V-003; el texto lo pone el cliente
 const works=(await c.query(`SELECT w.id AS work_id,w.work_revision::text AS work_revision,coalesce(wa.revision,0)::text AS admin_revision,vcat.display_name,i.category,v.catalog_item_id,v.catalog_item_version::text AS catalog_item_version,
  i.category AS selected_type,v.details_schema_version,v.details,v.description,v.quantity::text AS quantity,v.instructions,v.requested_due_date::text AS requested_due_date,to_char(v.requested_due_time,'HH24:MI') AS requested_due_time,v.shade,v.cervical_finish_code,v.cervical_finish_other,v.requires_design,v.design_note,v.metal_process,v.dentist_questions FROM works w
  JOIN work_versions v ON(v.laboratory_id,v.work_id,v.work_revision)=(w.laboratory_id,w.id,w.work_revision) JOIN catalog_items i ON(i.laboratory_id,i.id)=(v.laboratory_id,v.catalog_item_id)
  JOIN catalog_item_versions vcat ON(vcat.laboratory_id,vcat.item_id,vcat.version)=(v.laboratory_id,v.catalog_item_id,v.catalog_item_version) LEFT JOIN work_admin wa ON(wa.laboratory_id,wa.work_id)=(w.laboratory_id,w.id)
  WHERE w.laboratory_id=$1 AND w.order_id=$2 AND w.retired_at IS NULL ORDER BY w.position`,[config.labId,id])).rows;
 for(const w of works){
  w.details=w.details_schema_version===ESQUEMA_COLORES_CAPTURA?proyectarDetallesColoresCaptura(w.details):{};
  w.color_labels=await etiquetasColoresVersionados(c,config,w.details);
  w.shade_label=w.shade?(await etiquetasColoresVersionados(c,config,{colors:{work:w.shade}}))[0]?.value??null:null;
  // Pasos 4 y 5 (219): el color del colorímetro sale como «Color del trabajo» donde se imprimen los colores, y la terminación con su etiqueta.
  if(w.shade_label&&!w.color_labels.some(x=>x.use==='work'))w.color_labels.push({use:'work',value:w.shade_label});
  w.cervical_finish_label=w.cervical_finish_other?`Otra: ${w.cervical_finish_other}`:w.cervical_finish_code?(await c.query("SELECT label FROM tech_catalog_items WHERE laboratory_id=$1 AND catalog_key='terminaciones_cervicales' AND code=$2",[config.labId,w.cervical_finish_code])).rows[0]?.label??w.cervical_finish_code:null;
  w.metal_label=w.metal_process?METALES_CAPTURA[w.metal_process]:null;
  w.client_work_key=w.work_id;
  w.lines=(await c.query(`SELECT line_no,line_key,catalog_item_id,catalog_item_version::text AS catalog_item_version,material_item_id,material_item_version::text AS material_item_version,restoration_kind,arch,quantity::text AS quantity,clinical_data,retention,cell_extension,cell_from_pieces,deduced_arch,deduced_extension,deduced_pieces,bilateral_design,declared_extension,major_connector_id FROM work_lines WHERE laboratory_id=$1 AND work_id=$2 AND work_revision=$3 ORDER BY line_no`,[config.labId,w.work_id,w.work_revision])).rows;
  for(const l of w.lines){
   const rows=(await c.query('SELECT replacement_material_item_id,replacement_material_item_version::text AS replacement_material_item_version,tooth,role,mouth_order,pontic_type,abutment_type,shade_catalog,shade_code,shade_other,tooth_mark,mark_text FROM work_line_teeth WHERE laboratory_id=$1 AND work_id=$2 AND work_revision=$3 AND line_no=$4 ORDER BY mouth_order NULLS LAST,tooth',[config.labId,w.work_id,w.work_revision,l.line_no])).rows;
   l.teeth=rows;l.connectors=(await c.query('SELECT tooth_a,tooth_b FROM work_line_connectors WHERE laboratory_id=$1 AND work_id=$2 AND work_revision=$3 AND line_no=$4 ORDER BY tooth_a,tooth_b',[config.labId,w.work_id,w.work_revision,l.line_no])).rows;
  }
 }
 const tooth_states=(await c.query('SELECT tooth,state,implant_system_catalog,implant_system_code,implant_connection_catalog,implant_connection_code,abutment_height,abutment_diameter,abutment_reference FROM order_tooth_states WHERE laboratory_id=$1 AND order_id=$2 AND header_revision=$3 ORDER BY tooth',[config.labId,id,order.header_revision])).rows;
 const sent_items=(await c.query('SELECT e.kind,e.item_code,e.other_text,e.label,coalesce((SELECT array_agg(l.work_id ORDER BY w.position) FROM order_sent_item_works l JOIN works w ON(w.laboratory_id,w.id)=(l.laboratory_id,l.work_id) WHERE (l.laboratory_id,l.order_id,l.header_revision,l.item_no)=(e.laboratory_id,e.order_id,e.header_revision,e.item_no)),\'{}\') AS work_ids FROM order_sent_items e WHERE e.laboratory_id=$1 AND e.order_id=$2 AND e.header_revision=$3 ORDER BY e.item_no',[config.labId,id,order.header_revision])).rows;
 const commercialAccess=(kindLab(context)?labScope(auth,'ordenes.economia')||labScope(auth,'finanzas.leer'):authorizeOrder(context,'orders.economy.read',model).allowed||budget.canReadAmounts);
 const replacement_material_catalog=[];const replacementKeys=new Set(works.flatMap(w=>w.lines.flatMap(l=>l.teeth.filter(t=>t.replacement_material_item_id).map(t=>`${t.replacement_material_item_id}/${t.replacement_material_item_version}`))));
 for(const key of replacementKeys){const[item,version]=key.split('/'),m=(await c.query('SELECT v.item_id AS id,v.version::text AS revision,i.category,v.display_name,v.concept_class,v.charge_unit FROM catalog_item_versions v JOIN catalog_items i ON(i.laboratory_id,i.id)=(v.laboratory_id,v.item_id)WHERE(v.laboratory_id,v.item_id,v.version)=($1,$2,$3)',[config.labId,item,version])).rows[0];if(m)replacement_material_catalog.push({id:m.id,revision:m.revision,category:m.category,definition:{display_name:m.display_name,category:m.category,concept_class:m.concept_class,charge_unit:m.charge_unit,enabled:false,historical:true}});}
 // El concepto con el que se guardó cada línea: aunque después se desactive o cambie de versión, la orden sigue diciendo el suyo.
 const saved_concepts=(await c.query(`SELECT v.item_id AS id,v.version::text AS revision,i.category,v.display_name,v.concept_class,v.charge_unit FROM catalog_item_versions v
  JOIN catalog_items i ON(i.laboratory_id,i.id)=(v.laboratory_id,v.item_id) WHERE v.laboratory_id=$1 AND(v.item_id,v.version)IN(SELECT * FROM unnest($2::uuid[],$3::bigint[])) ORDER BY v.item_id,v.version`,
  [config.labId,...['catalog_item_id','catalog_item_version'].map(k=>works.flatMap(w=>[w,...w.lines].map(x=>x[k])))])).rows;
 const proofs=(await listarPruebasCaptura(c,config,auth,{orderId:id,contextId})).items;
 for(const work of works)work.planned_proofs=proofs.filter(pr=>pr.work_id===work.work_id);
 const closed=Boolean(order.cancelled_at||order.delivered_at),frozen=Boolean(order.frozen_at),economy=kindLab(context)&&(labScope(auth,'ordenes.economia')||labScope(auth,'finanzas.leer'));
 const commercialRevision=(await c.query('SELECT revision::text FROM capture_commercial_state WHERE laboratory_id=$1 AND order_id=$2',[config.labId,id])).rows[0]?.revision??'0';
 const submittedKind=order.submitted_context_id?(await c.query('SELECT kind FROM order_contexts WHERE laboratory_id=$1 AND id=$2',[config.labId,order.submitted_context_id])).rows[0]?.kind:null;
 const estados=await leerEstadosCaptura(c,config,{order,works,context,submittedKind,userId:auth.user_id});
 for(const work of works)Object.assign(work,estados.works.find(w=>w.work_id===work.work_id));
 const hasUnits=Boolean((await c.query('SELECT 1 FROM production_units WHERE laboratory_id=$1 AND order_id=$2 LIMIT 1',[config.labId,id])).rowCount);
 const returnReview=order.review_status==='requiere_correccion'?(await c.query(`SELECT id,observations,${isoText('at')} AS at FROM order_reviews
  WHERE laboratory_id=$1 AND order_id=$2 AND outcome='requiere_correccion' ORDER BY at DESC,id DESC LIMIT 1`,[config.labId,id])).rows[0]??null:null;
 if(returnReview)returnReview.flagged_works=(await c.query(`SELECT rw.work_id,rw.return_note FROM order_review_works rw
  WHERE rw.laboratory_id=$1 AND rw.review_id=$2 AND rw.flagged_in_return ORDER BY rw.work_id`,[config.labId,returnReview.id])).rows;
 const canEdit=Boolean(order.submitted_at&&!closed&&!frozen&&!hasUnits&&!order.discarded_at&&['en_revision','requiere_correccion','revisada_conforme'].includes(order.review_status)&&context.permissions.includes('orders.create')&&(context.kind==='lab_staff'?labScope(auth,'ordenes.gestionar'):!order.approved_at&&['independent_dentist','clinic_admin','clinic_staff','clinic_dentist'].includes(submittedKind)));
 const editing_access={can_edit:canEdit,can_resend:canEdit&&order.review_status==='requiere_correccion',requires_acceptance:Boolean(order.approved_at)};
 const commercial_flags={canQuote:economy&&!closed&&!frozen,canRequote:economy&&labScope(auth,'ordenes.revisar')&&!closed&&!frozen};
 // Punto 37 (decisión de David, 2026-10-21): acciones permitidas (R-187, §9.6) calculadas aquí; la pantalla solo ofrece estas.
 const allowed_actions=accionesPermitidasCaptura({order,context,auth,estado:estados.status,works,editingAccess:editing_access,commercialAccess:commercial_flags,hasUnits,everTerminated:await llegoATerminada(c,config,id),archived:estados.indicators?.some(i=>i.code==='archivada')===true});
 const repetition_origin=await leerOrigenRepeticionEncabezado(c,config,resolved,auth,id); // punto 42
 return {replacement_material_catalog,saved_concepts,return_review:returnReview,editing_access,allowed_actions,repetition_origin,commercialAccess:{canRead:commercialAccess,canPreview:commercialAccess&&!closed&&!frozen&&(!kindLab(context)||labScope(auth,'ordenes.revisar')),canEdit:economy&&labScope(auth,'ordenes.revisar')&&!closed&&!frozen,canQuote:economy&&!closed&&!frozen,canRequote:economy&&labScope(auth,'ordenes.revisar')&&!closed&&!frozen,frozen,closed,commercialRevision},commercial_access:commercialAccess,admin_revision:order.admin_revision,sent_items,order_id:order.id,customer_id:order.customer_id,revision:String(order.revision),header_revision:String(order.header_revision),header:{patient_reference:order.patient_reference,requesting_dentist_id:order.requesting_dentist_id,requesting_dentist_name:order.requesting_dentist_name,customer_branch_id:order.customer_branch_id,customer_branch_name:order.customer_branch_name,dentition:order.dentition,origin_channel:order.origin_channel,received_at:order.received_at,requested_due_date:order.requested_due_date,requested_due_time:order.requested_due_time,instructions:order.instructions,entry_mode:order.entry_mode??null},entry_mode_effective:order.entry_mode??order.entry_mode_suggested??null,tooth_states,works,
  cycle:{...(kindLab(context)?{priority:order.priority}:{}),indicators:estados.indicators,status:estados.status,status_label:estados.status_label,approved_at:order.approved_at,cancelled_at:order.cancelled_at,delivered_at:order.delivered_at,frozen_at:order.frozen_at,review_status:order.review_status,published_at:order.published_at,discarded_at:order.discarded_at,folio:order.folio,quote_valid_until:order.quote_valid_until},captured_by:order.captured_by};
}
// Pasos 4 a 6 del trabajo (219): lo que no se envía conserva lo guardado. El color vale contra las guías vigentes (o se
// conserva el ya guardado de una versión anterior); la terminación, contra el catálogo activo; la nota, solo con diseño.
async function pasosTrabajoCaptura(c,config,w,old){
 const pick=k=>w[k]===undefined?old?.[k]??null:w[k];
 const shade=pick('shade'),requires_design=pick('requires_design');
 // Terminación: un código del catálogo u «Otra» con su descripción (254), nunca los dos; enviar uno vacía el otro.
 const otraEnviada=w.cervical_finish_other!==undefined,codigoEnviado=w.cervical_finish_code!==undefined;
 if(otraEnviada&&w.cervical_finish_other!==null&&!w.cervical_finish_other.trim())throw new ApiError(422,'TERMINACION_NO_VALIDA','Describe la terminación.');
 let cervical_finish_other=otraEnviada?(w.cervical_finish_other?.trim()||null):codigoEnviado?null:old?.cervical_finish_other??null;
 let cervical_finish_code=codigoEnviado?w.cervical_finish_code:otraEnviada?null:old?.cervical_finish_code??null;
 if(cervical_finish_code&&cervical_finish_other)throw new ApiError(422,'TERMINACION_NO_VALIDA','Elige una terminación de la lista o describe «Otra», no las dos.');
 const design_note=requires_design===true?(pick('design_note')?.trim()||null):null;
 if(shade)await normalizarColoresVersionados(c,config,{colors:{work:shade}},{previous:{colors:old?.shade?{work:old.shade}:{}}});
 if(cervical_finish_code&&cervical_finish_code!==old?.cervical_finish_code&&!(await c.query("SELECT 1 FROM tech_catalog_items WHERE laboratory_id=$1 AND catalog_key='terminaciones_cervicales' AND code=$2 AND active",[config.labId,cervical_finish_code])).rowCount)
  throw new ApiError(422,'TERMINACION_NO_VALIDA','La terminación cervical ya no está en la lista del laboratorio. Elige otra.');
 // Metal (220): solo lo guarda un concepto que lo pide; en otro concepto queda vacío.
 const metal_process=pick('metal_process')&&w.catalog_item_id&&await pideMetalConcepto(c,config,w.catalog_item_id)?pick('metal_process'):null;
 // Dudas del dentista (256, BAR-11): solo en Barras, decidido en el servidor con la categoría del catálogo.
 const dentist_questions=w.catalog_item_id&&(await c.query('SELECT category FROM catalog_items WHERE laboratory_id=$1 AND id=$2',[config.labId,w.catalog_item_id])).rows[0]?.category==='barras'?(pick('dentist_questions')?.trim()||null):null;
 return {shade,cervical_finish_code,cervical_finish_other,requires_design,design_note,metal_process,dentist_questions};
}
export async function guardarOrdenCaptura(c,config,{auth,key,body,orderId=null,sourceElementOrderId=null,conversionPresupuesto=false,edicionEnviada=false,edicionPrevia=false,duplicateSourceId=null,notaInterna=null,prioridad=null}){
 const authority=await autorizarActorCaptura(c,config,auth,{context_id:body.context_id,customer_id:body.customer_id,requesting_dentist_id:body.header.requesting_dentist_id},{lock:true});
 // Nota interna al crear (David, 2026-12-06): recepción deja un aviso a sus compañeros desde la captura. Solo el laboratorio y
 // solo en el alta; después se agregan en «Notas internas» de la orden guardada.
 notaInterna=notaInterna?.trim()||null;
 if(notaInterna&&(orderId||!kindLab(authority.context)))throw new ApiError(403,'NO_AUTORIZADO');
 // Prioridad de la orden al crearla (David, 2026-12-06): Normal o Alta, solo el laboratorio y mientras no esté aceptada; después
 // se cambia en la revisión o en Ajustes administrativos.
 if(prioridad&&!kindLab(authority.context))throw new ApiError(403,'NO_AUTORIZADO');
 exigirPrincipalDeclaradoCaptura(body.works);
 const reasons=exigirMotivosCaptura(body);body=reasons.body;
 const today=await labToday(c,config);
 if(body.works.length===1&&(body.works[0].requested_due_date!=null||body.works[0].requested_due_time!=null))throw Object.assign(new ApiError(400,'CAMPO_NO_PERMITIDO',MENSAJE_FECHA_TRABAJO_UNICO),{field_errors:[],work_errors:[{campo:'works[0].requested_due_date',codigo:'CAMPO_NO_PERMITIDO',mensaje:MENSAJE_FECHA_TRABAJO_UNICO,trabajo:1}]}); // V-329
 const fechaPasada=[body.header.requested_due_date,...body.works.map(w=>w.requested_due_date)].find(f=>f&&f<today);
 if(fechaPasada)throw new ApiError(422,'FECHA_DESEADA_PASADA',mensajeFechaDeseadaPasada(fechaPasada)); // V-050
 const existing=orderId?await leerOrdenCaptura(c,config,auth,orderId,body.context_id,{lock:true}):null;
 // La prioridad se fija al crear o en borrador; registrada, se confirma al aceptarla o en Ajustes administrativos.
 if(prioridad&&existing&&existing.cycle?.review_status!=='borrador')throw new ApiError(422,'PRIORIDAD_SOLO_BORRADOR','La prioridad de una orden registrada se cambia al aceptarla o en Ajustes administrativos.');
 if(existing?.cycle.cancelled_at||existing?.cycle.delivered_at)throw new ApiError(409,'ORDEN_CERRADA');
 if(!edicionEnviada&&!kindLab(authority.context)&&body.header.received_at!==null&&!(conversionPresupuesto&&existing&&mismoInstanteRecepcion(body.header.received_at,existing.header.received_at)))throw Object.assign(new ApiError(400,'DATOS_INVALIDOS','El portal no puede fijar datos de recepción del laboratorio.'),{field_errors:[{campo:'header.received_at',codigo:'CAMPO_NO_PERMITIDO',mensaje:'La solicitud trae un dato que este formulario no captura: header.received_at.'}],work_errors:[]});
 if(conversionPresupuesto){
  if(!existing||!existing.cycle.published_at||existing.cycle.review_status!=='borrador'||existing.cycle.discarded_at||existing.cycle.cancelled_at||existing.cycle.delivered_at)throw new ApiError(409,'TRANSICION_INVALIDA');
  const operation=(await c.query("SELECT command FROM operations WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3 AND status IS NULL AND order_id=$4 AND context_id=$5 AND command IN('convertirPresupuestoCaptura','vistaPreviaConversionPresupuesto')",[config.labId,auth.user_id,key,orderId,body.context_id])).rows[0];
  if(!operation)throw new ApiError(403,'NO_AUTORIZADO');
 }
 if(edicionPrevia&&!edicionEnviada)throw new ApiError(403,'NO_AUTORIZADO');
 if(edicionEnviada){
  const op=edicionPrevia?(await c.query("SELECT 1 FROM operations WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3 AND status IS NULL AND order_id=$4 AND context_id=$5 AND command='vistaPreviaEdicionCaptura'",[config.labId,auth.user_id,key,orderId,body.context_id])).rowCount:(await c.query("SELECT 1 FROM operations op WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3 AND status IS NULL AND ((order_id=$4 AND context_id=$5 AND command='editarCapturaOrden') OR(command='resolverSolicitudCambioCaptura' AND EXISTS(SELECT 1 FROM capture_change_request_applications m WHERE m.laboratory_id=op.laboratory_id AND m.actor_id=op.actor_id AND m.operation_id=op.operation_id AND m.order_id=$4 AND m.context_id=$5)))",[config.labId,auth.user_id,key,orderId,body.context_id])).rowCount;
  if(!op||!existing||!['en_revision','requiere_correccion','revisada_conforme'].includes(existing.cycle.review_status)||existing.cycle.cancelled_at||existing.cycle.delivered_at||existing.cycle.discarded_at)throw new ApiError(403,'NO_AUTORIZADO');
  if(edicionPrevia&&existing.cycle.approved_at)throw new ApiError(409,'PEDIDO_ACEPTADO');
  if(!kindLab(authority.context)&&!mismoInstanteRecepcion(body.header.received_at,existing.header.received_at))throw recepcionAjena(body,existing);
  if((await c.query('SELECT 1 FROM production_units WHERE laboratory_id=$1 AND order_id=$2 LIMIT 1',[config.labId,orderId])).rowCount)throw new ApiError(409,'PRECIO_CONGELADO');
 }
 // Decisión de David (2026-10-21): el laboratorio edita el presupuesto publicado; la cotización guardada deja de estar vigente hasta volver a cotizar.
 const edicionPresupuestoLab=Boolean(existing&&!edicionEnviada&&!conversionPresupuesto&&kindLab(authority.context)&&existing.cycle.published_at&&existing.cycle.review_status==='borrador'&&!existing.cycle.discarded_at);
 if(existing&&((!conversionPresupuesto&&!edicionEnviada&&!edicionPresupuestoLab&&existing.captured_by!==auth.user_id)||existing.customer_id!==body.customer_id))throw new ApiError(403,'NO_AUTORIZADO');
 if(existing&&!edicionEnviada&&(existing.cycle.review_status!=='borrador'||(existing.cycle.published_at&&!conversionPresupuesto&&!edicionPresupuestoLab)||existing.cycle.discarded_at))throw new ApiError(409,'ESTADO_NO_PERMITE','Esta orden no es un borrador privado editable.');
 if(existing&&existing.revision!==body.expected_revision)throw new ApiError(409,'REVISION_CAMBIO','El borrador cambió; vuelve a consultarlo.');
 // Derivar antes de comparar versiones: celdas y geometría no son autoridad del navegador.
 if(existing&&!edicionEnviada)exigirDientesDentroBorrador(existing.header.dentition,body);
 const inputGraph={dentition:body.header.dentition,tooth_states:body.tooth_states,works:body.works};
 const catalogo=await cargarCatalogoOdontograma(c,config,inputGraph);
 // V-359 (R-61): después de enviar, el tipo de un trabajo conservado no cambia (decisión de David, 2026-10-21).
 if(edicionEnviada&&body.works.some(w=>{const old=existing.works.find(x=>x.work_id===w.work_id),item=catalogo.get(`${w.catalog_item_id}/${w.catalog_item_version}`);return old&&item&&item.category!==old.selected_type;}))
  throw new ApiError(422,'TIPO_NO_EDITABLE','Después de enviar, el tipo de un trabajo no cambia: retira el trabajo y agrega otro.');
 exigirPrincipalDeclaradoCaptura(body.works,catalogo);
 body={...body,works:body.works.map(w=>{const item=catalogo.get(`${w.catalog_item_id}/${w.catalog_item_version}`),old=existing?.works.find(x=>x.work_id===w.work_id);const details=w.details??old?.details??{};const errors=validarDetallesPorEsquemaCaptura(item?.details_schema_version,details);if(errors.length)throw new ApiError(422,'DETALLE_CLINICO_INVALIDO',errors[0]);return{...w,details:proyectarDetallesColoresCaptura(details)};})};
 for(const w of body.works)await normalizarColoresVersionados(c,config,w.details,{previous:existing?.works.find(old=>old.work_id===w.work_id)?.details??{}});
 for(const w of body.works)Object.assign(w,await pasosTrabajoCaptura(c,config,w,existing?.works.find(old=>old.work_id===w.work_id)));
 const deductions=await normalizarDeduccionesCaptura(c,config,inputGraph,catalogo,{avisoUnilateral:await leerAvisoUnilateral(c,config)});
 rechazarProblemasClinicosCaptura(deductions.errors);
 body={...body,works:body.works.map((w,i)=>({...w,lines:deductions.captura.works[i].lines}))};
 const id=orderId??randomUUID(),head=existing?String(BigInt(existing.header_revision)+1n):'1',mapping=[];
 const oldIds=new Set(existing?.works.map(w=>w.work_id)??[]),seen=new Set();
 for(const w of body.works){
  validarCantidadTrabajo(w.quantity,'trabajo de captura');
  if(w.work_id&&!oldIds.has(w.work_id))throw new ApiError(403,'NO_AUTORIZADO');
  if(w.work_id&&seen.has(w.work_id))throw new ApiError(400,'DATOS_INVALIDOS','Un trabajo no puede aparecer dos veces.');
  if(w.work_id)seen.add(w.work_id);
  const old=existing?.works.find(x=>x.work_id===w.work_id),workId=w.work_id??randomUUID(),revision=old?(edicionEnviada&&mismoTrabajo(old,w)?old.work_revision:String(BigInt(old.work_revision)+1n)):'1';
  mapping.push({client_work_key:w.client_work_key,work_id:workId,work_revision:revision});
 }
 if(existing&&seen.size!==oldIds.size)throw new ApiError(409,'RETIRO_REQUIERE_ACCION','Los trabajos guardados se retiran mediante su comando con motivo.');
 const captura={dentition:body.header.dentition,tooth_states:body.tooth_states,works:body.works.map((w,i)=>({id:mapping[i].work_id,revision:mapping[i].work_revision,catalog_item_id:w.catalog_item_id,catalog_item_version:w.catalog_item_version,lines:w.lines}))};
 for(const w of body.works){
  for(const l of w.lines){
   for(const [itemId,itemVersion] of [[l.catalog_item_id,l.catalog_item_version],...(l.material_item_id?[[l.material_item_id,l.material_item_version]]:[]),...l.teeth.filter(t=>t.replacement_material_item_id).map(t=>[t.replacement_material_item_id,t.replacement_material_item_version])]){
    const v=catalogo.get(`${itemId}/${itemVersion}`),current=(await c.query('SELECT current_version::text AS version FROM catalog_items WHERE laboratory_id=$1 AND id=$2',[config.labId,itemId])).rows[0];
    const old=existing?.works.find(x=>x.work_id===w.work_id)?.lines.find(x=>x.line_key===l.line_key);
    const preserved=old&&((old.catalog_item_id===itemId&&old.catalog_item_version===itemVersion)||(old.material_item_id===itemId&&old.material_item_version===itemVersion)||old.teeth.some(t=>t.replacement_material_item_id===itemId&&t.replacement_material_item_version===itemVersion));
    if(!v?.enabled||!preserved&&current?.version!==itemVersion)throw new ApiError(422,'CONCEPTO_INACTIVO','Selecciona un concepto vigente del catálogo.');
   }
  }
 }
 const validation=validarCapturaOdontograma(captura,catalogo);
 rechazarProblemasClinicosCaptura(validation.errors);
 if(existing)await c.query('UPDATE orders SET revision=revision+1,header_revision=$3 WHERE laboratory_id=$1 AND id=$2',[config.labId,id,head]);
 else await c.query(`INSERT INTO orders(laboratory_id,id,captured_by,submitted_by,submitted_at,contract_version,customer_id,capture_context_id,capture_schema,duplicate_source_id)
  VALUES($1,$2,$3,NULL,NULL,2,$4,$5,'captura-v1',$6)`,[config.labId,id,auth.user_id,body.customer_id,body.context_id,duplicateSourceId]);
 // Decisión de David (2026-10-19): la llegada de un pedido enviado la registra el laboratorio y el instante lo pone el servidor,
 // no el navegador. Cambiar una recepción ya registrada sigue siendo el ajuste administrativo con motivo.
 const llegadaServidor=Boolean(edicionEnviada&&kindLab(authority.context)&&existing&&!existing.header.received_at&&body.header.received_at!=null);
 await c.query(`INSERT INTO order_header_versions(laboratory_id,order_id,header_revision,patient_reference,requesting_dentist_id,dentition,origin_channel,received_at,requested_due_date,instructions,customer_branch_id,requested_due_time,entry_mode)
  VALUES($1,$2,$3,$4,$5,$6,$7,CASE WHEN $12 THEN clock_timestamp() ELSE $8::timestamptz END,$9,$10,$11,$13::time,$14)`,[config.labId,id,head,body.header.patient_reference,body.header.requesting_dentist_id,body.header.dentition,existing?.header.origin_channel??(kindLab(authority.context)?'captura_laboratorio':'pedido_portal'),body.header.received_at,body.header.requested_due_date,body.header.instructions,authority.customer_branch_id,llegadaServidor,body.header.requested_due_time,body.header.entry_mode??null]);
 let nextPosition=Number((await c.query('SELECT coalesce(max(position),0) position FROM works WHERE laboratory_id=$1 AND order_id=$2',[config.labId,id])).rows[0].position);
 for(const [i,w] of body.works.entries()){
  const m=mapping[i],item=catalogo.get(`${w.catalog_item_id}/${w.catalog_item_version}`);
  if(edicionEnviada&&existing?.works.some(old=>old.work_id===m.work_id&&old.work_revision===m.work_revision))continue;
  if(w.work_id)await c.query('UPDATE works SET work_revision=$3 WHERE laboratory_id=$1 AND id=$2',[config.labId,m.work_id,m.work_revision]);
  else await c.query('INSERT INTO works(laboratory_id,id,order_id,position)VALUES($1,$2,$3,$4)',[config.labId,m.work_id,id,++nextPosition]);
  await c.query(`INSERT INTO work_versions(laboratory_id,work_id,work_revision,catalog_item_id,catalog_item_version,description,quantity,unit,instructions,details_schema_version,details,requested_due_date,requested_due_time,shade,cervical_finish_code,requires_design,design_note,metal_process,cervical_finish_other,dentist_questions)
   VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,$12,$13::time,$14::jsonb,$15,$16,$17,$18,$19,$20)`,[config.labId,m.work_id,m.work_revision,w.catalog_item_id,w.catalog_item_version,w.description,w.quantity,item.unit,w.instructions,item.details_schema_version,JSON.stringify(w.details),w.requested_due_date,w.requested_due_time,w.shade==null?null:JSON.stringify(w.shade),w.cervical_finish_code,w.requires_design,w.design_note,w.metal_process,w.cervical_finish_other,w.dentist_questions]);
 }
 await persistirOdontograma(c,config,{orderId:id,headerRevision:head,captura,skipWorkIds:edicionEnviada?new Set(mapping.filter(m=>existing?.works.some(old=>old.work_id===m.work_id&&old.work_revision===m.work_revision)).map(m=>m.work_id)):new Set()});
 const clinicalReport=await persistirReporteClinicoCaptura(c,config,{orderId:id,headerRevision:head,auth,key,contextId:body.context_id,captura,mapping,report:reporteClinicoCaptura(validation,deductions),motivos:reasons});
 if(body.sent_items!==undefined&&body.works.some(w=>w.sent_items!==undefined))throw new ApiError(400,'DATOS_INVALIDOS','Lo que envía el dentista/clínica va por orden o por trabajo, no de las dos formas.');
 const porTrabajo=body.works.some(w=>w.sent_items!==undefined)?unirEnviadosPorTrabajo(body.works.map((w,i)=>({work_id:mapping[i].work_id,sent_items:w.sent_items}))):null;
 if(porTrabajo)await persistirElementosCaptura(c,config,{orderId:id,headerRevision:head,items:porTrabajo.map(x=>x.item),workIds:porTrabajo.map(x=>x.work_ids),sourceOrderId:sourceElementOrderId,esLaboratorio:kindLab(authority.context)});
 else if(body.sent_items!==undefined)await persistirElementosCaptura(c,config,{orderId:id,headerRevision:head,items:body.sent_items,sourceOrderId:sourceElementOrderId,esLaboratorio:kindLab(authority.context)});
 else if(existing)await copiarElementosCaptura(c,config,{orderId:id,fromHeader:existing.header_revision,toHeader:head});
 if(edicionEnviada)await aplicarPlanEdicionCaptura(c,config,auth,{orderId:id,contextId:body.context_id,key,works:body.works,mapping});
 else{
 for(const [i,w] of body.works.entries())for(const cancellation of w.cancelled_proofs??[])await cancelarPruebaPlanCaptura(c,config,auth,{orderId:id,contextId:body.context_id,key,workId:mapping[i].work_id,body:cancellation,budgetConversion:conversionPresupuesto});
 for(const [i,w] of body.works.entries())for(const proof of w.planned_proofs??[])await agregarPruebaCaptura(c,config,auth,{orderId:id,contextId:body.context_id,key,body:{...proof,work_id:mapping[i].work_id},budgetConversion:conversionPresupuesto,draftProof:!conversionPresupuesto,textoLibre:true});
 }
 // Presupuesto publicado editado por el laboratorio: si la cotización guardada ya no corresponde a los trabajos, deja de mostrarse y hay que volver a cotizar.
 if(edicionPresupuestoLab)await c.query(`UPDATE order_admin SET current_quote_revision=NULL,amount=NULL,amount_source=NULL,revision=revision+1
  WHERE laboratory_id=$1 AND order_id=$2 AND current_quote_revision IS NOT NULL AND NOT public.captura_cotizacion_vigente(laboratory_id,order_id,current_quote_revision)`,[config.labId,id]);
 if(prioridad)await c.query(`UPDATE order_admin SET priority=$3,revision=revision+1 WHERE laboratory_id=$1 AND order_id=$2 AND priority<>$3`,[config.labId,id,prioridad]);
 if(notaInterna){
  await c.query(`INSERT INTO order_notes(laboratory_id,id,order_id,body,category,type,priority,created_by,updated_by)
   VALUES($1,$2,$3,$4,'operativa','aviso','normal',$5,$5)`,[config.labId,randomUUID(),id,notaInterna,auth.user_id]);
  await eventoOrden(c,config,{orderId:id,actor:auth.user_id,type:'nota_creada',title:'Nota interna (aviso)',detail:notaInterna.slice(0,200)});
 }
 await audit(c,config,{actor:auth.user_id,operation:key,module:'ordenes',entity:'orden',entityId:id,action:edicionEnviada?'orden_editada':conversionPresupuesto?'presupuesto_conversion_editado':existing?'borrador_captura_editado':'borrador_captura_guardado',data:{reason:body.reason??null,header_revision:head,work_ids:mapping.map(w=>w.work_id),clinical_warning_codes:clinicalReport.warnings.map(w=>w.code),clinical_reason_targets:reasons.motivos.map(m=>({aviso:m.aviso,work_id:mapping.find(w=>w.client_work_key===m.objetivo.work_key).work_id,line_key:m.objetivo.line_key,tooth:m.objetivo.tooth}))}});
 return {...clinicalReport,operation_id:key,order_id:id,revision:existing?String(BigInt(existing.revision)+1n):'1',header_revision:head,works:mapping,review_status:edicionEnviada?existing.cycle.review_status:'borrador',folio:edicionEnviada||edicionPresupuestoLab?existing.cycle.folio:null};
}
