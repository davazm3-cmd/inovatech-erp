import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {startStack,origin} from './surtido-browser-stack.mjs';
import {shot,region,openReception,chooseMaterial,addNewLot,addExistingLot,reviewReception,storedReception,recDb,assertNoSecrets} from './recepcion-browser-helpers.mjs';

// Fase 3.3 · recepción de materiales en NAVEGADOR REAL (Chromium) contra backend y PostgreSQL reales.
// Opt-in: INNOVATECH_RECEPCION_BROWSER=1 con APP_MODE=local-synthetic APP_PROFILE=h021
// APP_H021_DATABASE=regression y Node 22. Sesiones sintéticas por cookie de la pila existente: aquí
// NO se atribuye evidencia OIDC (la aporta tests/recepcion-oidc-browser.test.mjs).
// QUÉ SE INTERCEPTA (solo transporte): N03 deja que el POST llegue al backend real y confirme, y
// aborta su respuesta en el navegador; N04 aborta la lectura del comprobante; N07 retiene el POST
// antes de llegar al backend y lo entrega después, con la misma clave y el mismo cuerpo.
const enabled=process.env.INNOVATECH_RECEPCION_BROWSER==='1';
const RECEIVER=[['inventario.recibir','laboratorio'],['inventario.leer','laboratorio']];
const POST='**/api/v1/inventario/recepciones';

test('Fase 3.3 · recepción de materiales en navegador real',{skip:!enabled,timeout:300000},async t=>{
 const s=await startStack(t,'RCB');const db=recDb(s.owner,s.L);const W=s.W;

 await t.test('N01 el autorizado registra una recepción con lote nuevo y existente, ve el comprobante, el listado y el historial',async()=>{
  const who=await s.actor('RECEPTOR N01 NAVEGADOR 3.3',RECEIVER);const page=who.page;
  const sku=await s.ownSku('10');const old=await s.lot(sku.skuId,null,who,'2099-06-30');
  await openReception(page);await chooseMaterial(page,W,sku.code);
  const code='N01-'+randomUUID().slice(0,8);
  await addNewLot(page,code,'2099-12-31','12.5');await addExistingLot(page,old.code,'7');
  await shot(page,'01-captura.png');
  await reviewReception(page,'REMISIÓN N01');
  const summary=await page.getByRole('region',{name:'Resumen de la recepción'}).innerText();
  assert.match(summary,new RegExp(`lote ${code} \\(nuevo\\) · vence 2099-12-31: 12\\.5 g`));assert.match(summary,new RegExp(`Total ${sku.code}: 19\\.5000 g`));
  await shot(page,'02-resumen.png');
  const posted=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/api/v1/inventario/recepciones');
  await page.getByRole('button',{name:'Confirmar recepción',exact:true}).click();
  const key=(await posted).request().headers()['idempotency-key'];
  const receipt=page.getByRole('region',{name:'Comprobante de recepción',exact:true});await receipt.waitFor();
  const text=await receipt.innerText();
  assert.match(text,/REMISIÓN N01/);assert.match(text,new RegExp(`${code} \\(creado\\)`));assert.match(text,/12\.5000 g/);assert.match(text,/7\.0000 g/);assert.match(text,/RECEPTOR N01 NAVEGADOR 3\.3/);
  await shot(page,'03-comprobante.png');
  const [lot]=await db.lotByCode(sku.skuId,code);
  assert.deepEqual(await db.receptionMovements(who.id,key),[{lot_id:lot.id,q:'12.5000'},{lot_id:old.id,q:'7.0000'}].sort((a,b)=>a.lot_id<b.lot_id?-1:1));
  assert.equal(await db.onHand(lot.id,W),'12.5000');assert.equal(await db.onHand(old.id,W),'7.0000');
  const [header]=await db.receptionsOf(who.id,key);assert.equal(header.reference,'REMISIÓN N01');assert.match(text,new RegExp(header.id));
  // Listado y comprobante compartido desde la pantalla; historial con entradas.
  await page.getByRole('button',{name:'Cerrar comprobante',exact:true}).click();
  await page.getByRole('button',{name:'Ver recepción REMISIÓN N01',exact:true}).first().click();
  await receipt.waitFor();assert.match(await receipt.innerText(),new RegExp(header.id));
  await page.getByRole('button',{name:'Consultar historial',exact:true}).click();
  const moves=page.getByRole('table',{name:'Movimientos',exact:true});await moves.waitFor();
  assert.equal(await moves.locator('tbody tr[data-direction="entrada"]').count(),2);assert.match(await moves.innerText(),/REMISIÓN N01/);
  await shot(page,'04-historial.png');
  assertNoSecrets(await storedReception(page));assert.deepEqual(await storedReception(page),{});
  // La pestaña del módulo de inventarios existente monta el mismo panel.
  await page.goto(origin+'/');await page.getByRole('button',{name:/Inventarios/}).first().click();
  await page.getByRole('button',{name:/Recepción \(persistente\)/}).first().click();
  await region(page).waitFor();await shot(page,'05-pestana-inventarios.png');
 });

 await t.test('N02 sin permiso no se recibe; la petición manipulada también se rechaza; quien solo lee no registra',async()=>{
  const sku=await s.ownSku('10');
  const plain=await s.actor('SIN PERMISO N02 NAVEGADOR 3.3',[['ordenes.crear','solicitante_vinculado']]);
  await openReception(plain.page);await plain.page.getByText(/no incluye permisos de recepción/).waitFor();
  assert.equal(await plain.page.getByLabel('Almacén de recepción').count(),0);
  const reader=await s.actor('SOLO LECTURA N02 NAVEGADOR 3.3',[['inventario.leer','laboratorio']]);
  await openReception(reader.page);await reader.page.getByText(/puede consultar recepciones, pero no registrarlas/).waitFor();
  assert.equal(await reader.page.getByLabel('Almacén de recepción').count(),0);
  await shot(reader.page,'06-solo-lectura.png');
  for(const who of [plain,reader]) {
   const code='N02-'+randomUUID().slice(0,8);
   const r=await who.context.request.post(s.api('/inventario/recepciones'),{headers:s.writeHeaders(who,randomUUID()),data:{contract_version:'1',warehouse_id:W,reference:'MANIPULADA',lines:[{sku_id:sku.skuId,new_lot:{code,expires_at:'2099-12-31'},quantity:'1'}]}});
   assert.equal(r.status(),403);assert.deepEqual(await db.lotByCode(sku.skuId,code),[]);
  }
 });

 await t.test('N03 doble clic y respuesta perdida después del COMMIT no duplican la recepción',async()=>{
  const who=await s.actor('RECEPTOR N03 NAVEGADOR 3.3',RECEIVER);const page=who.page;
  const sku=await s.ownSku('10');const lot=await s.lot(sku.skuId,null,who);
  const posts=[];const onRequest=r=>{if(r.method()==='POST'&&new URL(r.url()).pathname==='/api/v1/inventario/recepciones') posts.push({key:r.headers()['idempotency-key'],body:r.postData()});};
  page.on('request',onRequest);
  try {
   await openReception(page);await chooseMaterial(page,W,sku.code);await addExistingLot(page,lot.code,'2');await reviewReception(page,'REMISIÓN N03 DOBLE');
   await page.getByRole('button',{name:'Confirmar recepción',exact:true}).dblclick();
   await page.getByRole('region',{name:'Comprobante de recepción',exact:true}).waitFor();
   assert.equal(new Set(posts.map(p=>p.key)).size,1);assert.equal(await db.onHand(lot.id,W),'2.0000');
   // Respuesta perdida: el backend real confirma y el navegador no recibe la respuesta.
   posts.length=0;let dropped=false;
   const drop=async route=>{if(route.request().method()!=='POST'||dropped) return route.continue();dropped=true;const response=await route.fetch();assert.equal(response.status(),201);await route.abort('failed');};
   await page.route(POST,drop);
   try {
    await page.getByRole('button',{name:'Cerrar comprobante',exact:true}).click();
    await addExistingLot(page,lot.code,'3');await reviewReception(page,'REMISIÓN N03 PERDIDA');
    await page.getByRole('button',{name:'Confirmar recepción',exact:true}).click();
    const pending=page.getByRole('region',{name:'Recepción pendiente de confirmar',exact:true});await pending.waitFor();
    assert.equal(await page.getByRole('region',{name:'Comprobante de recepción'}).count(),0,'sin éxito sin confirmación del servidor');
    assert.equal(await db.onHand(lot.id,W),'5.0000','el COMMIT sí ocurrió');
    assert.equal(await page.getByLabel('Almacén de recepción').isDisabled(),true,'no se captura otra recepción mientras es incierta');
    assertNoSecrets(await storedReception(page));
    await shot(page,'07-respuesta-perdida.png');
    await page.getByRole('button',{name:'Reintentar el mismo envío',exact:true}).click();
    await page.getByRole('region',{name:'Comprobante de recepción',exact:true}).waitFor();
   } finally {await page.unroute(POST,drop);}
  } finally {page.off('request',onRequest);}
  assert.equal(posts.length,1,'la recuperación consultó primero y no reenvió');
  assert.equal(await db.onHand(lot.id,W),'5.0000');
  assert.deepEqual((await db.movementsByLot(lot.id)).map(m=>m.q),['2.0000','3.0000']);
  const replay=await who.context.request.post(s.api('/inventario/recepciones'),{headers:{...s.writeHeaders(who,posts[0].key),'Content-Type':'application/json'},data:posts[0].body});
  assert.equal(replay.status(),201);assert.equal(await db.onHand(lot.id,W),'5.0000');
  assert.deepEqual(await storedReception(page),{});
 });

 await t.test('N04 un fallo al leer el comprobante después del COMMIT conserva la confirmación y no reenvía',async()=>{
  const who=await s.actor('RECEPTOR N04 NAVEGADOR 3.3',RECEIVER);const page=who.page;
  const sku=await s.ownSku('10');const lot=await s.lot(sku.skuId,null,who);
  let failing=true,posts=0;
  const onRequest=r=>{if(r.method()==='POST'&&new URL(r.url()).pathname==='/api/v1/inventario/recepciones') posts++;};
  const breakReads=async route=>{if(failing&&route.request().method()==='GET') return route.abort('failed');return route.continue();};
  page.on('request',onRequest);
  await openReception(page);await chooseMaterial(page,W,sku.code);await addExistingLot(page,lot.code,'4');await reviewReception(page,'REMISIÓN N04');
  await page.route('**/api/v1/inventario/recepciones/intenciones/*',breakReads);
  try {
   await page.getByRole('button',{name:'Confirmar recepción',exact:true}).click();
   const confirmed=page.getByRole('region',{name:'Recepción confirmada',exact:true});await confirmed.waitFor();
   await confirmed.locator('[data-kind="confirmado"][data-reading="no"]').waitFor();await confirmed.getByText(/Motivo de la lectura fallida/).waitFor();
   assert.equal(await region(page).locator('[data-kind="rechazo"]').count(),0);
   assert.equal(await page.getByRole('region',{name:'Recepción pendiente de confirmar'}).count(),0);
   const kept=Object.values(await storedReception(page)).map(v=>JSON.parse(v));assert.equal(kept.length,1);assert.equal(kept[0].confirmed,true);assertNoSecrets(await storedReception(page));
   assert.equal(await db.onHand(lot.id,W),'4.0000');
   await shot(page,'08-confirmada-sin-comprobante.png');
   await page.reload();await region(page).waitFor();await confirmed.waitFor();
   failing=false;
   await page.getByRole('button',{name:'Reintentar lectura del comprobante',exact:true}).click();
   await page.getByRole('region',{name:'Comprobante de recepción',exact:true}).waitFor();
  } finally {failing=false;page.off('request',onRequest);await page.unroute('**/api/v1/inventario/recepciones/intenciones/*',breakReads);}
  assert.equal(posts,1);assert.equal(await db.onHand(lot.id,W),'4.0000');assert.deepEqual(await storedReception(page),{});
 });

 await t.test('N06 reglas de lote y vencimiento visibles en pantalla y aplicadas por el servidor',async()=>{
  const who=await s.actor('RECEPTOR N06 NAVEGADOR 3.3',RECEIVER);const page=who.page;
  const sku=await s.ownSku('10');const expired=await s.lot(sku.skuId,null,who,'2020-01-01'),undated=await s.lot(sku.skuId,null,who,null),good=await s.lot(sku.skuId,null,who,'2099-03-03');
  await openReception(page);await chooseMaterial(page,W,sku.code);
  const lots=page.getByRole('region',{name:`Lotes de ${sku.code}`,exact:true});
  assert.equal(await page.getByRole('radio',{name:`Lote ${expired.code}`,exact:true}).isDisabled(),true);
  assert.equal(await page.getByRole('radio',{name:`Lote ${undated.code}`,exact:true}).isDisabled(),true);
  assert.equal(await page.getByRole('radio',{name:`Lote ${good.code}`,exact:true}).isDisabled(),false);
  const text=await lots.innerText();assert.match(text,/No se puede recibir: vencido el 2020-01-01/);assert.match(text,/No se puede recibir: sin fecha de vencimiento/);
  await shot(page,'09-lotes-no-recibibles.png');
  // Mismo código con otro vencimiento: la pantalla lo detiene sin corregir.
  await addNewLot(page,good.code,'2098-01-01','1');
  await region(page).locator('[data-kind="lote"]').getByText(/ya existe con vencimiento 2099-03-03/).waitFor();
  // Lote nuevo vencido: lo rechaza el servidor y se conservan las líneas.
  const past='N06-'+randomUUID().slice(0,8);
  await addNewLot(page,past,'2021-01-01','1');await reviewReception(page,'REMISIÓN N06');
  await page.getByRole('button',{name:'Confirmar recepción',exact:true}).click();
  const alert=region(page).locator('[data-kind="rechazo"]');await alert.waitFor();
  assert.equal(await alert.getAttribute('data-code'),'LOTE_NO_ELEGIBLE');assert.match(await alert.innerText(),/se conservan sin cambios/);
  assert.match(await page.getByRole('region',{name:'Líneas de la recepción'}).innerText(),new RegExp(past));
  assert.deepEqual(await db.lotByCode(sku.skuId,past),[]);
  await shot(page,'10-lote-vencido-rechazado.png');
  // Peticiones manipuladas: el servidor aplica las reglas aunque la pantalla no las envíe.
  const send=data=>who.context.request.post(s.api('/inventario/recepciones'),{headers:s.writeHeaders(who,randomUUID()),data:{contract_version:'1',warehouse_id:W,reference:'MANIPULADA N06',...data}});
  for(const [lot,code] of [[expired,'LOTE_NO_ELEGIBLE'],[undated,'LOTE_NO_ELEGIBLE']]) {const r=await send({lines:[{sku_id:sku.skuId,lot_id:lot.id,quantity:'1'}]});assert.equal(r.status(),409);assert.equal((await r.json()).code,code);assert.equal(await db.onHand(lot.id,W),'none');}
  const clash=await send({lines:[{sku_id:sku.skuId,new_lot:{code:good.code,expires_at:'2098-01-01'},quantity:'1'}]});assert.equal(clash.status(),409);assert.equal((await clash.json()).code,'LOTE_INCOMPATIBLE');
  assert.deepEqual((await db.lotByCode(sku.skuId,good.code)).map(l=>l.expires_at),['2099-03-03']);
 });

 await t.test('N07 recarga sin payload: se consulta o se cierra la clave; la petición tardía original queda rechazada',async()=>{
  const who=await s.actor('RECEPTOR N07 NAVEGADOR 3.3',RECEIVER);const page=who.page;
  const sku=await s.ownSku('10');const lot=await s.lot(sku.skuId,null,who);
  await openReception(page);await chooseMaterial(page,W,sku.code);await addExistingLot(page,lot.code,'6');await reviewReception(page,'REMISIÓN N07');
  const held=[];const hold=async route=>{const r=route.request();if(r.method()!=='POST') return route.continue();held.push({key:r.headers()['idempotency-key'],body:r.postData()});await route.abort('failed');};
  await page.route(POST,hold);
  try {await page.getByRole('button',{name:'Confirmar recepción',exact:true}).click();await page.getByRole('region',{name:'Recepción pendiente de confirmar',exact:true}).waitFor();}
  finally {await page.unroute(POST,hold);}
  assert.equal(held.length,1);assert.equal(await db.onHand(lot.id,W),'none','la petición retenida no llegó al backend');
  await page.reload();await region(page).waitFor();
  const pending=page.getByRole('region',{name:'Recepción pendiente de confirmar',exact:true});await pending.waitFor();
  assert.match(await pending.innerText(),new RegExp(held[0].key));
  assert.equal(await page.getByRole('button',{name:'Reintentar el mismo envío'}).count(),0,'sin payload no se reenvía ni reconstruye');
  assert.equal(await page.getByLabel('Almacén de recepción').isDisabled(),true,'no se habilita otra recepción');
  await page.getByRole('button',{name:'Consultar resultado',exact:true}).click();await region(page).locator('[data-kind="incierto"]').waitFor();
  await shot(page,'11-incierta-sin-payload.png');
  await page.getByRole('button',{name:'Cerrar esta clave sin recibir',exact:true}).click();
  await page.getByText(/La clave quedó cerrada sin recibir/).waitFor();
  assert.deepEqual(await storedReception(page),{});assert.equal(await page.getByLabel('Almacén de recepción').isDisabled(),false);
  await shot(page,'12-clave-cerrada.png');
  const late=await who.context.request.post(s.api('/inventario/recepciones'),{headers:{...s.writeHeaders(who,held[0].key),'Content-Type':'application/json'},data:held[0].body});
  assert.equal(late.status(),409);assert.equal((await late.json()).code,'OPERACION_CERRADA');
  assert.equal(await db.onHand(lot.id,W),'none');assert.deepEqual(await db.receptionsOf(who.id,held[0].key),[]);
 });
});
