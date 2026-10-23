import test from'node:test';import assert from'node:assert/strict';import{referenciaMotivoCancelacionCaptura}from'../shared/captura-cancelacion-motivo.mjs';const actorId='a0000000-0000-4000-8000-000000000001',operationId='a0000000-0000-4000-8000-000000000002';
test('hasta400 transmite motivo completo; no recorta espacios internos',()=>{const reason='a '.repeat(199)+'ab';assert.equal(reason.length,400);assert.equal(referenciaMotivoCancelacionCaptura(' '+reason+' ',{actorId,operationId}),reason);});
test('401–500 transmite referencia explícita exacta al ledger, nunca texto clínico parcial',()=>{for(const n of[401,499,500]){const reason='x'.repeat(n),reference=referenciaMotivoCancelacionCaptura(reason,{actorId,operationId});assert.ok(reference.includes(actorId));assert.ok(reference.includes(operationId));assert.ok(reference.startsWith('Motivo íntegro en historia de cancelación'));assert.ok(reference.length<200);assert.ok(!reference.includes('xxxxx'));}});
test('501, vacío o referencia ambigua se rechazan antes de vecinos',()=>{for(const reason of[' ','x'.repeat(501)])assert.throws(()=>referenciaMotivoCancelacionCaptura(reason,{actorId,operationId}),RangeError);assert.throws(()=>referenciaMotivoCancelacionCaptura('x'.repeat(500),{actorId:'ambiguo',operationId}),TypeError);});
test('R-220: 400 astrales se conservan y 500 se referencian por puntos de código',()=>{
 const face='😀';assert.equal(referenciaMotivoCancelacionCaptura(`\u00a0${face.repeat(400)}\u00a0`,{actorId,operationId}),face.repeat(400));
 const reference=referenciaMotivoCancelacionCaptura(face.repeat(500),{actorId,operationId});assert.ok(reference.includes(operationId));
 assert.throws(()=>referenciaMotivoCancelacionCaptura(face.repeat(501),{actorId,operationId}),RangeError);
 assert.throws(()=>referenciaMotivoCancelacionCaptura('\u00a0', {actorId,operationId}),RangeError);
});
