import test from 'node:test';
import assert from 'node:assert/strict';
import {validateQuantity,validateSnapshot,validateResolutionDemand,effectiveDemand,checkCatalog,DemandError} from '../src/effective-demand.js';
const U=n=>`00000000-0000-4000-8000-00000000000${n}`;
const W='a1a1a1a1-0000-4000-8000-000000000001';
const content=(demand)=>({work_ids:demand.map(w=>w.work_id),demand,warehouse_id:W});
const snap=()=>validateSnapshot(content([{work_id:U(1),category:'fija',lines:[{sku_id:U(5),quantity:'2',unit:'disco'}]},{work_id:U(2),category:'removible',lines:[]},{work_id:U(3),category:'implante',lines:[{sku_id:U(6),quantity:'1',unit:'g'}]}]));
test('ED01 quantities: textual numeric(14,4) contract, no exponent, no excess precision, strictly positive',()=>{
 for(const ok of ['1','0.5','2.0000','9999999999.9999','0.0001']) assert.equal(validateQuantity(ok,'t'),ok);
 for(const bad of ['0','0.0000','-1','1e3','1E3','Infinity','NaN','.5','5.','01','1.00001','12345678901','1,5',' 1',1,null,undefined,'']) assert.throws(()=>validateQuantity(bad,'t'),e=>e instanceof DemandError&&e.code==='RESOLUCION_INCONSISTENTE');
});
test('ED02 snapshot validation: ids, categories, duplicates and work_ids/demand correspondence',()=>{
 assert.equal(snap().demand.length,3);
 const bad=[
  [{work_ids:[U(1)],demand:[],warehouse_id:W},/work_ids declara 1/],
  [{...content([{work_id:U(1),category:'fija',lines:[]}]),work_ids:[U(1),U(1)]},/repetido en work_ids/],
  [{work_ids:[U(1)],demand:[{work_id:U(1),category:'fija',lines:[]},{work_id:U(1),category:'fija',lines:[]}],warehouse_id:W},/repetido en demand/],
  [content([{work_id:U(1),category:'otra',lines:[]}]),/categoría no admitida/],
  [content([{work_id:U(1),category:'fija',lines:[{sku_id:U(5),quantity:'1',unit:'g'},{sku_id:U(5),quantity:'1',unit:'g'}]}]),/SKU .* repetido/],
  [content([{work_id:U(1),category:'fija',lines:[{sku_id:U(5),quantity:'1e2',unit:'g'}]}]),/cantidad inválida/],
  [content([{work_id:U(1),category:'fija',lines:[{sku_id:U(5),quantity:'1',unit:'g',warehouse_id:W}]}]),/campos no admitidos: warehouse_id/],
  [{...content([]),warehouse_id:'x'},/warehouse_id/],
  [{work_ids:[U(1)],demand:[{work_id:U(2),category:'fija',lines:[]}],warehouse_id:W},/en demand pero no en work_ids/],
 ];
 for(const [c,re] of bad) assert.throws(()=>validateSnapshot(c),e=>e.code==='SNAPSHOT_INCONSISTENTE'&&re.test(e.message),String(re));
});
test('ED03 resolution validation: partial by work, foreign/duplicate works, duplicate skus, fields altering identity, critical works emptied',()=>{
 const s=snap();
 assert.deepEqual(validateResolutionDemand([{work_id:U(2),lines:[{sku_id:U(6),quantity:'20',unit:'g'}]}],s),[{work_id:U(2),lines:[{sku_id:U(6),quantity:'20',unit:'g'}]}]);
 const bad=[
  [[],/lista no vacía/],[{},/lista no vacía/],
  [[{work_id:U(4),lines:[]}],/ajeno al evento/],
  [[{work_id:U(2),lines:[{sku_id:U(6),quantity:'1',unit:'g'}]},{work_id:U(2),lines:[{sku_id:U(6),quantity:'1',unit:'g'}]}],/work_id repetido/],
  [[{work_id:U(2),lines:[{sku_id:U(6),quantity:'1',unit:'g'},{sku_id:U(6),quantity:'2',unit:'g'}]}],/SKU .* repetido/],
  [[{work_id:U(2),category:'servicios',lines:[]}],/campos no admitidos: category/],
  [[{work_id:U(2),lines:[{sku_id:U(6),quantity:'1',unit:'g',warehouse_id:W}]}],/campos no admitidos: warehouse_id/],
  [[{work_id:U(2),lines:[]}],/crítico .* quedaría sin líneas/],
  [[{work_id:U(1),lines:[{sku_id:U(6),quantity:'0',unit:'g'}]}],/no positiva/],
  [[{work_id:U(1),lines:[{sku_id:U(6),quantity:'1.12345',unit:'g'}]}],/cantidad inválida/],
  [[{work_id:'not-a-uuid',lines:[]}],/work_id inválido/],
 ];
 for(const [r,re] of bad) assert.throws(()=>validateResolutionDemand(r,s),e=>e.code==='RESOLUCION_INCONSISTENTE'&&re.test(e.message),String(re));
});
test('ED04 effective demand: replaced works lose all snapshot lines, untouched works keep them, nothing added or removed, critical empties fail',()=>{
 const s=snap();
 const eff=effectiveDemand(s,[{work_id:U(2),lines:[{sku_id:U(6),quantity:'20',unit:'g'}]}]);
 assert.deepEqual(eff.map(w=>[w.work_id,w.replaced,w.lines.length]),[[U(1),false,1],[U(2),true,1],[U(3),false,1]]);
 assert.throws(()=>effectiveDemand(s,null),e=>e.code==='DEMANDA_CRITICA_VACIA'&&/00000000-0000-4000-8000-000000000002/.test(e.message));
 const replaced=effectiveDemand(s,[{work_id:U(1),lines:[{sku_id:U(7),quantity:'3',unit:'g'}]},{work_id:U(2),lines:[{sku_id:U(6),quantity:'1',unit:'g'}]}]);
 assert.deepEqual(replaced[0].lines,[{sku_id:U(7),quantity:'3',unit:'g'}]);
});
test('ED05 catalog check: unknown sku or unit mismatch',()=>{
 const demand=[{work_id:U(1),lines:[{sku_id:U(5),quantity:'1',unit:'disco'}]}];
 checkCatalog(demand,[{id:U(5),unit:'disco'}]);
 assert.throws(()=>checkCatalog(demand,[]),/inexistente/);
 assert.throws(()=>checkCatalog(demand,[{id:U(5),unit:'g'}]),/incompatible/);
});
