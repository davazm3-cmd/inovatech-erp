// Pérdida real de custodia: alcance de marca 101 y trigger propio por work_id.
// Solo se ejecuta sobre copia anual descartable del arnés.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {owner,config,nuevaApp,cliente,sesion} from '../../../apps/api/test-erp/helpers.js';

if(config.db.port!==55465||process.env.ERP_COMPOSE_PROJECT!=='inovatech-escala-20261009'
  || config.db.database!=='innovatech_erp_local_test_p6_consumption_loss')throw new Error('Se requiere copia p6_consumption_loss del arnés');
const source=await readFile(new URL('../../../apps/api/src/modulos/inventarios/operaciones.js',import.meta.url),'utf8');
const m=[...source.matchAll(/const calculo = workIds\.length \? \(await c\.query\(`([\s\S]*?)`, \[config\.labId/g)];
if(m.length!==1)throw new Error(`Plantilla materiales no unívoca: ${m.length}`);
const materialSql=Function('metodo',`return \`${m[0][1]}\``)('promedio_ponderado');
let app;
try{
  const mark=(await owner.query(`SELECT shobj_description(oid,'pg_database') AS mark FROM pg_database WHERE datname=current_database()`)).rows[0].mark;
  assert.equal(mark,'entorno-prueba');
  assert.equal((await owner.query('SELECT public.health_material_valid($1) AS ok',[config.labId])).rows[0].ok,true);
  const candidate=(await owner.query(`SELECT k.delivery_movement_id,k.work_id,k.assigned::text AS assigned,k.revision::text AS revision
    FROM inventory_delivery_custody k JOIN production_units pu
      ON (pu.laboratory_id,pu.work_id)=(k.laboratory_id,k.work_id)
    WHERE k.laboratory_id=$1 AND k.assigned>=0.1 AND pu.status IN ('en_flujo','lista')
    ORDER BY k.assigned DESC,k.delivery_movement_id LIMIT 1`,[config.labId])).rows[0];
  assert.ok(candidate,'el clon requiere custodia asignada en UP activa');
  const reason=(await owner.query(`SELECT code FROM tech_catalog_items WHERE laboratory_id=$1
    AND catalog_key='motivos_merma' AND active ORDER BY ordinal,code LIMIT 1`,[config.labId])).rows[0]?.code;
  assert.ok(reason);
  const ddl=await owner.connect();
  try{
    await ddl.query('BEGIN');
    await ddl.query('CREATE SCHEMA p6_consumption_probe');
    await ddl.query(`CREATE TABLE p6_consumption_probe.dirty(laboratory_id uuid NOT NULL,work_id uuid NOT NULL,
      PRIMARY KEY(laboratory_id,work_id))`);
    await ddl.query(`CREATE FUNCTION p6_consumption_probe.mark_custody() RETURNS trigger LANGUAGE plpgsql
    SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
    BEGIN
      PERFORM 1 FROM public.inventory_delivery_custody k
        WHERE (k.laboratory_id,k.delivery_movement_id)=(NEW.laboratory_id,NEW.delivery_movement_id);
      IF NOT FOUND THEN RAISE EXCEPTION 'No se puede resolver trabajo de custodia'; END IF;
      INSERT INTO p6_consumption_probe.dirty(laboratory_id,work_id)
        SELECT NEW.laboratory_id,k.work_id FROM public.inventory_delivery_custody k
        WHERE (k.laboratory_id,k.delivery_movement_id)=(NEW.laboratory_id,NEW.delivery_movement_id)
        ON CONFLICT DO NOTHING;
      RETURN NULL;
    END $$`);
    await ddl.query(`CREATE TRIGGER p6_consumption_custody_mark AFTER INSERT ON public.inventory_custody_entries
      FOR EACH ROW EXECUTE FUNCTION p6_consumption_probe.mark_custody()`);
    await ddl.query('REVOKE ALL ON FUNCTION p6_consumption_probe.mark_custody() FROM PUBLIC,innovatech_api');
    await ddl.query('COMMIT');
  }catch(error){await ddl.query('ROLLBACK').catch(()=>{});throw error;}finally{ddl.release();}
  const facts=async()=>{
    const c=await owner.connect();
    try{await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
      const result=(await c.query(materialSql,[config.labId,[candidate.work_id],'promedio_ponderado'])).rows[0];
      await c.query('ROLLBACK');return result;
    }finally{c.release();}
  };
  const counts=async()=>(await owner.query(`SELECT
    (SELECT count(*)::int FROM inventory_consumptions WHERE laboratory_id=$1 AND work_id=$2) AS consumptions,
    (SELECT count(*)::int FROM inventory_custody_entries e JOIN inventory_delivery_custody k
      ON (k.laboratory_id,k.delivery_movement_id)=(e.laboratory_id,e.delivery_movement_id)
      WHERE e.laboratory_id=$1 AND k.work_id=$2) AS entries,
    (SELECT count(*)::int FROM stock_reservations WHERE laboratory_id=$1 AND work_id=$2) AS reservations,
    (SELECT count(*)::int FROM unit_changes WHERE laboratory_id=$1 AND scope_kind='work' AND scope_id=$2) AS work_marks,
    (SELECT count(*)::int FROM unit_changes WHERE laboratory_id=$1 AND scope_kind='global') AS global_marks`,
    [config.labId,candidate.work_id])).rows[0];
  const before=await facts(),pre=await counts();
  app=await nuevaApp();const http=cliente(app),warehouse=await sesion('almacen');
  const result=await http.post(warehouse,`/api/v1/inventario/material-entregado/${candidate.delivery_movement_id}/resolucion`,
    {expected_revision:candidate.revision,origen:'asignado',lines:[{kind:'perdido',quantity:'0.1',reason_code:reason,
      note:'Pérdida sintética para comprobar marcas'}]});
  assert.equal(result.status,200,`Resolución rechazada: ${result.body?.code??result.status}`);
  const after=await facts(),post=await counts();
  assert.equal(post.consumptions,pre.consumptions,'pérdida no crea consumo');
  assert.equal(post.entries,pre.entries+1);
  assert.notDeepStrictEqual(after.mats,before.mats);
  const own=(await owner.query('SELECT count(*)::int AS n FROM p6_consumption_probe.dirty WHERE laboratory_id=$1 AND work_id=$2',
    [config.labId,candidate.work_id])).rows[0].n;
  assert.equal(own,1);
  console.log(JSON.stringify({loss_committed:true,material_changed:true,consumption_delta:post.consumptions-pre.consumptions,
    custody_entry_delta:post.entries-pre.entries,reservation_delta:post.reservations-pre.reservations,
    unit_work_mark_delta:post.work_marks-pre.work_marks,unit_global_mark_delta:post.global_marks-pre.global_marks,
    own_trigger_work_mark:true,scope:'una pérdida de custodia sintética'}));
}finally{await app?.close().catch(()=>{});await owner.end();}
