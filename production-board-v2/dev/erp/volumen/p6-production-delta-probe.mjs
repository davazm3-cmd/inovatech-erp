// Sonda de una UP en clon desechable: no integra lector ni migración.
import assert from 'node:assert/strict';
import pg from 'pg';
import {performance} from 'node:perf_hooks';
import {cargarConfig,ownerDb,LAB_ID} from '../../../apps/api/src/config.js';
import {leerEstructura,leerUnidadesDeOrden} from '../../../apps/api/src/modulos/produccion.js';
import {crearLecturaTablero,unidadesBajoDemanda,sinHiloTablero} from '../../../apps/api/src/dominio/tablero-produccion.js';
import {nuevaApp,cliente,sesion,capturarOrden,aprobarOrden,owner} from '../../../apps/api/test-erp/helpers.js';

const cfg=cargarConfig(),config={...cfg,labId:LAB_ID};
if(cfg.environment!=='desarrollo'||cfg.db.port!==55465||process.env.ERP_COMPOSE_PROJECT!=='inovatech-escala-20261009'
  ||cfg.db.database!=='innovatech_erp_local_test_p6_production_delta')throw new Error('Sólo clon p6_production_delta');
const c=new pg.Client({...ownerDb(cfg),statement_timeout:120000});
const oldReader=new pg.Client({...ownerDb(cfg),statement_timeout:120000});
const auth={grants:[{permission:'produccion.leer',scope:'laboratorio'}]};
let app;
const contribution=u=>{const wip=['EN_COLA','ASIGNADA','EN_PROCESO','INSPECCION','RETRABAJO','BLOQUEADA'].includes(u.estadoCodigo);
  return {station:u.station,units:Number(!u.delivered),wip:Number(wip),
    waitingHours:wip?u.waitingHours:0,processMin:wip?u.processMin:0,slaRisk:u.sla==='ok'?0:1,
    reworks:u.retrabajos,pending:Number(Boolean(u.pendiente)),
    nextStation:wip?u.nodes?.find(n=>n.ordinal===u.nodeOrdinal+1)?.station_code??null:null};};
const operand=u=>({...contribution(u),delivered:Boolean(u.delivered),estadoCodigo:u.estadoCodigo,
  orderCode:u.orderCode,dueTs:u.dueTs??null,enteredTs:u.enteredTs??null,
  capacidadRestanteMin:u.capacidadRestanteMin??0,eficiencia:u.eficiencia??null,
  qualityStep:u.calidad.paso,openNc:Boolean(u.calidad.tieneNoConformidad),
  materialsShortage:Boolean(u.calidad.materialsShortage),
  futureStations:u.nodes?.filter(n=>n.ordinal>u.nodeOrdinal).map(n=>n.station_code)??[]});
const one=async(sql,args=[])=>(await c.query(sql,args)).rows[0];
try{
  await c.connect();await oldReader.connect();
  assert.equal((await one(`SELECT shobj_description(oid,'pg_database') AS mark FROM pg_database WHERE datname=current_database()`)).mark,'entorno-prueba');
  assert.equal((await one('SELECT public.unit_change_valid() AS valid')).valid,true);
  app=await nuevaApp();const http=cliente(app);
  const recepcion=await sesion('recepcion'),coordinador=await sesion('coordinador'),tecnico=await sesion('tecnico');
  const captured=await capturarOrden(http,recepcion,{patient:'P6 delta sintética'});
  await aprobarOrden(http,coordinador,captured.orderId,{incorporar:true});
  const unitId=(await owner.query('SELECT id FROM production_units WHERE laboratory_id=$1 AND order_id=$2 ORDER BY unit_number LIMIT 1',
    [LAB_ID,captured.orderId])).rows[0]?.id;
  assert.ok(unitId,'la aprobación debe incorporar una UP');
  const initialRevision=(await owner.query('SELECT revision::text FROM production_units WHERE laboratory_id=$1 AND id=$2',
    [LAB_ID,unitId])).rows[0].revision;
  const started=await http.post(tecnico,`/api/v1/produccion/unidades/${unitId}/inicio`,{expected_revision:initialRevision});
  assert.equal(started.status,200,JSON.stringify(started.body));
  const rawBefore=(await leerUnidadesDeOrden(c,config,auth,captured.orderId,unitId)).items[0];
  const publicBefore=(await unidadesBajoDemanda(c,config,auth,{unitId}))[0];
  assert.ok(rawBefore&&publicBefore);
  const before=contribution(publicBefore);
  const operandBefore=operand(publicBefore);
  await c.query('CREATE SCHEMA p6_delta_probe');
  await c.query(`CREATE TABLE p6_delta_probe.state(laboratory_id uuid PRIMARY KEY,version bigint NOT NULL,certified boolean NOT NULL)`);
  await c.query(`CREATE TABLE p6_delta_probe.unit_versions(laboratory_id uuid NOT NULL,unit_id uuid NOT NULL,row_version bigint NOT NULL,
    raw jsonb NOT NULL,contribution jsonb NOT NULL,PRIMARY KEY(laboratory_id,unit_id,row_version))`);
  await c.query(`CREATE TABLE p6_delta_probe.station_current(laboratory_id uuid NOT NULL,station text NOT NULL,
    wip_count bigint NOT NULL,wait_sum numeric NOT NULL,process_sum numeric NOT NULL,risk_count bigint NOT NULL,reworks bigint NOT NULL,
    PRIMARY KEY(laboratory_id,station))`);
  await c.query('BEGIN');
  await c.query('INSERT INTO p6_delta_probe.state VALUES($1,1,false)',[LAB_ID]);
  await c.query('INSERT INTO p6_delta_probe.unit_versions VALUES($1,$2,1,$3::jsonb,$4::jsonb)',[LAB_ID,unitId,JSON.stringify(rawBefore),JSON.stringify(operandBefore)]);
  await c.query('INSERT INTO p6_delta_probe.station_current VALUES($1,$2,$3,$4,$5,$6,$7)',
    [LAB_ID,before.station,before.wip,before.waitingHours,before.processMin,before.slaRisk,before.reworks]);
  await c.query('COMMIT');
  await oldReader.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  assert.equal(Number((await oldReader.query('SELECT version FROM p6_delta_probe.state WHERE laboratory_id=$1',[LAB_ID])).rows[0].version),1);
  const unit=(await owner.query('SELECT revision::text FROM production_units WHERE laboratory_id=$1 AND id=$2',[LAB_ID,unitId])).rows[0];
  const moved=await http.post(tecnico,`/api/v1/produccion/unidades/${unitId}/avance`,{expected_revision:unit.revision});
  assert.equal(moved.status,200,JSON.stringify(moved.body));
  const sourceStart=performance.now();
  const rawAfter=(await leerUnidadesDeOrden(c,config,auth,captured.orderId,unitId)).items[0];
  const sourceMs=performance.now()-sourceStart;
  const structureStart=performance.now();
  const structure=await leerEstructura(c,config,{query:{}},auth);
  const structureMs=performance.now()-structureStart;
  assert.ok(structure.stations?.length);
  const contributionStart=performance.now();
  const publicAfter=(await unidadesBajoDemanda(c,config,auth,{unitId}))[0];
  const after=contribution(publicAfter);
  const operandAfter=operand(publicAfter);
  const contributionMs=performance.now()-contributionStart;
  const fullStart=performance.now();
  await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  const fullAfter=await crearLecturaTablero(sinHiloTablero(config))(c,auth,{detalleEntregadas:false});
  const fullUnit=fullAfter.model.units.find(u=>u.uuid===unitId);
  assert.ok(fullUnit,'el tablero completo debe contener la UP actualizada');
  assert.deepEqual(contribution(fullUnit),after,'la contribución puntual debe coincidir con el modelo completo');
  assert.deepEqual(operand(fullUnit),operandAfter,'los operandos puntuales deben coincidir con el modelo completo');
  await c.query('ROLLBACK');
  const fullMs=performance.now()-fullStart;
  assert.notDeepEqual(rawAfter,rawBefore);
  assert.notEqual(rawAfter.revision,rawBefore.revision);
  assert.notEqual(before.station,after.station);
  const mark=await one(`SELECT scope_kind FROM public.unit_changes WHERE laboratory_id=$1 AND instance_started=pg_postmaster_start_time()
    AND scope_id=$2 ORDER BY transaction_id DESC LIMIT 1`,[LAB_ID,unitId]);
  assert.equal(mark?.scope_kind,'unit');
  const lsnBefore=(await one('SELECT pg_current_wal_lsn()::text AS lsn')).lsn;
  const rssBefore=process.memoryUsage().rss,publishStart=performance.now();
  await c.query('BEGIN');
  await c.query('INSERT INTO p6_delta_probe.unit_versions VALUES($1,$2,2,$3::jsonb,$4::jsonb)',
    [LAB_ID,unitId,JSON.stringify(rawAfter),JSON.stringify(operandAfter)]);
  await c.query(`UPDATE p6_delta_probe.station_current SET wip_count=wip_count-$3,
    wait_sum=wait_sum-$4,process_sum=process_sum-$5,risk_count=risk_count-$6,reworks=reworks-$7
    WHERE laboratory_id=$1 AND station=$2`,[LAB_ID,before.station,before.wip,before.waitingHours,before.processMin,before.slaRisk,before.reworks]);
  await c.query(`INSERT INTO p6_delta_probe.station_current VALUES($1,$2,$3,$4,$5,$6,$7)
    ON CONFLICT(laboratory_id,station) DO UPDATE SET wip_count=p6_delta_probe.station_current.wip_count+EXCLUDED.wip_count,
    wait_sum=p6_delta_probe.station_current.wait_sum+EXCLUDED.wait_sum,
    process_sum=p6_delta_probe.station_current.process_sum+EXCLUDED.process_sum,
    risk_count=p6_delta_probe.station_current.risk_count+EXCLUDED.risk_count,
    reworks=p6_delta_probe.station_current.reworks+EXCLUDED.reworks`,
    [LAB_ID,after.station,after.wip,after.waitingHours,after.processMin,after.slaRisk,after.reworks]);
  await c.query('UPDATE p6_delta_probe.state SET version=2 WHERE laboratory_id=$1',[LAB_ID]);
  await c.query('COMMIT');
  const deltaMs=performance.now()-publishStart;
  const lsnAfter=(await one('SELECT pg_current_wal_lsn()::text AS lsn')).lsn;
  const walBytes=(await one('SELECT pg_wal_lsn_diff($1::pg_lsn,$2::pg_lsn)::text AS bytes',[lsnAfter,lsnBefore])).bytes;
  assert.equal(Number((await oldReader.query('SELECT version FROM p6_delta_probe.state WHERE laboratory_id=$1',[LAB_ID])).rows[0].version),1);
  assert.equal(Number((await oldReader.query('SELECT count(*)::int AS n FROM p6_delta_probe.unit_versions WHERE laboratory_id=$1 AND unit_id=$2',[LAB_ID,unitId])).rows[0].n),1);
  await oldReader.query('ROLLBACK');
  assert.equal(Number((await oldReader.query('SELECT version FROM p6_delta_probe.state WHERE laboratory_id=$1',[LAB_ID])).rows[0].version),2);
  const agg=await one('SELECT * FROM p6_delta_probe.station_current WHERE laboratory_id=$1 AND station=$2',[LAB_ID,after.station]);
  assert.equal(Number(agg.wip_count),after.wip);
  assert.equal(Number(agg.wait_sum),after.waitingHours);
  assert.equal(Number(agg.process_sum),after.processMin);
  const oldAgg=await one('SELECT * FROM p6_delta_probe.station_current WHERE laboratory_id=$1 AND station=$2',[LAB_ID,before.station]);
  assert.equal(Number(oldAgg.wip_count),0);
  const sizes=await one(`SELECT pg_total_relation_size('p6_delta_probe.unit_versions')::bigint AS row_bytes,
    pg_total_relation_size('p6_delta_probe.station_current')::bigint AS agg_bytes`);
  const payload=await one(`SELECT max(octet_length(raw::text))::int AS raw_bytes,max(octet_length(contribution::text))::int AS contribution_bytes
    FROM p6_delta_probe.unit_versions WHERE laboratory_id=$1 AND unit_id=$2`,[LAB_ID,unitId]);
  console.log(JSON.stringify({parity_raw_revision:true,parity_full_station_contribution:true,
    parity_full_summary_operands:true,mark:mark.scope_kind,before,after,
    source_ms:sourceMs,structure_ms:structureMs,contribution_ms:contributionMs,
    full_model_oracle_ms:fullMs,delta_ms:deltaMs,wal_bytes:walBytes,
    rss_before:rssBefore,rss_after:process.memoryUsage().rss,row_bytes:String(sizes.row_bytes),agg_bytes:String(sizes.agg_bytes),
    payload,
    caveat:'Agregado parcial de una UP; state certified=false; faltan resumen completo y mantenimiento dentro del comando'}));
}finally{if(app)await app.close();await owner.end();await oldReader.end();await c.end();}
