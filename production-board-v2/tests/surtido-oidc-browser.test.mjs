import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtemp,writeFile,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {startStack,origin} from './surtido-browser-stack.mjs';

// Explicit infrastructure opt-in. A fresh Keycloak container, no shared realm changes,
// no persistent volume, loopback only. Existing 3002/3102/58083 services are untouched.
// Session cookies are issued only by the real OIDC callback, never injected by this test.
const enabled=process.env.INNOVATECH_SURTIDO_OIDC==='1';
test('OIDC real aislado: login, surtido, permisos, logout y callback inválido',{skip:!enabled,timeout:240000},async t=>{
 const docker=promisify(execFile),id=randomUUID(),realmName='surtido-test-'+id,name='innovatech-oidc-test-'+id;
 const dir=await mkdtemp(path.join(tmpdir(),'innovatech-oidc-test-'));
 const password='Sintetico-local-123!',subject=randomUUID(),plainSubject=randomUUID();let started=false;
 t.after(async()=>{try {if(started) await docker('docker',['stop','--time','5',name]);} finally {await rm(dir,{recursive:true,force:true});}});
 const realm=JSON.parse(await readFile(new URL('../dev/keycloak/innovatech-h021-realm.json',import.meta.url),'utf8'));
 realm.realm=realmName;realm.displayName='Surtido OIDC · prueba efímera';
 realm.clients[0].redirectUris=[origin+'/auth/callback'];realm.clients[0].webOrigins=[origin];
 realm.clients[0].attributes['post.logout.redirect.uris']=origin+'/*';
 realm.users=[{id:subject,username:'almacenista',firstName:'Almacenista',lastName:'Sintético',email:'almacenista@example.invalid',emailVerified:true,enabled:true,requiredActions:[],credentials:[{type:'password',value:password,temporary:false}]},
  {id:plainSubject,username:'sin-surtido',firstName:'Sin permiso',lastName:'Sintético',email:'sin-surtido@example.invalid',emailVerified:true,enabled:true,requiredActions:[],credentials:[{type:'password',value:password,temporary:false}]}];
 await writeFile(path.join(dir,'realm.json'),JSON.stringify(realm),{mode:0o644});
 await docker('docker',['run','--detach','--rm','--pull=never','--name',name,'-p','127.0.0.1:58089:8080','--mount',`type=bind,source=${dir},target=/opt/keycloak/data/import,readonly`,
  'quay.io/keycloak/keycloak:26.7.4','start-dev','--import-realm','--hostname=http://127.0.0.1:58089']);started=true;
 const issuer='http://127.0.0.1:58089/realms/'+realmName,deadline=Date.now()+150000;
 for(;;) {
  try {const r=await fetch(issuer+'/.well-known/openid-configuration',{signal:AbortSignal.timeout(2000)});if(r.ok) break;} catch { /* boot in progress */ }
  if(Date.now()>deadline) throw new Error('Keycloak de prueba no quedó disponible');await new Promise(r=>setTimeout(r,1000));
 }
 const s=await startStack(t,'OIDC',{issuer});
 const who=await s.actor('ALMACENISTA OIDC SINTÉTICO',[['ordenes.crear','solicitante_vinculado'],['ordenes.leer','solicitante_vinculado'],['inventario.surtir','laboratorio']],30000,{subject,username:'almacenista',password});
 const sku=await s.ownSku('10'),lot=await s.lot(sku.skuId,'20',who),o=await s.reserve(who,[sku.work()]);
 await s.open(who.page,o.order_id);await s.choose(who.page,1,sku.code);await s.amount(who.page,lot.code,1).fill('3');await s.review(who.page);
 await who.page.getByRole('button',{name:'Confirmar surtido',exact:true}).click();await who.page.getByRole('region',{name:'Comprobante de surtido',exact:true}).waitFor();
 const movements=await s.movements(o.order_id);assert.equal(movements.length,1);assert.equal(movements[0].actor_id,who.id);assert.equal(movements[0].q,'3.0000');
 const plain=await s.actor('OIDC SIN PERMISO SINTÉTICO',[['ordenes.leer','solicitante_vinculado']],30000,{subject:plainSubject,username:'sin-surtido',password});
 assert.equal((await plain.context.request.get(s.api(`/inventario/ordenes/${o.order_id}/reservas`))).status(),403);
 await s.open(plain.page,o.order_id);await plain.page.getByText(/Su sesión no incluye el permiso de surtido/).waitFor();
 const v=await s.visitor();
 const login=await v.context.request.get(origin+'/auth/login',{maxRedirects:0});assert.equal(login.status(),302);
 const callback=await v.context.request.get(origin+'/auth/callback?state=invalid&code=invalid');assert.equal(callback.status(),400);assert.equal((await callback.json()).code,'OIDC_INVALIDO');
 assert.equal((await v.context.request.get(s.api('/session'))).status(),401);
 const logout=await who.context.request.post(origin+'/auth/logout',{headers:{Origin:origin,'X-CSRF-Token':who.csrf}});assert.equal(logout.status(),204);
 assert.equal((await who.context.request.get(s.api('/session'))).status(),401);
 assert.equal((await who.context.request.get(s.api(`/inventario/ordenes/${o.order_id}/reservas`))).status(),401);
});
