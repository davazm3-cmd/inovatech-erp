// Independent Auditor expectations run against a new OWN synthetic database.
// No database is emptied/dropped, no service belonging to the Auditor is used.
import pg from 'pg';
import {randomBytes,createHash} from 'node:crypto';
import {createServer} from 'node:net';
import {spawn} from 'node:child_process';
import {readFile,writeFile,mkdir,access} from 'node:fs/promises';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createRequire} from 'node:module';
import {localConfig,ownerDb} from '../apps/api/src/config.js';
import {migrate} from '../apps/api/src/migrate.js';
import {seed} from '../apps/api/src/seed.js';
import {createApp} from '../apps/api/src/app.js';
import {assertAdminTarget,readMigrations} from '../apps/api/src/database-identity.js';

const started=new Date().toISOString();
if(process.versions.node.split('.')[0]!=='22'||!['h021','h021-review'].includes(process.env.APP_PROFILE))throw Error('H021_NODE22_PROFILE_REQUIRED');
if(!process.env.AUDIT_TEST_DB_PASSWORD||!process.env.AUDIT_TEST_LOGIN_PASSWORD)throw Error('EXPLICIT_SYNTHETIC_TEST_CREDENTIALS_REQUIRED');
const base=localConfig();assertAdminTarget(base);
if(base.db.host!=='127.0.0.1'||base.db.port!==(base.profile==='h021-review'?55437:55435)||base.origin!==(base.profile==='h021-review'?'http://127.0.0.1:3004':'http://127.0.0.1:3002')||base.apiPort!==(base.profile==='h021-review'?3104:3102))throw Error('H021_OWN_LOCAL_SERVICES_REQUIRED');
// Fail before creating resources if another API still owns the test port.
const probe=createServer();await new Promise((resolve,reject)=>{probe.once('error',reject);probe.listen(base.apiPort,'127.0.0.1',resolve);});await new Promise((resolve,reject)=>probe.close(error=>error?reject(error):resolve()));
const database='innovatech_alta_local_v2_test_h021_audit_'+randomBytes(4).toString('hex');
if(!/^innovatech_alta_local_v2_test_h021_audit_[a-f0-9]{8}$/.test(database))throw Error('INVALID_GENERATED_DATABASE');
// Compatibility creation is enabled solely for this independent v1 harness.
const config={...base,allowLegacyCreation:true,db:{...base.db,database}};assertAdminTarget(config);
// Salida explícita (INNOVATECH_AUDITOR_OUTPUT, ruta absoluta) o la histórica por defecto. Nunca se sobrescribe:
// si ya existe evidencia de una corrida, el runner se detiene ANTES de crear recursos.
const outputDir=process.env.INNOVATECH_AUDITOR_OUTPUT;
const output=outputDir?pathToFileURL(outputDir.replace(/\/?$/,'/')):new URL(`../../docs/auditoria/H02.1/${base.profile==='h021-review'?'continuacion-20260925':'salida'}/`,import.meta.url);
for(const name of ['auditor-run.json','auditor-integration-evidence.json','auditor-detail-omission.png','auditor-receipt-no-read.png'])
 if(await access(new URL(name,output)).then(()=>true,()=>false))throw Error('AUDITOR_OUTPUT_EXISTS: '+name);
await mkdir(output,{recursive:true});
const testFile=new URL('./auditor-h01-h03.test.mjs',import.meta.url);
const hash=async path=>createHash('sha256').update(await readFile(path)).digest('hex');
const require=createRequire(import.meta.url);
const evidence={started_utc:started,database,host:'127.0.0.1',postgres_port:base.db.port,api_port:base.apiPort,node:process.version,playwright:require('playwright/package.json').version,test_sha256:await hash(testFile),runner_sha256:await hash(new URL(import.meta.url)),migrations:(await readMigrations()).map(({name,sha256})=>({name,sha256})),database_created:false,phase:'create_database',exit:null};
let app;
try{
 const admin=new pg.Pool(ownerDb(base));
 try{evidence.postgresql=(await admin.query('SELECT version() AS version')).rows[0].version;await admin.query(`CREATE DATABASE "${database}" OWNER innovatech_owner`);evidence.database_created=true;}finally{await admin.end();}
 evidence.phase='migrate';await migrate(config);evidence.phase='seed';await seed(config);
 evidence.phase='serve';app=await createApp(config);await app.listen({host:'127.0.0.1',port:base.apiPort});
 evidence.phase='independent_test';
 const env={PATH:process.env.PATH,HOME:process.env.HOME,APP_MODE:'local-synthetic',APP_PROFILE:base.profile,INNOVATECH_AUDITOR_REGRESSION:'1',H021_REGRESSION_DB:database,AUDIT_TEST_DB_PASSWORD:process.env.AUDIT_TEST_DB_PASSWORD,AUDIT_TEST_LOGIN_PASSWORD:process.env.AUDIT_TEST_LOGIN_PASSWORD,...(outputDir?{INNOVATECH_AUDITOR_OUTPUT:outputDir}:{}),...(process.env.PLAYWRIGHT_BROWSERS_PATH?{PLAYWRIGHT_BROWSERS_PATH:process.env.PLAYWRIGHT_BROWSERS_PATH}:{})};
 evidence.exit=await new Promise((resolve,reject)=>{
  const child=spawn(process.execPath,['--test',fileURLToPath(testFile)],{cwd:fileURLToPath(new URL('../',import.meta.url)),env,stdio:'inherit'});
  const timer=setTimeout(()=>child.kill('SIGTERM'),210000);
  child.once('error',error=>{clearTimeout(timer);reject(error);});child.once('exit',(code,signal)=>{clearTimeout(timer);evidence.child_signal=signal;resolve(code??1);});
 });
 evidence.phase='finished';process.exitCode=evidence.exit;
}catch(error){evidence.exit=1;evidence.error_code=typeof error.code==='string'?error.code:error.name;process.exitCode=1;console.error('H021 Auditor runner failed; inspect phase/error_code in auditor-run.json.');}
finally{if(app)await app.close();evidence.finished_utc=new Date().toISOString();evidence.database_preserved=evidence.database_created;await writeFile(new URL('auditor-run.json',output),JSON.stringify(evidence,null,2)+'\n',{flag:'wx'});}
