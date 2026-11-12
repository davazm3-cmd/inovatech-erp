import test from 'node:test';import assert from 'node:assert/strict';
import {casosReferencia,resultadosReferencia,casosVinculados,entradaCasoSimple,faltaBindingCaso} from './captura-paridad-binding.mjs';
test('fixtures originales contienen70casos39sondas y el binding preparado declara28casos sin ocultar pendientes',()=>{
 assert.equal(casosReferencia.length,70);assert.equal(resultadosReferencia.sondas.length,39);assert.equal(casosVinculados.length,28);
 assert.equal(casosReferencia.filter(c=>faltaBindingCaso(c)).length,42);
 for(const c of casosVinculados)assert.ok(entradaCasoSimple(c).trabajos.length);
});
test('entrada no se obtiene de esperado; provisional/definitiva CAS029 permanecen trabajos separados',()=>{
 const source=casosReferencia.find(c=>c.id==='CASO-029'),before=entradaCasoSimple(source),altered=structuredClone(source);altered.esperado={subtotal:1,total:1,desglose:[{cantidad:999,precio_unitario:1}]};
 assert.deepEqual(entradaCasoSimple(altered),before);assert.equal(before.trabajos.length,2);
 assert.equal(before.trabajos.find(w=>w.id.endsWith(':corona')).lineas.find(l=>l.clase==='principal').cantidad,'6');
 assert.equal(before.trabajos.find(w=>w.id.endsWith(':provisional_pmma')).lineas.some(l=>l.clase==='material'),false);
});
