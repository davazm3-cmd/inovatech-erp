import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtemp,writeFile,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {startStack,origin} from './surtido-browser-stack.mjs';
import {shot,openReception,chooseMaterial,addNewLot,reviewReception,recDb} from './recepcion-browser-helpers.mjs';

// Fase 3.3 · N05 con OIDC REAL. Mismo arnés de infraestructura que tests/surtido-oidc-browser.test.mjs:
// Keycloak efímero propio (contenedor, realm único, loopback 58089, sin volumen), que se detiene al
// terminar. No modifica el realm ni los procesos de la otra sesión (3002/3102/58083). La sesión del
// actor la crea el callback OIDC real; esta prueba no inyecta cookies ni inserta sesiones.
// Recorrido: orden con material faltante → recepción real por la interfaz → existencia libre →
// surtido real por la interfaz → comprobantes e historial coherentes.
const enabled=process.env.INNOVATECH_RECEPCION_OIDC==='1';
test('N05 OIDC real: faltante → recepción → disponibilidad libre → surtido → comprobantes e historial',{skip:!enabled,timeout:300000},async t=>{
 const docker=promisify(execFile),id=randomUUID(),realmName='surtido-test-'+id,name='innovatech-oidc-test-'+id;
 const dir=await mkdtemp(path.join(tmpdir(),'innovatech-oidc-test-'));
 const password='Sintetico-local-123!',subject=randomUUID();let started=false;
 t.after(async()=>{try {if(started) await docker('docker',['stop','--time','5',name]);} finally {await rm(dir,{recursive:true,force:true});}});
 const realm=JSON.parse(await readFile(new URL('../dev/keycloak/innovatech-h021-realm.json',import.meta.url),'utf8'));
 realm.realm=realmName;realm.displayName='Recepción OIDC · prueba efímera';
 realm.clients[0].redirectUris=[origin+'/auth/callback'];realm.clients[0].webOrigins=[origin];
 realm.clients[0].attributes['post.logout.redirect.uris']=origin+'/*';
 realm.users=[{id:subject,username:'recepcionista',firstName:'Recepcionista',lastName:'Sintético',email:'recepcionista@example.invalid',emailVerified:true,enabled:true,requiredActions:[],credentials:[{type:'password',value:password,temporary:false}]}];
 await writeFile(path.join(dir,'realm.json'),JSON.stringify(realm),{mode:0o644});
 await docker('docker',['run','--detach','--rm','--pull=never','--name',name,'-p','127.0.0.1:58089:8080','--mount',`type=bind,source=${dir},target=/opt/keycloak/data/import,readonly`,
  'quay.io/keycloak/keycloak:26.7.4','start-dev','--import-realm','--hostname=http://127.0.0.1:58089']);started=true;
 const issuer='http://127.0.0.1:58089/realms/'+realmName,deadline=Date.now()+150000;
 for(;;) {
  try {const r=await fetch(issuer+'/.well-known/openid-configuration',{signal:AbortSignal.timeout(2000)});if(r.ok) break;} catch { /* arranque en curso */ }
  if(Date.now()>deadline) throw new Error('Keycloak de prueba no quedó disponible');await new Promise(r=>setTimeout(r,1000));
 }
 const s=await startStack(t,'RCO',{issuer});const db=recDb(s.owner,s.L);
 const who=await s.actor('RECEPCIONISTA OIDC SINTÉTICO',[['ordenes.crear','solicitante_vinculado'],['ordenes.leer','solicitante_vinculado'],['inventario.surtir','laboratorio'],['inventario.recibir','laboratorio'],['inventario.leer','laboratorio']],30000,{subject,username:'recepcionista',password});
 const page=who.page;
 // Orden real con material faltante: el SKU no tiene existencia.
 const sku=await s.ownSku('10');const o=await s.reserve(who,[sku.work()]);assert.equal(o.rs[0].status,'faltante');
 // Recepción real por la interfaz, con lote nuevo.
 const code='N05-'+id.slice(0,8);
 await openReception(page);await chooseMaterial(page,s.W,sku.code);await addNewLot(page,code,'2099-12-31','10');await reviewReception(page,'REMISIÓN OIDC N05');
 const posted=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/api/v1/inventario/recepciones');
 await page.getByRole('button',{name:'Confirmar recepción',exact:true}).click();
 const receptionKey=(await posted).request().headers()['idempotency-key'];
 const receipt=page.getByRole('region',{name:'Comprobante de recepción',exact:true});await receipt.waitFor();
 assert.match(await receipt.innerText(),/RECEPCIONISTA OIDC SINTÉTICO/);assert.match(await receipt.innerText(),/10\.0000 g/);
 await shot(page,'13-oidc-recepcion.png');
 const [lot]=await db.lotByCode(sku.skuId,code);assert.equal(await db.onHand(lot.id,s.W),'10.0000');
 assert.deepEqual(await s.reservation(o.rs[0].id),{fulfilled:'0.0000',status:'faltante'},'la recepción no convierte la faltante en reservada');
 // Disponibilidad libre visible en el surtido y surtido real por la interfaz.
 await s.open(page,o.order_id);await s.choose(page,1,sku.code);
 const lots=page.getByRole('region',{name:`Lotes de ${sku.code}`,exact:true});
 // C sin reservas protegidas: la definición compartida devuelve 0 sin escala (igual que en 3.1).
 assert.equal(await lots.locator('[data-field="usable"]').innerText(),'10.0000 g');
 assert.equal(await lots.locator('[data-field="committed"]').innerText(),'0 g');
 assert.equal(await lots.locator('[data-field="free"]').innerText(),'10.0000 g');
 await s.amount(page,code,1).fill('10');await s.review(page);
 await page.getByRole('button',{name:'Confirmar surtido',exact:true}).click();
 const issued=page.getByRole('region',{name:'Comprobante de surtido',exact:true});await issued.waitFor();assert.match(await issued.innerText(),/10\.0000 g/);
 await shot(page,'14-oidc-surtido.png');
 assert.deepEqual(await s.reservation(o.rs[0].id),{fulfilled:'10.0000',status:'surtida'});assert.equal(await db.onHand(lot.id,s.W),'0.0000');
 const moves=await db.movementsByLot(lot.id);
 assert.deepEqual(moves.map(m=>[m.movement_type,m.q,m.actor_id]),[['recepcion','10.0000',who.id],['surtido','-10.0000',who.id]]);
 assert.equal(moves[0].operation_id,receptionKey);
 // Comprobantes e historial coherentes desde la interfaz.
 await openReception(page);await chooseMaterial(page,s.W,sku.code);
 await page.getByRole('button',{name:'Consultar historial',exact:true}).click();
 const table=page.getByRole('table',{name:'Movimientos',exact:true});await table.waitFor();
 assert.equal(await table.locator('tbody tr[data-direction="entrada"]').count(),1);assert.equal(await table.locator('tbody tr[data-direction="salida"]').count(),1);
 const history=await table.innerText();assert.match(history,/REMISIÓN OIDC N05/);assert.match(history,new RegExp(o.order_id));assert.match(history,/-10\.0000 g/);
 await page.getByRole('button',{name:'Ver recepción REMISIÓN OIDC N05',exact:true}).first().click();
 await receipt.waitFor();assert.match(await receipt.innerText(),/10\.0000 g/);assert.match(await receipt.innerText(),new RegExp(code));
 await shot(page,'15-oidc-historial.png');
 // Cierre de sesión real.
 const logout=await who.context.request.post(origin+'/auth/logout',{headers:{Origin:origin,'X-CSRF-Token':who.csrf}});assert.equal(logout.status(),204);
 assert.equal((await who.context.request.get(s.api('/inventario/recepciones'))).status(),401);
});
