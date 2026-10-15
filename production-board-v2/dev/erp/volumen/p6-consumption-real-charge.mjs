// Cargo real a una UP en copia anual; compara fuentes puntuales antes/después.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {owner,config,nuevaApp,cliente,sesion} from '../../../apps/api/test-erp/helpers.js';
import {estadoMaterialesSql} from '../../../apps/api/src/dominio/inventarios.js';
import {isoText} from '../../../apps/api/src/comun.js';

if(config.db.port!==55465||process.env.ERP_COMPOSE_PROJECT!=='inovatech-escala-20261009'
  || config.db.database!=='innovatech_erp_local_test_p6_consumption_charge')throw new Error('Se requiere copia p6_consumption_charge del arnés');
const source=await readFile(new URL('../../../apps/api/src/modulos/inventarios/operaciones.js',import.meta.url),'utf8');
const one=(re,label)=>{const m=[...source.matchAll(re)];if(m.length!==1)throw new Error(`Plantilla ${label}: ${m.length}`);return m[0][1];};
const unitTemplate=one(/const units = \(await c\.query\(`([\s\S]*?)`, \[config\.labId/g,'unidades');
const materialTemplate=one(/const calculo = workIds\.length \? \(await c\.query\(`([\s\S]*?)`, \[config\.labId/g,'materiales');
const unitSql=Function('isoText','estadoMaterialesSql','proyeccionD20',`return \`${unitTemplate}\``)(isoText,estadoMaterialesSql,true)
  .replace('WHERE pu.laboratory_id=$1 AND (','WHERE pu.laboratory_id=$1 AND pu.id=$5 AND (');
const materialSql=Function('metodo',`return \`${materialTemplate}\``)('promedio_ponderado');
assert.equal((unitSql.match(/pu\.id=\$5/g)??[]).length,1);
let app;
try{
  const mark=(await owner.query(`SELECT shobj_description(oid,'pg_database') AS mark FROM pg_database WHERE datname=current_database()`)).rows[0].mark;
  assert.equal(mark,'entorno-prueba');
  assert.equal((await owner.query('SELECT public.health_material_valid($1) AS ok',[config.labId])).rows[0].ok,true);
  const eligible=(await owner.query(`SELECT pu.id AS unit_id,pu.work_id,k.lot_id,k.assigned::text AS assigned
    FROM inventory_delivery_custody k JOIN production_units pu
      ON (pu.laboratory_id,pu.work_id)=(k.laboratory_id,k.work_id)
    WHERE k.laboratory_id=$1 AND k.assigned>=0.1 AND pu.status IN ('en_flujo','lista')
    ORDER BY k.assigned DESC,pu.id LIMIT 1`,[config.labId])).rows[0];
  assert.ok(eligible,'el clon anual necesita custodia asignada en UP activa');
  const point=async()=>{
    const c=await owner.connect();
    try{await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
      const unit=(await c.query(unitSql,[config.labId,'activas',30,null,eligible.unit_id])).rows[0];
      const material=(await c.query(materialSql,[config.labId,[eligible.work_id],'promedio_ponderado'])).rows[0];
      await c.query('ROLLBACK');return {unit,material};
    }finally{c.release();}
  };
  const before=await point();
  assert.ok(before.unit);
  const pre=(await owner.query(`SELECT
    (SELECT count(*)::int FROM inventory_consumptions WHERE laboratory_id=$1 AND work_id=$2) AS consumptions,
    (SELECT count(*)::int FROM inventory_custody_entries e JOIN inventory_delivery_custody k
      ON (k.laboratory_id,k.delivery_movement_id)=(e.laboratory_id,e.delivery_movement_id)
      WHERE e.laboratory_id=$1 AND k.work_id=$2) AS custody_entries`,[config.labId,eligible.work_id])).rows[0];
  const preMarks=(await owner.query(`SELECT count(*)::int AS n FROM unit_changes
    WHERE laboratory_id=$1 AND scope_kind='work' AND scope_id=$2`,[config.labId,eligible.work_id])).rows[0].n;
  app=await nuevaApp();
  const http=cliente(app),tech=await sesion('tecnico');
  const result=await http.post(tech,'/api/v1/inventario/consumos',
    {unit_id:eligible.unit_id,warehouse_id:null,lines:[{lot_id:eligible.lot_id,quantity:'0.1'}]});
  assert.equal(result.status,201,`Consumo real rechazado: ${result.body?.code??result.status}`);
  const after=await point();
  const post=(await owner.query(`SELECT
    (SELECT count(*)::int FROM inventory_consumptions WHERE laboratory_id=$1 AND work_id=$2) AS consumptions,
    (SELECT count(*)::int FROM inventory_custody_entries e JOIN inventory_delivery_custody k
      ON (k.laboratory_id,k.delivery_movement_id)=(e.laboratory_id,e.delivery_movement_id)
      WHERE e.laboratory_id=$1 AND k.work_id=$2) AS custody_entries`,[config.labId,eligible.work_id])).rows[0];
  assert.equal(post.consumptions,pre.consumptions+1);
  assert.ok(post.custody_entries>pre.custody_entries);
  assert.notDeepStrictEqual(after.material.mats,before.material.mats);
  const marks=(await owner.query(`SELECT scope_kind,count(*)::int AS n,
      bool_or(public.unit_change_relevant(laboratory_id,scope_kind,scope_id)) AS relevant
    FROM unit_changes WHERE laboratory_id=$1 AND scope_kind='work' AND scope_id=$2
    GROUP BY scope_kind`,[config.labId,eligible.work_id])).rows[0];
  assert.ok(marks?.relevant && marks.n>preMarks);
  console.log(JSON.stringify({charge_committed:true,unit_parity_source_available:!!after.unit,
    materials_changed:true,consumption_delta:post.consumptions-pre.consumptions,
    custody_entry_delta:post.custody_entries-pre.custody_entries,work_mark_relevant:true,
    scope:'una vía real de consumo de custodia; no certifica todas las vías'}));
}finally{await app?.close().catch(()=>{});await owner.end();}
