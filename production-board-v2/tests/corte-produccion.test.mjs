import {test} from 'node:test';
import assert from 'node:assert/strict';
import {compactarCorteProduccion,expandirCorteProduccion} from '../apps/api/src/dominio/corte-produccion.js';
test('el corte comparte rutas sin cambiar filas, incluso al cruzar JSON y páginas',()=>{
 const nodes=[{ordinal:1,label:'Estación · EJEMPLO',estimated_minutes:'30.00'}];
 const quality={paso:'PENDIENTE',monto:'1.20',ncIds:[]};
 const items=[{id:'UP-1',nodes,monto:'1.20',calidad:quality,order:null},{id:'UP-2',nodes,monto:null,calidad:{...quality},order:{id:'orden'}},{id:'pendiente',nodes:[],pendiente:true}];
 const compact=compactarCorteProduccion(items,{total:3});
 assert.equal(compact.summary.__production_nodes.length,2);
 assert.equal(compact.summary.__production_values.length,1);
 const stored=JSON.parse(JSON.stringify(compact));
 for(const [from,to] of [[0,2],[2,3]]){
  const part=stored.items.slice(from,to);
  const page=expandirCorteProduccion({...stored.summary,items:part});
  assert.deepEqual(page.items,items.slice(from,to));
  assert.ok(!('__production_nodes' in page));assert.ok(page.items.every(i=>!('__nodes_ref' in i)));
  assert.ok(!('__production_columns' in page));assert.ok(page.items.every(i=>!('__schema' in i) && !('__values' in i)));
  assert.ok(!('__production_values' in page));assert.ok(!('__production_value_fields' in page));
 }
});
test('los cortes anteriores se leen sin transformaciones',()=>{
 const page={items:[{id:'UP-1',nodes:[]}],total:1};assert.deepEqual(expandirCorteProduccion(page),page);
 const previous={__production_nodes:[[]],__production_columns:[['id','order']],items:[{__schema:0,__values:['UP-1',{id:'orden'}],__nodes_ref:0}],total:1};
 assert.deepEqual(expandirCorteProduccion(previous),{items:[{id:'UP-1',order:{id:'orden'},nodes:[]}],total:1});
});
