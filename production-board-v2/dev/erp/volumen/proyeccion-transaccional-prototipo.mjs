import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {dbConLaboratorio} from '../../../apps/api/src/conexiones.js';
import {owner, sesion, nuevaApp, cliente, capturarOrden, config} from '../../../apps/api/test-erp/helpers.js';

// Prototipo desechable: sólo corre mediante entorno-prueba.mjs en una base nueva.
// No es migración ni se integra al lector de Producción.
const lab=config.labId;
let app,http,reader,recepcion,coordinador;
const one=async(sql,values=[])=> (await owner.query(sql,values)).rows[0];
const state=()=>one('SELECT certified FROM read_projection.state WHERE laboratory_id=$1',[lab]);
const dirty=()=>owner.query('SELECT scope_kind FROM read_projection.dirty WHERE laboratory_id=$1 ORDER BY scope_kind',[lab]).then(r=>r.rows.map(x=>x.scope_kind));
const clean=async()=>{await owner.query('DELETE FROM read_projection.dirty WHERE laboratory_id=$1',[lab]);await owner.query('UPDATE read_projection.state SET certified=true WHERE laboratory_id=$1',[lab]);};
const insertMark=async(c,kind,id)=>c.query(`INSERT INTO public.unit_changes(laboratory_id,instance_started,transaction_id,scope_kind,scope_id)
  VALUES($1,pg_postmaster_start_time(),pg_current_xact_id(),$2,$3) ON CONFLICT DO NOTHING`,[lab,kind,id]);

before(async()=>{
  const identity=await one(`SELECT current_database() AS db,shobj_description(oid,'pg_database') AS mark FROM pg_database WHERE datname=current_database()`);
  assert.match(identity.db,/^innovatech_erp_local_test_p7_projection_tx$/);
  assert.equal(identity.mark,'entorno-prueba');
  assert.equal((await one('SELECT public.unit_change_valid() AS valid')).valid,true);
  await owner.query(`CREATE SCHEMA read_projection`);
  await owner.query(`CREATE TABLE read_projection.state(laboratory_id uuid PRIMARY KEY REFERENCES public.laboratory_context(id),certified boolean NOT NULL)`);
  await owner.query(`CREATE TABLE read_projection.unit_rows(laboratory_id uuid NOT NULL,unit_id uuid NOT NULL,payload jsonb NOT NULL,
    PRIMARY KEY(laboratory_id,unit_id))`);
  await owner.query(`CREATE TABLE read_projection.dirty(laboratory_id uuid NOT NULL,instance_started timestamptz NOT NULL,
    transaction_id xid8 NOT NULL,scope_kind text NOT NULL,scope_id uuid NOT NULL,
    PRIMARY KEY(laboratory_id,instance_started,transaction_id,scope_kind,scope_id))`);
  await owner.query('INSERT INTO read_projection.state VALUES($1,true)',[lab]);
  await owner.query(`INSERT INTO read_projection.unit_rows SELECT laboratory_id,id,to_jsonb(pu) FROM public.production_units pu WHERE laboratory_id=$1`,[lab]);
  await owner.query(`CREATE FUNCTION read_projection.mark_dirty() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
    SET search_path=pg_catalog,public,read_projection,pg_temp AS $$
    BEGIN
      INSERT INTO read_projection.dirty VALUES(NEW.laboratory_id,NEW.instance_started,NEW.transaction_id,NEW.scope_kind,NEW.scope_id)
        ON CONFLICT DO NOTHING;
      UPDATE read_projection.state SET certified=false WHERE laboratory_id=NEW.laboratory_id;
      IF NOT FOUND THEN RAISE EXCEPTION 'read_projection state missing'; END IF;
      RETURN NULL;
    END $$`);
  await owner.query('REVOKE ALL ON FUNCTION read_projection.mark_dirty() FROM PUBLIC,innovatech_api');
  await owner.query(`CREATE CONSTRAINT TRIGGER unit_projection_dirty AFTER INSERT ON public.unit_changes
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION read_projection.mark_dirty()`);
  await owner.query('ALTER TABLE public.unit_changes ENABLE ALWAYS TRIGGER unit_projection_dirty');
  await owner.query('GRANT USAGE ON SCHEMA read_projection TO innovatech_api');
  await owner.query('GRANT SELECT ON read_projection.state,read_projection.unit_rows,read_projection.dirty TO innovatech_api');
  app=await nuevaApp();http=cliente(app);
  recepcion=await sesion('recepcion');coordinador=await sesion('coordinador');
  reader=new pg.Client(dbConLaboratorio(config.db,config.labId));await reader.connect();
});
after(async()=>{if(reader)await reader.end();if(app)await app.close();await owner.end();});

test('101 falla cerrada ante trigger nuevo; captura, corrección y cancelación invalidan en el commit y respetan RR antiguo',async()=>{
  assert.equal((await one('SELECT public.unit_change_valid() AS valid')).valid,false,
    '101 certifica exactamente un trigger en unit_changes; añadir el segundo exige nuevo fingerprint');
  await reader.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  assert.equal((await reader.query('SELECT certified FROM read_projection.state WHERE laboratory_id=$1',[lab])).rows[0].certified,true);
  const captured=await capturarOrden(http,recepcion,{patient:'Proyección tx · SINTÉTICO'});
  assert.equal((await state()).certified,false);
  assert.equal((await reader.query('SELECT certified FROM read_projection.state WHERE laboratory_id=$1',[lab])).rows[0].certified,true);
  await reader.query('ROLLBACK');
  assert.ok((await dirty()).includes('order'));

  await clean();
  let detail=(await http.get(coordinador,`/api/v1/tablero/ordenes/${captured.orderId}`)).body;
  let response=await http.post(coordinador,`/api/v1/tablero/ordenes/${captured.orderId}/revision`,
    {expected_revision:detail.revision,observations:'Corregir referencia sintética'});
  assert.equal(response.status,200,JSON.stringify(response.body));
  detail=(await http.get(coordinador,`/api/v1/tablero/ordenes/${captured.orderId}`)).body;
  const work=await one(`SELECT w.id,wv.catalog_item_id,wv.catalog_item_version::text AS version,wv.quantity::text AS quantity,
    wv.unit,wv.details_schema_version,ci.category FROM works w JOIN work_versions wv ON
    (wv.laboratory_id,wv.work_id,wv.work_revision)=(w.laboratory_id,w.id,w.work_revision)
    JOIN catalog_items ci ON (ci.laboratory_id,ci.id)=(wv.laboratory_id,wv.catalog_item_id)
    WHERE w.laboratory_id=$1 AND w.order_id=$2 ORDER BY w.position LIMIT 1`,[lab,captured.orderId]);
  const correction={contract_version:'2',customer_id:captured.customerId,context_id:captured.contextId,
    expected_revision:detail.revision,reason:'Corrección sintética',header:{patient_reference:'Proyección tx corregida · SINTÉTICO'},
    works:[{work_id:work.id,category:work.category,catalog_item_id:work.catalog_item_id,
      catalog_item_version:work.version,quantity:work.quantity,unit:work.unit,details_schema_version:work.details_schema_version,
      description:'Corrección sintética de trabajo'}]};
  response=await http.raw(recepcion,{method:'PATCH',url:`/api/v1/orders/${captured.orderId}`,payload:correction,
    headers:{'idempotency-key':randomUUID(),'x-order-context':captured.contextId}});
  assert.equal(response.status,200,JSON.stringify(response.body));
  assert.equal((await state()).certified,false);
  assert.ok((await dirty()).includes('work'));

  await clean();
  detail=(await http.get(coordinador,`/api/v1/tablero/ordenes/${captured.orderId}`)).body;
  response=await http.post(coordinador,`/api/v1/tablero/ordenes/${captured.orderId}/cancelacion`,
    {expected_revision:detail.revision,reason:'Cancelación sintética de prueba'});
  assert.equal(response.status,200,JSON.stringify(response.body));
  assert.equal((await state()).certified,false);
  assert.ok((await dirty()).includes('order'));
});

test('savepoint, rollback, marca global y commits cruzados no certifican una proyección obsoleta',async()=>{
  const zero='00000000-0000-0000-0000-000000000000';
  await clean();
  const c=await owner.connect();
  try{
    await c.query('BEGIN');await c.query('SAVEPOINT s');
    await insertMark(c,'global',zero);
    await c.query('SET CONSTRAINTS unit_projection_dirty IMMEDIATE');
    assert.equal((await c.query('SELECT certified FROM read_projection.state WHERE laboratory_id=$1',[lab])).rows[0].certified,false);
    await c.query('ROLLBACK TO SAVEPOINT s');
    assert.equal((await c.query('SELECT certified FROM read_projection.state WHERE laboratory_id=$1',[lab])).rows[0].certified,true);
    await c.query('ROLLBACK');
    assert.equal((await state()).certified,true);
    assert.deepEqual(await dirty(),[]);
  }finally{c.release();}

  const g=await owner.connect();
  try{await g.query('BEGIN');await insertMark(g,'global',zero);await g.query('COMMIT');}finally{g.release();}
  assert.equal((await state()).certified,false);
  assert.deepEqual(await dirty(),['global']);

  await clean();
  const a=await owner.connect(),b=await owner.connect();
  try{
    await a.query('BEGIN');await b.query('BEGIN');
    await insertMark(a,'unit',randomUUID());
    const xa=BigInt((await a.query('SELECT pg_current_xact_id()::text AS x')).rows[0].x);
    await insertMark(b,'work',randomUUID());
    const xb=BigInt((await b.query('SELECT pg_current_xact_id()::text AS x')).rows[0].x);
    assert.ok(xa<xb);
    await b.query('COMMIT');
    assert.equal((await state()).certified,false);
    assert.deepEqual(await dirty(),['work']);
    await a.query('COMMIT');
    assert.deepEqual(await dirty(),['unit','work']);
    assert.equal((await state()).certified,false);
  }finally{a.release();b.release();}
});
