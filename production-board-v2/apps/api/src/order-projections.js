import {proyectarRechazo} from './captura-errors.js';
import {operationalOrder} from './order-access.js';
import {dentalVariant} from '../../../shared/dental-model.mjs';
import {projectDentalRead} from './dental-contract.js';
import {requireCustomerRead} from './customer-access.js';
import {ESTADO_EXTERNO} from './dominio/crm.js';

// H-34 (auditoría del 2026-10-06): el estado de la orden en la captura y en el detalle que ve la clínica es el real, el mismo del
// tablero (ESTADO_GENERAL_SQL, dominio/ordenes.js), con el nombre que ve la clínica (ESTADO_EXTERNO, como la vista previa del portal
// en Dentistas): en_revision, aceptada, en_produccion, terminada, entregada o cancelada; «devuelta» la separa estadoParaClinica con el
// estado de la revisión (AUD-106, R-188). Antes era «en_revision» fijo para toda orden. Una
// fila sin el estado calculado (una proyección que no lo leyó) sale sin `aggregate_state`, nunca con un estado supuesto.
export function estadoExterno(estadoGeneral) {
 if (estadoGeneral === undefined) return undefined;
 const estado = ESTADO_EXTERNO[estadoGeneral];
 if (!estado) throw new Error(`estado general desconocido: ${estadoGeneral}`);
 return estado;
}

// Proyección cerrada de la orden capturada (contrato 2). No proyecta economía.
// O-2: estado clínico por trabajo dental: solo la decisión autorizada del contexto obtiene datos (proyección cerrada de la
// revisión vigente); si no, not_authorized (D5). Documento almacenado inválido: unavailable, sin contenido.
function clinicalProjection(work, clinical) {
 if (!clinical?.allowed) return {clinical_details_status: 'not_authorized'};
 const read = projectDentalRead(work);
 return read ? {clinical_details_status: 'authorized', details_schema_version: read.details_schema_version, details: read.details}
  : {clinical_details_status: 'unavailable'};
}
export function storedOrderProjection(auth, order, works, resolved, clinical=null) {
 requireCustomerRead(resolved,order);
 const projected = operationalOrder({
  ...order, order_id: order.id, works, aggregate_state: estadoExterno(order.estado_general),
  customer: {id: order.customer_id, kind: order.customer_kind},
 });
 return {...projected, pending_changes: [],
  counts: {total: works.length, incorporados: 0, pendientes: works.length, elegibles: 0, observados: 0, enrutamiento_pendiente: works.length},
  works: projected.works.map((w,index) => ({...w,
   ...(dentalVariant(works[index].details_schema_version)?clinicalProjection(works[index],clinical):{}),
   assignment: {status: 'pendiente', route_version_id: null, production_line_id: null},
   review: {status: 'sin_revision'}, incorporation: 'pendiente',
   eligibility: {eligible: false, reasons: ['FACULTADES_OPERATIVAS_PENDIENTES', 'RUTA_OPERATIVA_PENDIENTE']},
   execution: null, steps: [],
  })),
 };
}

// Acuse is available to an authorized creator without permission to read detail.
// Stored JSON is never forwarded verbatim, including on replay/recovery.
export function operationReceipt(result) {
 const pick = (source, names) => Object.fromEntries(names.filter(k => typeof source?.[k] === 'string').map(k => [k, source[k]]));
 if (result?.code) {const r=proyectarRechazo(result,{message:typeof result.message==='string'&&Array.isArray(result.field_errors)});if(r.operation_id===null)delete r.operation_id;return r;}
 return {...pick(result, ['operation_id', 'order_id', 'revision', 'header_revision']),
  works: (result?.works || []).map(w => pick(w, ['client_work_key', 'work_id', 'work_revision'])),
 };
}
