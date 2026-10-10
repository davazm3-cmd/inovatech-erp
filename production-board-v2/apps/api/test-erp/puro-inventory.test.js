import test from 'node:test';
import assert from 'node:assert/strict';
import {balanceLockOrder,lockStockKeys,demandSnapshot,inventoryReservationConsumer,DEMANDA_MAXIMA} from '../src/inventory.js';
// Pure doubles: verify ordering and query shape, not PostgreSQL behaviour.
const key=(s,l,w)=>({sku_id:s,lot_id:l,warehouse_id:w});
test('INV01 lockStockKeys is the single entry point: advisory locks by sorted sku, then balance rows in stable (sku, lot, warehouse) order',async()=>{
 const rows=[key('c','1','w'),key('a','2','w'),key('a','1','w'),key('b','1','w'),key('a','1','v')];
 const expected=[key('a','1','v'),key('a','1','w'),key('a','2','w'),key('b','1','w'),key('c','1','w')];
 assert.deepEqual(balanceLockOrder(rows),expected);assert.deepEqual(rows[0],key('c','1','w'));
 const log=[];
 const client={async query(sql,args){
  if(sql.includes('stock_key_lock')){log.push('advisory '+args[2]);return {rows:[]};}
  if(sql.includes('sku_id=ANY')){assert.deepEqual(args[2],['a','b','c']);return {rows};}
  assert.ok(sql.includes('FOR UPDATE'));log.push('row '+args[1]+args[2]+args[3]);return {rows:[{on_hand:'1'}]};}};
 const locked=await lockStockKeys(client,{labId:'L'},'w',['c','b','a','c']);
 assert.deepEqual(log,['advisory a','advisory b','advisory c','row a1v','row a1w','row a2w','row b1w','row c1w']);
 assert.equal(locked.length,5);
 assert.deepEqual(await lockStockKeys(client,{labId:'L'},'w',[]),[]);
});
test('INV02 demand snapshot multiplies in SQL, distinguishes empty recipe from no recipe and flags material categories',async()=>{
 const calls=[];
 const client={async query(sql,args){calls.push({sql,args});
  assert.ok(sql.includes('ORDER BY l.sku_id FOR SHARE OF r'));assert.ok(sql.includes('LEFT JOIN recipe_lines'));
  // H-04: la demanda se normaliza a escala 4 en SQL (receta × cantidad, o cantidad ÷ rendimiento) y se marca la que no cabe.
  assert.ok(sql.includes('round(CASE WHEN l.yield_pieces IS NULL THEN l.quantity*$4::numeric ELSE $4::numeric/l.yield_pieces END,4)'));
  assert.ok(sql.includes('q.quantity<=0 OR q.quantity>$5::numeric'));
  if(args[1]==='with-recipe')return {rows:[{recipe_version:'1',sku_id:'S1',sku_code:'SKU-A',unit:'g',per_unit:'5.0000',quantity:'10.0000',route_node:'colado',fuera_de_rango:false}]};
  if(args[1]==='empty-recipe')return {rows:[{recipe_version:'2',sku_id:null,sku_code:null,unit:null,per_unit:null,quantity:null,route_node:null}]};
  return {rows:[]};}};
 const works=[{work_id:'W1',client_work_key:'K1',category:'fija',catalog_item_id:'with-recipe',catalog_item_version:'1',quantity:'2'},
  {work_id:'W2',client_work_key:'K2',category:'removible',catalog_item_id:'empty-recipe',catalog_item_version:'1',quantity:'1'},
  {work_id:'W3',client_work_key:'K3',category:'implante',catalog_item_id:'no-recipe',catalog_item_version:'3',quantity:'1'},
  {work_id:'W4',client_work_key:'K4',category:'servicios',catalog_item_id:'no-recipe',catalog_item_version:'1',quantity:'1'}];
 const demand=await demandSnapshot(client,{labId:'L'},works);
 assert.deepEqual(calls.map(c=>c.args),[['L','with-recipe','1','2',DEMANDA_MAXIMA],['L','empty-recipe','1','1',DEMANDA_MAXIMA],['L','no-recipe','3','1',DEMANDA_MAXIMA],
  ['L','no-recipe','1','1',DEMANDA_MAXIMA]]);
 assert.deepEqual(demand.map(d=>[d.work_id,d.recipe_version,d.lines.length,d.warnings]),[
  ['W1','1',1,[]],['W2','2',0,['empty_recipe_detected']],['W3',null,0,['empty_recipe_detected']],['W4',null,0,[]]]);
 assert.deepEqual(demand[0].lines,[{sku_id:'S1',sku_code:'SKU-A',quantity:'10.0000',unit:'g',per_unit:'5.0000',route_node:'colado'}]);
 assert.equal(demand[0].work_quantity,'2');assert.equal(demand[0].category,'fija');
});
test('INV08 H-04: una línea de demanda que a escala 4 queda en cero o no cabe en numeric(14,4) rechaza la captura con 422 (nunca se congela)',async()=>{
 assert.equal(DEMANDA_MAXIMA,'9999999999.9999');
 const client={async query(){return {rows:[{recipe_version:'1',sku_id:'S1',sku_code:'SKU-A',unit:'g',per_unit:'0.0001',quantity:'0.0000',route_node:null,fuera_de_rango:true}]};}};
 await assert.rejects(demandSnapshot(client,{labId:'L'},[{work_id:'W1',client_work_key:'K1',category:'fija',catalog_item_id:'x',catalog_item_version:'1',quantity:'0.01'}]),
  e=>e.status===422&&e.code==='CANTIDAD_INVALIDA'&&/0\.0000 de SKU-A/.test(e.message));
});
// Consumer double over a fake client: only frozen data are read (event content, selected
// resolution version, works, warehouse, skus), locks go through the single entry point in sku
// order, reservations are inserted without ON CONFLICT and the exact postcondition runs.
const W='a1a1a1a1-0000-4000-8000-000000000001';
const U=n=>`00000000-0000-4000-8000-00000000000${n}`;
function consumerClient({resolution=null,check={expected_rows:0,actual_rows:0,missing:0,extra:0},skus=[{id:U(1),unit:'g'},{id:U(2),unit:'disco'}],ownedWorks=null,orden={aprobada:true,cancelada:false},cerrados={}}={}) {
 const log=[];
 return {log,async query(sql,args=[]){
  // D1: el consumidor lee el estado de la orden (aprobada o cancelada) antes de reservar.
  if(sql.includes('FROM order_admin')){log.push('orden');return {rows:orden?[orden]:[]};}
  // H-13: después, qué trabajos con líneas ya están cerrados (entregados, cancelados o retirados).
  if(sql.includes('FROM production_units')){log.push('cierres');return {rows:args[1].map(id=>({work_id:id,cierre:cerrados[id]??null}))};}
  if(sql.includes('AT TIME ZONE')){return {rows:[{at:'2026-09-26T12:00:00Z',lab_date:'2026-09-26'}]};}
  if(sql.includes('FROM stock_balances b JOIN stock_lots')){log.push('availability '+args[2]);return {rows:[{e:'5.0000',c:'0',l:'5.0000'}]};}
  if(sql.includes('$1::numeric<=$2::numeric')){return {rows:[{ok:true}]};}
  if(sql.includes('FROM works')){log.push('works');return {rows:(ownedWorks??args[2]).map(id=>({id}))};}
  if(sql.includes('FROM warehouses')){log.push('warehouse '+args[1]);return {rows:[{id:args[1]}]};}
  if(sql.includes('FROM event_resolutions')){log.push('resolution v'+args[2]);return {rows:resolution?[resolution]:[]};}
  if(sql.includes('FROM skus')){log.push('skus');return {rows:skus};}
  if(sql.includes('stock_key_lock')){log.push('lock '+args[2]);return {rows:[]};}
  if(sql.includes('sku_id=ANY')&&sql.includes('FROM stock_balances')){return {rows:[]};}
  if(sql.startsWith('INSERT INTO stock_reservations')){assert.ok(!sql.includes('ON CONFLICT'));log.push('reserve '+args[3]+' '+args[4]+' '+args[6]+' '+args[5]);return {rows:[{status:'reservada'}]};}
  if(sql.includes('EXCEPT ALL')){log.push('postcondition '+JSON.parse(args[4]).length);const n=JSON.parse(args[4]).length;return {rows:[{...check,expected_rows:check.expected_rows||n,actual_rows:check.actual_rows||n}]};}
  if(/recipe/i.test(sql)) throw new Error('consumer must never read recipes: '+sql);
  throw new Error('unexpected '+sql);}};
}
const cfg={labId:'L',laboratoryTimezone:'Etc/UTC'};
const snapshotWork=(id,category,lines)=>({work_id:id,category,lines});
const event=(demand,extra={})=>({id:U(9),laboratory_id:'L',order_id:U(8),type:'orden_enviada',schema_version:'2',selected_resolution_version:null,
 content:{work_ids:demand.map(w=>w.work_id),demand,warehouse_id:W,...extra}});
test('INV03 snapshot-only event: locks by sku order once, reserves every line, postcondition runs, resolution_version null',async()=>{
 const c=consumerClient();
 const out=await inventoryReservationConsumer(c,cfg,event([
  snapshotWork(U(3),'fija',[{sku_id:U(2),quantity:'1.0000',unit:'disco'},{sku_id:U(1),quantity:'2.0000',unit:'g'}]),
  snapshotWork(U(4),'servicios',[])]));
 assert.deepEqual(c.log,['works','warehouse '+W,'skus','orden','cierres','lock '+U(1),'lock '+U(2),'availability '+U(1),'reserve '+U(3)+' '+U(1)+' 2.0000 '+W,'availability '+U(2),'reserve '+U(3)+' '+U(2)+' 1.0000 '+W,'postcondition 2']);
 assert.equal(out.resolution_version,null);assert.equal(out.lines,2);assert.equal(out.resolution,null);assert.equal(out.lab_date,'2026-09-26');
});
test('INV04 selected resolution version is read verbatim and replaces only the listed work; others keep snapshot lines',async()=>{
 const resolution={version:2,authorized_demand:[{work_id:U(3),lines:[{sku_id:U(1),quantity:'45.5',unit:'g'}]}],authorized_by:U(7),reason:'corregida',authorized_at:'2026-09-26T00:00:00.000Z'};
 const c=consumerClient({resolution});
 const ev={...event([snapshotWork(U(3),'removible',[]),snapshotWork(U(5),'fija',[{sku_id:U(2),quantity:'1',unit:'disco'}])]),selected_resolution_version:2};
 const out=await inventoryReservationConsumer(c,cfg,ev);
 assert.ok(c.log.includes('resolution v2'));
 assert.deepEqual(c.log.filter(l=>l.startsWith('reserve')),['reserve '+U(3)+' '+U(1)+' 45.5 '+W,'reserve '+U(5)+' '+U(2)+' 1 '+W]);
 assert.equal(out.resolution_version,2);assert.deepEqual(out.resolution.replaced_works,[U(3)]);
});
test('INV05 failures never touch recipes: critical work without effective demand, missing selected version, foreign works, catalog mismatch, postcondition mismatch',async()=>{
 await assert.rejects(inventoryReservationConsumer(consumerClient(),cfg,event([snapshotWork(U(3),'fija',[])])),/DEMANDA_CRITICA_VACIA/);
 await assert.rejects(inventoryReservationConsumer(consumerClient(),cfg,{...event([snapshotWork(U(3),'fija',[{sku_id:U(1),quantity:'1',unit:'g'}])]),selected_resolution_version:4}),/RESOLUCION_INCONSISTENTE: versión seleccionada 4/);
 await assert.rejects(inventoryReservationConsumer(consumerClient({ownedWorks:[]}),cfg,event([snapshotWork(U(3),'fija',[{sku_id:U(1),quantity:'1',unit:'g'}])])),/SNAPSHOT_INCONSISTENTE/);
 await assert.rejects(inventoryReservationConsumer(consumerClient(),cfg,event([snapshotWork(U(3),'fija',[{sku_id:U(1),quantity:'1',unit:'disco'}])])),/incompatible con SKU/);
 await assert.rejects(inventoryReservationConsumer(consumerClient({check:{expected_rows:1,actual_rows:2,missing:0,extra:1}}),cfg,event([snapshotWork(U(3),'fija',[{sku_id:U(1),quantity:'1',unit:'g'}])])),/POSTCONDICION_RESERVAS/);
 await assert.rejects(inventoryReservationConsumer(consumerClient(),cfg,{...event([]),schema_version:'1'}),/EVENTO_NO_ADMITIDO/);
 await assert.rejects(inventoryReservationConsumer(consumerClient(),cfg,event([],{warehouse_id:null})),/SNAPSHOT_INCONSISTENTE: warehouse_id/);
});
test('INV07 D1: una orden sin aprobar o cancelada no reserva (la demanda queda congelada y no se toman bloqueos)',async()=>{
 const demanda=[snapshotWork(U(3),'fija',[{sku_id:U(1),quantity:'1',unit:'g'}])];
 for(const [orden,estado] of [[{aprobada:false,cancelada:false},'pendiente_aprobacion'],[{aprobada:false,cancelada:true},'orden_cancelada']]){
  const c=consumerClient({orden});
  const out=await inventoryReservationConsumer(c,cfg,event(demanda));
  assert.equal(out.status,estado);assert.equal(out.reserved,0);
  assert.ok(!c.log.some(l=>l.startsWith('lock')||l.startsWith('reserve')),c.log.join(','));
 }
 // La costura de prueba reservarAlCapturar recrea el estado previo a D1: reserva sin consultar la aprobación.
 const c=consumerClient({orden:{aprobada:false,cancelada:false}});
 const out=await inventoryReservationConsumer(c,{...cfg,reservarAlCapturar:true},event(demanda));
 assert.ok(!c.log.includes('orden'));assert.ok(c.log.some(l=>l.startsWith('reserve')));assert.notEqual(out.status,'pendiente_aprobacion');
});
test('INV09 H-13: un trabajo entregado, cancelado o retirado ya no reserva; si no queda ninguno, no se toman bloqueos',async()=>{
 const demanda=[snapshotWork(U(3),'fija',[{sku_id:U(2),quantity:'1',unit:'disco'}]),snapshotWork(U(5),'removible',[{sku_id:U(1),quantity:'2',unit:'g'}])];
 const c=consumerClient({cerrados:{[U(3)]:'entregado'}});
 const out=await inventoryReservationConsumer(c,cfg,event(demanda));
 assert.deepEqual(c.log.filter(l=>l.startsWith('reserve')||l.startsWith('lock')),['lock '+U(1),'reserve '+U(5)+' '+U(1)+' 2 '+W]);
 assert.deepEqual([out.status,out.lines,out.omitted_works],['reserved',1,[{work_id:U(3),reason:'entregado'}]]);
 const todos=consumerClient({cerrados:{[U(3)]:'entregado',[U(5)]:'cancelado'}});
 const fuera=await inventoryReservationConsumer(todos,cfg,event(demanda));
 assert.deepEqual([fuera.status,fuera.reserved,fuera.omitted_works.length],['trabajos_cerrados',0,2]);
 assert.ok(!todos.log.some(l=>l.startsWith('lock')||l.startsWith('reserve')||l.startsWith('postcondition')),todos.log.join(','));
});
test('INV06 lockStockKeys deduplicates and sorts keys through the DB function',async()=>{
 const c=consumerClient();await lockStockKeys(c,{labId:'L'},W,[U(2),U(1),U(2)]);
 assert.deepEqual(c.log,['lock '+U(1),'lock '+U(2)]);
});
