import {test} from 'node:test';
import assert from 'node:assert/strict';
import {hashCanonical,snapshotFinancieroCotizacion,diferenciasCotizacionVista} from '../shared/captura-cotizacion-referencia-codec.mjs';
function fixture(id='work-preview',price='100.00'){
 return{mapping:[{work_id:id,client_work_key:'logical-work'}],built:{commercialRevision:'3',input:{politicas:{precios:{revision:'4'}},trabajos:[{id,revision:'2',urgente:false,urgencia_pct:null}]}},
  quote:{estado:'cotizada',total:price,pendientes:[],trabajos:[{id,subtotal:price,total:price,lineas:[{id:'stable-line:concepto:unico',precio_unitario:price,neto:price}]}]}};
}
test('canonical key order is stable and money stays exact strings',()=>{
 assert.equal(hashCanonical({a:'100.00',b:'0.10'}),hashCanonical({b:'0.10',a:'100.00'}));
 assert.notEqual(hashCanonical({a:'100.00'}),hashCanonical({a:'100.01'}));
});
test('preview rollback-generated IDs and real edit IDs have same financial witness',()=>{
 const preview=snapshotFinancieroCotizacion(fixture()),actual=snapshotFinancieroCotizacion(fixture('work-actual'));
 assert.deepEqual(preview,actual);assert.equal(preview.quote.total,'100.00');assert.equal(preview.quote.trabajos[0].id,'logical-work');
});
test('price/policy/pending changes invalidate exact financial witness',()=>{
 const base=snapshotFinancieroCotizacion(fixture()),changed=snapshotFinancieroCotizacion(fixture('work-preview','100.01'));
 assert.notEqual(hashCanonical(base),hashCanonical(changed));
 const policy=structuredClone(base);policy.input.politicas.precios.revision='5';assert.notEqual(hashCanonical(base),hashCanonical(policy));
 const pending=structuredClone(base);pending.quote.total=null;pending.quote.pendientes=[{codigo:'URGENCIA_SIN_PORCENTAJE',trabajo_id:'logical-work'}];assert.notEqual(hashCanonical(base),hashCanonical(pending));
});
test('difference evidence names changed/removed lines without fabricating zero',()=>{
 const before=snapshotFinancieroCotizacion(fixture()),after=snapshotFinancieroCotizacion(fixture('work-actual','100.01'));
 const diff=diferenciasCotizacionVista(before,after);assert.equal(diff.lineas.length,1);assert.equal(diff.total_anterior,'100.00');assert.equal(diff.total_actual,'100.01');
 after.quote.trabajos[0].lineas=[];const removed=diferenciasCotizacionVista(before,after);assert.equal(removed.lineas[0].actual,null);
});
test('incomplete/ambiguous work mapping cannot produce a quote reference',()=>{
 const f=fixture();f.mapping=[];assert.throws(()=>snapshotFinancieroCotizacion(f),/Missing or ambiguous/);
});
