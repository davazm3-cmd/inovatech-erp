import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, sesion, nuevaAppListasSinAtraso, cliente, config, capturarOrden} from './helpers.js';
import {exigirBaseDePrueba} from '../../../dev/erp/volumen/comun.mjs';
import {expandirCorteOrdenes,expandirBloqueOrdenes} from '../src/dominio/corte-ordenes.js';

let app, http, admin, recepcion;
before(async () => {
  await exigirBaseDePrueba(owner, config.db.database);
  app = await nuevaAppListasSinAtraso(); http = cliente(app); admin = await sesion('admin'); recepcion = await sesion('recepcion');
});
after(async () => {await app?.close(); await owner.end();});
const ok = (r, status = 200) => {assert.equal(r.status, status, JSON.stringify(r.body)); return r.body;};
const crear = async (filters = {}, who = admin, key = randomUUID()) => ok(await http.post(who, '/api/v1/tablero/ordenes/consultas', filters, {key}), 201);
const pagina = (cut, cursor = null, who = admin) => http.get(who,
  `/api/v1/tablero/ordenes?consulta_id=${cut.consulta_id}&limit=5${cursor ? `&cursor=${cursor}` : ''}`);

test('el recorrido coincide con un oráculo completo; hay totales globales y no duplica filas', async () => {
  const expected = (await owner.query(`SELECT o.id FROM orders o JOIN order_admin a ON (a.laboratory_id,a.order_id)=(o.laboratory_id,o.id)
    WHERE o.laboratory_id=$1 AND o.submitted_at IS NOT NULL AND ((a.delivered_at IS NULL AND a.cancelled_at IS NULL)
      OR coalesce(a.delivered_at,a.cancelled_at)>now()-interval '60 days') ORDER BY o.submitted_at DESC,o.id`, [config.labId])).rows.map(r => r.id);
  const cut = await crear(); let cursor = null; const ids = [];
  do {
    const p = ok(await pagina(cut, cursor));
    assert.equal(p.total, expected.length); assert.equal(p.counts.all, expected.length); assert.ok(p.items.length <= 5);
    ids.push(...p.items.map(r => r.order_id)); cursor = p.next_cursor;
  } while (cursor);
  assert.deepEqual(ids, expected); assert.equal(new Set(ids).size, ids.length);
});

test('los bloques privados admiten páginas variables y conservan los cortes planos anteriores', async () => {
  const cut = await crear();
  const flat = ok(await pagina(cut));
  // Convertir solo este corte sintético al formato publicado anterior.
  // Sprint 4b de P7: los bloques del corte viven en su versión de lectura compartida (read_version_items), no en el corte.
  const {summary,version_id}=(await owner.query('SELECT summary,version_id FROM read_queries WHERE laboratory_id=$1 AND id=$2',[config.labId,cut.consulta_id])).rows[0];
  assert.ok(version_id&&summary.__bloques?.id===version_id,'el corte referencia su versión');
  assert.equal((await owner.query('SELECT count(*)::int AS n FROM read_query_items WHERE laboratory_id=$1 AND query_id=$2',[config.labId,cut.consulta_id])).rows[0].n,0,'sin bloques por actor');
  const blocks=(await owner.query('SELECT payload FROM read_version_items WHERE laboratory_id=$1 AND version_id=$2 ORDER BY position', [config.labId,version_id])).rows;
  const previous=expandirCorteOrdenes({...summary,items:blocks.flatMap(b=>expandirBloqueOrdenes(b.payload))}).items;
  await owner.query('DELETE FROM read_query_items WHERE laboratory_id=$1 AND query_id=$2', [config.labId,cut.consulta_id]);
  await owner.query(`INSERT INTO read_query_items(laboratory_id,query_id,position,payload)
    SELECT $1,$2,n,p FROM jsonb_array_elements($3::jsonb) WITH ORDINALITY x(p,n)`,
  [config.labId,cut.consulta_id,JSON.stringify(previous)]);
  await owner.query(`UPDATE read_queries SET version_id=NULL,summary=summary-'__chunk_size'-'__bloques'-'__orders_columns'-'__orders_values'-'__orders_shared' WHERE laboratory_id=$1 AND id=$2`, [config.labId,cut.consulta_id]);
  assert.deepEqual(ok(await pagina(cut)),flat);
  const next = await crear();
  const expected = [];let cursor = null;
  do {const p=ok(await pagina(cut,cursor));expected.push(...p.items);cursor=p.next_cursor;}while(cursor);
  const actual=[];cursor=null;let i=0;
  do {
    const limit=[1,17,5,19,50,100][i++%6];
    const p=ok(await http.get(admin,`/api/v1/tablero/ordenes?consulta_id=${next.consulta_id}&limit=${limit}${cursor?'&cursor='+cursor:''}`));
    assert.equal(p.__chunk_size,undefined);assert.ok(p.items.length<=limit);
    assert.ok(p.items.every(row=>row.__items===undefined));actual.push(...p.items);cursor=p.next_cursor;
  }while(cursor);
  assert.deepEqual(actual,expected);
});

test('la pendiente de 400 días aparece y el corte sobrevive a inserciones y cambios posteriores', async () => {
  const o = await capturarOrden(http, recepcion, {patient: 'Búsqueda ácida 400 · SINTÉTICO'});
  const c = await owner.connect();
  try {
    await c.query('BEGIN'); await c.query('SET LOCAL session_replication_role=replica');
    await c.query("UPDATE orders SET submitted_at=now()-interval '400 days' WHERE laboratory_id=$1 AND id=$2", [config.labId, o.orderId]);
    await c.query('COMMIT');
  } catch(e) {await c.query('ROLLBACK'); throw e;} finally {c.release();}
  const cut = await crear({q: 'busqueda acida 400'});
  const first = ok(await pagina(cut)); assert.equal(first.total, 1); assert.equal(first.items[0].order_id, o.orderId);
  await capturarOrden(http, recepcion, {patient: 'Búsqueda ácida 400 segunda · SINTÉTICO'});
  assert.deepEqual(ok(await pagina(cut)).items, first.items);
  assert.equal(ok(await pagina(await crear({q: 'busqueda acida 400'}))).total, 2);
});

test('la proyección vigente y su fallback conservan las filas canónicas y el ocultamiento económico', async () => {
  const readAll=async who=>{
    const cut=await crear({},who),items=[];let cursor=null;
    do {const p=ok(await pagina(cut,cursor,who));items.push(...p.items.map(({submitted_day:_day,...row})=>row));cursor=p.next_cursor;}while(cursor);
    return items;
  };
  for(const who of [admin,recepcion]){
    const canonical=ok(await http.get(who,'/api/v1/tablero/ordenes?dias_historial=60')).items;
    assert.deepEqual(await readAll(who),canonical);
    if(who===recepcion)assert.ok(canonical.every(o=>Object.keys(o.economy).length===1 && o.economy.visible===false));
  }
  const state=(await owner.query('SELECT fingerprint FROM health_material_state WHERE laboratory_id=$1 AND id=\'d20\'',[config.labId])).rows[0];
  assert.ok(state);
  try{
    await owner.query("UPDATE health_material_state SET fingerprint='prueba-invalida' WHERE laboratory_id=$1 AND id='d20'",[config.labId]);
    assert.deepEqual(await readAll(admin),ok(await http.get(admin,'/api/v1/tablero/ordenes?dias_historial=60')).items);
  }finally{
    await owner.query("UPDATE health_material_state SET fingerprint=$2 WHERE laboratory_id=$1 AND id='d20'",[config.labId,state.fingerprint]);
  }
});

test('el corte conserva microsegundos y desempata por UUID cuando la fecha pública coincide',async()=>{
  const orders=[];
  for(let i=0;i<3;i++)orders.push(await capturarOrden(http,recepcion,{patient:'Orden de microsegundos · SINTÉTICO'}));
  const ids=orders.map(o=>o.orderId),latest=[...ids].sort().at(-1);
  const c=await owner.connect();
  try{
    await c.query('BEGIN');await c.query('SET LOCAL session_replication_role=replica');
    await c.query(`UPDATE orders SET submitted_at=date_trunc('second',transaction_timestamp())-interval '1 hour'
      +CASE WHEN id=$3 THEN interval '0.012346 seconds' ELSE interval '0.012345 seconds' END
      WHERE laboratory_id=$1 AND id=ANY($2::uuid[])`,[config.labId,ids,latest]);
    await c.query('COMMIT');
  }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
  const expected=(await owner.query('SELECT id FROM orders WHERE laboratory_id=$1 AND id=ANY($2::uuid[]) ORDER BY submitted_at DESC,id',
    [config.labId,orders.map(o=>o.orderId)])).rows.map(o=>o.id);
  const p=ok(await pagina(await crear({q:'Orden de microsegundos'})));
  assert.deepEqual(p.items.map(o=>o.order_id),expected);
  assert.equal(new Set(p.items.map(o=>o.submitted_at)).size,2);
  assert.equal(new Set(p.items.map(o=>new Date(o.submitted_at).toISOString())).size,1);
  assert.ok(p.items.every(o=>o.__order_position===undefined));
});

test('idempotencia, dueño del corte, cursores incompatibles y filtros económicos conservan permisos', async () => {
  const key = randomUUID(), cut = await crear({}, admin, key);
  assert.deepEqual(await crear({}, admin, key), cut);
  assert.equal((await pagina(cut, null, recepcion)).status, 404);
  const first = ok(await pagina(cut)); assert.ok(first.next_cursor);
  const other = await crear({estado: 'aprobada'});
  const bad = await pagina(other, first.next_cursor); assert.equal(bad.status, 400); assert.equal(bad.body.code, 'CURSOR_INCOMPATIBLE');
  const deny = await http.post(recepcion, '/api/v1/tablero/ordenes/consultas', {cobranza: 'por-decidir'});
  assert.equal(deny.status, 403);
});

test('un cambio de autorización invalida el corte y la expiración es explícita', async () => {
  const cut = await crear();
  await owner.query('UPDATE users SET auth_revision=auth_revision+1 WHERE laboratory_id=$1 AND id=$2', [config.labId, admin.user]);
  const changed = await pagina(cut); assert.equal(changed.status, 409); assert.equal(changed.body.code, 'AUTORIZACION_CAMBIO');
  const next = await crear();
  await owner.query("UPDATE read_queries SET created_at=now()-interval '10 minutes',expires_at=now()-interval '1 minute' WHERE laboratory_id=$1 AND id=$2", [config.labId, next.consulta_id]);
  const expired = await pagina(next); assert.equal(expired.status, 409); assert.equal(expired.body.code, 'CONSULTA_VENCIDA');
});
