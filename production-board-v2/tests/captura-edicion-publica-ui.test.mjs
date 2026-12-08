import test from'node:test';import assert from'node:assert/strict';import{prepararEdicionPublica as prepare,solicitudEdicionPublica}from'../apps/web/src/components/captura/edicionPublicaUI.mjs';import{firmaVistaPortal}from'../apps/web/src/components/captura/portal-cotizacion-ui.mjs';
const order={order_id:'propio',admin_revision:'4'},edit={context_id:'ctx',reason:'Cambio clínico confirmado'},capabilities={can_edit:true,can_resend:true,requires_acceptance:false},request=solicitudEdicionPublica(order,edit),base={order,edit,capabilities,request};
test('personal no envía referencia ni importes y requiere confirmación explícita',()=>{assert.ok(prepare({...base,money:false,staffConfirmed:false}).error);assert.deepEqual(prepare({...base,money:false,staffConfirmed:true,reenviar:true}).body,{edit,expected_admin_revision:'4',reenviar:true,quote_reference:null,acceptance_commitments:[]});});
test('monetario liga referencia a propuesta exacta y aceptación',()=>{const view={confirmed:true,signature:firmaVistaPortal(request),result:{quote_reference:'opaca'}};assert.equal(prepare({...base,money:true,view}).body.quote_reference,'opaca');assert.ok(prepare({...base,money:true,view:{...view,confirmed:false}}).error);assert.ok(prepare({...base,money:true,request:{...request,body:{edit:{...edit,reason:'otro'}}},view}).error);});
test('rechaza aceptación pendiente de compromisos y reenvío sin capacidad',()=>{assert.ok(prepare({...base,money:false,staffConfirmed:true,capabilities:{...capabilities,requires_acceptance:true}}).error);assert.ok(prepare({...base,money:false,staffConfirmed:true,reenviar:true,capabilities:{...capabilities,can_resend:false}}).error);});
test('el laboratorio guarda sin motivo y sin casilla; la clínica sigue obligada a explicar el cambio',()=>{
 const sinMotivo={...edit,reason:''},req=solicitudEdicionPublica(order,sinMotivo);
 assert.equal(prepare({...base,edit:sinMotivo,request:req,money:false,staffConfirmed:false,laboratory:true}).body.edit.reason,'');
 assert.ok(prepare({...base,edit:sinMotivo,request:req,money:false,staffConfirmed:true}).error);
 assert.ok(prepare({...base,edit:{...edit,reason:'x'.repeat(501)},money:false,laboratory:true}).error);
});
