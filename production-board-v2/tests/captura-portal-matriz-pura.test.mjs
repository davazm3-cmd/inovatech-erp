import test from 'node:test';
import assert from 'node:assert/strict';
import {resolveOrderContext, authorizeCaptureReferences, authorizeOrder, projectOrder} from '../apps/api/src/order-access.js';
import {accionesPruebaCaptura} from '../apps/web/src/components/captura/captura-pruebas-operativas.mjs';

const lab = 'LAB-SINTETICO';
const customer = {id:'CLINICA-SINTETICA',kind:'clinic',active:true,laboratory_id:lab,dentist_ids:['D1','D2']};
const dentist = {id:'D1',active:true,laboratory_id:lab};
const permissions = ['orders.read','orders.create','orders.economy.read','proofs.approve','proofs.request_adjustments'];
const makeContext = (kind, overrides={}) => resolveOrderContext({
  active:true,user_id:'USUARIO-SINTETICO',laboratory_id:lab,
  contexts:[{id:'CONTEXTO',active:true,kind,customer_id:customer.id,dentist_id:'D1',permissions,...overrides}],
},'CONTEXTO');
const makeOrder = (overrides={}) => ({
  laboratory_id:lab,order_id:'ORDEN-SINTETICA',customer:{id:customer.id,kind:'clinic'},
  captured_by:'USUARIO-SINTETICO',header:{requesting_dentist_id:'D1',patient_reference:'PACIENTE SINTETICO'},
  works:[{work_id:'TRABAJO-SINTETICO'}],economy:{currency:'MXN',total:'150.00',balance:'150.00'},...overrides,
});
const proof = {order_id:'ORDEN-SINTETICA',work_id:'TRABAJO-SINTETICO',status:'sent'};

test('P1/P10: alcance y economía cambian con el contexto seleccionado, sin filtrar montos al personal ni al dentista clínico',()=>{
  for(const kind of ['clinic_admin','clinic_staff','clinic_dentist']){
    const context=makeContext(kind);
    const own=projectOrder(context,makeOrder());
    assert.equal(own.decision.allowed,true,kind);
    assert.equal('economic' in own,kind==='clinic_admin',kind);
    assert.equal(authorizeOrder(context,'orders.read',makeOrder({customer:{id:'OTRA',kind:'clinic'}})).allowed,false,kind);
  }
  assert.equal(authorizeOrder(makeContext('clinic_dentist'),'orders.read',makeOrder({header:{requesting_dentist_id:'D2'}})).allowed,false);
  const independent=makeContext('independent_dentist',{customer_id:'INDEPENDIENTE',dentist_id:'D1'});
  const ownIndependent=makeOrder({customer:{id:'INDEPENDIENTE',kind:'independent_dentist'}});
  assert.equal(projectOrder(independent,ownIndependent).economic.total,'150.00');
  assert.equal(projectOrder(independent,makeOrder()).decision.allowed,false);
  const revoked=makeContext('clinic_admin',{permissions:['orders.read','orders.create']});
  assert.equal(projectOrder(revoked,makeOrder()).decision.allowed,true);
  assert.equal('economic' in projectOrder(revoked,makeOrder()),false);
});

test('P2: autoridad de captura exige relación activa y restringe dentista/cliente del contexto',()=>{
  for(const kind of ['clinic_admin','clinic_staff','clinic_dentist']){
    assert.equal(authorizeCaptureReferences(makeContext(kind),{customer,dentist}).allowed,true,kind);
  }
  assert.equal(authorizeCaptureReferences(makeContext('clinic_dentist'),{customer,dentist:{...dentist,id:'D2'}}).allowed,false);
  assert.equal(authorizeCaptureReferences(makeContext('clinic_staff',{dentist_scope_restricted:true,allowed_dentist_ids:['D2']}),{customer,dentist}).allowed,false);
  assert.equal(authorizeCaptureReferences(makeContext('clinic_admin',{permissions:['orders.read']}),{customer,dentist}).allowed,false);
  assert.equal(authorizeCaptureReferences(makeContext('clinic_admin'),{customer:{...customer,active:false},dentist}).allowed,false);
  const own={...customer,id:'INDEPENDIENTE',kind:'independent_dentist'};
  assert.equal(authorizeCaptureReferences(makeContext('independent_dentist',{customer_id:own.id}),{customer:own,dentist}).allowed,true);
});

test('P8: servidor y acción visible reservan la respuesta de prueba al dentista solicitante',()=>{
  for(const kind of ['clinic_admin','clinic_staff','clinic_dentist']){
    const context=makeContext(kind);
    const actor={side:'clinica',contextKind:kind,dentistId:'D1',requestingDentistId:'D1',canApproveProof:true,canRequestAdjustments:true,canCreateOrders:true};
    for(const action of ['proofs.approve','proofs.request_adjustments'])assert.equal(authorizeOrder(context,action,makeOrder(),proof).allowed,kind==='clinic_dentist',`${kind}: ${action}`);
    const visible=accionesPruebaCaptura({state:'enviada'}, {actor,accepted:true});
    assert.equal(visible.includes('aprobada'),kind==='clinic_dentist',kind);
    assert.equal(visible.includes('requiere_ajuste'),kind==='clinic_dentist',kind);
  }
  const wrongDentist=makeContext('clinic_dentist',{dentist_id:'D2'});
  assert.equal(authorizeOrder(wrongDentist,'proofs.approve',makeOrder(),proof).allowed,false);
  assert.deepEqual(accionesPruebaCaptura({state:'enviada'},{actor:{side:'clinica',contextKind:'clinic_dentist',dentistId:'D2',requestingDentistId:'D1',canApproveProof:true},accepted:true}),[]);
  const own={...makeOrder(),customer:{id:'INDEPENDIENTE',kind:'independent_dentist'}};
  assert.equal(authorizeOrder(makeContext('independent_dentist',{customer_id:'INDEPENDIENTE'}),'proofs.approve',own,proof).allowed,true);
});
