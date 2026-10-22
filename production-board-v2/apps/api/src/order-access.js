// Business policy only: no HTTP, storage, role selector or payment side effects.
// `authority` must come from the server's current identity/relationship repository.
// A request may select a context ID, but may never supply the context's attributes.
const contexts = new WeakSet();
const kinds = new Set(['independent_dentist', 'clinic_dentist', 'clinic_admin', 'clinic_staff', 'lab_staff', 'lab_admin', 'technician']);
const internal = new Set(['lab_staff', 'lab_admin', 'technician']);
const deny = reason => ({allowed: false, reason});
const permit = () => ({allowed: true, reason: 'ALLOWED'});
const scalar = value => value === null || ['string', 'number', 'boolean'].includes(typeof value);
function fields(source, names) {
 const result = {};
 for (const name of names) {
  if (source?.[name] instanceof Date) result[name] = source[name].toISOString();
  else if (scalar(source?.[name])) result[name] = source[name];
 }
 return result;
}
function freeze(value) {
 if (value && typeof value === 'object') { Object.values(value).forEach(freeze); Object.freeze(value); }
 return value;
}

export function resolveOrderContext(authority, selectedId) {
 if (!authority?.active || !authority.user_id || !authority.laboratory_id) return null;
 const matches = authority.contexts?.filter(c => c.id === selectedId && c.active) || [];
 if (matches.length !== 1 || !kinds.has(matches[0].kind)) return null;
 const context = freeze({
  ...structuredClone(matches[0]), user_id: authority.user_id, laboratory_id: authority.laboratory_id,
 });
 contexts.add(context);
 return context;
}
// Respuesta 27c del cuestionario (David, 2026-10-22): la administración de la clínica decide si sus dentistas y asistentes ven
// importes. customerContext deja prices_visible según la casilla vigente de la clínica; nunca viene del navegador.
export function verImportes(c) {
 return !!c && Array.isArray(c.permissions) && c.permissions.includes('orders.economy.read')
  && (['independent_dentist', 'clinic_admin'].includes(c.kind) || ['clinic_dentist', 'clinic_staff'].includes(c.kind) && c.prices_visible === true);
}
function valid(c) { return !!c && contexts.has(c); }
function has(c, action) { return Array.isArray(c.permissions) && c.permissions.includes(action); }
function customerMatches(c, order) {
 return !!order.customer?.id && c.customer_id === order.customer.id
  && ((c.kind === 'independent_dentist' && order.customer.kind === 'independent_dentist')
   || (['clinic_dentist', 'clinic_admin', 'clinic_staff'].includes(c.kind) && order.customer.kind === 'clinic'));
}
function relates(c, order) {
 if (!order?.order_id || order.laboratory_id !== c.laboratory_id) return false;
 if (c.customer_id && c.customer_id !== order.customer?.id) return false;
 if (c.kind === 'independent_dentist' || c.kind === 'clinic_admin') return customerMatches(c, order);
 if (c.kind === 'clinic_dentist') return customerMatches(c, order)
  && !!c.dentist_id && c.dentist_id === order.header?.requesting_dentist_id;
 if(c.kind==='clinic_staff') return customerMatches(c,order)
  &&(!c.dentist_scope_restricted||c.allowed_dentist_ids?.includes(order.header?.requesting_dentist_id)===true)
  &&(!c.branch_scope_restricted||c.allowed_branch_ids?.includes(order.header?.customer_branch_id)===true);
 if (c.kind === 'technician') return order.assigned_user_ids?.includes(c.user_id) === true;
 return ['lab_staff', 'lab_admin'].includes(c.kind)
  && (c.order_scope === 'laboratory' || c.order_ids?.includes(order.order_id) === true);
}

export function authorizeOrder(c, action, order, resource) {
 if (!valid(c)) return deny('CONTEXT_UNRESOLVED');
 if (!relates(c, order)) return deny('ORDER_OUT_OF_SCOPE');
 if (!has(c, action)) return deny('ACTION_NOT_GRANTED');
 if(order.clinic_approval_pending){if(!['clinic_admin','clinic_staff','clinic_dentist'].includes(c.kind)||internal.has(c.kind)||!customerMatches(c,order)||(c.kind!=='clinic_admin'&&order.clinic_approval_requested_by!==c.user_id))return deny('CLINIC_APPROVAL_PRIVATE');if(action!=='orders.read')return deny('CLINIC_APPROVAL_PENDING');return permit();}
 if(!order.clinic_approval_pending&&order.capture_schema==='captura-v1'&&(order.discarded_at||(order.review_status==='borrador'&&!order.published_at))&&order.captured_by!==c.user_id)return deny('CAPTURE_PRIVATE');
 if (action === 'orders.read') return permit();
 if (!has(c, 'orders.read')) return deny('READ_REQUIRED');
 if (action === 'orders.economy.read') {
  return verImportes(c) && customerMatches(c, order)
   ? permit() : deny('COMMERCIAL_VISIBILITY_DENIED');
 }
 if (action === 'payments.manual.record') {
  if (!internal.has(c.kind)) return deny('INTERNAL_PAYMENT_GRANT_REQUIRED');
  return ['cash', 'transfer'].includes(resource?.method) ? permit() : deny('PAYMENT_METHOD_NOT_IN_SCOPE');
 }
 if (action === 'proofs.send') {
  return ['lab_staff', 'lab_admin'].includes(c.kind) && resource?.order_id === order.order_id
   && order.works?.some(w => w.work_id === resource.work_id)
   ? permit() : deny('LABORATORY_SEND_REQUIRED');
 }
 if (['proofs.approve', 'proofs.request_adjustments'].includes(action)) {
  return ['independent_dentist', 'clinic_dentist'].includes(c.kind)
   && !!c.dentist_id && c.dentist_id === order.header?.requesting_dentist_id
   && resource?.order_id === order.order_id && resource?.status === 'sent'
   && order.works?.some(w => w.work_id === resource.work_id)
   ? permit() : deny('RELATED_DENTIST_AND_SENT_PROOF_REQUIRED');
 }
 if (['orders.export', 'orders.aggregate', 'orders.files.read'].includes(action)) return permit();
 return deny('UNDEFINED_ACTION'); // price, refund, delete, internal costs/remuneration: undecided.
}

// O-2 (decisiones D1–D3): lectura de los datos dentales persistidos de una orden v2. Solo contextos de dentista
// con orders.read, orden relacionada (mismo laboratorio y cliente) y dentista solicitante de la cabecera vigente igual
// al dentista del contexto. Nunca captured_by, nombres, paciente ni user_dentist_links. Sin permiso nuevo.
export function authorizeClinicalDetails(c, order) {
 if (!valid(c)) return deny('CONTEXT_UNRESOLVED');
 if(order?.capture_schema==='captura-v1') {
  return authorizeOrder(c,'orders.read',order);
 }
 if (!['independent_dentist', 'clinic_dentist'].includes(c.kind)) return deny('CLINICAL_CONTEXT_REQUIRED');
 if (!has(c, 'orders.read')) return deny('ACTION_NOT_GRANTED');
 if (!relates(c, order) || !customerMatches(c, order)) return deny('ORDER_OUT_OF_SCOPE');
 return !!c.dentist_id && c.dentist_id === order.header?.requesting_dentist_id ? permit() : deny('REQUESTING_DENTIST_REQUIRED');
}

// Authorization to delegate, not a command which changes grants or records money.
export function authorizeManualPaymentGrant(c, target) {
 if (!valid(c) || c.kind !== 'lab_admin' || !has(c, 'payments.manual.delegate')) return deny('LAB_ADMIN_REQUIRED');
 return target?.active && target.user_id && target.laboratory_id === c.laboratory_id && internal.has(target.kind)
  ? permit() : deny('INTERNAL_TARGET_REQUIRED');
}

// Customer must be selected explicitly and validated against server-owned relations.
// Never derive it from captured_by, patient name, email or matching display names.
export function authorizeCaptureReferences(c, {customer, dentist} = {}) {
 if (!valid(c) || !has(c, 'orders.create')) return deny('CREATE_NOT_GRANTED');
 if (!customer?.active || !dentist?.active || customer.laboratory_id !== c.laboratory_id
  || dentist.laboratory_id !== c.laboratory_id || !customer.id || !dentist.id
  || !['clinic', 'independent_dentist'].includes(customer.kind)
  || !customer.dentist_ids?.includes(dentist.id)) return deny('CAPTURE_REFERENCES_INVALID');
 const own = ['independent_dentist', 'clinic_dentist'].includes(c.kind)
  && c.dentist_id === dentist.id && customerMatches(c, {customer});
 const reception = c.kind === 'lab_staff' && c.capture_duty === 'reception'
  && (c.capture_customer_ids?.includes(customer.id) || c.capture_all_customers===true);
 const clinic=['clinic_admin','clinic_staff'].includes(c.kind)&&customerMatches(c,{customer})
  &&(!c.dentist_scope_restricted||c.allowed_dentist_ids?.includes(dentist.id)===true)
  &&(!c.branch_scope_restricted||c.allowed_branch_ids?.includes(dentist.customer_branch_id)===true);
 if (!own && !reception && !clinic) return deny('CAPTURE_OUT_OF_SCOPE');
 return permit();
}
export function authorizeCapture(c, {customer, dentist, patient_name} = {}) {
 const references=authorizeCaptureReferences(c,{customer,dentist});
 if(!references.allowed) return references;
 if(typeof patient_name !== 'string' || !patient_name.trim()) return deny('CAPTURE_REFERENCES_INVALID');
 return {allowed: true, reason: 'ALLOWED', header: {
  patient_reference: patient_name.trim(), requesting_dentist_id: dentist.id,
  customer_id: customer.id, customer_kind: customer.kind, captured_by: c.user_id,
 }};
}

// Closed projections. No spreads of DB rows, JSON details, attachments or arbitrary metadata.
export function operationalOrder(order) {
 return {
  // capture_schema distingue la orden de Captura de orden («captura-v1») de la heredada: solo la primera abre en Captura.
  ...fields(order, ['order_id', 'revision', 'header_revision', 'submitted_at', 'captured_by', 'submitted_by', 'aggregate_state', 'capture_schema']),
  header: fields(order.header, ['patient_reference', 'requesting_dentist_id', 'received_at', 'requested_due_date']),
  customer: fields(order.customer, ['id', 'kind']),
  works: (order.works || []).map(w => ({
   ...fields(w, ['work_id', 'position', 'work_revision', 'category', 'quantity', 'unit', 'catalog_item_id', 'catalog_item_version']),
   assignment: fields(w.assignment, ['status', 'route_version_id', 'production_line_id']),
   review: fields(w.review, ['status']),
   ...fields(w, ['incorporation']),
   // No execution exists in the current capture API. Never forward future arbitrary execution JSON.
   ...(w.execution === null ? {execution: null} : {}),
  })),
 };
}
function economicOrder(order) {
 return {order_id: order.order_id,
  ...fields(order.economy, ['currency', 'total', 'commercial_discount', 'confirmed_payments', 'balance', 'payment_status']),
 }; // No due/overdue calculation, internal cost or remuneration.
}
export function projectOrder(c, order) {
 const decision = authorizeOrder(c, 'orders.read', order);
 if (!decision.allowed) return {decision};
 const result = {decision, operational: operationalOrder(order)};
 if (authorizeOrder(c, 'orders.economy.read', order).allowed) result.economic = economicOrder(order);
 return result;
}
export function projectOrderList(c, orders, action = 'orders.read') {
 if (!['orders.read', 'orders.export', 'orders.aggregate'].includes(action)) return {items: [], count: 0};
 const items = orders.filter(o => authorizeOrder(c, action, o).allowed)
  .map(o => projectOrder(c, o)).filter(o => o.decision.allowed)
  .map(({operational, economic}) => economic ? {operational, economic} : {operational});
 return {items, count: items.length}; // Count only authorized objects; no commercial sum by default.
}
export function projectOrderFiles(c, order, files) {
 if (!authorizeOrder(c, 'orders.files.read', order).allowed) return [];
 const commercial = authorizeOrder(c, 'orders.economy.read', order).allowed;
 return files.filter(f => f.order_id === order.order_id && f.laboratory_id === order.laboratory_id
  && f.classification_verified === true
  && (f.visibility === 'operational' || f.visibility === 'commercial' && commercial))
  .map(f => fields(f, ['file_id', 'name', 'media_type', 'visibility']));
 // Unknown classification denied. No storage URL/token: download must authorize again.
}
