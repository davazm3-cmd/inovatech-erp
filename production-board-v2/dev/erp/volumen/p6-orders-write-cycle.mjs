// Ciclo real API sobre clon anual: fuente puntual y costo de upsert privado
// DESPUÉS de cada commit de negocio. No prueba publicación atómica ni frescura.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {owner,config,nuevaApp,cliente,sesion,capturarOrden} from '../../../apps/api/test-erp/helpers.js';
import {ESTADO_GENERAL_SQL,UNIDADES_LATERAL,COBRO_LATERAL,POR_DECIDIR_SQL} from '../../../apps/api/src/dominio/ordenes.js';
import {estadoMaterialesSql} from '../../../apps/api/src/dominio/inventarios.js';
import {isoText} from '../../../apps/api/src/comun.js';

if(config.db.port!==55465||process.env.ERP_COMPOSE_PROJECT!=='inovatech-escala-20261009'
  || config.db.database!=='innovatech_erp_local_test_p6_orders_write')throw new Error('Se requiere copia p6_orders_write del arnés');
const source=await readFile(new URL('../../../apps/api/src/modulos/tablero-ordenes.js',import.meta.url),'utf8');
const once=(re,label)=>{const m=[...source.matchAll(re)];if(m.length!==1)throw new Error(`Plantilla ${label}: ${m.length}`);return m[0][1];};
const baseSource=once(/const baseSql = ([\s\S]*?);\nconst BASE_SQL/g,'baseSql');
const baseSql=Function('ESTADO_GENERAL_SQL','UNIDADES_LATERAL','COBRO_LATERAL','POR_DECIDIR_SQL','estadoMaterialesSql','isoText',
  `return ${baseSource}`)(ESTADO_GENERAL_SQL,UNIDADES_LATERAL,COBRO_LATERAL,POR_DECIDIR_SQL,estadoMaterialesSql,isoText);
const sqlTemplate=once(/const sourceQuery=\{name:[\s\S]*?,text:`([\s\S]*?)`, values:/g,'Órdenes');
const noPosition=r=>{const {__order_position,...rest}=r;return rest;};
let app;
try{
  const db=(await owner.query(`SELECT shobj_description(oid,'pg_database') AS mark FROM pg_database WHERE datname=current_database()`)).rows[0];
  assert.equal(db.mark,'entorno-prueba');
  await owner.query('CREATE SCHEMA p6_orders_probe');
  await owner.query(`CREATE TABLE p6_orders_probe.facts(laboratory_id uuid NOT NULL,order_id uuid NOT NULL,submitted_at timestamptz NOT NULL,
    closed_at timestamptz,raw jsonb NOT NULL,PRIMARY KEY(laboratory_id,order_id))`);
  await owner.query('CREATE INDEX facts_sort ON p6_orders_probe.facts(laboratory_id,submitted_at DESC,order_id)');
  app=await nuevaApp();const http=cliente(app),recepcion=await sesion('recepcion'),coordinador=await sesion('coordinador');
  const sqlFor=valid=>Function('baseSql','POR_DECIDIR_SQL','proyeccionD20',`return \`${sqlTemplate}\``)(baseSql,POR_DECIDIR_SQL,valid);
  async function inspect(label,orderId){
    const c=await owner.connect();
    try{
      await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
      const valid=(await c.query('SELECT public.health_material_valid($1) AS ok',[config.labId])).rows[0].ok;
      const sql=sqlFor(valid),point=sql.replace('WHERE a.laboratory_id=$1 AND (','WHERE a.laboratory_id=$1 AND a.order_id=$5 AND (')
        .replace('WHERE o.laboratory_id=$1 AND (','WHERE o.laboratory_id=$1 AND o.id=$5 AND (');
      assert.equal((point.match(/a\.order_id=\$5/g)??[]).length,1);
      assert.equal((point.match(/o\.id=\$5/g)??[]).length,1);
      const args=[config.labId,60,false,config.laboratoryTimezone];
      const start=performance.now();
      const expected=(await c.query(sql,args)).rows.find(x=>x.order_id===orderId);
      const fullMs=performance.now()-start;
      assert.ok(expected,`${label}: orden fuera de conjunto`);
      const pointStart=performance.now(),pointRows=(await c.query(point,[...args,orderId])).rows;
      const pointMs=performance.now()-pointStart;
      assert.equal(pointRows.length,1);
      assert.deepStrictEqual(noPosition(pointRows[0]),noPosition(expected));
      const lsn=(await c.query('SELECT pg_current_wal_lsn() AS lsn')).rows[0].lsn;
      const refreshStart=performance.now();
      await c.query(`INSERT INTO p6_orders_probe.facts(laboratory_id,order_id,submitted_at,closed_at,raw)
        SELECT $1,x.order_id,x.submitted_at::timestamptz,coalesce(x.delivered_at,x.cancelled_at)::timestamptz,to_jsonb(x)-'__order_position'
        FROM (${point}) x ON CONFLICT(laboratory_id,order_id) DO UPDATE SET
          submitted_at=EXCLUDED.submitted_at,closed_at=EXCLUDED.closed_at,raw=EXCLUDED.raw`,[...args,orderId]);
      const refreshMs=performance.now()-refreshStart;
      const stored=(await c.query('SELECT raw FROM p6_orders_probe.facts WHERE laboratory_id=$1 AND order_id=$2',[config.labId,orderId])).rows[0].raw;
      assert.deepStrictEqual(stored,noPosition(expected));
      await c.query('COMMIT');
      const wal=(await owner.query('SELECT pg_wal_lsn_diff(pg_current_wal_lsn(),$1::pg_lsn)::bigint::text AS b',[lsn])).rows[0].b;
      const noUp=(await owner.query('SELECT NOT EXISTS(SELECT 1 FROM production_units WHERE laboratory_id=$1 AND order_id=$2) AS no_up',[config.labId,orderId])).rows[0].no_up;
      const mark=(await owner.query(`SELECT scope_kind,count(*)::int AS n,bool_or(public.unit_change_relevant(laboratory_id,scope_kind,scope_id)) AS relevant
        FROM unit_changes WHERE laboratory_id=$1 AND (scope_id=$2::uuid OR scope_id IN
          (SELECT id FROM works WHERE laboratory_id=$1 AND order_id=$2))
        GROUP BY scope_kind`,[config.labId,orderId])).rows;
      console.log(JSON.stringify({stage:label,full_ms:+fullMs.toFixed(2),point_ms:+pointMs.toFixed(2),refresh_ms:+refreshMs.toFixed(2),
        wal_bytes:wal,no_up:noUp,unit_marks:mark,projection_valid:valid,parity:true}));
    }catch(e){await c.query('ROLLBACK').catch(()=>{});throw e;}finally{c.release();}
  }
  const captured=await capturarOrden(http,recepcion,{patient:'P6 orden proyección · SINTÉTICO'});
  await inspect('captura',captured.orderId);
  let detail=(await http.get(coordinador,`/api/v1/tablero/ordenes/${captured.orderId}`)).body;
  const reviewed=await http.post(coordinador,`/api/v1/tablero/ordenes/${captured.orderId}/revision`,
    {expected_revision:detail.revision,observations:'Corregir referencia sintética'});
  assert.equal(reviewed.status,200,JSON.stringify(reviewed.body));
  await inspect('revision',captured.orderId);
  detail=(await http.get(coordinador,`/api/v1/tablero/ordenes/${captured.orderId}`)).body;
  const work=(await owner.query(`SELECT w.id,wv.catalog_item_id,wv.catalog_item_version::text AS version,wv.quantity::text AS quantity,
    wv.unit,wv.details_schema_version,ci.category FROM works w JOIN work_versions wv ON
    (wv.laboratory_id,wv.work_id,wv.work_revision)=(w.laboratory_id,w.id,w.work_revision)
    JOIN catalog_items ci ON (ci.laboratory_id,ci.id)=(wv.laboratory_id,wv.catalog_item_id)
    WHERE w.laboratory_id=$1 AND w.order_id=$2 ORDER BY w.position LIMIT 1`,[config.labId,captured.orderId])).rows[0];
  const correction={contract_version:'2',customer_id:captured.customerId,context_id:captured.contextId,
    expected_revision:detail.revision,reason:'Corrección sintética',header:{patient_reference:'P6 orden corregida · SINTÉTICO'},
    works:[{work_id:work.id,category:work.category,catalog_item_id:work.catalog_item_id,
      catalog_item_version:work.version,quantity:work.quantity,unit:work.unit,details_schema_version:work.details_schema_version,
      description:'Corrección sintética de trabajo'}]};
  const changed=await http.raw(recepcion,{method:'PATCH',url:`/api/v1/orders/${captured.orderId}`,payload:correction,
    headers:{'idempotency-key':randomUUID(),'x-order-context':captured.contextId}});
  assert.equal(changed.status,200,JSON.stringify(changed.body));
  await inspect('correccion',captured.orderId);
  detail=(await http.get(coordinador,`/api/v1/tablero/ordenes/${captured.orderId}`)).body;
  const cancelled=await http.post(coordinador,`/api/v1/tablero/ordenes/${captured.orderId}/cancelacion`,
    {expected_revision:detail.revision,reason:'Cancelación sintética de prueba'});
  assert.equal(cancelled.status,200,JSON.stringify(cancelled.body));
  await inspect('cancelacion',captured.orderId);
}finally{await app?.close().catch(()=>{});await owner.end();}
