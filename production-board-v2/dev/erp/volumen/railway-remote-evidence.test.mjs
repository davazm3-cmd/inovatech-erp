import test from 'node:test';
import assert from 'node:assert/strict';
import {ARTIFACT_HASH_CODE,parseDeploymentList,parseProcessRss,parseDfBytes,
  assertPerformanceDbServiceId,PERFORMANCE_DB_SERVICE_ID,assertPerformanceDbTunnel,
  readOwnerIdentityMarker} from './railway-remote-evidence.mjs';

test('elige el despliegue exacto, no el más reciente',()=>{
  const rows=[{id:'new',status:'SUCCESS'},{id:'candidate',status:'SUCCESS',
    createdAt:'2026-10-12T00:00:00Z',meta:{commitHash:'abc'}}];
  assert.deepEqual(parseDeploymentList(JSON.stringify(rows),'candidate'),{
    id:'candidate',status:'SUCCESS',created_at:'2026-10-12T00:00:00Z',
    commit_hash:'abc',image_digest:null});
  assert.throws(()=>parseDeploymentList(JSON.stringify(rows),'missing'),/ausente/);
  assert.throws(()=>parseDeploymentList(JSON.stringify([{id:'candidate',status:'FAILED'}]),'candidate'),/SUCCESS/);
});
test('RSS procede de VmRSS del proceso Node PID 1',()=>{
  assert.equal(parseProcessRss('Name:\tnode\nVmRSS:\t512000 kB\n'),512000*1024);
  assert.throws(()=>parseProcessRss('Name:\tnginx\nVmRSS:\t512000 kB\n'),/PID 1/);
  assert.throws(()=>parseProcessRss('Name:\tnode\nVmSize:\t512000 kB\n'),/VmRSS/);
});
test('huella de artefacto incluye código, migraciones, shared y lockfile',()=>{
  for(const name of ['apps/api/src','apps/api/migrations','shared','package-lock.json'])
    assert.ok(ARTIFACT_HASH_CODE.includes(name));
});
test('espacio libre se lee de la montura PostgreSQL y no de otra',()=>{
  const df='Filesystem 1B-blocks Used Available Use% Mounted on\n/dev/vda 5000000000 2000000000 3000000000 40% /var/lib/postgresql/data\n';
  assert.equal(parseDfBytes(df).available_bytes,3_000_000_000);
  assert.throws(()=>parseDfBytes(df.replace('/var/lib/postgresql/data','/app')),/inválida/);
});
test('solo admite el servicio PostgreSQL aislado y rechaza el original compartido',()=>{
  assert.doesNotThrow(()=>assertPerformanceDbServiceId(PERFORMANCE_DB_SERVICE_ID));
  assert.throws(()=>assertPerformanceDbServiceId('4d5cb009-1f0e-4e0b-9dfe-2592b930bf16'),/inesperado/);
});
test('rechaza túnel o identidad TLS del servicio original',()=>{
  const isolated={host:'127.0.0.1',port:'55469',tlsHost:'postgres.railway.internal',
    caFile:'/private/tmp/inovatech-p7-perf-db-ca.pem'};
  assert.doesNotThrow(()=>assertPerformanceDbTunnel(isolated));
  assert.throws(()=>assertPerformanceDbTunnel({...isolated,tlsHost:'postgres18.railway.internal'}),/aislada/);
  assert.throws(()=>assertPerformanceDbTunnel({...isolated,port:'5432'}),/aislada/);
});
test('lectura del marcador se limita a la conexión propietaria inyectada',async()=>{
  const sql=[];
  const owner={query:async text=>{sql.push(text);return {rows:[{environment_id:'produccion',
    database_name:'innovatech_erp_railway_perf_p7'}]};}};
  assert.equal((await readOwnerIdentityMarker(owner)).database_name,'innovatech_erp_railway_perf_p7');
  assert.match(sql[0],/FROM innovatech_database_identity/);
});
