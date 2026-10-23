// Cardinalidad de refresco de Órdenes en clon anual; solo lecturas agregadas.
import pg from 'pg';
import {cargarConfig,ownerDb} from '../../../apps/api/src/config.js';
const cfg=cargarConfig();
if(cfg.environment!=='desarrollo'||cfg.db.port!==55465||process.env.ERP_COMPOSE_PROJECT!=='inovatech-escala-20261009'
  || cfg.db.database!=='innovatech_erp_local_test_p6_orders_deps')throw new Error('Se requiere copia p6_orders_deps del arnés');
const c=new pg.Client({...ownerDb(cfg),statement_timeout:90000});await c.connect();
try{
  await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  const lab=(await c.query('SELECT id FROM laboratory_context LIMIT 1')).rows[0].id;
  const query={
    dentist:`SELECT h.requesting_dentist_id AS k,count(*)::int AS n FROM orders o
      JOIN order_header_versions h ON (h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision)
      WHERE o.laboratory_id=$1 GROUP BY 1`,
    customer:`SELECT customer_id AS k,count(*)::int AS n FROM orders WHERE laboratory_id=$1 GROUP BY 1`,
    site:`SELECT site_id AS k,count(*)::int AS n FROM order_admin WHERE laboratory_id=$1 GROUP BY 1`,
    catalog_item:`SELECT wv.catalog_item_id AS k,count(DISTINCT w.order_id)::int AS n FROM works w
      JOIN work_versions wv ON (wv.laboratory_id,wv.work_id,wv.work_revision)=(w.laboratory_id,w.id,w.work_revision)
      WHERE w.laboratory_id=$1 AND w.retired_at IS NULL GROUP BY 1`,
    station:`SELECT pu.station_id AS k,count(DISTINCT pu.order_id)::int AS n FROM production_units pu
      WHERE pu.laboratory_id=$1 GROUP BY 1`,
    work:`SELECT order_id AS k,count(*)::int AS n FROM works WHERE laboratory_id=$1 AND retired_at IS NULL GROUP BY 1`,
    material_fact:`SELECT w.order_id AS k,count(*)::int AS n FROM health_material_facts hf JOIN works w
      ON (w.laboratory_id,w.id)=(hf.laboratory_id,hf.work_id) WHERE hf.laboratory_id=$1 GROUP BY 1`,
  };
  for(const [name,sql] of Object.entries(query)){
    const n=(await c.query(`SELECT count(*)::int AS keys,coalesce(sum(n),0)::int AS total,coalesce(max(n),0)::int AS max,
      coalesce(percentile_disc(0.95) WITHIN GROUP(ORDER BY n),0)::int AS p95 FROM (${sql}) s`,[lab])).rows[0];
    console.log(JSON.stringify({dependency:name,...n}));
  }
  const totals=(await c.query(`SELECT (SELECT count(*)::int FROM orders WHERE laboratory_id=$1) AS orders,
    (SELECT count(*)::int FROM production_units WHERE laboratory_id=$1) AS units,
    (SELECT count(*)::int FROM works WHERE laboratory_id=$1 AND retired_at IS NULL) AS works`,[lab])).rows[0];
  console.log(JSON.stringify({totals}));
  await c.query('ROLLBACK');
}finally{await c.end();}
