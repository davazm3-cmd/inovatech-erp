// Instala y revierte el borrador de marcas en un clon anual del arnés.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {performance} from 'node:perf_hooks';
import pg from 'pg';
import {cargarConfig,ownerDb} from '../../../apps/api/src/config.js';

const cfg=cargarConfig();
if(cfg.environment!=='desarrollo'||cfg.db.port!==55465
  ||process.env.ERP_COMPOSE_PROJECT!=='inovatech-escala-20261009'
  ||cfg.db.database!=='innovatech_erp_local_test_p6_consumption_sources')
  throw new Error('Se requiere copia p6_consumption_sources del arnés');
const sql=await readFile(new URL('./p6-consumption-source-draft.sql',import.meta.url),'utf8');
const c=new pg.Client(ownerDb(cfg));await c.connect();
try{
  const mark=(await c.query(`SELECT shobj_description(oid,'pg_database') AS mark
    FROM pg_database WHERE datname=current_database()`)).rows[0].mark;
  assert.equal(mark,'entorno-prueba');
  await c.query('BEGIN');
  const start=performance.now();
  await c.query(sql);
  const installMs=+(performance.now()-start).toFixed(2);
  const triggers=(await c.query(`SELECT count(*)::int AS n FROM pg_trigger
    WHERE tgname IN ('p6_consumption_mark','p6_consumption_truncate') AND NOT tgisinternal`)).rows[0].n;
  assert.equal(triggers,14);
  const lab=(await c.query('SELECT id FROM laboratory_context LIMIT 1')).rows[0].id;
  const sku=(await c.query('SELECT id FROM skus WHERE laboratory_id=$1 LIMIT 1',[lab])).rows[0]?.id;
  assert.ok(sku);
  await c.query('SAVEPOINT sku_probe');
  const updated=await c.query(`UPDATE skus SET display_name=display_name||' [sonda]'
    WHERE laboratory_id=$1 AND id=$2`,[lab,sku]);
  assert.equal(updated.rowCount,1);
  const xid=(await c.query('SELECT pg_current_xact_id()::text AS xid')).rows[0].xid;
  const changes=(await c.query(`SELECT scope_kind,scope_id::text AS scope_id
    FROM p6_consumption_sources.changes WHERE laboratory_id=$1 AND transaction_id=$2::xid8`,[lab,xid])).rows;
  assert.deepStrictEqual(changes,[{scope_kind:'global',scope_id:'00000000-0000-0000-0000-000000000000'}]);
  const oldMarks=(await c.query(`SELECT count(*)::int AS n FROM unit_changes
    WHERE laboratory_id=$1 AND transaction_id=$2::xid8`,[lab,xid])).rows[0].n;
  assert.equal(oldMarks,0);
  assert.equal((await c.query('SELECT unit_change_valid() AS valid')).rows[0].valid,true);
  await c.query('ROLLBACK TO SAVEPOINT sku_probe');
  const sharedLot=(await c.query(`SELECT l.id FROM stock_lots l JOIN stock_movements m
    ON (m.laboratory_id,m.lot_id)=(l.laboratory_id,l.id)
    WHERE l.laboratory_id=$1 AND m.work_id IS NOT NULL
    GROUP BY l.id HAVING count(DISTINCT m.work_id)>1 LIMIT 1`,[lab])).rows[0]?.id;
  assert.ok(sharedLot,'el clon anual debe tener un lote usado por más de un trabajo');
  await c.query('UPDATE stock_lots SET code=code WHERE laboratory_id=$1 AND id=$2',[lab,sharedLot]);
  const lotXid=(await c.query('SELECT pg_current_xact_id()::text AS xid')).rows[0].xid;
  const lotChanges=(await c.query(`SELECT scope_kind FROM p6_consumption_sources.changes
    WHERE laboratory_id=$1 AND transaction_id=$2::xid8`,[lab,lotXid])).rows;
  assert.deepStrictEqual(lotChanges,[{scope_kind:'global'}]);
  const teardownStart=performance.now();
  await c.query('DROP SCHEMA p6_consumption_sources CASCADE');
  const teardownMs=+(performance.now()-teardownStart).toFixed(2);
  assert.equal((await c.query(`SELECT count(*)::int AS n FROM pg_trigger
    WHERE tgname IN ('p6_consumption_mark','p6_consumption_truncate') AND NOT tgisinternal`)).rows[0].n,0);
  console.log(JSON.stringify({install_ms:installMs,teardown_ms:teardownMs,triggers,
    sku_scope:changes[0].scope_kind,shared_lot_scope:lotChanges[0].scope_kind,
    marks_101:oldMarks,transaction:'rolled back'}));
}finally{await c.query('ROLLBACK').catch(()=>{});await c.end();}
