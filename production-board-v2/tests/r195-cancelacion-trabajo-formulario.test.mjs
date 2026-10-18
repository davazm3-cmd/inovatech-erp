import test from 'node:test';
import assert from 'node:assert/strict';
import {prepararCancelacionTrabajo} from '../apps/web/src/components/captura/cancelacionTrabajoFormulario.mjs';

const a='00000000-0000-4000-8000-000000000001',b='00000000-0000-4000-8000-000000000002';
const order={order_id:a,revision:'7',admin_revision:'3',cycle:{frozen_at:'2026-10-12T00:00:00Z'},works:[{work_id:a,work_revision:'2'},{work_id:b,work_revision:'1'}]};
const metadata={context_id:b,revision:'7',admin_revision:'3',capabilities:{cancelar:{allowed:true}},cancellation_reasons:[{code:'duplicada',requires_related_order:true}],related_orders:[{order_id:b}]};
const input={order,metadata,workId:a,reasonCode:'duplicada',reasonText:' Pedido duplicado ',relatedOrderId:b};

test('cancelación individual envía revisiones de las tres entidades y vínculo validado',()=>{
 const prepared=prepararCancelacionTrabajo(input);
 assert.equal(prepared.path,`/captura/ordenes/${a}/trabajos/${a}/cancelacion`);
 assert.deepEqual(prepared.body,{context_id:b,expected_revision:'3',expected_order_revision:'7',expected_work_revision:'2',reason_code:'duplicada',reason_text:'Pedido duplicado',related_order_id:b});
});

test('último trabajo, revisión obsoleta y orden relacionada invisible bloquean el comando',()=>{
 assert.match(prepararCancelacionTrabajo({...input,order:{...order,works:[order.works[0]]}}).error,/último trabajo/);
 assert.match(prepararCancelacionTrabajo({...input,metadata:{...metadata,revision:'8'}}).error,/cambió/);
 assert.match(prepararCancelacionTrabajo({...input,relatedOrderId:a}).error,/relacionada/);
});
