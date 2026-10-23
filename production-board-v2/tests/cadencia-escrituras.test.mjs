import test from 'node:test';
import assert from 'node:assert/strict';
import {ejecutarCadenciaEscrituras} from '../dev/erp/volumen/cadencia-escrituras.mjs';

test('no inicia otro ciclo cuya pausa llega a la frontera o la supera',async()=>{
  for(const intervaloMs of [100,360]){
    let t=0;const starts=[],waits=[];
    const n=await ejecutarCadenciaEscrituras({deadline:100,intervaloMs,ahora:()=>t,
      escribir:async()=>{starts.push(t);},esperar:async ms=>{waits.push(ms);t+=ms-0.1;}});
    assert.equal(n,1);assert.deepEqual(starts,[0]);assert.deepEqual(waits,[]);
  }
});
test('reintenta temporizador temprano y respeta pausa desde final del ciclo',async()=>{
  let t=0,early=true;const starts=[];
  const n=await ejecutarCadenciaEscrituras({deadline:105,intervaloMs:50,ahora:()=>t,
    escribir:async()=>{starts.push(t);t+=10;},esperar:async ms=>{t+=early?ms-0.25:ms;early=false;}});
  assert.equal(n,2);assert.deepEqual(starts,[0,60]);
});
test('temporizador tardío que cruza deadline no ejecuta otra escritura',async()=>{
  let t=0;const starts=[];
  const n=await ejecutarCadenciaEscrituras({deadline:100,intervaloMs:60,ahora:()=>t,
    escribir:async()=>{starts.push(t);},esperar:async()=>{t=101;}});
  assert.equal(n,1);assert.deepEqual(starts,[0]);
});
