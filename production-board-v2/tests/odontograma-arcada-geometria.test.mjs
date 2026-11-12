import {test} from 'node:test';import assert from 'node:assert/strict';
import {posicionArcada} from '../apps/web/src/components/captura/arcadaGeometria.mjs';
test('Odontograma en arcada: ningún diente de 42 px se encima con otro y todos caben en el lienzo de 660×560',()=>{
 for(const total of [16,10])for(const arch of ['superior','inferior']){
  const ps=[...Array(total)].map((_,i)=>posicionArcada(i,total,arch));
  for(let i=0;i<total;i++){
   assert.ok(ps[i].x>=0&&ps[i].x+42<=660&&ps[i].y>=0&&ps[i].y+42<=560,`${arch} ${i} fuera del lienzo`);
   for(let j=i+1;j<total;j++)assert.ok(Math.max(Math.abs(ps[i].x-ps[j].x),Math.abs(ps[i].y-ps[j].y))>=44,`${arch} ${i}/${j} encimados`);
  }
 }
});
