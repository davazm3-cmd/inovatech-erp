import test from 'node:test';
import assert from 'node:assert/strict';
import {resolveOrderContext,authorizeCaptureReferences,authorizeOrder} from '../apps/api/src/order-access.js';
import {validarPoliticaActor,dentroAlcancePersonal} from '../apps/api/src/dominio/captura-actores.js';
const lab='lab',user='user',customer={id:'clinic',kind:'clinic',active:true,laboratory_id:lab,dentist_ids:['dentist']};
const dentist={id:'dentist',active:true,laboratory_id:lab,customer_branch_id:'branch'};
const ctx=(kind,extra={})=>resolveOrderContext({active:true,user_id:user,laboratory_id:lab,contexts:[{id:'ctx',active:true,kind,customer_id:'clinic',dentist_id:kind==='clinic_dentist'?'dentist':null,permissions:['orders.read','orders.create','orders.economy.read'],order_ids:[],...extra}]},'ctx');
const policy={capture_confirmed_at:'2026-10-11',clinic_approves_orders:false,who_creates_orders:'ambos',budget_visibility:'todos'};
test('R25: administrador y personal capturan solo por su clínica y alcance vigente',()=>{
 for(const kind of ['clinic_admin','clinic_staff'])assert.ok(authorizeCaptureReferences(ctx(kind),{customer,dentist}).allowed);
 const staff=ctx('clinic_staff',{dentist_scope_restricted:true,allowed_dentist_ids:['different']});
 assert.equal(authorizeCaptureReferences(staff,{customer,dentist}).allowed,false);
 assert.equal(dentroAlcancePersonal(staff,'dentist','branch'),false);
 assert.equal(authorizeCaptureReferences(ctx('clinic_admin'),{customer:{...customer,id:'other'},dentist}).allowed,false);
});
test('R20: personal nunca hereda economía de una concesión errónea',()=>{
 const order={order_id:'order',laboratory_id:lab,customer,header:{requesting_dentist_id:'dentist',customer_branch_id:'branch'}};
 assert.ok(authorizeOrder(ctx('clinic_staff'),'orders.read',order).allowed);
 assert.equal(authorizeOrder(ctx('clinic_staff'),'orders.economy.read',order).allowed,false);
 assert.equal(authorizeOrder(ctx('clinic_staff',{branch_scope_restricted:true,allowed_branch_ids:['other']}),'orders.read',order).allowed,false);
});
test('R229: no políticas de fábrica; política decide quién pide y recepción no requiere política portal',()=>{
 assert.throws(()=>validarPoliticaActor(ctx('clinic_staff'),customer,null),e=>e.status===409&&e.code==='CONFIGURACION_PENDIENTE');
 assert.throws(()=>validarPoliticaActor(ctx('clinic_dentist'),customer,{...policy,who_creates_orders:'solo_clinica'}),e=>e.status===403);
 assert.throws(()=>validarPoliticaActor(ctx('clinic_admin'),customer,{...policy,who_creates_orders:'dentistas'}),e=>e.status===403);
 assert.doesNotThrow(()=>validarPoliticaActor(ctx('lab_staff'),customer,null));
});
test('R27: recepción global existe solo en contexto resuelto del servidor',()=>{
 const reception=ctx('lab_staff',{customer_id:null,capture_duty:'reception',capture_all_customers:true,capture_customer_ids:[]});
 assert.ok(authorizeCaptureReferences(reception,{customer,dentist}).allowed);
 assert.equal(authorizeCaptureReferences({...reception},{customer,dentist}).allowed,false);
 assert.equal(authorizeCaptureReferences(ctx('lab_staff',{customer_id:null,capture_duty:'reception',capture_all_customers:false,capture_customer_ids:[]}),{customer,dentist}).allowed,false);
});

test('contexto legado lab_admin global delega pagos pero no captura por recepción implícita',()=>{
 const c=ctx('lab_admin',{customer_id:null,permissions:['orders.read','payments.manual.delegate'],capture_duty:null});
 assert.ok(c);assert.equal(authorizeCaptureReferences(c,{customer,dentist}).allowed,false);
});
