import {test} from 'node:test';
import assert from 'node:assert/strict';
import {compactarCorteProduccion,expandirCorteProduccion} from '../apps/api/src/dominio/corte-produccion.js';

test('el esquema consecutivo conserva cambios de campos, orden y valores undefined',()=>{
 const items=[{id:'1',monto:'0.01'},{id:'2',monto:'123.40'},{monto:'0.02',id:'3'},
  {id:'4',monto:undefined},{id:'5',monto:null},{id:'6',monto:'2.00'}];
 const compact=JSON.parse(JSON.stringify(compactarCorteProduccion(items,{})));
 assert.deepEqual(expandirCorteProduccion({...compact.summary,items:compact.items}).items,JSON.parse(JSON.stringify(items)));
});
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

test('proyectar la orden dentro del codec conserva el DTO y omite los campos que ya omitía el corte',()=>{
 const items=[{id:'UP-1',order:{id:'orden',code:'ORD-SINTETICA',patient:'Ejemplo',doctor:'Ejemplo',customerName:'Ejemplo',
   clinicaId:null,independiente:true,today:false,work:'No se publica en esta vista'},monto:'123.40'},
  {id:'UP-2',order:null,monto:null}];
 const expected=items.map(u=>({...u,order:u.order?{id:u.order.id,code:u.order.code,patient:u.order.patient,doctor:u.order.doctor,
   customerName:u.order.customerName,clinicaId:u.order.clinicaId,independiente:u.order.independiente,today:u.order.today}:null}));
 const compact=JSON.parse(JSON.stringify(compactarCorteProduccion(items,{}, {proyectarOrden:true})));
 assert.deepEqual(expandirCorteProduccion({...compact.summary,items:compact.items}).items,expected);
 assert.equal(items[0].order.work,'No se publica en esta vista','no muta las fuentes');
});
