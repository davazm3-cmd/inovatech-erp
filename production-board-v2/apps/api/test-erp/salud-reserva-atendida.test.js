import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner,config,sesion,nuevaApp,cliente} from './helpers.js';
import {auditarInventario} from '../src/dominio/consistencia-inventario.js';
import {contexto,saludDato} from '../src/dominio/inteligencia.js';
import {authFor} from '../src/security.js';
const lab=config.labId;let app,http,admin,technician,coordinator,reader;
before(async()=>{app=await nuevaApp();http=cliente(app);admin=await sesion('admin');technician=await sesion('tecnico');coordinator=await sesion('coordinador');
 const user=randomUUID(),role=randomUUID();
 await owner.query('INSERT INTO users(laboratory_id,id,display_name) VALUES($1,$2,$3)',[lab,user,'Lectura Salud sin Inventarios · SINTÉTICO']);
 await owner.query('INSERT INTO roles(laboratory_id,id,label) VALUES($1,$2,$3)',[lab,role,'Salud sin Inventarios · SINTÉTICO']);
 await owner.query("INSERT INTO role_permissions(id,laboratory_id,role_id,permission,scope) VALUES($1,$2,$3,'inteligencia.leer','laboratorio')",[randomUUID(),lab,role]);
 await owner.query('INSERT INTO user_roles(laboratory_id,user_id,role_id) VALUES($1,$2,$3)',[lab,user,role]);
 reader=await sesion(user);
});
after(async()=>{try{await app.close();}finally{await owner.end();}});
// Oráculo literal anterior: suma de TODOS surtidos por reason, sin estados ni
// SKU añadidos. Detecta incluso el surtido cuyo SKU no coincide con la reserva.
const LEGACY="SELECT count(*)::int AS total FROM (\n    WITH s AS (SELECT m.reason,-sum(m.quantity) AS q FROM stock_movements m WHERE m.laboratory_id=$1 AND m.movement_type='surtido' GROUP BY m.reason),\n      co AS (SELECT co.reservation_id,sum(co.applied_to_reservation) AS q FROM inventory_consumptions co WHERE co.laboratory_id=$1 AND co.reservation_id IS NOT NULL\n        GROUP BY co.reservation_id),\n      x AS (SELECT r.order_id,r.work_id,r.sku_id,r.id,r.fulfilled,coalesce(s.q,0)+coalesce(co.q,0) AS q FROM stock_reservations r\n        LEFT JOIN s ON s.reason='surtido de reserva '||r.id LEFT JOIN co ON co.reservation_id=r.id WHERE r.laboratory_id=$1)\n    SELECT coalesce((SELECT oa.folio FROM order_admin oa WHERE oa.laboratory_id=$1 AND oa.order_id=x.order_id),'?')\n  ||' \u00b7 trabajo '||coalesce((SELECT w.position::text FROM works w WHERE w.laboratory_id=$1 AND w.id=x.work_id),'?')\n  ||' \u00b7 '||coalesce((SELECT s.code FROM skus s WHERE s.laboratory_id=$1 AND s.id=x.sku_id),'?')||': atendido '||x.fulfilled::text||', registros '||x.q::text AS ref,x.id AS reservation_id\n    FROM x WHERE x.fulfilled<>x.q) q";

test('RESERVA_ATENDIDA conserva filas y errores incluso cancelada, SKU discordante y razones ajenas',async()=>{
 const c=await owner.connect();
 try{
  await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
  const reservation=(await c.query('SELECT * FROM stock_reservations WHERE laboratory_id=$1 ORDER BY id LIMIT 1',[lab])).rows[0];assert.ok(reservation);
  await c.query('SET LOCAL session_replication_role=replica');
  await c.query("UPDATE stock_reservations SET status='cancelada' WHERE laboratory_id=$1 AND id=$2",[lab,reservation.id]);
  for(const reason of ['surtido de reserva '+reservation.id,'surtido de reserva UUID-MALFORMADO-SINTETICO','surtido ajeno SINTETICO']) {
   const inserted=await c.query(`INSERT INTO stock_movements(laboratory_id,id,sku_id,lot_id,warehouse_id,movement_type,quantity,unit,order_id,work_id,actor_id,reason)
    SELECT laboratory_id,$2,sku_id,lot_id,warehouse_id,'surtido',-0.125,unit,$3,$4,actor_id,$5 FROM stock_movements
    WHERE laboratory_id=$1 AND sku_id<>$6 ORDER BY id LIMIT 1`,[lab,randomUUID(),reservation.order_id,reservation.work_id,reason,reservation.sku_id]);
   assert.equal(inserted.rowCount,1,'Cada anomalía sintética existe, incluido SKU discordante');
  }
  await c.query('SET LOCAL session_replication_role=origin');
  let actualSQL;const queries=new Map();
  const actual=await auditarInventario({query(sql,values){
   if(sql.startsWith('SELECT count(*)::int AS total FROM (')&&sql.includes('WITH s AS (SELECT'))actualSQL=sql;
   const result=c.query(sql,values);queries.set(JSON.stringify([sql,values]),result);return result;
  }},{labId:lab});
  assert.ok(actualSQL);
  const expected=await auditarInventario({query(sql,values){
   if(sql===actualSQL)return c.query(LEGACY,values);
   // La misma referencia y los mismos identificadores de TODAS filas, no sólo conteos.
   if(sql.startsWith('SELECT * FROM (')&&sql.includes('WITH s AS (SELECT'))return c.query('SELECT * FROM ('+LEGACY.slice('SELECT count(*)::int AS total FROM ('.length,-3)+') q LIMIT 5',values);
   // Comprobaciones ajenas reutilizan el resultado exacto de la misma RR:
   // sus muestras LIMIT 5 sin ORDER no definen otra selección de ejemplos.
   const cached=queries.get(JSON.stringify([sql,values]));assert.ok(cached);return cached;
  }},{labId:lab});
  assert.deepEqual(actual,expected);
  assert.equal(actual.ok,false);
  assert.equal(actual.checks.find(x=>x.code==='RESERVA_ATENDIDA').failures,1,'Caso controlado: sólo la cancelada tiene surtido discordante');
  const inner=sql=>sql.slice('SELECT count(*)::int AS total FROM ('.length,-3);
  for(const all of [false,true]) {
   const old=all?inner(LEGACY).replace('WHERE x.fulfilled<>x.q',''):inner(LEGACY);
   const fast=all?inner(actualSQL).replace('WHERE x.fulfilled<>x.q',''):inner(actualSQL);
   const diff=await c.query(`WITH expected AS(${old}),actual AS(${fast}) SELECT * FROM(
     SELECT * FROM expected EXCEPT ALL SELECT * FROM actual)x UNION ALL SELECT * FROM(
     SELECT * FROM actual EXCEPT ALL SELECT * FROM expected)y`,[lab]);assert.deepEqual(diff.rows,[]);
  }
  const own=(await c.query('SELECT * FROM ('+inner(actualSQL)+') q WHERE reservation_id=$2',[lab,reservation.id])).rows;
  assert.equal(own.length,1,'Cancelada con surtido discordante sigue visible como error');
  // Igualdad completa de Salud con permisos reales, incluida ocultación de refs.
  for(const session of [admin,coordinator,reader]) {
   const ctx=await contexto(c,config,await authFor(c,config,session.token));
   const old=await saludDato(c,ctx,{auditoriaInventario:async()=>expected});
   const fast=await saludDato(c,ctx,{auditoriaInventario:async()=>actual});
   assert.deepEqual(fast,old);
   const conflict=fast.conflictos.find(x=>x.id==='inventario_reserva_atendida');
   assert.ok(conflict&&conflict.conteo>0,'Anomalía propia presente: la privacidad no se prueba con conjunto vacío');
   if(session===reader) {assert.equal(ctx.inventario,false);assert.deepEqual(conflict.ejemplos,[]);}
   else {assert.equal(ctx.inventario,true);assert.ok(conflict.ejemplos.length>0);}
  }
 }finally{await c.query('ROLLBACK');c.release();}
});

test('Salud mantiene autorización y no expone referencias de Inventarios sin permiso',async()=>{
 assert.equal((await app.inject({url:'/api/v1/inteligencia/salud'})).statusCode,401);
 assert.equal((await http.get(technician,'/api/v1/inteligencia/salud')).status,403);
 for(const session of [admin,coordinator,reader]) {
  const result=await http.get(session,'/api/v1/inteligencia/salud');assert.equal(result.status,200);
  if(session===reader)assert.ok(result.body.conflictos.filter(x=>x.id.startsWith('inventario_')).every(x=>x.ejemplos.length===0));
 }
});
