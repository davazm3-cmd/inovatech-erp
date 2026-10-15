// Instalación/desmontaje del borrador 43 fuentes, sólo en base del arnés.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import pg from 'pg';
import {cargarConfig, ownerDb} from '../../../apps/api/src/config.js';

const cfg=cargarConfig();
if(cfg.environment!=='desarrollo'||cfg.db.port!==55465||
  cfg.db.database!=='innovatech_erp_local_test_p6_orders_sources'||
  process.env.ERP_COMPOSE_PROJECT!=='inovatech-escala-20261009')
  throw new Error('Sólo clon p6_orders_sources');
const c=new pg.Client(ownerDb(cfg));
await c.connect();
try {
  const sql=await readFile(new URL('./p6-orders-43-source-draft.sql',import.meta.url),'utf8');
  const migration101=await readFile(new URL('../../../apps/api/migrations/101_unidades_marcas_fuente.sql',import.meta.url),'utf8');
  const source101=[...migration101.matchAll(/\('([^']+)','([^']+)','([^']+)'\)/g)]
    .filter(m=>!['global','order','work','unit'].includes(m[1])).slice(0,36).map(m=>m[1]);
  const draftSources=[...sql.matchAll(/^ \('([^']+)','(?:global|order|work|unit|finance)','[^']+'\)[,;]$/gm)].map(m=>m[1]);
  assert.equal(source101.length,36,'migración 101 mantiene 36 fuentes');
  assert.deepEqual(draftSources.slice(0,36),source101,'borrador conserva las fuentes de 101');
  assert.equal(draftSources.length,43,'borrador agrega exactamente siete fuentes');
  assert.equal((await c.query("SELECT shobj_description(oid,'pg_database') AS mark FROM pg_database WHERE datname=current_database()"))
    .rows[0].mark,'entorno-prueba');
  assert.equal((await c.query('SELECT public.unit_change_valid() AS valid')).rows[0].valid,true);
  await c.query('BEGIN');
  await c.query(sql);
  const sources=(await c.query('SELECT count(*)::int AS n FROM p6_orders_draft.sources')).rows[0].n;
  const triggers=(await c.query(`SELECT count(*)::int AS n FROM pg_trigger t
    JOIN pg_class c ON c.oid=t.tgrelid WHERE c.relnamespace='public'::regnamespace
    AND t.tgname IN ('p6_order_mark','p6_order_mark_truncate') AND t.tgenabled='A'`)).rows[0].n;
  assert.equal(sources,43);assert.equal(triggers,86);
  assert.equal((await c.query('SELECT public.unit_change_valid() AS valid')).rows[0].valid,true);
  await c.query('COMMIT');
  const lab=(await c.query('SELECT id FROM public.laboratory_context LIMIT 1')).rows[0].id;
  const order=(await c.query('SELECT order_id FROM public.order_admin WHERE laboratory_id=$1 LIMIT 1',[lab])).rows[0];
  if(order){
    await c.query('BEGIN');
    await c.query('UPDATE public.order_admin SET revision=revision+1 WHERE laboratory_id=$1 AND order_id=$2',
      [lab,order.order_id]);
    const marks=(await c.query('SELECT scope,order_id FROM p6_orders_draft.pending WHERE laboratory_id=$1',[lab])).rows;
    assert.deepEqual(marks,[{scope:'order',order_id:order.order_id}]);
    await c.query('ROLLBACK');
    assert.equal((await c.query('SELECT count(*)::int AS n FROM p6_orders_draft.pending')).rows[0].n,0);

    // El conciliador debe consumir sólo la marca que vio en su instantánea.
    // Una escritura confirmada después de abrir RR debe quedar pendiente.
    await c.query('UPDATE public.order_admin SET revision=revision+1 WHERE laboratory_id=$1 AND order_id=$2',
      [lab,order.order_id]);
    await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
    const observed=(await c.query(`SELECT transaction_id::text AS transaction_id,order_id
      FROM p6_orders_draft.pending WHERE laboratory_id=$1 AND order_id=$2`,[lab,order.order_id])).rows;
    assert.equal(observed.length,1);
    const writer=new pg.Client(ownerDb(cfg));
    await writer.connect();
    try {
      await writer.query('UPDATE public.order_admin SET revision=revision+1 WHERE laboratory_id=$1 AND order_id=$2',
        [lab,order.order_id]);
    } finally {await writer.end();}
    assert.equal((await c.query(`SELECT count(*)::int AS n FROM p6_orders_draft.pending
      WHERE laboratory_id=$1 AND order_id=$2`,[lab,order.order_id])).rows[0].n,1,
      'lector RR conserva una sola marca visible');
    const removed=await c.query(`DELETE FROM p6_orders_draft.pending
      WHERE laboratory_id=$1 AND instance_started=pg_postmaster_start_time()
        AND transaction_id=$2::xid8 AND order_id=$3`,
      [lab,observed[0].transaction_id,order.order_id]);
    assert.equal(removed.rowCount,1,'el conciliador consume exactamente la marca visible');
    await c.query('COMMIT');
    const remaining=(await c.query(`SELECT transaction_id::text AS transaction_id FROM p6_orders_draft.pending
      WHERE laboratory_id=$1 AND order_id=$2`,[lab,order.order_id])).rows;
    assert.equal(remaining.length,1,'la segunda marca debe sobrevivir al conciliador');
    assert.notEqual(remaining[0].transaction_id,observed[0].transaction_id);
  }
  await c.query('DROP SCHEMA p6_orders_draft CASCADE');
  assert.equal((await c.query(`SELECT count(*)::int AS n FROM pg_trigger
    WHERE tgname IN ('p6_order_mark','p6_order_mark_truncate')`)).rows[0].n,0);
  assert.equal((await c.query('SELECT public.unit_change_valid() AS valid')).rows[0].valid,true);
  console.log(JSON.stringify({sources,triggers,order_mark_tested:!!order,rollback_clean:true,
    interleaved_commits_tested:!!order,teardown_clean:true,
    unit_101_valid:true,scope:'borrador experimental; sin certificado ni fast path'}));
} finally {await c.end();}
