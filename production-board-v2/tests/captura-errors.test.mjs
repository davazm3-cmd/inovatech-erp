import test from 'node:test';
import assert from 'node:assert/strict';
import {z} from 'zod';
import {parseCaptura,detallesRechazo,proyectarRechazo} from '../apps/api/src/captura-errors.js';
import {orderBody} from '../apps/api/src/contracts.js';
import {receiptFrom} from '../apps/api/src/comun.js';
import {operationReceipt} from '../apps/api/src/order-projections.js';
const id='00000000-0000-4000-8000-000000000001';
const work=()=>({client_work_key:id,category:'fija',catalog_item_id:id,catalog_item_version:'1',quantity:'1',unit:'pieza',details_schema_version:'sin-detalles-v1',details:{}});
test('R218: todos los problemas de cabecera/trabajos sin reenviar datos del paciente',()=>{
 const body={header:{patient_reference:'P'.repeat(301),requesting_dentist_id:id,instructions:'I'.repeat(10001),precio:'NO_REPRODUCIR'},works:[{...work(),instructions:'W'.repeat(10001)},{...work(),client_work_key:'00000000-0000-4000-8000-000000000002',description:'D'.repeat(10001)}]};
 let e;try{parseCaptura(orderBody,body);}catch(error){e=error;}
 assert.equal(e.status,400);assert.equal(e.code,'DATOS_INVALIDOS');
 assert.equal(e.field_errors.length,3);assert.equal(e.work_errors.length,2);
 assert.equal(e.message,'Revisa los datos marcados: hay 5 problema(s).');
 assert.deepEqual(e.work_errors.map(w=>w.trabajo),[1,2]);
 assert.equal(e.field_errors[0].actual,301);assert.equal(e.field_errors[0].maximo,300);
 assert.ok(!JSON.stringify(e).includes('NO_REPRODUCIR'));assert.ok(!JSON.stringify(e).includes('P'.repeat(100)));
});
test('R218: replay y acuse mantienen detalles cerrados, sin JSON de cuerpo/contexto',()=>{
 const input={code:'DATOS_INVALIDOS',message:'Revisa los datos marcados: hay 1 problema(s).',operation_id:id,subcode:'FORMATO_INVALIDO',
 field_errors:[{campo:'header.dentition',codigo:'CAMPO_OBLIGATORIO',mensaje:'Elige la dentición.',input:'NO_REPRODUCIR'}],work_errors:[],patient:'NO_REPRODUCIR',current_revision:'12'};
 const expected={code:input.code,message:input.message,operation_id:id,subcode:input.subcode,field_errors:[{campo:'header.dentition',codigo:'CAMPO_OBLIGATORIO',mensaje:'Elige la dentición.'}],work_errors:[],current_revision:'12'};
 assert.deepEqual(proyectarRechazo(input),expected);assert.deepEqual(receiptFrom({ok:z.boolean()})(input),expected);assert.deepEqual(operationReceipt(input),expected);
 assert.deepEqual(detallesRechazo({subcode:'mal-formado',arbitrary:'NO_REPRODUCIR'}),{});
 assert.deepEqual(operationReceipt({code:'NO_AUTORIZADO',operation_id:id}),{code:'NO_AUTORIZADO',operation_id:id});
});
