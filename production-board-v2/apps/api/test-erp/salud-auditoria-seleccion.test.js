import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {owner,config,sesion} from './helpers.js';
import {exigirBaseDePrueba} from '../../../dev/erp/volumen/comun.mjs';
import {authFor} from '../src/security.js';
import {contexto,saludDato} from '../src/dominio/inteligencia.js';
import {auditarInventario} from '../src/dominio/consistencia-inventario.js';
const avisos=['SOBRANTE_ENTREGADO','EVENTOS_PENDIENTES'];let admin;
before(async()=>{await exigirBaseDePrueba(owner,config.db.database);admin=await sesion('admin');});
after(()=>owner.end());

test('la selección de avisos rechaza errores, códigos desconocidos y formas inválidas antes de consultar',async()=>{
 const noQuery={query(){throw Error('No debe consultar con una selección inválida');}};
 for(const value of ['EVENTOS_PENDIENTES',['EVENTOS_PENDIENTE'],['SALDO_LIBRO'],[null]])
  await assert.rejects(auditarInventario(noQuery,{labId:config.labId},{avisos:value}),TypeError);
});

test('Salud conserva JSON y todos los errores; la auditoría completa sigue contando los avisos no publicados',async()=>{
 const c=await owner.connect();
 try{
  await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
  // Anomalías exclusivamente sintéticas y revertidas: la auditoría debe
  // detectarlas. No cambiar reglas ni borrar hechos para fabricar verde.
  await c.query('SET LOCAL session_replication_role=replica');
  // Otras pruebas pueden dejar el primer saldo en el máximo de numeric(14,4).
  // Desviarlo en la dirección con espacio conserva la anomalía sin desbordar.
  await c.query(`UPDATE stock_balances SET on_hand=CASE WHEN on_hand<=9999999998.9999 THEN on_hand+1 ELSE on_hand-1 END
    WHERE laboratory_id=$1 AND (sku_id,lot_id,warehouse_id) IN
    (SELECT sku_id,lot_id,warehouse_id FROM stock_balances WHERE laboratory_id=$1 ORDER BY sku_id,lot_id,warehouse_id LIMIT 1)`,[config.labId]);
  const pair=(await c.query(`SELECT movement_id,prev_created FROM (
    SELECT s.movement_id,lag(m.created_at) OVER(PARTITION BY s.sku_id ORDER BY s.seq) AS prev_created
    FROM inventory_movement_cost_snapshots s JOIN stock_movements m ON (m.laboratory_id,m.id)=(s.laboratory_id,s.movement_id)
    WHERE s.laboratory_id=$1) x WHERE prev_created IS NOT NULL ORDER BY movement_id LIMIT 1`,[config.labId])).rows[0];
  assert.ok(pair,'semilla con dos movimientos del mismo SKU');
  await c.query('UPDATE stock_movements SET created_at=$3::timestamptz-interval \'1 second\' WHERE laboratory_id=$1 AND id=$2',[config.labId,pair.movement_id,pair.prev_created]);
  const custody=(await c.query('SELECT work_id FROM inventory_delivery_custody WHERE laboratory_id=$1 AND assigned>0 ORDER BY work_id LIMIT 1',[config.labId])).rows[0];
  assert.ok(custody,'semilla con material asignado');
  await c.query("UPDATE production_units SET status='entregada',quality_status='aprobada',delivered_at=transaction_timestamp(),revision=revision+1 WHERE laboratory_id=$1 AND work_id=$2",[config.labId,custody.work_id]);
  await c.query('SET LOCAL session_replication_role=origin');
  await c.query(`INSERT INTO business_events(laboratory_id,id,order_id,actor_id,operation_id,type,revision,content)
    SELECT laboratory_id,gen_random_uuid(),order_id,actor_id,operation_id,'orden_enviada',revision,
      '{"demand":[],"note":"Pendiente de prueba · SINTÉTICO"}'::jsonb
    FROM business_events WHERE laboratory_id=$1 ORDER BY id LIMIT 1`,[config.labId]);
  const ctx=await contexto(c,config,await authFor(c,config,admin.token));
  const full=await auditarInventario(c,{labId:config.labId});
  assert.ok(full.checks.find(x=>x.code==='COSTO_ORDEN').failures>0,'default conserva aviso excluido de Salud');
  for(const code of ['SALDO_LIBRO',...avisos])assert.ok(full.checks.find(x=>x.code===code).failures>0,code);
  const sql=[];
  const recording={query(...args){sql.push(typeof args[0]==='string'?args[0]:args[0].text);return c.query(...args);}};
  const selected=await auditarInventario(recording,{labId:config.labId},{avisos});
  assert.deepEqual(selected.checks,full.checks.filter(x=>x.level==='error'||avisos.includes(x.code)));
  assert.equal(selected.ok,full.ok);
  assert.ok(!sql.some(text=>text.includes('lag(m.created_at)')),'omite SQL COSTO_ORDEN antes de count y ejemplos');
  const expected=await saludDato(c,ctx,{auditoriaInventario:async()=>full});
  const actual=await saludDato(c,ctx,{auditoriaInventario:async()=>selected});
  assert.deepEqual(JSON.parse(JSON.stringify(actual)),JSON.parse(JSON.stringify(expected)));
  assert.ok(actual.conflictos.find(x=>x.id==='inventario_saldo_libro').conteo>0);
  for(const code of avisos)assert.ok(actual.brechas.find(x=>x.id==='inventario_'+code.toLowerCase()).conteo>0);
  const errorsOnly=await auditarInventario(c,{labId:config.labId},{avisos:[]});
  assert.deepEqual(errorsOnly.checks,full.checks.filter(x=>x.level==='error'));
 }finally{await c.query('ROLLBACK');c.release();}
});
