// Own isolated verification only; never use the ongoing audit/manual resources.
import {spawn} from 'node:child_process';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import pg from 'pg';
import {localConfig,ownerDb} from '../apps/api/src/config.js';
import {migrate} from '../apps/api/src/migrate.js';
import {seed} from '../apps/api/src/seed.js';
import {assertAdminTarget} from '../apps/api/src/database-identity.js';

const mode=process.argv[2];
const config=localConfig();
if(config.profile!=='h021-review'||config.db.port!==55437) throw Error('OWN_REVIEW_PROFILE_REQUIRED');
assertAdminTarget(config);
const output=new URL('../../docs/auditoria/H02.1/continuacion-20260925/',import.meta.url);
await mkdir(output,{recursive:true});
const realm=JSON.parse(await readFile(new URL('../dev/keycloak/innovatech-h021-review-realm.json',import.meta.url)));
const password=realm.users.find(u=>u.username==='dentista-a').credentials.find(c=>c.type==='password').value;
const env={PATH:process.env.PATH,HOME:process.env.HOME,APP_MODE:'local-synthetic',APP_PROFILE:'h021-review'};
let args,executable=process.execPath;
if(mode==='integrated'||mode==='restart') {
 Object.assign(env,{INNOVATECH_H021_TEST:'1',H021_LOGIN_PASSWORD:password,...(mode==='restart'?{H021_RESTART_VERIFY:'1'}:{})});
 args=['--test','tests/h021-browser.test.mjs'];
} else if(mode==='migration') {
 env.INNOVATECH_H021_DB_TEST='1';args=['--test','tests/h021-migration.test.mjs'];
} else if(mode==='api') {
 const regression={...config,allowLegacyCreation:true,db:{...config.db,database:'innovatech_alta_local_v2_test_h021_regression'}};
 assertAdminTarget(regression);
 const owner=new pg.Pool(ownerDb(config));
 try {await owner.query('CREATE DATABASE innovatech_alta_local_v2_test_h021_regression OWNER innovatech_owner');}finally{await owner.end();}
 await migrate(regression);await seed(regression);
 env.APP_H021_DATABASE='regression';args=['--test','apps/api/test/*.test.js'];
} else if(mode==='auditor') {
 Object.assign(env,{AUDIT_TEST_DB_PASSWORD:ownerDb(config).password,AUDIT_TEST_LOGIN_PASSWORD:password});
 args=['tests/run-h021-auditor.mjs'];
} else if(mode==='profiles') {
 args=['--test','apps/api/test/local-profile.test.js'];
} else if(['build','lint','test'].includes(mode)) {
 executable='npm';
 args=mode==='build'?['run','build','--workspace','@lab-inovatech/web','--','--outDir',join(tmpdir(),'innovatech-h021-review-build')]
  :mode==='lint'?['run','lint']:['test'];
} else throw Error('UNKNOWN_VERIFICATION_MODE');
const started=new Date().toISOString();
const child=spawn(executable,args,{cwd:fileURLToPath(new URL('../',import.meta.url)),env,stdio:['ignore','pipe','pipe']});
let log='';
for(const stream of [child.stdout,child.stderr]) stream.on('data',chunk=>{log+=chunk;process.stdout.write(chunk);});
const timer=setTimeout(()=>child.kill('SIGTERM'),240000);
const code=await new Promise((resolve,reject)=>{child.once('error',reject);child.once('exit',code=>resolve(code??1));});
clearTimeout(timer);
// Never persist configured passwords in the evidence, even on unexpected errors.
for(const secret of [password,ownerDb(config).password,config.db.password,config.clientSecret]) log=log.replaceAll(secret,'[REDACTED]');
await writeFile(new URL(`${mode}.log`,output),log);
await writeFile(new URL(`${mode}-result.json`,output),JSON.stringify({started,finished:new Date().toISOString(),node:process.version,mode,executable,args,exit:code,profile:config.profile},null,2)+'\n');
process.exitCode=code;
