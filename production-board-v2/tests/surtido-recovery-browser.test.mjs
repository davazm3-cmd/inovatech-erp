import test from 'node:test';
import assert from 'node:assert/strict';
import {startStack,origin} from './surtido-browser-stack.mjs';

// Fase 3.2 · H1 y H2 en NAVEGADOR REAL (Chromium) contra backend y PostgreSQL reales.
// Opt-in: INNOVATECH_SURTIDO_BROWSER=1 con APP_MODE=local-synthetic APP_PROFILE=h021
// APP_H021_DATABASE=regression y Node 22. Sesiones sintéticas por cookie; OIDC fuera de alcance.
//
// QUÉ SE INTERCEPTA (solo transporte, nunca el comando, los movimientos ni el COMMIT):
//  H1  el POST original del navegador se RETIENE antes de llegar al backend: se capturan su clave
//      y su cuerpo exactos y se aborta en el navegador. Como una petición interceptada no
//      sobrevive a una recarga, la petición original se ENTREGA después al backend real por un
//      transporte controlado de prueba (misma sesión, misma clave, mismo cuerpo, sin cambios).
//  H2  la lectura del comprobante (GET) se hace fallar por transporte (pérdida de conexión), o se
//      retiene mientras se revoca de verdad el permiso del actor para que el BACKEND responda 403.
const enabled=process.env.INNOVATECH_SURTIDO_BROWSER==='1';
const gate=(ms=15000)=>{let open;const opened=new Promise(r=>open=r);const timer=setTimeout(()=>open('timeout'),ms);return {opened,open:()=>{clearTimeout(timer);open('open');}};};
const grants=[['ordenes.crear','solicitante_vinculado'],['ordenes.leer','solicitante_vinculado'],['inventario.surtir','laboratorio']];
const POST_URL='**/api/v1/inventario/surtidos';
// Espera cualquiera de los desenlaces posibles y afirma, en orden, que no es rechazo ni incierto.
async function expectConfirmedUnread(s,page,key) {
 const confirmed=page.getByRole('region',{name:'Surtido confirmado',exact:true});
 const pending=page.getByRole('region',{name:'Surtido pendiente de confirmar',exact:true});
 const rejection=s.panel(page).locator('[data-kind="rechazo"],[data-kind="permiso"]');
 await confirmed.or(pending).or(rejection).first().waitFor();
 assert.equal(await rejection.count(),0,'un fallo de lectura del comprobante no es un rechazo del comando');
 assert.equal(await pending.count(),0,'el resultado no es incierto: el POST confirmó');
 assert.ok(JSON.stringify(await s.stored(page)).includes(key),'la referencia del surtido confirmado se conserva');
 await confirmed.waitFor();
 // La región aparece al confirmar el POST; la lectura termina cuando deja de estar "leyendo".
 await confirmed.locator('[data-kind="confirmado"][data-reading="no"]').waitFor();
 await confirmed.getByText(/Motivo de la lectura fallida/).waitFor();
 assert.ok(JSON.stringify(await s.stored(page)).includes(key),'un fallo de lectura no borra la referencia confirmada');
 return confirmed;
}

test('Fase 3.2 · recuperación de surtidos (H1 y H2) en navegador real',{skip:!enabled,timeout:300000},async t=>{
 const s=await startStack(t,'RB');
 const {api,writeHeaders,owner,L}=s;

 await t.test('H1 una intención incierta no se libera por tiempo, sobrevive a la recarga y a otra orden, y se resuelve al entregar la petición original',async()=>{
  const wh=await s.actor('ALMACENISTA H1 NAVEGADOR 3.2',grants);const page=wh.page;
  const sku=await s.ownSku('10');const l1=await s.lot(sku.skuId,'40',wh);
  const o1=await s.reserve(wh,[sku.work()]),o2=await s.reserve(wh,[sku.work()]);
  // H1a: retener la petición original antes de que llegue al backend.
  await s.open(page,o1.order_id);await s.choose(page,1,sku.code);await s.amount(page,l1.code,1).fill('4');await s.review(page);
  const held=[];
  const hold=async route=>{const r=route.request();if(r.method()!=='POST') return route.continue();held.push({key:r.headers()['idempotency-key'],body:r.postData()});await route.abort('failed');};
  await page.route(POST_URL,hold);
  try {
   await page.getByRole('button',{name:'Confirmar surtido',exact:true}).click();
   await page.getByRole('region',{name:'Surtido pendiente de confirmar',exact:true}).waitFor();
  } finally {await page.unroute(POST_URL,hold);}
  assert.equal(held.length,1);assert.match(held[0].key,/^[0-9a-f-]{36}$/);
  assert.equal((await s.movements(o1.order_id)).length,0,'la petición retenida no llegó al backend');
  const before=await s.stored(page);
  assert.equal(Object.keys(before).length,1);assert.ok(Object.values(before)[0].includes(held[0].key));
  assert.ok(!/quantity|lot_id|csrf|innovatech_session/.test(JSON.stringify(before)),'sin payload ni credenciales en el navegador');
  // H1b: recargar pierde el payload en memoria y conserva la referencia.
  await page.reload();await s.panel(page).waitFor();
  const pending=page.getByRole('region',{name:'Surtido pendiente de confirmar',exact:true});await pending.waitFor();
  assert.match(await pending.innerText(),new RegExp(held[0].key));
  assert.equal(await page.getByRole('button',{name:'Reintentar el mismo envío'}).count(),0,'sin payload no se reenvía ni se reconstruye');
  // H1c: el servidor no conoce la operación.
  await page.getByRole('button',{name:'Consultar resultado',exact:true}).click();
  await s.panel(page).locator('[data-kind="incierto"]').waitFor();
  const direct=await wh.context.request.get(api(`/inventario/surtidos/${held[0].key}`));assert.equal(direct.status(),202);assert.equal((await direct.json()).status,'unknown');
  // H1d: la referencia pasa a tener más de 60 segundos (fecha del fixture y reloj del navegador; no el del sistema).
  await page.evaluate(()=>{for(const [k,v] of Object.entries(localStorage)) if(k.includes('surtido')) {const ref=JSON.parse(v);ref.created_at=new Date(Date.now()-10*60*1000).toISOString();localStorage.setItem(k,JSON.stringify(ref));}});
  await page.clock.install({time:new Date(Date.now()+10*60*1000)});
  await page.reload();await s.panel(page).waitFor();await pending.waitFor();
  await page.getByRole('button',{name:'Consultar resultado',exact:true}).click();
  await s.panel(page).locator('[data-kind="incierto"]').waitFor();
  // H1e: ni liberación por tiempo ni nueva intención para esta orden.
  assert.equal(await page.getByRole('button',{name:/Liberar/}).count(),0,'no existe liberación por tiempo');
  assert.ok(!/ya no existe una solicitud en curso|Referencia liberada/.test(await s.panel(page).innerText()));
  assert.equal(await page.getByRole('checkbox',{name:`Surtir trabajo 1 · ${sku.code}`,exact:true}).isDisabled(),true);
  assert.equal(await page.getByRole('button',{name:'Revisar resumen'}).count(),0);
  assert.match(await pending.innerText(),new RegExp(held[0].key));
  await s.shot(page,'12-incierto-sin-liberacion.png');
  // Navegar a OTRA orden y surtirla por completo no destruye la referencia pendiente de la primera.
  await s.open(page,o2.order_id);
  assert.equal(await page.getByRole('region',{name:'Surtido pendiente de confirmar'}).count(),0,'la otra orden no hereda la intención incierta');
  await s.choose(page,1,sku.code);await s.amount(page,l1.code,1).fill('1');await s.review(page);
  await page.getByRole('button',{name:'Confirmar surtido',exact:true}).click();
  await page.getByRole('region',{name:'Comprobante de surtido',exact:true}).waitFor();
  assert.deepEqual((await s.movements(o2.order_id)).map(m=>m.q),['1.0000']);
  const after=await s.stored(page);
  assert.equal(Object.keys(after).length,1,'solo queda la referencia de la primera orden');assert.ok(Object.values(after)[0].includes(held[0].key)&&Object.values(after)[0].includes(o1.order_id));
  await s.open(page,o1.order_id);await pending.waitFor();assert.match(await pending.innerText(),new RegExp(held[0].key));
  // H1f: la petición original retenida llega ahora al backend real, con su clave y su cuerpo exactos.
  const delivered=await wh.context.request.post(api('/inventario/surtidos'),{headers:{...writeHeaders(wh,held[0].key),'Content-Type':'application/json'},data:held[0].body});
  assert.equal(delivered.status(),201,await delivered.text());assert.equal((await delivered.json()).operation_id,held[0].key);
  // H1g: la pantalla recupera el resultado.
  await page.getByRole('button',{name:'Consultar resultado',exact:true}).click();
  const receipt=page.getByRole('region',{name:'Comprobante de surtido',exact:true});await receipt.waitFor();
  assert.match(await receipt.innerText(),new RegExp(held[0].key));assert.match(await receipt.innerText(),/4\.0000 g/);
  assert.equal(await page.getByRole('region',{name:'Surtido pendiente de confirmar'}).count(),0);
  assert.deepEqual(await s.stored(page),{},'referencia cerrada solo tras el resultado definitivo');
  await s.shot(page,'13-incierto-recuperado.png');
  // H1h: desde otra conexión, un único surtido con esa clave y cantidades exactas.
  const m=await s.movements(o1.order_id);
  assert.deepEqual(m.map(x=>[x.operation_id,x.actor_id,x.lot_id,x.q]),[[held[0].key,wh.id,l1.id,'4.0000']]);
  assert.deepEqual(await s.reservation(o1.rs[0].id),{fulfilled:'4.0000',status:'reservada'});assert.equal(await s.onHand(l1.id),'35.0000');
  assert.deepEqual((await s.events(o1.order_id)).map(e=>e.operation_id),[held[0].key]);
 });

 await t.test('H2 pérdida de conexión al leer el comprobante: el surtido queda confirmado, no se reenvía y el comprobante se recupera después',async()=>{
  const wh=await s.actor('ALMACENISTA H2 RED NAVEGADOR 3.2',grants);const page=wh.page;
  const sku=await s.ownSku('10');const l1=await s.lot(sku.skuId,'40',wh);const o=await s.reserve(wh,[sku.work()]);
  await s.open(page,o.order_id);await s.choose(page,1,sku.code);await s.amount(page,l1.code,1).fill('5');await s.review(page);
  const posts=[];const onRequest=r=>{if(r.method()==='POST'&&new URL(r.url()).pathname==='/api/v1/inventario/surtidos') posts.push(r.headers()['idempotency-key']);};
  page.on('request',onRequest);
  let failing=true,broken=0;
  const breakReads=async route=>{if(failing&&route.request().method()==='GET'){broken++;return route.abort('failed');}return route.continue();};
  const readFailed=async(n,confirmed)=>{const t0=Date.now();while(broken<n){if(Date.now()-t0>10000) throw new Error(`timeout esperando la lectura fallida ${n}`);await new Promise(r=>setTimeout(r,20));}
   await confirmed.locator('[data-kind="confirmado"][data-reading="no"]').waitFor();await confirmed.getByText(/Motivo de la lectura fallida/).waitFor();};
  await page.route('**/api/v1/inventario/surtidos/*',breakReads);await page.route('**/api/v1/inventario/comprobantes/*',breakReads);
  try {
   await page.getByRole('button',{name:'Confirmar surtido',exact:true}).click();          // H2a: el POST confirma de verdad
   const confirmed=await expectConfirmedUnread(s,page,posts[0]);                           // H2d
   assert.match(await confirmed.innerText(),/comprobante no disponible/i);assert.match(await confirmed.innerText(),new RegExp(posts[0]));
   assert.equal(await page.getByRole('button',{name:'Reintentar el mismo envío'}).count(),0);
   const kept=JSON.stringify(await s.stored(page));assert.ok(kept.includes(posts[0]),'referencia conservada');assert.ok(!/quantity|lot_id|csrf/.test(kept));
   assert.deepEqual((await s.movements(o.order_id)).map(m=>[m.operation_id,m.q]),[[posts[0],'5.0000']]);
   // Las reservas sí se pudieron leer: la tabla refleja el surtido aplicado aunque falte el comprobante.
   await s.panel(page).getByRole('table',{name:'Reservas de la orden'}).getByRole('row').nth(1).getByText('5.0000 g',{exact:true}).first().waitFor();
   assert.match(await s.panel(page).getByRole('table',{name:'Reservas de la orden'}).getByRole('row').nth(1).innerText(),/5\.0000 g[\s\S]*5\.0000 g/);
   assert.equal(await confirmed.locator('[data-field="stale"]').count(),0);
   await s.shot(page,'14-confirmado-sin-comprobante-red.png');
   // Reintentar la lectura mientras sigue fallando no cambia nada ni reenvía.
   assert.equal(broken,1);
   await page.getByRole('button',{name:'Reintentar lectura del comprobante',exact:true}).click();
   await readFailed(2,confirmed);assert.ok(JSON.stringify(await s.stored(page)).includes(posts[0]));
   // La recarga conserva la confirmación; la lectura automática al abrir también falla y no la pierde.
   await page.reload();await s.panel(page).waitFor();await confirmed.waitFor();
   await readFailed(3,confirmed);assert.ok(JSON.stringify(await s.stored(page)).includes(posts[0]));
   failing=false;                                                                         // H2f
   await page.getByRole('button',{name:'Reintentar lectura del comprobante',exact:true}).click();
   const receipt=page.getByRole('region',{name:'Comprobante de surtido',exact:true});await receipt.waitFor();
   assert.match(await receipt.innerText(),new RegExp(posts[0]));assert.match(await receipt.innerText(),/5\.0000 g/);
   assert.deepEqual(await s.stored(page),{});
  } finally {failing=false;page.off('request',onRequest);await page.unroute('**/api/v1/inventario/surtidos/*',breakReads);await page.unroute('**/api/v1/inventario/comprobantes/*',breakReads);}
  assert.deepEqual(posts.length,1,'un solo POST');                                         // H2e
  assert.deepEqual((await s.movements(o.order_id)).map(m=>[m.operation_id,m.q]),[[posts[0],'5.0000']]);   // H2g
  assert.deepEqual(await s.reservation(o.rs[0].id),{fulfilled:'5.0000',status:'reservada'});assert.equal(await s.onHand(l1.id),'35.0000');
 });

 await t.test('H2 403 real del backend al leer el comprobante: no libera la referencia ni se toma por rechazo del surtido',async()=>{
  const wh=await s.actor('ALMACENISTA H2 403 NAVEGADOR 3.2',grants);const page=wh.page;
  const sku=await s.ownSku('10');const l1=await s.lot(sku.skuId,'40',wh);const o=await s.reserve(wh,[sku.work()]);
  await s.open(page,o.order_id);await s.choose(page,1,sku.code);await s.amount(page,l1.code,1).fill('6');await s.review(page);
  const posts=[];const onRequest=r=>{if(r.method()==='POST'&&new URL(r.url()).pathname==='/api/v1/inventario/surtidos') posts.push(r.headers()['idempotency-key']);};
  page.on('request',onRequest);
  // Se retiene la PRIMERA lectura hasta revocar de verdad el permiso; luego sigue al backend real, que responde 403.
  const g=gate();let first=true;const statuses=[];
  const holdRead=async route=>{if(route.request().method()==='GET'&&first){first=false;await g.opened;}return route.continue();};
  const onResponse=r=>{const p=new URL(r.url()).pathname;if(r.request().method()==='GET'&&(/\/inventario\/surtidos\/[0-9a-f-]{36}$/.test(p)||/\/inventario\/comprobantes\//.test(p))) statuses.push(r.status());};
  page.on('response',onResponse);
  await page.route('**/api/v1/inventario/surtidos/*',holdRead);await page.route('**/api/v1/inventario/comprobantes/*',holdRead);
  try {
   const posted=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/api/v1/inventario/surtidos');
   await page.getByRole('button',{name:'Confirmar surtido',exact:true}).click();
   assert.equal((await posted).status(),201);                                             // el surtido fue real
   await owner.query('DELETE FROM user_grants WHERE id=$1',[wh.grantIds['inventario.surtir']]);   // revocación real
   g.open();
   const confirmed=await expectConfirmedUnread(s,page,posts[0]);
   assert.deepEqual(statuses,[403],'403 emitido por el backend real');
   assert.match(await confirmed.innerText(),/comprobante no disponible/i);assert.match(await confirmed.innerText(),/NO_AUTORIZADO/);
   assert.deepEqual((await s.movements(o.order_id)).map(m=>[m.operation_id,m.q]),[[posts[0],'6.0000']]);
   // Con el permiso revocado tampoco se pueden leer las reservas: la pantalla advierte que la tabla es anterior.
   await confirmed.locator('[data-field="stale"]').waitFor();
   await s.shot(page,'15-confirmado-sin-comprobante-403.png');
   // Se restablece el permiso y se recupera el comprobante sin reenviar.
   await owner.query("INSERT INTO user_grants VALUES($1,$2,$3,'inventario.surtir','laboratorio',null)",[wh.grantIds['inventario.surtir'],L,wh.id]);
   await page.getByRole('button',{name:'Reintentar lectura del comprobante',exact:true}).click();
   const receipt=page.getByRole('region',{name:'Comprobante de surtido',exact:true});await receipt.waitFor();
   assert.deepEqual(statuses,[403,200],'primera lectura rechazada por el backend; la segunda, servida');
   // El refresco posterior al comprobante es asíncrono: se espera al estado de la tabla, no a un instante.
   await s.panel(page).getByRole('table',{name:'Reservas de la orden'}).getByRole('row').nth(1).getByText('4.0000 g',{exact:true}).waitFor();
   assert.match(await s.panel(page).getByRole('table',{name:'Reservas de la orden'}).getByRole('row').nth(1).innerText(),/6\.0000 g[\s\S]*4\.0000 g/);
   assert.match(await receipt.innerText(),new RegExp(posts[0]));assert.match(await receipt.innerText(),/6\.0000 g/);
   assert.deepEqual(await s.stored(page),{});
  } finally {
   g.open();page.off('request',onRequest);page.off('response',onResponse);
   await page.unroute('**/api/v1/inventario/surtidos/*',holdRead);await page.unroute('**/api/v1/inventario/comprobantes/*',holdRead);
   await owner.query("INSERT INTO user_grants VALUES($1,$2,$3,'inventario.surtir','laboratorio',null) ON CONFLICT DO NOTHING",[wh.grantIds['inventario.surtir'],L,wh.id]);
  }
  assert.equal(posts.length,1,'un solo POST');
  assert.deepEqual((await s.movements(o.order_id)).map(m=>[m.operation_id,m.q]),[[posts[0],'6.0000']]);
  assert.deepEqual(await s.reservation(o.rs[0].id),{fulfilled:'6.0000',status:'reservada'});
 });
 void origin;
});
