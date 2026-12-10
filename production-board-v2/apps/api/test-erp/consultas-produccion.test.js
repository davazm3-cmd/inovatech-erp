import {randomUUID} from 'node:crypto';
import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {owner,sesion,nuevaAppListasSinAtraso,cliente,config,capturarOrden} from './helpers.js';
import {authFor} from '../src/security.js';
import {guardarConsulta} from '../src/consultas-lectura.js';
import {esperarPersistencias} from '../src/dominio/version-tablero.js';
import {exigirBaseDePrueba} from '../../../dev/erp/volumen/comun.mjs';
import {finDeDiaEnZona,crearFinDeDiaEnZona,calcularTablero,resumenTablero} from '../src/dominio/tablero-produccion.js';
let app,http,admin;
const ok=(r,status=200)=>{assert.equal(r.status,status,JSON.stringify(r.body));return r.body;};
const wire=x=>JSON.parse(JSON.stringify(x));
before(async()=>{await exigirBaseDePrueba(owner,config.db.database);app=await nuevaAppListasSinAtraso();http=cliente(app);admin=await sesion('admin');});
after(async()=>{await app?.close();await owner.end();});
test('el resumen conserva métricas globales y no transfiere colecciones completas',async()=>{
  const summary=ok(await http.get(admin,'/api/v1/produccion/resumen'));
  const oracle=(await owner.query(`SELECT count(*) FILTER (WHERE status='en_flujo')::int AS wip,
    count(*) FILTER (WHERE status IN ('en_flujo','lista'))::int AS live FROM production_units WHERE laboratory_id=$1`,[config.labId])).rows[0];
  assert.equal(summary.model.kpis.find(k=>k.id==='wip').value,oracle.wip);
  assert.equal(summary.model.sla.counts.live,oracle.live);
  assert.equal(summary.model.units.length,0); assert.ok(summary.model.stations.every(s=>s.units.length===0));
  assert.equal(summary.model.sla.atRisk.length,0);assert.ok(summary.model.sla.counts.live>0);
  const cut=ok(await http.post(admin,'/api/v1/produccion/tablero/consultas',{}),201);
  // P7 sprint 2: el corte es un descriptor (versión, reloj y posiciones) sobre la versión compacta de su generación,
  // persistida una sola vez; no guarda filas propias.
  const storage=(await owner.query('SELECT summary,version_id FROM read_queries WHERE laboratory_id=$1 AND id=$2',[config.labId,cut.consulta_id])).rows[0];
  assert.ok(storage.version_id);assert.equal(storage.summary.__version.id,storage.version_id);
  assert.equal(storage.summary.__version.posiciones.length,storage.summary.total);
  assert.ok(storage.summary.__version.posiciones.every(Number.isInteger));
  assert.ok(!('__production_nodes' in storage.summary));assert.ok(!('__chunk_size' in storage.summary));
  const storedItems=(await owner.query('SELECT count(*)::int AS n FROM read_query_items WHERE laboratory_id=$1 AND query_id=$2',[config.labId,cut.consulta_id])).rows[0];
  assert.equal(storedItems.n,0);
  // Sprint 5: la versión se guarda después de responder al corte.
  await esperarPersistencias();
  const version=(await owner.query('SELECT rows_total,bytes FROM production_board_versions WHERE laboratory_id=$1 AND id=$2',[config.labId,storage.version_id])).rows[0];
  assert.ok(version&&version.rows_total>=storage.summary.total&&version.bytes>0);
  let cursor=null; const ids=[];
  do{const page=ok(await http.get(admin,`/api/v1/produccion/tablero?consulta_id=${cut.consulta_id}&limit=5${cursor?'&cursor='+cursor:''}`));
    assert.ok(page.items.length<=5);assert.deepEqual(page.model.kpis,summary.model.kpis);
    assert.ok(!('__production_nodes' in page));
    assert.ok(!('__chunk_size' in page));
    assert.ok(!('__production_columns' in page));
    assert.ok(!('__production_values' in page));assert.ok(!('__production_value_fields' in page));
    for(const u of page.items){
      assert.ok(!('__nodes_ref' in u));assert.ok(Array.isArray(u.nodes));
      if(!u.pendiente){const route=page.estructura.routes.find(r=>r.code===u.routeCode);assert.ok(route);
        assert.deepEqual(u.nodes,route.nodes.filter(n=>n.version===u.routeVersion));}
    }
    ids.push(...page.items.map(u=>u.uuid ?? u.id));cursor=page.next_cursor;
  }while(cursor);
  const expected=(await owner.query("SELECT id FROM production_units WHERE laboratory_id=$1 AND status IN ('en_flujo','lista')",[config.labId])).rows.map(r=>r.id);
  assert.ok(expected.every(id=>ids.includes(id)));assert.equal(new Set(ids).size,ids.length);
});
test('búsqueda y filtros se aplican antes de paginar; recuperar hermanas no depende de la página',async()=>{
  const cut=ok(await http.post(admin,'/api/v1/produccion/tablero/consultas',{q:'UP-'}),201);
  const page=ok(await http.get(admin,`/api/v1/produccion/tablero?consulta_id=${cut.consulta_id}&limit=1`));
  assert.ok(page.items.length===1);assert.ok(page.total>1);
  const orderId=page.items[0].orderId;
  const detail=ok(await http.get(admin,`/api/v1/produccion/ordenes/${orderId}/unidades`));
  assert.ok(detail.items.every(u=>u.orderId===orderId));assert.ok(detail.items.some(u=>u.uuid===page.items[0].uuid));
});
test('el día compromiso usa la zona del laboratorio',()=>{
  assert.equal(new Date(finDeDiaEnZona('2026-10-10','America/Mexico_City')).toISOString(),'2026-10-11T05:59:59.000Z');
});

test('los totales administrativos son globales; permiso económico se conserva',async()=>{
  const data=ok(await http.get(admin,'/api/v1/tablero/ordenes/resumen'));
  const legacy=ok(await http.get(admin,'/api/v1/tablero/ordenes?dias_historial=60'));
  assert.equal(data.counts.all,legacy.items.length);assert.equal(data.items,undefined);
  const recepcion=await sesion('recepcion');const safe=ok(await http.get(recepcion,'/api/v1/tablero/ordenes/resumen'));
  assert.equal(safe.saldo,null);assert.equal(safe.vencido,null);assert.equal(safe.economy_visible,false);
});
test('cortes productivos: otra identidad, permiso denegado, caducidad y edición posterior',async()=>{
  const cut=ok(await http.post(admin,'/api/v1/produccion/tablero/consultas',{}),201);
  const path=`/api/v1/produccion/tablero?consulta_id=${cut.consulta_id}&limit=5`;
  const page=ok(await http.get(admin,path));const otro=await sesion('coordinador');
  assert.equal((await http.get(otro,path)).status,404);
  const user=randomUUID();await owner.query('INSERT INTO users(laboratory_id,id,display_name) VALUES($1,$2,$3)',[config.labId,user,'Sin permiso · SINTÉTICO']);
  const sinPermiso=await sesion(user);assert.equal((await http.post(sinPermiso,'/api/v1/produccion/tablero/consultas',{})).status,403);
  await owner.query('UPDATE users SET auth_revision=auth_revision+1 WHERE laboratory_id=$1 AND id=$2',[config.labId,admin.user]);
  assert.equal((await http.get(admin,path)).body.code,'AUTORIZACION_CAMBIO');
  assert.ok(page.total>=page.items.length);
});
test('trazabilidad completa por páginas conserva el oráculo de movimientos y pendientes',async()=>{
  const cut=ok(await http.post(admin,'/api/v1/produccion/materiales/consultas',{}),201);
  let cursor=null;const all=[];
  do{const page=ok(await http.get(admin,`/api/v1/produccion/materiales?consulta_id=${cut.consulta_id}&limit=5${cursor?'&cursor='+cursor:''}`));
    assert.ok(page.items.length<=5);all.push(...page.items);cursor=page.next_cursor;
  }while(cursor);
  const movements=all.filter(r=>!r.pendiente);assert.equal(new Set(movements.map(r=>r.id)).size,movements.length);
  const legacy=ok(await http.get(admin,'/api/v1/produccion/trazabilidad'));
  assert.ok(legacy.items.every(r=>movements.some(m=>m.id===r.id)));
  assert.ok(legacy.pendientes.every(r=>all.some(m=>m.pendiente && m.unit_id===r.unit_id && m.sku_code===r.sku_code)));
});

test('el detalle de una UP conserva su posición y total de hermanas, incluidas las entregadas fuera de la ventana',async()=>{
  const source=(await owner.query(`SELECT u.id,u.order_id,u.unit_number FROM production_units u WHERE u.laboratory_id=$1
    AND (SELECT count(*) FROM production_units x WHERE x.laboratory_id=u.laboratory_id AND x.order_id=u.order_id)>1 ORDER BY u.unit_number LIMIT 1`,[config.labId])).rows[0];
  assert.ok(source);
  const oracle=(await owner.query(`SELECT count(*)::int AS total,count(*) FILTER(WHERE unit_number<=$3)::int AS position
    FROM production_units WHERE laboratory_id=$1 AND order_id=$2`,[config.labId,source.order_id,source.unit_number])).rows[0];
  const detail=ok(await http.get(admin,`/api/v1/produccion/tablero/unidades/${source.id}`)).unit;
  assert.equal(detail.totalInOrder,oracle.total);assert.equal(detail.indexInOrder,oracle.position);
});

test('las UP urgentes y en riesgo conservan su precedencia al cruzar páginas',async()=>{
  const cut=ok(await http.post(admin,'/api/v1/produccion/tablero/consultas',{}),201);
  let cursor=null;const items=[];
  do {const p=ok(await http.get(admin,`/api/v1/produccion/tablero?consulta_id=${cut.consulta_id}&limit=5${cursor?'&cursor='+cursor:''}`));items.push(...p.items);cursor=p.next_cursor;} while(cursor);
  const priorities={alta:0,normal:1};
  for (let i=1;i<items.length;i++) {
    const a=items[i-1],b=items[i];
    if (a.station!==b.station || a.delivered!==b.delivered || a.pendiente!==b.pendiente || (a.sla==='ok')!==(b.sla==='ok')) continue;
    assert.ok(priorities[a.priority]<=priorities[b.priority]);
    if (a.priority===b.priority) assert.ok(a.waitingHours>=b.waitingHours);
  }
});

test('convertir fechas por cálculo conserva zonas y días distintos, sin estado entre instancias',()=>{
  const mexico=crearFinDeDiaEnZona('America/Mexico_City'),utc=crearFinDeDiaEnZona('UTC');
  for(const day of ['2026-01-01','2026-06-30','2026-12-31']) {
    const expected=Date.parse(`${day}T23:59:59Z`);
    assert.equal(utc(day),expected);assert.equal(mexico(day),expected+6*3600000);
    assert.equal(utc(day),expected);assert.equal(mexico(day),expected+6*3600000);
  }
  assert.equal(mexico(null),null);
});

test('bloques: límites variables cruzan la fila 50 sin omisiones y los cortes planos anteriores siguen legibles',async()=>{
  const order=await capturarOrden(http,await sesion('recepcion'),{patient:'Cruce cortes · SINTÉTICO',
    works:Array.from({length:53},()=>({variant:'Corona de zirconio · EJEMPLO',quantity:'1'}))});
  const cut=ok(await http.post(admin,'/api/v1/produccion/tablero/consultas',{orden:order.orderId}),201);
  let cursor=null;const items=[],limits=[1,17,5,7,19,50];let i=0;
  do{
    const limit=limits[i++],p=ok(await http.get(admin,`/api/v1/produccion/tablero?consulta_id=${cut.consulta_id}&limit=${limit}${cursor?'&cursor='+cursor:''}`));
    assert.equal(p.total,53);assert.ok(p.items.length<=limit);items.push(...p.items);cursor=p.next_cursor;
  }while(cursor);
  assert.equal(i,6);assert.equal(items.length,53);assert.equal(new Set(items.map(u=>u.id)).size,53);
  assert.ok(items.every(u=>u.orderId===order.orderId && Array.isArray(u.nodes)));
  const c=await owner.connect();let old;
  try{
    await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
    const auth=await authFor(c,config,admin.token);
    old=await guardarConsulta(c,config,auth,'produccion',{}, {items,summary:{total:53}});
    await c.query('COMMIT');
  }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
  const first=ok(await http.get(admin,`/api/v1/produccion/tablero?consulta_id=${old.consulta_id}&limit=50`));
  const last=ok(await http.get(admin,`/api/v1/produccion/tablero?consulta_id=${old.consulta_id}&limit=50&cursor=${first.next_cursor}`));
  assert.deepEqual([...first.items,...last.items],items);assert.equal(last.next_cursor,null);
});

test('omitir detalle de entregadas conserva todas las métricas y filas activas; mostrarlas recupera el detalle completo',async()=>{
 const c=await owner.connect();let delivered;
 try{
  await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');const auth=await authFor(c,config,admin.token);
  const now=new Date().toISOString();
  const fixed={query:async(input,...args)=>{
   const r=await c.query(input,...args);
   if(typeof input==='string' && input.startsWith('SELECT to_char((clock_timestamp())') && input.endsWith(' AS now'))r.rows[0].now=now;
   return r;
  }};
  const full=await calcularTablero(fixed,config,auth,{detalleEntregadas:true}),lean=await calcularTablero(fixed,config,auth);
  // Contrato JSON público: el modelo interno también contiene formateadores por instancia.
  assert.deepEqual(wire(resumenTablero(lean)),wire(resumenTablero(full)));
  assert.deepEqual(lean.model.units.filter(u=>!u.delivered),full.model.units.filter(u=>!u.delivered));
  delivered=full.model.units.find(u=>u.delivered && u.ultimoEvento);assert.ok(delivered,'la semilla debe ejercer detalle entregado');
  const hidden=lean.model.units.find(u=>u.uuid===delivered.uuid);assert.equal(hidden.ultimoEvento,null);assert.equal(hidden.calidad.decision,null);
 }finally{await c.query('ROLLBACK');c.release();}
 const cut=ok(await http.post(admin,'/api/v1/produccion/tablero/consultas',{unidad:delivered.uuid,entregadas:true}),201);
 const page=ok(await http.get(admin,`/api/v1/produccion/tablero?consulta_id=${cut.consulta_id}`));
 assert.equal(page.items.length,1);assert.deepEqual(page.items[0].ultimoEvento,wire(delivered.ultimoEvento));
 assert.deepEqual(page.items[0].calidad,wire(delivered.calidad));
 const detail=ok(await http.get(admin,`/api/v1/produccion/tablero/unidades/${delivered.uuid}`)).unit;
 assert.deepEqual(detail.ultimoEvento,wire(delivered.ultimoEvento));assert.deepEqual(detail.calidad,wire(delivered.calidad));
});
