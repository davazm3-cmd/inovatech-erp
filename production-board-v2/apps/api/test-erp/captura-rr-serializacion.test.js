import {before,after,test}from 'node:test';import assert from 'node:assert/strict';import {randomUUID}from 'node:crypto';
import {poolRuntime} from '../src/conexiones.js';
import {config,owner,esperarBloqueadas}from './helpers.js';
let runtime,dentist;
before(async()=>{runtime=poolRuntime(config, {max:2});dentist=randomUUID();await owner.query("INSERT INTO dentists(laboratory_id,id,display_name)VALUES($1,$2,'Testigo RR SINTÉTICO126')",[config.labId,dentist]);});
after(async()=>{await runtime?.end();await owner.end();});
test('126 testigo privado fuerza40001 tras advisory y nueva TRX ve commit; no acceso directo runtime',async()=>{
 const a=await runtime.connect(),b=await runtime.connect(),patient='rr-sintetico-'+randomUUID(),key=JSON.stringify(['captura.duplicado',config.labId,dentist,patient]);let waiting;
 try{
  const privileges=(await a.query("SELECT has_table_privilege(current_user,'public.capture_duplicate_serialization','SELECT')AS r,has_table_privilege(current_user,'public.capture_duplicate_serialization','INSERT')AS i,has_table_privilege(current_user,'public.capture_duplicate_serialization','UPDATE')AS u,has_table_privilege(current_user,'public.capture_duplicate_serialization','DELETE')AS d")).rows[0];assert.deepEqual(privileges,{r:false,i:false,u:false,d:false});
  await a.query('BEGIN ISOLATION LEVEL REPEATABLE READ');await a.query('SELECT id FROM dentists WHERE laboratory_id=$1 AND id=$2',[config.labId,dentist]);
  await a.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[key]);await a.query('SELECT captura_serializar_duplicado($1,$2,$3)',[config.labId,dentist,patient]);
  await b.query('BEGIN ISOLATION LEVEL REPEATABLE READ');await b.query('SELECT id FROM dentists WHERE laboratory_id=$1 AND id=$2',[config.labId,dentist]);
  // Attach handler immediately; synchronization is observed lock state, never sleep-as-proof.
  waiting=b.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[key]).then(r=>({r}),e=>({e}));
  const [lock]=await esperarBloqueadas(e=>e.por.includes(a.processID)&&/pg_advisory_xact_lock/.test(e.query),{que:'segundo snapshot RR esperando candado propio'});assert.equal(lock.evento,'advisory');
  await a.query('COMMIT');const result=await waiting;if(result.e)throw result.e;
  await assert.rejects(b.query('SELECT captura_serializar_duplicado($1,$2,$3)',[config.labId,dentist,patient]),e=>e.code==='40001');await b.query('ROLLBACK');
  assert.equal((await owner.query('SELECT revision::text FROM capture_duplicate_serialization WHERE laboratory_id=$1 AND dentist_id=$2 AND patient_key=$3',[config.labId,dentist,patient])).rows[0].revision,'1');
  await b.query('BEGIN ISOLATION LEVEL REPEATABLE READ');await b.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[key]);await b.query('SELECT captura_serializar_duplicado($1,$2,$3)',[config.labId,dentist,patient]);await b.query('COMMIT');
  assert.equal((await owner.query('SELECT revision::text FROM capture_duplicate_serialization WHERE laboratory_id=$1 AND dentist_id=$2 AND patient_key=$3',[config.labId,dentist,patient])).rows[0].revision,'2');
 }finally{await a.query('ROLLBACK');if(waiting)await waiting;await b.query('ROLLBACK');a.release();b.release();}
});
