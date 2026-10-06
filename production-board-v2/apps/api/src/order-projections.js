import {ApiError, allowed} from './security.js';
import {operationalOrder} from './order-access.js';
import {dentalVariant} from '../../../shared/dental-model.mjs';
import {projectDentalRead} from './dental-contract.js';
import {requireCustomerRead} from './customer-access.js';

// Adapter for the EXISTING synthetic persistence contract. It cannot resolve
// commercial customer/clinic ownership. No economic projection is authorized here.
// O-2: estado clínico por trabajo dental. v1 (sin contexto): pending_read_policy, como antes (D6). v2: solo la
// decisión autorizada del contexto obtiene datos (proyección cerrada de la revisión vigente); si no, not_authorized (D5).
// Documento almacenado inválido: unavailable, sin contenido.
function clinicalProjection(work, resolved, clinical) {
 if (!resolved) return {clinical_details_status: 'pending_read_policy'};
 if (!clinical?.allowed) return {clinical_details_status: 'not_authorized'};
 const read = projectDentalRead(work);
 return read ? {clinical_details_status: 'authorized', details_schema_version: read.details_schema_version, details: read.details}
  : {clinical_details_status: 'unavailable'};
}
export function storedOrderProjection(auth, order, works, resolved=null, clinical=null) {
 if(resolved) requireCustomerRead(resolved,order);
 else if (order.contract_version===2 || auth.laboratory_id !== order.laboratory_id
  || !allowed(auth, 'ordenes.leer', order.header?.requesting_dentist_id)) throw new ApiError(404, 'NO_ENCONTRADO');
 const projected = operationalOrder({
  ...order, order_id: order.id, works, aggregate_state: 'en_revision', synthetic: true,
  ...(resolved?{customer:{id:order.customer_id,kind:order.customer_kind}}:{}),
 });
 return {...projected, pending_changes: [],
  counts: {total: works.length, incorporados: 0, pendientes: works.length, elegibles: 0, observados: 0, enrutamiento_pendiente: works.length},
  works: projected.works.map((w,index) => ({...w,
   ...(dentalVariant(works[index].details_schema_version)?clinicalProjection(works[index],resolved,clinical):{}),
   assignment: {status: 'pendiente', route_version_id: null, production_line_id: null},
   review: {status: 'sin_revision'}, incorporation: 'pendiente',
   eligibility: {eligible: false, reasons: ['FACULTADES_OPERATIVAS_PENDIENTES', 'CATALOGO_SINTETICO']},
   execution: null, steps: [],
  })),
 };
}

// Acuse is available to an authorized creator without permission to read detail.
// Stored JSON is never forwarded verbatim, including on replay/recovery.
export function operationReceipt(result) {
 const pick = (source, names) => Object.fromEntries(names.filter(k => typeof source?.[k] === 'string').map(k => [k, source[k]]));
 if (result?.code) return pick(result, ['code', 'operation_id']);
 return {...pick(result, ['operation_id', 'order_id', 'revision', 'header_revision']),
  works: (result?.works || []).map(w => pick(w, ['client_work_key', 'work_id', 'work_revision'])),
 };
}
