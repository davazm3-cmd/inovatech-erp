import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {assertAdminTarget} from '../src/database-identity.js';

test('fixed local profiles keep manual, audit and review endpoints isolated; arbitrary targets denied',()=>{
 const source=`import {localConfig} from ${JSON.stringify(new URL('../src/config.js',import.meta.url).href)}; console.log(JSON.stringify(localConfig()));`;
 const read=profile=>JSON.parse(execFileSync(process.execPath,['--input-type=module','-e',source],{
  env:{APP_MODE:'local-synthetic',...(profile?{APP_PROFILE:profile}:{})},encoding:'utf8',stdio:['ignore','pipe','pipe'],
 }));
 for(const [profile,db,api,web,oidc] of [[null,55433,3100,3000,58081],['h021',55435,3102,3002,58083],['h021-review',55437,3104,3004,58085],['h022',55439,3106,3008,58087]]) {
  const config=read(profile);
  assert.equal(config.db.host,'127.0.0.1');assert.equal(config.db.port,db);assert.equal(config.apiPort,api);
  assert.equal(config.origin,`http://127.0.0.1:${web}`);assert.equal(config.redirectUri,`${config.origin}/auth/callback`);
  assert.equal(config.issuer,`http://127.0.0.1:${oidc}/realms/innovatech-local`);
  assert.equal(config.allowLegacyCreation,false);assert.doesNotThrow(()=>assertAdminTarget(config));
  for(const patch of [{host:'localhost'},{host:'192.0.2.1'},{port:5432},{database:'foreign_business'}]) {
   assert.throws(()=>assertAdminTarget({...config,db:{...config.db,...patch}}),/DESTINO_NO_AUTORIZADO/);
  }
 }
 assert.throws(()=>read('arbitrary-production-profile'));
});
