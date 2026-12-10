// Edición real de SKU que alimenta Consumo; solo copia anual descartable.
import assert from 'node:assert/strict';
import {owner,config,nuevaApp,cliente,sesion} from '../../../apps/api/test-erp/helpers.js';

if(config.db.port!==55465||process.env.ERP_COMPOSE_PROJECT!=='inovatech-escala-20261009'
  ||config.db.database!=='innovatech_erp_local_test_p6_consumption_sku')
  throw new Error('Se requiere copia p6_consumption_sku del arnés');
let app;
try{
  const marker=(await owner.query("SELECT shobj_description(oid,'pg_database') AS marker FROM pg_database WHERE datname=current_database()"))
    .rows[0].marker;
  assert.equal(marker,'entorno-prueba');
  const candidate=(await owner.query(`SELECT s.id,s.display_name,s.code,coalesce(p.revision,0)::text AS revision,
      count(DISTINCT k.work_id)::int AS works
    FROM skus s JOIN inventory_delivery_custody k ON (k.laboratory_id,k.sku_id)=(s.laboratory_id,s.id)
    LEFT JOIN inventory_sku_profiles p ON (p.laboratory_id,p.sku_id)=(s.laboratory_id,s.id)
    WHERE s.laboratory_id=$1 AND s.active AND s.display_name NOT LIKE '%· P6'
    GROUP BY s.id,s.display_name,s.code,p.revision ORDER BY count(DISTINCT k.work_id) DESC,s.id LIMIT 1`,
  [config.labId])).rows[0];
  assert.ok(candidate?.works>0);
  const triggers=(await owner.query(`SELECT c.relname,t.tgname,t.tgenabled,
      t.tgfoid::regprocedure::text AS function_name,encode(t.tgargs,'escape') AS args
    FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid
    WHERE c.oid IN ('public.inventory_delivery_custody'::regclass,'public.skus'::regclass)
      AND t.tgname='unit_record_change' ORDER BY c.relname`)).rows;
  // Desde la 263 (materiales de Consumo incrementales) skus también marca, global: renombrar un artículo deja marca.
  assert.deepEqual(triggers.map(x=>x.relname),['inventory_delivery_custody','skus']);
  for(const t of triggers){assert.equal(t.tgenabled,'A');assert.equal(t.function_name,'unit_record_change()');}
  assert.equal((await owner.query('SELECT public.unit_change_valid() AS valid')).rows[0].valid,true);
  const before=(await owner.query(`SELECT s.display_name,pu.work_id,k.sku_id,
      (SELECT count(*)::int FROM unit_changes uc WHERE uc.laboratory_id=$1) AS marks
    FROM inventory_delivery_custody k JOIN skus s ON (s.laboratory_id,s.id)=(k.laboratory_id,k.sku_id)
    JOIN production_units pu ON (pu.laboratory_id,pu.work_id)=(k.laboratory_id,k.work_id)
    WHERE k.laboratory_id=$1 AND k.sku_id=$2 LIMIT 1`,[config.labId,candidate.id])).rows[0];
  assert.ok(before);
  app=await nuevaApp();const http=cliente(app),warehouse=await sesion('almacen');
  const details=await http.get(warehouse,`/api/v1/inventario/articulos/${candidate.id}`);
  assert.equal(details.status,200);
  const sku=details.body.sku;
  assert.equal(sku.profile_revision,candidate.revision);
  const allowed=['category_code','presentation','storage','purchase_unit','purchase_factor',
    'default_supplier_id','yield_per_unit','yield_label','photo_key','notes'];
  const body={expected_revision:candidate.revision,name:`${candidate.display_name} · P6`};
  for(const key of allowed)if(sku[key]!==undefined)body[key]=sku[key];
  const response=await http.post(warehouse,`/api/v1/inventario/articulos/${candidate.id}`,body);
  assert.equal(response.status,200,`guardarArticulo rechazado: ${response.body?.code??response.status}`);
  const after=(await owner.query(`SELECT s.display_name,
      (SELECT count(*)::int FROM unit_changes uc WHERE uc.laboratory_id=$1) AS marks
    FROM skus s WHERE s.laboratory_id=$1 AND s.id=$2`,[config.labId,candidate.id])).rows[0];
  assert.equal(after.display_name,body.name);
  const material=(await owner.query(`SELECT s.display_name AS sku_name FROM inventory_delivery_custody k
    JOIN skus s ON (s.laboratory_id,s.id)=(k.laboratory_id,k.sku_id)
    WHERE k.laboratory_id=$1 AND k.sku_id=$2 LIMIT 1`,[config.labId,candidate.id])).rows[0];
  assert.equal(material.sku_name,body.name);
  console.log(JSON.stringify({api_edit:true,sku_name_changed:before.display_name!==after.display_name,
    unit_marks_delta:after.marks-before.marks,affected_works:candidate.works,
    source_triggers:triggers,fingerprint_valid:true,search_filter_uses_sku_name:false}));
}finally{await app?.close().catch(()=>{});await owner.end();}
