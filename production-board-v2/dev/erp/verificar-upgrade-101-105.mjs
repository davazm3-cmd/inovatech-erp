// Ejecutar solo mediante entorno-prueba.mjs --pre101 --sin-servidores.
// Prepara datos sintéticos con el esquema hasta 107_captura_ciclo (antes 100) y verifica el migrador real completo.
import assert from 'node:assert/strict';
import pg from 'pg';
import {cargarConfig, ownerDb} from '../../apps/api/src/config.js';
import {assertAdminTarget} from '../../apps/api/src/database-identity.js';
import {migrarConReintento} from '../../apps/api/src/migrate.js';

const config = cargarConfig();
assertAdminTarget(config);
if (!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(config.db.database)) throw new Error('upgrade exige una base de prueba');
const ids = {
  lab: 'a1000000-0000-4000-8000-000000000001', actor: 'a1000000-0000-4000-8000-000000000002',
  dentist: 'a1000000-0000-4000-8000-000000000003', item: 'a1000000-0000-4000-8000-000000000004',
  list: 'a1000000-0000-4000-8000-000000000005', order: 'a1000000-0000-4000-8000-000000000006',
  work: 'a1000000-0000-4000-8000-000000000007',
};
const pool = new pg.Pool(ownerDb(config));
try {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const marker = (await c.query("SELECT shobj_description(oid,'pg_database') AS marker FROM pg_database WHERE datname=current_database()")).rows[0]?.marker;
    assert.equal(marker, 'entorno-prueba');
    const last = (await c.query('SELECT name FROM public.schema_migrations ORDER BY name DESC LIMIT 1')).rows[0]?.name;
    assert.equal(last, '107_captura_ciclo.sql');
    await c.query("INSERT INTO public.laboratory_context(id,environment) VALUES($1,'desarrollo')", [ids.lab]);
    await c.query("INSERT INTO public.users(laboratory_id,id,display_name) VALUES($1,$2,'Administración sintética')", [ids.lab, ids.actor]);
    await c.query("INSERT INTO public.user_grants(id,laboratory_id,user_id,permission,scope) VALUES(gen_random_uuid(),$1,$2,'configuracion.usuarios','laboratorio')", [ids.lab, ids.actor]);
    await c.query("INSERT INTO public.dentists(laboratory_id,id,display_name) VALUES($1,$2,'Dentista sintético')", [ids.lab, ids.dentist]);
    await c.query("INSERT INTO public.catalog_items(laboratory_id,id,category) VALUES($1,$2,'fija')", [ids.lab, ids.item]);
    await c.query("INSERT INTO public.catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic) VALUES($1,$2,1,'Concepto sintético','unidad_sintetica','sin-detalles-v1',true)", [ids.lab, ids.item]);
    await c.query("INSERT INTO public.price_lists(laboratory_id,id,code,name,is_default) VALUES($1,$2,'PRUEBA','Lista sintética',true)", [ids.lab, ids.list]);
    await c.query('INSERT INTO public.price_list_items(laboratory_id,price_list_id,catalog_item_id,price) VALUES($1,$2,$3,0)', [ids.lab, ids.list, ids.item]);
    await c.query('INSERT INTO public.orders(laboratory_id,id,captured_by,submitted_by) VALUES($1,$2,$3,$3)', [ids.lab, ids.order, ids.actor]);
    await c.query("INSERT INTO public.order_header_versions(laboratory_id,order_id,header_revision,patient_reference,requesting_dentist_id) VALUES($1,$2,1,'Paciente sintético',$3)", [ids.lab, ids.order, ids.dentist]);
    await c.query('INSERT INTO public.works(laboratory_id,id,order_id,position) VALUES($1,$2,$3,1)', [ids.lab, ids.work, ids.order]);
    await c.query("INSERT INTO public.work_versions(laboratory_id,work_id,work_revision,catalog_item_id,catalog_item_version,quantity,unit,details_schema_version,details) VALUES($1,$2,1,$3,1,1,'unidad_sintetica','sin-detalles-v1','{}')", [ids.lab, ids.work, ids.item]);
    await c.query("INSERT INTO public.work_assignments VALUES($1,$2,1,'pendiente','RUTA_OPERATIVA_PENDIENTE')", [ids.lab, ids.work]);
    await c.query('INSERT INTO public.order_price_lines(laboratory_id,order_id,work_id,catalog_item_id,quantity,unit_price,line_amount) VALUES($1,$2,$3,$4,1,125,125)', [ids.lab, ids.order, ids.work, ids.item]);
    await c.query("UPDATE public.order_admin SET amount=125,amount_source='manual',revision=revision+1 WHERE laboratory_id=$1 AND order_id=$2", [ids.lab, ids.order]);
    await c.query('COMMIT');
  } catch (error) {
    await c.query('ROLLBACK');
    throw error;
  } finally {
    c.release();
  }

  await migrarConReintento(config);
  const result = await pool.query(`SELECT p.price::text,p.revision,p.retired_at IS NOT NULL AS retired,p.retire_reason,
      u.active AS migration_actor_active,o.status,o.http_status,a.action,(a.data->>'count')::int AS retired_count
    FROM public.price_list_items p
    JOIN public.users u ON (u.laboratory_id,u.id)=(p.laboratory_id,p.retired_by)
    JOIN public.operations o ON (o.laboratory_id,o.actor_id,o.operation_id)=(p.laboratory_id,p.retired_by,p.retire_operation_id)
    JOIN public.audit_entries a ON (a.laboratory_id,a.actor_id,a.operation_id)=(o.laboratory_id,o.actor_id,o.operation_id)
    WHERE p.laboratory_id=$1 AND p.price_list_id=$2 AND p.catalog_item_id=$3`, [ids.lab, ids.list, ids.item]);
  assert.equal(result.rowCount, 1);
  const price = result.rows[0];
  assert.equal(price.price, '0.00');
  assert.equal(Number(price.revision), 2);
  assert.equal(price.retired, true);
  assert.equal(price.migration_actor_active, false);
  assert.equal(price.status, 'confirmed');
  assert.equal(price.http_status, 200);
  assert.equal(price.action, 'ceros_anteriores_retirados');
  assert.equal(price.retired_count, 1);
  assert.match(price.retire_reason, /cero anterior sin declaración expresa/);

  const quote = await pool.query(`SELECT q.kind,q.quote_revision,q.base_order_revision,q.total::text,q.missing_count,
      q.created_by,q.at,ol.line_no,ol.line_amount::text,ol.work_revision,qw.subtotal::text
    FROM public.order_quotes q
    JOIN public.order_price_lines ol ON (ol.laboratory_id,ol.order_id,ol.quote_revision)=(q.laboratory_id,q.order_id,q.quote_revision)
    JOIN public.order_quote_works qw ON (qw.laboratory_id,qw.order_id,qw.quote_revision,qw.work_id)=(q.laboratory_id,q.order_id,q.quote_revision,ol.work_id)
    WHERE q.laboratory_id=$1 AND q.order_id=$2`, [ids.lab, ids.order]);
  assert.equal(quote.rowCount, 1);
  const row = quote.rows[0];
  assert.equal(row.kind, 'legado');
  assert.equal(Number(row.quote_revision), 1);
  assert.equal(Number(row.base_order_revision), 1);
  assert.equal(row.total, '125.00');
  assert.equal(row.missing_count, 0);
  assert.equal(row.created_by, null);
  assert.equal(row.at, null);
  assert.equal(row.line_no, 1);
  assert.equal(row.line_amount, '125.00');
  assert.equal(Number(row.work_revision), 1);
  assert.equal(row.subtotal, '125.00');
  console.log('[upgrade 101/105] precio cero retirado con auditoría y cotización legada íntegra');
} finally {
  await pool.end();
}
