import {test} from 'node:test';
import assert from 'node:assert/strict';
import {compactarCorteOrdenes,expandirCorteOrdenes,compactarBloqueOrdenes,compactarBloqueOrdenesAsync,expandirBloqueOrdenes} from '../apps/api/src/dominio/corte-ordenes.js';

test('la compresión asíncrona conserva unicode, dinero y bloques mayores a ocho MiB',async()=>{
 const small=Array.from({length:50},(_,i)=>({id:`UP-${i}`,monto:'123.40',nombre:'Órdenes · SINTÉTICO',detalle:'contenido '.repeat(100)}));
 assert.deepEqual(expandirBloqueOrdenes(await compactarBloqueOrdenesAsync(small)),small);
 const large=[{detalle:'x'.repeat(8*1024*1024),monto:'0.01'}];
 const block=await compactarBloqueOrdenesAsync(large);
 assert.ok(Array.isArray(block.__items),'el bloque grande queda íntegro en JSON');
 assert.deepEqual(expandirBloqueOrdenes(block),large);
});

test('el corte compacto conserva el JSON público, los importes y los trabajos de cada orden',()=>{
  const items=[{order_id:'uno',economy:{visible:true,amount:'900719925474099.99'},works:[{work_id:'a',name:'Ácido',quantity:'2.50'}],stations:[],cancelled_at:null},
    {order_id:'dos',economy:{visible:false},works:[],stations:['fija'],optional:undefined}];
  const summary={total:2,counts:{all:2},today:'2026-10-10'};
  const stored=JSON.parse(JSON.stringify(compactarCorteOrdenes(items,summary)));
  assert.deepEqual(expandirCorteOrdenes({...stored.summary,items:stored.items}),JSON.parse(JSON.stringify({...summary,items})));
  assert.deepEqual(expandirCorteOrdenes({...summary,items}),{...summary,items});
});

test('la compresión privada es sin pérdida, admite bloques anteriores y no recorta bloques grandes',()=>{
  const items=Array.from({length:50},(_,i)=>({id:i,text:'Ácido · EJEMPLO '.repeat(20),amount:'123.40'}));
  assert.deepEqual(expandirBloqueOrdenes(JSON.parse(JSON.stringify(compactarBloqueOrdenes(items)))),items);
  assert.deepEqual(expandirBloqueOrdenes({__items:items}),items);
  const large=[{text:'x'.repeat(8*1024*1024+1)}];
  assert.deepEqual(expandirBloqueOrdenes(compactarBloqueOrdenes(large)),large);
});

test('los UUID y las fechas conservan exactamente sus valores públicos',()=>{
  const items=[{order_id:'12345678-abcd-4000-8000-000000000001',works:[{work_id:'12345678-abcd-4000-8000-000000000002',quantity:'1.00'}],
    economy:{visible:true,charge_id:'12345678-abcd-4000-8000-000000000003',due_date:'2026-10-10'},submitted_day:'2026-10-10'},
    {order_id:'12345678-ABCD-4000-8000-000000000004',works:[],economy:{visible:true,charge_id:null,due_date:null},submitted_day:'2026-10-10'}];
  const stored=JSON.parse(JSON.stringify(compactarCorteOrdenes(items,{total:2})));
  assert.deepEqual(expandirCorteOrdenes({...stored.summary,items:stored.items}).items,items);
});

test('los valores únicos excedentes quedan completos y el diccionario permanece acotado',()=>{
  const items=Array.from({length:700},(_,i)=>({order_id:String(i),customer_name:`Cliente ${i}`,dentist_name:`Dentista ${i}`,works:[],economy:{visible:false}}));
  const stored=JSON.parse(JSON.stringify(compactarCorteOrdenes(items,{total:items.length})));
  assert.equal(stored.summary.__orders_values.length,512);
  assert.deepEqual(expandirCorteOrdenes({...stored.summary,items:stored.items}).items,items);
});
