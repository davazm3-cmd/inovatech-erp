import test from 'node:test';
import assert from 'node:assert/strict';
import {resolveOrderContext, authorizeCapture, authorizeOrder, authorizeManualPaymentGrant, projectOrder, projectOrderList, projectOrderFiles} from '../src/order-access.js';
import {operationReceipt} from '../src/order-projections.js';

const permissions = ['orders.create', 'orders.read', 'orders.economy.read', 'orders.export', 'orders.aggregate', 'orders.files.read', 'payments.manual.record', 'payments.manual.delegate', 'proofs.send', 'proofs.approve', 'proofs.request_adjustments'];
const order = () => ({laboratory_id:'SYN-LAB', order_id:'SYN-O', customer:{id:'SYN-C',kind:'clinic'}, captured_by:'SYN-RECEPTION',
 header:{patient_reference:'PACIENTE SINTETICO',requesting_dentist_id:'SYN-D',instructions:'SECRET-COMMERCIAL',total:'SECRET-COMMERCIAL'},
 assigned_user_ids:['SYN-USER'], works:[{work_id:'SYN-W',quantity:'1',description:'SECRET-COMMERCIAL',details:{price:'SECRET-COMMERCIAL'},commercial_price:'SECRET-COMMERCIAL'}],
 economy:{currency:'MXN',total:'100.00',confirmed_payments:'20.00',balance:'80.00',payment_status:'partial',internal_cost:'SECRET-COMMERCIAL'},
 files:[{url:'SECRET-COMMERCIAL'}],amount:'SECRET-COMMERCIAL'});
function context(kind, overrides={}) {
 return resolveOrderContext({active:true,user_id:'SYN-USER',laboratory_id:'SYN-LAB',contexts:[{
  active:true,id:'selected',kind,customer_id:'SYN-C',dentist_id:'SYN-D',permissions,order_scope:'laboratory',capture_duty:'reception',capture_customer_ids:['SYN-C'],...overrides,
 }]},'selected');
}
const proof = {order_id:'SYN-O',work_id:'SYN-W',status:'sent'};

test('R01 capture for clinic preserves explicit customer, author and embedded patient name independently', () => {
 const result=authorizeCapture(context('lab_staff',{permissions:['orders.create']}), {
  customer:{id:'SYN-C',kind:'clinic',active:true,laboratory_id:'SYN-LAB',dentist_ids:['SYN-D']},
  dentist:{id:'SYN-D',active:true,laboratory_id:'SYN-LAB'},patient_name:' PACIENTE SINTETICO ',
 });
 assert.equal(result.allowed,true);
 assert.deepEqual(result.header,{patient_reference:'PACIENTE SINTETICO',requesting_dentist_id:'SYN-D',customer_id:'SYN-C',customer_kind:'clinic',captured_by:'SYN-USER'});
 assert.equal(authorizeCapture(context('lab_staff'),{patient_name:'SYN-C'}).allowed,false);
});
test('R02 independent dentist sees economy of own account, never another', () => {
 const o=order();o.customer.kind='independent_dentist';
 const c=context('independent_dentist');
 assert.equal(projectOrder(c,o).economic.balance,'80.00');
 assert.equal(projectOrder(c,{...o,customer:{...o.customer,id:'OTHER'}}).decision.allowed,false);
 assert.equal(projectOrder(c,{...o,laboratory_id:'OTHER'}).decision.allowed,false);
});
test('R03 clinic administrator sees clinic economy irrespective of capturer or dentist', () => {
 const o=order();o.header.requesting_dentist_id='ANOTHER-CLINIC-DENTIST';
 const c=context('clinic_admin');
 assert.equal(projectOrder(c,o).economic.total,'100.00');
 assert.equal(projectOrder(c,{...o,customer:{id:'OTHER',kind:'clinic'}}).decision.allowed,false);
});
test('R04 clinic dentist and assigned technician receive no commercial fields even with erroneous economy grant', () => {
 for(const kind of ['clinic_dentist','technician']) {
  const result=projectOrder(context(kind),order());
  assert.equal(result.decision.allowed,true);assert.equal(result.economic,undefined);
  assert.equal(JSON.stringify(result).includes('SECRET-COMMERCIAL'),false);
  assert.equal(result.operational.header.patient_reference,'PACIENTE SINTETICO');
 }
 assert.equal(projectOrder(context('technician'),{...order(),assigned_user_ids:[]}).decision.allowed,false);
});
test('R05 economic read never implies payment, price edit, refund or delete', () => {
 const c=context('clinic_admin');
 for(const action of ['payments.manual.record','prices.change','orders.delete','payments.refund']) assert.equal(authorizeOrder(c,action,order(),{method:'cash'}).allowed,false);
 assert.equal(authorizeOrder(context('lab_admin'), 'orders.economy.read',order()).allowed,false); // not specified for internal staff
});
test('R06 receptionist needs explicit manual payment grant; designated internal user allowed; revocation effective on next resolution', () => {
 const before=context('lab_staff',{permissions:['orders.read']});
 assert.equal(authorizeOrder(before,'payments.manual.record',order(),{method:'cash'}).allowed,false);
 const granted=context('lab_staff');
 for(const method of ['cash','transfer']) assert.equal(authorizeOrder(granted,'payments.manual.record',order(),{method}).allowed,true);
 assert.equal(authorizeOrder(context('technician'),'payments.manual.record',order(),{method:'cash'}).allowed,true);
 assert.equal(projectOrder(context('technician'),order()).economic,undefined);
 assert.equal(authorizeOrder(granted,'payments.manual.record',order(),{method:'online'}).allowed,false);
 const revoked=context('lab_staff',{permissions:['orders.read']});
 assert.equal(authorizeOrder(revoked,'payments.manual.record',order(),{method:'cash'}).allowed,false);
 assert.equal(authorizeOrder(context('lab_staff',{order_scope:null,order_ids:['OTHER']}),'payments.manual.record',order(),{method:'cash'}).allowed,false);
});
test('R07 only lab admin can authorize delegation to an active internal user, never clinic admin', () => {
 const target={active:true,user_id:'SYN-TARGET',laboratory_id:'SYN-LAB',kind:'lab_staff'};
 assert.equal(authorizeManualPaymentGrant(context('lab_admin'),target).allowed,true);
 assert.equal(authorizeManualPaymentGrant(context('clinic_admin'),target).allowed,false);
 assert.equal(authorizeManualPaymentGrant(context('lab_admin'),{...target,kind:'clinic_admin'}).allowed,false);
 assert.equal(authorizeManualPaymentGrant(context('lab_admin'),{...target,laboratory_id:'OTHER'}).allowed,false);
});
test('R08 forged context/role and ambiguous contexts deny; contexts immutable', () => {
 assert.equal(authorizeOrder({kind:'lab_admin',permissions,...context('lab_admin')},'orders.read',order()).allowed,false);
 assert.equal(resolveOrderContext({active:true,user_id:'U',laboratory_id:'L',contexts:[{id:'x',active:true,kind:'unknown'}]},'x'),null);
 assert.equal(resolveOrderContext({active:true,user_id:'U',laboratory_id:'L',contexts:[{id:'x',active:true,kind:'clinic_admin'},{id:'x',active:true,kind:'lab_admin'}]},'x'),null);
 assert.throws(()=>context('clinic_dentist').permissions.push('new'),TypeError);
});
test('R09 selected clinic context never unions independent-account economy rights', () => {
 const c=resolveOrderContext({active:true,user_id:'SYN-USER',laboratory_id:'SYN-LAB',contexts:[
  {id:'clinic',active:true,kind:'clinic_dentist',customer_id:'SYN-C',dentist_id:'SYN-D',permissions},
  {id:'own',active:true,kind:'independent_dentist',customer_id:'SYN-OWN',dentist_id:'SYN-D',permissions},
 ]},'clinic');
 assert.equal(projectOrder(c,order()).economic,undefined);
 assert.equal(projectOrder(c,{...order(),customer:{id:'SYN-OWN',kind:'independent_dentist'}}).decision.allowed,false);
});
test('R10 related dentist responds to sent proof without economic permission; lab sends; no cross-work authority', () => {
 const c=context('clinic_dentist',{permissions:['orders.read','proofs.approve','proofs.request_adjustments']});
 for(const action of ['proofs.approve','proofs.request_adjustments']) assert.equal(authorizeOrder(c,action,order(),proof).allowed,true);
 assert.equal(projectOrder(c,order()).economic,undefined);
 assert.equal(authorizeOrder(c,'proofs.approve',order(),{...proof,work_id:'OTHER'}).allowed,false);
 assert.equal(authorizeOrder(c,'proofs.approve',order(),{...proof,status:'draft'}).allowed,false);
 assert.equal(authorizeOrder(context('lab_staff'),'proofs.send',order(),proof).allowed,true);
 assert.equal(authorizeOrder(context('clinic_dentist'),'proofs.send',order(),proof).allowed,false);
 const o=order();o.customer.kind='independent_dentist';
 assert.equal(authorizeOrder(context('independent_dentist'),'proofs.approve',o,proof).allowed,true);
});
test('R11 list/export/aggregate project authorized objects only and never commercial fields for clinic dentist', () => {
 for(const action of ['orders.read','orders.export','orders.aggregate']) {
  const result=projectOrderList(context('clinic_dentist'),[order(),{...order(),customer:{id:'OTHER',kind:'clinic'}}],action);
  assert.equal(result.count,1);assert.equal(result.items[0].economic,undefined);
  assert.equal(JSON.stringify(result).includes('SECRET-COMMERCIAL'),false);
 }
});
test('R12 files need verified classification and scope; no raw URL, unknown or commercial files for restricted actors', () => {
 const files=['operational','commercial','unknown'].map((visibility,i)=>({file_id:String(i),name:'SYN',order_id:'SYN-O',laboratory_id:'SYN-LAB',visibility,classification_verified:true,url:'SECRET-COMMERCIAL'}));
 files.push({...files[0],file_id:'wrong-order',order_id:'OTHER'},{...files[0],file_id:'unclassified',classification_verified:false});
 assert.deepEqual(projectOrderFiles(context('clinic_dentist'),order(),files).map(f=>f.file_id),['0']);
 const result=projectOrderFiles(context('clinic_admin'),order(),files);
 assert.deepEqual(result.map(f=>f.file_id),['0','1']);assert.equal(JSON.stringify(result).includes('SECRET-COMMERCIAL'),false);
});
test('R13 changed order/customer identity and insufficient object scopes deny', () => {
 const c=context('lab_staff',{order_scope:null,order_ids:['SYN-O']});
 assert.equal(authorizeOrder(c,'orders.read',{...order(),order_id:'OTHER'}).allowed,false);
 assert.equal(authorizeOrder(context('clinic_dentist'),'orders.read',{...order(),customer:{id:'OTHER',kind:'clinic'}}).allowed,false);
 assert.equal(authorizeOrder(context('clinic_dentist',{dentist_id:'OTHER'}),'orders.read',order()).allowed,false);
});
test('R14 receipt exposes only operation/order/work identities, including recovery and rejection', () => {
 assert.deepEqual(operationReceipt({operation_id:'SYN-OP',order_id:'SYN-O',revision:'1',patient_reference:'SECRET',total:'SECRET',works:[{work_id:'SYN-W',price:'SECRET'}]}),{
  operation_id:'SYN-OP',order_id:'SYN-O',revision:'1',works:[{work_id:'SYN-W'}],
 });
 assert.deepEqual(operationReceipt({code:'DATOS_INVALIDOS',message:'SECRET',operation_id:'SYN-OP'}),{code:'DATOS_INVALIDOS',operation_id:'SYN-OP'});
});
test('R15/R25/R26 capture requires verified relation, reception duty or current clinic role/scope; no lab-admin exception', () => {
 const input={customer:{id:'SYN-C',kind:'clinic',active:true,laboratory_id:'SYN-LAB',dentist_ids:['SYN-D']},dentist:{id:'SYN-D',active:true,laboratory_id:'SYN-LAB'},patient_name:'PACIENTE SINTETICO'};
 assert.equal(authorizeCapture(context('clinic_dentist'),input).allowed,true);
 assert.equal(authorizeCapture(context('clinic_dentist'),{...input,customer:{...input.customer,id:'OTHER'}}).allowed,false);
 assert.equal(authorizeCapture(context('lab_staff'),{...input,customer:{...input.customer,dentist_ids:[]}}).allowed,false);
 assert.equal(authorizeCapture(context('lab_staff',{capture_duty:null}),input).allowed,false);
 assert.equal(authorizeCapture(context('lab_admin'),input).allowed,false);
 assert.equal(authorizeCapture(context('clinic_admin'),input).allowed,true);
 assert.equal(authorizeCapture(context('clinic_staff'),input).allowed,true);
 assert.equal(authorizeCapture(context('clinic_admin',{customer_id:'OTHER'}),input).allowed,false);
 assert.equal(authorizeCapture(context('clinic_staff',{dentist_scope_restricted:true,allowed_dentist_ids:[]}),input).allowed,false);
 assert.equal(authorizeCapture(context('clinic_admin',{permissions:['orders.read']}),input).allowed,false);
 const own={...input,customer:{...input.customer,kind:'independent_dentist'}};
 assert.equal(authorizeCapture(context('independent_dentist'),own).allowed,true);
});
