import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {owner,config} from './helpers.js';
import {listaUnidades} from '../src/modulos/produccion.js';
import {exigirBaseDePrueba} from '../../../dev/erp/volumen/comun.mjs';
before(()=>exigirBaseDePrueba(owner,config.db.database));
after(()=>owner.end());

async function adornar(c,unit){
 // Fixtures de lectura sobre semilla: filas nuevas sintéticas, FK/guardias
 // normales, dentro de la única transacción que siempre se revierte.
 for(const closed of [false,true]){
  await c.query(`INSERT INTO nonconformities(laboratory_id,id,unit_id,order_id,severity,description,station_id,detected_by,operation_id,
    status,resolution,closed_by,closed_at)
    SELECT $1,gen_random_uuid(),$2,$3,'menor','Conteos elegibles · SINTÉTICO',$4,b.detected_by,b.operation_id,
      CASE WHEN $5 THEN 'cerrada' ELSE 'abierta' END,CASE WHEN $5 THEN 'Resuelta · SINTÉTICO' END,
      CASE WHEN $5 THEN b.detected_by END,CASE WHEN $5 THEN transaction_timestamp() END
    FROM nonconformities b WHERE b.laboratory_id=$1 LIMIT 1`,[config.labId,unit.id,unit.order_id,unit.station_id,closed]);
  await c.query(`INSERT INTO reworks(laboratory_id,id,unit_id,order_id,origin,reason,station_id,status,created_by,operation_id,started_at,completed_at)
    SELECT $1,gen_random_uuid(),$2,$3,'inspeccion','Conteos elegibles · SINTÉTICO',$4,
      CASE WHEN $5 THEN 'completado' ELSE 'pendiente' END,b.created_by,b.operation_id,
      CASE WHEN $5 THEN transaction_timestamp() END,CASE WHEN $5 THEN transaction_timestamp() END
    FROM reworks b WHERE b.laboratory_id=$1 LIMIT 1`,[config.labId,unit.id,unit.order_id,unit.station_id,closed]);
  const attachment=randomUUID(),content=Buffer.from('Conteos · SINTÉTICO');
  await c.query(`INSERT INTO attachments(laboratory_id,id,entity,entity_id,file_name,media_type,byte_size,sha256,visibility,uploaded_by,operation_id,
    withdrawn_at,withdrawn_by,withdraw_reason)
    SELECT $1,$2,'unidad',$3,'conteos-sinteticos.txt','text/plain',$4,$5,'interna',o.actor_id,o.operation_id,
      CASE WHEN $6 THEN transaction_timestamp() END,CASE WHEN $6 THEN o.actor_id END,CASE WHEN $6 THEN 'Retiro · SINTÉTICO' END
    FROM operations o WHERE o.laboratory_id=$1 LIMIT 1`,[config.labId,attachment,unit.id,content.length,createHash('sha256').update(content).digest('hex'),closed]);
  await c.query('INSERT INTO attachment_contents(laboratory_id,attachment_id,content) VALUES($1,$2,$3)',[config.labId,attachment,content]);
 }
}

async function oraculo(c,id){
 return (await c.query(`SELECT
   (SELECT count(*)::int FROM reworks WHERE laboratory_id=$1 AND unit_id=$2) AS reworks_total,
   (SELECT count(*)::int FROM reworks WHERE laboratory_id=$1 AND unit_id=$2 AND status<>'completado') AS reworks_open,
   (SELECT count(*)::int FROM nonconformities WHERE laboratory_id=$1 AND unit_id=$2) AS ncs_total,
   (SELECT count(*)::int FROM nonconformities WHERE laboratory_id=$1 AND unit_id=$2 AND status<>'cerrada') AS ncs_open,
   (SELECT count(*)::int FROM attachments WHERE laboratory_id=$1 AND entity='unidad' AND entity_id=$2 AND withdrawn_at IS NULL) AS evidence_count`,[config.labId,id])).rows[0];
}

for(const projected of [true,false])test(`conteos por UP, cero registros y frontera exacta RR; D20 ${projected?'válido':'sin estado de validez'}`,async()=>{
 const c=await owner.connect();
 try{
  await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
  const clean=(await c.query(`SELECT pu.id,pu.order_id,pu.station_id FROM production_units pu WHERE pu.laboratory_id=$1 AND pu.status='en_flujo'
    AND NOT EXISTS(SELECT 1 FROM reworks r WHERE r.laboratory_id=pu.laboratory_id AND r.unit_id=pu.id)
    AND NOT EXISTS(SELECT 1 FROM nonconformities n WHERE n.laboratory_id=pu.laboratory_id AND n.unit_id=pu.id)
    AND NOT EXISTS(SELECT 1 FROM attachments a WHERE a.laboratory_id=pu.laboratory_id AND a.entity='unidad' AND a.entity_id=pu.id)
    ORDER BY pu.unit_number LIMIT 2`,[config.labId])).rows;
  assert.equal(clean.length,2,'semilla con dos UP en flujo sin registros');
  const delivered=(await c.query("SELECT id,order_id,station_id FROM production_units WHERE laboratory_id=$1 AND status='entregada' ORDER BY unit_number LIMIT 1",[config.labId])).rows[0];
  assert.ok(delivered,'semilla con UP entregada');
  await adornar(c,clean[0]);await adornar(c,delivered);
  assert.deepEqual(await oraculo(c,clean[0].id),{reworks_total:2,reworks_open:1,ncs_total:2,ncs_open:1,evidence_count:1});
  assert.deepEqual(await oraculo(c,clean[1].id),{reworks_total:0,reworks_open:0,ncs_total:0,ncs_open:0,evidence_count:0});
  // Ventana de días completos del laboratorio (David, 2026-12-15): entra desde la medianoche local de hace 30 días.
  const inicio="((transaction_timestamp() AT TIME ZONE $3)::date-30)::timestamp AT TIME ZONE $3";
  for(const [momento,eligible] of [[inicio,true],[`(${inicio})-interval '1 microsecond'`,false],[`(${inicio})-interval '1 day'`,false]]){
   // Solo retrodatar la entrega sintética cerrada, siguiendo las fixtures de
   // lecturas-historia: replica LOCAL, origin restaurado antes de verificar;
   // sin DDL ni permisos alterados y ROLLBACK incluso ante fallo.
   await c.query('SET LOCAL session_replication_role=replica');
   await c.query(`UPDATE production_units SET delivered_at=${momento} WHERE laboratory_id=$1 AND id=$2`,[config.labId,delivered.id,config.laboratoryTimezone]);
   await c.query('SET LOCAL session_replication_role=origin');
   await c.query('SELECT health_material_rebuild()');
   if(!projected)await c.query('DELETE FROM health_material_state WHERE laboratory_id=$1',[config.labId]);
   assert.equal((await c.query('SELECT health_material_valid($1) AS v',[config.labId])).rows[0].v,projected);
   for(const detalleEntregadas of [true,false]){
    // Esta fixture escribe entre lecturas dentro de la misma TX. Una instancia
    // de configuración nueva evita reutilizar un productor previo de esa TX;
    // el contrato normal de caché exige productores sin escrituras de negocio.
    const rows=(await listaUnidades(c,{...config},30,{detalleEntregadas})).rows;
    assert.equal(rows.some(r=>r.unit_id===delivered.id),eligible,`frontera ${momento}, detalle ${detalleEntregadas}`);
    for(const unit of [...clean,...(eligible?[delivered]:[])]){
     const row=rows.find(r=>r.unit_id===unit.id);assert.ok(row);
     const expected=await oraculo(c,unit.id);
     assert.deepEqual(Object.fromEntries(Object.keys(expected).map(k=>[k,row[k]])),expected);
    }
   }
  }
 }finally{await c.query('ROLLBACK');c.release();}
});
