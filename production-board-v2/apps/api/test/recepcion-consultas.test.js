import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {createApp} from '../src/app.js';
import {localConfig,ownerDb} from '../src/config.js';
import {digest,secret} from '../src/security.js';
// Fase 3.3 · reparación H2–H4 de las consultas de recepción, sobre PostgreSQL REAL (base sintética).
// Fixtures propios: SKU, lotes y movimientos insertados por el owner con instantes explícitos. No se
// cambia el reloj del sistema ni ningún dato histórico ajeno.
const config=localConfig();
const owner=new pg.Pool(ownerDb(config));
const L=config.labId,W=config.defaultWarehouseId;
let app,reader;
async function makeUser(name,grants) {
 const id=randomUUID(),token=secret(),csrf=secret();
 await owner.query('INSERT INTO users(laboratory_id,id,display_name) VALUES($1,$2,$3)',[L,id,name]);
 for(const [permission,scope] of grants) await owner.query('INSERT INTO user_grants VALUES($1,$2,$3,$4,$5,null)',[randomUUID(),L,id,permission,scope]);
 await owner.query("INSERT INTO sessions(token_hash,laboratory_id,user_id,csrf_token,expires_at) VALUES($1,$2,$3,$4,now()+interval '1 hour')",[digest(token),L,id,csrf]);
 return {id,token,csrf};
}
async function sku() {
 const id=randomUUID(),code='SKU-RQ-'+id.slice(0,8);
 await owner.query("INSERT INTO skus(laboratory_id,id,code,display_name,unit,synthetic) VALUES($1,$2,$3,'Material fixture consultas 3.3 · SINTÉTICO','g',true)",[L,id,code]);
 return {id,code};
}
async function lot(skuId,expires='2099-12-31',code=null) {
 const id=randomUUID();
 await owner.query('INSERT INTO stock_lots(laboratory_id,id,sku_id,code,expires_at) VALUES($1,$2,$3,$4,$5::date)',[L,id,skuId,code??'LOTE-RQ-'+id.slice(0,8),expires]);
 return id;
}
async function warehouse() {
 const id=randomUUID();
 await owner.query("INSERT INTO warehouses(laboratory_id,id,code,display_name) VALUES($1,$2,$3,'Almacén fixture consultas 3.3')",[L,id,'ALMACEN-RQ-'+id.slice(0,8)]);
 return id;
}
// Movimiento de entrada con instante explícito (el fixture fija created_at al insertarlo).
async function move(skuId,lotId,at,wh=W,quantity='1') {
 const id=randomUUID();
 await owner.query("INSERT INTO stock_movements(laboratory_id,id,sku_id,lot_id,warehouse_id,movement_type,quantity,unit,actor_id,reason,created_at) VALUES($1,$2,$3,$4,$5,'recepcion',$6::numeric,'g',$7,'fixture consultas 3.3',$8::timestamptz)",
  [L,id,skuId,lotId,wh,quantity,reader.id,at]);
 return id;
}
const get=url=>app.inject({method:'GET',url,headers:{cookie:`innovatech_session=${reader.token}`}});
async function pages(url,limit) {
 const ids=[];let cursor=null,n=0;
 do {
  const r=await get(`${url}&limit=${limit}${cursor?`&cursor=${cursor}`:''}`);assert.equal(r.statusCode,200,r.body);
  ids.push(...(r.json().items??r.json().lots).map(i=>i.movement_id??i.lot_id));cursor=r.json().next_cursor;assert.ok(++n<=20,'demasiadas páginas');
 } while(cursor);
 return ids;
}
before(async()=>{
 app=await createApp(config);
 reader=await makeUser('CONSULTA H2-H4 3.3',[['inventario.leer','laboratorio'],['inventario.recibir','laboratorio']]);
});
after(async()=>{await app?.close();await owner.end();});

test('H2 el cursor del historial pertenece a sus filtros: reutilizarlo con otros filtros se rechaza; la paginación coincide con PostgreSQL',async()=>{
 const a=await sku(),b=await sku();const la=await lot(a.id),lb=await lot(b.id);
 for(let i=0;i<12;i++) await move(a.id,la,`2026-07-01T12:00:${String(i).padStart(2,'0')}.123456Z`);
 for(let i=0;i<3;i++) await move(b.id,lb,`2026-07-01T12:00:${String(i).padStart(2,'0')}.500000Z`);
 const first=await get(`/api/v1/inventario/movimientos?sku_id=${a.id}&limit=5`);assert.equal(first.statusCode,200);
 const cursor=first.json().next_cursor;assert.ok(cursor);
 for(const other of [`sku_id=${b.id}`,`sku_id=${a.id}&warehouse_id=${W}`,`sku_id=${a.id}&dia_desde=2026-07-01`,`lot_id=${la}`]) {
  const r=await get(`/api/v1/inventario/movimientos?${other}&limit=5&cursor=${cursor}`);
  assert.equal(r.statusCode,400,`${other}: ${r.body}`);assert.equal(r.json().code,'CURSOR_INCOMPATIBLE');
 }
 const ids=await pages(`/api/v1/inventario/movimientos?sku_id=${a.id}`,5);
 const expected=(await owner.query('SELECT id FROM stock_movements WHERE sku_id=$1 ORDER BY created_at DESC,id DESC',[a.id])).rows.map(r=>r.id);
 assert.deepEqual(ids,expected);assert.equal(new Set(ids).size,12);
});
test('H3 días del laboratorio: [inicio de Desde, inicio del día siguiente a Hasta) en America/Mexico_City, con todas las fracciones',async()=>{
 const s=await sku();const l=await lot(s.id);
 // 2026-08-15 en America/Mexico_City (UTC−6, sin horario de verano) = [06:00:00Z del 15, 06:00:00Z del 16).
 const beforeStart=await move(s.id,l,'2026-08-15T05:59:59.999999Z');
 const start=await move(s.id,l,'2026-08-15T06:00:00Z');
 const noon=await move(s.id,l,'2026-08-15T18:00:00Z');
 const half=await move(s.id,l,'2026-08-16T05:59:59.500000Z');
 const last=await move(s.id,l,'2026-08-16T05:59:59.999999Z');
 const next=await move(s.id,l,'2026-08-16T06:00:00Z');
 const day=await get(`/api/v1/inventario/movimientos?lot_id=${l}&dia_desde=2026-08-15&dia_hasta=2026-08-15&limit=50`);
 assert.equal(day.statusCode,200,day.body);
 assert.deepEqual(day.json().items.map(i=>i.movement_id).sort(),[start,noon,half,last].sort());
 assert.deepEqual(day.json().filters,{lot_id:l,dia_desde:'2026-08-15',dia_hasta:'2026-08-15',timezone:'America/Mexico_City'});
 const nextDay=await get(`/api/v1/inventario/movimientos?lot_id=${l}&dia_desde=2026-08-16&dia_hasta=2026-08-16`);
 assert.deepEqual(nextDay.json().items.map(i=>i.movement_id),[next]);
 const prevDay=await get(`/api/v1/inventario/movimientos?lot_id=${l}&dia_hasta=2026-08-14`);
 assert.deepEqual(prevDay.json().items.map(i=>i.movement_id),[beforeStart]);
 const twoDays=await pages(`/api/v1/inventario/movimientos?lot_id=${l}&dia_desde=2026-08-15&dia_hasta=2026-08-16`,2);
 assert.deepEqual(twoDays,[next,last,half,noon,start]);
 for(const bad of ['dia_desde=2026-08-16&dia_hasta=2026-08-15','dia_desde=2026-08-15&hasta=2026-08-16T00:00:00Z','dia_hasta=2026-02-30','dia_desde=15-08-2026'])
  assert.equal((await get(`/api/v1/inventario/movimientos?lot_id=${l}&${bad}`)).statusCode,400,bad);
 // Los parámetros existentes conservan su significado inclusivo.
 const inclusive=await get(`/api/v1/inventario/movimientos?lot_id=${l}&desde=2026-08-15T06:00:00Z&hasta=2026-08-16T06:00:00Z`);
 assert.deepEqual(inclusive.json().items.map(i=>i.movement_id).sort(),[start,noon,half,last,next].sort());
});
test('H4 lotes paginados y estables: 200 vencidos no ocultan el vigente; el cursor pertenece a su SKU y almacén',async()=>{
 const s=await sku(),other=await sku();const w2=await warehouse();
 await owner.query(`INSERT INTO stock_lots(laboratory_id,id,sku_id,code,expires_at)
  SELECT $1,gen_random_uuid(),$2,'VENCIDO-'||lpad(n::text,3,'0'),date '2000-01-01'+n FROM generate_series(1,200) n`,[L,s.id]);
 const valid=await lot(s.id,'2099-12-31','VIGENTE-001'),undated=await lot(s.id,null,'SIN-FECHA-001');
 const expected=(await owner.query("SELECT id FROM stock_lots WHERE sku_id=$1 ORDER BY coalesce(expires_at,'infinity'::date),code,id",[s.id])).rows.map(r=>r.id);
 assert.equal(expected.length,202);
 // Primera petición con la forma existente (sin limit ni cursor): debe acotar y ofrecer página siguiente.
 const first=await get(`/api/v1/inventario/recepcion/lotes?sku_id=${s.id}&warehouse_id=${W}`);assert.equal(first.statusCode,200,first.body);
 assert.ok(first.json().lots.length<=100,'página acotada');
 assert.ok(first.json().next_cursor||first.json().lots.some(l=>l.lot_id===valid),`vigente inalcanzable: ${first.json().lots.length} lotes, sin página siguiente`);
 assert.ok(first.json().next_cursor,'con más lotes que el límite debe existir una página siguiente');
 const ids=await pages(`/api/v1/inventario/recepcion/lotes?sku_id=${s.id}&warehouse_id=${W}`,50);
 assert.deepEqual(ids,expected);assert.equal(new Set(ids).size,202);
 const all=[];let cursor=null;
 do {const r=(await get(`/api/v1/inventario/recepcion/lotes?sku_id=${s.id}&warehouse_id=${W}&limit=100${cursor?`&cursor=${cursor}`:''}`)).json();all.push(...r.lots);cursor=r.next_cursor;} while(cursor);
 const byId=Object.fromEntries(all.map(l=>[l.lot_id,l]));
 assert.deepEqual([byId[valid].receivable,byId[undated].receivable,byId[undated].not_receivable_reason,all[0].receivable,all[0].not_receivable_reason],[true,false,'sin fecha de vencimiento',false,'vencido el 2000-01-02']);
 const cur=first.json().next_cursor;
 for(const q of [`sku_id=${s.id}&warehouse_id=${w2}`,`sku_id=${other.id}&warehouse_id=${W}`]) {
  const r=await get(`/api/v1/inventario/recepcion/lotes?${q}&cursor=${cur}`);assert.equal(r.statusCode,400,r.body);assert.equal(r.json().code,'CURSOR_INCOMPATIBLE');
 }
 for(const bad of ['limit=0','limit=101','cursor=@@@']) assert.equal((await get(`/api/v1/inventario/recepcion/lotes?sku_id=${s.id}&warehouse_id=${W}&${bad}`)).statusCode,400,bad);
});
