// Oráculo PostgreSQL para el helper; solo hijo del arnés. Preparado, no ejecutado.
// Los únicos cambios son usuarios sintéticos de esta base desechable, a través
// de sus disparadores originales. No borra ni altera health_changes o guardias.
import pg from 'pg';
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {readFileSync,writeFileSync} from 'node:fs';
import {config,owner} from '../../../apps/api/test-erp/helpers.js';
import {incluyeDatos} from '../../../apps/api/src/dominio/salud-cache.js';
import {evaluarInstantaneasCache} from '../../../apps/api/src/dominio/instantanea-cache.js';
import {exigirBaseDePrueba} from './comun.mjs';
import {poolRuntime} from '../../../apps/api/src/conexiones.js';

const CHANGE_SQL=`SELECT
 EXISTS(SELECT 1 FROM public.health_changes WHERE laboratory_id=$1 AND instance_started=pg_postmaster_start_time()
   AND transaction_id>=pg_snapshot_xmax($2::pg_snapshot))
 OR EXISTS(SELECT 1 FROM pg_snapshot_xip($2::pg_snapshot) x JOIN public.health_changes h ON h.transaction_id=x
   WHERE h.laboratory_id=$1 AND h.instance_started=pg_postmaster_start_time()) AS cambio`;
const pool=poolRuntime(config),connections=[],cases=[];
const ids=Array.from({length:3},()=>randomUUID());
const report={base:config.db.database,fecha:new Date().toISOString(),protocolo:'Oráculo funcional PostgreSQL, no medición HTTP; usuarios sintéticos del arnés',predicado_commit_tardio:CHANGE_SQL,
 fuente_helper_sha256:createHash('sha256').update(readFileSync(new URL('../../../apps/api/src/dominio/instantanea-cache.js',import.meta.url))).digest('hex'),cases};
async function client(writer=false){const c=await(writer?owner:pool).connect();connections.push(c);return c;}
async function read(){const c=await client();await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');return c;}
async function revision(c){return (await c.query(`SELECT pg_current_snapshot()::text AS snapshot,
 (SELECT transaction_id::text FROM health_changes WHERE laboratory_id=$1 AND instance_started=pg_postmaster_start_time()
 ORDER BY transaction_id DESC LIMIT 1) AS ultima`,[config.labId])).rows[0];}
async function compare(name,c,entry,{expectedQuery,expectedChange,forceNull=false}={}){
 const actual=await revision(c);
 const result=evaluarInstantaneasCache({actual:actual.snapshot,anterior:entry.snapshot,
   ultimaActual:forceNull?null:actual.ultima,ultimaAnterior:forceNull?null:entry.ultima});
 const includes=await incluyeDatos(c,actual.snapshot,entry.snapshot,forceNull?null:entry.ultima);
 const {cambio}=(await c.query(CHANGE_SQL,[config.labId,entry.snapshot])).rows[0];
 if(result.incluye!==null)assert.equal(result.incluye,includes,`${name}: inclusión SQL original`);
 if(expectedQuery!==undefined)assert.equal(result.necesitaConsulta,expectedQuery,`${name}: necesidad de consulta`);
 if(expectedChange!==undefined)assert.equal(cambio,expectedChange,`${name}: marca de commit tardío`);
 if(!forceNull&&result.incluye===true&&!result.necesitaConsulta)assert.equal(cambio,false,`${name}: no omitir cambios visibles`);
 cases.push({name,actual,entry,result,sql:{incluye:includes,cambio},
   alcance:forceNull?'NULL: funciones SQL sobre instantáneas reales; no afirma ledger vacío':'horizonte real del registro de esta instancia'});
 return actual;
}
async function update(c,index,value){await c.query('UPDATE users SET display_name=$3 WHERE laboratory_id=$1 AND id=$2',[config.labId,ids[index],`${value} · SINTÉTICO`]);}
try{
 await exigirBaseDePrueba(owner,config.db.database);
 // Antes de sembrar fixtures: permite probar NULL real si el clúster aislado
 // fue reiniciado y aún no tuvo cambios de negocio en la nueva instancia.
 const initial=await read(),initialRevision=await revision(initial);
 if(initialRevision.ultima===null){
  await owner.query('SELECT pg_current_xact_id()');
  const next=await read();await compare('NULL natural sin marcas de la instancia actual',next,initialRevision,{expectedQuery:false,expectedChange:false});
 }else report.null_operacional='No ejecutado: la instancia ya contiene marcas; no se borraron para fabricar el caso';
 for(const id of ids)await owner.query('INSERT INTO users(laboratory_id,id,display_name) VALUES($1,$2,$3)',[config.labId,id,'Fixture MVCC · SINTÉTICO']);
 const stable=await read(),entryStable=await revision(stable);
 await compare('misma instantánea',stable,entryStable,{expectedQuery:false,expectedChange:false});
 await owner.query('SELECT pg_current_xact_id()');
 const advanced=await read();await compare('xmax avanza por transacción sin negocio',advanced,entryStable,{expectedQuery:false,expectedChange:false});
 await compare('NULL funcional: inclusión conservadora',advanced,entryStable,{forceNull:true,expectedQuery:false});

 for(const mode of ['commit','abort','subcommit','subrollback','two_commits']){
  const first=await client(true);await first.query('BEGIN');
  if(mode.startsWith('sub'))await first.query('SAVEPOINT fixture');
  await update(first,0,mode);
  const {top}=(await first.query('SELECT pg_current_xact_id()::text AS top')).rows[0];
  if(mode.startsWith('sub')){
   const marker=(await first.query('SELECT transaction_id::text AS xid FROM health_changes WHERE laboratory_id=$1 AND transaction_id=pg_current_xact_id()',[config.labId])).rows[0];
   assert.equal(marker.xid,top,'una subtransacción marca el xid principal');
  }
  let second;
  if(mode==='two_commits'){second=await client(true);await second.query('BEGIN');await update(second,1,'segundo commit tardío');}
  await update(owner,2,'horizonte mayor');
  const old=await read(),entry=await revision(old);
  assert.ok(entry.snapshot.split(':')[2].split(',').includes(top),'el xid principal aparece en xip del productor');
  if(mode==='abort')await first.query('ROLLBACK');
  else{
   if(mode==='subrollback')await first.query('ROLLBACK TO SAVEPOINT fixture');
   if(mode==='subcommit')await first.query('RELEASE SAVEPOINT fixture');
   await first.query('COMMIT');
  }
  const now=await read();
  const fresh=await compare(`${mode}: primer xid termina`,now,entry,{expectedQuery:true,expectedChange:!['abort','subrollback'].includes(mode)});
  assert.equal(fresh.ultima,entry.ultima,'el máximo visible es igual aunque termine un xid antiguo');
  await compare(`${mode}: lector viejo ante evaluación futura`,old,fresh);
  if(second){await second.query('COMMIT');const latest=await read();await compare('two_commits: ambos xids terminan',latest,entry,{expectedQuery:true,expectedChange:true});}
 }
 // Números de 64 bits literales: PG evalúa sus funciones, sin consumir xids ni
 // alterar el clúster para simular una época de xid32.
 for(const [actual,anterior,m] of [
  ['9007199254740994:9007199254740998:9007199254740994','9007199254740994:9007199254740998:9007199254740994,9007199254740995','9007199254740997'],
  ['9007199254740994:9007199254740998:9007199254740994,9007199254740995','9007199254740994:9007199254740998:9007199254740994','9007199254740997'],
  ['4294967297:4294967300:4294967297','4294967297:4294967300:4294967297','4294967299']]){
  const c=await read(),result=evaluarInstantaneasCache({actual,anterior,ultimaActual:m,ultimaAnterior:m});
  const includes=await incluyeDatos(c,actual,anterior,m);assert.equal(result.incluye,includes);
  cases.push({name:'xid8 literal >2^53 o época xid32',actual,anterior,m,result,sql:{incluye:includes},alcance:'funciones PG reales, no transacciones emitidas con ese xid'});
 }
 report.aprobado=true;
}finally{
 for(const c of connections){let discard=false;try{await c.query('ROLLBACK');}catch{discard=true;}finally{c.release(discard);}}
 await Promise.allSettled([pool.end(),owner.end()]);
}
const destination=process.argv[2];if(destination)writeFileSync(destination,JSON.stringify(report,null,2),{mode:0o600});
console.log(JSON.stringify(report));
