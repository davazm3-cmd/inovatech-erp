import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {owner,config,nuevaApp,cliente,sesion} from './helpers.js';
import {auditarInventario} from '../src/dominio/consistencia-inventario.js';
import {exigirBaseDePrueba} from '../../../dev/erp/volumen/comun.mjs';
let app,http,admin;
before(async()=>{await exigirBaseDePrueba(owner,config.db.database);app=await nuevaApp();http=cliente(app);admin=await sesion('admin');});
after(async()=>{await app?.close();await owner.end();});
// «Actualizar» (lectura exacta): Salud sirve una foto de hasta 15 min (P7 frescura); aquí se comprueba el valor tras cada cambio.
const salud=async()=>{const r=await http.get(admin,'/api/v1/inteligencia/salud?actualizar=1');assert.equal(r.status,200,JSON.stringify(r.body));return r.body;};
const fallas=(r,id)=>r.conflictos.find(x=>x.id===id)?.conteo??0;

test('Producción conserva las coberturas por UP contra búsquedas independientes por salida',async()=>{
 const r=(await owner.query(`WITH expected AS (SELECT e.unit_id AS id,count(*)::int AS den,
   count(e.technician_staff_id)::int AS tecnico,
   count(*) FILTER(WHERE EXISTS(SELECT 1 FROM piecework_participations p WHERE p.laboratory_id=e.laboratory_id AND p.source_event_id=e.id))::int AS participacion,
   count(*) FILTER(WHERE (SELECT max(i.seq) FROM production_unit_events i WHERE i.laboratory_id=e.laboratory_id AND i.unit_id=e.unit_id AND i.type='inicio' AND i.seq<e.seq)
     >coalesce((SELECT max(i.seq) FROM production_unit_events i WHERE i.laboratory_id=e.laboratory_id AND i.unit_id=e.unit_id AND i.type='entrada' AND i.seq<e.seq),0))::int AS inicio
   FROM production_unit_events e WHERE e.laboratory_id=$1 AND e.type='salida' GROUP BY e.unit_id)
 SELECT count(*)::int AS diferencias FROM expected e FULL JOIN (SELECT * FROM health_production_facts WHERE laboratory_id=$1) f USING(id)
 WHERE coalesce(e.den,0) IS DISTINCT FROM coalesce(f.den,0) OR coalesce(e.tecnico,0) IS DISTINCT FROM coalesce(f.tecnico,0)
   OR coalesce(e.participacion,0) IS DISTINCT FROM coalesce(f.participacion,0) OR coalesce(e.inicio,0) IS DISTINCT FROM coalesce(f.inicio,0)`,[config.labId])).rows[0];
 assert.equal(r.diferencias,0);
});

// Oráculo de requisitos: sumas CASE por clase/origen, sin invocar productores,
// la función canónica ni las funciones de lectura de las proyecciones.
const predicados={por_resolver:"kind='por_resolver'",conservado:"kind='conservado'",consumido:"kind='consumido'",perdido:"kind='perdido'",
 registrada:"kind='devolucion_registrada'",recibida:"kind='devolucion_recibida'",faltante:"kind='devolucion_faltante'",no_apto:"kind='no_apto'",
 baja:"kind='baja'",devuelto_up:"kind='devuelto_up'",de_asignado:"source='asignado'",de_pendiente:"source='pendiente'",
 corregido:"kind='consumo_corregido'",a_asignado:"kind='consumo_corregido' AND target='asignado'",a_pendiente:"kind='consumo_corregido' AND target='pendiente'"};
const comprobarCustodia=async c=>{
 const columns=Object.entries(predicados).map(([name,cond])=>`sum(CASE WHEN ${cond} THEN quantity ELSE 0 END) AS ${name}`).join(',');
 const diferencias=Object.keys(predicados).map(name=>`coalesce(e.${name},0) IS DISTINCT FROM coalesce(f.${name},0)`).join(' OR ');
 const r=(await c.query(`WITH expected AS (SELECT delivery_movement_id AS id,${columns} FROM inventory_custody_entries WHERE laboratory_id=$1 GROUP BY delivery_movement_id)
 SELECT count(*)::int AS n FROM expected e FULL JOIN (SELECT * FROM health_custody_delivery WHERE laboratory_id=$1) f USING(id) WHERE ${diferencias}`,[config.labId])).rows[0];
 assert.equal(r.n,0);
 const co=(await c.query(`WITH expected AS (SELECT consumption_id AS id,sum(quantity) AS q FROM inventory_custody_entries WHERE laboratory_id=$1 AND kind='consumido' AND consumption_id IS NOT NULL GROUP BY consumption_id)
 SELECT count(*)::int AS n FROM expected e FULL JOIN (SELECT * FROM health_custody_consumption WHERE laboratory_id=$1) f USING(id)
 WHERE coalesce(e.q,0) IS DISTINCT FROM coalesce(f.quantity,0)`,[config.labId])).rows[0];assert.equal(co.n,0);
};
test('custodias y consumos conservan todas las sumas de la bitácora',async()=>{await comprobarCustodia(owner);});

test('una corrección de bitácora actualiza las sumas atómicamente; rollback no publica el cambio',async()=>{
 const row=(await owner.query("SELECT * FROM inventory_custody_entries WHERE laboratory_id=$1 AND kind='consumido' AND consumption_id IS NOT NULL ORDER BY id LIMIT 1",[config.labId])).rows[0];assert.ok(row);
 const base=await salud(),c=await owner.connect();
 try{
  await c.query('BEGIN');await c.query('SET LOCAL session_replication_role=replica');
  await c.query('UPDATE inventory_custody_entries SET quantity=quantity+1 WHERE laboratory_id=$1 AND id=$2',[config.labId,row.id]);
  await comprobarCustodia(c);
  assert.equal(fallas(await salud(),'inventario_custodia_bitacora'),fallas(base,'inventario_custodia_bitacora'),'cambio no confirmado invisible');
  await c.query('ROLLBACK');await comprobarCustodia(c);
  await c.query('BEGIN');await c.query('SET LOCAL session_replication_role=replica');
  await c.query('UPDATE inventory_custody_entries SET quantity=quantity+1 WHERE laboratory_id=$1 AND id=$2',[config.labId,row.id]);await c.query('COMMIT');
  await comprobarCustodia(c);
  const actual=await salud();assert.equal(fallas(actual,'inventario_custodia_bitacora'),fallas(base,'inventario_custodia_bitacora')+1);
  assert.equal(fallas(actual,'inventario_consumo_custodia'),fallas(base,'inventario_consumo_custodia')+1);
 }finally{
  await c.query('ROLLBACK');await c.query('BEGIN');await c.query('SET LOCAL session_replication_role=replica');
  await c.query('UPDATE inventory_custody_entries SET quantity=$3 WHERE laboratory_id=$1 AND id=$2',[config.labId,row.id,row.quantity]);await c.query('COMMIT');c.release();
 }
});

test('si se pierde el productor de custodia, se lee la bitácora hasta reconstruir la proyección',async()=>{
 const row=(await owner.query("SELECT * FROM inventory_custody_entries WHERE laboratory_id=$1 AND kind='consumido' AND consumption_id IS NOT NULL ORDER BY id LIMIT 1",[config.labId])).rows[0];assert.ok(row);
 const base=await salud(),c=await owner.connect(),valida=async()=>(await c.query('SELECT health_custody_valid($1) AS v',[config.labId])).rows[0].v;
 try{
  assert.equal(await valida(),true);await c.query('ALTER TABLE inventory_custody_entries DISABLE TRIGGER health_custody_changed');
  await c.query('BEGIN');await c.query('SET LOCAL session_replication_role=replica');
  await c.query('UPDATE inventory_custody_entries SET quantity=quantity+1 WHERE laboratory_id=$1 AND id=$2',[config.labId,row.id]);await c.query('COMMIT');
  assert.equal(await valida(),false);
  const actual=await salud();assert.equal(fallas(actual,'inventario_custodia_bitacora'),fallas(base,'inventario_custodia_bitacora')+1);
  assert.equal(fallas(actual,'inventario_consumo_custodia'),fallas(base,'inventario_consumo_custodia')+1);
  await c.query('ALTER TABLE inventory_custody_entries ENABLE ALWAYS TRIGGER health_custody_changed');assert.equal(await valida(),false);
  await c.query('SELECT health_custody_rebuild()');assert.equal(await valida(),true);await comprobarCustodia(c);
 }finally{
  await c.query('ROLLBACK');await c.query('ALTER TABLE inventory_custody_entries ENABLE ALWAYS TRIGGER health_custody_changed');
  await c.query('BEGIN');await c.query('SET LOCAL session_replication_role=replica');await c.query('UPDATE inventory_custody_entries SET quantity=$3 WHERE laboratory_id=$1 AND id=$2',[config.labId,row.id,row.quantity]);await c.query('COMMIT');
  await c.query('SELECT health_custody_rebuild()');c.release();
 }
});

test('otro laboratorio no recibe hechos y PUBLIC no ejecuta productores o reconstrucciones',async()=>{
 for(const sql of ['SELECT * FROM health_production_canonical($1,NULL)','SELECT * FROM health_custody_delivery_ledger($1)','SELECT * FROM health_custody_consumption_ledger($1)'])
  assert.deepEqual((await owner.query(sql,['bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'])).rows,[]);
 const p=(await owner.query(`SELECT p.oid::regprocedure::text AS name FROM pg_proc p,LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
 WHERE p.proname LIKE 'health_%' AND a.grantee=0 AND a.privilege_type='EXECUTE'`)).rows;assert.deepEqual(p,[]);
 const c=await owner.connect();try{
  await c.query('BEGIN');await c.query('SET LOCAL ROLE innovatech_api');await assert.rejects(c.query('SELECT health_custody_rebuild()'),{code:'42501'});
  await c.query('ROLLBACK');await c.query('BEGIN');await c.query('SET LOCAL ROLE innovatech_api');await assert.rejects(c.query('DELETE FROM health_custody_delivery'),{code:'42501'});
 }finally{await c.query('ROLLBACK');c.release();}
});


test('la proyección D20 conserva todas las líneas, revisiones, motivos y presencia de consumo',async()=>{
 const columns='work_id,sku_id,estimated,consumed,accepted,accepted_effective,duplicated,pending,excess,open_unit,motivated,has_consumption';
 const esperado=`SELECT l.*,coalesce(x.motivated,0) AS motivated,x.work_id IS NOT NULL AS has_consumption FROM inventory_material_lines($1,NULL) l
   LEFT JOIN (SELECT co.work_id,co.sku_id,sum(co.excess_quantity) AS motivated FROM inventory_consumptions co
     JOIN works w ON (w.laboratory_id,w.id,w.work_revision)=(co.laboratory_id,co.work_id,co.work_revision) WHERE co.laboratory_id=$1 GROUP BY co.work_id,co.sku_id) x USING(work_id,sku_id)`;
 const r=(await owner.query(`SELECT count(*)::int AS n FROM ((SELECT ${columns} FROM health_material_facts WHERE laboratory_id=$1 EXCEPT ALL ${esperado})
   UNION ALL (${esperado} EXCEPT ALL SELECT ${columns} FROM health_material_facts WHERE laboratory_id=$1)) d`,[config.labId])).rows[0];assert.equal(r.n,0);
 assert.equal((await owner.query('SELECT health_material_valid($1) AS v',[config.labId])).rows[0].v,true);
 const obras=(await owner.query('SELECT DISTINCT work_id FROM health_material_facts WHERE laboratory_id=$1',[config.labId])).rows;
 for(const {work_id} of obras){
  const differences=(await owner.query(`SELECT count(*)::int AS n FROM ((SELECT * FROM health_material_work_canonical($1,$2) EXCEPT ALL SELECT * FROM health_material_canonical($1,ARRAY[$2]::uuid[]))
    UNION ALL (SELECT * FROM health_material_canonical($1,ARRAY[$2]::uuid[]) EXCEPT ALL SELECT * FROM health_material_work_canonical($1,$2))) d`,[config.labId,work_id])).rows[0];assert.equal(differences.n,0);
 }
});

test('una sentencia con varias líneas de demanda recalcula una vez cada trabajo',async()=>{
 const c=await owner.connect();
 try{
  await c.query('BEGIN');
  const {work_id}=(await c.query(`SELECT work_id FROM inventory_work_demand_current_lines WHERE laboratory_id=$1
    GROUP BY work_id HAVING count(*)>1 ORDER BY work_id LIMIT 1`,[config.labId])).rows[0];
  const {n:expected}=(await c.query('SELECT count(*)::int AS n FROM health_material_facts WHERE laboratory_id=$1 AND work_id=$2',[config.labId,work_id])).rows[0];
  assert.ok(expected>1);
  await c.query('CREATE TEMP TABLE refrescos_salud(id integer)');
  await c.query(`CREATE FUNCTION pg_temp.contar_refrescos_salud() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN INSERT INTO pg_temp.refrescos_salud VALUES(1);RETURN NULL;END $$`);
  await c.query('CREATE TRIGGER contar_refrescos_salud AFTER INSERT ON health_material_facts FOR EACH ROW EXECUTE FUNCTION pg_temp.contar_refrescos_salud()');
  await c.query('ALTER TABLE health_material_facts ENABLE ALWAYS TRIGGER contar_refrescos_salud');
  await c.query('SET LOCAL session_replication_role=replica');
  await c.query('UPDATE inventory_work_demand_current_lines SET quantity=quantity WHERE laboratory_id=$1 AND work_id=$2',[config.labId,work_id]);
  assert.equal((await c.query('SELECT count(*)::int AS n FROM pg_temp.refrescos_salud')).rows[0].n,expected,'cada hecho se publica una vez, no una vez por línea de origen');
 }finally{await c.query('ROLLBACK');c.release();}
});

test('reescribir cantidades por DDL invalida D20 aunque no se disparen eventos de fila',async()=>{
 const c=await owner.connect();
 try{
  assert.equal((await c.query('SELECT health_material_valid($1) AS v',[config.labId])).rows[0].v,true);
  await c.query('BEGIN');
  // Otras suites dejan cantidades límite de numeric(14,4). Cambiar cantidades
  // ordinarias prueba la reescritura sin desbordar esas muestras ajenas.
  await c.query('ALTER TABLE inventory_work_demand_current_lines ALTER COLUMN quantity TYPE numeric USING CASE WHEN quantity BETWEEN 0 AND 1000 THEN quantity+1 ELSE quantity END');
  assert.equal((await c.query('SELECT health_material_valid($1) AS v',[config.labId])).rows[0].v,false,'la huella incluye el fichero y la estructura de la tabla');
  const antes=(await c.query("SELECT count(*)::int AS n FROM health_material_facts WHERE laboratory_id=$1 AND pending>0",[config.labId])).rows[0].n;
  const ahora=(await c.query("SELECT count(*)::int AS n FROM inventory_material_lines($1,NULL) WHERE pending>0",[config.labId])).rows[0].n;
  assert.ok(ahora>antes,'la reescritura cambia la fórmula sobre la historia');
  const audit=await auditarInventario(c,config);
  assert.ok(audit.checks.find(x=>x.code==='TRABAJO_ENTREGADO').failures>0,'audita el cálculo actual, sin usar el hecho viejo');
  await c.query('ROLLBACK');
  assert.equal((await c.query('SELECT health_material_valid($1) AS v',[config.labId])).rows[0].v,true,'rollback conserva la generación original');
 }finally{await c.query('ROLLBACK');c.release();}
});
